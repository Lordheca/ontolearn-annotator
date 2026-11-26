# OntolearnAI Annotator V1 — Handover

| | |
|---|---|
| **Written** | November 2026, at the end of my internship at NII (September–November 2026) |
| **Author** | Miguel Angel Hernandez Camacho (software engineering intern), with Elliot Peracchia (software engineering intern) |
| **Supervisor** | Prof. Frederic Andres (NII) |
| **Previous handover** | Matéo Guezennec, September 2026 (access and how to start the system; his `TODO.md` is kept, annotated, in `Backlog-Work-to-do/MATEO-TODO-2026-09.md`) |
| **Code state** | see §2 |

This document is for whoever takes the project next. It does not assume you know the previous interns or the people involved. Read §1 to §3 first; the rest is reference. §= Section

> **Status of this draft:** the only `TODO` left is the final `main` hash, filled when V1 is tagged.

---

## 1. What the system is

OntolearnAI Annotator is a web platform to store crystal photos, get a class suggestion from a machine-learning model, and let experts annotate them (draw each crystal, choose its class, quality and sub-categories). It is used for the **Emoto Peace Project** of the Office Masaru Emoto in Tokyo, Japan, through Prof. Frederic Andres.

- **V0** is the system as received in September 2026: the annotation platform (Next.js + Prisma), its authorization server (ABAC), a workflow engine driven by YAML, and an InceptionResNetV2 classifier (13 flat classes) run by hand.
- **V1** is the system at the end of this internship. Main changes:
  - **Security and storage:** closed public file access and unauthenticated write routes; files moved to object storage (MinIO) through one storage module.
  - **New workflow:** every image follows *upload → storage (with the expert's category if any) → model suggestion → manual annotation*. The Annotator shows the expert's category and the model's top 3, and the annotator confirms or corrects.
  - **26 hierarchical classes** imported from Emoto Lab's legend (`classes.csv`), with Japanese names; the Annotator filters classes by the expert's category (regular vs irregular).
  - **Uploads:** annotated zips (images + label file), images-only zips, single images and batches of up to 50; large zips (the 5K dataset, ~20 GB) are read in the browser and sent image by image, resumable; original resolution kept, with previews for lists; problems of an upload shown and translated.
  - **Inference worker** (Docker) that classifies every stored image; model: **DINOv3 ViT-L + linear probe** (§5).
  - **Annotator:** zoom and pan, one-click suggestions, live regions, reopen and edit a saved annotation, back and stop buttons.
  - **History:** every save keeps the previous version; history viewer per image (list of versions, read-only view of each, comparison with the current one).
  - **Quality voting** by the experts (majority, chart after voting) for regular crystals; final quality column and "undecided" filter in the Annotations table.
  - **Japanese UI** (English and French kept and complete; Spanish planned); a test fails when a language misses a key.
  - **Getting started** guide for new projects; **archive and delete** images.

## 2. State at handover

- **Code:** one repository for V1, the annotator's (`ontolearn-annotator`, a fork of Mathis Boultoureau's original). It now also holds the ABAC server (`abac/`, merged with its history), the DINOv3 training scripts and the backlog. `main` at `TODO(final hash / v1.0 tag)`. Every ticket branch is merged; the remote still lists old ticket branches, all contained in `main`.
- **Database migrations** (in order, all on `main`): `expert_ml_annotations`, `add_class_type_code`, `annotation_session`, `class_type_translations`, `annotation_revision`, `archive_and_uploader`, `quality_vote`.
- **Last visit to Emoto Lab (2026-11-20):** the 5K zip uploaded straight from the browser (resumable), the history of every annotation (versions viewable and comparable) and the quality voting in the Annotator. Everything worked.
- **Tickets closed:** all of *New Workflow* except ticket 10 (replaced by F1-11), and all of *Client Feedback 1* except F1-10 and F1-11 (§3).

