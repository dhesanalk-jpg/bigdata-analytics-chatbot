---
topic: mapreduce
title: MapReduce
---

## Concept: MapReduce programming model
MapReduce processes large datasets in parallel in two user-defined phases:
1. **Map**: `map(k1, v1) → list(k2, v2)` – each mapper processes one **input split** (usually one HDFS block) and emits intermediate key-value pairs.
2. **Shuffle and sort** (done by the framework): intermediate pairs are **partitioned** by key (default `hash(key) mod numReducers`), transferred to reducers, sorted and **grouped** by key.
3. **Reduce**: `reduce(k2, list(v2)) → list(k3, v3)` – each reducer aggregates all values for a key and writes output to HDFS (`part-r-00000`, ...).
Optional **Combiner** runs a "mini reduce" on mapper output to cut network traffic; it must be associative and commutative (sum, max – not average directly).

## Concept: Execution details
- Number of mappers ≈ number of input splits (file size / block size).
- Number of reducers is set by the user (`job.setNumReduceTasks(n)`); 0 reducers = map-only job.
- Mapper output is written to **local disk** (not HDFS), spilled from an in-memory circular buffer (`mapreduce.task.io.sort.mb`, default 100 MB).
- **Speculative execution** launches duplicate copies of slow tasks (stragglers) and keeps the first to finish.
- Failed tasks are retried (default 4 attempts) on other nodes.
- Limitation: every job reads from and writes to disk, so iterative algorithms (ML, graph) are slow – the main motivation for Spark.

## Example: Word count walkthrough
Input lines: "big data is big" and "data is fast".
1. **Map** output: (big,1) (data,1) (is,1) (big,1) | (data,1) (is,1) (fast,1)
2. **Combiner** (mapper 1): (big,2) (data,1) (is,1)
3. **Shuffle/sort** groups: big→[2], data→[1,1], fast→[1], is→[1,1]
4. **Reduce** output: big 2, data 2, fast 1, is 2

## Example: Word count in Python (Hadoop Streaming)
```python
# mapper.py
import sys
for line in sys.stdin:
    for word in line.strip().lower().split():
        print(f"{word}\t1")
```
```python
# reducer.py  (input arrives sorted by key)
import sys
current, count = None, 0
for line in sys.stdin:
    word, n = line.rstrip("\n").split("\t", 1)
    if word == current:
        count += int(n)
    else:
        if current is not None:
            print(f"{current}\t{count}")
        current, count = word, int(n)
if current is not None:
    print(f"{current}\t{count}")
```
```bash
# test locally without Hadoop:
cat input.txt | python3 mapper.py | sort | python3 reducer.py
# run on the cluster:
hadoop jar $HADOOP_HOME/share/hadoop/tools/lib/hadoop-streaming-*.jar \
  -files mapper.py,reducer.py -mapper "python3 mapper.py" -reducer "python3 reducer.py" \
  -input /user/student/input -output /user/student/output
```

## Example: Word count in Java (key parts)
```java
public static class TokenizerMapper extends Mapper<Object, Text, Text, IntWritable> {
  private final static IntWritable one = new IntWritable(1);
  private Text word = new Text();
  public void map(Object key, Text value, Context context) throws IOException, InterruptedException {
    StringTokenizer itr = new StringTokenizer(value.toString());
    while (itr.hasMoreTokens()) { word.set(itr.nextToken()); context.write(word, one); }
  }
}
public static class IntSumReducer extends Reducer<Text, IntWritable, Text, IntWritable> {
  public void reduce(Text key, Iterable<IntWritable> values, Context context) throws IOException, InterruptedException {
    int sum = 0;
    for (IntWritable v : values) sum += v.get();
    context.write(key, new IntWritable(sum));
  }
}
```

## Practice: MapReduce questions
1. Design a MapReduce job that finds the maximum temperature per year from records `year,station,temp`.
   *Answer:* map emits (year, temp); combiner and reducer both take max(values).
2. Why can't a combiner directly compute an average?
   *Answer:* average of averages is wrong when groups have different sizes. Emit (sum, count) pairs and divide in the reducer.
3. A 10 GB input file with 128 MB blocks: how many map tasks by default?
   *Answer:* ceil(10240 / 128) = 80 map tasks.
4. How would you compute an inner join of two datasets in MapReduce?
   *Answer:* reduce-side join: mappers tag each record with its source and emit (join_key, tagged_record); reducer combines records from both sources per key. If one table is small, use a map-side (broadcast) join via the distributed cache.

## Troubleshooting: MapReduce errors
- **"Output directory already exists"** – MapReduce refuses to overwrite. Delete it: `hdfs dfs -rm -r /user/student/output` or use a new path.
- **Reducer stuck at 0% / 33%** – shuffle is slow or a mapper is failing; check the ApplicationMaster UI (port 8088) and task logs (`yarn logs -applicationId <id>`).
- **One reducer runs much longer (data skew)** – a hot key gets most values. Add a combiner, use a custom partitioner, or salt the key.
- **`java.lang.OutOfMemoryError: Java heap space`** – raise `mapreduce.map.memory.mb`/`mapreduce.reduce.memory.mb` and the matching `-Xmx` in `*.java.opts` (about 80% of container memory).
- **Streaming job fails with "PipeMapRed.waitOutputThreads(): subprocess failed with code 1"** – your Python script crashed. Test locally with `cat | mapper | sort | reducer`, check the shebang/`python3` path and that the files are shipped with `-files`.
- **Wrong counts** – reducer forgot to emit the last key (see the final `if current is not None` in the Python reducer).
