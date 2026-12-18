import { renderMarkdown, extractCodeBlocks, escapeHtml, highlight } from "./markdown.js";

const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, html = "") => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  if (html) n.innerHTML = html;
  return n;
};

const TOPIC_ICONS = { auto: "✨", fundamentals: "📚", hadoop: "🐘", mapreduce: "🗺️", spark: "⚡", hive: "🐝", nosql: "🗄️", streaming: "🌊", warehousing: "🏛️", ml: "🤖", statistics: "📊" };
const MODE_ICONS = { auto: "✨", concept: "📘", example: "🧪", practice: "📝", troubleshoot: "🛠️" };
const SUGGESTIONS = {
  auto: ["What are the 5 Vs of Big Data?", "Difference between Hadoop and Spark", "Explain the CAP theorem with examples", "How many blocks does a 1 GB file use in HDFS?"],
  fundamentals: ["Explain the 5 Vs of Big Data with examples", "Batch vs stream processing — when to use which?", "Lambda vs Kappa architecture", "A sensor sends 50,000 readings/sec of 200 bytes. Data per day?"],
  hadoop: ["Explain HDFS read and write flow", "How does rack awareness place replicas?", "Storage needed for 500 TB with replication 3?", "NameNode is in safe mode — what should I do?"],
  mapreduce: ["Walk me through word count in MapReduce", "Why can't a combiner compute an average?", "Write a Python mapper and reducer for max temperature per year", "Error: Output directory already exists"],
  spark: ["Transformations vs actions and lazy evaluation", "reduceByKey vs groupByKey", "PySpark example: revenue per region from CSV", "Driver OutOfMemoryError after collect()"],
  hive: ["Managed vs external tables in Hive", "Partitioning vs bucketing", "Write a query for the top 3 products per region", "Partitioned table returns 0 rows — why?"],
  nosql: ["Explain the CAP theorem", "Which NoSQL type fits which use case?", "Cassandra RF=3: when are reads strongly consistent?", "Cassandra asks for ALLOW FILTERING — what's wrong?"],
  streaming: ["How do Kafka partitions and consumer groups work?", "Tumbling vs sliding vs session windows", "Spark Structured Streaming windowed count from Kafka", "Kafka consumer lag keeps growing"],
  warehousing: ["Star schema vs snowflake schema", "ETL vs ELT", "Explain SCD Type 1, 2 and 3", "Totals are inflated after joining a dimension"],
  ml: ["Transformer vs Estimator in Spark ML", "Build a Spark MLlib classification pipeline", "Compute precision, recall and F1 from a confusion matrix", "Support, confidence and lift for bread → butter"],
  statistics: ["Mean vs median — which is better with outliers?", "Compute variance and std dev of 4, 8, 6, 5, 3, 7, 9, 6", "What is HyperLogLog used for?", "Which chart should I use for my data?"],
};

const state = {
  config: null,
  topic: localStorage.getItem("bda.topic") || "auto",
  mode: "auto",
  input: "question",
  image: null,
  thread: null,      // previous_response_id of the latest answer
  turns: [],
  selected: null,    // turn shown in the example/output panel
  busy: false,
};

/* ---------- Setup ---------- */

async function init() {
  try {
    state.config = await (await fetch("api/config")).json();
  } catch {
    state.config = { topics: [], modes: [], features: {}, model: null };
  }
  if (!state.config.topics.some((t) => t.id === state.topic)) state.topic = "auto";
  renderStatus();
  renderSelectors();
  renderSuggestions();
  renderChips();
  bindComposer();
  bindPanel();
  setupMic();
  $("#questionInput").focus();
}

