// Display name of a class in the user's language. Pure and without imports, so client
// components, server components and API routes can all use it.
//
// ClassType.name (English) is the value annotations store and the workflow YAML
// compares (`when:`, `exclude=`). A translation is only ever a label: never store it,
// never compare it (TICKET F1-06).

/** Names of a class in other languages, by locale: { ja: "六角形" }. English is ClassType.name. */
export type ClassTranslations = Record<string, string>;

/** Anything with a class name and, optionally, its stored translations. */
export type LabelledClass = { name: string; translations?: unknown };

/** Reads ClassType.translations as stored. Anything that is not a non-empty string is dropped. */
export function readTranslations(value: unknown): ClassTranslations {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const result: ClassTranslations = {};
  for (const [locale, text] of Object.entries(value)) {
    if (typeof text === "string" && text.trim() !== "") result[locale] = text;
  }
  return result;
}

/** The class name in `locale` ("ja", "ja-JP"); the English name when there is no translation. */
export function classLabel(c: LabelledClass, locale: string): string {
  const language = locale.trim().toLowerCase().split("-")[0] ?? "";
  if (language === "" || language === "en") return c.name;
  return readTranslations(c.translations)[language] ?? c.name;
}

/** "1.2 六角形" where codes are shown; just the label for a class without a code. */
export function classLabelWithCode(
  c: LabelledClass & { code?: string | null },
  locale: string
): string {
  const label = classLabel(c, locale);
  return c.code ? `${c.code} ${label}` : label;
}

/**
 * The label of a value a step stored: the class's label when `value` is one of the
 * class names, else `value` unchanged (quality levels, yes/no, free text).
 */
export function labelForValue(value: string, classes: LabelledClass[], locale: string): string {
  const match = classes.find((c) => c.name === value);
  return match ? classLabel(match, locale) : value;
}

/**
 * `stored` with the translation for `locale` set to `text`, or removed when `text` is
 * empty (the English name is then shown). Other locales are kept.
 */
export function setTranslation(stored: unknown, locale: string, text: string): ClassTranslations {
  const result = readTranslations(stored);
  const value = text.trim();
  if (value === "") delete result[locale];
  else result[locale] = value;
  return result;
}