// Quality voting (F1-09): the pure rules. The experts of a project (role USER) vote on
// the quality of each regular crystal; the final quality is the value with the most votes.
// Type-only imports plus annotation-compare (pure), so client components can use it too.

import { groupCrystals, mainClassOf } from "@/lib/annotation-compare";
import type { AnnotationSnapshot } from "@/lib/annotation-snapshot";

/** The values a crystal's quality can take, as the workflow stores them. */
export const QUALITY_VALUES = ["low", "medium", "high"] as const;
export type QualityValue = (typeof QUALITY_VALUES)[number];

export function isQualityValue(value: unknown): value is QualityValue {
    return typeof value === "string" && (QUALITY_VALUES as readonly string[]).includes(value);
}

export type VoteTally = {
    low: number;
    medium: number;
    high: number;
    total: number;
    /** The value with the most votes; "undecided" on a tie for first place; null without votes. */
    final: QualityValue | "undecided" | null;
};

/** Counts the active votes of one crystal. Values that are not a quality are ignored. */
export function tally(values: readonly string[]): VoteTally {
    const counts: Record<QualityValue, number> = { low: 0, medium: 0, high: 0 };
    for (const value of values) {
        if (isQualityValue(value)) counts[value] += 1;
    }

    const total = counts.low + counts.medium + counts.high;
    const most = Math.max(counts.low, counts.medium, counts.high);
    const leaders = QUALITY_VALUES.filter((value) => counts[value] === most);
    const final = total === 0 ? null : leaders.length === 1 ? leaders[0] : "undecided";

    return { ...counts, total, final };
}

/**
 * Crystal keys whose votes a save must reset (decision 14): `before` is the version
 * being replaced, `after` the one being saved. A crystal keeps its votes only when the
 * new version has the same key (the region was not redrawn) with the same rank-1
 * class. Redrawn (new key), removed, or class changed: its key is returned.
 *
 * A change of quality alone keeps the votes: the annotator's quality is one vote among
 * the others. Sub-categories and entries without a key are never voted on, so they are
 * not listed.
 */
export function votesToReset(before: AnnotationSnapshot, after: AnnotationSnapshot): string[] {
    const classAfter = new Map<string, string | null>();
    for (const { crystal } of groupCrystals(after)) {
        if (crystal.crystalKey !== null) classAfter.set(crystal.crystalKey, mainClassOf(crystal));
    }

    const reset: string[] = [];
    for (const { crystal } of groupCrystals(before)) {
        const key = crystal.crystalKey;
        if (key === null) continue;
        const kept = classAfter.has(key) && classAfter.get(key) === mainClassOf(crystal);
        if (!kept) reset.push(key);
    }
    return reset;
}

/**
 * The votes a save casts for the person saving ("the annotator's quality is their
 * vote"): one per crystal of `after` that has a key and a quality, when the crystal is
 * new or redrawn, its class changed (its votes were just reset), or its quality changed.
 * An untouched crystal casts nothing, so saving an image never overwrites a vote the
 * person gave from the quality panel.
 */
export function votesToCast(
    before: AnnotationSnapshot,
    after: AnnotationSnapshot
): Array<{ crystalKey: string; value: QualityValue }> {
    const previous = new Map<string, { mainClass: string | null; quality: string | null }>();
    for (const { crystal } of groupCrystals(before)) {
        if (crystal.crystalKey !== null) {
            previous.set(crystal.crystalKey, {
                mainClass: mainClassOf(crystal),
                quality: crystal.quality ?? null,
            });
        }
    }

    const cast: Array<{ crystalKey: string; value: QualityValue }> = [];
    for (const { crystal } of groupCrystals(after)) {
        const { crystalKey, quality } = crystal;
        if (crystalKey === null || !isQualityValue(quality)) continue;
        const was = previous.get(crystalKey);
        const untouched =
            was !== undefined && was.mainClass === mainClassOf(crystal) && was.quality === quality;
        if (!untouched) cast.push({ crystalKey, value: quality });
    }
    return cast;
}