function renderStatus() {
  const f = state.config.features || {};
  const s = $("#status");
  s.innerHTML = "";
  if (!f.openai && !f.gemini) {
    s.append(el("span", { class: "badge offline", title: "Set OPENAI_API_KEY or GEMINI_API_KEY to enable AI answers" }, "Offline mode · course notes only"));
    return;
  }
  const geminiBuiltins = f.gemini && (f.codeInterpreter || f.webSearch);
  const items = f.gemini ? [
    ["Gemini", true, state.config.model],
    ["Notes retrieval", true, f.embeddings ? "keyword + embeddings" : "keyword"],
    ["Function calling", !geminiBuiltins, geminiBuiltins ? "off while code execution / Google Search is on" : "calculate, search_course_notes"],
    ["Safety filters", true, "Gemini built-in safety"],
    ["Code execution", f.codeInterpreter],
    ["Google Search", f.webSearch],
  ] : [
    ["Responses API", true, state.config.model],
    [f.fileSearch ? "File Search" : "Notes retrieval", true, f.fileSearch ? "OpenAI vector store" : f.embeddings ? "keyword + embeddings" : "keyword"],
    ["Function calling", true, "calculate, search_course_notes"],
    ["Moderation", f.moderation],
    ["Code Interpreter", f.codeInterpreter],
    ["Web search", f.webSearch],
  ];
  for (const [name, on, title] of items) s.append(el("span", { class: `badge${on ? " on" : ""}`, title: title || (on ? "enabled" : "disabled") }, `${on ? "●" : "○"} ${name}`));
}

function radio(list, current, onPick, icons) {
  return list.map(({ id, label }) => el("button", {
    type: "button", class: "opt", role: "radio", "aria-checked": String(id === current), "data-id": id,
    onclick: () => onPick(id),
  }, `<span class="ico">${icons[id] || "•"}</span><span>${escapeHtml(label)}</span>`));
}

function renderSelectors() {
  const topics = [{ id: "auto", label: "Auto-detect" }, ...state.config.topics];
  const modes = [{ id: "auto", label: "Auto (from my question)" }, ...state.config.modes];
  $("#topicList").replaceChildren(...radio(topics, state.topic, setTopic, TOPIC_ICONS));
  $("#modeList").replaceChildren(...radio(modes, state.mode, setMode, MODE_ICONS));
}

function setTopic(id) {
  state.topic = id;
  localStorage.setItem("bda.topic", id);
  renderSelectors(); renderSuggestions(); renderChips();
}
function setMode(id) {
  state.mode = id;
  renderSelectors(); renderChips();
}

function renderSuggestions() {
  const list = SUGGESTIONS[state.topic] || SUGGESTIONS.auto;
  $("#suggestions").replaceChildren(...list.map((q) => el("button", { type: "button", class: "suggestion", onclick: () => ask(q) }, escapeHtml(q))));
}

// Compact selectors in the composer (the only selectors on small screens).
function renderChips() {
  const topics = [{ id: "auto", label: "Auto topic" }, ...state.config.topics];
  const modes = [{ id: "auto", label: "Auto mode" }, ...state.config.modes];
  const sel = (items, value, onChange, label) => {
    const s = el("select", { class: "tag", "aria-label": label, onchange: (e) => onChange(e.target.value) });
    for (const it of items) s.append(el("option", { value: it.id, selected: it.id === value }, escapeHtml(it.label)));
    return s;
  };
  $("#contextChips").replaceChildren(sel(topics, state.topic, setTopic, "Topic"), sel(modes, state.mode, setMode, "Answer type"));
}

/* ---------- Composer: question or code input ---------- */

function bindComposer() {
  const q = $("#questionInput");
  const autosize = () => { q.style.height = "auto"; q.style.height = Math.min(q.scrollHeight, 180) + "px"; };
  q.addEventListener("input", autosize);
  q.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#composer").requestSubmit(); }
  });
  $("#composer").addEventListener("submit", (e) => { e.preventDefault(); submit(); });

  for (const tab of document.querySelectorAll(".composer-tabs .tab")) {
    tab.addEventListener("click", () => setInput(tab.dataset.input));
  }

  $("#imageInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      state.image = await downscale(file);
      renderAttachment();
    } catch {
      alert("Could not read that image.");
    }
  });

  document.querySelectorAll(".welcome-card").forEach((b) => b.addEventListener("click", () => {
    setMode(b.dataset.mode);
    ask(b.dataset.q);
  }));
  $("#newChat").addEventListener("click", newChat);
  $("#exportChat").addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMenu($("#exportChat").parentElement, $("#exportChat"), (fmt) => download(fmt, state.turns));
  });
}

function setInput(kind) {
  state.input = kind;
  document.querySelectorAll(".composer-tabs .tab").forEach((t) => {
    const on = t.dataset.input === kind;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", String(on));
  });
  $("#codeArea").hidden = kind !== "code";
  $("#questionInput").placeholder = kind === "code"
    ? "Describe the problem (optional), e.g. “why does this fail?”"
    : "Ask about Hadoop, Spark, Kafka, NoSQL, Hive, ML at scale…";
  (kind === "code" ? $("#codeInput") : $("#questionInput")).focus();
}

function downscale(file, max = 1600) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

function renderAttachment() {
  const a = $("#attachment");
  if (!state.image) { a.hidden = true; a.innerHTML = ""; return; }
  a.hidden = false;
  a.innerHTML = "";
  a.append(el("img", { src: state.image, alt: "Attached screenshot" }), el("span", {}, "Screenshot attached"),
    el("button", { type: "button", onclick: () => { state.image = null; renderAttachment(); } }, "Remove"));
}

function setupMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  const btn = $("#micBtn");
  btn.hidden = false;
  let rec = null;
  btn.addEventListener("click", () => {
    if (rec) { rec.stop(); return; }
    rec = new SR();
    rec.lang = navigator.language || "en-US";
    rec.interimResults = true;
    const base = $("#questionInput").value;
    rec.onresult = (e) => {
      const text = [...e.results].map((r) => r[0].transcript).join("");
      $("#questionInput").value = (base ? base + " " : "") + text;
      $("#questionInput").dispatchEvent(new Event("input"));
    };
    rec.onend = () => { rec = null; btn.classList.remove("recording"); };
    btn.classList.add("recording");
    rec.start();
  });
}

function newChat() {
  state.thread = null;
  state.turns = [];
  state.selected = null;
  $("#messages").replaceChildren($("#welcome") || el("div"));
  const w = $("#welcome");
  if (w) w.hidden = false;
  renderPanel(null);
  updateExportButton();
  $("#questionInput").focus();
}

/* ---------- Asking ---------- */

function ask(text) {
  setInput("question");
  $("#questionInput").value = text;
  submit();
}

function submit() {
  if (state.busy) return;
  const message = $("#questionInput").value.trim();
  const code = state.input === "code" ? $("#codeInput").value.replace(/\s+$/, "") : "";
  if (!message && !code) { $("#questionInput").focus(); return; }
  const turn = {
    message, code, codeLanguage: code ? $("#codeLang").value : "", image: state.image,
    topic: state.topic, mode: state.mode, prevId: state.thread,
  };
  $("#questionInput").value = "";
  $("#questionInput").style.height = "auto";
  if (code) $("#codeInput").value = "";
  state.image = null;
  renderAttachment();
  state.turns.forEach((t) => t.regen && (t.regen.hidden = true)); // only the latest answer can be regenerated
  state.turns.push(turn);
  appendUser(turn);
  turn.bubble = appendBot();
  run(turn);
}

async function run(turn) {
  state.busy = true;
  $("#sendBtn").disabled = true;
  showTyping(turn.bubble, turn);
  try {
    const res = await fetch("api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: turn.message, code: turn.code, codeLanguage: turn.codeLanguage, image: turn.image,
        topic: turn.topic === "auto" ? null : turn.topic, mode: turn.mode === "auto" ? null : turn.mode,
        previousResponseId: turn.prevId,
      }),
    });
    const data = await res.json().catch(() => ({ error: `Server error (${res.status})` }));
    if (data.resetThread) { state.thread = null; turn.prevId = null; }
    if (!res.ok || data.error && !data.answer) throw new Error(data.error || `Server error (${res.status})`);
    turn.result = data;
    if (data.responseId) state.thread = data.responseId;
    renderAnswer(turn);
    selectTurn(turn);
    updateExportButton();
  } catch (err) {
    turn.bubble.innerHTML = "";
    turn.bubble.append(el("p", { class: "error-text" }, `⚠️ ${escapeHtml(err.message || "Network error")}`));
    const actions = el("div", { class: "actions" });
    actions.append(el("button", { type: "button", class: "act", onclick: () => run(turn) }, "↻ Try again"));
    turn.bubble.append(actions);
  } finally {
    state.busy = false;
    $("#sendBtn").disabled = false;
    scrollDown();
  }
}

function appendUser(turn) {
  const w = $("#welcome");
  if (w) w.hidden = true;
  const b = el("div", { class: "bubble" });
  if (turn.message) b.append(document.createTextNode(turn.message));
  if (turn.code) b.append(el("pre", {}, escapeHtml(turn.code)));
  if (turn.image) b.append(el("img", { src: turn.image, alt: "Attached screenshot" }));
  const m = el("div", { class: "msg user" });
  m.append(el("div", { class: "avatar", "aria-hidden": "true" }, "You"), b);
  $("#messages").append(m);
  scrollDown();
}

