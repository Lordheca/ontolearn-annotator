/**
 * The strings added by ticket 7c exist in every language, with the same placeholders,
 * and format without ICU errors.
 */
import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import en from "@/messages/en.json";
import fr from "@/messages/fr.json";
import ja from "@/messages/ja.json";

const KEYS: Array<[string, Record<string, string>]> = [
  ["Workflow.editing.savedSession", { date: "D", name: "N" }],
  ["Workflow.editing.savedSessionNoName", { date: "D" }],
  ["Workflow.restore.versionChanged", {}],
  ["Workflow.restore.optionsChanged", {}],
  ["Workflow.restore.restoredUpTo", { step: "S" }],
  ["Workflow.restore.nothingRestored", {}],
  ["Workflow.save.saved", {}],
  ["Workflow.save.failed", { error: "E" }],
  ["Workflow.save.conflict", {}],
  ["Workflow.navigation.goBackConfirm", {}],
  ["Workflow.errors.goBackFailed", { message: "M" }],
  ["Workflow.errors.networkError", { message: "M" }],
  ["Annotations.actions.edit", {}],
  ["Annotations.legacy.notice", {}],
  ["Annotations.legacy.view", {}],
  ["Annotations.legacy.annotateAgain", {}],
  ["Annotations.legacy.confirm", {}],
  ["Annotations.legacy.annotatingAgain", {}],
];

const raw = (messages: any, key: string) => key.split(".").reduce((o, k) => o?.[k], messages);
const placeholders = (text: string) => Array.from(text.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort();

describe.each([
  ["en", en],
  ["fr", fr],
  ["ja", ja],
])("ticket 7c strings in %s", (locale, messages) => {
  it.each(KEYS)("%s", (key, values) => {
    const text = raw(messages, key);
    expect(typeof text).toBe("string");
    expect(placeholders(text)).toEqual(placeholders(raw(en, key)));

    const errors: unknown[] = [];
    const t = createTranslator({ locale, messages, onError: (e) => errors.push(e) });
    const out = t(key as any, values);
    expect(errors).toEqual([]);
    // Every value given is in the output: the placeholders are really substituted.
    for (const v of Object.values(values)) expect(out).toContain(v);
  });
});