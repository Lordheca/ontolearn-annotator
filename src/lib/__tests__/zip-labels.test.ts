// @vitest-environment node
// exceljs works on Node buffers; jsdom (the default environment) is not needed here.
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { MAX_LISTED } from "../source-problems";
import {
    LabelFileMismatchError,
    matchLabels,
    normalizeCode,
    parseLabelRows,
    planZipLabels,
    readCsvRows,
    readLabelFile,
    readXlsxRows,
    type Cell,
} from "../zip-labels";

// Port of upload.py's label-file logic (TICKET-F1-13). The expected values below were
// checked against upload.py itself; the last test compares a whole real file with it.

const encode = (text: string) => new TextEncoder().encode(text);

async function xlsx(rows: unknown[][], fill?: (sheet: ExcelJS.Worksheet) => void) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("labels");
    for (const row of rows) sheet.addRow(row);
    fill?.(sheet);
    return new Uint8Array(await workbook.xlsx.writeBuffer());
}

describe("normalizeCode", () => {
    it("cleans codes as prepare_labels.py does", () => {
        expect(normalizeCode(null)).toBe("");
        expect(normalizeCode(undefined)).toBe("");
        expect(normalizeCode(3)).toBe("3");
        expect(normalizeCode(1.7)).toBe("1.7");
        expect(normalizeCode("3.0")).toBe("3");
        expect(normalizeCode("10.0")).toBe("10");
        expect(normalizeCode(" 1.7 .3 ")).toBe("1.7.3");
        expect(normalizeCode("1.7.")).toBe("1.7");
        expect(normalizeCode(".2.1.")).toBe("2.1");
        expect(normalizeCode("1.0.0")).toBe("1.0.0");
        expect(normalizeCode("X")).toBe("X");
        expect(normalizeCode("")).toBe("");
    });
});

describe("readCsvRows", () => {
    it("uses ; unless the first line has more ,", () => {
        expect(readCsvRows(encode("image_name;label\na.jpg;1.2\n"))).toEqual([
            ["image_name", "label"],
            ["a.jpg", "1.2"],
        ]);
        expect(readCsvRows(encode("image_name,label\r\na.jpg,1.2"))).toEqual([
            ["image_name", "label"],
            ["a.jpg", "1.2"],
        ]);
    });

    it("drops the BOM and reads quoted fields like Python's csv", () => {
        const text = '\uFEFFimage_name;label;note\n"a;b.jpg";1.2;"say ""hi"""\n\nc.jpg;"1"x;\n';
        expect(readCsvRows(encode(text))).toEqual([
            ["image_name", "label", "note"],
            ["a;b.jpg", "1.2", 'say "hi"'],
            [],
            ["c.jpg", "1x", ""],
        ]);
    });

    it("replaces invalid UTF-8 instead of failing", () => {
        const bytes = new Uint8Array([...Array.from(encode("image_name;label;note\na.jpg;1.2;")), 0x83, 0x65]);
        expect(readCsvRows(bytes)[1]?.slice(0, 2)).toEqual(["a.jpg", "1.2"]);
    });

    it("gives no rows for an empty file", () => {
        expect(readCsvRows(encode(""))).toEqual([]);
    });
});

describe("parseLabelRows", () => {
    it("reads ticket 3's columns", () => {
        expect(parseLabelRows([["image_name", "label"], ["a.jpg", "1.7.3"]])).toEqual([
            { name: "a.jpg", code: "1.7.3" },
        ]);
    });

    it("reads the client's headers, in any column, case and spaces ignored", () => {
        const rows: Cell[][] = [
            ["No", " Img_name ", "LABEL"],
            [1, "201308290089.JPG", 1.7],
            [2, " b.jpg ", "3.0"],
        ];
        expect(parseLabelRows(rows)).toEqual([
            { name: "201308290089.JPG", code: "1.7" },
            { name: "b.jpg", code: "3" },
        ]);
    });

    it("skips rows without a name or a code, and short rows", () => {
        const rows: Cell[][] = [
            ["image_name", "label"],
            [null, "1.2"],
            ["  ", "1.2"],
            ["a.jpg", null],
            ["b.jpg", " . "],
            ["c.jpg"],
            [],
            ["d.jpg", "2"],
        ];
        expect(parseLabelRows(rows)).toEqual([{ name: "d.jpg", code: "2" }]);
    });

    it("is null when a column is missing", () => {
        expect(parseLabelRows([["image", "label"], ["a.jpg", "1"]])).toBeNull();
        expect(parseLabelRows([["image_name", "class"]])).toBeNull();
        expect(parseLabelRows([])).toBeNull();
    });
});