**Ownership from now on:** the next maintainer owns `main`, the database schema and its migrations, the visits to Emoto Lab (through Prof. Frederic Andres) and the decisions below. There is no direct contact with Emoto Lab: everything goes through Prof. Frederic Andres and the visits.

## 3. Open work (suggested order)

1. **F1-11 — end-to-end test from scratch and the single evidence document** for the *New Workflow* and *Client Feedback 1* tickets. The verification notes of each ticket are in its §10 (or §12).
2. **F1-10 — research: model prediction on an area drawn inside a crystal** (future feature). Agreed with Emoto Lab and Prof. Frederic Andres at the 2026-11-20 visit: the annotator draws an area in the **sub-categories step** and the model classifies it with the **existing 26 classes**; any class can be a sub-category, regular ones included; Emoto Lab's expert reviews the predictions; the model keeps its 26 classes (a sub-category goes back to it with its base class). Reference case: `200191220642.png` (2.4 Multiple Irregulars), where Katsumata-san, Emoto Lab's water-crystal expert, identified 12 sub-categories. Research only, no production code, in phases: 1 crops of whole crystals vs the expert's category (needs nothing from Emoto Lab), 2 sub-category areas predicted and reviewed by the expert (the first real sub-category data), 3 cost per prediction (target < 1 s to use it live). There is no area-level data today: Emoto Lab's hand annotations give one category per whole crystal.
   - **Related platform rule (its own ticket):** a sub-category's code carries its parent's prefix and its name inherits the parent's (a 1.2 inside a 2.4 becomes *"2.4.1.2 Hexagon multiple irregular"*), shown to users and counted in the Dashboard, while the model still sees 1.2. **Open issue:** `2.4.1` already exists (*Multiple Simple Plates*), so `2.4.1.2` reads as a child of 2.4.1; a separator that never appears in class codes (`2.4/1.2`, `2.4 › 1.2`) avoids it. To agree with Prof. Frederic Andres and Emoto Lab before building it.
3. **Installation on Emoto Lab's office laptop** (§8).

The tickets are written so they can be picked up without their author: background, constraints, decisions with their reasons, steps, acceptance criteria and how to verify. Pending work, small improvements and the items of the previous `TODO.md` that were not done are in the folder **`Backlog-Work-to-do/`** at the root of the repository (a snapshot at this handover; active work is tracked on Trello by the current maintainer). The closed tickets of *New Workflow* and *Client Feedback 1* are in the V1 Zenodo record, as the record of how V1 was built.

### Backlog (not planned)

