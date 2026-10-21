# The upload worker needs no TensorFlow and no GPU: a slim Python image is enough.
FROM python:3.11-slim

COPY 02_upload/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt