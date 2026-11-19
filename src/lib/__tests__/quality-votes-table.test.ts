import { describe, expect, it } from "vitest";
import { groupResetVotes, summarizeImageQualities } from "@/lib/quality-votes";

// A: 2 high + 1 low -> high. B: 1 low + 1 high -> undecided. C: no votes.
const keys = ["A", "B", "C"];
const votes = [
    { crystalKey: "A", userId: "u1", value: "high" },
    { crystalKey: "A", userId: "u2", value: "high" },
    { crystalKey: "A", userId: "u3", value: "low" },
    { crystalKey: "B", userId: "u1", value: "low" },
    { crystalKey: "B", userId: "u2", value: "high" },
    { crystalKey: "X", userId: "u1", value: "high" }, // not a votable crystal: ignored
];

describe("summarizeImageQualities", () => {
    it("shows every result to an ADMIN", () => {
        const result = summarizeImageQualities(keys, votes, { userId: "admin", seesAll: true });
        expect(result.crystals).toEqual([
            { crystalKey: "A", total: 3, final: "high", hidden: false },
            { crystalKey: "B", total: 2, final: "undecided", hidden: false },
            { crystalKey: "C", total: 0, final: null, hidden: false },
        ]);
        expect(result.hasUndecided).toBe(true);
    });

    it("shows a USER only the results of the crystals they voted on", () => {
        const result = summarizeImageQualities(keys, votes, { userId: "u3", seesAll: false });
        expect(result.crystals).toEqual([
            { crystalKey: "A", total: 3, final: "high", hidden: false },
            { crystalKey: "B", total: 2, final: null, hidden: true },
            { crystalKey: "C", total: 0, final: null, hidden: false },
        ]);
    });

    it("never counts a hidden result as undecided", () => {
        const result = summarizeImageQualities(keys, votes, { userId: "u3", seesAll: false });
        expect(result.hasUndecided).toBe(false);
    });

    it("counts a visible undecided crystal", () => {
        const result = summarizeImageQualities(keys, votes, { userId: "u1", seesAll: false });
        expect(result.hasUndecided).toBe(true);
    });

    it("returns no crystals for an image without votable crystals", () => {
        expect(summarizeImageQualities([], votes, { userId: "u1", seesAll: true })).toEqual({
            crystals: [],
            hasUndecided: false,
        });
    });
});

describe("groupResetVotes", () => {
    it("groups reset votes by revision and crystal, with their tally", () => {
        const grouped = groupResetVotes([
            { crystalKey: "A", value: "high", resetInRevision: 2 },
            { crystalKey: "A", value: "low", resetInRevision: 2 },
            { crystalKey: "B", value: "medium", resetInRevision: 2 },
            { crystalKey: "A", value: "high", resetInRevision: 3 },
            { crystalKey: "C", value: "low", resetInRevision: null },
        ]);
        expect(Array.from(grouped.keys())).toEqual([2, 3]);
        expect(grouped.get(2)).toEqual([
            { crystalKey: "A", tally: { low: 1, medium: 0, high: 1, total: 2, final: "undecided" } },
            { crystalKey: "B", tally: { low: 0, medium: 1, high: 0, total: 1, final: "medium" } },
        ]);
        expect(grouped.get(3)).toEqual([
            { crystalKey: "A", tally: { low: 0, medium: 0, high: 1, total: 1, final: "high" } },
        ]);
    });

    it("returns nothing without reset votes", () => {
        expect(groupResetVotes([]).size).toBe(0);
    });
});