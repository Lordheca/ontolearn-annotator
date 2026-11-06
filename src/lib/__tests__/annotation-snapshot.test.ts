import { describe, expect, it } from 'vitest';
import type { PrismaTx } from '../annotations';
import {
    buildSnapshot,
    snapshotUserAnnotations,
    type UserAnnotationRow,
} from '../annotation-snapshot';

const at = (s: number) => new Date(Date.UTC(2026, 10, 6, 0, 0, s));
const hex = { code: '1.2', name: 'Hexagon' };
const si = { code: '1.7', name: 'Singular Irregular' };
const den = { code: null, name: 'Dendrite' }; // typed by hand: no code

function row(over: Partial<UserAnnotationRow> & { id: string }): UserAnnotationRow {
    return {
        crystalKey: null,
        parentAnnotationId: null,
        quality: null,
        userId: 'user-1',
        createdAt: at(0),
        areaOfInterest: null,
        annotationTypes: [],
        ...over,
    };
}

/** A regular crystal with a quality, an irregular one with one sub-section. */
const rows: UserAnnotationRow[] = [
    row({
        id: 'a1',
        crystalKey: 'select_crystal_area-1',
        quality: 'high',
        createdAt: at(1),
        areaOfInterest: { area: { x: 1, y: 0, w: 10, h: 10 } },
        annotationTypes: [{ rank: 1, classType: hex }],
    }),
    row({
        id: 'a2',
        crystalKey: 'select_crystal_area-2',
        createdAt: at(2),
        areaOfInterest: { area: { x: 2, y: 0, w: 10, h: 10 } },
        annotationTypes: [{ rank: 1, classType: si }],
    }),
    row({
        id: 'a3',
        crystalKey: 'select_subsection_area-3',
        parentAnnotationId: 'a2',
        createdAt: at(3),
        areaOfInterest: { area: { x: 3, y: 0, w: 5, h: 5 } },
        // Out of order on purpose: the snapshot sorts by rank.
        annotationTypes: [
            { rank: 2, classType: den },
            { rank: 1, classType: hex },
        ],
    }),
];

describe('buildSnapshot', () => {
    it('keeps keys, regions, classes by code and name, quality and nesting', () => {
        expect(buildSnapshot(rows)).toEqual({
            format: 1,
            crystals: [
                {
                    crystalKey: 'select_crystal_area-1',
                    parentKey: null,
                    parentIndex: null,
                    area: { x: 1, y: 0, w: 10, h: 10 },
                    classes: [{ code: '1.2', name: 'Hexagon', rank: 1 }],
                    quality: 'high',
                },
                {
                    crystalKey: 'select_crystal_area-2',
                    parentKey: null,
                    parentIndex: null,
                    area: { x: 2, y: 0, w: 10, h: 10 },
                    classes: [{ code: '1.7', name: 'Singular Irregular', rank: 1 }],
                    quality: null,
                },
                {
                    crystalKey: 'select_subsection_area-3',
                    parentKey: 'select_crystal_area-2',
                    parentIndex: 1,
                    area: { x: 3, y: 0, w: 5, h: 5 },
                    classes: [
                        { code: '1.2', name: 'Hexagon', rank: 1 },
                        { code: null, name: 'Dendrite', rank: 2 },
                    ],
                    quality: null,
                },
            ],
        });
    });

    it('an image-level answer has no area and no key', () => {
        const [crystal] = buildSnapshot([
            row({ id: 'g1', annotationTypes: [{ rank: 1, classType: { code: '3', name: 'No crystal' } }] }),
        ]).crystals;
        expect(crystal.area).toBeNull();
        expect(crystal.crystalKey).toBeNull();
        expect(crystal.classes).toEqual([{ code: '3', name: 'No crystal', rank: 1 }]);
    });

    it('pre-F1-07 rows (no keys): sub-sections are still nested by parentIndex', () => {
        const legacy = rows.map((r) => ({ ...r, crystalKey: null }));
        const { crystals } = buildSnapshot(legacy);
        expect(crystals.map((c) => c.crystalKey)).toEqual([null, null, null]);
        expect(crystals[2].parentKey).toBeNull();
        expect(crystals[2].parentIndex).toBe(1);
    });

    it('a parent that is not among the rows leaves the sub-section unnested', () => {
        const [orphan] = buildSnapshot([row({ id: 'x', parentAnnotationId: 'gone' })]).crystals;
        expect(orphan.parentIndex).toBeNull();
        expect(orphan.parentKey).toBeNull();
    });

    it('no annotations: an empty snapshot', () => {
        expect(buildSnapshot([])).toEqual({ format: 1, crystals: [] });
    });
});

describe('snapshotUserAnnotations', () => {
    it('reads only the USER annotations of the image, in save order', async () => {
        let query: any;
        const tx = {
            annotation: {
                findMany: async (args: any) => {
                    query = args;
                    return rows;
                },
            },
        } as unknown as PrismaTx;

        const snapshot = await snapshotUserAnnotations(tx, 'image-1');

        expect(query.where).toEqual({ dataFileId: 'image-1', author: 'USER' });
        expect(query.orderBy).toEqual([{ createdAt: 'asc' }, { id: 'asc' }]);
        expect(snapshot.crystals).toHaveLength(3);
    });
});