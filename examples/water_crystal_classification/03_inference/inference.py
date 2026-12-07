"""Inference worker: classifies every stored image of a project.

Polls the platform for the images that MODEL_VERSION has not classified yet, runs the
model on each one and saves the 3 most likely classes as an ML suggestion. It looks at
images, not at uploads, so it covers zips, single images and small batches alike.

The model is a frozen DINOv3 backbone (downloaded from Hugging Face) plus a linear
probe trained on its embeddings (the .joblib file saved by 04_training/save_model.py).

Environment:
    PLATFORM_URL   e.g. http://localhost:3000
    PROJECT_ID     id of the project
    API_KEY        project API key (MACHINE role)
    MODEL_DIR      folder with the .joblib model file
    MODEL_FILE     model file name, default dinov3_probe_vitl16_448x672.joblib
    MODEL_VERSION  version string stored with every prediction, e.g. dinov3-vitl16-448x672-v1.
                   Changing it classifies every image again; old predictions are kept.
    HF_TOKEN       Hugging Face token with access to the gated DINOv3 weights. Not
                   needed once the weights are in the Hugging Face cache.
"""

import os
import time
from io import BytesIO

import numpy as np
import requests
from PIL import Image


def required_env(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"Environment variable {name} is required")
    return value


platformUrl = required_env("PLATFORM_URL").rstrip("/")
projectId = required_env("PROJECT_ID")
apiKey = required_env("API_KEY")
modelDir = required_env("MODEL_DIR")
modelFile = os.environ.get("MODEL_FILE", "").strip() or "dinov3_probe_vitl16_448x672.joblib"
modelVersion = required_env("MODEL_VERSION")
if len(modelVersion) > 50:
    raise SystemExit("MODEL_VERSION must be at most 50 characters")

headers = {"Authorization": f"Bearer {apiKey}"}
projectUrl = f"{platformUrl}/api/v1/projects/{projectId}"

TOP_LABELS = 3
POLL_SECONDS = 20
LIST_LIMIT = 200
# An image that failed is left alone for this long, so the loop moves on.
SKIP_SECONDS = 10 * 60
HTTP_TIMEOUT = 60


