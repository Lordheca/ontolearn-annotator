// Import of a class list (classes.csv) into a project's ClassTypes.
//
// classes.csv is the list shared with the ML side: `code;name_en;name_ja`, one class
// per row, and the row order is the model's output order. Extra `name_<locale>`
// columns (for a locale of src/i18n.ts) become the class's translations.
//
// This module is pure (no database): parseClassesCsv validates the file and
// planImport decides what to do with each row. The route applies the plan.
// Every ClassImportError message is shown to the user as it is.

import { locales } from "@/i18n";

export const MAX_CLASSES = 500;
export const MAX_NAME_LENGTH = 100;

const CODE_PATTERN = /^[A-Za-z0-9]+(\.[A-Za-z0-9]+)*$/;
const TRANSLATION_COLUMN = /^name_([a-z]{2,3})$/;

/** The file is not a valid class list. Nothing must be written. */
export class ClassImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClassImportError";
  }
}

/** The file is valid but contradicts the classes the project already has. */
export class ClassImportConflictError extends ClassImportError {
  constructor(message: string) {
    super(message);
    this.name = "ClassImportConflictError";
  }
}

/**
 * Names of a class in other languages, by locale: { ja: "六角形" }.
 * The English name is ClassType.name and is never stored here.
 */
export type ClassTranslations = Record<string, string>;

export type ClassRow = {
  code: string;
  name: string;
  /** Only the non-empty cells of the name_<locale> columns. */
  translations: ClassTranslations;
  parentCode: string | null;
  position: number;
};

export type ExistingClass = {
  id: string;
  name: string;
  code: string | null;
  position: number | null;
  relatedId: string | null;
  /** ClassType.translations as stored (JSON, may be null). */
  translations?: unknown;
};

// `translations` on adopt / update = what the class has after the import:
// the stored translations merged with the file's.
export type ImportAction =
  | { kind: "create"; row: ClassRow }
  | { kind: "adopt"; id: string; row: ClassRow; translations: ClassTranslations }
  | { kind: "update"; id: string; row: ClassRow; changes: string[]; translations: ClassTranslations }
  | { kind: "unchanged"; id: string; row: ClassRow };

export type ImportPlan = {
  /** One action per row, in file order. */
  actions: ImportAction[];
  notInFile: { id: string; name: string; code: string | null }[];
};

export type ImportSummary = {
  created: { code: string; name: string }[];
  adopted: { code: string; name: string }[];
  updated: { code: string; name: string; changes: string[] }[];
  unchanged: number;
  notInFile: { id: string; name: string; code: string | null }[];
};

/** The parent of a code is its longest dot-prefix that is also in the file. */
function findParentCode(code: string, codes: Set<string>): string | null {
  const parts = code.split(".");
  for (let length = parts.length - 1; length >= 1; length--) {
    const prefix = parts.slice(0, length).join(".");
    if (codes.has(prefix)) return prefix;
  }
  return null;
}

/**
 * The name_<locale> columns of the header, for the locales the UI supports.
 * name_en is the class name itself; columns of other languages are ignored.
 */
function findTranslationColumns(header: string[]): { column: number; locale: string }[] {
  const columns: { column: number; locale: string }[] = [];
  header.forEach((title, column) => {
    const locale = TRANSLATION_COLUMN.exec(title)?.[1];
    if (!locale || locale === "en" || !locales.includes(locale)) return;
    if (columns.some((existing) => existing.locale === locale)) return;
    columns.push({ column, locale });
  });
  return columns;
}

/** Reads ClassType.translations as stored. Anything that is not a non-empty string is dropped. */
export function readTranslations(value: unknown): ClassTranslations {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const result: ClassTranslations = {};
  for (const [locale, text] of Object.entries(value)) {
    if (typeof text === "string" && text.trim() !== "") result[locale] = text;
  }
  return result;
}

/** The file wins for the locales it fills; the others are kept (an import never deletes). */
export function mergeTranslations(stored: unknown, fromFile: ClassTranslations): ClassTranslations {
  return { ...readTranslations(stored), ...fromFile };
}

function sameTranslations(a: ClassTranslations, b: ClassTranslations): boolean {
  const locales = Object.keys(a);
  return (
    locales.length === Object.keys(b).length &&
    locales.every((locale) => a[locale] === b[locale])
  );
}

/**
 * Parses the text of a classes.csv file.
 * Throws ClassImportError on the first problem found. Row numbers are line numbers
 * of the file (the header is row 1), which is what a spreadsheet shows.
 * An empty translation cell means "no translation" (the English name is shown).
 * Translated names may repeat: they are labels, not keys.
 */
