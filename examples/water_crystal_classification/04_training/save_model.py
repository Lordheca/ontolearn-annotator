from pathlib import Path
import joblib
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline

EMB = "embeddings/vitl16_full_448x672.npz"
OUT = Path("model/dinov3_probe_vitl16_448x672.joblib")

d = np.load(EMB)
clf = make_pipeline(StandardScaler(), LogisticRegression(C=0.1, max_iter=3000))
clf.fit(d["X"], d["labels"])

bundle = {
    "probe": clf,
    "dinov3_model_id": "facebook/dinov3-vitl16-pretrain-lvd1689m",
    "input_size": (448, 672),
    "classes": list(clf.classes_),
}
OUT.parent.mkdir(exist_ok=True)
joblib.dump(bundle, OUT)
print("saved", OUT, "with", len(bundle["classes"]), "classes")