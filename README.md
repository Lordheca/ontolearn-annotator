# OntolearnAI Annotator

A web platform to store water-crystal photos, get a class suggestion from a machine-learning model, and let experts annotate them: draw each crystal, choose its class, its quality and its sub-categories. Built for the water-crystal research of Emoto Lab (Emoto Peace Project, Office Masaru Emoto, Tokyo), with Prof. Frederic Andres (NII).

**This is V1** (November 2026). V0 was the platform as received in September 2026; V1 adds:

- **One path for every image:** upload (annotated zip, images-only zip, single image or batch of up to 50; large zips are read in the browser and sent image by image) → storage with the expert's category → the model's top 3 → manual annotation.
- **26 hierarchical classes** from Emoto Lab's legend, with Japanese names; classes filtered by the expert's category.
- **ML suggestions** from a DINOv3 model (72.3 % top-1, 92.5 % top-3 in 5-fold cross-validation), run by an inference worker.
- **Annotator:** zoom and pan, one-click suggestions, live regions, reopen and edit, back and stop.
- **History** of every annotation (versions viewable and comparable) and **quality voting** by the experts.
- **Japanese, English and French** interface; *Getting started* guide; archive and delete images.
- **Security and storage:** every route behind authentication and ABAC; files in object storage, served through an access check.

**Read [`HANDOVER.md`](HANDOVER.md) first:** what the system is, how it works, how to run it, the rules to follow, and what is left (`Backlog-Work-to-do/`).

## Quick start

Requirements: Docker with Compose v2.24 or newer, Node 18.17 or newer, git and curl. The MinIO images can no longer be pulled: load them first from the V1 Zenodo record (`docker load -i minio-images.tar.gz`).

```bash
git clone <this repository>
cd ontolearn-annotator
./start-local.sh --seed     # first run: starts the ABAC server, then the annotator, and seeds the database
./start-local.sh            # afterwards
```

Then open http://localhost:3000 and sign in with your email; the sign-in link arrives in maildev (http://localhost:1080). The upload and inference workers are started separately: see `examples/water_crystal_classification/README.md` and the handover, section 4.

## Repository

| Path | What |
|---|---|
| `src/` | The annotator (Next.js 14, Prisma, MariaDB, NextAuth) |
| `abac/` | The authorization server (ABAC: inheritance service + OPA + MySQL) and the project's policy |
| `examples/water_crystal_classification/` | Upload and inference workers, DINOv3 training scripts (`04_training/`), the class list |
| `workflows/` | Annotation workflows (YAML) |
| `scripts/` | Maintenance and seed scripts |
| `Backlog-Work-to-do/` | Work left after V1 |

## Authors

- V0: [Mathis Boultoureau](https://github.com/mboultoureau) (original platform), Matéo Guezennec (handover, September 2026).
- V1: Miguel Angel Hernandez Camacho and Elliot Peracchia (NII internship, September–November 2026), supervised by Prof. Frederic Andres.

## License

Source code: [Apache 2.0](LICENSE). The ABAC server in `abac/` keeps its own Apache 2.0 license.
Documents published with the V1 release on Zenodo: CC BY 4.0.
The water-crystal datasets and the trained model are not included (copyright).