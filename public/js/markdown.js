// Small, safe Markdown renderer for chatbot answers. All text is HTML-escaped before formatting.
// Supports: headings, paragraphs, bold/italic, inline code, fenced code (with light highlighting),
// ordered/unordered lists (with nesting), blockquotes, tables, horizontal rules, http(s) links,
// citation markers like [1], and collapsible "Answers" sections.

export const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const KEYWORDS = {
  python: "def class return if elif else for while in not and or import from as with try except finally raise lambda yield None True False pass break continue is print",
  sql: "select from where group by order having join inner left right outer full on as and or not in is null create table external partitioned stored location insert into overwrite values limit distinct count sum avg min max case when then else end over partition rank row_number union all with exists between like desc asc primary key references if drop alter add msck repair clustered buckets",
  bash: "hdfs dfs hadoop yarn spark-submit kafka-topics.sh kafka-console-producer.sh kafka-console-consumer.sh kafka-consumer-groups.sh cd ls cat echo export sudo grep sort head python3 jar",
  java: "public private protected static final class extends implements void int long double boolean new return if else for while throws import package try catch this super",
  scala: "val var def object class extends case match new return if else for yield import",
  javascript: "const let var function return if else for while new await async import from export true false null undefined",
};
KEYWORDS.py = KEYWORDS.python; KEYWORDS.sh = KEYWORDS.bash; KEYWORDS.hiveql = KEYWORDS.sql; KEYWORDS.cql = KEYWORDS.sql; KEYWORDS.js = KEYWORDS.javascript;

export function highlight(code, lang) {
  const l = (lang || "").toLowerCase();
  const kw = new Set((KEYWORDS[l] || "").split(" ").filter(Boolean));
  if (!kw.size) return escapeHtml(code);
  const caseless = ["sql", "hiveql", "cql"].includes(l);
  const comment = ["python", "py", "bash", "sh"].includes(l) ? "#[^\\n]*" : l.includes("sql") || l === "cql" ? "--[^\\n]*" : "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/";
  const re = new RegExp(`(${comment})|("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*')|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_][\\w.-]*)`, "g");
  let out = "";
  let last = 0;
  for (const m of code.matchAll(re)) {
    out += escapeHtml(code.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1]) out += `<span class="tok-com">${escapeHtml(m[1])}</span>`;
    else if (m[2]) out += `<span class="tok-str">${escapeHtml(m[2])}</span>`;
    else if (m[3]) out += `<span class="tok-num">${m[3]}</span>`;
    else if (kw.has(caseless ? m[4].toLowerCase() : m[4])) out += `<span class="tok-kw">${escapeHtml(m[4])}</span>`;
    else out += escapeHtml(m[4]);
  }
  return out + escapeHtml(code.slice(last));
}

function inline(text) {
  // Pull out inline code first so its content is not formatted.
  const codes = [];
  let s = text.replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  const links = [];
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => { links.push([t, u]); return `\u0001${links.length - 1}\u0001`; });
  s = escapeHtml(s);
  s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, "$1<em>$2</em>");
  s = s.replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>");
  s = s.replace(/【[^】]*】/g, ""); // strip raw tool citation markers if any slip through
  s = s.replace(/\[(\d{1,2})\](?!\()/g, '<button type="button" class="cite" data-cite="$1" title="Show source $1">$1</button>');
  s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => `<a href="${escapeHtml(links[i][1])}" target="_blank" rel="noopener noreferrer">${escapeHtml(links[i][0])}</a>`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${escapeHtml(codes[i])}</code>`);
}

function renderList(lines) {
  // lines: [{indent, ordered, text}]
  let html = "";
  const stack = [];
  for (const it of lines) {
    while (stack.length && it.indent < stack[stack.length - 1].indent) html += `</li></${stack.pop().tag}>`;
    const top = stack[stack.length - 1];
    if (!top || it.indent > top.indent) {
      const tag = it.ordered ? "ol" : "ul";
      html += it.ordered && it.start > 1 ? `<ol start="${it.start}">` : `<${tag}>`;
      stack.push({ indent: it.indent, tag });
    } else {
      html += "</li>";
    }
    html += `<li>${inline(it.text)}`;
  }
  while (stack.length) html += `</li></${stack.pop().tag}>`;
  return html;
}

function renderTable(rows) {
  const cells = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  const head = cells(rows[0]);
  const body = rows.slice(2).map(cells);
  return `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead><tbody>${
    body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

export function renderMarkdown(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let i = 0;
  let para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; } };

  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^\s*(```+|~~~+)\s*([\w+#.-]*)\s*$/);
    if (fence) {
      flushPara();
      const lang = fence[2] || "";
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      const code = body.join("\n");
      const label = lang || "code";
      out.push(`<div class="code-block${lang === "output" ? " is-output" : ""}" data-lang="${escapeHtml(lang)}"><div class="code-head"><span>${escapeHtml(label)}</span><button type="button" class="copy-code">Copy</button></div><pre><code>${highlight(code, lang)}</code></pre></div>`);
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushPara();
      const level = Math.min(h[1].length + 1, 5); // # -> h2 inside a chat bubble
      out.push({ heading: true, level, html: `<h${level}>${inline(h[2])}</h${level}>`, text: h[2] });
      i++;
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) { flushPara(); out.push("<hr>"); i++; continue; }
    if (/^\s*>/.test(line)) {
      flushPara();
      const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${renderMarkdown(q.join("\n"))}</blockquote>`);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flushPara();
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      out.push(renderTable(rows));
      continue;
    }
    const li = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (li) {
      flushPara();
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (m) {
          items.push({ indent: m[1].replace(/\t/g, "    ").length, ordered: /\d/.test(m[2]), start: parseInt(m[2], 10) || 1, text: m[3] });
          i++;
        } else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && !/^\s*```/.test(lines[i]) && items.length) {
          items[items.length - 1].text += " " + lines[i].trim(); // continuation line
          i++;
        } else break;
      }
      out.push(renderList(items));
      continue;
    }
    if (!line.trim()) { flushPara(); i++; continue; }
    para.push(line.trim());
    i++;
  }
  flushPara();

  // Wrap "Answers"/"Model answer" sections in a collapsible <details>.
  let html = "";
  for (let k = 0; k < out.length; k++) {
    const b = out[k];
    if (typeof b === "object" && /^(answers?|answer key|solutions?|model answers?)\b/i.test(b.text.trim())) {
      let inner = "";
      let j = k + 1;
      while (j < out.length && !(typeof out[j] === "object" && out[j].level <= b.level)) {
        inner += typeof out[j] === "object" ? out[j].html : out[j];
        j++;
      }
      html += `<details class="answers"><summary>${inline(b.text)} <span class="hint">(click to reveal)</span></summary>${inner}</details>`;
      k = j - 1;
    } else {
      html += typeof b === "object" ? b.html : b;
    }
  }
  return html;
}

// Code blocks of an answer, for the example/output panel.
export function extractCodeBlocks(md) {
  const blocks = [];
  const re = /^\s*```([\w+#.-]*)\s*\n([\s\S]*?)^\s*```\s*$/gm;
  for (const m of md.matchAll(re)) blocks.push({ lang: m[1] || "code", code: m[2].replace(/\n$/, "") });
  return blocks;
}
