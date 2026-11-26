# Backlog — work to do after OntolearnAI Annotator V1

**Snapshot at the V1 handover (2026-11-26).** Active work is tracked by the current maintainer on Trello; the next handover updates this folder. Read the V1 handover first (`HANDOVER.md`): it explains the system, the people involved and the rules referred to here.

The closed tickets of V1 (*New Workflow*, *Client Feedback 1*) are in the V1 release on Zenodo, as the record of how V1 was built. This folder only holds what is left.

## How the items are written

- `pending/`: work that was agreed or started. F1-10 and F1-11 keep the full ticket format of V1 (background, decisions with reasons, steps, acceptance criteria, how to verify).
- `improvements/`: known gaps. Short format: problem, what is known, decisions to take, done when. Whoever picks one takes the decisions.
- `ideas/`: not requested yet.
- `MATEO-TODO-2026-09.md`: the backlog inherited from V0 (Matéo Guezennec, September 2026), kept as written, with a V1 status note under each item.

Quality gates for any change: `npx tsc --noEmit` stays at the baseline (**32** errors on `main`, pre-existing); `npm test` passes. On a database with data, apply migrations with `npx prisma migrate deploy`, never `migrate dev`.

## Index

| Item | Where | Priority | Size | Origin |
|---|---|---|---|---|
| End-to-end test from scratch + single evidence document | `pending/F1-11-end-to-end-test.md` | High | Small | V1 plan |

| Model prediction on an area drawn inside a crystal (research) | `pending/F1-10-subcategory-prediction-research.md` | Medium | Research | Emoto Lab + Prof. Andres, 2026-11-20 |

| Composed codes for sub-categories (`2.4` + `1.2`) | `pending/subcategory-composed-codes.md` | Medium | Medium | Emoto Lab + Prof. Andres, 2026-11-20 |

| Install V1 on Emoto Lab's office laptop | `pending/emoto-lab-laptop-install.md` | High | Medium | Emoto Lab |

| Workers serve any project without editing `.env` | `improvements/workers-any-project.md` (+ `api-keys-from-settings.md`) | Medium | Medium | V1 |

| Detect zip uploads by extension (`zip-file` name rule) | `improvements/zip-detection-by-extension.md` | Medium | Small | V1 |

| One prediction per image and model version; failed images | `improvements/inference-unique-predictions.md` | Low | Small | V1 |

| Retrain the model from the platform's annotations (+ 20K / HeadWork) | `improvements/retraining-from-annotations.md` | Medium | Large | Prof. Andres, Emoto Lab |

| Replace MinIO (no longer maintained; images kept on Zenodo) | `improvements/replace-minio.md` | Medium | Medium | Prof. Andres |

| V0 features (Playground, Tasks, Viewer, FlowBuilder, Headwork): ask, then decide | `improvements/v0-features-ask-first.md` | Low | Small | V1 cleanup |

| Workflow engine gaps (`over:`, loop `storeAs`, `yes_no` in loops, flat names, field types) | `MATEO-TODO-2026-09.md`, P1 | Low | Medium | V0 |

| Deployment (Node 18, secrets in the image, CI, TLS) | `MATEO-TODO-2026-09.md`, item 4 | Medium | Medium | V0 |

| An ABAC denial shows as a 404 | `MATEO-TODO-2026-09.md`, item 5 | Low | Small | V0 |

| Manage project members from the interface | `MATEO-TODO-2026-09.md`, item 6 | Medium | Medium | V0 |

| Node-based workflow editor | `MATEO-TODO-2026-09.md`, item 8 | Low | Large | V0 |

| `api/v1/categories` without authentication | `MATEO-TODO-2026-09.md`, item 1 | Low | Small | V0 |

| Ideas: pagination at 20K, sub-category detection, Cohen's kappa, jump to any step, hide suggestions, Spanish UI | `ideas/ideas.md` | — | — | various |

## Small tasks without a ticket

- **Japanese review:** the Japanese texts written during V1 were sent for review by a native speaker in November 2026; no result had come back at handover. Apply the corrections when they arrive.