describe("readXlsxRows", () => {
    it("reads the first sheet's values: numbers, formulas' results, rich text", async () => {
        const bytes = await xlsx([["Img_name", "Label"], ["a.JPG", 1.7], ["b.jpg", 3]], (sheet) => {
            sheet.getCell("A4").value = { richText: [{ text: "c" }, { text: ".jpg" }] };
            sheet.getCell("B4").value = { formula: "1+1", result: 2 };
            const other = sheet.workbook.addWorksheet("other");
            other.addRow(["image_name", "label"]);
        });
        expect(await readXlsxRows(bytes)).toEqual([
            ["Img_name", "Label"],
            ["a.JPG", 1.7],
            ["b.jpg", 3],
            ["c.jpg", 2],
        ]);
        expect(await readLabelFile("labels.XLSX", bytes)).toEqual([
            { name: "a.JPG", code: "1.7" },
            { name: "b.jpg", code: "3" },
            { name: "c.jpg", code: "2" },
        ]);
    });

    it("keeps empty rows so the header is always row 1", async () => {
        const bytes = await xlsx([], (sheet) => {
            sheet.getCell("A2").value = "image_name";
            sheet.getCell("B2").value = "label";
            sheet.getCell("A3").value = "a.jpg";
            sheet.getCell("B3").value = "1";
        });
        expect(await readXlsxRows(bytes)).toEqual([[], ["image_name", "label"], ["a.jpg", "1"]]);
        // Same as upload.py: the header must be on the first row.
        expect(await readLabelFile("labels.xlsx", bytes)).toBeNull();
    });

    it("throws on a file that is not an xlsx", async () => {
        await expect(readXlsxRows(encode("image_name;label"))).rejects.toThrow();
    });
});

describe("matchLabels", () => {
    it("matches by file name, case-insensitive, folders ignored on both sides", () => {
        const { labels, problems, counts } = matchLabels(
            [
                { name: "A.jpg", code: "1.2" },
                { name: "C:\\photos\\b.JPG", code: "2" },
                { name: "sub/c.jpg", code: "3" },
            ],
            ["photos/a.JPG", "b.jpg", "x/y/c.jpg"],
        );
        expect(Object.fromEntries(labels)).toEqual({
            "photos/a.JPG": "1.2",
            "b.jpg": "2",
            "x/y/c.jpg": "3",
        });
        expect(problems).toEqual([]);
        expect(counts).toEqual({ notInZip: 0, withoutLabel: 0, conflicts: 0 });
    });

    it("reports conflicts, shared names, rows without image and images without row", () => {
        const { labels, problems, counts } = matchLabels(
            [
                { name: "a.jpg", code: "1.2" },
                { name: "a.jpg", code: "1.2" }, // same code twice: not a conflict
                { name: "b.jpg", code: "2" },
                { name: "B.jpg", code: "1.10" },
                { name: "c.jpg", code: "3" },
                { name: "gone.jpg", code: "3" },
            ],
            ["a.jpg", "b.jpg", "one/c.jpg", "two/C.JPG", "d.jpg", "e/d.jpg"],
        );
        expect(Object.fromEntries(labels)).toEqual({ "a.jpg": "1.2" });
        expect(problems).toEqual([
            { code: "LABEL_CONFLICT", file: "b.jpg", codes: ["1.10", "2"] },
            { code: "LABEL_SAME_NAME", files: ["one/c.jpg", "two/C.JPG"] },
            { code: "LABEL_NOT_IN_ZIP", file: "gone.jpg" },
            { code: "LABEL_MISSING", file: "d.jpg" },
            { code: "LABEL_MISSING", file: "e/d.jpg" },
        ]);
        expect(counts).toEqual({ notInZip: 1, withoutLabel: 2, conflicts: 2 });
    });

    it("caps each label list at MAX_LISTED; the counts keep the totals", () => {
        const images = Array.from({ length: MAX_LISTED + 5 }, (_, i) => `img${i}.jpg`);
        const { problems, counts } = matchLabels([], images);
        expect(problems).toHaveLength(MAX_LISTED + 1);
        expect(problems[MAX_LISTED]).toEqual({ code: "MORE", of: "LABEL_MISSING", count: 5 });
        expect(counts.withoutLabel).toBe(MAX_LISTED + 5);
    });
});

