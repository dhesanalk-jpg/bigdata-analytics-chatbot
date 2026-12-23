# 🐘 BDA Tutor: Big Data Analytics Chatbot

A chatbot that helps students with **concept explanations, examples, practice and troubleshooting** in Big Data Analytics. It finds the relevant course notes **before** it answers, explains the answer step by step, and checks any calculations.

## Problem statement

Students need an easy way to get reliable, up-to-date help with Big Data concepts, examples, practice and troubleshooting. Searching through many sources by hand is slow and confusing. This chatbot gives them a chat interface and looks up the relevant information before it answers.

## How the design maps to the implementation

| Design column | Where it is implemented |
|---|---|
| **Searching strategy**: detect topic → find relevant notes/examples by keyword and semantic similarity → answer with a stepwise explanation → check code/calculations where suitable | `lib/topics.js` (topic and answer-mode detection) → `lib/retrieval.js` (BM25 keyword search plus OpenAI embedding similarity, or hosted File Search) → `lib/chat.js` (stepwise answer templates for each mode) → `calculate` function tool or Code Interpreter |
| **Chatbot application**: concept explanations, examples, practice and troubleshooting | Four answer modes, each with its own response format (see `MODE_GUIDE` in `lib/chat.js`) |
| **OpenAI tools**: Responses API, File Search, function calling, Moderation, optional web search and Code Interpreter, vision | All in `lib/chat.js`. Each optional tool is turned on by a switch in `.env`. Vision lets students attach a screenshot of an error. |
| **Expected user interface**: chat window, subject/topic selector, code or question input, formatted answer, code block, example/output panel, regenerate and feedback controls | `public/`: topic sidebar, **Question / Code** input tabs, Markdown answers with highlighted, copyable code blocks, a right-hand **Examples / Sources / Checks / Details** panel, and **↻ Regenerate**, 👍 and 👎 (with comment) buttons |

### OpenAI tool used in each phase

1. **UI**: web chat interface (`public/`, no OpenAI).
2. **Prompt and context**: **Responses API**. Instructions are built from the detected topic and answer mode. The conversation continues through `previous_response_id`.
3. **Notes retrieval**: **File Search** if `OPENAI_VECTOR_STORE_ID` is set. Otherwise the app does its own retrieval with embeddings and keywords over `notes/*.md`, and the model can call the `search_course_notes` function to fetch more notes.
4. **Code/calculation**: **Code Interpreter** if it is enabled. Otherwise the app's own `calculate` function (a safe arithmetic parser, called through **function calling**).
5. **Safety**: **Moderation** (`omni-moderation-latest`) checks every question and attached image. Flagged requests are refused politely.
6. **Response**: **Responses API**. The final Markdown answer comes back with citations, checks, tools used and the response ID.

### Using Google Gemini instead (free tier)

OpenAI's API is pay-as-you-go. If you don't have API credit, you can run the same pipeline on **Google Gemini**, which has a free tier. Each OpenAI tool has a Gemini equivalent:

| Phase | OpenAI | Gemini |
|---|---|---|
| Prompt and response | Responses API | `generateContent` (the server keeps the conversation history) |
| Notes retrieval | File Search, or local search with `text-embedding-3-small` | Local search with `gemini-embedding-001` |
| Function calling | `calculate`, `search_course_notes` | Same two functions |
| Code/calculation | Code Interpreter | Code execution |
| Web search | `web_search` | Google Search grounding |
| Safety | Moderation API | Gemini's built-in safety filters |
| Vision | `input_image` | `inlineData` image parts |

On the free tier, the newest model is sometimes overloaded ("experiencing high demand"). When that happens, the chatbot automatically answers with the next model in `GEMINI_FALLBACK_MODELS` and skips the busy model for 5 minutes. The **Details** tab shows which model answered.

If Gemini answers fail with "Could not reach the Gemini API", run `npm run check-gemini`. It tests the connection from Node.js to Gemini step by step and times each one, without printing your key.

Gemini won't combine your own functions with its built-in tools in one request. So when `ENABLE_CODE_INTERPRETER` or `ENABLE_WEB_SEARCH` is on, the Gemini version uses code execution and/or Google Search **instead of** the two functions.

If your assignment requires OpenAI tools, check with your instructor before you submit the Gemini version.

If no API key is set, the bot still works in **offline mode**. It answers directly from the course notes and still runs the calculator.

## Run it

Requires Node.js 18 or newer.

```bash
git clone https://github.com/dhesanalk-jpg/bigdata-analytics-chatbot.git
```

```bash
cd bigdata-analytics-chatbot
```

```bash
npm install
```

```bash
cp .env.example .env
```

Open `.env` and add **one** key:
- **OpenAI** (paid): `OPENAI_API_KEY=...` from https://platform.openai.com/api-keys
- **Gemini** (free tier): `GEMINI_API_KEY=...` from https://aistudio.google.com/apikey

If you add both, put `AI_PROVIDER=openai` or `AI_PROVIDER=gemini` in `.env` to choose. Then start the server:

```bash
npm start
```

Open http://localhost:3000.

### Optional: use OpenAI's hosted File Search

Upload the notes to a vector store once:

```bash
npm run upload-notes
```

Put the printed ID into `.env` as `OPENAI_VECTOR_STORE_ID=vs_...` and restart. The model will then search the notes with the `file_search` tool.

### Settings (`.env`)

