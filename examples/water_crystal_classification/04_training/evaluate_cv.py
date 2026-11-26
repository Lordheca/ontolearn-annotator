import sys
import warnings
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.metrics import accuracy_score, balanced_accuracy_score, top_k_accuracy_score

warnings.filterwarnings("ignore", message="The least populated class")  # tiny classes, expected

FILES = sys.argv[1:]
C = 0.1
SEED = 42

data = [np.load(f) for f in FILES]
common = set.intersection(*(set(d["names"]) for d in data))
print("images in all files:", len(common), "\n")

def level(labels, k):
    return np.array([".".join(l.split(".")[:k]) for l in labels])

for f, d in zip(FILES, data):
    keep = np.isin(d["names"], list(common))
    order = np.argsort(d["names"][keep])          # same order in every file -> same folds
    X, y = d["X"][keep][order], d["labels"][keep][order]

    scores = {"top-1": [], "top-3": [], "balanced": [], "level-2": [], "group": []}
    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED)
    for tr, te in skf.split(X, y):
        clf = make_pipeline(StandardScaler(), LogisticRegression(C=C, max_iter=3000))
        clf.fit(X[tr], y[tr])
        proba = clf.predict_proba(X[te])
        pred = clf.classes_[proba.argmax(1)]
        scores["top-1"].append(accuracy_score(y[te], pred))
        scores["top-3"].append(top_k_accuracy_score(y[te], proba, k=3, labels=clf.classes_))
        scores["balanced"].append(balanced_accuracy_score(y[te], pred))
        scores["level-2"].append(accuracy_score(level(y[te], 2), level(pred, 2)))
        scores["group"].append(accuracy_score(level(y[te], 1), level(pred, 1)))

    print(f)
    for name, vals in scores.items():
        print(f"  {name:<9} {np.mean(vals):.3f} ± {np.std(vals):.3f}")
    print()