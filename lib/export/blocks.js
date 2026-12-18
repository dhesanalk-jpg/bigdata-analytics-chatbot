// Turns an answer's Markdown into simple blocks that the PDF, Word and Excel writers share.
//   { type: "heading", level, runs } | { type: "paragraph", runs } | { type: "list", ordered, items: [{ level, runs, n }] }
//   { type: "code", lang, text } | { type: "table", header: [runs], rows: [[runs]] } | { type: "quote", blocks } | { type: "hr" }
// A run is { text, bold?, italic?, code? }.

export function parseInline(text) {
  const runs = [];
  // links -> "text (url)"; drop raw tool citation markers
  const s = text.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)").replace(/【[^】]*】/g, "");
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|((?<![\w])_[^_\n]+_(?![\w]))/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    if (m.index > last) runs.push({ text: s.slice(last, m.index) });
    const t = m[0];
    if (m[1]) runs.push({ text: t.slice(1, -1), code: true });
    else if (m[2]) runs.push({ text: t.slice(2, -2), bold: true });
    else runs.push({ text: t.slice(1, -1), italic: true });
    last = m.index + t.length;
  }
  if (last < s.length) runs.push({ text: s.slice(last) });
  return runs.filter((r) => r.text);
}

export const runsText = (runs) => runs.map((r) => r.text).join("");

export function parseMarkdown(md) {
  const lines = String(md || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let para = [];
  const flush = () => { if (para.length) { blocks.push({ type: "paragraph", runs: parseInline(para.join(" ")) }); para = []; } };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^\s*(```+|~~~+)\s*([\w+#.-]*)\s*$/);
    if (fence) {
      flush();
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      blocks.push({ type: "code", lang: fence[2] || "", text: body.join("\n") });
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { flush(); blocks.push({ type: "heading", level: h[1].length, runs: parseInline(h[2]) }); i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) { flush(); blocks.push({ type: "hr" }); i++; continue; }
    if (/^\s*>/.test(line)) {
      flush();
      const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push({ type: "quote", blocks: parseMarkdown(q.join("\n")) });
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flush();
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => parseInline(c.trim()));
      blocks.push({ type: "table", header: cells(rows[0]), rows: rows.slice(2).map(cells) });
      continue;
    }
    if (/^(\s*)([-*+]|\d+[.)])\s+/.test(line)) {
      flush();
      const items = [];
      let ordered = null;
      const base = line.match(/^(\s*)/)[1].length;
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (m) {
          const level = Math.min(3, Math.floor(Math.max(0, m[1].replace(/\t/g, "    ").length - base) / 2));
          const isOrdered = /\d/.test(m[2]);
          if (ordered === null) ordered = isOrdered;
          items.push({ level, ordered: isOrdered, n: isOrdered ? parseInt(m[2], 10) : null, runs: parseInline(m[3]) });
          i++;
        } else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && !/^\s*```/.test(lines[i]) && items.length) {
          const last = items[items.length - 1];
          last.runs = [...last.runs, { text: " " }, ...parseInline(lines[i].trim())];
          i++;
        } else break;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }
    if (!line.trim()) { flush(); i++; continue; }
    para.push(line.trim());
    i++;
  }
  flush();
  return blocks;
}

// Plain text version of an answer (for spreadsheet cells).
export function blocksToText(blocks) {
  const out = [];
  for (const b of blocks) {
    if (b.type === "heading" || b.type === "paragraph") out.push(runsText(b.runs));
    else if (b.type === "list") out.push(b.items.map((it) => `${"  ".repeat(it.level)}${it.ordered ? `${it.n}.` : "•"} ${runsText(it.runs)}`).join("\n"));
    else if (b.type === "code") out.push(b.text);
    else if (b.type === "table") out.push([b.header, ...b.rows].map((r) => r.map(runsText).join(" | ")).join("\n"));
    else if (b.type === "quote") out.push(blocksToText(b.blocks));
  }
  return out.join("\n\n");
}

// Practice questions + answers as rows, from "Questions" and "Answers" sections.
export function extractPractice(blocks) {
  const listAfter = (re) => {
    const idx = blocks.findIndex((b) => b.type === "heading" && re.test(runsText(b.runs).trim()));
    if (idx < 0) return [];
    for (let j = idx + 1; j < blocks.length && blocks[j].type !== "heading"; j++) {
      if (blocks[j].type === "list") return blocks[j].items.filter((it) => it.level === 0);
    }
    return [];
  };
  const qs = listAfter(/^questions?\b/i);
  if (!qs.length) return [];
  const as = listAfter(/^(answers?|answer key|solutions?|model answers?)\b/i);
  return qs.map((q, i) => ({ n: q.n || i + 1, question: runsText(q.runs), answer: as[i] ? runsText(as[i].runs) : "" }));
}

// Remove characters that are not printable in documents (emoji etc. are handled per format).
export const cleanFileName = (s) => String(s || "answer").replace(/[^\w\s-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "answer";
