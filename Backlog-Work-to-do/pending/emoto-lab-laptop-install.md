# Install OntolearnAI Annotator V1 on Emoto Lab's office laptop

| | |
|---|---|
| **Status** | Open. Postponed at the visit of 2026-11-20; Elliot Peracchia does it (he was exploring packaging it as an `.exe`). |
| **Size** | Medium. |
| **Depends on** | Docker Desktop being installable on the laptop (administrator rights). |

## Problem

Emoto Lab asked to install the system on their office laptop to try it with the 5K images, knowing it will be slower. Laptop: Intel i3, 16 GB RAM, 400 GB SSD, no GPU. Users are not technical.

## What is known

- The system is about ten containers (annotator, MariaDB, MinIO, ABAC inheritance service, ABAC MySQL, OPA, maildev, upload worker, inference worker) plus the Next.js server. A real single `.exe` is not realistic: everything needs Docker (WSL2 + Docker Desktop on Windows), and that needs **administrator rights** on an office laptop. Confirm with Emoto Lab before going.
- **Memory benchmark (2026-11-19, handover section 8):** peak 3.2 GB of the 7.6 GB that WSL gets by default, so the default WSL settings are enough.
- **CPU:** inference ~3.9 s per image with 4 threads; 5K images ~5.5 h on the test laptop, estimated 7–11 h on an i3. Run it overnight.
- **GPU:** the workers' `docker-compose.yml` reserves an NVIDIA GPU; on this laptop use `docker-compose.cpu.yml` or the containers will not start.
- **Disk:** the 5K originals are ~20 GB plus previews and Docker images; fine for one 5K project.
- **MinIO images cannot be pulled any more:** load them from `minio-images.tar.gz` in the V1 Zenodo record (`docker load -i minio-images.tar.gz`) before the first start.
- The inference worker needs a Hugging Face token the first time (DINOv3 weights, ~1.2 GB), then works offline from the cache.

## Simplest path (proposal)

1. Prebuilt images of the annotator and the workers in a registry, so the laptop builds nothing.
2. One compose file for a local install that starts everything, the annotator included (it already has an `app` service).
3. A first-run script that writes the `.env` files and creates the project, the API key and the classes; then a double-click `.bat` (or a small `.exe` that only calls it) to start and stop.

## Done when

- The system starts on the laptop with a double click and survives a restart.
- The 5K are uploaded from the browser and classified overnight with no crash.
- A one-page guide in Japanese-friendly simple words: start, stop, where the data is.
