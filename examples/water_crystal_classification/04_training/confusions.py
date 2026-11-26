import sys
import warnings
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline

warnings.filterwarnings("ignore", message="The least populated class")

d = np.load(sys.argv[1])
order = np.argsort(d["names"])
X, y, names = d["X"][order], d["labels"][order], d["names"][order]

clf = make_pipeline(StandardScaler(), LogisticRegression(C=0.1, max_iter=3000))
skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
pred = cross_val_predict(clf, X, y, cv=skf)
print(f"top-1 accuracy: {np.mean(pred == y):.3f}\n")

df = pd.DataFrame({"image_name": names, "true": y, "pred": pred})
wrong = df[df["true"] != df["pred"]]

# 1. Accuracy per class, and what it is most often mistaken for
per_class = df.assign(ok=df["true"] == df["pred"]).groupby("true")["ok"].agg(images="size", accuracy="mean")
per_class["most confused with"] = wrong.groupby("true")["pred"].agg(lambda s: s.value_counts().index[0])
print(per_class.fillna("-").round(2).to_string(), "\n")

# 2. The most frequent mistakes overall
pairs = wrong.groupby(["true", "pred"]).size().rename("count").reset_index()
pairs["% of true class"] = (pairs["count"] / pairs["true"].map(per_class["images"]) * 100).round(1)
print(pairs.sort_values("count", ascending=False).head(15).to_string(index=False))

# Full outputs for later
df.to_csv("embeddings/predictions.csv", index=False)
pd.crosstab(df["true"], df["pred"]).to_csv("embeddings/confusion_matrix.csv")
