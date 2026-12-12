---
topic: statistics
title: Analytics, Statistics and Visualisation
---

## Concept: Descriptive statistics
- **Mean** = sum / n; sensitive to outliers. **Median** = middle value; robust. **Mode** = most frequent value.
- **Variance** (population) σ² = Σ(x − μ)² / n; sample variance s² = Σ(x − x̄)² / (n − 1). **Standard deviation** = sqrt(variance).
- **Percentiles / quartiles**: Q1 (25%), Q2 (median), Q3 (75%); **IQR** = Q3 − Q1. Outliers often defined as < Q1 − 1.5·IQR or > Q3 + 1.5·IQR.
- **Z-score** = (x − μ) / σ; |z| > 3 is often treated as an outlier.
- **Correlation** (Pearson r, −1 to 1) measures linear relationship; correlation ≠ causation.

## Concept: Approximate algorithms for big data
Exact answers over billions of rows can be expensive, so systems offer approximations:
- **HyperLogLog** – approximate distinct counts with small memory (Spark `approx_count_distinct`).
- **Count-Min Sketch** – approximate frequencies / heavy hitters.
- **Bloom filter** – probabilistic set membership (no false negatives, some false positives); used in HBase/Cassandra to skip files.
- **Reservoir sampling** – uniform random sample of k items from a stream of unknown length.
- Spark `approxQuantile(col, [0.5], 0.01)` for percentiles with bounded error.

## Concept: Choosing a visualisation
- Trend over time → line chart. Compare categories → bar chart. Part of a whole → stacked bar (pie only for few parts). Distribution → histogram or box plot. Relationship between two numbers → scatter plot. Geographic → map. Correlation matrix → heatmap.
- Tools: Tableau, Power BI, Apache Superset, Grafana (time series), matplotlib/seaborn/plotly in Python.
- With big data, **aggregate first** (in Spark/SQL), then plot the small result.

## Example: Computing statistics
Data: 4, 8, 6, 5, 3, 7, 9, 6
1. n = 8, sum = 48, **mean = 6**
2. Sorted: 3, 4, 5, 6, 6, 7, 8, 9 → **median** = (6 + 6) / 2 = **6**, **mode = 6**
3. Squared deviations: 4, 4, 0, 1, 9, 1, 9, 0 → sum = 28
4. Population variance = 28 / 8 = **3.5**, σ = sqrt(3.5) ≈ **1.871**
5. Sample variance = 28 / 7 = **4**, s = **2**

## Example: Descriptive statistics in PySpark and pandas
```python
from pyspark.sql import functions as F
df.describe("amount").show()        # count, mean, stddev, min, max
df.select(F.expr("percentile_approx(amount, array(0.25, 0.5, 0.75))").alias("quartiles")).show()
df.select(F.corr("ad_spend", "revenue")).show()
df.select(F.approx_count_distinct("user_id")).show()

# small aggregated result -> pandas for plotting
pdf = df.groupBy("month").agg(F.sum("amount").alias("revenue")).orderBy("month").toPandas()
pdf.plot(x="month", y="revenue", kind="line", title="Monthly revenue")
```

## Practice: Statistics questions
1. Data: 10, 12, 14, 16, 100. Mean and median? Which better describes the centre?
   *Answer:* mean = 152/5 = 30.4; median = 14. Median, because 100 is an outlier.
2. Q1 = 20, Q3 = 40. Which values are outliers by the 1.5·IQR rule?
   *Answer:* IQR = 20; bounds 20 − 30 = −10 and 40 + 30 = 70; values below −10 or above 70.
3. Mean salary 50,000, σ = 8,000. Z-score of 74,000?
   *Answer:* (74,000 − 50,000) / 8,000 = 3.0.

## Troubleshooting: Analytics pitfalls
- **Plotting crashes the notebook** – you called `toPandas()` on billions of rows; aggregate or sample first.
- **Averages look wrong** – averaging pre-computed averages (Simpson's paradox / unequal group sizes); recompute from sums and counts.
- **Distinct count differs between tools** – one uses an approximate algorithm (HyperLogLog); check error tolerance.
- **Misleading chart** – truncated y-axis, inconsistent scales or 3D effects; start bar charts at zero.
