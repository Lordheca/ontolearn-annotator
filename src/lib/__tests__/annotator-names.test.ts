import { describe, expect, it } from "vitest";
import { annotatorIds, annotatorsOf, toNameMap, withUserNames } from "../annotator-names";

describe("annotatorIds", () => {
    it("returns each user id once, without nulls", () => {
        expect(annotatorIds([{ userId: "u1" }, { userId: null }, { userId: "u2" }, { userId: "u1" }])).toEqual(["u1", "u2"]);
    });

    it("returns nothing for no annotations", () => {
        expect(annotatorIds([])).toEqual([]);
    });
});

describe("toNameMap", () => {
    it("keeps the users with a name, trimmed", () => {
        const names = toNameMap([
            { id: "u1", name: " Miguel " },
            { id: "u2", name: null },
            { id: "u3", name: "   " },
        ]);
        expect(Array.from(names.entries())).toEqual([["u1", "Miguel"]]);
    });
});

describe("withUserNames", () => {
    const names = new Map([["u1", "Miguel"]]);

    it("adds the name, or null for a user without a name, a deleted user or no user", () => {
        const out = withUserNames(
            [
                { id: "a", userId: "u1" },
                { id: "b", userId: "u2" },
                { id: "c", userId: null },
            ],
            names,
        );
        expect(out).toEqual([
            { id: "a", userId: "u1", userName: "Miguel" },
            { id: "b", userId: "u2", userName: null },
            { id: "c", userId: null, userName: null },
        ]);
    });
});

describe("annotatorsOf", () => {
    it("lists each name once, and the author type for annotations without a name", () => {
        expect(
            annotatorsOf([
                { author: "USER", userName: "Miguel" },
                { author: "USER", userName: "Miguel" },
                { author: "USER", userName: "Elliot" },
                { author: "USER", userName: null },
                { author: "USER" },
            ]),
        ).toEqual(["Miguel", "Elliot", "USER"]);
    });
});

describe("toNameMap email fallback (F1-11 issue 12)", () => {
    it("uses the email when the user has no name", () => {
        const names = toNameMap([
            { id: "u1", name: null, email: "expert@f1-11.test" },
            { id: "u2", name: "  ", email: null },
        ]);
        expect(names.get("u1")).toBe("expert@f1-11.test");
        expect(names.has("u2")).toBe(false);
    });
});
