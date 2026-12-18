// The chatbot pipeline (OpenAI by default; Google Gemini is an alternative, see gemini.js).
// It follows the application phases:
//   1. UI                 -> public/ (web chat interface, not OpenAI)
//   2. Prompt and context -> Responses API (instructions built from detected topic + answer mode)
//   3. Notes retrieval    -> File Search (hosted vector store) or local keyword + embeddings retrieval
//   4. Code/calculation   -> Code Interpreter when enabled, otherwise the app-runtime `calculate` function
//   5. Safety             -> Moderation API on the user's input
//   6. Response           -> Responses API (with function calling loop), formatted as Markdown

import OpenAI from "openai";
import { getConfig } from "./config.js";
import { TOPICS, TOPIC_IDS, topicLabel, detectTopic, detectMode, MODES } from "./topics.js";
import { searchNotes } from "./retrieval.js";
import { calculate } from "./calculator.js";
import { offlineAnswer } from "./offline.js";
import { geminiChat, geminiEmbedder, GeminiError } from "./gemini.js";

let client = null;
const openai = () => (client ??= new OpenAI());

const MAX_TOOL_ROUNDS = 6;
const MAX_MESSAGE = 6000;
const MAX_CODE = 12000;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const MODE_GUIDE = {
  concept: `Explain the concept step by step:
1. A one- or two-sentence plain-language definition.
2. "### How it works" — a numbered, stepwise explanation (diagram-like flows with arrows are welcome).
3. "### Example" — one short, concrete example (code or numbers) relevant to Big Data.
4. "### Key points" — 3–5 bullet takeaways an exam answer should mention.`,
  example: `Give a worked example:
1. State the problem/assumptions briefly.
2. "### Step-by-step" — numbered steps. Show every calculation (and verify each number with the calculate tool).
3. Put code in fenced blocks with a language tag (python, sql, bash, java, scala, javascript).
4. "### Expected output" — the output in a fenced block tagged \`output\`.
5. "### Why it works" — 2–3 sentences.`,
  practice: `Create practice material:
1. "### Questions" — 4 numbered questions from easy to hard: mix a concept question, a calculation, a code/query question and a scenario/design question.
2. "### Answers" — numbered answers with short stepwise working (verify any number with the calculate tool).
Do not show answers inside the Questions section. If the student submitted an answer, grade it first ("### Feedback") with what was right, what was missing, and a model answer.`,
  troubleshoot: `Troubleshoot the problem:
1. "### Diagnosis" — what the error/symptom means in one or two sentences.
2. "### Likely causes" — ranked, most likely first.
3. "### Fix" — numbered steps with exact commands/config/code changes in fenced blocks. If the student shared code, show the corrected code in full or as a clear diff.
4. "### Verify" — how to confirm it is fixed.
5. "### Prevent it" — one or two habits/settings to avoid it next time.`,
};

