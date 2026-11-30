# Detect zip uploads by file extension, not by the upload type's name

| | |
|---|---|
| **Status** | Open, not scheduled. The form part is done (`1b89baf`); the worker and the server check are left. |
| **Created** | 2026-10-08 (summarised 2026-11-26) |
| **Size** | Small (2 of 5). No migration. |

## Problem

`upload.py` only processes a Source whose upload type is named exactly `zip-file`:

```python
if source["type"]["name"] != "zip-file":
    continue
```

Any other name (`Zip`, `Annotated images`…) leaves the Source `PENDING` forever, with no message. Nothing on screen says the name must be `zip-file`, and projects are set up by non-technical people. **Until this is fixed, the zip upload type must be named `zip-file` in every project.**

Done already (`1b89baf`): the upload form accepts one `.zip` on its own (decided by extension) and refuses a zip mixed with images or two zips (`batchZipAlone`, in en/fr/ja).

## What is left

1. A shared rule `isZipFileName(name)` (extension `zip`, case-insensitive) in `src/lib/upload-limits.ts`, used by the form instead of its inline `.endsWith(".zip")`. `upload.py` keeps its own copy of the rule.
2. `createData` checks on the server that a single-file upload is an image or a `.zip`; anything else (PDF, Excel…) is refused instead of staying `PENDING` forever (decision to confirm).
3. `GET /api/v1/projects/[projectId]/sources` includes each field's definition, so `upload.py` processes any `PENDING` Source whose `FILE` field ends in `.zip`, whatever the type is called, and downloads that field (not `fields[0]`). The `zipfile.is_zipfile` check stays.
4. Remove every mention that the type must be called `zip-file` (READMEs, handover).

Existing types named `zip-file` keep working; nothing to migrate.

## Done when

- A `.zip` uploaded with a type **not** named `zip-file` is processed, with its expert categories; and still with one named `zip-file`.
- A zip with images, two zips or a PDF are refused with a clear message.
- A file named `.zip` that is not a zip ends `FAILED` with "The file is not a zip file".
- `npx tsc --noEmit` stays at the baseline (32); `npm test` passes.

## Files to read first

`src/app/_components/data/upload-form.tsx`, `src/lib/upload-limits.ts`, `src/actions/data.ts` (`createData`), `src/app/api/v1/projects/[projectId]/sources/route.ts`, `examples/water_crystal_classification/02_upload/upload.py`.
