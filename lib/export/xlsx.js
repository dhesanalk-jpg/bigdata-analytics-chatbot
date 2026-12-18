// Excel (.xlsx) export: one sheet with the answers, plus sheets for practice questions,
// every table in the answers, code examples, sources and calculation checks.
import writeXlsxFile from "write-excel-file/node";
import { parseMarkdown, blocksToText, extractPractice, runsText } from "./blocks.js";

const MAX_CELL = 32000; // Excel's limit is 32,767 characters per cell
const cut = (s) => { s = String(s ?? ""); return s.length > MAX_CELL ? s.slice(0, MAX_CELL) + "…" : s; };
const head = (labels) => labels.map((value) => ({ value, fontWeight: "bold", backgroundColor: "#E7ECFF", wrap: true }));
const cell = (v) => (typeof v === "number" ? { value: v, type: Number } : { value: cut(v), type: String, wrap: true });

export async function toXlsx({ items }) {
  const answers = [head(["#", "Question", "Topic", "Answer type", "Answer", "Model"])];
  const practice = [head(["Answer #", "Q #", "Question", "Answer"])];
  const code = [head(["Answer #", "Language", "Code"])];
  const sources = [head(["Answer #", "Source #", "Title", "Document / link", "Relevance"])];
  const checks = [head(["Answer #", "Check", "Expression / code", "Result"])];
  const tables = [];

  items.forEach((it, i) => {
    const n = i + 1;
    const blocks = parseMarkdown(it.answer);
    answers.push([cell(n), cell(it.question + (it.code ? `\n\n${it.code}` : "")), cell(it.topic || ""), cell(it.mode || ""), cell(blocksToText(blocks)), cell(it.model || "")]);
    for (const p of extractPractice(blocks)) practice.push([cell(n), cell(p.n), cell(p.question), cell(p.answer)]);
    for (const b of blocks) {
      if (b.type === "code") code.push([cell(n), cell(b.lang || "code"), cell(b.text)]);
      if (b.type === "table") {
        const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length));
        tables.push({ n, cols, data: [head(b.header.map(runsText)), ...b.rows.map((r) => Array.from({ length: cols }, (_, k) => cell(r[k] ? runsText(r[k]) : "")))] });
      }
    }
    for (const s of it.sources || []) sources.push([cell(n), cell(s.n), cell(s.title || ""), cell(s.url || s.doc || ""), s.score != null ? cell(Number(s.score)) : cell("")]);
    for (const v of it.validations || []) {
      if (v.type === "calculation") checks.push([cell(n), cell("Calculation"), cell(v.expression || ""), cell(v.error ? `Error: ${v.error}` : v.formatted ?? "")]);
      else checks.push([cell(n), cell("Code run"), cell(v.code || ""), cell(v.logs || "")]);
    }
  });

  const sheets = [{ sheet: "Answers", data: answers, columns: [{ width: 5 }, { width: 40 }, { width: 22 }, { width: 18 }, { width: 90 }, { width: 22 }], stickyRowsCount: 1 }];
  if (practice.length > 1) sheets.push({ sheet: "Practice", data: practice, columns: [{ width: 9 }, { width: 5 }, { width: 60 }, { width: 60 }], stickyRowsCount: 1 });
  tables.forEach((t, k) => sheets.push({
    sheet: `Table ${k + 1}${items.length > 1 ? ` (answer ${t.n})` : ""}`.slice(0, 31),
    data: t.data, columns: Array.from({ length: t.cols }, () => ({ width: Math.min(45, Math.max(14, Math.round(100 / t.cols))) })), stickyRowsCount: 1,
  }));
  if (code.length > 1) sheets.push({ sheet: "Code", data: code, columns: [{ width: 9 }, { width: 12 }, { width: 100 }], stickyRowsCount: 1 });
  if (sources.length > 1) sheets.push({ sheet: "Sources", data: sources, columns: [{ width: 9 }, { width: 9 }, { width: 45 }, { width: 50 }, { width: 10 }], stickyRowsCount: 1 });
  if (checks.length > 1) sheets.push({ sheet: "Checks", data: checks, columns: [{ width: 9 }, { width: 12 }, { width: 50 }, { width: 30 }], stickyRowsCount: 1 });

  return writeXlsxFile(sheets).toBuffer();
}