- **Workers serve any project without editing `.env`.** Today the upload and inference workers read one `PROJECT_ID` and API key from `.env`: using them with another project means editing it by hand and restarting. 
- **Zip detection by file extension** (`TICKET-zip-detection-by-extension.md`). Until then, the upload type for zips **must be named `zip-file`** in every project, and `upload.py` silently skips any other.
- **One inference worker per project is assumed.** The predictions route checks "exists, else create" with no unique index: two workers on the same project can save duplicate ML suggestions. Fix: a unique index or an upsert. An unreadable image is retried every 10 minutes forever (no "failed" state).
- **Retraining path** from the platform's annotations (§5.3).
- **Replace MinIO** with a simpler, maintained storage (agreed with Prof. Frederic Andres; all storage goes through `src/lib/storage.ts`).
- **Pagination:** with 5K images the Data / Annotations pages load in ~3.5 s, so there is no server pagination. Measure again with the 20K dataset; paginate a page that goes over ~6–8 s.
- **Playground:** may be removed. Its upload validation refuses the original photos (< 2 MB, case-sensitive extension).
- **Headwork:** V0 has a "Use Headwork" toggle (Settings → Integrations) and a `HEADWORK` destination, but nothing behind them. Files from earlier interns about Headwork exist and were not reviewed.
- **Sub-category detection** (the model finding the areas by itself, e.g. a YOLO-type detector): not requested; only worth studying once F1-10 has produced annotated areas.
- Housekeeping: Node 18 (end of life) and secrets baked into the annotator's Docker image; `api/v1/categories` has no authentication (global catalogue, low severity).
- **Project members cannot be managed from the UI** (Matéo's TODO, item 6). *Settings → Users* only lists members: there is no way to invite, change a role or remove one, so new members are added with an `INSERT` into `ProjectMember`. The ABAC actions (`user:invite`, `user:edit`, `user:delete`) and the roles already exist; what is missing is the mutations, an invitation path for people without an account (magic link), and a guard so the last `ADMIN` cannot remove or demote themselves.
- **An ABAC denial shows as a 404** (Matéo's TODO, item 5). `fetchProjectBySlug` returns `null` when `project:read` is refused and the page calls `notFound()`, so a project you lack rights on looks like one that does not exist. It should show an explicit "access denied" screen.
- **Workflow engine gaps** (Matéo's TODO, P1). Not used by the crystal workflow (v1.3.0), but they limit new workflows: `over:` (loop over a collection) is accepted but not implemented; a `yes_no` step inside a loop can never be answered; a loop's own `storeAs` does not accumulate one entry per iteration; action and guard names share one flat namespace, so a nested step id can silently overwrite a top-level one; only 4 of the 9 task field types render (`select`, `slider`, `yes_no` and `area_select` leave Continue disabled).
- **Node-based workflow editor** (Matéo's TODO, item 8). Workflows are edited as YAML in *Settings → Annotations*; `FlowBuilder` (*Settings → Tasks*) is a static mock with no load or save. Recommended: keep YAML as the storage format and make the graph a two-way view over it, after closing the engine gaps above.

### Known limitations

- **Editing is sequential:** reopening an annotation replays every step; to change something early (the class of the first crystal) you go back step by step. No complaint so far; watch it, since Emoto Lab may edit every week.
- Workflow states `task` and `branch` are not recorded in the step log (the crystal YAML does not use them).

## 4. How the system works

**Parts.**

| Part | What it is | Where |
|---|---|---|
| Annotator | Next.js 14 web app (Prisma, MariaDB, NextAuth with sign-in links by email) | Repository root |
| ABAC server | Authorization: an inheritance service (OpenAPI on port 5004) + OPA with `policy.rego` + MySQL. **Must be up before the annotator**: the annotator fails closed, so an unreachable ABAC server looks like "permission denied" everywhere | `abac/` (Apache 2.0, from Zenodo record 18412324, plus the project's policy in `abac/opa/policy.rego`) |
| Object storage | MinIO (S3 API); every file goes through `src/lib/storage.ts` | Annotator's `docker-compose.yml` |
| Upload worker | `upload.py`: takes the pending zip uploads of type `zip-file`, extracts them and stores each image with its expert category | `examples/water_crystal_classification/02_upload/` |
| Inference worker | `inference.py`: classifies every stored image not yet classified by `MODEL_VERSION` | `examples/water_crystal_classification/03_inference/` |
| Large zips | Read **in the browser** and sent image by image (no worker involved) | Annotator |

**The path of an image:** upload (annotated zip with a label file `image_name;label` or the lab's Excel, images-only zip, single image or batch of up to 50) → stored as the original plus a ~1000 px preview → the inference worker adds the model's top 3 → an annotator draws the crystals in the Annotator.

**Annotations have three authors:**

- `EXPERT`: the category from the label file; source data, never edited.
- `ML`: the model's top 3 with confidence, one per model version; old ones are kept, the interface shows the newest.
- `USER`: the annotator's regions, classes, quality and sub-categories. This is the true label (§5.3).

**Classes** are imported from `classes.csv` (`code;name_en;name_ja`, 26 classes) in *Settings → Class types*. The English name is the stored value; translations are display only. Irregular crystals are classes `1.7` and `2.4` and their children; the Annotator offers only regular or only irregular classes depending on the expert's category.

**The annotation workflow** is a YAML file (`workflows/examples/water-crystal-annotation.yaml`, version 1.3.0) loaded in *Settings → Annotations*: draw a crystal, choose its class, its quality (regular crystals only), its sub-categories (irregular crystals), more crystals, and so on. Each save records the steps, so a saved annotation can be reopened and edited.

**History and votes.** Before a save replaces an annotation, the previous version is copied to `AnnotationRevision`. Each crystal carries a `crystalKey` that survives edits; quality votes (`QualityVote`) hang on it and are reset when the crystal's region or class changes.

**Roles.** `ADMIN` manages the project (settings, classes, workflow, members); `USER` (the experts) uploads, annotates and votes; `MACHINE` is the workers' API key.

### Running it

1. **Start the platform** from the repository root: `./start-local.sh --seed` the first time, `./start-local.sh` afterwards (`--prod` for production mode, `--no-dev` for the services only, `--down` to stop; volumes are kept). It starts ABAC first, then the annotator, and creates the missing `.env` files with local-development defaults. Needs Docker with Compose v2.24 or newer, Node 18.17 or newer, git and curl, and **the MinIO images loaded first** (§7). Sign in with your email: the link arrives in maildev.

   | Service | Address |
   |---|---|
   | Annotator | http://localhost:3000 |
   | ABAC service (OpenAPI) | http://localhost:5004/docs |
   | OPA health | http://localhost:8181/health |
   | maildev (sign-in links) | http://localhost:1080 |
   | MinIO console | http://localhost:9001 |
   | Annotator database (MariaDB) | localhost:3307 |
   | ABAC database (MySQL) | localhost:3306 |

2. **Configure the annotator** in `.env.local`. Variables: `DATABASE_URL`, `AUTH_SECRET`, `NEXTAUTH_URL`, `EMAIL_SERVER`, `EMAIL_FROM`, `ABAC_SERVER_URL`, `ABAC_SECRET`, `ABAC_CACHE_TTL`, `ABAC_CACHE_SIZE_LIMIT`, `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET` (`GITHUB_CLIENT_ID/SECRET` optional). Production mode also needs `AUTH_TRUST_HOST=true`.
3. **Create a project.** The *Getting started* guide walks through it: import `classes.csv`, load the workflow YAML, create an upload type named `zip-file`. `npm run seed` creates an example project and users.
4. **Create the workers' API key:** `npx tsx scripts/create-api-key.ts <projectId> <name>` (printed once).
5. **Start the workers** from `examples/water_crystal_classification/`, with a `.env` holding `PLATFORM_URL`, `PROJECT_ID`, `API_KEY`, `MODEL_VERSION`, `HF_TOKEN` (and optionally `MODEL_FILE`, `INFERENCE_MODEL_DIR`). Copy the model file (`.joblib`, §5) into `model/`. Then `docker compose up -d`, or with the CPU override on a machine without an NVIDIA GPU (§7). The workers serve one project at a time (§3, backlog).

More detail: *Installation and Setup Guide* and *OntoLearn AI Annotator — New workflow and architecture* (§9).

## 5. The model

### 5.1 What runs today

A frozen **DINOv3 ViT-L/16** backbone (`facebook/dinov3-vitl16-pretrain-lvd1689m`) turns each photo (resized to 448×672) into an embedding; a **linear probe** (scikit-learn: standard scaler + logistic regression, `C = 0.1`) maps it to the 26 classes. Result on the 5K EPP dataset (4,991 images, 5-fold stratified cross-validation, seed 42): **72.3 % top-1, 92.5 % top-3**. The previous InceptionResNetV2 reached ~67 % top-1 on a single split, so the two figures are not strictly comparable. An ensemble of ConvNeXt-Tiny and C-RADIOv4 was also tried (71.9 % top-1, 91.7 % top-3, macro-F1 0.472) and not chosen.

The inference worker (`examples/water_crystal_classification/03_inference/`) loads the `.joblib` bundle (probe + backbone id + input size + classes), refuses to start if a class of the model is not a class of the project, and stores the top 3 as an `ML` annotation with `MODEL_VERSION`. **Changing `MODEL_VERSION` classifies every image again** (old predictions are kept). It uses the GPU when there is one, else the CPU (several seconds per image).

### 5.2 How it was trained (reproducible)

The training code is in `examples/water_crystal_classification/04_training/` (scripts by Elliot Peracchia; its README has the full procedure). It needs the 5K dataset (not distributed: copyright) as `data/images/5K/` + `data/labels/5k_epp_dataset.csv` (`image_name;label`), and a Hugging Face account with access to the gated DINOv3 weights.

| Step | Script |
|---|---|
| Check images and labels | `check_data.py` |
| 1344×896 copies of the photos (one-time) | `make_cache.py` |
| DINOv3 embeddings of every photo | `embed_full.py` |
| 5-fold cross-validation | `evaluate_cv.py <embeddings>` |
| Per-class accuracy and confusions | `confusions.py <embeddings>` |
| Train the final probe on all images → `model/*.joblib` | `save_model.py` |

**The trained model is not in the repository or on Zenodo:** it is derived from a dataset under copyright, so the `.joblib` (~132 KB) is handed over between maintainers, or trained again with these scripts. A retrained model may not be identical: give it a new `MODEL_VERSION` (every image is classified again).

Because the backbone is frozen, retraining is cheap: only the probe is fitted (minutes); the expensive part is computing embeddings, which can be cached.

**Hugging Face token.** The DINOv3 weights are gated. Each person creates their own account, requests access on the model page, creates a *Read* token and sets `HF_TOKEN` for the worker (or `hf auth login` for the scripts). Never commit a token.

**Licence.** DINOv3 is under Meta's DINOv3 License, not an open-source licence such as MIT or Apache. Check it with Prof. Frederic Andres before any public or commercial use.

### 5.3 Retraining from the platform (proposed, not built)

The goal (Prof. Frederic Andres) is that annotating and re-classifying in the platform improves the model, so it depends less on the experts. Today the flow only goes one way (dataset → model → suggestions). The way back needs:

1. **Export** from the platform: images and their label in the same `image_name;label` format. The true label is the **annotator's** (`USER`). Open design question: the model classifies whole images but annotations are per crystal — for an image with several crystals, use the main crystal, leave it out, or train on crops (links to F1-10). Sub-categories found by annotators go back to the model with their **base class** (a Hexagon inside a 2.4 is a 1.2): the model keeps its 26 classes.
2. **Merge sources** with a priority rule: annotator labels first; labels validated externally (see the 20K plan, §6) where there is no annotation.
3. **Evaluate the same way** (macro-F1 and top-3 with the same folds) before publishing a new model and changing `MODEL_VERSION`.

Emoto Lab expects **continuous learning**: an annotator's correction of the model's category should eventually reach the model. The export above is the first step; doing it continuously (scheduled retrains, or an online update of the probe) is a later design. Not agreed trigger: retrain once the 5K images are annotated; responsible: the intern in charge. Quality votes are not used for training; they are metadata, and Prof. Frederic Andres wants to keep collecting more.

## 6. People and context

- **Emoto Lab** ( the users of the system; this is how to address them) researches/experts on water crystals. Its users are not technical, and the expert who annotates reads **Japanese only**. They ask for exact-class accuracy, because the goal is to replace the expert's judgment. They call the model "ML", not "AI". Visits are usually weekly, dates set at each visit: slides explaining what was built, and a live demo when time allows (rarely).
- **Prof. Frederic Andres** sets the direction. Several features are his proposals rather than Emoto Lab requests: **sub-categories** inside irregular crystals (part of the workflow before this internship; never studied with Emoto Lab), the **languages** (Japanese, French; Spanish planned) and **retraining from annotations**. For quality voting another professor suggested measuring agreement between experts with **Cohen's kappa**; voting stays majority-only for now.
- **Two ways the model should improve** (see §5.3):
  - **One-time retrain with the 20K dataset** (available, no expert categories): classify it with the best model, check that every image falls in one of the 26 classes, and send it to **HeadWork** (a crowdsourcing platform) to validate the model's classes. The result gives more irregular-crystal images for a new training.
  - **Continuous learning** (Emoto Lab's view): whatever images are in the system, when an annotator gives a category different from the model's, that correction should go back to the model.
- **Told to Emoto Lab:** area prediction is a future feature, researched first (it needs data); sub-categories get composed codes for display only (§3); annotated items can be edited every week (the history keeps every version); the system will be slower on their office laptop.

## 7. Rules and pitfalls

- **EXIF orientation.** Cameras store pixels as the sensor took them plus a tag saying "rotate when displaying". Browsers and the platform's previews apply it; **PIL (Python) ignores it.** 8 of the 5K photos carry such a tag: regions drawn in the Annotator are on the rotated image, so in Python the coordinates do not match. **Rule: any Python that uses regions calls `ImageOps.exif_transpose(...)` first.** Training and inference both ignore the tag today, consistently; if you add it to one, add it to both.
- **Migrations on a database with data: `npx prisma migrate deploy`, never `migrate dev`.** `migrate dev` can create migrations and, when the database history does not match the files (typical after merging branches that both add migrations), proposes a **reset that deletes all data**. `deploy` only applies pending migrations in order. Use `migrate dev` only to create a migration on a test database. (The repository README's install section uses `migrate dev`, which is fine on an empty database only.)
- **One worker of each kind per project** (inference and upload): stop the container before running a worker by hand (§3, backlog).
- **Upload type for zips named `zip-file`** (§3, backlog).
- **Local-development secrets.** `start-local.sh` writes plain-text defaults (`AUTH_SECRET`, the shared ABAC secret `SHARED_ABAC_SECRET`, database and MinIO passwords). They are not credentials to anything real, but generate real values (`openssl rand -base64 32`) for anything beyond a laptop. `ABAC_SECRET` (annotator) and `SECRET_KEY` (`abac/inheritance_service/.env`) must be the same string, or every check is refused.
- **ABAC compose project name.** `abac/docker-compose.yml` pins `name: abac_nii`, so the containers, images and the ABAC database volume keep the names they had before the repositories were merged. Do not remove it.
- **Type-check baseline:** `npx tsc --noEmit` reports **32** errors on `main` (pre-existing, in workflow tests). A change must not raise it. `npm test` must pass.
- **Workers' `docker-compose.yml` reserves an NVIDIA GPU** for `inference` and `playground`: on a machine without one these containers do not start. Use the CPU override: `docker compose -f docker-compose.yml -f docker-compose.cpu.yml up -d` (`docker-compose.cpu.yml` in the same folder; needs Docker Compose v2.24 or newer for `!reset`).
- **MinIO images.** MinIO stopped publishing images in October 2025 and its repository was archived in 2026; the two pinned images (`quay.io/minio/minio:RELEASE.2025-09-07T16-13-09Z`, `quay.io/minio/mc:RELEASE.2025-08-13T08-35-41Z`) can no longer be pulled. They are in the V1 Zenodo record as `minio-images.tar.gz`: on a new machine run `docker load -i minio-images.tar.gz` before the first `start-local.sh` (which stops with a clear message when they are missing). Replacing MinIO is in the backlog.
- **Disk:** the 5K originals take ~20 GB plus previews and Docker images; a second 5K project needs ~40 GB in total.
- **Japanese texts:** the texts written during this internship were sent for review by a native speaker in November 2026; no result had come back at handover. Apply the corrections when they arrive.

## 8. Deployment

There is **no production machine yet**. The current proposal is to run the system on an HPC with cloud storage. Production deployment was out of scope for this internship.

**Emoto Lab's office laptop** (Intel i3, 16 GB RAM, 400 GB SSD, no GPU): Emoto Lab asked to install the system there to try it with the 5K images, knowing it will be slower. The installation was postponed after the 2026-11-20 visit; Elliot Peracchia does it. The simplest installation path is proposed in `Backlog-Work-to-do/pending/emoto-lab-laptop-install.md`.

**Memory benchmark (November 2026).** Measured on a 16 GB laptop imitating Emoto Lab's: WSL limited to 4 processors (`.wslconfig`: `processors=4`) and left at its default memory (half of the RAM: 7.6 GiB), inference on the CPU through the override. Script: `scripts/bench_memory.py <label>` (samples `docker stats` and WSL memory every 5 s; prints peaks on Ctrl+C). Peak memory used in WSL (total minus available; includes the Next.js server, excludes the disk cache):

| Scenario | Peak used in WSL | Heaviest container |
|---|---|---|
| Idle, everything started | 2.3 GB | inference 1.1 GB (model loaded) |
| Browsing the 5K project (Dashboard, Data, Annotations, Annotator) | 3.2 GB | inference 1.3 GB, MinIO 0.45 GB |
| Uploading a zip of 250 originals from the browser | 2.1 GB | ABAC MySQL 0.4 GB |
| Inference of 250 images | 2.8 GB | inference 1.5 GB |
| Upload + inference + annotating (stopped early) | 3.1 GB | inference 1.35 GB |

Not measured: the browser (Chrome used ~530 MB during the 5K upload of F1-13, November 2026).

Conclusions:

- **Memory:** the worst peak was 3.2 GB of the 7.6 GB WSL gets by default, so the default WSL configuration is enough; no `.wslconfig` is needed on Emoto Lab's laptop.
- **Inference on CPU:** ~3.9 s per image with 4 threads (250 images in ~16 min), using about 1.7 cores on average. The 5K images would take ~5.5 h on the test laptop and an estimated **7–11 h on an i3** (estimate, not measured). Upload the images and leave the inference running overnight; the interface is slow while it runs.
- **Disk** is the real limit: the 5K originals take ~20 GB plus previews and Docker images. One 5K project fits in 400 GB; keep an eye on it before adding the 20K (~80 GB).
- **Installation notes:** use the CPU override (the default compose file reserves an NVIDIA GPU and the containers would not start); do not start `playground` (not used); the inference worker needs a Hugging Face token the first time, to download the DINOv3 weights (~1.2 GB). 

## 9. Where things are

**In the repository** (`ontolearn-annotator`):

| Path | What |
|---|---|
| `src/`, `scripts/`, `workflows/` | The annotator; scripts include `create-api-key.ts`, `split_5k.py` (demo zips), `bench_memory.py`, and the seed scripts `seed-f1-08-history.ts`, `seed-quality-votes.ts` |
| `abac/` | The ABAC server and its policy (`abac/opa/policy.rego`) |
| `examples/water_crystal_classification/` | `02_upload/` and `03_inference/` (workers), `04_training/` (DINOv3), `01_playground/` (V0, see the backlog), `datasets/epp_dataset/classes.csv` (the class list) |
| `start-local.sh`, `.env.example` | Start the whole stack; the annotator's variables |
| `Backlog-Work-to-do/` | What is left, with Matéo Guezennec's V0 `TODO.md` annotated |
| `HANDOVER.md` | This document |

**In the V1 Zenodo record:** the repository at the V1 tag, this handover as PDF, `minio-images.tar.gz` (§7), the closed tickets (*New Workflow*, *Client Feedback 1* and the other closed tickets), the database diagram, and the documents written during the internship: *OntoLearn Annotator — Installation and Setup Guide*, *OntoLearn AI Annotator — New workflow and architecture*, *DINOv3 Evaluation for the OntoLearn Classification Training*, *Upload Pipeline Storage*, *Project Diagnostic*, and the evidence documents.

**Not distributed (copyright):** the 5K and 20K datasets, anything computed from them (embeddings) and the trained model (§5.2). They are handed over between maintainers.

## 10. Contact

The author is available again from 2026-11-28, through Prof. Frederic Andres. Contact with Emoto Lab also goes through Prof. Frederic Andres.
