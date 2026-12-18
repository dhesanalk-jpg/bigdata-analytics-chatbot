// PDF export using pdfkit with the DejaVu fonts (they cover Greek letters, arrows, maths symbols, ✓ etc.).
import PDFDocument from "pdfkit";
import * as fontkit from "fontkit";
import { createRequire } from "node:module";
import path from "node:path";
import { parseMarkdown } from "./blocks.js";

const require = createRequire(import.meta.url);
const FONT_DIR = path.join(path.dirname(require.resolve("dejavu-fonts-ttf/package.json")), "ttf");
const FONTS = {
  regular: path.join(FONT_DIR, "DejaVuSans.ttf"),
  bold: path.join(FONT_DIR, "DejaVuSans-Bold.ttf"),
  italic: path.join(FONT_DIR, "DejaVuSans-Oblique.ttf"),
  boldItalic: path.join(FONT_DIR, "DejaVuSans-BoldOblique.ttf"),
  mono: path.join(FONT_DIR, "DejaVuSansMono.ttf"),
  monoBold: path.join(FONT_DIR, "DejaVuSansMono-Bold.ttf"),
};

// Drop characters the fonts can't draw (mostly emoji), so the PDF never shows empty boxes.
let coverage = null;
function printable(text, mono = false) {
  coverage ??= { sans: fontkit.openSync(FONTS.regular), mono: fontkit.openSync(FONTS.mono) };
  const font = mono ? coverage.mono : coverage.sans;
  let out = "";
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    if (cp < 0x20 && ch !== "\n" && ch !== "\t") continue;
    if (ch === "\t") { out += "    "; continue; }
    if (cp === 0xfe0f || cp === 0x200d) continue; // emoji variation selectors / joiners
    out += ch === "\n" || font.hasGlyphForCodePoint(cp) ? ch : "";
  }
  return out;
}

const C = { text: "#1C2333", muted: "#64748B", accent: "#3B5BDB", soft: "#E7ECFF", codeBg: "#F3F4F6", outBg: "#ECFDF3", outLine: "#2B8A3E", line: "#CBD5E1", warn: "#B35C00" };
const SIZE = { body: 10.5, small: 8.5, code: 8.8, h: [17, 14.5, 12.5, 11.5, 11] };

