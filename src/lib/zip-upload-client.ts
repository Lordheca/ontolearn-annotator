// Browser side of TICKET-F1-13: read a zip locally and send its images to the
// zip-upload routes (start / files / finish), one group at a time.
// Only reads the central directory up front; each entry is extracted when its group is sent.

import { BlobReader, BlobWriter, ZipReader, type Entry } from "@zip.js/zip.js";
import { baseName, labelFileToSend, zipLayout } from "@/lib/zip-entries";
import type { StatusInfo, StoredProblem } from "@/lib/source-problems";

/** Same value as ZIP_GROUP_SIZE in src/lib/zip-upload.ts (server module: copied, not imported). */
export const ZIP_GROUP_SIZE = 10;

// ---------- Types of the route contract (ticket §11) ----------

/** Problem as the server stores it (F1-14). StoredProblem, not SourceProblem: a newer server may send a code this version does not know. */
export type ZipProblem = StoredProblem;

export type ZipStartResult = {
    sourceId: string;
    resumed: boolean;
    startedAt: string;
    imageCount: number;
    expertCodeByName: Record<string, string>;
    problems: ZipProblem[];
    storedEntries: string[];
    reportedEntries: string[];
};

export type ZipFileStatus =
    | "STORED"
    | "ALREADY_STORED"
    | "UNKNOWN_CODE"
    | "DUPLICATE"
    | "ARCHIVED"
    | "DUPLICATE_IN_ZIP"
    | "UNREADABLE"
    | "REFUSED";

// archivedId: only with ARCHIVED, the archived image to offer to restore.
export type ZipFileResult = { entry: string; status: ZipFileStatus; problem?: ZipProblem; archivedId?: string };

export type ZipFinishResult = { imagesStored: number; statusInfo: StatusInfo };

// ---------- Errors ----------

/** Error from a zip-upload route. Switch on `code`, never on `message`. */
export class ZipUploadError extends Error {
    status: number;
    code: string;
    body: Record<string, unknown>;

    constructor(status: number, code: string, message: string, body: Record<string, unknown> = {}) {
        super(message);
        this.status = status;
        this.code = code;
        this.body = body;
    }

    /** Network error (status 0) or 5xx: the group can be retried. */
    get retryable(): boolean {
        return this.status === 0 || this.status >= 500;
    }
}

async function postForm<T>(url: string, body?: FormData): Promise<T> {
    let response: Response;
    try {
        response = await fetch(url, { method: "POST", body });
    } catch (cause) {
        throw new ZipUploadError(0, "NETWORK", String(cause));
    }
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new ZipUploadError(response.status, json.code ?? "UNKNOWN", json.error ?? response.statusText, json);
    }
    return json as T;
}

// ---------- Reading the zip ----------

export type OpenedZip = {
    /** Every entry name, folders and __MACOSX included (what the start route wants). */
    names: string[];
    byName: Map<string, Entry>;
    close: () => Promise<void>;
};

/** Reads only the central directory: fast and light even for a 20 GB zip (Zip64 supported). */
export async function openZip(file: File): Promise<OpenedZip> {
    const reader = new ZipReader(new BlobReader(file));
    const entries = await reader.getEntries();
    return {
        names: entries.map((entry) => entry.filename),
        byName: new Map(entries.map((entry) => [entry.filename, entry])),
        close: async () => {
            await reader.close();
        },
    };
}

/** Extracts one entry to a Blob (only when it is about to be sent). */
export async function readEntry(zip: OpenedZip, name: string): Promise<Blob> {
    const entry = zip.byName.get(name);
    if (!entry || entry.directory || !entry.getData) {
        throw new Error(`Zip entry not found: ${name}`);
    }
    return entry.getData(new BlobWriter());
}

/** Image entries to send, in zip order; on resume, without the ones the server already has. */
export function imagesToSend(zip: OpenedZip, start: ZipStartResult): string[] {
    const images = zipLayout(zip.names).images;
    if (!start.resumed) return images;
    const done = new Set([...start.storedEntries, ...start.reportedEntries]);
    return images.filter((name) => !done.has(name));
}

// ---------- The three routes ----------

export async function startZipUpload(
    slug: string,
    sourceTypeId: string,
    file: File,
    zip: OpenedZip,
): Promise<ZipStartResult> {
    const form = new FormData();
    form.append("sourceTypeId", sourceTypeId);
    form.append("zipName", file.name);
    form.append("zipSize", String(file.size));
    form.append("entries", JSON.stringify(zip.names));

    const labelName = labelFileToSend(zip.names);
    if (labelName) {
        form.append("labelFile", await readEntry(zip, labelName), baseName(labelName));
        form.append("labelFileName", labelName);
    }
    return postForm<ZipStartResult>(`/api/projects/${slug}/zip-uploads`, form);
}

/** Sends one group (≤ ZIP_GROUP_SIZE). The blobs live only inside this call, so memory stays flat. */
export async function sendZipGroup(
    slug: string,
    sourceId: string,
    zip: OpenedZip,
    names: string[],
    expertCodeByName: Record<string, string>,
): Promise<ZipFileResult[]> {
    const form = new FormData();
    const meta: Array<{ entry: string; expertCode: string | null }> = [];
    for (const name of names) {
        form.append("file", await readEntry(zip, name), baseName(name));
        meta.push({ entry: name, expertCode: expertCodeByName[name] ?? null });
    }
    form.append("meta", JSON.stringify(meta));
    const { results } = await postForm<{ results: ZipFileResult[] }>(
        `/api/projects/${slug}/zip-uploads/${sourceId}/files`,
        form,
    );
    return results;
}

export async function finishZipUpload(slug: string, sourceId: string): Promise<ZipFinishResult> {
    return postForm<ZipFinishResult>(`/api/projects/${slug}/zip-uploads/${sourceId}/finish`);
}