# Inference: guarantee one prediction per image and model version

| | |
|---|---|
| **Status** | Open, not scheduled. |
| **Size** | Small. One migration (unique index). |

## Problem

`POST …/predictions` saves the model's top 3 as an `ML` annotation after checking "does one exist for this image and model version? if not, create" (`createMlAnnotation` in `src/lib/annotations.ts`). There is no unique index, so **two inference workers on the same project** (for example the container and one started by hand) can both see an image as unclassified and save **duplicate** suggestions. Today the rule is "one worker per project", written in the handover but not enforced. The same applies to the upload worker: stop the container before running it by hand.

Second issue: an image the worker cannot read is retried every 10 minutes forever; there is no "failed" state.

## Directions

- A unique index on `(dataFileId, author = ML, modelVersion)` (or an upsert), so a second save is a no-op instead of a duplicate. Check existing data for duplicates before adding it.
- A failure counter or a `FAILED` state for unreadable images, shown somewhere a user can see.

## Done when

- Two inference workers on the same project produce exactly one `ML` annotation per image and model version.
- An unreadable image stops being retried after a set number of attempts and is reported.
