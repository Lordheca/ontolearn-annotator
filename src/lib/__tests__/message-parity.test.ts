/**
 * fr.json and ja.json have exactly the keys of en.json, with the same placeholders.
 * src/i18n.ts merges en.json under the user's language, so a missing key shows in English
 * with no warning: this test is the only thing that catches it (TICKET-ja-missing-keys).
 */
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import fr from "@/messages/fr.json";
import ja from "@/messages/ja.json";

type Messages = { [key: string]: unknown };

/** { a: { b: "x" } } → { "a.b": "x" } */
function flatten(messages: Messages, prefix = ""): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(messages)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (value && typeof value === "object") Object.assign(out, flatten(value as Messages, path));
        else out[path] = String(value);
    }
    return out;
}

/** {name}, {count, plural, …} → ["count", "name"] (same rule as message-keys.test.ts) */
const placeholders = (text: string) =>
    Array.from(new Set(Array.from(text.matchAll(/\{\s*(\w+)\s*[,}]/g), (m) => m[1]))).sort();

const EN = flatten(en);

describe.each([
    ["fr", fr],
    ["ja", ja],
])("%s.json", (_locale, messages) => {
    const other = flatten(messages);

    it("has every key of en.json", () => {
        expect(Object.keys(EN).filter((key) => !(key in other))).toEqual([]);
    });

    it("has no key that en.json does not have", () => {
        expect(Object.keys(other).filter((key) => !(key in EN))).toEqual([]);
    });

    it("uses the same placeholders as en.json", () => {
        const differ = Object.keys(EN).filter(
            (key) => key in other && placeholders(other[key]).join() !== placeholders(EN[key]).join(),
        );
        expect(differ).toEqual([]);
    });
});