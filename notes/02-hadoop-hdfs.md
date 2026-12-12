---
topic: hadoop
title: Hadoop, HDFS and YARN
---

## Concept: Hadoop ecosystem overview
Apache Hadoop is an open-source framework for distributed storage and processing on clusters of commodity hardware. Core modules:
1. **HDFS** (Hadoop Distributed File System) – distributed, replicated storage.
2. **YARN** (Yet Another Resource Negotiator) – cluster resource management and job scheduling.
3. **MapReduce** – batch processing programming model.
4. **Hadoop Common** – shared libraries.
Ecosystem tools: Hive (SQL), Pig (dataflow scripts), HBase (NoSQL), Sqoop (RDBMS import/export), Flume (log ingestion), Oozie (workflow), ZooKeeper (coordination), Spark (fast processing on YARN).

## Concept: HDFS architecture
- **NameNode** (master) stores the file-system **metadata**: directory tree, file-to-block mapping, block locations, permissions. Metadata is kept in memory and persisted in the **FsImage** and **EditLog**.
- **DataNodes** (workers) store the actual **blocks** and send **heartbeats** (every 3 seconds by default) and block reports to the NameNode.
- **Secondary NameNode** periodically merges the EditLog into the FsImage (checkpointing). It is **not** a hot standby.
- **High Availability (HA)**: an Active and a Standby NameNode share edits via JournalNodes; ZooKeeper (ZKFC) handles automatic failover.
- Files are split into **blocks** of 128 MB by default (Hadoop 2/3; 64 MB in Hadoop 1).
- Each block is **replicated 3 times** by default (`dfs.replication`).
- HDFS is **write-once, read-many**; it favours high throughput over low latency and is bad at many small files.

## Concept: Rack awareness and replica placement
Default placement policy for replication factor 3:
1. First replica on the writer's node (or a random node if the client is outside the cluster).
2. Second replica on a node in a **different rack**.
3. Third replica on a different node in the **same rack as the second**.
This survives the loss of an entire rack while limiting cross-rack write traffic.

## Concept: HDFS read and write flow
**Write:** client asks NameNode to create the file → NameNode returns DataNodes for each block → client streams packets through a **pipeline** of DataNodes (DN1 → DN2 → DN3) → acknowledgements flow back → NameNode records the block once it is replicated.
**Read:** client asks NameNode for block locations → NameNode returns DataNodes sorted by distance → client reads each block directly from the nearest DataNode. Data never flows through the NameNode.

## Concept: YARN architecture
- **ResourceManager** (cluster master): Scheduler (FIFO, Capacity, Fair) and ApplicationsManager.
- **NodeManager** (per node): launches and monitors **containers** (bundles of CPU and memory).
- **ApplicationMaster** (per application): negotiates containers from the ResourceManager and tracks the job's tasks.
YARN lets MapReduce, Spark, Tez and Flink share one cluster.

## Example: Common HDFS shell commands
```bash
hdfs dfs -mkdir -p /user/student/input
hdfs dfs -put sales.csv /user/student/input/
hdfs dfs -ls /user/student/input
hdfs dfs -cat /user/student/input/sales.csv | head
hdfs dfs -du -h /user/student
hdfs dfs -setrep -w 2 /user/student/input/sales.csv   # change replication
hdfs dfs -get /user/student/output/part-r-00000 ./result.txt
hdfs fsck /user/student/input -files -blocks -locations   # block health
hdfs dfsadmin -report                                     # cluster capacity
```

## Example: HDFS storage calculation
Question: How many blocks and how much raw storage does a 1 GB file use with a 128 MB block size and replication factor 3?
1. 1 GB = 1024 MB.
2. Blocks = ceil(1024 / 128) = **8 blocks**.
3. Block replicas stored = 8 × 3 = **24 block replicas**.
4. Raw storage = 1024 MB × 3 = **3072 MB = 3 GB**. (The last block only uses as much disk as the data it holds, so a 300 MB file uses 3 blocks: 128 + 128 + 44 MB, not 384 MB.)
Cluster sizing rule of thumb: raw capacity = data size × replication × (1 + ~25% overhead for temp/intermediate data).

## Practice: HDFS questions
1. A 700 MB file is stored with block size 128 MB and replication 3. How many blocks and replicas?
   *Answer:* ceil(700/128) = 6 blocks (5 full + one 60 MB block); 18 replicas; raw storage 2100 MB.
2. Why is the Secondary NameNode not a backup NameNode?
   *Answer:* it only checkpoints (merges EditLog into FsImage); it cannot serve clients. HA uses a Standby NameNode instead.
3. Why does HDFS perform poorly with millions of small files?
   *Answer:* every file/block uses ~150 bytes of NameNode heap; millions of small files exhaust NameNode memory and create many tiny map tasks. Fix with HAR files, SequenceFiles, or compaction into larger Parquet/ORC files.
4. You need 500 TB of usable data with replication 3 and 25% overhead. How much raw disk?
   *Answer:* 500 × 3 × 1.25 = 1875 TB.

## Troubleshooting: HDFS problems
- **"Name node is in safe mode"** – At startup the NameNode waits until enough blocks are reported. Wait, check `hdfs dfsadmin -safemode get`; leave manually with `hdfs dfsadmin -safemode leave` only if you understand why blocks are missing.
- **Missing / corrupt blocks** – run `hdfs fsck / -list-corruptfileblocks`; restore from other replicas or delete with `hdfs fsck <path> -delete` as a last resort.
- **"Permission denied: user=X, access=WRITE"** – write under your own `/user/<name>` directory or fix ownership with `hdfs dfs -chown`.
- **DataNode not starting: "Incompatible clusterIDs"** – usually after reformatting the NameNode. Make the DataNode's `VERSION` clusterID match, or clear the DataNode data directory on a test cluster.
- **`Connection refused` on port 9000/8020** – NameNode not running or `fs.defaultFS` in `core-site.xml` points to the wrong host.
- **Under-replicated blocks** – a DataNode died; HDFS re-replicates automatically. Check with `hdfs dfsadmin -report`.