function appendBot() {
  const bubble = el("div", { class: "bubble" });
  const m = el("div", { class: "msg bot" });
  m.append(el("div", { class: "avatar", "aria-hidden": "true" }, "🐘"), bubble);
  $("#messages").append(m);
  return bubble;
}

function showTyping(bubble, turn) {
  const steps = ["Detecting topic…", "Searching course notes…", "Writing a step-by-step answer…", "Validating calculations…"];
  bubble.innerHTML = `<div class="typing" role="status"><i></i><i></i><i></i><span class="typing-label">${steps[0]}</span></div>`;
  let i = 0;
  const timer = setInterval(() => {
    const label = bubble.querySelector(".typing-label");
    if (!label || turn.result) return clearInterval(timer);
    i = Math.min(i + 1, steps.length - 1);
    label.textContent = steps[i];
  }, 1600);
  scrollDown();
}

function scrollDown() {
  const m = $("#messages");
  m.scrollTop = m.scrollHeight;
}

/* ---------- Formatted answer with regenerate & feedback controls ---------- */

function renderAnswer(turn) {
  const d = turn.result;
  const b = turn.bubble;
  b.innerHTML = "";
  const meta = el("div", { class: "meta" });
  if (d.topic?.id) meta.append(el("span", { class: "tag topic", title: d.topic.auto ? `Auto-detected (confidence ${Math.round(d.topic.confidence * 100)}%)` : "Chosen by you" }, `${TOPIC_ICONS[d.topic.id] || ""} ${escapeHtml(d.topic.label)}`));
  if (d.mode?.label) meta.append(el("span", { class: "tag" }, `${MODE_ICONS[d.mode.id] || ""} ${escapeHtml(d.mode.label)}`));
  if (d.offline) meta.append(el("span", { class: "tag warn" }, "Course notes only"));
  if (d.validations?.some((v) => v.type === "calculation" && !v.error)) meta.append(el("span", { class: "tag", title: "Numbers were checked with the calculator" }, "✔ Calculations checked"));
  if (d.validations?.some((v) => v.type === "code_interpreter")) meta.append(el("span", { class: "tag" }, "✔ Code executed"));
  b.append(meta);

  const answer = el("div", { class: "answer" }, renderMarkdown(d.answer || ""));
  b.append(answer);
  bindAnswer(answer, turn);

  const actions = el("div", { class: "actions" });
  turn.regen = el("button", { type: "button", class: "act", title: "Generate a new answer", onclick: () => regenerate(turn) }, "↻ Regenerate");
  const copy = el("button", { type: "button", class: "act", onclick: async () => {
    await navigator.clipboard?.writeText(d.answer || "");
    copy.textContent = "✓ Copied"; setTimeout(() => (copy.textContent = "⧉ Copy"), 1400);
  } }, "⧉ Copy");
  const up = el("button", { type: "button", class: "act", "aria-label": "Helpful", title: "Helpful", onclick: () => feedback(turn, "up", up, down) }, "👍");
  const down = el("button", { type: "button", class: "act", "aria-label": "Not helpful", title: "Not helpful", onclick: () => feedback(turn, "down", up, down) }, "👎");
  const show = el("button", { type: "button", class: "act", onclick: () => { selectTurn(turn); openPanel(); } }, "Examples & sources");
  if (d.blocked) turn.regen.hidden = true;
  const dl = el("div", { class: "dl-wrap" });
  const dlBtn = el("button", { type: "button", class: "act", "aria-haspopup": "menu", "aria-expanded": "false", title: "Download this answer" }, "⬇ Download");
  dlBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleMenu(dl, dlBtn, (fmt) => download(fmt, [turn])); });
  dl.append(dlBtn);
  if (d.blocked) dl.hidden = true;
  actions.append(turn.regen, copy, dl, up, down, el("span", { class: "spacer" }), show);
  if (d.offline && d.error) actions.append(el("span", { class: "note", title: d.error }, "API error — see tooltip"));
  b.append(actions);
}

