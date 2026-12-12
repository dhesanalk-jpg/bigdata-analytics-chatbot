// Uploads notes/*.md to an OpenAI vector store for the hosted File Search tool.
// Usage: npm run upload-notes   (needs OPENAI_API_KEY in .env or the environment)
// Prints the vector store ID to put in OPENAI_VECTOR_STORE_ID.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
try {
  for (const line of fs.readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/(^|\s+)#.*$/, "").replace(/^(['"])(.*)\1$/, "$2");
  }
} catch { /* no .env */ }

if (!process.env.OPENAI_API_KEY) {
  console.error("Set OPENAI_API_KEY first (in .env or your environment).");
  process.exit(1);
}

const { default: OpenAI } = await import("openai");
const openai = new OpenAI();
const notesDir = path.join(root, "notes");
const files = fs.readdirSync(notesDir).filter((f) => f.endsWith(".md")).sort();

const existing = process.env.OPENAI_VECTOR_STORE_ID;
const store = existing
  ? await openai.vectorStores.retrieve(existing)
  : await openai.vectorStores.create({ name: "Big Data Analytics course notes" });
console.log(`${existing ? "Updating" : "Created"} vector store ${store.id}`);

const batch = await openai.vectorStores.fileBatches.uploadAndPoll(store.id, {
  files: files.map((f) => fs.createReadStream(path.join(notesDir, f))),
});
console.log(`Upload finished: ${batch.file_counts.completed} completed, ${batch.file_counts.failed} failed.`);
console.log(`\nAdd this line to .env:\nOPENAI_VECTOR_STORE_ID=${store.id}`);
