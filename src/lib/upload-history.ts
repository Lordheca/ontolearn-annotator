// Upload history (F1-24): one row per upload, and the CSV of its images.
// Pure functions only, so the browser can build the CSV in the viewer's time zone.

export type UploadSourceRow = {
    id: string;
    uploadedAt: Date;
    uploadBatchId: string | null;
    uploaderName: string | null;
    imageCount: number;
};

export type UploadEntry = {
    /** "batch:<uploadBatchId>" for a batch, "source:<sourceId>" for a zip or single image. */
    key: string;
    uploadedAt: Date;
    uploader: string | null;
    imageCount: number;
};

/** One row per upload: Sources of the same batch are merged; uploads with no image are left out. */
export function groupUploads(sources: UploadSourceRow[]): UploadEntry[] {
    const byKey = new Map<string, UploadEntry>();
    for (const s of sources) {
        if (s.imageCount === 0) continue;
        const key = s.uploadBatchId ? `batch:${s.uploadBatchId}` : `source:${s.id}`;
        const entry = byKey.get(key);
        if (!entry) {
            byKey.set(key, { key, uploadedAt: s.uploadedAt, uploader: s.uploaderName, imageCount: s.imageCount });
        } else {
            entry.imageCount += s.imageCount;
            if (s.uploadedAt < entry.uploadedAt) entry.uploadedAt = s.uploadedAt;
        }
    }
    return Array.from(byKey.values()).sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
}

export function parseUploadKey(key: string): { uploadBatchId: string } | { sourceId: string } | null {
    const [kind, value] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    if (!value || key.indexOf(":") < 0) return null;
    if (kind === "batch") return { uploadBatchId: value };
    if (kind === "source") return { sourceId: value };
    return null;
}

export type UploadCsvRow = {
    name: string;
    /** ISO string; formatted by the caller (viewer's time zone). */
    uploadedAt: string;
    mlSuggestion: string;
    /** Top-1 confidence, 0 to 1; null when the image has no ML suggestion yet. */
    mlConfidence: number | null;
    currentCategory: string;
};

function csvField(value: string): string {
    return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** CSV with a UTF-8 BOM (so Excel reads accents and Japanese) and CRLF line ends. */
export function toCsv(
    headers: string[],
    rows: UploadCsvRow[],
    formatTime: (iso: string) => string
): string {
    const lines = [headers.map(csvField).join(",")];
    for (const r of rows) {
        lines.push([
            r.name,
            formatTime(r.uploadedAt),
            r.mlSuggestion,
            r.mlConfidence === null ? "" : `${Math.round(r.mlConfidence * 100)}%`,
            r.currentCategory,
        ].map(csvField).join(","));
    }
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
