// "Retrieve relevant notes/examples by keyword and semantic similarity".
// Notes in notes/*.md are split into chunks at "## " headings. Each query is scored with
//   - BM25 keyword relevance (always available, works offline), and
//   - cosine similarity of OpenAI embeddings (when OPENAI_API_KEY is set),
// combined into one hybrid score, with a boost for chunks of the detected topic.
// (When OPENAI_VECTOR_STORE_ID is set the model also uses the hosted File Search tool; see chat.js.)
// Embeddings come from OpenAI or Gemini, whichever provider is configured.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const NOTES_DIR = path.join(root, "notes");
const CACHE_FILE = path.join(root, ".cache", "embeddings.json");

const STOP = new Set(("a an the and or but if of to in on at by for with from as is are was were be been being it its this that " +
  "these those what which who whom how why when where do does did can could should would will shall may might i you we they he " +
  "she me my your our their them us explain tell about give show please into than then so not no yes also just using use").split(" "));

export function tokenize(text) {
  return text.toLowerCase().replace(/[^a-z0-9+#.\s-]/g, " ").split(/\s+/)
    .map((w) => w.replace(/^[.\-]+|[.\-]+$/g, ""))
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)); // light stemming
}

export function parseNotesFile(file) {
  // Normalise Windows (CRLF) line endings and a UTF-8 BOM, e.g. after a git checkout on Windows.
  const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n/);
  const meta = {};
  if (fm) for (const line of fm[1].split("\n")) { const [k, ...v] = line.split(":"); meta[k.trim()] = v.join(":").trim(); }
  const body = fm ? raw.slice(fm[0].length) : raw;
  const chunks = [];
  for (const part of body.split(/\n(?=## )/)) {
    const m = part.match(/^## (.+)\n([\s\S]*)$/);
    if (!m) continue;
    const heading = m[1].trim();
    const kind = (heading.match(/^(Concept|Example|Practice|Troubleshooting)/i)?.[1] || "concept").toLowerCase();
    chunks.push({
      id: `${path.basename(file, ".md")}#${chunks.length + 1}`,
      file: path.basename(file),
      topic: meta.topic || "general",
      doc: meta.title || path.basename(file),
      heading,
      kind: kind === "troubleshooting" ? "troubleshoot" : kind,
      text: m[2].trim(),
    });
  }
  return chunks;
}

let INDEX = null;
let embeddingsPausedUntil = 0;

export function loadIndex() {
  if (INDEX) return INDEX;
  const files = fs.readdirSync(NOTES_DIR).filter((f) => f.endsWith(".md")).sort();
  const chunks = files.flatMap((f) => parseNotesFile(path.join(NOTES_DIR, f)));
  const df = new Map();
  for (const c of chunks) {
    c.tokens = tokenize(`${c.heading} ${c.heading} ${c.text}`); // heading counted twice = extra weight
    c.tf = new Map();
    for (const t of c.tokens) c.tf.set(t, (c.tf.get(t) || 0) + 1);
    for (const t of c.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  }
  const avgLen = chunks.reduce((n, c) => n + c.tokens.length, 0) / Math.max(chunks.length, 1);
  INDEX = { chunks, df, avgLen, N: chunks.length, embeddings: null };
  return INDEX;
}

function bm25(index, queryTokens, chunk, k1 = 1.4, b = 0.75) {
  let score = 0;
  for (const q of new Set(queryTokens)) {
    const f = chunk.tf.get(q);
    if (!f) continue;
    const n = index.df.get(q) || 0;
    const idf = Math.log(1 + (index.N - n + 0.5) / (n + 0.5));
    score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * chunk.tokens.length) / index.avgLen)));
  }
  return score;
}

const cosine = (a, b) => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
};

const hash = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 16);

// Embeds every chunk once (cached on disk by content hash), so later startups cost nothing.
// `embedder` is { model, embed(texts, kind) -> Promise<number[][]> } for OpenAI or Gemini.
async function ensureEmbeddings(index, embedder) {
  if (index.embeddings && index.embeddingModel === embedder.model) return index.embeddings;
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")); } catch { /* no cache yet */ }
  if (cache.model !== embedder.model) cache = { model: embedder.model, vectors: {} };
  const todo = index.chunks.filter((c) => !cache.vectors[hash(c.heading + c.text)]);
  for (let i = 0; i < todo.length; i += 64) {
    const batch = todo.slice(i, i + 64);
    const vectors = await embedder.embed(batch.map((c) => `${c.doc} — ${c.heading}\n${c.text}`.slice(0, 8000)), "document");
    vectors.forEach((v, j) => { cache.vectors[hash(batch[j].heading + batch[j].text)] = v; });
  }
  if (todo.length) {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
  }
  index.embeddings = index.chunks.map((c) => cache.vectors[hash(c.heading + c.text)]);
  index.embeddingModel = embedder.model;
  return index.embeddings;
}

/**
 * Hybrid search over the course notes.
 * @param {string} query
 * @param {{topic?: string|null, mode?: string, k?: number, embedder?: {model: string, embed: Function}|null}} opts
 * @returns {Promise<{results: Array, method: string}>}
 */
export async function searchNotes(query, { topic = null, mode = null, k = 4, embedder = null } = {}) {
  const index = loadIndex();
  const qTokens = tokenize(query);
  const kw = index.chunks.map((c) => bm25(index, qTokens, c));
  const maxKw = Math.max(...kw, 1e-9);

  let sem = null;
  let method = "keyword (BM25)";
  if (embedder && Date.now() < embeddingsPausedUntil) embedder = null; // recent failure: keyword search only
  if (embedder) {
    try {
      const vectors = await ensureEmbeddings(index, embedder);
      const [q] = await embedder.embed([query.slice(0, 8000)], "query");
      sem = vectors.map((v) => (v ? cosine(q, v) : 0));
      method = "hybrid (BM25 + embeddings)";
    } catch (err) {
      // Don't make every question wait for a failing embeddings service: pause it for 10 minutes.
      embeddingsPausedUntil = Date.now() + 10 * 60 * 1000;
      console.warn("Embeddings unavailable, using keyword search only for 10 minutes:", err.message);
    }
  }

  const scored = index.chunks.map((c, i) => {
    let s = sem ? 0.45 * (kw[i] / maxKw) + 0.55 * Math.max(sem[i], 0) : kw[i] / maxKw;
    if (topic && c.topic === topic) s *= 1.25;
    if (mode && c.kind === mode) s *= 1.15;
    return { chunk: c, score: s, keyword: kw[i] };
  });
  const ranked = scored
    .filter((r) => r.keyword > 0 || (sem && r.score > 0.3))
    .sort((a, b) => b.score - a.score);
  const top = ranked[0]?.score ?? 0;
  const results = ranked
    .filter((r) => r.score >= top * 0.3) // drop weak matches relative to the best one
    .slice(0, k)
    .map(({ chunk, score }) => ({
      id: chunk.id, file: chunk.file, topic: chunk.topic, doc: chunk.doc, heading: chunk.heading,
      kind: chunk.kind, score: +score.toFixed(3), text: chunk.text,
    }));
  return { results, method };
}

// Chunks for a topic and kind (used to serve practice questions / examples directly).
export function chunksFor(topic, kind) {
  return loadIndex().chunks.filter((c) => (!topic || c.topic === topic) && (!kind || c.kind === kind));
}
