// Builds the VTU-style project report: docs/report/BDA-Tutor-Project-Report.docx (and .pdf when
// LibreOffice is installed). Edit docs/report/details.json for names, USNs, guide and college.
// Run: npm run report            (concise version, about 10 pages of chapters)
//      npm run report -- --full  (long version)
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  AlignmentType, BorderStyle, Document, Footer, Header, ImageRun, Packer, PageBorderDisplay,
  PageBorderOffsetFrom, PageBreak, PageNumber, Paragraph, Table, TableCell, TableRow, TextRun,
  VerticalAlign, WidthType, TableLayoutType,
} from "docx";
// Default: the concise report (content-short.js). With --full: the long version (content.js).
const FULL = process.argv.includes("--full");
const { ABSTRACT, KEYWORDS, CHAPTERS, REFERENCES } = await import(FULL ? "./content.js" : "./content-short.js");

const dir = path.dirname(fileURLToPath(import.meta.url));
const D = JSON.parse(fs.readFileSync(path.join(dir, "details.json"), "utf8"));
const OUT = path.join(dir, FULL ? "BDA-Tutor-Project-Report-Full" : "BDA-Tutor-Project-Report");
const FONT = "Times New Roman";
const CYAN = "00A0E0";
const TEXT_WIDTH_PX = 590; // A4 minus margins, at 96 dpi

// ---------- small helpers ----------
// Splits "**bold**" markup and [placeholders] (highlighted yellow) into runs.
function runs(text, o = {}) {
  const out = [];
  for (const [i, part] of text.split(/\*\*/).entries()) {
    for (const piece of part.split(/(\[[^\]]+\])/)) {
      if (!piece) continue;
      out.push(new TextRun({
        text: piece, font: FONT, size: o.size ?? 24, bold: o.bold || i % 2 === 1, italics: o.italics,
        color: o.color, highlight: /^\[[^\]]*[A-Za-z][^\]]*\]$/.test(piece) ? "yellow" : undefined,
      }));
    }
  }
  return out;
}
const P = (text, o = {}) => new Paragraph({
  children: runs(text, o),
  alignment: o.align ?? AlignmentType.JUSTIFIED,
  spacing: { line: o.line ?? 360, before: o.before ?? 0, after: o.after ?? 120 },
  indent: o.indent,
  keepNext: o.keepNext,
  pageBreakBefore: o.pageBreakBefore,
});
const C = (text, o = {}) => P(text, { align: AlignmentType.CENTER, after: 60, ...o });
const H = (text) => P(text, { size: 28, bold: true, before: 240, after: 160, align: AlignmentType.LEFT, keepNext: true });
const SUB = (text) => P(text, { bold: true, before: 120, after: 60, align: AlignmentType.LEFT, keepNext: true });
const blank = (n = 1) => Array.from({ length: n }, () => new Paragraph({ children: [] }));
const pageBreak = () => new Paragraph({ children: [new PageBreak()] });

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), data: b };
}
function image(file, widthPx, align = AlignmentType.CENTER) {
  const { width, height, data } = pngSize(file);
  return new Paragraph({
    alignment: align, spacing: { before: 120, after: 60 }, keepNext: true,
    children: [new ImageRun({ type: "png", data, transformation: { width: widthPx, height: Math.round(height * widthPx / width) } })],
  });
}
function logoPlaceholder(label) {
  return new Table({
    alignment: AlignmentType.CENTER, width: { size: 1800, type: WidthType.DXA }, layout: TableLayoutType.FIXED,
    rows: [new TableRow({
      height: { value: 1500, rule: "atLeast" },
      children: [new TableCell({
        width: { size: 1800, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
        borders: Object.fromEntries(["top", "bottom", "left", "right"].map((s) => [s, { style: BorderStyle.DASHED, size: 6, color: "999999" }])),
        children: [C(label, { size: 20 })],
      })],
    })],
  });
}
const collegeLogo = () => (D.collegeLogo && fs.existsSync(path.resolve(dir, D.collegeLogo))
  ? image(path.resolve(dir, D.collegeLogo), 110)
  : logoPlaceholder("[College logo]"));

const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const LINE = { style: BorderStyle.SINGLE, size: 6, color: "000000" };
function table(rows, widths, { header = true, borders = true, size = 22, align } = {}) {
  const total = 9000;
  return new Table({
    alignment: AlignmentType.CENTER, width: { size: total, type: WidthType.DXA }, layout: TableLayoutType.FIXED,
    columnWidths: widths.map((w) => Math.round(total * w / 100)),
    rows: rows.map((row, r) => new TableRow({
      tableHeader: header && r === 0, cantSplit: true,
      children: row.map((cell, c) => new TableCell({
        width: { size: Math.round(total * widths[c] / 100), type: WidthType.DXA },
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        verticalAlign: VerticalAlign.CENTER,
        shading: header && r === 0 && borders ? { fill: "E7EEF7" } : undefined,
        borders: borders ? { top: LINE, bottom: LINE, left: LINE, right: LINE } : { top: NONE, bottom: NONE, left: NONE, right: NONE },
        children: String(cell).split("\n").map((line) => P(line, {
          size, bold: header && r === 0, line: 276, after: 0,
          align: align?.[c] ?? (c === 0 ? AlignmentType.LEFT : AlignmentType.CENTER),
        })),
      })),
    })),
  });
}

// ---------- page setup ----------
const BORDER = { style: BorderStyle.DOUBLE, size: 6, color: "404040", space: 24 };
const pageProps = {
  page: {
    size: { width: 11906, height: 16838 },
    margin: { top: 1300, bottom: 1200, left: 1600, right: 1300, header: 500, footer: 600 },
    borders: {
      pageBorders: { display: PageBorderDisplay.ALL_PAGES, offsetFrom: PageBorderOffsetFrom.PAGE },
      pageBorderTop: BORDER, pageBorderBottom: BORDER, pageBorderLeft: BORDER, pageBorderRight: BORDER,
    },
  },
};
const footer = new Footer({
  children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 22 })] })],
});
const header = (text) => new Header({
  children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text, font: FONT, size: 20 })] })],
});
const section = (children, headerText) => ({
  properties: pageProps,
  headers: { default: headerText ? header(headerText) : new Header({ children: [] }) },
  footers: { default: footer },
  children,
});

// ---------- front matter ----------
const studentsInline = D.students.map((s) => `${s.name} (${s.usn})`).join(", ");
const studentNames = D.students.map((s) => s.name).join(", ");
const guideNames = D.guides.map((g) => g.name);
const dept = `Department of ${D.branch}`;
const deptShort = `Department of ${D.branchShort ?? D.branch}, ${D.collegeShort}`;
const KIND = D.projectKind || "Mini Project";
const collegeName = D.collegeName || D.college;
// Wording for one student or a team.
const ONE = D.students.length === 1;
const W = ONE
  ? { we: "I", We: "I", us: "me", our: "my", Our: "My", students: "student", am: "am" }
  : { we: "we", We: "We", us: "us", our: "our", Our: "Our", students: "students", am: "are" };
const guidesLine = guideNames.length > 1 ? `guides **${guideNames.join("** and **")}**` : `guide **${guideNames[0]}**`;

function titlePage() {
  return [
    ...blank(1),
    C("VISVESVARAYA TECHNOLOGICAL UNIVERSITY", { size: 30, bold: true, italics: true }),
    C("JnanaSangama, Belagavi-590018.", { size: 24, bold: true, italics: true }),
    image(path.join(dir, "img/vtu-logo.png"), 100),
    C(`${KIND} Report on`, { size: 26, before: 120 }),
    C(`“${D.projectTitle}”`, { size: 28, bold: true, italics: true, color: CYAN }),
    C("Submitted in the partial fulfillment of the requirement for the award of degree of Bachelor of Engineering in", { size: 22, bold: true, italics: true, before: 60 }),
    C(D.branch, { size: 26, bold: true, italics: true, color: CYAN, before: 120 }),
    C("By", { bold: true, before: 60 }),
    ...D.students.map((s) => C(`${s.name} (${s.usn})`, { size: 24, bold: true, after: 20, line: 276 })),
    C("Under the guidance of", { size: 26, bold: true, italics: true, color: CYAN, before: 160 }),
    ...D.guides.flatMap((g) => [C(g.name, { after: 20 }), ...(g.designation ? [C(g.designation, { size: 22, after: 20 })] : [])]),
    C(dept, { size: 22 }),
    collegeLogo(),
    C(dept, { size: 22, bold: true, italics: true, before: 120, after: 20 }),
    C(D.college, { size: 24, bold: true, italics: true, after: 20 }),
    C(D.collegeAddress, { size: 22, bold: true, italics: true, after: 60 }),
    C(D.academicYear, { size: 22, bold: true, italics: true }),
  ];
}
function collegeHeader() {
  return [
    ...blank(1),
    C(D.college, { size: 32, bold: true, italics: true, color: CYAN, after: 0 }),
    C(D.collegeAddress, { size: 22, bold: true, italics: true, color: CYAN, after: 40 }),
    C("(Affiliated to VISVESVARAYA TECHNOLOGICAL UNIVERSITY, Belagavi)", { size: 22, bold: true, italics: true, after: 40 }),
    C(dept, { size: 26, color: CYAN }),
    collegeLogo(),
  ];
}
function certificate() {
  const guideDesig = D.guides.map((g) => g.designation).find(Boolean);
  const sig = [
    [guideNames.join("\n"), D.hod.name, D.principal],
    [[guideDesig, deptShort].filter(Boolean).join("\n"), `${D.hod.designation}\n${D.collegeShort}`, `Principal\n${D.collegeShort}`],
  ];
  return [
    ...collegeHeader(),
    C("CERTIFICATE", { size: 32, bold: true, italics: true, color: CYAN, before: 300, after: 300 }),
    P(`Certified that the ${KIND} work entitled “**${D.projectTitle}**” carried out by **${studentsInline}**, bonafide ${W.students} of **${collegeName}**, in partial fulfillment for the award of the Degree of Bachelor of Engineering in ${D.branch} of the Visvesvaraya Technological University, Belagavi, during the year ${D.academicYear}. It is certified that all corrections/suggestions indicated for the assessment have been incorporated in the report deposited in the departmental library. The ${KIND} report has been approved as it satisfies the academic requirements in respect of the ${KIND} work prescribed for the said Degree.`, { line: 400 }),
    ...blank(4),
    table(sig, [36, 34, 30], { header: false, borders: false, size: 22, align: [AlignmentType.CENTER, AlignmentType.CENTER, AlignmentType.CENTER] }),
  ];
}
function declaration() {
  return [
    ...collegeHeader(),
    C("DECLARATION", { size: 32, bold: true, italics: true, color: CYAN, before: 300, after: 300 }),
    P(`${W.We}, **${studentNames}**, ${W.students} of ${D.semester} Semester B.E., ${dept}, **${collegeName}**, declare that the ${KIND} work entitled “**${D.projectTitle}**” has been carried out by ${W.us} and submitted in partial fulfillment of the course requirements for the award of the degree of Bachelor of Engineering in ${D.branch} of **Visvesvaraya Technological University, Belagavi** during the academic year **${D.academicYear}**. Further, the matter embodied in this report has not been submitted previously by anybody for the award of any degree or diploma to any other university.`, { line: 400 }),
    ...blank(3),
    table([["Name", "USN", "Signature"], ...D.students.map((s) => [s.name, s.usn, ""])], [40, 30, 30],
      { borders: false, size: 24, align: [AlignmentType.LEFT, AlignmentType.CENTER, AlignmentType.CENTER] }),
  ];
}
function acknowledgement() {
  const paras = [
    `The satisfaction and euphoria that accompany the successful completion of any task would be incomplete without mentioning the people who made it possible, whose constant guidance and encouragement crowned ${W.our} efforts with success.`,
    `${W.We} express ${W.our} sincere gratitude to ${D.management} and the management of **${collegeName}** for providing ${W.us} with the facilities and environment needed to carry out this project.`,
    `${W.We} ${W.am} thankful to ${W.our} Principal, **${D.principal}**, for the support and encouragement given to ${W.us} during the course of this work.`,
    `${W.We} ${W.am} grateful to **${D.hod.name}**, ${D.hod.designation}, for providing the necessary facilities and for constant encouragement.`,
    `${W.We} express ${W.our} deep sense of gratitude to ${W.our} ${guidesLine}, ${dept}, for valuable guidance, suggestions and support throughout the project.`,
    `${W.We} also thank all the teaching and non-teaching staff of the ${dept} for their help, and ${W.our} parents and friends for their constant support and encouragement.`,
  ];
  return [
    ...blank(1),
    C("ACKNOWLEDGEMENT", { size: 30, bold: true, color: CYAN, after: 300 }),
    ...paras.map((t) => P(t, { line: 400, after: 160 })),
    ...blank(2),
    ...D.students.map((s) => P(`${s.name} (${s.usn})`, { align: AlignmentType.RIGHT, bold: true, after: 0 })),
  ];
}
function abstractPage() {
  return [
    ...blank(1),
    C("ABSTRACT", { size: 30, bold: true, after: 300 }),
    ...ABSTRACT.map((t) => P(t, { line: 400, after: 160 })),
    P(`**Keywords:** ${KEYWORDS}`, { before: 160 }),
  ];
}