function buildInstructions({ topic, mode, cfg, retrievalMode }) {
  const topicLine = topic ? `The detected topic is **${topicLabel(topic)}**.` : "No specific topic was detected; infer it from the question.";
  const geminiBuiltins = cfg.features.gemini && (cfg.features.codeInterpreter || cfg.features.webSearch);
  const validation = cfg.features.codeInterpreter && geminiBuiltins
    ? "Use code execution to run small Python snippets that check every calculation or demonstrate logic (simulate Spark/MapReduce logic with plain Python, because Spark/Hadoop are not installed there)."
    : geminiBuiltins
    ? "Show every calculation step explicitly and double-check the arithmetic. Do not claim to have executed code; label code outputs as expected output."
    : cfg.features.codeInterpreter
    ? "Use the code_interpreter tool to run small Python snippets that check calculations or demonstrate logic (simulate Spark/MapReduce logic with plain Python or pandas, because Spark/Hadoop are not installed there). Use the calculate tool for quick arithmetic."
    : "Whenever your answer contains arithmetic (storage sizes, block counts, partitions, metrics, statistics), call the calculate tool to verify each result before stating it. Do not claim to have executed code; label code outputs as expected output.";
  const retrieval = retrievalMode === "file_search"
    ? "Use the file_search tool to look up the course notes before answering."
    : geminiBuiltins
    ? "Relevant course notes are provided below as [1], [2], …."
    : "Relevant course notes are provided as [1], [2], …; call search_course_notes if you need more.";
  return `You are "BDA Tutor", a friendly, precise Big Data Analytics teaching assistant for university students.
You help with concept explanations, examples, practice and troubleshooting across: ${TOPICS.map((t) => t.label).join(", ")}.

Searching strategy (follow it): detect topic → retrieve relevant notes/examples → answer with a stepwise explanation → validate code/calculations where suitable.
${topicLine} The answer mode is **${MODES[mode]}**.
${retrieval}
Ground your answer in the course notes when they are relevant and cite them inline like [1] or [2]. If the notes do not cover the question, say "(beyond the course notes)" once and answer from well-established knowledge. Never invent citations.
${validation}
${cfg.features.webSearch ? "Use web search only for things that change over time (latest versions, release features) or are missing from the notes; cite the sources." : ""}

Answer format (Markdown):
${MODE_GUIDE[mode]}

Style: clear, exam-friendly, concise (usually under 450 words unless code is needed). Use correct technical terms and define them on first use. Use Markdown tables for comparisons.
If the question is unrelated to Big Data Analytics, data engineering, databases, statistics or programming for data, briefly say what you can help with and suggest a related Big Data question instead.`;
}

const FUNCTION_TOOLS = {
  calculate: {
    type: "function",
    name: "calculate",
    description: "Evaluate an arithmetic expression exactly, to verify numbers in an answer (storage sizing, block counts, partitions, metrics, statistics). Supports + - * / % ^, parentheses, sqrt, ceil, floor, round, log, log2, ln, exp, min, max, pow, pi, e, and storage units after numbers (KB, MB, GB, TB, PB, binary).",
    parameters: {
      type: "object",
      properties: { expression: { type: "string", description: "e.g. ceil(700/128)*3 or 1 TB / 128 MB" } },
      required: ["expression"],
      additionalProperties: false,
    },
    strict: true,
  },
  search_course_notes: {
    type: "function",
    name: "search_course_notes",
    description: "Search the Big Data Analytics course notes (concepts, worked examples, practice questions, troubleshooting) by keyword and semantic similarity.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to look up" },
        topic: { type: "string", enum: ["any", ...TOPIC_IDS], description: "Restrict/boost a topic, or 'any'" },
      },
      required: ["query", "topic"],
      additionalProperties: false,
    },
    strict: true,
  },
};

function formatNotesContext(results) {
  if (!results.length) return "No matching course notes were found for this question.";
  return "Retrieved course notes (cite by number):\n\n" + results
    .map((r, i) => `[${i + 1}] ${r.doc} — ${r.heading}\n${r.text}`)
    .join("\n\n---\n\n");
}

