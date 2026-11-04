// Which entries of a zip are images, which one is the label file, and which are skipped
// (TICKET-F1-13). Same rules as upload.py (list_files, label_root, split_label_files), so a
// zip gives the same result through the upload worker and through the browser.
//
// Pure and without imports: the browser uses it to choose the label file it sends to the
// server, and the server uses it again on the entry names to build the problems.
// Entry names are the zip's own names ("folder/a.jpg", "/" as separator).

/**
 * Image extensions inside a zip: upload.py's IMAGE_EXTENSIONS. Narrower than
 * upload-limits.ts on purpose (no svg / dzi): in a zip those are reported as NOT_IMAGE.
 */
export const ZIP_IMAGE_EXTENSIONS: readonly string[] = [
    ".jpg",
    ".jpeg",
    ".png",
    ".gif",
    ".bmp",
    ".webp",
    ".tiff",
];

/** Label file of an annotated zip (ticket 3). */
export const LABEL_EXTENSIONS: readonly string[] = [".csv", ".xlsx"];

/** Last part of an entry name (Python's os.path.basename). */
export function baseName(name: string): string {
    return name.slice(name.lastIndexOf("/") + 1);
}

/** Folder part of an entry name, "" at the root (Python's os.path.dirname). */
export function dirName(name: string): string {
    const slash = name.lastIndexOf("/");
    if (slash < 0) return "";
    return name.slice(0, slash).replace(/\/+$/, "");
}

/**
 * Lower-case extension with its dot, "" if none (Python's os.path.splitext). Leading dots
 * belong to the name: ".hidden" has no extension.
 */
export function extensionOf(name: string): string {
    const file = baseName(name);
    let start = 0;
    while (file[start] === ".") start++;
    const dot = file.lastIndexOf(".");
    return dot > start ? file.slice(dot).toLowerCase() : "";
}

/**
 * Entries ignored silently, as upload.py does: folder entries, anything under a __MACOSX
 * folder (macOS metadata), hidden files (.DS_Store, ._*) and Excel lock files (~$*).
 */
export function isIgnoredEntry(name: string): boolean {
    if (name.endsWith("/")) return true;
    const parts = name.split("/");
    const file = parts[parts.length - 1] ?? "";
    if (parts.slice(0, -1).includes("__MACOSX")) return true;
    return file.startsWith(".") || file.startsWith("~$");
}

/** Split file entries into images and skipped files (upload.py's list_files). Zip order is kept. */
export function classifyEntries(names: readonly string[]): { images: string[]; skipped: string[] } {
    const images: string[] = [];
    const skipped: string[] = [];
    for (const name of names) {
        if (isIgnoredEntry(name)) continue;
        if (ZIP_IMAGE_EXTENSIONS.includes(extensionOf(name))) images.push(name);
        else skipped.push(name);
    }
    return { images, skipped };
}

/**
 * The folder that counts as the zip root when looking for the label file (upload.py's
 * label_root). Compressing a folder (Windows "Compress to ZIP", macOS "Compress") leaves
 * that folder as the only entry at the root; its contents then count as the root.
 */
export function labelRoot(names: readonly string[]): string {
    const tops = new Set(names.map((name) => name.split("/")[0]));
    if (tops.size === 1 && names.every((name) => name.includes("/"))) {
        return Array.from(tops)[0] ?? "";
    }
    return "";
}

/** Label file candidates (at the root, see labelRoot) and the other skipped files. */
export function splitLabelFiles(
    skipped: readonly string[],
    root = "",
): { candidates: string[]; others: string[] } {
    const candidates = skipped.filter(
        (name) => dirName(name) === root && LABEL_EXTENSIONS.includes(extensionOf(name)),
    );
    const others = skipped.filter((name) => !candidates.includes(name));
    return { candidates, others };
}

export type ZipLayout = {
    /** Image entries, in zip order. */
    images: string[];
    /** Files that are neither images nor a label file candidate: reported as NOT_IMAGE. */
    others: string[];
    /** Label file candidates. Exactly one is read; several are reported (LABEL_FILE_MULTIPLE). */
    labelFiles: string[];
};

/** Everything upload.py decides from the names alone, before reading any file. */
export function zipLayout(names: readonly string[]): ZipLayout {
    const { images, skipped } = classifyEntries(names);
    const root = labelRoot([...images, ...skipped]);
    const { candidates, others } = splitLabelFiles(skipped, root);
    return { images, others, labelFiles: candidates };
}

/** The label file the browser must send with the zip: the only candidate, or none. */
export function labelFileToSend(names: readonly string[]): string | null {
    const { labelFiles } = zipLayout(names);
    return labelFiles.length === 1 ? labelFiles[0]! : null;
}