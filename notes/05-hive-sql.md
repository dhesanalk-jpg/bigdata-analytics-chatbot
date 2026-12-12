---
topic: hive
title: Hive, Spark SQL and SQL-on-Hadoop
---

## Concept: Apache Hive
Hive is a data-warehouse layer on Hadoop that lets you query files in HDFS/S3 with **HiveQL**, a SQL dialect. Queries are compiled into MapReduce, Tez or Spark jobs.
- **Metastore**: stores table schemas, partitions and file locations (in an RDBMS such as MySQL/PostgreSQL). Spark, Presto/Trino and Impala reuse it.
- **Schema-on-read**: the schema is applied when data is read, not when it is loaded.
- Best for batch analytics over large data; not for low-latency OLTP or row-level updates (ACID tables exist but are heavier).

## Concept: Managed vs external tables
- **Managed (internal) table**: Hive owns the data. `DROP TABLE` deletes metadata **and** data.
- **External table**: Hive only stores metadata; data lives at a `LOCATION` you control. `DROP TABLE` deletes only metadata. Use for shared/raw data.

## Concept: Partitioning and bucketing
- **Partitioning** splits a table into directories by column value, e.g. `/sales/year=2024/month=05/`. Queries filtering on the partition column read only matching directories (**partition pruning**). Choose low-to-medium-cardinality columns (date, country) – not customer_id.
- **Bucketing** hashes a column into a fixed number of files (`CLUSTERED BY (id) INTO 32 BUCKETS`). Helps sampling and bucket map-joins.
- **Dynamic partitioning** creates partitions from data values on insert (`SET hive.exec.dynamic.partition.mode=nonstrict`).

## Concept: File formats
- **Text/CSV**: human readable, no compression of columns, slow.
- **Avro**: row-based, schema evolution, good for ingestion/streaming.
- **Parquet** and **ORC**: **columnar**, compressed, support predicate pushdown and column pruning – best for analytics. A query reading 3 of 100 columns reads ~3% of the data.

## Example: HiveQL table and query
```sql
CREATE EXTERNAL TABLE IF NOT EXISTS sales (
  order_id     BIGINT,
  customer_id  BIGINT,
  product      STRING,
  amount       DOUBLE,
  order_ts     TIMESTAMP
)
PARTITIONED BY (year INT, month INT)
STORED AS PARQUET
LOCATION '/data/warehouse/sales';

MSCK REPAIR TABLE sales;   -- register partition folders that already exist

SELECT product, SUM(amount) AS revenue, COUNT(*) AS orders
FROM sales
WHERE year = 2024 AND month BETWEEN 1 AND 3     -- partition pruning
GROUP BY product
ORDER BY revenue DESC
LIMIT 10;
```

## Example: Window functions
```sql
-- Top 3 products by revenue in each region
SELECT region, product, revenue
FROM (
  SELECT region, product, SUM(amount) AS revenue,
         RANK() OVER (PARTITION BY region ORDER BY SUM(amount) DESC) AS rnk
  FROM sales
  GROUP BY region, product
) t
WHERE rnk <= 3;

-- Running total per customer
SELECT customer_id, order_ts, amount,
       SUM(amount) OVER (PARTITION BY customer_id ORDER BY order_ts
                         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_total
FROM sales;
```

## Practice: Hive / SQL questions
1. What is the difference between `ORDER BY`, `SORT BY`, `DISTRIBUTE BY` and `CLUSTER BY` in Hive?
   *Answer:* ORDER BY = total order through a single reducer; SORT BY = sorted within each reducer; DISTRIBUTE BY = controls which reducer gets each key; CLUSTER BY = DISTRIBUTE BY + SORT BY on the same column.
2. Should you partition a 1-billion-row table by `customer_id` (50 million distinct values)?
   *Answer:* No – it creates 50 million tiny directories. Partition by date and bucket by customer_id instead.
3. Write a query that finds customers who ordered in January 2024 but not in February 2024.
   *Answer:* `SELECT DISTINCT customer_id FROM sales WHERE year=2024 AND month=1 AND customer_id NOT IN (SELECT customer_id FROM sales WHERE year=2024 AND month=2);` (or use LEFT JOIN … IS NULL, which is safer with NULLs).

## Troubleshooting: Hive / SQL errors
- **Query returns 0 rows on a partitioned external table** – partitions were added as folders but not registered: run `MSCK REPAIR TABLE t;` or `ALTER TABLE t ADD PARTITION (...)`.
- **`SemanticException: Expression not in GROUP BY key`** – every non-aggregated column in SELECT must be in GROUP BY.
- **Query scans the whole table** – the filter is not on the partition column, or wraps it in a function (`WHERE year(order_ts)=2024` instead of `WHERE year=2024`).
- **All NULLs after loading CSV** – wrong field delimiter (`ROW FORMAT DELIMITED FIELDS TERMINATED BY ','`), header row, or type mismatch; add `TBLPROPERTIES ("skip.header.line.count"="1")`.
- **`NOT IN` returns nothing** – the subquery contains NULL; use `NOT EXISTS` or filter NULLs.
- **Metastore connection errors** – check `hive-site.xml` (`javax.jdo.option.ConnectionURL`) and that the metastore service is running.
