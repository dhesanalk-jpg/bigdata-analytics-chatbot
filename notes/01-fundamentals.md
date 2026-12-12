---
topic: fundamentals
title: Big Data Fundamentals
---

## Concept: What is Big Data?
Big Data refers to datasets that are too large, too fast or too varied to be stored and processed efficiently with traditional single-machine databases and tools. It is usually described with the **5 Vs**:
1. **Volume** – the amount of data (terabytes to petabytes and beyond).
2. **Velocity** – the speed at which data is generated and must be processed (e.g. clickstreams, IoT sensors, stock ticks).
3. **Variety** – different formats: structured (tables), semi-structured (JSON, XML, logs) and unstructured (text, images, video).
4. **Veracity** – the trustworthiness and quality of the data (noise, missing values, bias).
5. **Value** – the business or scientific insight that can be extracted from the data.
Some textbooks add **Variability** (changing meaning/flow rates) and **Visualization**.

## Concept: Types of data
- **Structured data** has a fixed schema: rows and columns in relational tables (e.g. sales transactions).
- **Semi-structured data** has tags or keys but a flexible schema: JSON, XML, CSV with optional fields, log files.
- **Unstructured data** has no predefined model: emails, PDFs, images, audio, video, social-media posts.
Roughly 80% of enterprise data is estimated to be unstructured, which is why distributed storage and schema-on-read tools became important.

## Concept: Types of analytics
1. **Descriptive analytics** – *What happened?* Reports, dashboards, aggregates (total sales last month).
2. **Diagnostic analytics** – *Why did it happen?* Drill-down, correlation, root-cause analysis.
3. **Predictive analytics** – *What will happen?* Regression, classification, forecasting models.
4. **Prescriptive analytics** – *What should we do?* Optimisation, simulation, recommendation engines.
Each level adds complexity and value.

## Concept: Batch vs stream processing
- **Batch processing** works on a bounded, stored dataset at intervals (hourly/daily). High throughput, higher latency. Tools: Hadoop MapReduce, Spark batch, Hive.
- **Stream processing** works on unbounded data continuously as events arrive. Low latency (milliseconds–seconds). Tools: Kafka Streams, Apache Flink, Spark Structured Streaming.
- **Lambda architecture** runs a batch layer and a speed (stream) layer side by side and merges results in a serving layer.
- **Kappa architecture** uses only a stream layer; reprocessing is done by replaying the log (e.g. Kafka).

## Concept: Scaling up vs scaling out
- **Vertical scaling (scale up)**: add CPU/RAM/disk to one machine. Simple but limited and expensive.
- **Horizontal scaling (scale out)**: add more commodity machines to a cluster. Big Data systems (HDFS, Spark, Cassandra) are designed for horizontal scaling, with **data locality** (move computation to the data) and **fault tolerance** via replication.

## Concept: Big Data analytics lifecycle
1. Business problem definition
2. Data identification and acquisition (ingestion: Sqoop, Flume, Kafka, NiFi)
3. Data storage (HDFS, object storage such as S3, NoSQL)
4. Data cleaning and preparation (filtering, deduplication, handling missing values)
5. Exploration and analysis (SQL, Spark, statistics)
6. Modelling (machine learning)
7. Visualisation and communication (Tableau, Power BI, Superset)
8. Deployment and monitoring

## Example: Classifying a dataset by the 5 Vs
A ride-sharing company collects GPS pings from 2 million drivers every 4 seconds.
- Volume: 2,000,000 × (86,400 / 4) = 43.2 billion pings per day. At 100 bytes each that is about 4.32 TB/day.
- Velocity: 500,000 events per second must be processed in near real time for pricing.
- Variety: GPS (semi-structured JSON), payments (structured), driver photos (unstructured).
- Veracity: GPS drift in tunnels, duplicate pings.
- Value: surge pricing, ETA prediction, fraud detection.

## Practice: Fundamentals questions
1. List and explain the 5 Vs of Big Data with one example each.
2. Classify these as structured, semi-structured or unstructured: a MySQL orders table, a Twitter JSON feed, a CCTV recording, Apache web-server logs.
   *Answer:* structured; semi-structured; unstructured; semi-structured.
3. A sensor network produces 50,000 readings/second, each 200 bytes. How much data is produced per day?
   *Answer:* 50,000 × 200 × 86,400 = 864,000,000,000 bytes ≈ 864 GB/day (0.864 TB).
4. When would you choose batch processing over stream processing?
   *Answer:* when latency of minutes/hours is acceptable and you need high throughput over complete data, e.g. nightly billing reports.

## Troubleshooting: Common misconceptions
- "Big Data just means a lot of data" – volume alone is not enough; velocity and variety often matter more.
- "Hadoop is a database" – Hadoop is a framework of storage (HDFS), resource management (YARN) and processing (MapReduce); it is not a transactional database.
- "Scale up is always simpler" – it is simpler until the largest machine is not large enough; then a redesign is needed.
- Confusing **data lake** (raw, schema-on-read) with **data warehouse** (curated, schema-on-write).