// ---------- chapters ----------
const figures = []; // {num, caption}
const tables = [];
function chapterBody(ch) {
  let fig = 0, tab = 0;
  const out = [
    P(`CHAPTER ${ch.n}`, { size: 32, bold: true, align: AlignmentType.LEFT, after: 120, keepNext: true }),
    C(ch.title, { size: 32, bold: true, after: 360, keepNext: true }),
  ];
  for (const b of ch.blocks) {
    const [kind] = b;
    if (kind === "h") out.push(H(b[1]));
    else if (kind === "sub") out.push(SUB(b[1]));
    else if (kind === "p") out.push(P(b[1]));
    else if (kind === "eq") out.push(P(b[1], { align: AlignmentType.CENTER, italics: true, before: 60, after: 160 }));
    else if (kind === "review") out.push(P(b[1], { bold: true, align: AlignmentType.LEFT, after: 40, keepNext: true }), P(b[2]));
    else if (kind === "list" || kind === "bullets") {
      b[1].forEach((item, i) => out.push(P(`${kind === "list" ? `${i + 1}.` : "•"}\t${item}`, {
        indent: { left: 500, hanging: 360 }, after: 60,
      })));
    } else if (kind === "fig") {
      fig++;
      const num = `${ch.n}.${fig}`;
      const isShot = b[1].startsWith("ui-");
      out.push(image(path.join(dir, "img", b[1]), b[3] ?? (isShot ? TEXT_WIDTH_PX : TEXT_WIDTH_PX - 10)));
      out.push(C(`Fig. ${num} ${b[2]}`, { size: 22, after: 240 }));
      figures.push({ num, caption: b[2] });
    } else if (kind === "table") {
      tab++;
      const num = `${ch.n}.${tab}`;
      out.push(C(`Table ${num} ${b[1]}`, { size: 22, bold: true, before: 120, after: 80, keepNext: true }));
      out.push(table(b[2], b[3]));
      out.push(new Paragraph({ children: [], spacing: { after: 160 } }));
      tables.push({ num, caption: b[1] });
    } else if (kind === "pagebreak") out.push(pageBreak());
  }
  return out;
}
const chapterSections = CHAPTERS.map((ch) => ({ ch, body: chapterBody(ch) }));