def log(message):
    print(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {message}", flush=True)


def load_image(content, size):
    """Image bytes -> RGB image, decoded at reduced size when possible.

    Same steps as the evaluation (04_training/predict.py): a JPEG is decoded at about
    twice the model input size, which is much faster for 20-megapixel photos, then
    converted to RGB (a PNG with transparency or a greyscale image has another number
    of channels). The DINOv3 processor does the final resize and normalisation.
    """
    height, width = size
    image = Image.open(BytesIO(content))
    image.draft("RGB", (width * 2, height * 2))
    return image.convert("RGB")


def load_bundle():
    """Load the .joblib model file: the probe plus the settings it was trained with."""
    path = os.path.join(modelDir, modelFile)
    if not os.path.isfile(path):
        raise SystemExit(f"{path} not found; copy the .joblib file saved by save_model.py")
    import joblib

    bundle = joblib.load(path)
    missing = {"probe", "dinov3_model_id", "input_size", "classes"} - set(bundle)
    if missing:
        raise SystemExit(f"{modelFile} is missing {', '.join(sorted(missing))}; re-run save_model.py")
    return bundle


def check_platform_classes(codes):
    """Refuse to start unless every class of the model exists on the platform.

    This is what guarantees that a prediction can always be saved.
    """
    try:
        response = requests.get(f"{projectUrl}/class-types", headers=headers, timeout=HTTP_TIMEOUT)
    except requests.RequestException as e:
        raise SystemExit(f"Could not reach the platform at {platformUrl}: {e}")
    if response.status_code == 401:
        raise SystemExit("The platform refused the API key (wrong key or wrong PROJECT_ID)")
    if response.status_code != 200:
        raise SystemExit(f"Could not read the project's classes: HTTP {response.status_code}")

    platform_codes = {c["code"] for c in response.json()}
    missing = [code for code in codes if code not in platform_codes]
    if missing:
        raise SystemExit(
            f"{len(missing)} class code(s) of {modelFile} are not active classes of the "
            f"project: {', '.join(missing)}. Import classes.csv in Settings > Class types, "
            "or use a model trained on this project's classes."
        )


def load_model(bundle):
    """DINOv3 backbone and its image processor, set to the probe's input size."""
    # Imported here so the checks above fail fast, before PyTorch starts.
    import torch
    from transformers import AutoImageProcessor, AutoModel

    height, width = bundle["input_size"]
    device = "cuda" if torch.cuda.is_available() else "cpu"
    processor = AutoImageProcessor.from_pretrained(
        bundle["dinov3_model_id"], size={"height": height, "width": width}
    )
    backbone = AutoModel.from_pretrained(bundle["dinov3_model_id"]).to(device).eval()
    return {
        "processor": processor,
        "backbone": backbone,
        "probe": bundle["probe"],
        "device": device,
        "size": (height, width),
    }


def predict_probabilities(model, content):
    """Image bytes -> one probability per class, in the order of the bundle's classes."""
    import torch

    image = load_image(content, model["size"])
    inputs = model["processor"](images=image, return_tensors="pt").to(model["device"])
    use_bf16 = model["device"] == "cuda"
    with torch.inference_mode(), torch.autocast(model["device"], dtype=torch.bfloat16, enabled=use_bf16):
        embedding = model["backbone"](**inputs).pooler_output.float().cpu().numpy()
    import numpy as np
    # temperature scaling: divide log-probabilities by T (T > 1 tones down overconfidence); T = 1 changes nothing
    log_p = model["probe"].predict_log_proba(embedding)[0] / model.get("temperature", 1.0)
    return np.exp(log_p - np.logaddexp.reduce(log_p))


def list_pending():
    response = requests.get(
        f"{projectUrl}/data-files",
        params={"withoutPrediction": modelVersion, "limit": LIST_LIMIT},
        headers=headers,
        timeout=HTTP_TIMEOUT,
    )
    response.raise_for_status()
    return response.json()


def classify(model, codes, data_file):
    download = requests.get(
        f"{platformUrl}/api/files/{data_file['id']}", headers=headers, timeout=HTTP_TIMEOUT
    )
    download.raise_for_status()

    probabilities = predict_probabilities(model, download.content)
    top = np.argsort(probabilities)[::-1][:TOP_LABELS]
    labels = [
        {"code": codes[i], "confidence": min(1.0, max(0.0, float(probabilities[i])))}
        for i in top
    ]

    response = requests.post(
        f"{projectUrl}/data-files/{data_file['id']}/predictions",
        json={"modelVersion": modelVersion, "labels": labels},
        headers=headers,
        timeout=HTTP_TIMEOUT,
    )
    if response.status_code not in (200, 201):
        raise RuntimeError(f"HTTP {response.status_code} saving the prediction: {response.text[:200]}")
    return labels


def poll(model, codes, skip_until):
    """One pass over the pending images. Returns True if the list came back full."""
    data_files = list_pending()

    now = time.monotonic()
    for data_file_id in [i for i, until in skip_until.items() if until <= now]:
        del skip_until[data_file_id]
    todo = [d for d in data_files if d["id"] not in skip_until]

    if data_files and not todo:
        # Only a full list can hide newer images behind the ones that keep failing.
        if len(data_files) == LIST_LIMIT:
            log(
                f"All {LIST_LIMIT} listed images failed recently and are waiting to be "
                "retried; newer images may be waiting behind them."
            )
        return False

    done = 0
    for data_file in todo:
        try:
            labels = classify(model, codes, data_file)
            done += 1
            log(f"{data_file['name']}: {labels[0]['code']} ({labels[0]['confidence']:.2f})")
        except Exception as e:  # one bad image must never stop the loop
            skip_until[data_file["id"]] = time.monotonic() + SKIP_SECONDS
            log(f"Error: {data_file['name']} ({data_file['id']}) skipped for 10 minutes: {e}")

    if todo:
        log(f"Classified {done} image(s), {len(todo) - done} failed")
    return len(data_files) == LIST_LIMIT and done > 0


def main():
    bundle = load_bundle()
    codes = [str(c) for c in bundle["classes"]]
    check_platform_classes(codes)
    model = load_model(bundle)
    model["temperature"] = float(bundle.get("temperature", 1.0))
    log(f"temperature T = {model['temperature']:.3f}")
    height, width = model["size"]
    log(
        f"Model {modelFile} ({bundle['dinov3_model_id']}, {width}x{height}) loaded with "
        f"{len(codes)} classes on {model['device']}; version {modelVersion}"
    )
    if model["device"] == "cpu":
        log("No GPU found: running on the CPU, expect several seconds per image")

    skip_until = {}  # data file id -> time.monotonic() when it can be retried
    while True:
        more = False
        try:
            more = poll(model, codes, skip_until)
        except (requests.RequestException, ValueError) as e:
            log(f"Error: could not list the pending images: {e}")
        if not more:
            time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass