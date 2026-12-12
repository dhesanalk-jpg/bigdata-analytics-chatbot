---
topic: streaming
title: Stream Processing with Kafka, Spark Streaming and Flink
---

## Concept: Apache Kafka
Kafka is a distributed, durable, append-only **commit log** used for event streaming.
- **Topic**: named stream of records, split into **partitions** (the unit of parallelism and ordering).
- **Producer** writes records; the record **key** decides the partition (`hash(key) mod partitions`), so all events with the same key keep their order.
- **Broker**: a Kafka server; a **cluster** has many brokers. Each partition has a **leader** and follower replicas (**replication factor**); **ISR** = in-sync replicas.
- **Consumer group**: consumers sharing a group id split the partitions; each partition is read by **one consumer per group**. More consumers than partitions → idle consumers.
- **Offset**: position of a record in a partition; consumers commit offsets to resume after failure.
- Retention is by time/size, so data can be **replayed**.
- Metadata management: ZooKeeper (old) or **KRaft** (Kafka 3.3+ built-in consensus).

## Concept: Delivery guarantees
- **At-most-once**: commit offset before processing – may lose messages.
- **At-least-once**: process then commit – may duplicate (most common; make processing idempotent).
- **Exactly-once**: idempotent producers + transactions (Kafka), or checkpointing + transactional sinks (Flink, Spark).
Producer durability: `acks=all` with `min.insync.replicas=2` and `enable.idempotence=true`.

## Concept: Time and windows
- **Event time**: when the event happened (in the data). **Processing time**: when the system sees it. Use event time for correct results.
- **Watermark**: the system's estimate that no events older than T will arrive; lets windows close while tolerating late data.
- **Tumbling window**: fixed size, non-overlapping (every 5 minutes).
- **Sliding (hopping) window**: fixed size, overlapping (10-minute window every 5 minutes).
- **Session window**: groups events separated by gaps of inactivity.

## Concept: Spark Structured Streaming vs Flink
- **Spark Structured Streaming** treats a stream as an unbounded table; uses **micro-batches** (latency ~100 ms – seconds) or experimental continuous mode; same DataFrame API as batch; checkpointing for exactly-once.
- **Apache Flink** is a true record-at-a-time streaming engine with very low latency, rich state management, event-time and exactly-once via distributed snapshots (Chandy–Lamport checkpoints).
- **Kafka Streams** is a Java library for stream processing inside your application, reading/writing Kafka.

## Example: Kafka CLI
```bash
kafka-topics.sh --bootstrap-server localhost:9092 --create --topic clicks --partitions 6 --replication-factor 3
kafka-console-producer.sh --bootstrap-server localhost:9092 --topic clicks
kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic clicks --from-beginning --group demo
kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group demo   # shows LAG
```

## Example: Spark Structured Streaming windowed count from Kafka
```python
from pyspark.sql import SparkSession, functions as F
spark = SparkSession.builder.appName("ClickStream").getOrCreate()

raw = (spark.readStream.format("kafka")
         .option("kafka.bootstrap.servers", "localhost:9092")
         .option("subscribe", "clicks")
         .load())

schema = "user STRING, page STRING, ts TIMESTAMP"
clicks = raw.select(F.from_json(F.col("value").cast("string"), schema).alias("e")).select("e.*")

counts = (clicks.withWatermark("ts", "10 minutes")
                .groupBy(F.window("ts", "5 minutes"), "page")
                .count())

query = (counts.writeStream.outputMode("update")
               .format("console")
               .option("checkpointLocation", "/tmp/chk/clicks")
               .start())
query.awaitTermination()
```

## Practice: Streaming questions
1. A topic has 8 partitions and a consumer group has 10 consumers. How many consumers are active?
   *Answer:* 8; two are idle. Add partitions to scale further.
2. Events arrive every second. How many results does a 10-minute sliding window with a 2-minute slide produce for each key per hour, and how many windows contain each event?
   *Answer:* 60/2 = 30 windows start per hour; each event falls in 10/2 = 5 overlapping windows.
3. Why use event time instead of processing time for a mobile-app analytics stream?
   *Answer:* phones go offline and upload late; processing time would put those events in the wrong window.
4. Producer throughput is 40 MB/s and one partition sustains ~10 MB/s per consumer. Minimum partitions?
   *Answer:* 40 / 10 = 4 partitions (choose more for headroom, e.g. 6–8).

## Troubleshooting: Streaming problems
- **Consumer lag keeps growing** – consumers are slower than producers. Add partitions and consumers, increase `max.poll.records`, optimise processing, or batch writes to the sink.
- **Consumer group keeps rebalancing** – processing exceeds `max.poll.interval.ms`; reduce batch size or increase the interval.
- **Duplicate records downstream** – at-least-once delivery; make the sink idempotent (upserts by key) or enable exactly-once.
- **Spark streaming state grows forever** – no watermark on the aggregation; add `withWatermark`.
- **`Checkpoint ... is not compatible` after code change** – changing the query shape breaks the checkpoint; use a new checkpoint location (and reprocess from Kafka offsets).
- **`LEADER_NOT_AVAILABLE` / `NotEnoughReplicas`** – brokers down or ISR smaller than `min.insync.replicas`; check broker health.
