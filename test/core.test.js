import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate, findExpression } from "../lib/calculator.js";
import { detectTopic, detectMode } from "../lib/topics.js";
import { searchNotes, loadIndex } from "../lib/retrieval.js";
import { renderMarkdown, extractCodeBlocks } from "../public/js/markdown.js";
import { chat } from "../lib/chat.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseNotesFile } from "../lib/retrieval.js";

test("calculator evaluates HDFS sizing and rejects unsafe input", () => {
  assert.equal(calculate("ceil(700/128)*3").result, 18);
  assert.equal(calculate("1 GB / 128 MB").result, 8);
  assert.equal(calculate("500 * 3 * 1.25").result, 1875);
  assert.equal(calculate("2^3^2").result, 512);
  assert.equal(calculate("1,000,000 * 3").result, 3000000);
  assert.equal(calculate("max(3,500)").result, 500);
  assert.match(calculate("process.exit(1)").error, /Unknown name|Unexpected/);
  assert.match(calculate("5/0").error, /Division by zero/);
  assert.equal(findExpression("what is 50000 * 200 * 86400?").result, 864000000000);
  assert.equal(findExpression("explain hdfs"), null);
});

test("topic and mode detection", () => {
  assert.equal(detectTopic("Explain HDFS NameNode and DataNode").topic, "hadoop");
  assert.equal(detectTopic("reduceByKey vs groupByKey in pyspark").topic, "spark");
  assert.equal(detectTopic("Explain the CAP theorem").topic, "nosql");
  assert.equal(detectTopic("kafka consumer group lag").topic, "streaming");
  assert.equal(detectTopic("hello there").topic, null);
  assert.equal(detectMode("NameNode is in safe mode, what do I do?", false), "troubleshoot");
  assert.equal(detectMode("give me practice questions on hive", false), "practice");
  assert.equal(detectMode("show me an example of a star schema", false), "example");
  assert.equal(detectMode("what is a data lake", false), "concept");
  assert.equal(detectMode("", true), "troubleshoot");
});

test("notes index and keyword retrieval", async () => {
  assert.ok(loadIndex().N >= 60);
  const top = async (q, opts) => (await searchNotes(q, opts)).results[0];
  assert.equal((await top("Name node is in safe mode")).heading, "Troubleshooting: HDFS problems");
  assert.equal((await top("difference between reduceByKey and groupByKey")).topic, "spark");
  assert.equal((await top("tumbling sliding session windows")).topic, "streaming");
  assert.equal((await top("support confidence lift market basket")).topic, "ml");
  assert.equal((await searchNotes("zzzz qqqq")).results.length, 0);
});

test("markdown renderer escapes HTML and collapses answers", () => {
  const html = renderMarkdown("Hi <script>x</script> [1]\n\n### Answers\n1. secret\n\n```sql\nSELECT 1\n```");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes('class="cite"'));
  assert.ok(html.includes('<details class="answers">'));
  assert.ok(!renderMarkdown("[x](javascript:alert(1))").includes("href"));
  assert.deepEqual(extractCodeBlocks("```python\nprint(1)\n```"), [{ lang: "python", code: "print(1)" }]);
});

test("chat works offline without an API key", async () => {
  const saved = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const bad = await chat({ message: "" });
    assert.equal(bad.status, 400);
    const r = await chat({ message: "Give me practice questions on Spark" });
    assert.equal(r.status, 200);
    assert.equal(r.body.offline, true);
    assert.equal(r.body.topic.id, "spark");
    assert.equal(r.body.mode.id, "practice");
    assert.match(r.body.answer, /### Answers/);
    assert.ok(r.body.sources.length > 0);
  } finally {
    if (saved !== undefined) process.env.OPENAI_API_KEY = saved;
  }
});

test("notes with Windows (CRLF) line endings are parsed", () => {
  const src = fs.readFileSync(new URL("../notes/02-hadoop-hdfs.md", import.meta.url), "utf8");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bda-")), "crlf.md");
  fs.writeFileSync(file, "\uFEFF" + src.replace(/\n/g, "\r\n"));
  const chunks = parseNotesFile(file);
  assert.equal(chunks.length, src.split("\n## ").length - 1);
  assert.equal(chunks[0].topic, "hadoop");
  assert.ok(!chunks.some((c) => c.heading.includes("\r") || c.text.includes("\r")));
});