function bindAnswer(root, turn) {
  root.querySelectorAll(".copy-code").forEach((btn) => btn.addEventListener("click", async () => {
    await navigator.clipboard?.writeText(btn.closest(".code-block").querySelector("code").textContent);
    btn.textContent = "Copied"; setTimeout(() => (btn.textContent = "Copy"), 1200);
  }));
  root.querySelectorAll(".cite").forEach((c) => c.addEventListener("click", () => {
    selectTurn(turn);
    showTab("sources");
    openPanel();
    const card = document.querySelector(`#paneSources [data-n="${c.dataset.cite}"]`);
    if (card) { card.scrollIntoView({ block: "nearest", behavior: "smooth" }); card.classList.remove("flash"); void card.offsetWidth; card.classList.add("flash"); }
  }));
}

/* ---------- Download answers as PDF / Word / Excel ---------- */

const FORMATS = [
  { id: "pdf", label: "PDF document", icon: "📄" },
  { id: "docx", label: "Word document", icon: "📝" },
  { id: "xlsx", label: "Excel spreadsheet", icon: "📊" },
];

function closeMenus() {
  document.querySelectorAll(".dl-menu").forEach((m) => m.remove());
  document.querySelectorAll('[aria-haspopup="menu"]').forEach((b) => b.setAttribute("aria-expanded", "false"));
}
document.addEventListener("click", closeMenus);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });

function toggleMenu(wrap, button, onPick) {
  const open = wrap.querySelector(".dl-menu");
  closeMenus();
  if (open) return;
  const menu = el("div", { class: "dl-menu", role: "menu" });
  for (const f of FORMATS) {
    menu.append(el("button", { type: "button", role: "menuitem", onclick: (e) => { e.stopPropagation(); closeMenus(); onPick(f.id); } },
      `<span aria-hidden="true">${f.icon}</span> ${f.label}`));
  }
  wrap.append(menu);
  button.setAttribute("aria-expanded", "true");
  menu.querySelector("button").focus();
}

function exportItem(turn) {
  const d = turn.result;
  return {
    question: turn.message, code: turn.code, codeLanguage: turn.codeLanguage, answer: d.answer,
    topic: d.topic?.label, mode: d.mode?.label, model: d.model || (d.offline ? "course notes (offline)" : ""),
    sources: (d.sources || []).map(({ n, title, doc, url, score }) => ({ n, title, doc, url, score })),
    validations: (d.validations || []).map(({ type, expression, formatted, error, code, logs }) => ({ type, expression, formatted: formatted != null ? String(formatted) : "", error, code, logs })),
  };
}

async function download(format, turns) {
  const items = turns.filter((t) => t.result && !t.result.blocked).map(exportItem);
  if (!items.length) return;
  const label = FORMATS.find((f) => f.id === format).label;
  toast(`Creating ${label}…`);
  try {
    const res = await fetch("api/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ format, items }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Server error (${res.status})`);
    const blob = await res.blob();
    const name = (res.headers.get("Content-Disposition") || "").match(/filename="([^"]+)"/)?.[1] || `bda-tutor.${format}`;
    const a = el("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    toast(`Downloaded ${name}`);
  } catch (err) {
    toast(`Download failed: ${err.message || "network error"}`, true);
  }
}

let toastTimer = null;
function toast(msg, isError = false) {
  let t = $("#toast");
  if (!t) { t = el("div", { id: "toast", role: "status", "aria-live": "polite" }); document.body.append(t); }
  t.textContent = msg;
  t.className = isError ? "show error" : "show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ""), isError ? 6000 : 2500);
}

function updateExportButton() {
  $("#exportChat").disabled = !state.turns.some((t) => t.result && !t.result.blocked);
}

function regenerate(turn) {
  if (state.busy) return;
  turn.result = null;
  turn.feedback = null;
  run(turn); // same question, same previous_response_id -> a fresh answer
}

async function feedback(turn, rating, up, down) {
  let comment = null;
  if (rating === "down") {
    comment = await askComment();
    if (comment === undefined) return;
  }
  up.classList.toggle("chosen", rating === "up");
  down.classList.toggle("chosen", rating === "down");
  turn.feedback = rating;
  fetch("api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      rating, comment, responseId: turn.result?.responseId || null, question: turn.message || turn.code.slice(0, 300),
      topic: turn.result?.topic?.id || null, mode: turn.result?.mode?.id || null,
    }),
  }).catch(() => {});
}

