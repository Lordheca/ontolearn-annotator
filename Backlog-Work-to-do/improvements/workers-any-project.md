# Workers serve any project without editing `.env`

| | |
|---|---|
| **Status** | Open, not scheduled. |
| **Size** | Medium. |
| **Related** | `api-keys-from-settings.md` (part of this), `inference-unique-predictions.md`. |

## Problem

The upload and inference workers read one `PROJECT_ID` and one `API_KEY` from `examples/water_crystal_classification/.env`. Using them with another project means editing that file by hand and restarting the containers, and the API key can only be created from a terminal (`scripts/create-api-key.ts`). Emoto Lab's users cannot do either.

## Directions to compare

- **One worker for all projects:** a machine credential not tied to a project, and the worker loops over every project that has pending work. Needs an ABAC rule for a cross-project machine role.
- **One worker per project, managed from the platform:** API keys created in *Settings → Integrations* (`api-keys-from-settings.md`) and a way to start a worker for a project without editing files.

## Done when

- Two projects get their zips processed and their images classified with no `.env` edit.
- A non-technical user can set up a new project from the interface alone.
