---
topic: ml
title: Machine Learning on Big Data (Spark MLlib)
---

## Concept: ML workflow at scale
1. Ingest and clean data (handle nulls, outliers, duplicates).
2. Feature engineering: encoding categories, scaling, text vectorisation, aggregations.
3. Split into train/validation/test (e.g. `randomSplit([0.8, 0.2], seed=42)`).
4. Train models in parallel across the cluster.
5. Evaluate with suitable metrics; tune with cross-validation.
6. Deploy (batch scoring or streaming scoring) and monitor for **data drift**.

## Concept: Spark MLlib building blocks
- **Transformer**: `transform(df)` adds columns (e.g. a fitted model, `VectorAssembler`).
- **Estimator**: `fit(df)` returns a Transformer (e.g. `LogisticRegression`, `StringIndexer`).
- **Pipeline**: ordered stages of transformers and estimators; `pipeline.fit()` returns a `PipelineModel`.
- Common features: `StringIndexer`, `OneHotEncoder`, `VectorAssembler`, `StandardScaler`, `Tokenizer`, `HashingTF`, `IDF`.
- Algorithms: Linear/Logistic Regression, Decision Trees, Random Forest, Gradient-Boosted Trees, Naive Bayes, K-Means, ALS (recommendations), FP-Growth (frequent itemsets).
- Tuning: `ParamGridBuilder` + `CrossValidator` or `TrainValidationSplit`.

## Concept: Evaluation metrics
- **Classification**: accuracy, precision = TP/(TP+FP), recall = TP/(TP+FN), F1 = 2·P·R/(P+R), ROC-AUC. Use precision/recall/F1 for imbalanced data.
- **Regression**: MAE, MSE, RMSE = sqrt(MSE), R².
- **Clustering**: silhouette score (−1 to 1, higher is better); elbow method on within-cluster sum of squares.
- **Association rules**: support(A→B) = P(A∩B), confidence = P(B|A) = support(A∪B)/support(A), lift = confidence / support(B); lift > 1 means positive association.

## Example: Spark MLlib classification pipeline
```python
from pyspark.sql import SparkSession
from pyspark.ml import Pipeline
from pyspark.ml.feature import StringIndexer, OneHotEncoder, VectorAssembler
from pyspark.ml.classification import LogisticRegression
from pyspark.ml.evaluation import BinaryClassificationEvaluator

spark = SparkSession.builder.appName("Churn").getOrCreate()
df = spark.read.csv("churn.csv", header=True, inferSchema=True).dropna()

indexer = StringIndexer(inputCols=["plan", "region"], outputCols=["plan_i", "region_i"])
encoder = OneHotEncoder(inputCols=["plan_i", "region_i"], outputCols=["plan_v", "region_v"])
assembler = VectorAssembler(inputCols=["plan_v", "region_v", "tenure", "monthly_charges"], outputCol="features")
label = StringIndexer(inputCol="churned", outputCol="label")
lr = LogisticRegression(maxIter=50, regParam=0.01)

train, test = df.randomSplit([0.8, 0.2], seed=42)
model = Pipeline(stages=[indexer, encoder, assembler, label, lr]).fit(train)
pred = model.transform(test)
auc = BinaryClassificationEvaluator(metricName="areaUnderROC").evaluate(pred)
print(f"Test AUC = {auc:.3f}")
```

## Example: Market-basket metrics calculation
1000 transactions: 200 contain bread, 150 contain butter, 100 contain both.
1. support(bread, butter) = 100 / 1000 = **0.10**
2. confidence(bread → butter) = 100 / 200 = **0.50**
3. lift = 0.50 / (150 / 1000) = 0.50 / 0.15 = **3.33** → buying bread makes butter 3.33× more likely than average.

## Example: Precision and recall calculation
A fraud model flags 120 transactions; 90 are really fraud. There are 150 frauds in total.
1. TP = 90, FP = 120 − 90 = 30, FN = 150 − 90 = 60.
2. Precision = 90 / 120 = **0.75**
3. Recall = 90 / 150 = **0.60**
4. F1 = 2 × 0.75 × 0.60 / (0.75 + 0.60) = 0.9 / 1.35 = **0.667**

## Practice: ML questions
1. What is the difference between a Transformer and an Estimator in Spark ML?
   *Answer:* an Estimator learns from data with `fit()` and produces a Transformer; a Transformer maps one DataFrame to another with `transform()`.
2. A model has 990 TN, 2 TP, 3 FP, 5 FN. Accuracy and recall?
   *Answer:* accuracy = (990+2)/1000 = 0.992; recall = 2/(2+5) = 0.286 – accuracy is misleading on imbalanced data.
3. Support(A)=0.4, support(B)=0.5, support(A∪B)=0.3. Confidence(A→B) and lift?
   *Answer:* confidence = 0.3/0.4 = 0.75; lift = 0.75/0.5 = 1.5.

## Troubleshooting: ML problems
- **`IllegalArgumentException: Column features must be of type Vector`** – you passed raw columns; use `VectorAssembler`.
- **`StringIndexer` fails on unseen labels at test time** – set `handleInvalid="keep"` (or "skip").
- **`VectorAssembler` error on nulls** – drop/impute nulls first (`Imputer`) or set `handleInvalid="skip"`.
- **Great training accuracy, poor test accuracy** – overfitting or data leakage (e.g. scaling fitted on full data, a feature derived from the label). Fit preprocessing only on training data inside a Pipeline.
- **Training very slow** – cache the training DataFrame, reduce features, increase partitions, or sample for prototyping.
