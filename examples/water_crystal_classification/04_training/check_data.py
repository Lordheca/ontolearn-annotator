from pathlib import Path
import pandas as pd

IMAGES_DIR = Path("data/images/5K")
LABELS_CSV = Path("data/labels/5k_epp_dataset.csv")

df = pd.read_csv(LABELS_CSV, sep=";", dtype=str)
images = {p.name.lower() for p in IMAGES_DIR.iterdir() if p.suffix.lower() in {".jpg", ".jpeg"}}

print("rows in CSV:          ", len(df))
print("unique image names:   ", df["image_name"].nunique())
print("duplicate rows:       ", df.duplicated().sum())
print("same image, 2 labels: ", df.groupby("image_name")["label"].nunique().gt(1).sum())
print("images on disk:       ", len(images))

in_csv = set(df["image_name"].str.lower())
print("labelled, no image:   ", len(in_csv - images))
print("image, no label:      ", len(images - in_csv))
print("usable (both):        ", len(in_csv & images))

print("\nclasses:", df["label"].nunique())
print(df["label"].value_counts().sort_index().to_string())
