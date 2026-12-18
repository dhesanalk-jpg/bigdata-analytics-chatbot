// Big Data Analytics Chatbot — local server.
//   GET  /api/config    -> topics, answer modes and which OpenAI features are enabled
//   POST /api/chat      -> ask a question (OpenAI Responses API or Google Gemini, with retrieval and tools)
//   POST /api/export    -> download answers as PDF, Word (.docx) or Excel (.xlsx)
//   POST /api/feedback  -> thumbs up/down feedback, appended to data/feedback.jsonl

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Minimal .env loader (keeps dependencies small). Real environment variables win.
try {
  for (const line of fs.readFileSync(path.join(here, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = /^(['"]).*\1$/.test(m[2]) ? m[2].slice(1, -1) : m[2].replace(/(^|\s+)#.*$/, "");
  }
} catch { /* no .env file */ }

const { default: express } = await import("express");
const { chat } = await import("./lib/chat.js");
const { getConfig } = await import("./lib/config.js");
const { TOPICS, MODES } = await import("./lib/topics.js");
const { loadIndex } = await import("./lib/retrieval.js");
const { exportAnswers } = await import("./lib/export/index.js");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const FEEDBACK_FILE = path.join(here, "data", "feedback.jsonl");

app.disable("x-powered-by");
app.use(express.json({ limit: "6mb" })); // room for one attached screenshot
app.use(express.static(path.join(here, "public")));

// Simple per-IP rate limit: 20 chat requests per minute.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 20;
}

app.get("/api/config", (_req, res) => {
  const cfg = getConfig();
  res.json({
    topics: TOPICS.map(({ id, label }) => ({ id, label })),
    modes: Object.entries(MODES).map(([id, label]) => ({ id, label })),
    features: cfg.features,
    provider: cfg.provider,
    providerLabel: cfg.providerLabel,
    model: cfg.hasKey ? cfg.model : null,
    notes: loadIndex().N,
  });
});

app.post("/api/chat", async (req, res) => {
  if (rateLimited(req.ip)) return res.status(429).json({ error: "Too many questions in a minute. Please wait a moment." });
  try {
    const r = await chat(req.body);
    res.status(r.status).json(r.body);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Something went wrong while answering. Please try again." });
  }
});

// Download answers as PDF, Word or Excel.
app.post("/api/export", async (req, res) => {
  try {
    const r = await exportAnswers(req.body);
    if (r.error) return res.status(r.status).json({ error: r.error });
    res.set({
      "Content-Type": r.mime,
      "Content-Disposition": `attachment; filename="${r.filename}"`,
      "Cache-Control": "no-store",
    });
    res.send(r.buffer);
  } catch (err) {
    console.error("Export failed:", err);
    res.status(500).json({ error: "Could not create the file. Please try again." });
  }
});

app.post("/api/feedback", (req, res) => {
  const { responseId, rating, comment, question, topic, mode } = req.body || {};
  if (!["up", "down"].includes(rating)) return res.status(400).json({ error: "rating must be 'up' or 'down'" });
  const entry = {
    at: new Date().toISOString(),
    rating,
    responseId: typeof responseId === "string" ? responseId.slice(0, 200) : null,
    topic: typeof topic === "string" ? topic.slice(0, 40) : null,
    mode: typeof mode === "string" ? mode.slice(0, 40) : null,
    question: typeof question === "string" ? question.slice(0, 1000) : null,
    comment: typeof comment === "string" ? comment.slice(0, 1000) : null,
  };
  fs.mkdirSync(path.dirname(FEEDBACK_FILE), { recursive: true });
  fs.appendFileSync(FEEDBACK_FILE, JSON.stringify(entry) + "\n");
  res.json({ ok: true });
});

app.listen(PORT, () => {
  const cfg = getConfig();
  const on = (b) => (b ? "on" : "off");
  console.log(`Big Data Analytics Chatbot running at http://localhost:${PORT}`);
  console.log(`  Course notes indexed: ${loadIndex().N} sections`);
  if (!loadIndex().N) console.warn("  WARNING: no course notes were loaded. Check that the notes/ folder contains the .md files.");
  if (!cfg.hasKey) console.log("  AI: OFF (offline mode). Set OPENAI_API_KEY or GEMINI_API_KEY in .env to enable AI answers.");
  else if (cfg.provider === "gemini") {
    const builtins = cfg.features.codeInterpreter || cfg.features.webSearch;
    console.log(`  AI provider: Google Gemini (${cfg.model})`);
    console.log(`  Function calling: ${builtins ? "off (Gemini can't combine it with code execution / Google Search)" : "on"} | Embeddings: ${on(cfg.features.embeddings)} | Code execution: ${on(cfg.features.codeInterpreter)} | Google Search: ${on(cfg.features.webSearch)}`);
  } else {
    console.log(`  AI provider: OpenAI (${cfg.model})`);
    console.log(`  File Search: ${cfg.features.fileSearch ? "on (" + cfg.vectorStoreId + ")" : "off - using local keyword + embeddings retrieval"}`);
    console.log(`  Embeddings: ${on(cfg.features.embeddings)} | Moderation: ${on(cfg.features.moderation)} | Code Interpreter: ${on(cfg.features.codeInterpreter)} | Web search: ${on(cfg.features.webSearch)}`);
  }
});