function askComment() {
  const dlg = $("#feedbackDialog");
  $("#feedbackComment").value = "";
  return new Promise((resolve) => {
    const done = (v) => { dlg.close(); cleanup(); resolve(v); };
    const onSubmit = (e) => { e.preventDefault(); done($("#feedbackComment").value.trim() || null); };
    const onSkip = () => done(null);
    const onCancel = () => { cleanup(); resolve(undefined); };
    const cleanup = () => {
      $("#feedbackForm").removeEventListener("submit", onSubmit);
      $("#feedbackCancel").removeEventListener("click", onSkip);
      dlg.removeEventListener("cancel", onCancel);
    };
    $("#feedbackForm").addEventListener("submit", onSubmit);
    $("#feedbackCancel").addEventListener("click", onSkip);
    dlg.addEventListener("cancel", onCancel);
    dlg.showModal();
    $("#feedbackComment").focus();
  });
}

/* ---------- Example / output panel ---------- */

function bindPanel() {
  document.querySelectorAll(".ptab").forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab)));
  $("#togglePanel").addEventListener("click", () => ($("#panel").classList.contains("open") ? closePanel() : openPanel()));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePanel(); });
}
function openPanel() { $("#panel").classList.add("open"); $("#togglePanel").setAttribute("aria-expanded", "true"); }
function closePanel() { $("#panel").classList.remove("open"); $("#togglePanel").setAttribute("aria-expanded", "false"); }

