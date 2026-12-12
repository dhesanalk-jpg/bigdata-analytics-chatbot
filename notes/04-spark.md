---
topic: spark
title: Apache Spark
---

## Concept: What is Spark?
Apache Spark is a unified, in-memory distributed processing engine for batch, SQL, streaming, machine learning (MLlib) and graph processing (GraphX). It can be up to 100× faster than MapReduce for iterative jobs because it keeps intermediate data in memory and optimises whole job graphs (**DAGs**) instead of single map/reduce stages. It runs on YARN, Kubernetes, standalone or locally and reads HDFS, S3, Hive, Kafka, JDBC, Parquet, etc.

## Concept: Spark architecture
- **Driver** program: runs `main()`, creates the `SparkSession`/`SparkContext`, builds the DAG and schedules tasks.
- **Cluster manager**: YARN, Kubernetes or Standalone – allocates resources.
- **Executors**: JVM processes on worker nodes that run **tasks** and cache data.
- Hierarchy: **Application → Jobs** (one per action) **→ Stages** (split at shuffle boundaries) **→ Tasks** (one per partition).

## Concept: RDDs, DataFrames and Datasets
- **RDD** (Resilient Distributed Dataset): immutable, partitioned collection with **lineage** – lost partitions are recomputed from their parents, which gives fault tolerance without replication.
- **DataFrame**: distributed table with named columns and a schema; optimised by the **Catalyst** optimiser and **Tungsten** execution engine. Preferred API in Python.
- **Dataset**: typed DataFrame (Scala/Java only).

## Concept: Transformations, actions and lazy evaluation
- **Transformations** build a new RDD/DataFrame and are **lazy**: `map`, `filter`, `flatMap`, `select`, `where`, `groupBy`, `join`, `withColumn`.
  - **Narrow** transformations (map, filter): each output partition depends on one input partition – no shuffle.
  - **Wide** transformations (groupByKey, reduceByKey, join, distinct, repartition): need a **shuffle** across the network – a new stage.
- **Actions** trigger execution: `count`, `collect`, `show`, `take`, `first`, `reduce`, `saveAsTextFile`, `write`.
- Lazy evaluation lets Spark pipeline narrow operations and optimise the plan before running.

## Concept: Caching and persistence
`df.cache()` (= `persist(MEMORY_AND_DISK)` for DataFrames) keeps data after first computation; useful when the same data is reused by several actions (iterative ML). Storage levels: MEMORY_ONLY, MEMORY_AND_DISK, DISK_ONLY, with `_SER` and `_2` (replicated) variants. Free with `unpersist()`.

## Concept: reduceByKey vs groupByKey
`reduceByKey(func)` combines values on each partition **before** the shuffle (like a combiner), so less data crosses the network. `groupByKey()` ships every value then groups, which is slower and can run out of memory for hot keys. Prefer `reduceByKey`, `aggregateByKey` or DataFrame `groupBy().agg()`.

## Example: PySpark word count (RDD)
```python
from pyspark.sql import SparkSession
spark = SparkSession.builder.appName("WordCount").getOrCreate()
sc = spark.sparkContext

counts = (sc.textFile("hdfs:///user/student/input/book.txt")
            .flatMap(lambda line: line.lower().split())
            .map(lambda w: (w, 1))
            .reduceByKey(lambda a, b: a + b)
            .sortBy(lambda kv: kv[1], ascending=False))
print(counts.take(10))
```

## Example: PySpark DataFrame analysis
```python
from pyspark.sql import SparkSession, functions as F
spark = SparkSession.builder.appName("Sales").getOrCreate()

sales = spark.read.csv("sales.csv", header=True, inferSchema=True)
sales.printSchema()

result = (sales.where(F.col("amount") > 0)
               .withColumn("year", F.year("order_date"))
               .groupBy("region", "year")
               .agg(F.sum("amount").alias("revenue"),
                    F.countDistinct("customer_id").alias("customers"))
               .orderBy(F.desc("revenue")))
result.show(10)
result.write.mode("overwrite").partitionBy("year").parquet("output/revenue")

# The same with Spark SQL
sales.createOrReplaceTempView("sales")
spark.sql("SELECT region, SUM(amount) AS revenue FROM sales GROUP BY region ORDER BY revenue DESC").show()
```
Expected output shape:
```
+------+----+--------+---------+
|region|year| revenue|customers|
+------+----+--------+---------+
| North|2024|125000.0|      310|
| South|2024| 98000.5|      254|
+------+----+--------+---------+
```

## Practice: Spark questions
1. Classify as transformation or action: `filter`, `count`, `map`, `collect`, `join`, `saveAsTextFile`.
   *Answer:* T, A, T, A, T, A.
2. How many stages does this job have: `textFile → flatMap → map → reduceByKey → sortBy → collect`?
   *Answer:* 3 stages: (textFile, flatMap, map) | (reduceByKey) | (sortBy) – each shuffle (reduceByKey, sortBy) starts a new stage. (sortBy also runs a small sampling job to compute range partitions.)
3. A DataFrame has 200 partitions and the cluster has 10 executors with 4 cores each. How many tasks run at once and how many "waves"?
   *Answer:* 40 tasks in parallel; ceil(200 / 40) = 5 waves.
4. Explain how RDD lineage gives fault tolerance.
   *Answer:* Spark records the transformations used to build each RDD; if a partition is lost, it re-runs only those transformations on the parent partitions.

## Troubleshooting: Spark errors
- **`java.lang.OutOfMemoryError` on the driver after `collect()`** – you pulled the whole dataset to one machine. Use `take(n)`, `show()`, or write to storage instead; raise `spark.driver.memory` only if needed.
- **Executor OOM / "Container killed by YARN for exceeding memory limits"** – increase `spark.executor.memory` and `spark.executor.memoryOverhead`, use more partitions (`repartition`), avoid `groupByKey`.
- **Job very slow, one task takes far longer (skew)** – enable Adaptive Query Execution (`spark.sql.adaptive.enabled=true`, skew join handling), salt hot keys, or broadcast the small table: `df.join(F.broadcast(small), "key")`.
- **Too many small output files** – call `coalesce(n)` before writing.
- **`AnalysisException: cannot resolve column`** – column name typo, case, or the column was dropped/renamed earlier; check `df.printSchema()`.
- **`Py4JJavaError`** – the real error is the Java stack trace below it; read the "Caused by" line.
- **Nothing happens when I run my transformations** – transformations are lazy; call an action such as `show()` or `count()`.
- **`spark.sql.shuffle.partitions` default 200** is too many for small data (slow) and too few for huge data; tune it or rely on AQE coalescing.
