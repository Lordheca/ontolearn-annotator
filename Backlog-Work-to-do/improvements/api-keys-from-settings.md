# TICKET — Create and revoke project API keys from Settings → Integrations

| | |
|---|---|
| **Status** | Open, not scheduled (as of 2026-11-26). Part of `workers-any-project.md`. |
| **Created** | 2026-10-22 |
| **Owner** | To assign |
| **Repo** | `ontolearn-annotator` (HEAD at creation: `6a34cb7`) |
| **Complexity** | 2 of 5 (about 2–3 hours, verification included) |
| **Depends on** | Nothing. No migration: the `ApiKey` model already exists. |
| **Related** | `scripts/create-api-key.ts` (what this replaces for day-to-day use), `TICKET-upload-worker-docker.md` (the workers' `.env` that receives the key). |

---

## 1. Problem

The workers (`upload.py`, `inference.py`, `playground.py`) authenticate with a project API key. Today a key can only be created from a terminal in WSL:

```bash
npx tsx scripts/create-api-key.ts <projectId> <name>
```

Every new project (and every reset of the test data) needs that step, and nobody can see or revoke the existing keys without Prisma Studio. Settings → Integrations already shows the project id that goes in the same `.env`; the key should be managed there too.

## 2. Current behaviour that matters

- `ApiKey`: `id`, `name`, `hashedKey` (SHA-256 of the plaintext, unique), `projectId`, `createdAt`, `lastUsedAt`, `revokedAt`. Only the hash is stored.
- `resolveApiKey` (`src/lib/abac-client.ts`) rejects a key that is revoked (`revokedAt` set) or belongs to another project, and updates `lastUsedAt` on every use.
- The script generates `randomBytes(32).toString("hex")` and prints the plaintext once.
- `IntegrationApi` (`src/app/_components/settings/integration-api.tsx`) shows the project id with a Copy button; `integrations/page.tsx` computes `readOnly` from `settings:write`.

## 3. Scope

**In:**

- A section **API keys** under the project id in Settings → Integrations:
  - a list of the project's keys: name, created, last used, status (active / revoked);
  - **Create key**: asks for a name, shows the plaintext **once** in a dialog with a Copy button and the warning that it will not be shown again;
  - **Revoke** on each active key, with a confirmation.
- Server actions (or route handlers) for list / create / revoke, all requiring `settings:write`. Listing requires `settings:read`. Never return `hashedKey`.
- Shared key generation in `src/lib/api-keys.ts`, used by both the UI and `scripts/create-api-key.ts` (one place that decides the format and the hash).
- Texts in en / fr / ja, in plain words (end users are not technical): for example "Key for the workers that upload and classify images".

**Out:**

- Deleting keys (revoking is enough and keeps the history).
- Key expiry, scopes or roles other than `MACHINE`.
- Writing the key into the workers' `.env` automatically.

## 4. Decisions (proposed, to confirm)

| # | Question | Proposal |
|---|---|---|
| 1 | Who can create and revoke | Whoever has `settings:write` on the project (same rule as the rest of Settings). |
| 2 | Show the plaintext again later? | **No.** Shown once; a lost key is revoked and replaced. |
| 3 | Revoked keys in the list | Shown, greyed out, with the revocation date. |
| 4 | Default name | Empty, required, max 50 characters (for example `workers`, `inference-gpu-2`). |

## 5. Acceptance criteria

- [ ] A user with `settings:write` creates a key; the plaintext appears once; after closing the dialog only the name and dates are visible.
- [ ] The new key works in the workers' `.env` (`docker compose up -d --force-recreate upload inference`): a zip is processed and classified.
- [ ] Revoking the key makes the workers get 401 on their next poll.
- [ ] `lastUsedAt` updates in the list while the workers run.
- [ ] A user without `settings:write` sees the list (if `settings:read`) but no Create / Revoke buttons; calling the actions directly is refused.
- [ ] `scripts/create-api-key.ts` still works and uses the shared helper.
- [ ] `npx tsc --noEmit` still at the baseline (32 on `main` since 2026-11-10); `npm test` green; new unit test for the helper (format, hash).

## 6. Closing notes

_To fill in when the ticket is closed._
