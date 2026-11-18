/**
 * F1-05: every t("…") key used by the screens the expert reads exists in en, fr and ja,
 * with the same placeholders, and formats without ICU errors.
 * Generalises messages-7c.test.ts: the keys are read from the source files, not listed by hand.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { createTranslator } from "next-intl";
import en from "@/messages/en.json";
import fr from "@/messages/fr.json";
import ja from "@/messages/ja.json";

const ROOT = process.cwd();
const WORKFLOW_DIR = "src/app/_components/workflow";

/** The files scanned: the whole workflow folder, plus the other screens F1-05 translated. */
const FILES = [
  ...readdirSync(join(ROOT, WORKFLOW_DIR))
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => `${WORKFLOW_DIR}/${f}`),
  "src/app/_components/annotations/aoi-preview-modal.tsx",
  "src/app/_components/data/upload-form.tsx",
  "src/app/_components/annotations/quality-panel.tsx",
];

const raw = (messages: any, key: string) => key.split(".").reduce((o, k) => o?.[k], messages);

/** {name}, {count, plural, …} → ["count", "name"] */
const placeholders = (text: string) =>
  Array.from(new Set(Array.from(text.matchAll(/\{\s*(\w+)\s*[,}]/g), (m) => m[1]))).sort();

/**
 * Full keys used by a file. Each t("x") is looked up under the file's namespaces
 * (useTranslations("Workflow.history") + t("stepLabel") → "Workflow.history.stepLabel").
 */
function keysUsedIn(file: string): { found: string[]; missing: string[] } {
  const src = readFileSync(join(ROOT, file), "utf8");
  const namespaces = Array.from(
    src.matchAll(/(?:useTranslations|getTranslations)\(\s*['"]([^'"]+)['"]/g),
    (m) => m[1],
  );
  const keys = Array.from(new Set(Array.from(src.matchAll(/\bt\(\s*['"]([^'"]+)['"]/g), (m) => m[1])));
  const found: string[] = [];
  const missing: string[] = [];
  for (const key of keys) {
    const full = namespaces.map((ns) => `${ns}.${key}`).find((k) => typeof raw(en, k) === "string");
    if (full) found.push(full);
    else missing.push(`${file}: t("${key}") (namespaces: ${namespaces.join(", ") || "none"})`);
  }
  return { found, missing };
}

const scanned = FILES.map(keysUsedIn);
const USED = Array.from(new Set(scanned.flatMap((s) => s.found))).sort();

/** Keys built at runtime (t(`errors.${code}`)), so the scan above cannot see them. */
const UPLOAD_CODES = Array.from(
  readFileSync(join(ROOT, "src/lib/upload-errors.ts"), "utf8").matchAll(/\|\s*'(\w+)'/g),
  (m) => `Data.Form.errors.${m[1]}`,
);
const QUALITY_LEVELS = ["low", "medium", "high"].map((q) => `Annotations.preview.qualityLevels.${q}`);
const SHAPES = ["rectangle", "polygon"].map((s) => `Annotations.preview.shapes.${s}`);
const AUTHORS = ["USER", "EXPERT", "ML"].map((a) => `Annotations.preview.authors.${a}`);

const ALL = [...USED, ...UPLOAD_CODES, ...QUALITY_LEVELS, ...SHAPES, ...AUTHORS];

describe("message keys (F1-05)", () => {
  it("the scan finds the keys", () => {
    expect(USED.length).toBeGreaterThan(20);
    expect(UPLOAD_CODES.length).toBeGreaterThan(10);
  });

  it("every t() key used in these files exists in en", () => {
    expect(scanned.flatMap((s) => s.missing)).toEqual([]);
  });
});

describe.each([
  ["en", en],
  ["fr", fr],
  ["ja", ja],
])("strings in %s", (locale, messages) => {
  it.each(ALL)("%s", (key) => {
    const text = raw(messages, key);
    expect(typeof text, `${key} is missing in ${locale}`).toBe("string");
    expect(placeholders(text)).toEqual(placeholders(raw(en, key)));

    const errors: unknown[] = [];
    const t = createTranslator({ locale, messages: messages as any, onError: (e) => errors.push(e) });
    t(key as any, Object.fromEntries(placeholders(text).map((p) => [p, 1])));
    expect(errors).toEqual([]);
  });
});
