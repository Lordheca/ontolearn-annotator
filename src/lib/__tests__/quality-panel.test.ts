import { describe, expect, it } from 'vitest';
import { CLASS_PALETTE, type StyledClass } from '../annotation-style';
import { panelCrystals, type PanelAnnotationRow } from '../quality-panel';

const at = (s: number) => new Date(Date.UTC(2026, 10, 13, 0, 0, s));
const hex = { name: 'Hexagon', code: '1.2', translations: { ja: '六角形' } };
const si = { name: 'Singular Irregular', code: '1.7' };
const legend: StyledClass[] = [
    { name: 'Microparticle', code: '1.1' },
    { name: 'Hexagon', code: '1.2' },
    { name: 'Singular Irregular', code: '1.7' },
];

function row(over: Partial<PanelAnnotationRow> & { id: string }): PanelAnnotationRow {
    return {
        crystalKey: null,
        parentAnnotationId: null,
        areaOfInterestId: `aoi-${over.id}`,
        quality: null,
        createdAt: at(0),
        annotationTypes: [],
        ...over,
    };
}

describe('panelCrystals', () => {
    it('lists the regular crystals with their number, class and colour, in drawing order', () => {
        const { crystals, needsSave } = panelCrystals(
            [
                // Out of order on purpose.
                row({ id: 'c', crystalKey: 'k-c', quality: 'low', createdAt: at(3), annotationTypes: [{ rank: 1, classType: hex }] }),
                row({ id: 'a', crystalKey: 'k-a', quality: 'high', createdAt: at(1), annotationTypes: [{ rank: 2, classType: si }, { rank: 1, classType: hex }] }),
                row({ id: 'b', crystalKey: 'k-b', createdAt: at(2), annotationTypes: [{ rank: 1, classType: si }] }),
                row({ id: 's', crystalKey: 'k-s', parentAnnotationId: 'b', quality: 'low', createdAt: at(2.5), annotationTypes: [{ rank: 1, classType: hex }] }),
            ],
            legend
        );

        expect(needsSave).toBe(false);
        // The irregular crystal (no quality) is not listed but keeps its number.
        expect(crystals).toEqual([
            { crystalKey: 'k-a', number: 1, cls: { name: 'Hexagon', code: '1.2', translations: { ja: '六角形' } }, color: CLASS_PALETTE[1] },
            { crystalKey: 'k-c', number: 3, cls: { name: 'Hexagon', code: '1.2', translations: { ja: '六角形' } }, color: CLASS_PALETTE[1] },
        ]);
    });

    it('flags crystals saved before F1-07 (a quality but no key) and does not list them', () => {
        const result = panelCrystals(
            [row({ id: 'old', quality: 'high', annotationTypes: [{ rank: 1, classType: hex }] })],
            legend
        );
        expect(result).toEqual({ crystals: [], needsSave: true });
    });

    it('ignores image-level answers and is empty without annotations', () => {
        expect(panelCrystals([], legend)).toEqual({ crystals: [], needsSave: false });
        expect(
            panelCrystals([row({ id: 'img', areaOfInterestId: null, quality: 'high' })], legend)
        ).toEqual({ crystals: [], needsSave: false });
    });
});