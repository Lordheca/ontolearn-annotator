import ExcelJS from "exceljs";
import { capProblems, type SourceProblem } from "./source-problems";
import { baseName, extensionOf, zipLayout } from "./zip-entries";

// Label file of an annotated zip, read on the server (TICKET-F1-13, decision 22).
//
// TypeScript port of upload.py (normalize_code, read_csv_rows, read_xlsx_rows,
// parse_label_rows, match_labels and the label part of process_source). Both must give
// the same result on the same file: when one changes, change the other and run the
// reference check in __tests__/zip-labels.test.ts.
//
// Server only (exceljs). The browser uses zip-entries.ts.

/** Header of the image-name column: ticket 3's image_name, or the client's Img_name. */
export const NAME_HEADERS: readonly string[] = ["image_name", "img_name"];
export const LABEL_HEADERS: readonly string[] = ["label"];

// Python's str(e)[:500] for unreadable label files.
const MAX_DETAIL = 500;

/** A cell as openpyxl gives it with data_only=True, or a CSV field. */
export type Cell = string | number | boolean | Date | null;

export type LabelEntry = { name: string; code: string };

/** Python's str() of a cell, for the few types a sheet can hold. */
function cellText(value: Exclude<Cell, null>): string {
    if (typeof value === "string") return value;
    if (typeof value === "boolean") return value ? "True" : "False";
    if (value instanceof Date) return value.toISOString().slice(0, 19).replace("T", " ");
    return String(value); // numbers: 3 (Python 3.0 -> int 3) and 1.7 print the same
}

/**
 * Turn a raw class code into its canonical text (upload.py's normalize_code, itself a copy
 * of prepare_labels.py): numbers to text, spaces and leading/trailing dots removed,
 * "3.0" -> "3".
 */
export function normalizeCode(value: Cell | undefined): string {
    if (value === null || value === undefined) return "";
    let code = cellText(value).replace(/\s+/g, "").replace(/^\.+|\.+$/g, "");
    if (/^\d+\.0$/.test(code)) code = code.slice(0, -2);
    return code;
}

// Python's str.splitlines(): every line break it knows, and no empty last line.
const LINE_BREAK = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/;

function splitLines(text: string): string[] {
    const lines = text.split(LINE_BREAK);
    if (lines[lines.length - 1] === "") lines.pop();
    return lines;
}

// One line with Python's csv default dialect: quote ", doubled quote inside quotes, text
// after a closing quote kept. Like upload.py (which splits the lines first), a quoted
// field does not continue on the next line.
function parseCsvLine(line: string, delimiter: string): string[] {
    if (line === "") return [];
    const fields: string[] = [];
    let field = "";
    let state: "start" | "plain" | "quoted" | "quote" = "start";
    for (const ch of line) {
        if (state === "quoted") {
            if (ch === '"') state = "quote";
            else field += ch;
        } else if (state === "quote") {
            // Just after a quote inside a quoted field.
            if (ch === '"') {
                field += '"';
                state = "quoted";
            } else if (ch === delimiter) {
                fields.push(field);
                field = "";
                state = "start";
            } else {
                field += ch;
                state = "plain";
            }
        } else if (ch === delimiter) {
            fields.push(field);
            field = "";
            state = "start";
        } else if (state === "start" && ch === '"') {
            state = "quoted";
        } else {
            field += ch;
            state = "plain";
        }
    }
    fields.push(field);
    return fields;
}

/**
 * Rows of a CSV label file. UTF-8; the BOM Excel adds is dropped and invalid bytes are
 * replaced (names and codes are ASCII, so another encoding in an extra column is not
 * fatal). The delimiter is ";" unless the first line has more ",".
 */
export function readCsvRows(bytes: Uint8Array): Cell[][] {
    const text = new TextDecoder("utf-8").decode(bytes);
    const lines = splitLines(text);
    if (lines.length === 0) return [];
    const first = lines[0]!;
    const count = (ch: string) => first.split(ch).length - 1;
    const delimiter = count(";") >= count(",") ? ";" : ",";
    return lines.map((line) => parseCsvLine(line, delimiter));
}

