import { describe, it, expect } from "vitest";
import { groupUploads, parseUploadKey, toCsv } from "@/lib/upload-history";

const t = (iso: string) => new Date(iso);

describe("groupUploads", () => {
    it("lists a batch once, with its earliest time and total images", () => {
        const rows = groupUploads([
            { id: "s1", uploadedAt: t("2026-12-08T02:15:01Z"), uploadBatchId: "b1", uploaderName: "Elliot", imageCount: 1 },
            { id: "s2", uploadedAt: t("2026-12-08T02:15:00Z"), uploadBatchId: "b1", uploaderName: "Elliot", imageCount: 1 },
            { id: "s3", uploadedAt: t("2026-12-08T03:00:00Z"), uploadBatchId: null, uploaderName: null, imageCount: 250 },
        ]);
        expect(rows).toEqual([
            { key: "source:s3", uploadedAt: t("2026-12-08T03:00:00Z"), uploader: null, imageCount: 250 },
            { key: "batch:b1", uploadedAt: t("2026-12-08T02:15:00Z"), uploader: "Elliot", imageCount: 2 },
        ]);
    });

    it("leaves out uploads with no image (zip still pending, or all archived)", () => {
        expect(groupUploads([
            { id: "s1", uploadedAt: t("2026-12-08T02:15:00Z"), uploadBatchId: null, uploaderName: null, imageCount: 0 },
        ])).toEqual([]);
    });
});

describe("parseUploadKey", () => {
    it("reads both kinds and refuses anything else", () => {
        expect(parseUploadKey("batch:abc")).toEqual({ uploadBatchId: "abc" });
        expect(parseUploadKey("source:xyz")).toEqual({ sourceId: "xyz" });
        expect(parseUploadKey("other:1")).toBeNull();
        expect(parseUploadKey("batch:")).toBeNull();
        expect(parseUploadKey("nocolon")).toBeNull();
    });
});

describe("toCsv", () => {
    it("starts with a BOM, escapes fields and formats confidence", () => {
        const csv = toCsv(
            ["Image", "Uploaded", "ML suggestion", "ML confidence", "Current category"],
            [
                { name: "a,b.png", uploadedAt: "2026-12-08T02:15:00.000Z", mlSuggestion: '1.2 "Hexagon"', mlConfidence: 0.876, currentCategory: "2.4 Multiple | 1.2 Hexagon" },
                { name: "c.png", uploadedAt: "2026-12-08T02:15:00.000Z", mlSuggestion: "", mlConfidence: null, currentCategory: "" },
            ],
            () => "2026-12-08 11:15"
        );
        expect(csv.startsWith("\uFEFF")).toBe(true);
        expect(csv.slice(1).split("\r\n")).toEqual([
            "Image,Uploaded,ML suggestion,ML confidence,Current category",
            '"a,b.png",2026-12-08 11:15,"1.2 ""Hexagon""",88%,2.4 Multiple | 1.2 Hexagon',
            "c.png,2026-12-08 11:15,,,",
            "",
        ]);
    });
});