function referencesBody() {
  return [
    P("REFERENCES", { size: 32, bold: true, align: AlignmentType.LEFT, after: 300, keepNext: true }),
    ...REFERENCES.map((r, i) => P(`[${i + 1}]\t${r}`, { indent: { left: 600, hanging: 600 }, align: AlignmentType.LEFT, after: 140 })),
  ];
}

// ---------- contents pages (page numbers filled in by a second pass) ----------
function contents(pages = {}) {
  const pg = (k) => String(pages[k] ?? "");
  const rows = [["Chapter No.", "Contents", "Page No."], ["", "Abstract", pg("abstract")]];
  if (FULL) rows.push(["", "List of Figures", pg("lof")], ["", "List of Tables", pg("lot")]);
  for (const { ch } of chapterSections) {
    rows.push([String(ch.n), `**${ch.title.replace(/\b(\w)(\w*)/g, (m, a, b) => a + b.toLowerCase()).replace(/\bAnd\b/g, "and")}**`, pg(`ch${ch.n}`)]);
    if (FULL) for (const [kind, text] of ch.blocks) if (kind === "h" && /^\d+\.\d+ /.test(text)) rows.push(["", `      ${text}`, pg(`h:${text}`)]);
  }
  rows.push(["", "**References**", pg("refs")]);
  const center = [AlignmentType.CENTER, AlignmentType.LEFT, AlignmentType.CENTER];
  return [
    C("TABLE OF CONTENTS", { size: 30, bold: true, after: 240 }),
    table(rows, [16, 68, 16], { size: 22, align: center }),
    ...(FULL ? [] : [
      C("LIST OF FIGURES AND TABLES", { size: 26, bold: true, before: 360, after: 200 }),
      table([["No.", "Title", "Page No."], ...figures.map((f) => [`Fig. ${f.num}`, f.caption, pg(`fig:${f.num}`)]),
        ...tables.map((t) => [`Table ${t.num}`, t.caption, pg(`tab:${t.num}`)])], [16, 68, 16], { size: 22, align: center }),
    ]),
    ...(FULL ? [
      pageBreak(),
      C("LIST OF FIGURES", { size: 30, bold: true, after: 240 }),
      table([["Fig. No.", "Title", "Page No."], ...figures.map((f) => [f.num, f.caption, pg(`fig:${f.num}`)])], [16, 68, 16], { size: 22, align: center }),
      ...blank(1),
      C("LIST OF TABLES", { size: 30, bold: true, after: 240, before: 240 }),
      table([["Table No.", "Title", "Page No."], ...tables.map((t) => [t.num, t.caption, pg(`tab:${t.num}`)])], [16, 68, 16], { size: 22, align: center }),
    ] : []),
  ];
}

