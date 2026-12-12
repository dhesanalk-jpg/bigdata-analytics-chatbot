---
topic: warehousing
title: Data Warehousing, Data Lakes and ETL
---

## Concept: OLTP vs OLAP
- **OLTP** (Online Transaction Processing): many small reads/writes, normalised schemas, current data; e.g. order entry in MySQL/PostgreSQL.
- **OLAP** (Online Analytical Processing): large scans and aggregations over historical data, denormalised schemas; e.g. a data warehouse such as Snowflake, BigQuery, Redshift, Hive.

## Concept: Data warehouse vs data lake vs lakehouse
- **Data warehouse**: cleaned, structured, **schema-on-write**, optimised for BI and SQL; higher cost per TB.
- **Data lake**: raw data of any format in cheap object storage (HDFS, S3, ADLS), **schema-on-read**; risk of becoming a "data swamp" without governance.
- **Lakehouse**: lake storage + warehouse features (ACID transactions, schema enforcement, time travel) using table formats such as **Delta Lake, Apache Iceberg, Apache Hudi**.
- **Medallion architecture**: Bronze (raw) → Silver (cleaned/conformed) → Gold (business aggregates).

## Concept: ETL vs ELT
- **ETL** (Extract, Transform, Load): transform on a separate engine before loading into the warehouse. Classic for on-prem warehouses.
- **ELT** (Extract, Load, Transform): load raw data first, transform inside the scalable warehouse/lakehouse with SQL (e.g. dbt). Common in the cloud.
Orchestrators: Apache Airflow, Oozie, Dagster, Prefect. Ingestion: Sqoop (legacy), Kafka Connect, NiFi, Fivetran, Debezium (change data capture).

## Concept: Dimensional modelling
- **Fact table**: numeric measures of a business process (sales amount, quantity) at a stated **grain**, with foreign keys to dimensions.
- **Dimension tables**: descriptive context (date, product, customer, store).
- **Star schema**: one fact table joined directly to denormalised dimensions – simple, fast queries.
- **Snowflake schema**: dimensions normalised into sub-dimensions – less redundancy, more joins.
- **Slowly Changing Dimensions (SCD)**: Type 1 overwrite; Type 2 add a new row with valid_from/valid_to and current flag (keeps history); Type 3 add a "previous value" column.

## Example: Star schema DDL and query
```sql
CREATE TABLE dim_date     (date_key INT PRIMARY KEY, full_date DATE, month INT, quarter INT, year INT);
CREATE TABLE dim_product  (product_key INT PRIMARY KEY, name VARCHAR(100), category VARCHAR(50));
CREATE TABLE dim_store    (store_key INT PRIMARY KEY, city VARCHAR(50), region VARCHAR(50));
CREATE TABLE fact_sales (
  date_key INT REFERENCES dim_date, product_key INT REFERENCES dim_product,
  store_key INT REFERENCES dim_store, quantity INT, amount DECIMAL(12,2)
);

SELECT d.year, d.quarter, p.category, SUM(f.amount) AS revenue
FROM fact_sales f
JOIN dim_date d    ON f.date_key = d.date_key
JOIN dim_product p ON f.product_key = p.product_key
GROUP BY d.year, d.quarter, p.category
ORDER BY d.year, d.quarter, revenue DESC;
```

## Concept: OLAP operations
- **Roll-up**: aggregate to a higher level (day → month → year).
- **Drill-down**: go to more detail (year → quarter → month).
- **Slice**: fix one dimension (only year = 2024).
- **Dice**: select a sub-cube on several dimensions (2024, region in {North, South}, category = Electronics).
- **Pivot**: rotate axes (products as columns instead of rows).

## Practice: Warehousing questions
1. Identify the facts and dimensions for a hospital admissions warehouse.
   *Answer:* fact_admission (length_of_stay, cost) at grain one row per admission; dimensions: date, patient, doctor, ward, diagnosis.
2. A customer moves from Delhi to Mumbai. Which SCD type keeps both cities for historical reports?
   *Answer:* Type 2 – insert a new row with a new surrogate key and close the old row's validity.
3. Is "total sales by region in 2024 Q1" a slice or dice?
   *Answer:* fixing time to 2024 Q1 is a slice (one dimension fixed); grouping by region is a roll-up of store to region.

## Troubleshooting: Warehouse/ETL problems
- **Totals are inflated after a join** – fan-out: the join key is not unique in the dimension (duplicates) or the grain is mixed. Check `COUNT(*)` vs `COUNT(DISTINCT key)`.
- **Duplicate rows after re-running a pipeline** – the load is not idempotent; use MERGE/upsert or overwrite the affected partition.
- **Late-arriving dimension rows** – insert an "unknown" member (key -1) and update later.
- **Data swamp** – add a catalogue (Hive Metastore, AWS Glue, Unity Catalog), naming conventions and data-quality checks (Great Expectations, dbt tests).
