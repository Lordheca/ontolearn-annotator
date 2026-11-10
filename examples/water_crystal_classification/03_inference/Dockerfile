# Same Python and library versions as the environment the DINOv3 probe was
# trained in: a scikit-learn probe saved with one version may not load in another.
FROM python:3.14-slim

COPY 03_inference/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt \
    --extra-index-url https://download.pytorch.org/whl/cu126