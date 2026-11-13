// Comparison of two annotation snapshots (F1-08).
//
// The history viewer compares any version of an image with the current one, and F1-09
// reuses the "class changed" rule (mainClassOf) to decide which quality votes to reset.
// Pure, with type-only imports, so client components can use it too.

import type { AnnotationSnapshot, SnapshotCrystal } from "@/lib/annotation-snapshot";

/** A top-level entry (a crystal, or the image-level answer) with its sub-categories. */
export type CrystalGroup = {
    crystal: SnapshotCrystal;
    /** Sub-categories nested by parentIndex, in save order. */
    subcategories: SnapshotCrystal[];
};

export type ChangedField = "class" | "quality" | "subcategories" | "region";

export type CrystalChange =
    | { kind: "added"; after: CrystalGroup }
    | { kind: "removed"; before: CrystalGroup }
    | { kind: "changed"; before: CrystalGroup; after: CrystalGroup; fields: ChangedField[] }
    | { kind: "same"; crystal: CrystalGroup };

/**
 * Top-level entries of a snapshot with their sub-categories, in save order.
 * Nesting uses parentIndex, never parentKey: parentKey is null for anything saved
 * before F1-07. A sub-category of a sub-category goes to its root crystal.
 */
export function groupCrystals(snapshot: AnnotationSnapshot): CrystalGroup[] {
    const { crystals } = snapshot;
    const groups = new Map<number, CrystalGroup>();

    crystals.forEach((crystal, index) => {
        if (crystal.parentIndex === null) groups.set(index, { crystal, subcategories: [] });
    });
    crystals.forEach((crystal, index) => {
        if (crystal.parentIndex === null) return;
        // An entry whose chain does not reach a top-level one is dropped; buildSnapshot
        // never writes one (an unknown parent becomes top-level there).
        groups.get(rootIndex(crystals, index))?.subcategories.push(crystal);
    });

    return Array.from(groups.values());
}

function rootIndex(crystals: SnapshotCrystal[], index: number): number {
    let current = index;
    for (let steps = 0; steps <= crystals.length; steps++) {
        const parent = crystals[current]?.parentIndex;
        if (parent === undefined) return -1;
        if (parent === null) return current;
        current = parent;
    }
    return -1; // a cycle
}

/** The rank-1 class as compared: its code, or its name when it has none. */
export function mainClassOf(crystal: SnapshotCrystal): string | null {
    const [first] = [...crystal.classes].sort((a, b) => a.rank - b.rank);
    return first ? first.code ?? first.name : null;
}

/**
 * Canonical form of a region, for equality: every number rounded to 1 px and object
 * keys sorted, so it works for rectangles and polygons alike. Null when nothing was drawn.
 */
export function regionKey(area: unknown): string | null {
    if (area === null || area === undefined) return null;
    return JSON.stringify(normalize(area));
}

function normalize(value: unknown): unknown {
    // `|| 0` turns -0 into 0, so -0.4 and 0.2 compare equal.
    if (typeof value === "number") return Math.round(value) || 0;
    if (Array.isArray(value)) return value.map(normalize);
    if (value !== null && typeof value === "object") {
        const record = value as Record<string, unknown>;
        return Object.fromEntries(
            Object.keys(record)
                .sort()
                .map((key) => [key, normalize(record[key])])
        );
    }
    return value;
}

/**
 * What changed from `before` to `after`, one entry per top-level crystal: first the
 * entries of `after` in its order (same, changed or added), then the removed ones in
 * the order of `before`.
 *
 * Matching, in this order (each crystal matches at most once):
 * 1. same crystalKey (the same drawn area);
 * 2. when either side has no key (saved before F1-07): same region, rounded to 1 px;
 * 3. image-level answers (no area) match each other.
 * Two crystals with different keys never match, even with the same region: a key only
 * changes when the area is redrawn. parentIndex is never used across snapshots.
 */
export function compareSnapshots(
    before: AnnotationSnapshot,
    after: AnnotationSnapshot
): CrystalChange[] {
    const beforeGroups = groupCrystals(before);
    const afterGroups = groupCrystals(after);
    const matchOf = new Map<CrystalGroup, CrystalGroup>(); // after → before
    const matched = new Set<CrystalGroup>(); // before groups already taken

    const pair = (test: (b: SnapshotCrystal, a: SnapshotCrystal) => boolean) => {
        for (const a of afterGroups) {
            if (matchOf.has(a)) continue;
            const b = beforeGroups.find((g) => !matched.has(g) && test(g.crystal, a.crystal));
            if (b) {
                matchOf.set(a, b);
                matched.add(b);
            }
        }
    };

    pair((b, a) => a.crystalKey !== null && b.crystalKey === a.crystalKey);
    pair(
        (b, a) =>
            (a.crystalKey === null || b.crystalKey === null) &&
            hasArea(a) &&
            hasArea(b) &&
            regionKey(a.area) === regionKey(b.area)
    );
    pair((b, a) => !hasArea(a) && !hasArea(b));

    const changes: CrystalChange[] = afterGroups.map((a): CrystalChange => {
        const b = matchOf.get(a);
        if (!b) return { kind: "added", after: a };
        const fields = changedFields(b, a);
        return fields.length > 0
            ? { kind: "changed", before: b, after: a, fields }
            : { kind: "same", crystal: a };
    });
    for (const b of beforeGroups) {
        if (!matched.has(b)) changes.push({ kind: "removed", before: b });
    }
    return changes;
}

function hasArea(crystal: SnapshotCrystal): boolean {
    return crystal.area !== null && crystal.area !== undefined;
}

function changedFields(before: CrystalGroup, after: CrystalGroup): ChangedField[] {
    const fields: ChangedField[] = [];
    if (mainClassOf(before.crystal) !== mainClassOf(after.crystal)) fields.push("class");
    // As stored: a version saved with YAML 1.2.0 may have a quality on an irregular
    // crystal (decision 26); it shows as a change, which is what happened to the data.
    if ((before.crystal.quality ?? null) !== (after.crystal.quality ?? null)) fields.push("quality");
    if (subcategoryClasses(before) !== subcategoryClasses(after)) fields.push("subcategories");
    // Only for a key match whose area changed, which today's save never writes (a key
    // changes with its area); kept so a real difference is never reported as "same".
    if (regionKey(before.crystal.area) !== regionKey(after.crystal.area)) fields.push("region");
    return fields;
}

/** Rank-1 classes of the sub-categories, order ignored, repeats counted. */
function subcategoryClasses(group: CrystalGroup): string {
    return JSON.stringify(group.subcategories.map((s) => mainClassOf(s) ?? "").sort());
}