function validateRequest(body) {
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const code = typeof body?.code === "string" ? body.code.replace(/\s+$/, "") : "";
  if (!message && !code) return { error: "Type a question or paste some code." };
  if (message.length > MAX_MESSAGE) return { error: `Question is too long (max ${MAX_MESSAGE} characters).` };
  if (code.length > MAX_CODE) return { error: `Code is too long (max ${MAX_CODE} characters).` };
  const codeLanguage = /^[a-z0-9+#-]{1,20}$/i.test(body?.codeLanguage || "") ? body.codeLanguage : "";
  const topic = TOPIC_IDS.includes(body?.topic) ? body.topic : null;
  const mode = MODES[body?.mode] ? body.mode : null;
  let image = null;
  if (typeof body?.image === "string" && body.image) {
    if (!/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(body.image)) return { error: "Image must be a PNG, JPEG, WEBP or GIF." };
    if (body.image.length * 0.75 > MAX_IMAGE_BYTES) return { error: "Image is too large (max 4 MB)." };
    image = body.image;
  }
  const previousResponseId = /^(resp|gem)_[A-Za-z0-9_-]{1,200}$/.test(body?.previousResponseId || "") ? body.previousResponseId : null;
  return { message, code, codeLanguage, topic, mode, image, previousResponseId };
}

async function moderate(cfg, text, image) {
  const input = [{ type: "text", text }];
  if (image) input.push({ type: "image_url", image_url: { url: image } });
  const res = await openai().moderations.create({ model: cfg.moderationModel, input });
  const r = res.results[0];
  const categories = Object.entries(r.categories || {}).filter(([, v]) => v).map(([k]) => k);
  return { flagged: r.flagged, categories };
}

// Pulls citations, code-interpreter runs and tool usage out of every response in the tool loop.
function collectArtifacts(responses, localSources) {
  const sources = localSources.map((s, i) => ({ n: i + 1, type: "note", title: s.heading, doc: s.doc, file: s.file, kind: s.kind, score: s.score, snippet: s.text.slice(0, 600) }));
  const validations = [];
  const tools = new Set();
  const seen = new Set(sources.map((s) => `${s.file}|${s.title}`));
  for (const resp of responses) {
    for (const item of resp.output || []) {
      if (item.type === "file_search_call") {
        tools.add("File Search");
        for (const r of item.results || []) {
          const key = `${r.filename}|${(r.text || "").slice(0, 40)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          sources.push({ n: sources.length + 1, type: "file", title: r.filename, file: r.filename, score: r.score != null ? +r.score.toFixed(3) : null, snippet: (r.text || "").slice(0, 600) });
        }
      } else if (item.type === "web_search_call") {
        tools.add("Web search");
      } else if (item.type === "code_interpreter_call") {
        tools.add("Code Interpreter");
        validations.push({
          type: "code_interpreter",
          code: item.code || "",
          logs: (item.outputs || []).filter((o) => o.type === "logs").map((o) => o.logs).join("\n"),
          images: (item.outputs || []).filter((o) => o.type === "image").map((o) => o.url),
        });
      } else if (item.type === "function_call") {
        tools.add(item.name === "calculate" ? "Function calling: calculate" : "Function calling: search_course_notes");
      } else if (item.type === "message") {
        for (const part of item.content || []) {
          for (const a of part.annotations || []) {
            if (a.type === "url_citation" && !seen.has(a.url)) {
              seen.add(a.url);
              sources.push({ n: sources.length + 1, type: "web", title: a.title || a.url, url: a.url });
            } else if (a.type === "file_citation" && a.filename && !sources.some((s) => s.file === a.filename)) {
              sources.push({ n: sources.length + 1, type: "file", title: a.filename, file: a.filename });
            }
          }
        }
      }
    }
  }
  return { sources, validations, tools: [...tools] };
}

function embedderFor(cfg) {
  if (!cfg.features.embeddings) return null;
  if (cfg.provider === "gemini") return geminiEmbedder(cfg);
  return {
    model: cfg.embeddingModel,
    embed: async (texts) => (await openai().embeddings.create({ model: cfg.embeddingModel, input: texts })).data.map((d) => d.embedding),
  };
}

function blockedAnswer(topicInfo, modeInfo, moderation, detail, tools) {
  return { status: 200, body: {
    answer: "I can't help with that request because it was flagged by the safety check" + (detail ? ` (${detail})` : "") +
      ".\n\nI'm here for Big Data Analytics: concepts, examples, practice questions and troubleshooting. Try asking something like *\"Explain how HDFS replication works\"*.",
    topic: topicInfo, mode: modeInfo, sources: [], validations: [], tools, moderation, offline: false, blocked: true,
  } };
}

export async function chat(body) {
  const req = validateRequest(body);
  if (req.error) return { status: 400, body: { error: req.error } };
  const cfg = getConfig();

  const fullText = [req.message, req.code].filter(Boolean).join("\n\n");
  // Phase: detect topic (user's selector wins) and answer mode.
  const detected = detectTopic(fullText);
  const topic = req.topic || detected.topic;
  const mode = req.mode || detectMode(req.message, Boolean(req.code));
  const topicInfo = { id: topic, label: topicLabel(topic), auto: !req.topic, confidence: req.topic ? 1 : detected.confidence };
  const modeInfo = { id: mode, label: MODES[mode], auto: !req.mode };

  // Phase: safety.
  let moderation = { checked: false, flagged: false };
  if (cfg.features.openai && cfg.features.moderation) {
    try {
      moderation = { checked: true, ...(await moderate(cfg, fullText, req.image)) };
    } catch (err) {
      console.warn("Moderation check failed:", err.message);
    }
    if (moderation.flagged) return blockedAnswer(topicInfo, modeInfo, moderation, moderation.categories.join(", "), ["Moderation"]);
  }

  // Phase: notes retrieval (local hybrid search; also powers the side panel and offline mode).
  const retrievalMode = cfg.features.fileSearch ? "file_search" : "local";
  const embedder = embedderFor(cfg);
  const { results: notes, method } = await searchNotes(fullText, { topic, mode, k: 4, embedder });

  // No keyword matched: fall back to the topic of the best-matching note.
  if (!topicInfo.id && notes.length) {
    Object.assign(topicInfo, { id: notes[0].topic, label: topicLabel(notes[0].topic), confidence: 0.5 });
  }

  if (!cfg.hasKey) {
    return { status: 200, body: offlineAnswer({ req, topicInfo, modeInfo, notes, method, reason: "no-key" }) };
  }

  if (cfg.provider === "gemini") return runGemini({ cfg, req, topic, mode, topicInfo, modeInfo, notes, method, embedder });

  // Phase: prompt and context -> Responses API with tools.
  const tools = [FUNCTION_TOOLS.calculate];
  const include = [];
  if (retrievalMode === "file_search") {
    tools.push({ type: "file_search", vector_store_ids: [cfg.vectorStoreId], max_num_results: 6 });
    include.push("file_search_call.results");
  } else {
    tools.push(FUNCTION_TOOLS.search_course_notes);
  }
  if (cfg.features.codeInterpreter) {
    tools.push({ type: "code_interpreter", container: { type: "auto" } });
    include.push("code_interpreter_call.outputs");
  }
  if (cfg.features.webSearch) tools.push({ type: "web_search" });

  const instructions = buildInstructions({ topic: topicInfo.id, mode, cfg, retrievalMode });
  const userText = req.code
    ? `${req.message || "Please review this code and help me fix any problems."}\n\nMy code:\n\`\`\`${req.codeLanguage}\n${req.code}\n\`\`\``
    : req.message;
  const userContent = [{ type: "input_text", text: userText }];
  if (req.image) userContent.push({ type: "input_image", image_url: req.image, detail: "auto" });

  const input = [];
  // Local notes go in as context; with File Search the model retrieves them itself.
  const localSources = retrievalMode === "local" ? notes : [];
  if (retrievalMode === "local") input.push({ role: "developer", content: formatNotesContext(notes) });
  input.push({ role: "user", content: userContent });

  const responses = [];
  const extraNotes = [];
  const calcLog = [];
  try {
    let resp = await openai().responses.create({
      model: cfg.model, instructions, input, tools, include: include.length ? include : undefined,
      previous_response_id: req.previousResponseId || undefined, store: true,
    });
    responses.push(resp);

    // Function-calling loop: run app-side tools and hand their results back.
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const calls = (resp.output || []).filter((o) => o.type === "function_call");
      if (!calls.length) break;
      const outputs = [];
      for (const call of calls) {
        let args = {};
        try { args = JSON.parse(call.arguments || "{}"); } catch { /* handled below */ }
        let result;
        if (call.name === "calculate") {
          result = calculate(String(args.expression ?? ""));
          calcLog.push({ type: "calculation", ...result });
        } else if (call.name === "search_course_notes") {
          const found = await searchNotes(String(args.query ?? ""), {
            topic: args.topic && args.topic !== "any" ? args.topic : topic, k: 3, embedder,
          });
          const offset = localSources.length + extraNotes.length;
          const fresh = found.results.filter((r) => ![...localSources, ...extraNotes].some((s) => s.id === r.id));
          extraNotes.push(...fresh);
          result = fresh.length
            ? { notes: fresh.map((r, i) => ({ cite: `[${offset + i + 1}]`, title: `${r.doc} — ${r.heading}`, text: r.text })) }
            : { notes: [], message: "No additional notes found beyond those already provided." };
        } else {
          result = { error: `Unknown function ${call.name}` };
        }
        outputs.push({ type: "function_call_output", call_id: call.call_id, output: JSON.stringify(result) });
      }
      resp = await openai().responses.create({
        model: cfg.model, instructions, tools, include: include.length ? include : undefined,
        previous_response_id: resp.id, input: outputs, store: true,
      });
      responses.push(resp);
    }

    const answer = (resp.output_text || "").trim() || "Sorry, I couldn't produce an answer. Please try rephrasing the question.";
    const { sources, validations, tools: used } = collectArtifacts(responses, [...localSources, ...extraNotes]);
    validations.unshift(...calcLog);
    if (moderation.checked) used.unshift("Moderation");
    used.unshift("Responses API");
    return { status: 200, body: {
      answer, topic: topicInfo, mode: modeInfo, sources, validations, tools: used,
      retrieval: retrievalMode === "file_search" ? "OpenAI File Search (vector store)" : method,
      responseId: resp.id, model: resp.model, moderation, offline: false,
    } };
  } catch (err) {
    const status = err?.status;
    console.error("OpenAI request failed:", status || "", err?.message);
    const reason = status === 401 ? "bad-key"
      : status === 429 && (err?.code === "insufficient_quota" || /quota/i.test(err?.message || "")) ? "no-quota"
      : status === 429 ? "rate-limit" : "api-error";
    // If the previous turn is gone (expired / not stored), the client should start a fresh thread.
    if (req.previousResponseId && status === 404) {
      return { status: 409, body: { error: "This conversation expired on the server. Starting a new thread — please send your question again.", resetThread: true } };
    }
    return { status: 200, body: offlineAnswer({ req, topicInfo, modeInfo, notes, method, reason, detail: err?.message, provider: "OpenAI" }) };
  }
}

async function runGemini({ cfg, req, topic, mode, topicInfo, modeInfo, notes, method, embedder }) {
  const instructions = buildInstructions({ topic: topicInfo.id, mode, cfg, retrievalMode: "local" });
  try {
    const r = await geminiChat({
      cfg, req, instructions, notesContext: formatNotesContext(notes), localSources: notes, topic, topicIds: TOPIC_IDS, embedder,
    });
    const moderation = { checked: true, flagged: Boolean(r.blocked), categories: r.blocked ? [r.blocked] : [], by: "Gemini safety filters" };
    if (r.blocked) return blockedAnswer(topicInfo, modeInfo, moderation, r.blocked.toLowerCase().replace(/_/g, " "), ["Gemini API", "Safety filters"]);
    const all = [...notes, ...r.extraNotes];
    const sources = all.map((s, i) => ({ n: i + 1, type: "note", title: s.heading, doc: s.doc, file: s.file, kind: s.kind, score: s.score, snippet: s.text.slice(0, 600) }));
    for (const w of r.webSources) sources.push({ n: sources.length + 1, type: "web", title: w.title, url: w.url });
    return { status: 200, body: {
      answer: r.text || "Sorry, I couldn't produce an answer. Please try rephrasing the question.",
      topic: topicInfo, mode: modeInfo, sources, validations: r.validations, tools: r.tools,
      retrieval: method, responseId: r.responseId, model: r.fallback ? `${r.model} (backup: ${cfg.model} was busy)` : r.model, moderation, offline: false,
    } };
  } catch (err) {
    const status = err instanceof GeminiError ? err.status : 500;
    console.error("Gemini request failed:", status, err?.message);
    if (req.previousResponseId && status === 404 && /history/i.test(err.message)) {
      return { status: 409, body: { error: "This conversation expired on the server. Starting a new thread — please send your question again.", resetThread: true } };
    }
    const reason = status === 429 ? "gemini-limit"
      : (status === 400 && /api key/i.test(err.message)) || status === 401 || status === 403 ? "bad-key"
      : status === 404 ? "bad-model" : "api-error";
    return { status: 200, body: offlineAnswer({ req, topicInfo, modeInfo, notes, method, reason, detail: err?.message, provider: "Gemini", model: cfg.model }) };
  }
}