// An exceljs cell value as openpyxl reads it with data_only=True: the cached result of a
// formula, the text of rich text and hyperlinks, the code of an error ("#N/A").
function toCell(value: ExcelJS.CellValue | undefined): Cell {
    if (value === null || value === undefined) return null;
    if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean" ||
        value instanceof Date
    ) {
        return value;
    }
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("formula" in value || "sharedFormula" in value) {
        return toCell((value as { result?: ExcelJS.CellValue }).result);
    }
    if ("hyperlink" in value) return toCell(value.text as ExcelJS.CellValue);
    if ("error" in value) return value.error;
    return null;
}

/** Rows of the first sheet of an .xlsx label file, from row 1 (empty rows included). */
export async function readXlsxRows(bytes: Uint8Array): Promise<Cell[][]> {
    const workbook = new ExcelJS.Workbook();
    // A copy as a plain ArrayBuffer: what exceljs's typings and JSZip expect.
    const data = bytes.slice().buffer as ArrayBuffer;
    await workbook.xlsx.load(data);
    const sheet = workbook.worksheets[0];
    if (!sheet) return [];
    const rows: Cell[][] = [];
    for (let r = 1; r <= sheet.rowCount; r++) {
        const row = sheet.getRow(r);
        const cells: Cell[] = [];
        for (let c = 1; c <= row.cellCount; c++) cells.push(toCell(row.getCell(c).value));
        rows.push(cells);
    }
    return rows;
}

/**
 * Entries of the label file, or null if the image-name or label column is missing.
 * Header names are compared trimmed and in lower case; rows without a name or a code
 * are skipped.
 */
export function parseLabelRows(rows: readonly Cell[][]): LabelEntry[] | null {
    const header = (rows[0] ?? []).map((cell) =>
        cell === null ? "" : cellText(cell).trim().toLowerCase(),
    );
    const nameCol = header.findIndex((h) => NAME_HEADERS.includes(h));
    const labelCol = header.findIndex((h) => LABEL_HEADERS.includes(h));
    if (nameCol < 0 || labelCol < 0) return null;

    const entries: LabelEntry[] = [];
    for (const row of rows.slice(1)) {
        const name = nameCol < row.length ? row[nameCol] : null;
        const code = normalizeCode(labelCol < row.length ? row[labelCol] : null);
        if (name === null || name === undefined) continue;
        const text = cellText(name).trim();
        if (!text || !code) continue;
        entries.push({ name: text, code });
    }
    return entries;
}

/** Read a label file by its extension (.xlsx, anything else as CSV). Throws if unreadable. */
export async function readLabelFile(name: string, bytes: Uint8Array): Promise<LabelEntry[] | null> {
    if (extensionOf(name) === ".xlsx") return parseLabelRows(await readXlsxRows(bytes));
    return parseLabelRows(readCsvRows(bytes));
}

export type LabelCounts = {
    notInZip: number;
    withoutLabel: number;
    /** Rows with several codes plus file names shared by several images: labels not applied. */
    conflicts: number;
};

export type LabelMatch = {
    /** Image entry name -> expert class code. */
    labels: Map<string, string>;
    /** Label-file problems, each list capped at MAX_LISTED (plus one MORE entry). */
    problems: SourceProblem[];
    counts: LabelCounts;
};

/**
 * Match label rows to images by file name, case-insensitive, folders ignored on both
 * sides (upload.py's match_labels). A file name that is ambiguous on either side gets no
 * label and is reported.
 */