| Variable | Default | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | (empty) | Uses OpenAI for AI answers |
| `OPENAI_MODEL` | `gpt-5.4-mini` | Model used by the Responses API |
| `GEMINI_API_KEY` | (empty) | Uses Google Gemini for AI answers (free tier) |
| `GEMINI_MODEL` | `gemini-flash-latest` | Gemini model (`gemini-flash-latest` always points to the newest Flash model) |
| `GEMINI_FALLBACK_MODELS` | `gemini-2.5-flash,gemini-flash-lite-latest` | Backup Gemini models, used automatically while the main model is overloaded |
| `AI_PROVIDER` | (empty) | `openai` or `gemini`, to choose when both keys are set |
| `OPENAI_VECTOR_STORE_ID` | (empty) | Turns on hosted File Search |
| `ENABLE_EMBEDDINGS` | `true` | Adds semantic similarity to local retrieval |
| `ENABLE_MODERATION` | `true` | Runs an OpenAI Moderation check on every question (Gemini always uses its own safety filters) |
| `ENABLE_CODE_INTERPRETER` | `false` | Lets the model run Python to check answers (OpenAI Code Interpreter or Gemini code execution) |
| `ENABLE_WEB_SEARCH` | `false` | Lets the model search the web for up-to-date information (OpenAI web search or Gemini Google Search) |

## Download answers as PDF, Word or Excel

Every answer has a **⬇ Download** button, and **⬇ Export chat** in the header saves the whole conversation:

- **PDF** and **Word (.docx)**: the question, the formatted answer (headings, lists, tables, code, expected output), the calculation checks and the sources.
- **Excel (.xlsx)**: an *Answers* sheet, plus a *Practice* sheet with questions and answers in columns, one sheet per table in the answers, and *Code*, *Sources* and *Checks* sheets. For example, ask *"Compare NoSQL database types in a table"*, then download it as Excel to get a real spreadsheet.

The files are built on the server (`lib/export/`) with `pdfkit` (using the free DejaVu fonts, so symbols such as σ, → and ✓ print correctly), `docx` and `write-excel-file`.

## Course notes (knowledge base)

`notes/` holds 10 topic files with 82 sections: Fundamentals, Hadoop/HDFS/YARN, MapReduce, Spark, Hive/SQL, NoSQL/CAP, Streaming (Kafka/Flink), Data Warehousing/ETL, ML at scale, and Statistics/Visualisation. Each file has **Concept**, **Example**, **Practice** (with answers) and **Troubleshooting** sections.

To add your own lecture notes, create another `notes/NN-name.md` file:

```markdown
---
topic: spark
title: My Spark lecture
---

## Concept: Something
...
## Example: Something
...
```

`topic` must be one of: `fundamentals hadoop mapreduce spark hive nosql streaming warehousing ml statistics`. Restart the server to re-index, and run `npm run upload-notes` again if you use File Search.

## Project structure

```
bigdata-analytics-chatbot/
├── server.js              Express server: /api/config, /api/chat, /api/export, /api/feedback
├── lib/
│   ├── chat.js            Pipeline: moderation → retrieval → Responses API tool loop → answer
│   ├── gemini.js          The same pipeline on Google Gemini (function calling, code execution, Google Search)
│   ├── topics.js          Topic catalogue, topic detection, answer-mode detection
│   ├── retrieval.js       Notes chunking, BM25, embeddings (cached in .cache/), hybrid ranking
│   ├── calculator.js      Safe expression evaluator behind the `calculate` function tool
│   ├── offline.js         Answers from the notes when there is no key or the API fails
│   ├── export/            Download answers as PDF, Word (.docx) or Excel (.xlsx)
│   └── config.js          Feature switches from the environment
├── notes/                 Knowledge base (Markdown)
├── public/                Chat UI (HTML/CSS/JS, no build step, no CDN)
├── scripts/upload-notes.js  Creates/updates the OpenAI vector store for File Search
└── test/core.test.js      Unit tests (npm test)
```

Feedback from 👍 and 👎 is saved to `data/feedback.jsonl`, so you can review weak answers and improve the notes.

## API

`POST /api/chat`

```json
{
  "message": "Why does my Spark driver run out of memory?",
  "code": "counts = rdd.groupByKey().collect()",
  "codeLanguage": "python",
  "topic": "spark",
  "mode": "troubleshoot",
  "previousResponseId": "resp_...",
  "image": "data:image/png;base64,..."
}
```

Only `message` or `code` is required. `topic` and `mode` are detected automatically when you leave them out. The response contains `answer` (Markdown), `topic`, `mode`, `sources`, `validations` (calculations and code runs), `tools`, `retrieval`, `responseId`, `model`, `moderation` and `offline`.

## Project report (VTU format)

`docs/report/` holds a VTU-style mini-project report for this chatbot
(`BDA-Tutor-Project-Report.pdf`, 13 pages, and an editable `.docx`; the longer 33-page version is `BDA-Tutor-Project-Report-Full.pdf`).

1. Put your names, USNs, guide, HOD, principal and college in `docs/report/details.json`
   (placeholders are in `[square brackets]` and show up highlighted in yellow).
2. Optionally save your college logo as a PNG and set `"collegeLogo": "img/college-logo.png"`.
3. Run `npm run report` for the concise 13-page report, or `npm run report -- --full` for the long one (`-Full` files). The PDF and the contents-page numbers need LibreOffice (`soffice`) and
   `pdftotext`; without them only the Word file is written (update the page numbers in Word).

The evaluation numbers in Chapter 5 come from `node docs/report/evaluate.js`.
