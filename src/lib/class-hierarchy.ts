// The class hierarchy as the Annotator's class steps need it. Pure: no Prisma, so it
// can be used by API routes and client components alike.
import { sortByPosition } from "@/lib/class-types-order";
import { readTranslations, type ClassTranslations } from "./class-label";
import type { ClassSuggestion } from "./annotations";

/** One class in `GET /api/projects/[slug]/classes?format=tree`. */
export type ClassNode = {
  name: string;
  code: string | null;
  /** Name of the parent class, null for a top-level class. */
  parent: string | null;
  hasChildren: boolean;
  /** Translated names, for classLabel (display only). Omitted when the class has none. */
  translations?: ClassTranslations;
};

/** The ClassType fields the tree is built from. */
export type ClassRow = {
  id: string;
  name: string;
  code: string | null;
  position: number | null;
  relatedId: string | null;
  /** ClassType.translations as stored (JSON, may be null). */
  translations?: unknown;
};

/**
 * Builds the class tree in legend order. `classTypes` are the project's active classes:
 * a parent that is not among them (inactive) is ignored, so its children are treated
 * as top-level. `exclude` removes classes by name after the tree is built, so a class
 * keeps `hasChildren` and its children keep their `parent` even if it is excluded.
 * Names (never translations) are what `exclude`, `parent` and the options compare.
 */
export function toClassTree(classTypes: ClassRow[], exclude: string[] = []): ClassNode[] {
  const nameById = new Map(classTypes.map((c) => [c.id, c.name]));
  const parentIds = new Set(
    classTypes.flatMap((c) => (c.relatedId && nameById.has(c.relatedId) ? [c.relatedId] : []))
  );

  return sortByPosition(classTypes)
    .filter((c) => !exclude.includes(c.name))
    .map((c) => {
      const translations = readTranslations(c.translations);
      return {
        name: c.name,
        code: c.code,
        parent: (c.relatedId && nameById.get(c.relatedId)) || null,
        hasChildren: parentIds.has(c.id),
        ...(Object.keys(translations).length > 0 ? { translations } : {}),
      };
    });
}

/** The class hierarchy rules of a choice step (same fields as ClassHierarchyOptions). */
export type ClassHierarchyRules = {
  level?: "top";
  filterByExpert?: boolean;
  childrenOf?: string;
  includeParent?: boolean;
};

export type ClassStepOptions = {
  /** Class names to offer. Legend order; with includeParent the parent comes first. */
  names: string[];
  /** With includeParent: the parent offered as "no more specific", or null. */
  keptParent: string | null;
  /** True when filterByExpert hid classes; the step then offers "Show all classes". */
  filtered: boolean;
};

export function usesClassHierarchy(rules: ClassHierarchyRules): boolean {
  return !!(rules.level || rules.filterByExpert || rules.childrenOf || rules.includeParent);
}

function valueAtPath(data: unknown, path: string): unknown {
  return path.split(".").reduce<any>((current, key) => (current == null ? undefined : current[key]), data);
}

/** The top-level class a class belongs to, or null if the class is not in the tree. */
function topLevelOf(tree: ClassNode[], name: string): ClassNode | null {
  const byName = new Map(tree.map((c) => [c.name, c]));
  let node = byName.get(name);
  // Bounded walk: a broken parent chain cannot loop forever.
  for (let i = 0; node && node.parent && i < tree.length; i++) {
    const parent = byName.get(node.parent);
    if (!parent) break;
    node = parent;
  }
  return node && !node.parent ? node : null;
}

/**
 * The options of a choice step built from a class tree.
 *
 * - `childrenOf`: the children of the class found at that path in `data`, preceded by
 *   that class when `includeParent` is set.
 * - `level: "top"`: the classes without a parent. With `filterByExpert`, only those of
 *   the expert category's group: the expert class's top-level class has children
 *   (irregular) → the top-level classes with children; otherwise those without. No
 *   filter when there is no expert class, when it is not among the options (excluded,
 *   like "No crystal"), or when `showAll` is set.
 */
export function selectClassOptions(
  tree: ClassNode[],
  rules: ClassHierarchyRules,
  input: { expertClass: string | null; data: unknown; showAll?: boolean }
): ClassStepOptions {
  if (rules.childrenOf) {
    const value = valueAtPath(input.data, rules.childrenOf);
    const parent = typeof value === "string" ? tree.find((c) => c.name === value) ?? null : null;
    if (!parent) return { names: [], keptParent: null, filtered: false };

    const children = tree.filter((c) => c.parent === parent.name).map((c) => c.name);
    return rules.includeParent
      ? { names: [parent.name, ...children], keptParent: parent.name, filtered: false }
      : { names: children, keptParent: null, filtered: false };
  }

  const candidates = rules.level === "top" ? tree.filter((c) => !c.parent) : tree;
  const all = { names: candidates.map((c) => c.name), keptParent: null, filtered: false };

  if (!rules.filterByExpert || input.showAll || !input.expertClass) return all;

  const group = topLevelOf(tree, input.expertClass);
  if (!group || !candidates.includes(group)) return all;

  const names = candidates.filter((c) => c.hasChildren === group.hasChildren).map((c) => c.name);
  return { names, keptParent: null, filtered: names.length < candidates.length };
}

export type SuggestionSource = {
  by: "expert" | "model";
  /** Model confidence (0..1); null for the expert. */
  confidence: number | null;
  /** The exact suggested class when it is offered through its parent, else null. */
  via: string | null;
};

/** One suggestion button: the option it selects and every source that points to it. */
export type StepSuggestion = { value: string; sources: SuggestionSource[] };

/**
 * The suggestions a step can offer. A suggested class is offered if it is one of the
 * step's options, or else through its parent if the parent is (an irregular child in
 * the class step). Suggestions that land on the same option make one entry. Order:
 * as given (expert first, then the model's labels by rank).
 */
export function suggestionsForStep(
  suggestions: ClassSuggestion[],
  optionValues: string[],
  tree: ClassNode[]
): StepSuggestion[] {
  const offered = new Set(optionValues);
  const parentOf = new Map(tree.map((c) => [c.name, c.parent]));
  const result: StepSuggestion[] = [];

  for (const suggestion of suggestions) {
    let value: string | null = null;
    let via: string | null = null;

    if (offered.has(suggestion.name)) {
      value = suggestion.name;
    } else {
      const parent = parentOf.get(suggestion.name);
      if (parent && offered.has(parent)) {
        value = parent;
        via = suggestion.name;
      }
    }
    if (!value) continue;

    let entry = result.find((r) => r.value === value);
    if (!entry) {
      entry = { value, sources: [] };
      result.push(entry);
    }
    if (suggestion.expert) entry.sources.push({ by: "expert", confidence: null, via });
    if (suggestion.ml) entry.sources.push({ by: "model", confidence: suggestion.ml.confidence, via });
  }

  return result;
}