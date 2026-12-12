// Topic catalogue and the "Detect topic" step of the searching strategy.
// Detection is a weighted keyword match; the user can override it with the topic selector.

export const TOPICS = [
  { id: "fundamentals", label: "Big Data Fundamentals",
    keywords: ["big data", "5 v", "five v", "volume", "velocity", "variety", "veracity", "structured", "unstructured",
      "semi-structured", "lambda architecture", "kappa", "batch vs stream", "scale out", "scale up", "horizontal scaling",
      "vertical scaling", "lifecycle", "descriptive analytics", "predictive analytics", "prescriptive", "diagnostic"] },
  { id: "hadoop", label: "Hadoop, HDFS & YARN",
    keywords: ["hadoop", "hdfs", "namenode", "name node", "datanode", "data node", "yarn", "resourcemanager",
      "nodemanager", "block size", "replication factor", "rack", "safe mode", "safemode", "fsimage", "editlog",
      "secondary namenode", "hdfs dfs", "fsck", "block", "blocks", "heartbeat", "zookeeper", "sqoop", "flume", "oozie", "container"] },
  { id: "mapreduce", label: "MapReduce",
    keywords: ["mapreduce", "map reduce", "mapper", "reducer", "combiner", "partitioner", "shuffle and sort",
      "input split", "word count", "wordcount", "hadoop streaming", "map task", "reduce task", "speculative execution"] },
  { id: "spark", label: "Apache Spark",
    keywords: ["spark", "pyspark", "rdd", "dataframe", "data frame", "lazy evaluation", "transformation", "action",
      "dag", "executor", "driver", "reducebykey", "groupbykey", "cache", "persist", "catalyst", "partitions",
      "collect()", "sparksession", "broadcast", "shuffle", "stage", "lineage"] },
  { id: "hive", label: "Hive & SQL-on-Hadoop",
    keywords: ["hive", "hiveql", "metastore", "external table", "managed table", "partition by", "partitioned by",
      "bucketing", "bucket", "parquet", "orc", "avro", "msck", "spark sql", "presto", "trino", "impala", "sql",
      "select", "group by", "window function", "join"] },
  { id: "nosql", label: "NoSQL & CAP Theorem",
    keywords: ["nosql", "cap theorem", "cap", "cassandra", "hbase", "mongodb", "mongo", "redis", "dynamodb", "neo4j",
      "graph database", "document database", "key-value", "key value", "wide column", "column family",
      "eventual consistency", "consistency level", "quorum", "base", "acid", "row key", "cql", "pacelc"] },
  { id: "streaming", label: "Streaming (Kafka, Flink)",
    keywords: ["kafka", "stream", "streaming", "real-time", "real time", "flink", "topic", "consumer", "producer",
      "broker", "offset", "consumer group", "lag", "watermark", "tumbling", "sliding window", "session window",
      "event time", "exactly-once", "exactly once", "at-least-once", "structured streaming", "kraft"] },
  { id: "warehousing", label: "Data Warehousing & ETL",
    keywords: ["data warehouse", "warehouse", "data lake", "lakehouse", "delta lake", "iceberg", "hudi", "etl", "elt",
      "star schema", "snowflake schema", "fact table", "dimension", "scd", "slowly changing", "olap", "oltp",
      "roll-up", "drill-down", "slice", "dice", "medallion", "airflow", "dbt"] },
  { id: "ml", label: "Machine Learning at Scale",
    keywords: ["machine learning", "mllib", "spark ml", "pipeline", "estimator", "transformer", "classification",
      "regression", "clustering", "k-means", "kmeans", "random forest", "logistic", "precision", "recall", "f1",
      "auc", "roc", "confusion matrix", "overfitting", "feature", "vectorassembler", "stringindexer", "als",
      "recommendation", "support", "confidence", "lift", "association rule", "apriori", "fp-growth"] },
  { id: "statistics", label: "Analytics, Statistics & Visualisation",
    keywords: ["mean", "median", "mode", "variance", "standard deviation", "std", "percentile", "quartile", "iqr",
      "outlier", "z-score", "z score", "correlation", "histogram", "visualization", "visualisation", "chart",
      "dashboard", "tableau", "power bi", "hyperloglog", "bloom filter", "sampling", "statistics"] },
];

export const TOPIC_IDS = TOPICS.map((t) => t.id);
export const topicLabel = (id) => TOPICS.find((t) => t.id === id)?.label ?? "General Big Data";

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MATCHERS = TOPICS.map((t) => ({
  id: t.id,
  // Longer (more specific) phrases weigh more than one-word keywords.
  terms: t.keywords.map((k) => ({ re: new RegExp(`(^|[^a-z0-9])${escapeRe(k)}([^a-z0-9]|$)`, "i"), w: k.includes(" ") ? 2 : 1 })),
}));

// Returns { topic, confidence, scores } — topic is null when nothing matched.
export function detectTopic(text) {
  const scores = {};
  for (const m of MATCHERS) {
    let s = 0;
    for (const { re, w } of m.terms) if (re.test(text)) s += w;
    if (s) scores[m.id] = s;
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { topic: null, confidence: 0, scores };
  const total = ranked.reduce((n, [, s]) => n + s, 0);
  return { topic: ranked[0][0], confidence: +(ranked[0][1] / total).toFixed(2), scores };
}

// Answer modes, matching the chatbot application: concept explanations, examples, practice and troubleshooting.
export const MODES = {
  concept: "Concept explanation",
  example: "Worked example",
  practice: "Practice questions",
  troubleshoot: "Troubleshooting",
};

export function detectMode(text, hasCode) {
  const t = text.toLowerCase();
  if (/\b(errors?|exception|fail(s|ed|ing|ure)?|not working|stuck|traceback|(doesn|isn|won|can)'?t|bug|fix|oom|crash(es|ed)?|refused|denied|killed|timeout|slow|hang(s|ing)?|safe ?mode|what (do|should) i do|wrong|lag)\b/.test(t)) return "troubleshoot";
  if (hasCode) return "troubleshoot";
  if (/\b(quiz|practice|exercise|test me|questions? (for|on)|mcq|problem set)\b/.test(t)) return "practice";
  if (/\b(example|sample|show me|code for|write (a|the)|how (do|can) i|calculate|compute|how many|how much)\b/.test(t)) return "example";
  return "concept";
}
