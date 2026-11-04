import { describe, it, expect } from "vitest";
import {
    MAX_LISTED,
    capProblems,
    countProblems,
    groupProblems,
    problemsSchema,
    statusInfoSchema,
    type SourceProblem,
} from "../source-problems";

describe("groupProblems", () => {
    it("returns no groups for anything that is not a list", () => {
        expect(groupProblems(undefined)).toEqual([]);
        expect(groupProblems(null)).toEqual([]);
        expect(groupProblems({ code: "NOT_IMAGE" })).toEqual([]);
    });

    it("groups by code in PROBLEM_CODES order, not in the order written", () => {
        const groups = groupProblems([
            { code: "LABEL_MISSING", file: "b.jpg" },
            { code: "DUPLICATE", file: "c.jpg", other: "a.jpg", labelLost: true },
            { code: "NOT_IMAGE", file: "notes.txt" },
            { code: "LABEL_MISSING", file: "d.jpg" },
        ]);
        expect(groups.map((g) => (g.kind === "code" ? g.code : "other"))).toEqual([
            "NOT_IMAGE",
            "DUPLICATE",
            "LABEL_MISSING",
        ]);
        const missing = groups[2];
        expect(missing.kind === "code" && missing.problems.map((p) => p.file)).toEqual([
            "b.jpg",
            "d.jpg",
        ]);
    });

    it("adds MORE entries to their group's count", () => {
        const groups = groupProblems([
            { code: "LABEL_MISSING", file: "a.jpg" },
            { code: "MORE", of: "LABEL_MISSING", count: 42 },
        ]);
        expect(groups).toEqual([
            {
                kind: "code",
                code: "LABEL_MISSING",
                problems: [{ code: "LABEL_MISSING", file: "a.jpg" }],
                more: 42,
                count: 43,
            },
        ]);
    });

    it("puts plain strings and unknown codes under other, last", () => {
        const groups = groupProblems([
            "an old English sentence",
            { code: "SOMETHING_NEW", file: "x.jpg", detail: "why" },
            { code: "UNREADABLE", file: "y.jpg", detail: "cannot identify image file" },
            { code: "MORE", of: "SOMETHING_NEW", count: 3 },
        ]);
        expect(groups.map((g) => g.kind)).toEqual(["code", "other"]);
        expect(groups[1]).toEqual({
            kind: "other",
            texts: ["an old English sentence", "SOMETHING_NEW: x.jpg: why", "… 3 more (SOMETHING_NEW)"],
            count: 3,
        });
    });

    it("skips entries that are not problems", () => {
        expect(groupProblems([42, null, { file: "a.jpg" }, { code: "" }])).toEqual([]);
    });

    it("counts every file for the button, MORE included", () => {
        expect(
            countProblems([
                { code: "DUPLICATE", file: "a.jpg", other: "b.jpg" },
                { code: "LABEL_NOT_IN_ZIP", file: "c.jpg" },
                { code: "MORE", of: "LABEL_NOT_IN_ZIP", count: 10 },
                "old",
            ])
        ).toBe(13);
        expect(countProblems(undefined)).toBe(0);
    });
});

describe("capProblems", () => {
    const missing = (n: number): SourceProblem[] =>
        Array.from({ length: n }, (_, i) => ({ code: "LABEL_MISSING", file: `${i}.jpg` }));

    it("leaves a short list as it is", () => {
        expect(capProblems(missing(MAX_LISTED), "LABEL_MISSING")).toHaveLength(MAX_LISTED);
    });

    it("keeps MAX_LISTED entries and one MORE with the rest", () => {
        const capped = capProblems(missing(MAX_LISTED + 7), "LABEL_MISSING");
        expect(capped).toHaveLength(MAX_LISTED + 1);
        expect(capped[MAX_LISTED]).toEqual({ code: "MORE", of: "LABEL_MISSING", count: 7 });
    });
});

describe("statusInfoSchema", () => {
    it("accepts old string problems mixed with structured ones", () => {
        const parsed = problemsSchema.safeParse([
            "an old English sentence",
            { code: "TOO_LARGE", file: "scan.bmp", detail: "36000000 bytes, limit 20971520" },
        ]);
        expect(parsed.success).toBe(true);
    });

    it("rejects a problem that is neither text nor an entry with a code", () => {
        expect(problemsSchema.safeParse([42]).success).toBe(false);
        expect(problemsSchema.safeParse([{ file: "a.jpg" }]).success).toBe(false);
    });

    it("accepts a failure next to the message", () => {
        const parsed = statusInfoSchema.safeParse({
            message: "The file is not a zip file",
            failure: { code: "NOT_A_ZIP" },
        });
        expect(parsed.success).toBe(true);
        expect(statusInfoSchema.safeParse({ failure: { code: "OOPS" } }).success).toBe(false);
    });

    it("truncates a long detail instead of refusing the update", () => {
        const parsed = statusInfoSchema.parse({
            problems: [{ code: "UNREADABLE", file: "a.jpg", detail: "x".repeat(2000) }],
        });
        const [problem] = parsed.problems ?? [];
        expect(typeof problem !== "string" && problem.detail).toHaveLength(500);
    });

    it("keeps the labels summary as before", () => {
        const labels = {
            file: "labels.csv",
            rows: 120,
            stored: 118,
            unknownCode: 0,
            notInZip: 1,
            withoutLabel: 2,
            notApplied: 1,
        };
        expect(statusInfoSchema.parse({ labels })).toEqual({ labels });
    });
});