// Concise version of the report (about 10 pages of chapters). Same block format as content.js.
// Numbers in Chapter 5 come from docs/report/evaluate.js and `npm test`.

export const ABSTRACT = [
  "Students of Big Data Analytics need quick and reliable help with concepts, examples, practice and troubleshooting, but searching notes and forums manually is slow, and general chatbots can give answers that are off-syllabus or numerically wrong. This project presents **BDA Tutor**, a web-based chatbot that retrieves relevant course material before it answers.",
  "The chatbot detects the topic and the type of help requested, retrieves the most relevant notes using a hybrid of keyword (BM25) and semantic (embedding) similarity, generates a stepwise answer grounded in those notes, and validates calculations and code with a calculator function and a code-execution tool. User input is screened by a moderation step. The system is built with Node.js and Express and uses the OpenAI Responses API (File Search, function calling, Code Interpreter, Moderation) or, alternatively, the Google Gemini API. A knowledge base of 82 note sections covers 10 syllabus topics, and answers can be exported to PDF, Word and Excel.",
  "On 40 test questions, topic detection was 92.5% accurate, answer-type detection 100%, and the top three retrieved notes always included the correct topic. The calculator was correct for all 10 test expressions, and all automated tests passed.",
];
export const KEYWORDS = "Big Data Analytics, Chatbot, Retrieval-Augmented Generation, BM25, Embeddings, OpenAI Responses API, Gemini API, Function Calling, Moderation.";

