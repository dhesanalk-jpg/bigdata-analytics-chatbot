// Offline evaluation used for Chapter 5 of the project report.
// Measures topic detection, answer-mode detection, keyword retrieval (BM25) and the calculator.
// Run: node docs/report/evaluate.js   (no API key needed; prints JSON)
import { detectTopic, detectMode } from "../../lib/topics.js";
import { searchNotes, loadIndex } from "../../lib/retrieval.js";
import { calculate } from "../../lib/calculator.js";

// [question, expected topic, expected mode, text that the relevant note heading contains]
const CASES = [
  ["What are the 5 Vs of big data?", "fundamentals", "concept", "Vs"],
  ["Difference between structured, semi-structured and unstructured data", "fundamentals", "concept", "structured"],
  ["Explain how HDFS stores a file with replication", "hadoop", "concept", "HDFS architecture"],
  ["What does the NameNode do?", "hadoop", "concept", "HDFS architecture"],
  ["Explain rack awareness in Hadoop", "hadoop", "concept", "Rack awareness"],
  ["How many blocks does a 1 GB file use with a 128 MB block size?", "hadoop", "example", "storage calculation"],
  ["My NameNode is stuck in safe mode, what should I do?", "hadoop", "troubleshoot", "Troubleshooting"],
  ["Explain the role of the ResourceManager in YARN", "hadoop", "concept", "YARN"],
  ["Explain the shuffle and sort phase in MapReduce", "mapreduce", "concept", ""],
  ["What is a combiner in MapReduce?", "mapreduce", "concept", ""],
  ["Show me a word count example in MapReduce", "mapreduce", "example", "word count"],
  ["Give me practice questions on MapReduce", "mapreduce", "practice", "Practice"],
  ["Why is Spark faster than MapReduce?", "spark", "concept", ""],
  ["Difference between transformations and actions in Spark", "spark", "concept", "Transformations"],
  ["reduceByKey vs groupByKey which is better", "spark", "concept", "reduceByKey"],
  ["Write a PySpark word count program", "spark", "example", "word count"],
  ["My Spark job fails with OutOfMemoryError", "spark", "troubleshoot", "Troubleshooting"],
  ["Quiz me on Spark", "spark", "practice", "Practice"],
  ["What is the difference between partitioning and bucketing in Hive?", "hive", "concept", ""],
  ["Explain managed vs external tables in Hive", "hive", "concept", ""],
  ["Write a HiveQL query to find the top 5 products by sales", "hive", "example", ""],
  ["Explain the CAP theorem", "nosql", "concept", "CAP"],
  ["What are the types of NoSQL databases?", "nosql", "concept", ""],
  ["How does Cassandra replicate data?", "nosql", "concept", ""],
  ["Practice questions on NoSQL and CAP", "nosql", "practice", "Practice"],
  ["What is a Kafka topic and partition?", "streaming", "concept", "Kafka"],
  ["Explain windowing in stream processing", "streaming", "concept", ""],
  ["My Kafka consumer lag keeps growing", "streaming", "troubleshoot", "Troubleshooting"],
  ["Difference between OLTP and OLAP", "warehousing", "concept", ""],
  ["Explain star schema vs snowflake schema", "warehousing", "concept", ""],
  ["What is ETL vs ELT?", "warehousing", "concept", ""],
  ["What is a slowly changing dimension?", "warehousing", "concept", ""],
  ["How does Spark MLlib train models on big data?", "ml", "concept", ""],
  ["Explain k-means clustering at scale", "ml", "concept", ""],
  ["Give me practice questions on machine learning at scale", "ml", "practice", "Practice"],
  ["Explain mean, median and standard deviation", "statistics", "concept", ""],
  ["Calculate the mean of 4, 8, 15, 16, 23, 42", "statistics", "example", ""],
  ["What is correlation vs causation?", "statistics", "concept", ""],
  ["Which chart should I use to show a trend over time?", "statistics", "concept", ""],
  ["What is data lake vs data warehouse?", "warehousing", "concept", ""],
];

const CALCS = [
  ["ceil(1024/128)", 8], ["1 GB / 128 MB", 8], ["8*3", 24], ["(4+8+15+16+23+42)/6", 18],
  ["sqrt(16)", 4], ["2^10", 1024], ["1,000,000 * 3", 3000000], ["log10(1000)", 3],
  ["10 TB * 3 * 1.25 / 1 TB", 37.5], ["100/0.8", 125],
];

const index = loadIndex();
let topicOk = 0, modeOk = 0, top1Topic = 0, top3Topic = 0, headingHits = 0, headingCases = 0;
const perTopic = {};
const times = [];
const rows = [];
for (const [q, topic, mode, heading] of CASES) {
  const dt = detectTopic(q).topic;
  const dm = detectMode(q, false);
  const t0 = process.hrtime.bigint();
  const { results } = await searchNotes(q, { topic: dt, mode: dm, k: 3 });
  times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  const tOk = dt === topic, mOk = dm === mode;
  const r1 = results[0]?.topic === topic, r3 = results.some((r) => r.topic === topic);
  topicOk += tOk; modeOk += mOk; top1Topic += r1; top3Topic += r3;
  if (heading) { headingCases++; if (results.some((r) => r.topic === topic && r.heading.includes(heading))) headingHits++; }
  perTopic[topic] ??= { n: 0, topic: 0, top3: 0 };
  perTopic[topic].n++; perTopic[topic].topic += tOk; perTopic[topic].top3 += r3;
  rows.push({ q, expected: `${topic}/${mode}`, got: `${dt}/${dm}`, top: results[0]?.heading });
}
let calcOk = 0;
for (const [expr, want] of CALCS) {
  const r = calculate(expr);
  if (!r.error && Math.abs(r.result - want) < 1e-9) calcOk++;
  else rows.push({ calc: expr, want, got: r });
}
times.sort((a, b) => a - b);
const n = CASES.length;
console.log(JSON.stringify({
  sections: index.N, questions: n,
  topicAccuracy: topicOk / n, modeAccuracy: modeOk / n,
  retrievalTop1Topic: top1Topic / n, retrievalTop3Topic: top3Topic / n,
  headingHit: `${headingHits}/${headingCases}`,
  calculator: `${calcOk}/${CALCS.length}`,
  latencyMs: { median: +times[Math.floor(n / 2)].toFixed(2), max: +times[n - 1].toFixed(2) },
  perTopic,
  misses: rows.filter((r) => r.calc || r.expected !== r.got),
}, null, 2));
