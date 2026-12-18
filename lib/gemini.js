// Google Gemini provider (free tier available at https://aistudio.google.com/apikey).
// Same pipeline as the OpenAI path, with Gemini equivalents for each tool:
//   Responses API      -> generateContent (conversation history kept on this server)
//   Function calling   -> functionDeclarations: calculate, search_course_notes
//   Code Interpreter   -> code_execution tool        (ENABLE_CODE_INTERPRETER=true)
//   Web search         -> google_search grounding    (ENABLE_WEB_SEARCH=true)
//   Moderation         -> Gemini's built-in safety filters
//   Embeddings         -> gemini-embedding-001
//   Vision             -> inlineData image parts

import crypto from "node:crypto";
import { calculate } from "./calculator.js";
import { searchNotes } from "./retrieval.js";

const MAX_TOOL_ROUNDS = 6;

export class GeminiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = new Set([500, 502, 503, 504]);

// One request to the Gemini REST API.
// - "Model is overloaded" (5xx) answers are retried twice with a short back-off (common on the free tier).
// - A dropped connection is retried once.
// - A timeout is NOT retried: waiting again rarely helps and the user would wait minutes.
async function call(cfg, pathAndMethod, body, { timeoutMs = 60_000 } = {}) {
  const what = pathAndMethod.split(":").pop();
  let lastErr;
  let networkRetried = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(attempt === 1 ? 1500 : 4000);
    const started = Date.now();
    let res;
    try {
      res = await fetch(`${cfg.geminiBaseUrl}/${pathAndMethod}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.geminiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      if (err.name === "TimeoutError") {
        console.warn(`Gemini ${what}: no reply after ${secs}s`);
        throw new GeminiError(504, `Could not reach the Gemini API (no reply after ${Math.round(timeoutMs / 1000)}s). Run "npm run check-gemini" to test the connection.`);
      }
      const code = err.cause?.code || err.cause?.message || err.message;
      console.warn(`Gemini ${what}: connection failed after ${secs}s (${code})`);
      lastErr = new GeminiError(502, `Could not reach the Gemini API (${code}). Run "npm run check-gemini" to test the connection.`);
      if (networkRetried) break;
      networkRetried = true;
      continue;
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const secs = (Date.now() - started) / 1000;
      if (secs > 20) console.warn(`Gemini ${what}: slow reply (${secs.toFixed(1)}s)`);
      return data;
    }
    lastErr = new GeminiError(res.status, data?.error?.message || `Gemini error (${res.status})`);
    if (!RETRYABLE.has(res.status)) break;
  }
  throw lastErr;
}

// Embeddings for local retrieval.
export function geminiEmbedder(cfg) {
  const model = cfg.embeddingModel;
  return {
    model: `gemini:${model}`,
    async embed(texts, kind) {
      const taskType = kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT";
      const out = [];
      for (let i = 0; i < texts.length; i += 100) {
        const data = await call(cfg, `models/${encodeURIComponent(model)}:batchEmbedContents`, {
          requests: texts.slice(i, i + 100).map((text) => ({ model: `models/${model}`, content: { parts: [{ text }] }, taskType })),
        }, { timeoutMs: 20_000 });
        out.push(...data.embeddings.map((e) => e.values));
      }
      return out;
    },
  };
}

// Conversation history: Gemini is stateless, so each answer's full history is stored under its own id.
// Regenerate re-sends the id of the turn before, so that turn's history is reused unchanged.
const HISTORY_TTL = 3 * 60 * 60 * 1000;
const HISTORY_MAX = 500;
const history = new Map();
function saveHistory(contents, model) {
  const id = `gem_${crypto.randomUUID().replace(/-/g, "")}`;
  history.set(id, { contents, model, at: Date.now() });
  const now = Date.now();
  for (const [k, v] of history) if (now - v.at > HISTORY_TTL || history.size > HISTORY_MAX) history.delete(k); else break;
  return id;
}
export function loadHistory(id, model) {
  const h = history.get(id);
  if (!h || Date.now() - h.at > HISTORY_TTL) return null;
  if (!model || h.model === model) return h.contents;
  // Continuing on a different model: drop the previous model's thought signatures.
  return h.contents.map((c) => ({ ...c, parts: c.parts.map(({ thoughtSignature, ...rest }) => rest) }));
}

const FUNCTION_DECLARATIONS = (topicIds) => [
  {
    name: "calculate",
    description: "Evaluate an arithmetic expression exactly, to verify numbers in an answer (storage sizing, block counts, partitions, metrics, statistics). Supports + - * / % ^, parentheses, sqrt, ceil, floor, round, log, log2, ln, exp, min, max, pow, pi, e, and storage units after numbers (KB, MB, GB, TB, PB, binary).",
    parameters: {
      type: "object",
      properties: { expression: { type: "string", description: "e.g. ceil(700/128)*3 or 1 TB / 128 MB" } },
      required: ["expression"],
    },
  },
  {
    name: "search_course_notes",
    description: "Search the Big Data Analytics course notes (concepts, worked examples, practice questions, troubleshooting) by keyword and semantic similarity.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to look up" },
        topic: { type: "string", enum: ["any", ...topicIds], description: "Restrict/boost a topic, or 'any'" },
      },
      required: ["query", "topic"],
    },
  },
];

/**
 * Runs one chat turn on Gemini.
 * Gemini does not allow app-defined functions together with its built-in tools in one request,
 * so when code execution or Google Search is enabled those are used instead of the functions.
 */
// Models tried in order. When one is overloaded (503), times out (504) or doesn't exist (404),
// the next one answers instead. Set GEMINI_FALLBACK_MODELS to change the list ("" turns it off).
export function modelChain(cfg) {
  const fallbacks = process.env.GEMINI_FALLBACK_MODELS ?? "gemini-2.5-flash,gemini-flash-lite-latest";
  return [...new Set([cfg.model, ...fallbacks.split(",").map((m) => m.trim()).filter(Boolean)])];
}
const TRY_NEXT_MODEL = new Set([404, 429, 500, 502, 503, 504]);

const busyUntil = new Map(); // model -> time until which it is skipped after being overloaded

export async function geminiChat(args) {
  const models = modelChain(args.cfg);
  const now = Date.now();
  // Skip models that were overloaded in the last few minutes (unless every model is marked busy).
  const ready = models.filter((m) => !(busyUntil.get(m) > now));
  const order = ready.length ? [...ready, ...models.filter((m) => !ready.includes(m))] : models;
  let lastErr;
  for (const model of order) {
    try {
      const result = await geminiChatOnce({ ...args, model });
      if (model !== models[0]) console.warn(`Gemini: ${models[0]} unavailable, answered with ${model}`);
      busyUntil.delete(model);
      return { ...result, model, fallback: model !== models[0] };
    } catch (err) {
      lastErr = err;
      // A missing conversation can't be fixed by another model; other errors (bad key, bad request) neither.
      if (!(err instanceof GeminiError) || !TRY_NEXT_MODEL.has(err.status) || /history/i.test(err.message)) throw err;
      if (err.status !== 404) busyUntil.set(model, Date.now() + 5 * 60 * 1000);
      console.warn(`Gemini: ${model} failed (${err.status}: ${err.message.slice(0, 80)}), trying the next model`);
    }
  }
  throw lastErr;
}

async function geminiChatOnce({ cfg, req, instructions, notesContext, localSources, topic, topicIds, embedder, model }) {
  const useBuiltins = cfg.features.codeInterpreter || cfg.features.webSearch;
  const tools = [];
  if (useBuiltins) {
    if (cfg.features.codeInterpreter) tools.push({ code_execution: {} });
    if (cfg.features.webSearch) tools.push({ google_search: {} });
  } else {
    tools.push({ functionDeclarations: FUNCTION_DECLARATIONS(topicIds) });
  }

  let contents = [];
  if (req.previousResponseId) {
    const prev = loadHistory(req.previousResponseId, model);
    if (!prev) throw new GeminiError(404, "Conversation history not found (the server was restarted or it expired).");
    contents = [...prev];
  }
  const userText = req.code
    ? `${req.message || "Please review this code and help me fix any problems."}\n\nMy code:\n\`\`\`${req.codeLanguage}\n${req.code}\n\`\`\``
    : req.message;
  const parts = [{ text: userText }];
  if (req.image) {
    const m = req.image.match(/^data:(image\/[a-z]+);base64,(.+)$/);
    if (m) parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
  }
  contents.push({ role: "user", parts });

  // Retrieved notes travel in the system instruction for this turn only, so history stays small.
  const systemText = `${instructions}\n\n${notesContext}${useBuiltins
    ? "\n\nNote: the calculate and search_course_notes functions are not available in this configuration; validate calculations with code execution instead."
    : ""}`;

  const calcLog = [];
  const extraNotes = [];
  const runs = [];
  const web = new Map();
  let usedFunctions = new Set();
  let text = "";
  let blocked = null;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const data = await call(cfg, `models/${encodeURIComponent(model)}:generateContent`, {
      systemInstruction: { parts: [{ text: systemText }] },
      contents,
      tools,
    }, { timeoutMs: 45_000 });
    if (data.promptFeedback?.blockReason) { blocked = data.promptFeedback.blockReason; break; }
    const cand = data.candidates?.[0];
    if (!cand) throw new GeminiError(502, "Gemini returned no answer.");
    if (cand.finishReason === "SAFETY" || cand.finishReason === "PROHIBITED_CONTENT") { blocked = cand.finishReason; break; }

    const content = cand.content || { role: "model", parts: [] };
    const cparts = content.parts || [];
    contents.push({ role: "model", parts: cparts });

    // Code execution runs come as executableCode followed by codeExecutionResult.
    for (const p of cparts) {
      if (p.executableCode) runs.push({ type: "code_interpreter", code: p.executableCode.code || "", logs: "", images: [] });
      if (p.codeExecutionResult && runs.length) runs[runs.length - 1].logs = p.codeExecutionResult.output || "";
    }
    for (const g of cand.groundingMetadata?.groundingChunks || []) {
      if (g.web?.uri && !web.has(g.web.uri)) web.set(g.web.uri, g.web.title || g.web.uri);
    }

    const calls = cparts.filter((p) => p.functionCall);
    if (!calls.length || round === MAX_TOOL_ROUNDS) {
      text = cparts.filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim();
      break;
    }

    const responses = [];
    for (const { functionCall: fc } of calls) {
      const args = fc.args || {};
      usedFunctions.add(fc.name);
      let result;
      if (fc.name === "calculate") {
        result = calculate(String(args.expression ?? ""));
        calcLog.push({ type: "calculation", ...result });
      } else if (fc.name === "search_course_notes") {
        const found = await searchNotes(String(args.query ?? ""), {
          topic: args.topic && args.topic !== "any" ? args.topic : topic, k: 3, embedder,
        });
        const known = [...localSources, ...extraNotes];
        const fresh = found.results.filter((r) => !known.some((s) => s.id === r.id));
        const offset = known.length;
        extraNotes.push(...fresh);
        result = fresh.length
          ? { notes: fresh.map((r, i) => ({ cite: `[${offset + i + 1}]`, title: `${r.doc} — ${r.heading}`, text: r.text })) }
          : { notes: [], message: "No additional notes found beyond those already provided." };
      } else {
        result = { error: `Unknown function ${fc.name}` };
      }
      responses.push({ functionResponse: { ...(fc.id ? { id: fc.id } : {}), name: fc.name, response: result } });
    }
    contents.push({ role: "user", parts: responses });
  }

  const tools_used = ["Gemini API", "Safety filters"];
  if (usedFunctions.has("calculate")) tools_used.push("Function calling: calculate");
  if (usedFunctions.has("search_course_notes")) tools_used.push("Function calling: search_course_notes");
  if (runs.length) tools_used.push("Code execution");
  if (web.size) tools_used.push("Google Search");

  return {
    blocked,
    text,
    responseId: blocked ? null : saveHistory(contents, model),
    extraNotes,
    validations: [...calcLog, ...runs],
    webSources: [...web].map(([url, title]) => ({ url, title })),
    tools: tools_used,
  };
}
