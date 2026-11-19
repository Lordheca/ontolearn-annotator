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

/** One votable crystal of an image, as one person may see it in the Annotations table. */
export type CrystalQuality = {
    crystalKey: string;
    /** Number of active votes: always visible. */
    total: number;
    /**
     * The final quality; null without votes, or while the viewer may not see it yet:
     * a USER sees it only after voting on that crystal, an ADMIN always (decision 13).
     */
    final: VoteTally["final"];
    /** There are votes, but the viewer may not see the result yet. */
    hidden: boolean;
};

export type ImageQualities = {
    crystals: CrystalQuality[];
    /** At least one crystal whose result the viewer can see is "undecided". */
    hasUndecided: boolean;
};

/**
 * The quality of each votable crystal of one image for the Annotations table (F1-09
 * step 5). `crystalKeys` are the image's votable crystals in save order; `votes` its
 * active votes (votes of other keys are ignored). Hidden results never count as
 * undecided, so the filter cannot reveal what the column hides.
 */
export function summarizeImageQualities(
    crystalKeys: readonly string[],
    votes: ReadonlyArray<{ crystalKey: string; userId: string; value: string }>,
    viewer: { userId: string; seesAll: boolean }
): ImageQualities {
    const crystals = crystalKeys.map((crystalKey) => {
        const crystalVotes = votes.filter((vote) => vote.crystalKey === crystalKey);
        const counted = tally(crystalVotes.map((vote) => vote.value));
        const visible = viewer.seesAll || crystalVotes.some((vote) => vote.userId === viewer.userId);
        return {
            crystalKey,
            total: counted.total,
            final: visible ? counted.final : null,
            hidden: !visible && counted.total > 0,
        };
    });
    return { crystals, hasUndecided: crystals.some((crystal) => crystal.final === "undecided") };
}

/** The votes a crystal had when an edit reset them (redrawn, removed or class changed). */
export type ResetCrystalVotes = { crystalKey: string; tally: VoteTally };

/**
 * Reset votes grouped for the history (F1-09 step 5): revision number -> one entry per
 * crystal, with the tally the crystal had. `resetInRevision` is the revision that holds
 * the version the votes were cast on, so they are shown on that version. Votes without
 * one (reset on a first save, which cannot happen today) are left out. Crystals keep the
 * order of the votes given, so pass them oldest first.
 */
export function groupResetVotes(
    votes: ReadonlyArray<{ crystalKey: string; value: string; resetInRevision: number | null }>
): Map<number, ResetCrystalVotes[]> {
    const values = new Map<number, Map<string, string[]>>();
    for (const { crystalKey, value, resetInRevision } of votes) {
        if (resetInRevision === null) continue;
        const crystals = values.get(resetInRevision) ?? new Map<string, string[]>();
        crystals.set(crystalKey, [...(crystals.get(crystalKey) ?? []), value]);
        values.set(resetInRevision, crystals);
    }

    const result = new Map<number, ResetCrystalVotes[]>();
    values.forEach((crystals, revision) => {
        const entries: ResetCrystalVotes[] = [];
        crystals.forEach((crystalValues, crystalKey) => {
            entries.push({ crystalKey, tally: tally(crystalValues) });
        });
        result.set(revision, entries);
    });
    return result;
}