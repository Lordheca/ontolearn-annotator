import { describe, it, expect } from "vitest";
import {
    classifyEntries,
    extensionOf,
    isIgnoredEntry,
    labelFileToSend,
    labelRoot,
    splitLabelFiles,
    zipLayout,
} from "../zip-entries";

// Same cases as upload.py's list_files / label_root / split_label_files (TICKET-F1-13).

describe("extensionOf", () => {
    it("is lower case, with its dot, like os.path.splitext", () => {
        expect(extensionOf("a.JPG")).toBe(".jpg");
        expect(extensionOf("folder/b.tar.gz")).toBe(".gz");
        expect(extensionOf("folder.v2/readme")).toBe("");
        expect(extensionOf(".hidden")).toBe("");
        expect(extensionOf("..a.jpg")).toBe(".jpg");
    });
});

describe("classifyEntries", () => {
    it("splits images from other files, extension case-insensitive, in zip order", () => {
        expect(classifyEntries(["b.JPG", "notes.txt", "sub/a.png", "labels.csv", "x.svg"])).toEqual({
            images: ["b.JPG", "sub/a.png"],
            skipped: ["notes.txt", "labels.csv", "x.svg"],
        });
    });

    it("ignores folders, macOS metadata, hidden files and Excel lock files silently", () => {
        const ignored = [
            "photos/",
            "__MACOSX/photos/._a.jpg",
            "photos/__MACOSX/b.jpg",
            ".DS_Store",
            "photos/._a.jpg",
            "~$labels.xlsx",
        ];
        for (const name of ignored) expect(isIgnoredEntry(name)).toBe(true);
        expect(classifyEntries([...ignored, "photos/a.jpg"])).toEqual({
            images: ["photos/a.jpg"],
            skipped: [],
        });
    });

    it("keeps files inside a hidden folder (upload.py only skips hidden files)", () => {
        expect(classifyEntries([".cache/a.jpg"]).images).toEqual([".cache/a.jpg"]);
    });
});

describe("labelRoot", () => {
    it("is the only root folder when everything is inside it (zip of a folder)", () => {
        expect(labelRoot(["photos/a.jpg", "photos/labels.csv", "photos/sub/b.jpg"])).toBe("photos");
    });

    it("is the zip root otherwise", () => {
        expect(labelRoot(["a.jpg", "labels.csv"])).toBe("");
        expect(labelRoot(["photos/a.jpg", "labels.csv"])).toBe("");
        expect(labelRoot(["photos/a.jpg", "more/b.jpg"])).toBe("");
        expect(labelRoot(["a.jpg"])).toBe("");
        expect(labelRoot([])).toBe("");
    });
});

describe("splitLabelFiles", () => {
    it("takes .csv / .xlsx at the root only", () => {
        expect(splitLabelFiles(["labels.CSV", "sub/labels.xlsx", "notes.txt", "b.xlsx"])).toEqual({
            candidates: ["labels.CSV", "b.xlsx"],
            others: ["sub/labels.xlsx", "notes.txt"],
        });
    });

    it("uses the label root", () => {
        expect(splitLabelFiles(["photos/labels.csv", "photos/sub/x.csv"], "photos")).toEqual({
            candidates: ["photos/labels.csv"],
            others: ["photos/sub/x.csv"],
        });
    });
});

describe("zipLayout and labelFileToSend", () => {
    it("finds the label file inside a Windows 'Compress' zip", () => {
        const names = ["photos/", "photos/a.jpg", "photos/labels.xlsx", "photos/readme.txt"];
        expect(zipLayout(names)).toEqual({
            images: ["photos/a.jpg"],
            others: ["photos/readme.txt"],
            labelFiles: ["photos/labels.xlsx"],
        });
        expect(labelFileToSend(names)).toBe("photos/labels.xlsx");
    });

    it("sends nothing when there is no candidate or there are several", () => {
        expect(labelFileToSend(["a.jpg"])).toBeNull();
        expect(labelFileToSend(["a.jpg", "a.csv", "b.xlsx"])).toBeNull();
    });
});