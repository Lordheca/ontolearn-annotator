"""F1-10 Phase 1: choose ~200 images for the crop test.

Every class gets min(5, its size) images, the rest is filled in proportion to
class size. The 11 duplicate pairs (22 files, including 201310317280 whose label
is disputed) are left out of the sample. Seed 42.
"""
import numpy as np, pandas as pd

N, MIN, SEED = 200, 5, 42

d = np.load("embeddings/vitl16_full_448x672.npz", allow_pickle=True)
df = pd.DataFrame({"name": d["names"], "label": d["labels"]})
df["stem"] = df["name"].str.lower().str.replace(r"\.jpe?g$", "", regex=True)

duplicates = [f"20140130{n}" for n in range(2580, 2590)] + ["201411287280"]
stored = [f"20140129{n}" for n in range(2580, 2590)] + ["201310317280"]
print(f"rows {len(df)} | duplicates found {df.stem.isin(duplicates).sum()} | originals found {df.stem.isin(stored).sum()}")

pool = df[~df.stem.isin(duplicates + stored)]
counts = pool.label.value_counts().sort_index()

base = counts.clip(upper=MIN)
share = (counts - base) / (counts - base).sum() * (N - base.sum())
alloc = base + np.floor(share).astype(int)
for c in (share - np.floor(share)).sort_values(ascending=False).index[: N - alloc.sum()]:
    alloc[c] += 1

sample = pd.concat(
    [pool[pool.label == c].sample(n=int(k), random_state=SEED) for c, k in alloc.items()]
)[["name", "label"]].sort_values(["label", "name"])
sample.to_csv("f1-10/sample_200.csv", index=False)

print(pd.DataFrame({"in_pool": counts, "in_sample": alloc}).to_string())
print(f"sample: {len(sample)} images, {sample.label.nunique()} classes -> f1-10/sample_200.csv")