describe("planZipLabels", () => {
    const csv = encode("image_name;label\na.jpg;1.2\nmissing.jpg;2\n");

    it("does upload.py's label part: NOT_IMAGE first, then the label problems", async () => {
        const plan = await planZipLabels(
            ["photos/", "photos/a.jpg", "photos/b.png", "photos/labels.csv", "photos/notes.txt", "photos/._a.jpg"],
            { name: "photos/labels.csv", bytes: csv },
        );
        expect(plan.images).toEqual(["photos/a.jpg", "photos/b.png"]);
        expect(Object.fromEntries(plan.labels)).toEqual({ "photos/a.jpg": "1.2" });
        expect(plan.problems).toEqual([
            { code: "NOT_IMAGE", file: "photos/notes.txt" },
            { code: "LABEL_NOT_IN_ZIP", file: "missing.jpg" },
            { code: "LABEL_MISSING", file: "photos/b.png" },
        ]);
        expect(plan.labelSummary).toEqual({
            file: "photos/labels.csv",
            rows: 2,
            notInZip: 1,
            withoutLabel: 1,
            conflicts: 0,
        });
    });

    it("reports several label files and reads none", async () => {
        const plan = await planZipLabels(["a.jpg", "z.csv", "b.xlsx"], null);
        expect(plan.problems).toEqual([{ code: "LABEL_FILE_MULTIPLE", files: ["b.xlsx", "z.csv"] }]);
        expect(plan.labels.size).toBe(0);
        expect(plan.labelSummary).toBeNull();
    });

    it("reports a label file without the columns, or unreadable, and goes on", async () => {
        const columns = await planZipLabels(["a.jpg", "l.csv"], { name: "l.csv", bytes: encode("x;y\n") });
        expect(columns.problems).toEqual([{ code: "LABEL_FILE_COLUMNS", file: "l.csv" }]);
        expect(columns.labelSummary).toBeNull();

        const broken = await planZipLabels(["a.jpg", "l.xlsx"], { name: "l.xlsx", bytes: encode("nope") });
        expect(broken.problems).toHaveLength(1);
        expect(broken.problems[0]).toMatchObject({ code: "LABEL_FILE_UNREADABLE", file: "l.xlsx" });
        expect(broken.problems[0]?.detail).toBeTruthy();
        expect(broken.images).toEqual(["a.jpg"]);
    });

    it("refuses a label file that is not the zip's only candidate", async () => {
        await expect(planZipLabels(["a.jpg", "l.csv"], null)).rejects.toThrow(LabelFileMismatchError);
        await expect(
            planZipLabels(["a.jpg", "l.csv"], { name: "other.csv", bytes: csv }),
        ).rejects.toThrow(LabelFileMismatchError);
        await expect(planZipLabels(["a.jpg"], { name: "l.csv", bytes: csv })).rejects.toThrow(
            LabelFileMismatchError,
        );
    });
});

// Same file through upload.py and through the port. Needs a reference made with
// examples/water_crystal_classification/02_upload/label_reference.py (see its docstring);
// skipped when ZIP_LABELS_REFERENCE is not set. Run it with the client's
// 5k_label_2023August_update_v12.xlsx whenever either implementation changes.
const reference = process.env.ZIP_LABELS_REFERENCE;

describe.skipIf(!reference)("reference file (upload.py vs zip-labels.ts)", () => {
    it("gives the same rows, labels, problems and counts", async () => {
        const expected = JSON.parse(readFileSync(reference!, "utf8"));
        const entries = await readLabelFile(expected.labelFile, new Uint8Array(readFileSync(expected.labelFile)));
        expect(entries).not.toBeNull();
        expect(entries!.length).toBe(expected.rows);

        const { labels, problems, counts } = matchLabels(entries!, expected.names);
        expect(Object.fromEntries(labels)).toEqual(expected.labels);
        expect(problems).toEqual(expected.problems);
        expect(counts).toEqual(expected.counts);
    });
});