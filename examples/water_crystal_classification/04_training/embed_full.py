from pathlib import Path
import numpy as np
import pandas as pd
import torch
from PIL import Image
from tqdm import tqdm
from transformers import AutoImageProcessor, AutoModel

MODEL_ID = "facebook/dinov3-vitl16-pretrain-lvd1689m"
IMAGES_DIR = Path("data/images/5K_1344x896")
LABELS_CSV = Path("data/labels/5k_epp_dataset.csv")
H, W = 448, 672
OUT = Path(f"embeddings/vitl16_full_{H}x{W}.npz")
BATCH_SIZE = 8

# Match CSV names to files regardless of .jpg / .JPG
files = {p.name.lower(): p for p in IMAGES_DIR.iterdir() if p.suffix.lower() in {".jpg", ".jpeg"}}
df = pd.read_csv(LABELS_CSV, sep=";", dtype=str)
df["path"] = df["image_name"].str.lower().map(files)
df = df.dropna(subset=["path"]).reset_index(drop=True)
print("images to embed:", len(df))

def load(path):
    img = Image.open(path)
    img.draft("RGB", (W * 2, H * 2))   # decode the JPEG at reduced size: much faster
    return img.convert("RGB")

device = "cuda"
processor = AutoImageProcessor.from_pretrained(MODEL_ID, size={"height": H, "width": W})
model = AutoModel.from_pretrained(MODEL_ID).to(device).eval()

chunks = []
for start in tqdm(range(0, len(df), BATCH_SIZE)):
    paths = df["path"].iloc[start:start + BATCH_SIZE]
    images = [load(p) for p in paths]
    inputs = processor(images=images, return_tensors="pt").to(device)
    with torch.inference_mode(), torch.autocast("cuda", dtype=torch.bfloat16):
        outputs = model(**inputs)
    chunks.append(outputs.pooler_output.float().cpu().numpy())

X = np.concatenate(chunks)
OUT.parent.mkdir(exist_ok=True)
np.savez(OUT, X=X,
         names=df["image_name"].to_numpy(dtype=str),
         labels=df["label"].to_numpy(dtype=str))
print("saved", X.shape, "to", OUT)
print("input size used:", tuple(inputs["pixel_values"].shape))
