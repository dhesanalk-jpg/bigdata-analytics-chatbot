---
topic: nosql
title: NoSQL Databases and the CAP Theorem
---

## Concept: Why NoSQL?
NoSQL ("not only SQL") databases trade some relational features (joins, strict schemas, multi-row ACID) for horizontal scalability, flexible schemas and high availability. Four main families:
1. **Key-value**: Redis, Amazon DynamoDB, Riak – fast lookups by key; caching, sessions.
2. **Document**: MongoDB, Couchbase – JSON-like documents; catalogues, user profiles, CMS.
3. **Wide-column (column-family)**: Apache Cassandra, HBase, Google Bigtable – huge sparse tables; time series, IoT, messaging.
4. **Graph**: Neo4j, Amazon Neptune, JanusGraph – nodes and edges; social networks, fraud rings, recommendations.

## Concept: CAP theorem
In a distributed system, when a **network Partition** happens you must choose between **Consistency** (every read sees the latest write) and **Availability** (every request gets a non-error response). Partition tolerance is not optional in real networks, so systems are effectively **CP** or **AP** during partitions:
- **CP**: HBase, MongoDB (default majority writes), ZooKeeper – may reject requests to stay consistent.
- **AP**: Cassandra, DynamoDB, CouchDB – stay available and reconcile later (**eventual consistency**).
**PACELC** extends CAP: if Partition then A vs C, Else Latency vs Consistency.

## Concept: ACID vs BASE
- **ACID** (relational): Atomicity, Consistency, Isolation, Durability.
- **BASE** (many NoSQL): Basically Available, Soft state, Eventual consistency.

## Concept: Cassandra essentials
- Masterless ring; data distributed by **consistent hashing** of the **partition key**.
- **Replication factor (RF)** copies per keyspace; **tunable consistency** per query: ONE, QUORUM, ALL, LOCAL_QUORUM.
- Strong consistency rule: **R + W > RF** (reads and writes overlap on at least one replica). With RF=3, QUORUM = floor(3/2)+1 = 2, so QUORUM writes + QUORUM reads (2+2 > 3) are strongly consistent.
- Data model is **query-first**: design one table per query; no joins.
- Primary key = partition key (+ clustering columns that sort rows inside a partition).

## Concept: HBase essentials
- Wide-column store on top of HDFS, modelled on Google Bigtable; strong consistency per row.
- Table → **row key** (sorted lexicographically) → **column families** → columns → timestamped versions.
- **HMaster** manages regions; **RegionServers** serve **regions** (row-key ranges); ZooKeeper coordinates.
- Writes go to the **WAL** and **MemStore**, then flush to **HFiles**; compactions merge HFiles.
- Row-key design matters: monotonically increasing keys (timestamps) create **hotspots**; use salting/hashing or reversed keys.

## Example: MongoDB and Cassandra queries
```javascript
// MongoDB: top 5 cities by number of orders over 100
db.orders.aggregate([
  { $match: { amount: { $gt: 100 } } },
  { $group: { _id: "$city", orders: { $sum: 1 }, revenue: { $sum: "$amount" } } },
  { $sort: { orders: -1 } },
  { $limit: 5 }
])
db.orders.createIndex({ customerId: 1, orderDate: -1 })
```
```sql
-- Cassandra CQL: sensor readings, newest first, per sensor per day
CREATE TABLE iot.readings (
  sensor_id text, day date, ts timestamp, temperature double,
  PRIMARY KEY ((sensor_id, day), ts)
) WITH CLUSTERING ORDER BY (ts DESC);

SELECT ts, temperature FROM iot.readings
WHERE sensor_id = 'S-17' AND day = '2024-05-01' LIMIT 10;
```

## Practice: NoSQL questions
1. Which NoSQL type fits: (a) shopping-cart sessions, (b) product catalogue with varying attributes, (c) friend-of-friend recommendations, (d) 10 billion sensor readings/day?
   *Answer:* (a) key-value, (b) document, (c) graph, (d) wide-column.
2. Cassandra RF = 5. What consistency levels give strong consistency for reads if writes use QUORUM?
   *Answer:* QUORUM for RF=5 is 3. Need R + 3 > 5 → R ≥ 3, so QUORUM or ALL.
3. Why is a timestamp a bad HBase row key?
   *Answer:* sequential keys all go to the last region → one RegionServer gets all writes (hotspot). Prefix with a hash/salt.

## Troubleshooting: NoSQL problems
- **Cassandra `InvalidRequest: ... ALLOW FILTERING`** – your WHERE clause doesn't use the partition key. Redesign the table for that query instead of adding ALLOW FILTERING.
- **Cassandra read timeouts / huge partitions** – unbounded partitions (e.g. all readings of a sensor ever); add a time bucket to the partition key.
- **Stale reads in Cassandra** – consistency too low; ensure R + W > RF.
- **MongoDB slow query** – check `explain("executionStats")`; a `COLLSCAN` means a missing index.
- **HBase RegionServer hotspot** – salt row keys or pre-split regions.
- **Tombstone warnings in Cassandra** – many deletes/TTLs; review data model and `gc_grace_seconds`.