export function toPdf({ title, subtitle, items }) {
  const doc = new PDFDocument({ size: "A4", margins: { top: 56, bottom: 60, left: 56, right: 56 }, bufferPages: true, info: { Title: title, Creator: "BDA Tutor" } });
  for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, file);
  const width = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const left = () => doc.page.margins.left;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const ensure = (h) => { if (doc.y + h > bottom()) doc.addPage(); };

  const fontFor = (r, base = {}) => {
    if (r.code) return "mono";
    const b = r.bold || base.bold;
    const i = r.italic || base.italic;
    return b && i ? "boldItalic" : b ? "bold" : i ? "italic" : "regular";
  };

  // Writes a list of runs as one flowing paragraph.
  function runs(list, { x = left(), w = width(), size = SIZE.body, color = C.text, base = {}, gap = 4 } = {}) {
    const parts = list.map((r) => ({ ...r, text: printable(r.text, r.code) })).filter((r) => r.text);
    if (!parts.length) { doc.moveDown(0.3); return; }
    doc.fillColor(color).fontSize(size);
    parts.forEach((r, k) => {
      doc.font(fontFor(r, base)).fillColor(r.code ? "#334155" : color).fontSize(r.code ? size - 0.8 : size);
      const opts = { continued: k < parts.length - 1, lineGap: 2.2 };
      if (k === 0) doc.text(r.text, x, doc.y, { ...opts, width: w });
      else doc.text(r.text, opts);
    });
    doc.y += gap;
    doc.x = left();
  }

  function code(text, lang) {
    const t = printable(text || " ", true);
    const pad = 7;
    doc.font("mono").fontSize(SIZE.code);
    const label = lang === "output" ? "Output" : lang;
    const labelH = label ? 13 : 0;
    const h = doc.heightOfString(t, { width: width() - pad * 2, lineGap: 1.5 }) + pad * 2 + labelH;
    if (h < bottom() - doc.page.margins.top) ensure(h + 4);
    const y = doc.y;
    const fitsOnPage = y + h <= bottom();
    if (fitsOnPage) {
      doc.save().roundedRect(left(), y, width(), h, 4).fill(lang === "output" ? C.outBg : C.codeBg).restore();
      doc.save().rect(left(), y, 2.5, h).fill(lang === "output" ? C.outLine : "#94A3B8").restore();
    }
    if (label) doc.font("mono").fontSize(7.5).fillColor(C.muted).text(label, left() + pad, y + pad - 2, { width: width() - pad * 2 });
    doc.font("mono").fontSize(SIZE.code).fillColor(C.text).text(t, left() + pad, y + pad + labelH - (label ? 2 : 0), { width: width() - pad * 2, lineGap: 1.5 });
    doc.y = (fitsOnPage ? y + h : doc.y) + 8;
    doc.x = left();
  }

  function table(b) {
    const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length));
    const colW = width() / cols;
    const pad = 4;
    const draw = (row, header) => {
      const texts = Array.from({ length: cols }, (_, k) => (row[k] || []).map((r) => printable(r.text, r.code)).join(""));
      doc.font(header ? "bold" : "regular").fontSize(SIZE.body - 1.2);
      const h = Math.max(...texts.map((t) => doc.heightOfString(t || " ", { width: colW - pad * 2 }))) + pad * 2;
      ensure(h);
      const y = doc.y;
      texts.forEach((t, k) => {
        const x = left() + k * colW;
        if (header) doc.save().rect(x, y, colW, h).fill(C.soft).restore();
        doc.save().lineWidth(0.5).strokeColor(C.line).rect(x, y, colW, h).stroke().restore();
        doc.fillColor(C.text).font(header ? "bold" : "regular").text(t, x + pad, y + pad, { width: colW - pad * 2 });
      });
      doc.y = y + h;
    };
    draw(b.header, true);
    b.rows.forEach((r) => draw(r, false));
    doc.y += 8;
    doc.x = left();
  }

  function blocks(list, { quote = false } = {}) {
    for (const b of list) {
      if (b.type === "heading") {
        const size = SIZE.h[Math.min(b.level, 4)] || SIZE.body;
        ensure(size * 3);
        doc.y += 4;
        runs(b.runs, { size, base: { bold: true }, color: b.level <= 2 ? C.accent : C.text, gap: 3 });
      } else if (b.type === "paragraph") {
        if (quote) {
          const y = doc.y;
          runs(b.runs, { x: left() + 12, w: width() - 12, color: C.warn, base: { italic: true } });
          doc.save().rect(left(), y, 2.5, doc.y - y - 4).fill("#F59F00").restore();
        } else runs(b.runs);
      } else if (b.type === "list") {
        for (const it of b.items) {
          ensure(SIZE.body * 2);
          const indent = 14 + it.level * 16;
          const y = doc.y;
          doc.font("regular").fontSize(SIZE.body).fillColor(C.text).text(it.ordered ? `${it.n}.` : "•", left() + indent - 13, y, { width: 14 });
          doc.y = y;
          runs(it.runs, { x: left() + indent + 4, w: width() - indent - 4, gap: 2 });
        }
        doc.y += 3;
      } else if (b.type === "code") code(b.text, b.lang);
      else if (b.type === "table") table(b);
      else if (b.type === "quote") blocks(b.blocks, { quote: true });
      else if (b.type === "hr") {
        ensure(12);
        doc.save().lineWidth(0.6).strokeColor(C.line).moveTo(left(), doc.y + 4).lineTo(left() + width(), doc.y + 4).stroke().restore();
        doc.y += 12;
      }
    }
  }

  // Title
  doc.font("bold").fontSize(20).fillColor(C.accent).text(printable(title), { width: width() });
  doc.font("regular").fontSize(SIZE.small + 1).fillColor(C.muted).text(printable(subtitle), { width: width() });
  doc.y += 12;

  items.forEach((it, idx) => {
    if (idx > 0) doc.addPage();
    if (items.length > 1) {
      doc.font("bold").fontSize(9).fillColor(C.muted).text(`QUESTION ${idx + 1} OF ${items.length}`);
      doc.y += 2;
    }
    // Question box
    const q = printable(it.question || "(code only)");
    doc.font("bold").fontSize(SIZE.body + 0.5);
    const qh = doc.heightOfString(q, { width: width() - 20 }) + 14;
    ensure(qh);
    const qy = doc.y;
    doc.save().roundedRect(left(), qy, width(), qh, 5).fill(C.soft).restore();
    doc.save().rect(left(), qy, 3, qh).fill(C.accent).restore();
    doc.fillColor(C.text).text(q, left() + 12, qy + 7, { width: width() - 20 });
    doc.y = qy + qh + 6;
    doc.x = left();
    if (it.code) code(it.code, it.codeLanguage || "code");
    const meta = [it.topic && `Topic: ${it.topic}`, it.mode && `Answer type: ${it.mode}`, it.model && `Model: ${it.model}`].filter(Boolean).join("   ·   ");
    if (meta) { doc.font("regular").fontSize(SIZE.small).fillColor(C.muted).text(printable(meta), { width: width() }); doc.y += 8; }

    blocks(parseMarkdown(it.answer));

    if (it.validations?.length) {
      blocks([{ type: "heading", level: 3, runs: [{ text: "Checks" }] }]);
      for (const v of it.validations) {
        const line = v.type === "calculation"
          ? (v.error ? `✗ ${v.expression} → ${v.error}` : `✓ ${v.expression} = ${v.formatted}`)
          : `✓ Code executed (${(v.code || "").split("\n").length} lines)${v.logs ? ` → ${v.logs.trim().slice(0, 200)}` : ""}`;
        runs([{ text: line, code: true }], { x: left() + 10, w: width() - 10, gap: 2 });
      }
    }
    if (it.sources?.length) {
      blocks([{ type: "heading", level: 3, runs: [{ text: "Sources" }] }]);
      for (const s of it.sources) {
        runs([{ text: `[${s.n}] `, bold: true }, { text: s.title || "" }, { text: s.url ? ` — ${s.url}` : s.doc ? ` — ${s.doc}` : "" }],
          { x: left() + 10, w: width() - 10, size: SIZE.body - 1, gap: 2 });
      }
    }
  });

  // Footer with page numbers.
  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font("regular").fontSize(7.5).fillColor("#94A3B8")
      .text(`BDA Tutor · page ${p + 1} of ${range.count}`, left(), doc.page.height - 36, { width: width(), align: "center", lineBreak: false });
    doc.page.margins.bottom = keep;
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}
