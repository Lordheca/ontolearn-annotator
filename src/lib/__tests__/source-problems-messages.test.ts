/**
 * Every problem and failure code of TICKET-F1-14 has its heading and sentence in every
 * language, with the same placeholders as English, and formats without ICU errors.
 * A missing key would silently fall back to English (src/i18n.ts merges en.json below).
 */
import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import en from "@/messages/en.json";
import fr from "@/messages/fr.json";
import ja from "@/messages/ja.json";
import { FAILURE_CODES, PROBLEM_CODES } from "@/lib/source-problems";

const CODES = PROBLEM_CODES.filter((code) => code !== "MORE");
const VALUES = { other: "OTHER_FILE", classCode: "9.9", codes: "1.1, 1.2", count: 7 };

const KEYS = [
    "Source.Table.problems",
    "Source.Problems.button",
    "Source.Problems.more",
    "Source.Problems.labelLost",
    "Source.Problems.headings.OTHER",
    ...CODES.map((code) => `Source.Problems.headings.${code}`),
    ...CODES.map((code) => `Source.Problems.lines.${code}`),
    ...FAILURE_CODES.map((code) => `Source.Problems.failure.${code}`),
];

const raw = (messages: any, key: string) => key.split(".").reduce((o, k) => o?.[k], messages);
// Simple placeholders ({other}); plural arguments ({count, plural, ...}) count as "count".
const placeholders = (text: string) =>
    Array.from(new Set(Array.from(text.matchAll(/\{(\w+)[,}]/g), (m) => m[1]))).sort();

describe.each([
    ["en", en],
    ["fr", fr],
    ["ja", ja],
])("F1-14 strings in %s", (locale, messages) => {
    it.each(KEYS)("%s", (key) => {
        const text = raw(messages, key);
        expect(typeof text).toBe("string");
        expect(placeholders(text)).toEqual(placeholders(raw(en, key)));

        const errors: unknown[] = [];
        const t = createTranslator({ locale, messages, onError: (e) => errors.push(e) });
        const out = t(key as any, VALUES);
        expect(errors).toEqual([]);
        for (const name of placeholders(text)) {
            expect(out).toContain(String(VALUES[name as keyof typeof VALUES]));
        }
    });
});