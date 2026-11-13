// Snapshot of an image's USER annotation (F1-07).
//
// A save copies the current version here before replacing it (AnnotationRevision.annotations),
// and the history viewer (F1-08) builds the current version with the same function to
// compare against. Classes are stored by code and name, not by id: a class can be renamed
// or deactivated after the version was saved.

import type { PrismaTx } from "@/lib/annotations";

/** Version of the snapshot's shape. Bump it if the shape changes. */
export const SNAPSHOT_FORMAT = 1;

export type SnapshotClass = { code: string | null; name: string; rank: number };

export type SnapshotCrystal = {
    /** Id of the crystal's area event; null for image-level answers and pre-F1-07 rows. */
    crystalKey: string | null;
    /** For a sub-section: its crystal's key (null if that crystal has none). */
    parentKey: string | null;
    /**
     * For a sub-section: index of its crystal in `crystals`. Unlike parentKey it is set
     * for annotations saved before F1-07 too, so a viewer can always nest sub-sections.
     */
    parentIndex: number | null;
    /** AreaOfInterest.area as stored; null for an image-level answer. */
    area: unknown | null;
    classes: SnapshotClass[];
    quality: string | null;
};

export type AnnotationSnapshot = { format: typeof SNAPSHOT_FORMAT; crystals: SnapshotCrystal[] };

/** What loadUserAnnotationRows reads: one USER annotation with its region and classes. */
export type UserAnnotationRow = {
    id: string;
    crystalKey: string | null;
    parentAnnotationId: string | null;
    quality: string | null;
    userId: string | null;
    createdAt: Date;
    areaOfInterest: { area: unknown } | null;
    annotationTypes: { rank: number; classType: { code: string | null; name: string } }[];
};

/** The image's USER annotations in save order (crystal, then its sub-sections, …). */
export async function loadUserAnnotationRows(
    tx: PrismaTx,
    dataFileId: string
): Promise<UserAnnotationRow[]> {
    return tx.annotation.findMany({
        where: { dataFileId, author: "USER" },
        // createdAt is the area event's time (or the first answer's, for an image-level
        // group), so this is the order the annotator worked in; id breaks ties.
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
            id: true,
            crystalKey: true,
            parentAnnotationId: true,
            quality: true,
            userId: true,
            createdAt: true,
            areaOfInterest: { select: { area: true } },
            annotationTypes: {
                orderBy: { rank: "asc" },
                select: { rank: true, classType: { select: { code: true, name: true } } },
            },
        },
    });
}

/** Pure: turns the rows into the stored snapshot shape. */
export function buildSnapshot(rows: UserAnnotationRow[]): AnnotationSnapshot {
    const indexById = new Map(rows.map((row, index) => [row.id, index]));

    const crystals = rows.map((row): SnapshotCrystal => {
        const parentIndex =
            row.parentAnnotationId !== null ? indexById.get(row.parentAnnotationId) ?? null : null;
        return {
            crystalKey: row.crystalKey,
            parentKey: parentIndex !== null ? rows[parentIndex].crystalKey : null,
            parentIndex,
            area: row.areaOfInterest?.area ?? null,
            classes: [...row.annotationTypes]
                .sort((a, b) => a.rank - b.rank)
                .map((t) => ({ code: t.classType.code, name: t.classType.name, rank: t.rank })),
            quality: row.quality,
        };
    });

    return { format: SNAPSHOT_FORMAT, crystals };
}

/** Snapshot of the image's current USER annotation (empty `crystals` if none). */
export async function snapshotUserAnnotations(
    tx: PrismaTx,
    dataFileId: string
): Promise<AnnotationSnapshot> {
    return buildSnapshot(await loadUserAnnotationRows(tx, dataFileId));
}