export const SUPPORTED_LOCALES = ["en", "fr", "ja"] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/** A text shown to the user: either a plain string, or one string per language. */
export type LocalizedText = string | Partial<Record<SupportedLocale, string>>;

export function isSupportedLocale(key: string): key is SupportedLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(key);
}

/**
 * Picks the text for `locale`, falling back to `en`, then to the first value.
 * Plain strings are returned as they are.
 */
export function localize(
  text: LocalizedText | undefined,
  locale: string,
): string | undefined {
  if (text === undefined || text === null) return undefined;
  if (typeof text === "string") return text;

  const lang = locale.split("-")[0]?.toLowerCase() ?? "en"; // "ja-JP" -> "ja"
  if (isSupportedLocale(lang) && text[lang]) return text[lang];
  if (text.en) return text.en;
  return Object.values(text).find((v) => typeof v === "string" && v.length > 0);
}