// Word (.docx) export of one or more chatbot answers.
import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType,
  ShadingType, BorderStyle, AlignmentType, Footer, PageNumber,
} from "docx";
import { parseMarkdown, runsText } from "./blocks.js";

const MONO = "Consolas";
const ACCENT = "3B5BDB";
const HEADINGS = [HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5];

const textRuns = (runs, extra = {}) => runs.map((r) => new TextRun({
  text: r.text, bold: r.bold || extra.bold, italics: r.italic || extra.italics,
  ...(r.code ? { font: MONO, shading: { type: ShadingType.CLEAR, fill: "EEF1F7", color: "auto" } } : {}),
  ...(extra.color ? { color: extra.color } : {}),
}));

function codeBlock(text, lang) {
  const out = [];
  if (lang) out.push(new Paragraph({ spacing: { before: 120, after: 0 }, children: [new TextRun({ text: lang === "output" ? "Output" : lang, size: 16, color: "64748B", font: MONO })] }));
  const lines = text.split("\n");
  out.push(new Paragraph({
    spacing: { before: lang ? 0 : 120, after: 160 },
    shading: { type: ShadingType.CLEAR, fill: lang === "output" ? "ECFDF3" : "F3F4F6", color: "auto" },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: lang === "output" ? "2B8A3E" : "94A3B8", space: 6 } },
    children: lines.map((l, i) => new TextRun({ text: l || " ", font: MONO, size: 18, ...(i ? { break: 1 } : {}) })),
  }));
  return out;
}

function table(b) {
  const cell = (runs, header) => new TableCell({
    shading: header ? { type: ShadingType.CLEAR, fill: "E7ECFF", color: "auto" } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({ children: textRuns(runs, header ? { bold: true } : {}) })],
  });
  const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length));
  const pad = (r) => [...r, ...Array(Math.max(0, cols - r.length)).fill([])];
  return [
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [new TableRow({ tableHeader: true, children: pad(b.header).map((c) => cell(c, true)) }),
        ...b.rows.map((r) => new TableRow({ children: pad(r).map((c) => cell(c, false)) }))],
    }),
    new Paragraph({ text: "" }),
  ];
}

function renderBlocks(blocks, { quote = false } = {}) {
  const out = [];
  for (const b of blocks) {
    if (b.type === "heading") out.push(new Paragraph({ heading: HEADINGS[Math.min(b.level, 4) - 1] || HeadingLevel.HEADING_5, children: textRuns(b.runs) }));
    else if (b.type === "paragraph") {
      out.push(new Paragraph({
        spacing: { after: 120 }, children: textRuns(b.runs, quote ? { italics: true, color: "8A4B08" } : {}),
        ...(quote ? { indent: { left: 360 }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: "F59F00", space: 8 } } } : {}),
      }));
    } else if (b.type === "list") {
      for (const it of b.items) {
        out.push(new Paragraph({
          indent: { left: 360 + it.level * 360, hanging: 300 }, spacing: { after: 60 },
          children: [new TextRun({ text: it.ordered ? `${it.n}.\t` : "•\t" }), ...textRuns(it.runs)],
          tabStops: [{ type: "left", position: 360 + it.level * 360 }],
        }));
      }
    } else if (b.type === "code") out.push(...codeBlock(b.text, b.lang));
    else if (b.type === "table") out.push(...table(b));
    else if (b.type === "quote") out.push(...renderBlocks(b.blocks, { quote: true }));
    else if (b.type === "hr") out.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1", space: 1 } }, children: [] }));
  }
  return out;
}

export async function toDocx({ title, subtitle, items }) {
  const children = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: title })] }),
    new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: subtitle, color: "64748B" })] }),
  ];
  items.forEach((it, idx) => {
    if (items.length > 1) children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: idx > 0, children: [new TextRun({ text: `Question ${idx + 1}` })] }));
    children.push(new Paragraph({
      spacing: { after: 80 }, shading: { type: ShadingType.CLEAR, fill: "E7ECFF", color: "auto" },
      border: { left: { style: BorderStyle.SINGLE, size: 18, color: ACCENT, space: 8 } },
      children: [new TextRun({ text: "Question: ", bold: true, color: ACCENT }), new TextRun({ text: it.question || "(code only)" })],
    }));
    if (it.code) children.push(...codeBlock(it.code, it.codeLanguage || "code"));
    const meta = [it.topic && `Topic: ${it.topic}`, it.mode && `Answer type: ${it.mode}`, it.model && `Model: ${it.model}`].filter(Boolean).join("   ·   ");
    if (meta) children.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: meta, size: 18, color: "64748B" })] }));
    children.push(...renderBlocks(parseMarkdown(it.answer)));

    if (it.validations?.length) {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun("Checks")] }));
      for (const v of it.validations) {
        const text = v.type === "calculation"
          ? (v.error ? `✗ ${v.expression} → ${v.error}` : `✓ ${v.expression} = ${v.formatted}`)
          : `✓ Code executed (${(v.code || "").split("\n").length} lines)${v.logs ? ` → ${v.logs.trim().slice(0, 200)}` : ""}`;
        children.push(new Paragraph({ indent: { left: 360 }, children: [new TextRun({ text, font: MONO, size: 18 })] }));
      }
    }
    if (it.sources?.length) {
      children.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun("Sources")] }));
      for (const s of it.sources) {
        children.push(new Paragraph({
          indent: { left: 360, hanging: 360 }, spacing: { after: 40 },
          children: [new TextRun({ text: `[${s.n}] `, bold: true, color: ACCENT }), new TextRun({ text: s.title || "" }),
            new TextRun({ text: s.url ? ` — ${s.url}` : s.doc ? ` — ${s.doc}` : "", color: "64748B" })],
        }));
      }
    }
  });

  const doc = new Document({
    creator: "BDA Tutor",
    title,
    description: "Answers from the Big Data Analytics Chatbot",
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{
      properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [
        new TextRun({ text: "BDA Tutor · page ", size: 16, color: "94A3B8" }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: "94A3B8" }),
      ] })] }) },
      children,
    }],
  });
  return Packer.toBuffer(doc);
}