export const CHAPTERS = [
  {
    n: 1, title: "INTRODUCTION", header: "INTRODUCTION", blocks: [
      ["h", "1.1 Introduction"],
      ["p", "Big Data Analytics (BDA) deals with storing and processing data that is too large or fast for traditional systems, using tools such as Hadoop, Spark, Hive, Kafka and NoSQL databases. Learners must combine theory, programming, numerical reasoning and troubleshooting of distributed jobs. Large Language Models (LLMs) can explain topics conversationally, but on their own they may hallucinate, drift from the syllabus or make arithmetic mistakes. **BDA Tutor** combines an LLM with retrieval of curated course notes, tool calls and safety checks to give dependable help."],
      ["h", "1.2 Problem Statement"],
      ["p", "Users need reliable, timely help with concept explanations, examples, practice and troubleshooting in Big Data Analytics. Searching manually is slow. The chatbot must retrieve the relevant information first and then respond with a stepwise, validated answer."],
      ["h", "1.3 Objectives"],
      ["list", [
        "To build a chatbot that explains concepts, gives worked examples, generates practice questions and helps fix errors.",
        "To detect the topic, retrieve notes by keyword and semantic similarity, and answer step by step.",
        "To validate calculations and code with tools, and screen input with moderation.",
        "To provide a chat interface with topic selector, code input, code blocks, an example/output panel, and regenerate and feedback controls.",
      ]],
      ["h", "1.4 Scope"],
      ["p", "The chatbot covers ten topics: fundamentals, Hadoop/HDFS/YARN, MapReduce, Spark, Hive, NoSQL and CAP, streaming, data warehousing, ML at scale, and statistics. It runs as a web application, supports OpenAI and Gemini, and has an offline mode that answers from the notes when no API key is available."],
    ],
  },
  {
    n: 2, title: "LITERATURE SURVEY", header: "LITERATURE SURVEY", blocks: [
      ["p", "The project draws on two areas: big data systems, which form the subject the chatbot teaches, and natural-language AI, which forms the technology of the chatbot. The key works are summarised below."],
      ["table", "Summary of reviewed papers", [
        ["Author (Year)", "Title / Contribution", "Use in this project"],
        ["Dean & Ghemawat (2004)", "MapReduce: map, shuffle and reduce model for large clusters", "Core syllabus topic in the notes"],
        ["Shvachko et al. (2010)", "HDFS: NameNode/DataNode design with block replication", "HDFS notes and storage calculations"],
        ["Zaharia et al. (2012)", "Resilient Distributed Datasets, the basis of Spark", "Spark notes (lineage, caching)"],
        ["Robertson & Zaragoza (2009)", "BM25 probabilistic ranking function", "Keyword half of hybrid retrieval"],
        ["Karpukhin et al. (2020)", "Dense Passage Retrieval; dense and sparse are complementary", "Motivates hybrid retrieval"],
        ["Lewis et al. (2020)", "Retrieval-Augmented Generation (RAG)", "Retrieve-then-answer strategy"],
        ["Wei et al. (2022)", "Chain-of-thought prompting improves reasoning", "Stepwise answer templates"],
        ["Yao et al. (2023); Schick et al. (2023)", "ReAct and Toolformer: LLMs that call tools", "Calculator and notes-search tools"],
        ["Kasneci et al. (2023)", "Opportunities and risks of LLMs in education", "Sources, validation, feedback"],
      ], [26, 44, 30]],
      ["p", "**Conclusion of the survey:** keyword and semantic retrieval are complementary, and retrieval augmentation, stepwise reasoning and tool use reduce LLM errors. BDA Tutor therefore combines hybrid retrieval over curated notes with stepwise prompting, function calling and moderation."],
    ],
  },
  {
    n: 3, title: "METHODOLOGY", header: "METHODOLOGY", blocks: [
      ["h", "3.1 Methodology"],
      ["p", "Every question passes through a fixed pipeline that follows the required searching strategy: safety check, topic and mode detection, notes retrieval, answer generation, and validation (Fig. 3.1)."],
      ["fig", "fig-method.png", "Methodology of BDA Tutor"],
      ["h", "3.2 System Architecture"],
      ["p", "The system has a browser front end, a Node.js/Express server, an AI services layer (OpenAI or Gemini) and a data layer of Markdown notes, an embedding cache and a feedback log (Fig. 3.2)."],
      ["fig", "fig-arch.png", "System architecture of BDA Tutor", 400],
      ["h", "3.3 Searching Strategy"],
      ["list", [
        "**Topic detection:** the question is matched against keyword lists for the ten topics; phrases weigh more than single words. The user can also choose the topic.",
        "**Mode detection:** error words or pasted code select troubleshooting; \"quiz\" or \"practice\" select practice; \"example\" or \"calculate\" select a worked example; otherwise a concept explanation.",
        "**Hybrid retrieval:** each of the 82 note sections is scored as score = 0.45 × normalised BM25 + 0.55 × cosine similarity of embeddings, boosted ×1.25 for the detected topic and ×1.15 for the detected mode. The top four notes are given to the model.",
        "**Stepwise answer:** the model follows a template for the selected mode and cites the notes.",
        "**Validation:** numbers go to a safe calculator function (no eval) and code to Code Interpreter; the model may call tools for up to six rounds.",
      ]],
      ["h", "3.4 Tools Used in Each Phase"],
      ["p", "(1) User interface: HTML, CSS, JavaScript; (2) prompt and context: Responses API or Gemini generateContent; (3) notes retrieval: File Search or embeddings with BM25; (4) code and calculation: Code Interpreter and the calculator function; (5) safety: Moderation or Gemini safety filters; (6) response: Responses API or Gemini generateContent."],
    ],
  },
  {
    n: 4, title: "PROPOSED WORK", header: "PROPOSED WORK", blocks: [
      ["h", "4.1 Implementation"],
      ["list", [
        "**User interface:** chat window, topic and answer-type selectors, Question and Code tabs, image and voice input, formatted answers with code blocks, an Examples/Sources/Checks/Details panel, and Regenerate, Copy, Download and feedback buttons.",
        "**Server API:** /api/chat (answers, with validation and a limit of 20 requests per minute), /api/config, /api/export (PDF, Word, Excel) and /api/feedback.",
        "**Retrieval engine:** notes split at headings, BM25 index, and embeddings cached on disk.",
        "**AI providers:** OpenAI Responses API with File Search, function calling, Code Interpreter and Moderation; or Gemini with function calling, code execution and a backup model when the main one is busy.",
        "**Offline mode:** answers from the notes when no API key is set or the provider fails.",
      ]],
      ["h", "4.2 Technologies Used"],
      ["p", "Node.js and Express 5 (server and REST API); HTML, CSS and JavaScript (interface); OpenAI Responses API, Moderation and embeddings, or the Google Gemini API (answers, tools, safety and semantic search); pdfkit, docx and write-excel-file (exports); node:test and Playwright (testing). It runs on any PC with 4 GB RAM and Node.js 18 or later; an OpenAI or Gemini API key is optional."],
    ],
  },
  {
    n: 5, title: "RESULTS AND DISCUSSION", header: "RESULTS AND DISCUSSION", blocks: [
      ["h", "5.1 Output Screens"],
      ["p", "The screenshots were taken in offline mode, so the answers come directly from the course notes; with an API key the same screens show model-generated answers."],
      ["fig", "ui-troubleshoot.png", "Troubleshooting a Spark error, with the searching strategy in the Details tab", 420],
      ["h", "5.2 Performance Evaluation"],
      ["p", "40 test questions covering all topics and answer types, and 10 calculator expressions, were evaluated with keyword retrieval only (the weakest setting)."],
      ["table", "Evaluation results", [
        ["Metric", "Result"],
        ["Topic detection accuracy", "92.5% (37 / 40)"],
        ["Answer-mode detection accuracy", "100% (40 / 40)"],
        ["Top-1 note from the correct topic", "97.5% (39 / 40)"],
        ["Correct topic in top-3 notes", "100% (40 / 40)"],
        ["Calculator correctness", "100% (10 / 10)"],
        ["Automated test suites passed", "7 / 7"],
      ], [60, 40]],
      ["h", "5.3 Discussion"],
      ["p", "Mode detection was always correct, and the correct topic was always in the top three notes, so the model always received relevant syllabus material. The three topic errors were questions naming two technologies (for example \"Why is Spark faster than MapReduce?\"), but retrieval still returned the correct note first. Response time depends mainly on the AI provider; retries, a backup model and offline mode keep the chatbot usable when it is busy."],
    ],
  },
  {
    n: 6, title: "CONCLUSION AND FUTURE WORK", header: "CONCLUSION AND FUTURE WORK", blocks: [
      ["h", "Conclusion:"],
      ["p", "BDA Tutor gives reliable, timely help with Big Data Analytics concepts, examples, practice and troubleshooting. It follows a retrieval-first strategy: it detects the topic, retrieves notes by keyword and semantic similarity, answers step by step and validates calculations and code, with moderation for safety. In testing it reached 92.5% topic accuracy, 100% mode accuracy and 100% calculator correctness."],
      ["h", "Future Work:"],
      ["list", [
        "Add more notes, university question papers and lab programs.",
        "Use an embedding- or model-based topic classifier for multi-topic questions.",
        "Connect a sandbox Hadoop/Spark cluster for hands-on practice.",
        "Add user accounts, progress tracking and regional-language support.",
      ]],
    ],
  },
];

