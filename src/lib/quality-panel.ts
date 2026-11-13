// What the quality panel of the Annotator page shows (F1-09): the image's crystals that
// can be voted on, numbered as they were drawn. Pure; the votes themselves come from
// GET /api/projects/[slug]/data-files/[dataFileId]/quality-votes.

import { classColor, type StyledClass } from "@/lib/annotation-style";

/** One USER annotation of the image, as the Annotator page loads it. */
export type PanelAnnotationRow = {
    id: string;
    crystalKey: string | null;
    parentAnnotationId: string | null;
    areaOfInterestId: string | null;
    quality: string | null;
    createdAt: Date;
    annotationTypes: { rank: number; classType: { name: string; code: string | null; translations?: unknown } }[];
};

export type PanelCrystal = {
    crystalKey: string;
    /** Position among the image's crystals, in the order they were drawn (1 = first). */
    number: number;
    /** The crystal's class, for its label; null if it has none. */
    cls: StyledClass | null;
    /** The class colour, as in the regions and the legend. */
    color: string;
};

/**
 * The crystals to list in the panel, with the same rule as the vote routes: a drawn
 * crystal (not a sub-category) with a key and a quality. `needsSave` is true when a
 * crystal with a quality has no key: it was saved before F1-07 and cannot be voted on
 * until the image is saved again.
 */
export function panelCrystals(
    annotations: PanelAnnotationRow[],
    legendClasses: StyledClass[]
): { crystals: PanelCrystal[]; needsSave: boolean } {
    const drawn = annotations
        .filter((a) => a.parentAnnotationId === null && a.areaOfInterestId !== null)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));

    const crystals: PanelCrystal[] = [];
    let needsSave = false;

    drawn.forEach((annotation, index) => {
        if (annotation.quality === null) return;
        if (annotation.crystalKey === null) {
            needsSave = true;
            return;
        }
        const first = [...annotation.annotationTypes].sort((a, b) => a.rank - b.rank)[0];
        const cls: StyledClass | null = first
            ? {
                name: first.classType.name,
                code: first.classType.code ?? null,
                translations: first.classType.translations,
            }
            : null;
        crystals.push({
            crystalKey: annotation.crystalKey,
            number: index + 1,
            cls,
            color: classColor(cls, legendClasses),
        });
    });

    return { crystals, needsSave };
}