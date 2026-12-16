// Offline / fallback answers: used when no OPENAI_API_KEY is set or the API call fails.
// Answers straight from the retrieved course notes, following the same stepwise format.

import { findExpression } from "./calculator.js";
import { chunksFor } from "./retrieval.js";

const NOTICE = {
  "no-key": () => "**Offline mode** — no AI API key is configured, so this answer comes straight from the course notes. Add `OPENAI_API_KEY` or a free `GEMINI_API_KEY` to `.env` for full conversational answers.",
  "bad-key": (p) => `**Fallback answer** — the ${p} API key was rejected. Check the key in \`.env\`. Showing the course notes instead.`,
  "no-quota": () => "**Fallback answer** — your OpenAI account has no API credit left (429 insufficient_quota). Add credit at platform.openai.com → Settings → Billing, or use a free `GEMINI_API_KEY` instead. Showing the course notes instead.",
  "rate-limit": (p) => `**Fallback answer** — too many requests to the ${p} API right now (429). Wait a minute and press Regenerate. Showing the course notes instead.`,
  "gemini-limit": () => "**Fallback answer** — the Gemini free-tier limit was reached (429). Wait a minute (or until tomorrow for the daily limit) and press Regenerate. Showing the course notes instead.",
  "bad-model": (p, m) => `**Fallback answer** — the ${p} model \`${m}\` was not found. Set \`GEMINI_MODEL\` in \`.env\` to a current model name. Showing the course notes instead.`,
  "api-error": (p, m, d) => `**Fallback answer** — the ${p} API request failed${d ? ` (${d})` : ""}. Press Regenerate to try again. Showing the course notes instead.`,
};

// Moves "*Answer:* ..." lines out of practice notes into a separate "Answers" section.
function splitPractice(text) {
  const questions = [];
  const answers = [];
  let qn = 0;
  let inAnswer = false;
  for (const line of text.split("\n")) {
    const q = line.match(/^(\d+)\.\s+(.*)$/);
    const a = line.match(/^\s*\*Answer:\*\s*(.*)$/);
    if (q) { qn = Number(q[1]); inAnswer = false; questions.push(`${q[1]}. ${q[2]}`); }
    else if (a) { inAnswer = true; answers.push(`${qn}. ${a[1]}`); }
    else if (line.trim()) (inAnswer ? answers : questions).push(line);
  }
  return { questions: questions.join("\n"), answers: answers.join("\n") };
}

export function offlineAnswer({ req, topicInfo, modeInfo, notes, method, reason, detail, provider = "AI", model = "" }) {
  const shortDetail = detail ? String(detail).replace(/\s+/g, " ").replace(/[`*_<>]/g, "").slice(0, 160) : "";
  const parts = [`> ${(NOTICE[reason] || NOTICE["api-error"])(provider, model, shortDetail)}`];
  const validations = [];
  const calc = findExpression([req.message, req.code].join(" "));
  if (calc) validations.push({ type: "calculation", ...calc });

  let picked = notes;
  // Practice mode: prefer the topic's practice set even if the query words didn't match it.
  if (modeInfo.id === "practice" && topicInfo.id && !notes.some((n) => n.kind === "practice")) {
    const p = chunksFor(topicInfo.id, "practice")[0];
    if (p) picked = [{ ...p, score: 1 }, ...notes];
  }
  const sources = picked.slice(0, 4).map((s, i) => ({ n: i + 1, type: "note", title: s.heading, doc: s.doc, file: s.file, kind: s.kind, score: s.score, snippet: s.text.slice(0, 600) }));

  if (!picked.length) {
    parts.push(`I couldn't find this in the course notes. Try naming the technology (e.g. *HDFS*, *Spark*, *Kafka*, *Hive*, *Cassandra*) or pick a topic from the selector.`);
  } else {
    // Prefer a note of the requested kind among the strongest matches, else the best match.
    const main = picked.slice(0, 2).find((n) => n.kind === modeInfo.id) || picked[0];
    parts.push(`## ${main.heading.replace(/^(Concept|Example|Practice|Troubleshooting):\s*/i, "")}\n*${main.doc}* [${picked.indexOf(main) + 1}]`);
    if (main.kind === "practice") {
      const { questions, answers } = splitPractice(main.text);
      parts.push(`### Questions\n${questions}`);
      if (answers) parts.push(`### Answers\n${answers}`);
    } else {
      parts.push(main.text);
    }
    const related = picked.filter((n) => n !== main).slice(0, 3);
    if (related.length) {
      parts.push("### Related notes\n" + related.map((n) => `- **${n.heading}** — ${n.doc} [${picked.indexOf(n) + 1}]`).join("\n"));
    }
  }
  if (calc) parts.push(`### Calculation check\n\`${calc.expression}\` = **${calc.formatted}**`);

  return {
    answer: parts.join("\n\n"),
    topic: topicInfo, mode: modeInfo, sources, validations,
    tools: ["Local notes retrieval", ...(calc ? ["calculate (app runtime)"] : [])],
    retrieval: method, offline: true, offlineReason: reason, ...(detail ? { error: String(detail).slice(0, 300) } : {}),
  };
}