function showTab(name) {
  document.querySelectorAll(".ptab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  document.querySelectorAll(".ptab-pane").forEach((p) => (p.hidden = p.dataset.pane !== name));
}

function selectTurn(turn) {
  state.selected = turn;
  renderPanel(turn);
}

function codeCard(lang, code) {
  const wrap = el("div", { class: `code-block${lang === "output" ? " is-output" : ""}` },
    `<div class="code-head"><span>${escapeHtml(lang)}</span><button type="button" class="copy-code">Copy</button></div><pre><code>${highlight(code, lang)}</code></pre>`);
  wrap.querySelector(".copy-code").addEventListener("click", async (e) => {
    await navigator.clipboard?.writeText(code);
    e.target.textContent = "Copied"; setTimeout(() => (e.target.textContent = "Copy"), 1200);
  });
  return wrap;
}

function renderPanel(turn) {
  const d = turn?.result;
  const empty = (msg) => el("p", { class: "empty" }, msg);
  if (!d) {
    $("#paneExamples").replaceChildren(empty("Code and expected output from the latest answer will appear here."));
    $("#paneSources").replaceChildren(empty("The course notes used for the answer will appear here."));
    $("#paneChecks").replaceChildren(empty("Calculations and code runs used to validate the answer will appear here."));
    $("#paneDetails").replaceChildren(empty("Topic detection, answer mode and the OpenAI tools used will appear here."));
    $("#countSources").textContent = $("#countChecks").textContent = "";
    return;
  }

  // Examples: code blocks + outputs from the answer, plus code interpreter runs.
  const blocks = extractCodeBlocks(d.answer || "");
  const ex = [];
  blocks.forEach((blk, i) => {
    const card = el("div", { class: "card" });
    card.append(el("h4", {}, `<span class="num">${i + 1}</span>${blk.lang === "output" ? "Expected output" : `Example (${escapeHtml(blk.lang)})`}`), codeCard(blk.lang, blk.code));
    ex.push(card);
  });
  for (const v of d.validations || []) {
    if (v.type !== "code_interpreter") continue;
    const card = el("div", { class: "card" });
    card.append(el("h4", {}, "▶ Executed by Code Interpreter"), codeCard("python", v.code));
    if (v.logs) card.append(codeCard("output", v.logs));
    for (const src of v.images || []) card.append(el("img", { src, alt: "Code output", style: "max-width:100%;border-radius:8px;margin-top:6px" }));
    ex.push(card);
  }
  $("#paneExamples").replaceChildren(...(ex.length ? ex : [empty("This answer has no code or output examples. Ask for a “worked example” to get one.")]));

  // Sources.
  const src = (d.sources || []).map((s) => {
    const card = el("div", { class: "card", "data-n": s.n });
    const title = s.url ? `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.title)}</a>` : escapeHtml(s.title || s.file || "Source");
    card.append(el("h4", {}, `<span class="num">${s.n}</span><span>${title}</span>`));
    const sub = [s.type === "note" ? `📄 ${s.doc}` : s.type === "file" ? "📁 File Search" : "🌐 Web", s.score != null ? `relevance ${s.score}` : ""].filter(Boolean).join(" · ");
    card.append(el("div", { class: "sub" }, escapeHtml(sub)));
    if (s.snippet) {
      const plain = s.snippet.replace(/```\w*\n?/g, "").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*\n]+)\*/g, "$1").replace(/`([^`]+)`/g, "$1");
      const snip = el("p", { class: "snippet" }, escapeHtml(plain));
      const more = el("button", { type: "button", class: "more", onclick: () => { snip.classList.toggle("open"); more.textContent = snip.classList.contains("open") ? "Show less" : "Show more"; } }, "Show more");
      card.append(snip, more);
    }
    return card;
  });
  $("#paneSources").replaceChildren(...(src.length ? src : [empty("No course notes matched this question.")]));
  $("#countSources").textContent = src.length || "";

  // Checks: calculations validated by the calculate function / code runs.
  const checks = (d.validations || []).map((v) => {
    const card = el("div", { class: "card" });
    if (v.type === "calculation") {
      card.append(el("h4", {}, "🧮 Calculation (function calling)"));
      card.append(el("div", { class: "check" }, v.error
        ? `<span class="bad">✗</span><span>${escapeHtml(v.expression)} → ${escapeHtml(v.error)}</span>`
        : `<span class="ok">✓</span><span>${escapeHtml(v.expression)} = <strong>${escapeHtml(v.formatted)}</strong></span>`));
    } else {
      card.append(el("h4", {}, "▶ Code Interpreter run"));
      card.append(el("div", { class: "check" }, `<span class="ok">✓</span><span>${(v.code || "").split("\n").length} lines of Python executed${v.logs ? "" : " (no printed output)"}</span>`));
    }
    return card;
  });
  $("#paneChecks").replaceChildren(...(checks.length ? checks : [empty(d.offline ? "Calculations are checked by the AI model when an API key is configured." : "No calculations or code needed validating for this answer.")]));
  $("#countChecks").textContent = checks.length || "";

  // Details: the searching strategy pipeline for this answer.
  const det = el("div");
  const conf = Math.round((d.topic?.confidence ?? 0) * 100);
  det.append(el("dl", { class: "kv" }, `
    <dt>Topic</dt><dd>${escapeHtml(d.topic?.label || "—")} <small>(${d.topic?.auto ? "auto-detected" : "selected"})</small>${d.topic?.auto && d.topic?.id ? `<div class="bar" title="${conf}%"><span style="width:${conf}%"></span></div>` : ""}</dd>
    <dt>Answer mode</dt><dd>${escapeHtml(d.mode?.label || "—")} <small>(${d.mode?.auto ? "auto" : "selected"})</small></dd>
    <dt>Retrieval</dt><dd>${escapeHtml(d.retrieval || "—")}</dd>
    <dt>Model</dt><dd>${escapeHtml(d.model || (d.offline ? "none (offline)" : "—"))}</dd>
    <dt>Tools used</dt><dd>${escapeHtml((d.tools || []).join(", ") || "—")}</dd>
    <dt>Safety</dt><dd>${d.moderation?.checked ? `${d.moderation.flagged ? "Flagged by" : "Passed"} ${escapeHtml(d.moderation.by || "Moderation")}` : "Not checked"}</dd>`));
  const steps = [
    ["Detect topic", d.topic?.id ? d.topic.label : "general", true],
    ["Retrieve notes / examples", `${(d.sources || []).length} source(s)`, (d.sources || []).length > 0],
    ["Stepwise explanation", d.offline ? "from course notes" : (d.tools || [])[0] || "AI model", true],
    ["Validate code / calculation", `${(d.validations || []).length} check(s)`, (d.validations || []).length > 0],
  ];
  det.append(el("h4", { style: "margin:16px 0 0;font-size:14px" }, "Searching strategy"),
    el("ol", { class: "pipeline" }, steps.map(([n, s, ok]) => `<li class="${ok ? "done" : ""}">${n}<small>${escapeHtml(s)}</small></li>`).join("")));
  $("#paneDetails").replaceChildren(det);
}

init();
