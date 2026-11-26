# TICKET F1-11 — End-to-end test and evidence update

| | |
|---|---|
| **Status** | Open, not run yet (as of 2026-11-26). Every ticket it depends on is closed. |
| **Created** | 2026-10-26 |
| **Owner** | Next maintainer (Elliot Peracchia after 2026-11-20) |
| **Complexity** | 2 of 5 |
| **Depends on** | F1-01 … F1-09; the model chosen in ticket 09 (DINOv3, integrated in the inference worker on 2026-11-10/11). |
| **Migration** | No. |

---

## 0. How to pick this up

The closed tickets of *New Workflow* and *Client Feedback 1* (including *New Workflow* ticket 10) are in the V1 release on Zenodo, not in this folder. Ticket 10 was **never run** (the 2026-10-23 demo was done live), so this ticket **replaces it**: one run from scratch that covers every check of ticket 10 plus the new ones, in Japanese (decision 18).

---

## 1. Scope

A full run on a clean dev database, the way Emoto Lab will use the system:

1. Clean start: all stored data deleted (DB and storage), migrations applied, `classes.csv` imported (with `name_ja`), YAML v1.3.0 loaded in *Settings → Annotations*, accounts: one `ADMIN`, three `USER` (one set to Japanese, acting as Emoto Lab's expert).
2. Upload: an annotated zip of **original** images (not `5K_0_resized`), a 50-image batch with categories, a single image.
3. Workers: upload worker and inference worker (new model version); every image gets its ML suggestion.
4. Annotate in Japanese with zoom: regular, Singular Irregular refined, Multiple Irregulars with sub-categories; quality on the regular crystals only (decision 26).
5. Edit twice (quality only; class change) → history and comparison.
6. Vote with the three `USER` accounts, including a tie; check the reset after a class change.
7. Tables, Dashboard, preview modal, download: values consistent with the database.

---

## 2. Checks

| Area | Check |
|---|---|
| Images | Stored originals and previews; dimensions; Annotator sharpness; regions aligned after reopen. |
| Upload | 50 images in groups with progress; failures retried; zip labels applied. |
| Model | New model version on every new image; top-3 stored; evaluation numbers from ticket 09 recorded. |
| Japanese | No English on any screen for the Japanese account (screenshots); stored values identical to an English run. |
| History | Revision count, users and dates; comparison flags exactly the changes made. |
| Votes | Tally, tie, ADMIN cannot vote, reset rules. |
| Performance | Open Annotator, Annotations page and Dashboard with the full set: times recorded and compared with the numbers of F1-01. |
| Quality gates | `npm test` passes; `npx tsc --noEmit` at **32** (baseline on `main` since 2026-11-10). |

---

## 3. Evidence

One evidence document for **all the *New Workflow* and Client Feedback 1 tickets** (decision 18), in the same format as *Upload Pipeline Storage — OntoLearn Annotator* (in the V1 release) (as decided for *New Workflow*): per ticket, what changed, before/after screenshots and counts collected during each ticket's verification, and the results of §2.

---

## 4. Acceptance criteria

- [ ] Every row of §2 passed or has a written, accepted exception.
- [ ] Problems found are fixed or ticketed.
- [ ] Evidence document written; demo data set ready for the next Emoto Lab visit.
