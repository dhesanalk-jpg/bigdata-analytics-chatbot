// Tests the connection from Node.js to the Gemini API and times each step.
// Usage: npm run check-gemini      (reads GEMINI_API_KEY and GEMINI_MODEL from .env)
// It never prints the API key.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
try {
  for (const line of fs.readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/(^|\s+)#.*$/, "").replace(/^(['"])(.*)\1$/, "$2");
  }
} catch { console.log("No .env file found in", root); }

const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
const model = process.env.GEMINI_MODEL || "gemini-flash-latest";
const embedModel = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
const base = (process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");

console.log(`Node.js ${process.version} on ${process.platform}`);
const proxies = ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"].filter((v) => process.env[v]);
console.log(`Proxy variables: ${proxies.length ? proxies.map((v) => `${v}=${process.env[v].replace(/\/\/[^@/]*@/, "//***@")}`).join(", ") : "none"}`);
console.log(`GEMINI_API_KEY: ${key ? `set (${key.length} characters)` : "MISSING"}`);
console.log(`Model: ${model}\n`);
if (!key) process.exit(1);

async function step(name, url, body, timeoutMs = Number(process.env.CHECK_TIMEOUT_MS) || 45_000) {
  const t = Date.now();
  try {
    const res = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => ({}));
    const secs = ((Date.now() - t) / 1000).toFixed(1);
    if (!res.ok) {
      console.log(`✗ ${name}: HTTP ${res.status} after ${secs}s — ${data?.error?.message || "no message"}`);
      return null;
    }
    console.log(`✓ ${name}: OK in ${secs}s`);
    return data;
  } catch (err) {
    const secs = ((Date.now() - t) / 1000).toFixed(1);
    const why = err.name === "TimeoutError" ? `no reply after ${secs}s` : `${err.cause?.code || err.cause?.message || err.message} after ${secs}s`;
    console.log(`✗ ${name}: ${why}`);
    return null;
  }
}

const list = await step("1. Reach Google (list models)", `${base}/models?pageSize=5`);
const gen = await step("2. Short answer", `${base}/models/${encodeURIComponent(model)}:generateContent`, {
  contents: [{ role: "user", parts: [{ text: "Reply with just the word OK." }] }],
});
if (gen) {
  const text = (gen.candidates?.[0]?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim();
  console.log(`   model replied: ${JSON.stringify(text.slice(0, 40))}  (finishReason: ${gen.candidates?.[0]?.finishReason})`);
}
await step("3. Answer with a function tool", `${base}/models/${encodeURIComponent(model)}:generateContent`, {
  contents: [{ role: "user", parts: [{ text: "What is ceil(700/128)*3? Use the calculate tool." }] }],
  tools: [{ functionDeclarations: [{ name: "calculate", description: "Evaluate arithmetic", parameters: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] } }] }],
});
await step("4. Embeddings", `${base}/models/${encodeURIComponent(embedModel)}:batchEmbedContents`, {
  requests: [{ model: `models/${embedModel}`, content: { parts: [{ text: "HDFS replication" }] } }],
}, Number(process.env.CHECK_TIMEOUT_MS) || 20_000);

// The chatbot switches to these when the main model is busy (see GEMINI_FALLBACK_MODELS).
const fallbacks = (process.env.GEMINI_FALLBACK_MODELS ?? "gemini-2.5-flash,gemini-flash-lite-latest")
  .split(",").map((m) => m.trim()).filter((m) => m && m !== model);
let n = 5;
for (const fb of fallbacks) {
  await step(`${n++}. Backup model ${fb}`, `${base}/models/${encodeURIComponent(fb)}:generateContent`, {
    contents: [{ role: "user", parts: [{ text: "What is ceil(700/128)*3? Use the calculate tool." }] }],
    tools: [{ functionDeclarations: [{ name: "calculate", description: "Evaluate arithmetic", parameters: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] } }] }],
  });
}

console.log("\nCopy everything above and send it to whoever is helping you (it does not contain your key).");
if (list && !gen) console.log("Tip: step 1 worked but step 2 didn't — Google is reachable, so the model is slow or overloaded. If a backup model above shows ✓, set GEMINI_MODEL to it in .env.");
if (!list) console.log("Tip: Node.js can't reach Google. On a college/office network, try another network (e.g. a phone hotspot) to confirm.");
