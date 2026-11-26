# Replace MinIO with a simpler, maintained storage

| | |
|---|---|
| **Status** | Agreed with Prof. Frederic Andres, no date. **Priority raised to medium** (2026-11-26): MinIO is no longer maintained. |
| **Size** | Medium. |

## Problem

Files are stored in MinIO (S3 API). The MinIO community edition stopped publishing Docker images and binaries in October 2025 and its repository was archived in 2026: it can only be built from source now. The stack is pinned to two images that can no longer be pulled (quay.io answers 401); they are kept as `minio-images.tar.gz` in the V1 Zenodo record (`docker load -i minio-images.tar.gz`). That keeps V1 installable, but it is a frozen, unpatched version. Prof. Andres also asked for a more up-to-date, simpler storage.

Candidates mentioned in 2026 (check that each one publishes images before choosing): **SeaweedFS** (Apache 2.0, mature), **Garage** (lightweight, less complete S3 support), **RustFS** (still alpha).

## What helps

Every file goes through `src/lib/storage.ts` (S3 client; variables `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION`, `S3_FORCE_PATH_STYLE`). Any S3-compatible service is mostly a configuration change: the storage service in the annotator's `docker-compose.yml` and the bucket-creation step of `start-local.sh` (it uses the MinIO client `mc` today). Anything else means changing that one module. Keys: `uploads/…` for originals, `previews/….jpg` for previews.

## Decisions to take

- Target: another S3-compatible server, a cloud bucket (fits the HPC + cloud proposal of the handover), or the local disk behind the same `/api/files/[id]` route.
- Migration of existing objects (copy every key; the database stores keys, not URLs).

## Done when

- Upload, preview, Annotator, download and both workers work on the new storage.
- Existing objects are copied and still open.