// Concise version: a short acknowledgement and the abstract share one page.
function ackAndAbstract() {
  return [
    C("ACKNOWLEDGEMENT", { size: 28, bold: true, color: CYAN, after: 160 }),
    P(`${W.We} express ${W.our} gratitude to ${D.management} and the management of **${collegeName}** for the infrastructure and facilities, to ${W.our} Principal **${D.principal}**, and to **${D.hod.name}**, ${D.hod.designation}, for their support. ${W.We} ${W.am} deeply grateful to ${W.our} ${guidesLine}, ${dept}, for valuable guidance throughout this project, and to all the staff of the department, ${W.our} parents and friends for their encouragement.`),
    P(`— ${studentsInline}`, { align: AlignmentType.RIGHT, italics: true, after: 240 }),
    C("ABSTRACT", { size: 28, bold: true, after: 160 }),
    ...ABSTRACT.map((t) => P(t, { after: 100 })),
    P(`**Keywords:** ${KEYWORDS}`),
  ];
}

function buildDoc(pages) {
  if (!FULL) {
    return new Document({
      creator: "BDA Tutor project team",
      title: `${D.projectTitle} – Project Report`,
      styles: { default: { document: { run: { font: FONT, size: 24 } } } },
      sections: [
        // Concise version: no certificate, declaration or acknowledgement pages.
        section(titlePage()),
        section(abstractPage(), "ABSTRACT"),
        section(contents(pages)),
        // Every chapter (and the references) starts on a new page, with its name in the page header.
        ...chapterSections.map(({ ch, body }) => section(body, ch.header)),
        section(referencesBody(), "REFERENCES"),
      ],
    });
  }
  return new Document({
    creator: "BDA Tutor project team",
    title: `${D.projectTitle} – Project Report`,
    styles: { default: { document: { run: { font: FONT, size: 24 } } } },
    sections: [
      section(titlePage()),
      section(certificate()),
      section(declaration()),
      section(acknowledgement()),
      section(abstractPage(), "ABSTRACT"),
      section(contents(pages)),
      ...chapterSections.map(({ ch, body }) => section(body, ch.header)),
      section(referencesBody(), "REFERENCES"),
    ],
  });
}

// Find the page of each heading in the PDF text (pdftotext) to fill in the contents pages.
function findPages(pdf) {
  const text = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" });
  const pagesText = text.split("\f").map((t) => t.replace(/\s+/g, " "));
  const firstAfter = (needle, from = 0) => {
    for (let i = from; i < pagesText.length; i++) if (pagesText[i].includes(needle)) return i + 1;
    return undefined;
  };
  const norm = (s) => s.replace(/\*\*/g, "").replace(/\s+/g, " ");
  const contentsEnd = firstAfter(FULL ? "LIST OF TABLES" : "LIST OF FIGURES AND TABLES") ?? 0;
  const pages = {
    abstract: firstAfter("ABSTRACT Big Data") ?? firstAfter("ABSTRACT"),
    ...(FULL ? { lof: firstAfter("LIST OF FIGURES"), lot: firstAfter("LIST OF TABLES") } : {}),
    refs: firstAfter("REFERENCES [1]", contentsEnd) ?? firstAfter("REFERENCES", contentsEnd),
  };
  for (const { ch } of chapterSections) {
    pages[`ch${ch.n}`] = firstAfter(`CHAPTER ${ch.n}`, contentsEnd);
    for (const [kind, t] of ch.blocks) if (kind === "h" && /^\d+\.\d+ /.test(t)) pages[`h:${t}`] = firstAfter(norm(t), contentsEnd);
  }
  for (const f of figures) pages[`fig:${f.num}`] = firstAfter(`Fig. ${f.num} ${f.caption.slice(0, 30)}`, contentsEnd);
  for (const t of tables) pages[`tab:${t.num}`] = firstAfter(`Table ${t.num} ${t.caption.slice(0, 30)}`, contentsEnd);
  return pages;
}

function toPdf(docx) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "report-"));
  execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", outDir, docx], { stdio: "ignore" });
  return path.join(outDir, path.basename(docx).replace(/\.docx$/, ".pdf"));
}

let hasOffice = true;
try { execFileSync("soffice", ["--version"], { stdio: "ignore" }); execFileSync("pdftotext", ["-v"], { stdio: "ignore" }); } catch { hasOffice = false; }

// Pass 1 without page numbers; pass 2 (and 3, in case numbers changed the layout) with them.
let pages = {};
fs.writeFileSync(`${OUT}.docx`, await Packer.toBuffer(buildDoc(pages)));
if (hasOffice) {
  for (let pass = 0; pass < 2; pass++) {
    pages = findPages(toPdf(`${OUT}.docx`));
    fs.writeFileSync(`${OUT}.docx`, await Packer.toBuffer(buildDoc(pages)));
  }
  fs.copyFileSync(toPdf(`${OUT}.docx`), `${OUT}.pdf`);
  const missing = Object.entries(pages).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) console.warn("Page numbers not found for:", missing.join(", "));
  console.log(`Wrote ${OUT}.docx and ${OUT}.pdf`);
} else {
  console.log(`Wrote ${OUT}.docx (install LibreOffice to also get the PDF and contents page numbers)`);
}

// Concise version: the certificate, declaration and acknowledgement go in a separate file.
if (!FULL) {
  const FRONT = path.join(dir, "BDA-Tutor-Certificate-Declaration-Acknowledgement");
  const plain = (children) => ({ properties: pageProps, headers: { default: new Header({ children: [] }) }, children });
  const front = new Document({
    creator: "BDA Tutor project team",
    title: `${D.projectTitle} – Certificate, Declaration and Acknowledgement`,
    styles: { default: { document: { run: { font: FONT, size: 24 } } } },
    sections: [plain(certificate()), plain(declaration()), plain(acknowledgement())],
  });
  fs.writeFileSync(`${FRONT}.docx`, await Packer.toBuffer(front));
  if (hasOffice) fs.copyFileSync(toPdf(`${FRONT}.docx`), `${FRONT}.pdf`);
  console.log(`Wrote ${FRONT}.docx${hasOffice ? " and .pdf" : ""}`);
}
