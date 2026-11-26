# DINOv3 training — the model of OntolearnAI Annotator V1

Trains and evaluates the model that the inference worker (`../03_inference/`) runs: a
frozen DINOv3 ViT-L backbone and a linear probe (logistic regression) over the 26 EPP
classes (`../datasets/epp_dataset/classes.csv`).

Result (5-fold cross-validation, 4,991 images, 448×672 input): **72.3 % top-1,
92.5 % top-3**. Previous model (V0, InceptionResNetV2): ~67 % top-1 on a single split.

Written by Elliot Peracchia (2026-10/11); moved here from a separate folder for V1.

## What is not in the repository

- **The trained model** (`model/dinov3_probe_vitl16_448x672.joblib`, ~132 KB): it is
  derived from a dataset under copyright, so it is handed over between maintainers, or
  trained again with these scripts.
- **The DINOv3 weights:** downloaded from Hugging Face (gated, see Setup).
- **The 5K EPP dataset and the embeddings** computed from it (copyright).

## Requirements

- Linux or WSL2, Python 3.14 (3.12 should also work).
- NVIDIA GPU recommended (tested on an RTX 4070 Laptop, 8 GB, CUDA 12.6). A CPU works
  for `predict.py` but takes several seconds per image.

## Setup

1. Virtual environment and libraries:

   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt --extra-index-url https://download.pytorch.org/whl/cu126
   ```

2. Access to DINOv3. The weights are gated by Meta's DINOv3 License:
   - Create an account on huggingface.co.
   - Request access on the page `facebook/dinov3-vitl16-pretrain-lvd1689m`.
   - Create a *Read* access token under Settings → Access Tokens (each person uses their own; never commit it).
   - Log in: `hf auth login` and paste the token.

   The weights (~1.2 GB) download automatically the first time a script runs.

## Training and evaluating

Place the 5K EPP dataset as:

```
data/images/5K/                  original photos (5472×3648)
data/labels/5k_epp_dataset.csv   image_name;label
```

Then run, in order:

| Script | What it does |
| --- | --- |
| `check_data.py` | Checks that images and labels match; lists the classes |
| `make_cache.py` | Makes 1344×896 copies of the photos (one-time, ~1 min) |
| `embed_full.py` | Runs DINOv3 on every photo and saves the embeddings (settings at the top of the file) |
| `evaluate_cv.py <files>` | 5-fold cross-validation of one or more embedding files |
| `confusions.py <file>` | Per-class accuracy and the most common confusions |
| `save_model.py` | Trains the final probe on all images and saves it to `model/` |

`predict.py path/to/photo.jpg` prints the top 3 classes of one or more photos with the saved model.

## Using a model in the platform

1. Copy `model/dinov3_probe_vitl16_448x672.joblib` to `../model/` (the folder the
   inference worker mounts).
2. In `../.env`, keep `MODEL_VERSION=dinov3-vitl16-448x672-v1` for the same model. Use a
   **new** `MODEL_VERSION` for a retrained model: the worker then classifies every image
   again (old predictions are kept), and add its accuracy to `src/lib/model-info.ts`.

## Notes

- The dataset and anything derived from it belong to the OntoLearn project. Do not
  redistribute without permission.
- DINOv3 is under Meta's DINOv3 License, not an open-source licence such as MIT or
  Apache. Check it with Prof. Frederic Andres before any public or commercial use.
- `predict.py` reads `model/` relative to this folder: run it from here.