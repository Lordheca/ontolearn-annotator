import sys
import joblib
import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModel

bundle = joblib.load("model/dinov3_probe_vitl16_448x672.joblib")
H, W = bundle["input_size"]
device = "cuda" if torch.cuda.is_available() else "cpu"

processor = AutoImageProcessor.from_pretrained(bundle["dinov3_model_id"], size={"height": H, "width": W})
model = AutoModel.from_pretrained(bundle["dinov3_model_id"]).to(device).eval()

for path in sys.argv[1:]:
    img = Image.open(path)
    img.draft("RGB", (W * 2, H * 2))
    img = img.convert("RGB")
    inputs = processor(images=img, return_tensors="pt").to(device)
    with torch.inference_mode(), torch.autocast(device, dtype=torch.bfloat16, enabled=device == "cuda"):
        emb = model(**inputs).pooler_output.float().cpu().numpy()
    proba = bundle["probe"].predict_proba(emb)[0]
    print(path)
    for i in proba.argsort()[::-1][:3]:
        print(f"  {bundle['probe'].classes_[i]:<6} {proba[i] * 100:.0f}%")