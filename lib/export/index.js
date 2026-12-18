// "Download as PDF / Word / Excel" for chatbot answers.
// The browser sends the answers it is showing; this validates them and builds the file.
import { toPdf } from "./pdf.js";
import { toDocx } from "./docx.js";
import { toXlsx } from "./xlsx.js";
import { cleanFileName } from "./blocks.js";

const FORMATS = {
  pdf: { build: toPdf, mime: "application/pdf", ext: "pdf" },
  docx: { build: toDocx, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" },
  xlsx: { build: toXlsx, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" },
};
const MAX_ITEMS = 100;
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

function cleanItem(it) {
  return {
    question: str(it?.question, 6000),
    code: str(it?.code, 12000),
    codeLanguage: str(it?.codeLanguage, 20),
    answer: str(it?.answer, 100_000),
    topic: str(it?.topic, 80),
    mode: str(it?.mode, 80),
    model: str(it?.model, 120),
    sources: (Array.isArray(it?.sources) ? it.sources.slice(0, 40) : []).map((s, i) => ({
      n: Number.isFinite(s?.n) ? s.n : i + 1, title: str(s?.title, 300), doc: str(s?.doc, 300),
      url: /^https?:\/\//.test(s?.url || "") ? str(s.url, 1000) : "", score: Number.isFinite(s?.score) ? s.score : null,
    })),
    validations: (Array.isArray(it?.validations) ? it.validations.slice(0, 40) : []).map((v) => ({
      type: v?.type === "calculation" ? "calculation" : "code_interpreter",
      expression: str(v?.expression, 500), formatted: str(String(v?.formatted ?? ""), 100), error: str(v?.error, 300),
      code: str(v?.code, 12000), logs: str(v?.logs, 12000),
    })),
  };
}

export async function exportAnswers(body) {
  const fmt = FORMATS[body?.format];
  if (!fmt) return { status: 400, error: "format must be pdf, docx or xlsx" };
  const items = (Array.isArray(body?.items) ? body.items : []).slice(0, MAX_ITEMS).map(cleanItem).filter((it) => it.answer || it.question);
  if (!items.length) return { status: 400, error: "Nothing to export yet." };

  const date = new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  const title = items.length > 1 ? "BDA Tutor — chat export" : "BDA Tutor — answer";
  const subtitle = `Big Data Analytics Chatbot · ${items.length} ${items.length > 1 ? "questions" : "question"} · ${date}`;
  const buffer = await fmt.build({ title, subtitle, items });
  const base = items.length > 1 ? `bda-tutor-chat-${new Date().toISOString().slice(0, 10)}` : `bda-tutor-${cleanFileName(items[0].question).toLowerCase()}`;
  return { status: 200, buffer, mime: fmt.mime, filename: `${base}.${fmt.ext}` };
}