export function matchLabels(entries: readonly LabelEntry[], images: readonly string[]): LabelMatch {
    // File name in lower case -> the name as written and its codes.
    const rowsByKey = new Map<string, { name: string; codes: Set<string> }>();
    for (const { name, code } of entries) {
        const fileName = baseName(name.replaceAll("\\", "/"));
        const key = fileName.toLowerCase();
        let row = rowsByKey.get(key);
        if (!row) {
            row = { name: fileName, codes: new Set() };
            rowsByKey.set(key, row);
        }
        row.codes.add(code);
    }

    const namesByKey = new Map<string, string[]>();
    for (const name of images) {
        const key = baseName(name).toLowerCase();
        const names = namesByKey.get(key);
        if (names) names.push(name);
        else namesByKey.set(key, [name]);
    }

    const labels = new Map<string, string>();
    const conflicts: SourceProblem[] = [];
    const sameName: SourceProblem[] = [];
    const notInZip: SourceProblem[] = [];
    // forEach, not for...of: the project's tsconfig has no target (TS2802 on Map iteration).
    rowsByKey.forEach((row, key) => {
        const names = namesByKey.get(key) ?? [];
        if (row.codes.size > 1) {
            // One file name with several labels: none is applied.
            conflicts.push({ code: "LABEL_CONFLICT", file: row.name, codes: Array.from(row.codes).sort() });
        } else if (names.length > 1) {
            // Several images share the file name: the label is applied to none of them.
            sameName.push({ code: "LABEL_SAME_NAME", files: [...names].sort() });
        } else if (names.length === 1) {
            labels.set(names[0]!, Array.from(row.codes)[0]!);
        } else {
            notInZip.push({ code: "LABEL_NOT_IN_ZIP", file: row.name });
        }
    });

    // Stored without expert category.
    const withoutLabel: SourceProblem[] = [];
    namesByKey.forEach((names, key) => {
        if (rowsByKey.has(key)) return;
        for (const name of names) withoutLabel.push({ code: "LABEL_MISSING", file: name });
    });

    return {
        labels,
        problems: [
            ...capProblems(conflicts, "LABEL_CONFLICT"),
            ...capProblems(sameName, "LABEL_SAME_NAME"),
            ...capProblems(notInZip, "LABEL_NOT_IN_ZIP"),
            ...capProblems(withoutLabel, "LABEL_MISSING"),
        ],
        counts: {
            notInZip: notInZip.length,
            withoutLabel: withoutLabel.length,
            conflicts: conflicts.length + sameName.length,
        },
    };
}

/** The browser sent no label file, or another one than the zip's only candidate. */
export class LabelFileMismatchError extends Error {
    constructor(readonly expected: string | null, readonly received: string | null) {
        super(
            expected === null
                ? `No label file expected, received ${received}`
                : `Expected the label file ${expected}, received ${received ?? "none"}`,
        );
        this.name = "LabelFileMismatchError";
    }
}

export type ZipLabelsPlan = {
    /** Image entries, in zip order. */
    images: string[];
    /** Image entry name -> expert class code. */
    labels: Map<string, string>;
    /** NOT_IMAGE and label-file problems, in upload.py's order. */
    problems: SourceProblem[];
    /** Set when one label file was read: its name, row count and LabelCounts. */
    labelSummary: ({ file: string; rows: number } & LabelCounts) | null;
};

/**
 * Everything upload.py's process_source decides before sending images: which entries are
 * images, the NOT_IMAGE and label-file problems, and the expert code of each image.
 *
 * `names` are all the entry names of the zip. `labelFile` is the file the browser sent
 * (see labelFileToSend in zip-entries.ts): it must be the zip's only label file
 * candidate, or null when there is not exactly one; otherwise LabelFileMismatchError.
 */
export async function planZipLabels(
    names: readonly string[],
    labelFile: { name: string; bytes: Uint8Array } | null,
): Promise<ZipLabelsPlan> {
    const { images, others, labelFiles } = zipLayout(names);
    const expected = labelFiles.length === 1 ? labelFiles[0]! : null;
    if ((labelFile?.name ?? null) !== expected) {
        throw new LabelFileMismatchError(expected, labelFile?.name ?? null);
    }

    const problems: SourceProblem[] = others.map((file) => ({ code: "NOT_IMAGE", file }));
    let labels = new Map<string, string>();
    let labelSummary: ZipLabelsPlan["labelSummary"] = null;

    if (labelFiles.length > 1) {
        problems.push({ code: "LABEL_FILE_MULTIPLE", files: [...labelFiles].sort() });
    } else if (labelFile) {
        let entries: LabelEntry[] | null = null;
        try {
            entries = await readLabelFile(labelFile.name, labelFile.bytes);
            if (entries === null) problems.push({ code: "LABEL_FILE_COLUMNS", file: labelFile.name });
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            problems.push({
                code: "LABEL_FILE_UNREADABLE",
                file: labelFile.name,
                detail: detail.slice(0, MAX_DETAIL),
            });
        }
        if (entries !== null) {
            const match = matchLabels(entries, images);
            labels = match.labels;
            problems.push(...match.problems);
            labelSummary = { file: labelFile.name, rows: entries.length, ...match.counts };
        }
    }

    return { images, labels, problems, labelSummary };
}