export function parseClassesCsv(text: string): ClassRow[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);

  const header = (lines[0] ?? "").split(";").map((column) => column.trim().toLowerCase());
  if (header[0] !== "code" || header[1] !== "name_en") {
    throw new ClassImportError(
      "This does not look like a class list file (expected columns: code, name_en)."
    );
  }
  const translationColumns = findTranslationColumns(header);

  const parsed: { code: string; name: string; translations: ClassTranslations }[] = [];
  const codes = new Set<string>();
  const names = new Set<string>();

  for (let index = 1; index < lines.length; index++) {
    const line = lines[index] ?? "";
    if (line.trim() === "") continue;

    const rowNumber = index + 1;
    const cells = line.split(";");
    const code = (cells[0] ?? "").trim();
    const name = (cells[1] ?? "").trim();

    if (!CODE_PATTERN.test(code)) {
      throw new ClassImportError(`Row ${rowNumber}: invalid code '${code}'.`);
    }
    if (name === "" || name.length > MAX_NAME_LENGTH) {
      throw new ClassImportError(`Row ${rowNumber}: invalid name.`);
    }
    if (codes.has(code)) {
      throw new ClassImportError(`Code '${code}' appears more than once.`);
    }
    if (names.has(name)) {
      throw new ClassImportError(`Name '${name}' appears more than once.`);
    }

    const translations: ClassTranslations = {};
    for (const { column, locale } of translationColumns) {
      const translated = (cells[column] ?? "").trim();
      if (translated === "") continue;
      if (translated.length > MAX_NAME_LENGTH) {
        throw new ClassImportError(`Row ${rowNumber}: invalid name_${locale}.`);
      }
      translations[locale] = translated;
    }

    codes.add(code);
    names.add(name);
    parsed.push({ code, name, translations });

    if (parsed.length > MAX_CLASSES) {
      throw new ClassImportError(`The file has too many classes (maximum ${MAX_CLASSES}).`);
    }
  }

  if (parsed.length === 0) {
    throw new ClassImportError("The file has no classes.");
  }

  return parsed.map((row, position) => ({
    ...row,
    parentCode: findParentCode(row.code, codes),
    position,
  }));
}

/**
 * Decides what to do with each row, given the project's current classes:
 *   1. a class with this code exists           -> update it if name, position, parent
 *                                                 or translations differ
 *   2. a class with this name and no code exists -> adopt it (same id, annotations untouched)
 *   3. otherwise                                -> create it
 * Classes of the project that are not in the file are never touched; they are only listed.
 * Throws ClassImportConflictError when a name of the file is already taken by another class.
 */
export function planImport(rows: ClassRow[], existing: ExistingClass[]): ImportPlan {
  const byCode = new Map<string, ExistingClass>();
  for (const existingClass of existing) {
    if (existingClass.code !== null) byCode.set(existingClass.code, existingClass);
  }

  // Pass 1: match every row to an existing class, or to none.
  const matches = rows.map((row) => {
    const sameCode = byCode.get(row.code) ?? null;
    const sameName = existing.filter(
      (existingClass) => existingClass.name === row.name && existingClass.id !== sameCode?.id
    );

    const withOtherCode = sameName.find((existingClass) => existingClass.code !== null);
    if (withOtherCode) {
      throw new ClassImportConflictError(
        `'${row.name}' already exists with code '${withOtherCode.code}'.`
      );
    }
    if (sameCode && sameName.length > 0) {
      // Renaming the coded class would produce two classes with the same name.
      throw new ClassImportConflictError(`'${row.name}' already exists as a class without a code.`);
    }

    if (sameCode) return { row, match: sameCode, adopted: false };
    if (sameName[0]) return { row, match: sameName[0], adopted: true };
    return { row, match: null, adopted: false };
  });

  // Pass 2: the id each code will have after the import (null = created by this import).
  const idByCode = new Map<string, string | null>();
  for (const { row, match } of matches) {
    idByCode.set(row.code, match?.id ?? null);
  }

  const actions: ImportAction[] = matches.map(({ row, match, adopted }) => {
    if (!match) return { kind: "create", row };

    const stored = readTranslations(match.translations);
    const translations = mergeTranslations(stored, row.translations);
    if (adopted) return { kind: "adopt", id: match.id, row, translations };

    const changes: string[] = [];
    if (match.name !== row.name) changes.push("name");
    if (match.position !== row.position) changes.push("position");

    const parentId = row.parentCode === null ? null : idByCode.get(row.parentCode) ?? null;
    const parentIsNew = row.parentCode !== null && parentId === null;
    if (parentIsNew || match.relatedId !== parentId) changes.push("parent");

    if (!sameTranslations(stored, translations)) changes.push("translations");

    return changes.length > 0
      ? { kind: "update", id: match.id, row, changes, translations }
      : { kind: "unchanged", id: match.id, row };
  });

  const matchedIds = new Set(matches.map(({ match }) => match?.id).filter(Boolean));
  const notInFile = existing
    .filter((existingClass) => !matchedIds.has(existingClass.id))
    .map(({ id, name, code }) => ({ id, name, code }));

  return { actions, notInFile };
}

/** The result shown to the user, the same for a dry run and for the real import. */
export function summarizePlan(plan: ImportPlan): ImportSummary {
  const summary: ImportSummary = {
    created: [],
    adopted: [],
    updated: [],
    unchanged: 0,
    notInFile: plan.notInFile,
  };

  for (const action of plan.actions) {
    const { code, name } = action.row;
    if (action.kind === "create") summary.created.push({ code, name });
    else if (action.kind === "adopt") summary.adopted.push({ code, name });
    else if (action.kind === "update") summary.updated.push({ code, name, changes: action.changes });
    else summary.unchanged += 1;
  }

  return summary;
}