export const REFERENCES = [
  "J. Dean and S. Ghemawat, \"MapReduce: Simplified Data Processing on Large Clusters,\" in Proc. OSDI, 2004.",
  "K. Shvachko, H. Kuang, S. Radia and R. Chansler, \"The Hadoop Distributed File System,\" in Proc. IEEE MSST, 2010.",
  "M. Zaharia et al., \"Resilient Distributed Datasets: A Fault-Tolerant Abstraction for In-Memory Cluster Computing,\" in Proc. NSDI, 2012.",
  "S. Robertson and H. Zaragoza, \"The Probabilistic Relevance Framework: BM25 and Beyond,\" Foundations and Trends in Information Retrieval, vol. 3, no. 4, 2009.",
  "V. Karpukhin et al., \"Dense Passage Retrieval for Open-Domain Question Answering,\" in Proc. EMNLP, 2020.",
  "P. Lewis et al., \"Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks,\" in Proc. NeurIPS, 2020.",
  "J. Wei et al., \"Chain-of-Thought Prompting Elicits Reasoning in Large Language Models,\" in Proc. NeurIPS, 2022.",
  "S. Yao et al., \"ReAct: Synergizing Reasoning and Acting in Language Models,\" in Proc. ICLR, 2023.",
  "T. Schick et al., \"Toolformer: Language Models Can Teach Themselves to Use Tools,\" in Proc. NeurIPS, 2023.",
  "E. Kasneci et al., \"ChatGPT for good? On opportunities and challenges of large language models for education,\" Learning and Individual Differences, vol. 103, 102274, 2023.",
];
