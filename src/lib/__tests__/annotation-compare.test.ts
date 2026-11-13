import { describe, expect, it } from 'vitest';
import type { AnnotationSnapshot, SnapshotCrystal } from '../annotation-snapshot';
import {
    compareSnapshots,
    groupCrystals,
    mainClassOf,
    regionKey,
    type CrystalChange,
    type CrystalGroup,
} from '../annotation-compare';

type Cls = { code: string | null; name: string };

const hex: Cls = { code: '1.2', name: 'Hexagon' };
const other: Cls = { code: '1.3', name: 'Other regular' };
const si: Cls = { code: '1.7', name: 'Singular Irregular' };
const mi: Cls = { code: '2.4', name: 'Multiple Irregulars' };
const den: Cls = { code: null, name: 'Dendrite' }; // typed by hand: no code
const noCrystal: Cls = { code: null, name: 'No crystal' };

const box = (x: number, size = 10) => ({ x, y: 0, width: size, height: size });

/** A top-level entry; classes are ranked in the order given. */
function c(
    key: string | null,
    area: unknown,
    classes: Cls[],
    extra: Partial<SnapshotCrystal> = {}
): SnapshotCrystal {
    return {
        crystalKey: key,
        parentKey: null,
        parentIndex: null,
        area,
        classes: classes.map((cls, i) => ({ ...cls, rank: i + 1 })),
        quality: null,
        ...extra,
    };
}

/** A sub-category of the entry at `parentIndex`. */
const sub = (
    key: string | null,
    parentIndex: number,
    parentKey: string | null,
    area: unknown,
    classes: Cls[]
) => c(key, area, classes, { parentIndex, parentKey });

const snap = (...crystals: SnapshotCrystal[]): AnnotationSnapshot => ({ format: 1, crystals });

const label = (g: CrystalGroup) => g.crystal.crystalKey ?? regionKey(g.crystal.area) ?? 'image';

/** One readable line per change, to compare whole results at once. */
function summary(changes: CrystalChange[]): string[] {
    return changes.map((ch) => {
        switch (ch.kind) {
            case 'added':
                return `added ${label(ch.after)}`;
            case 'removed':
                return `removed ${label(ch.before)}`;
            case 'same':
                return `same ${label(ch.crystal)}`;
            case 'changed':
                return `changed ${label(ch.after)} [${ch.fields.join(',')}]`;
        }
    });
}

describe('compareSnapshots', () => {
    it('flags exactly an added, a removed, a class change and a quality change (§7 seeded case)', () => {
        const before = snap(
            c('a', box(0), [hex], { quality: 'high' }),
            c('b', box(20), [hex], { quality: 'low' }),
            c('c', box(40), [hex], { quality: 'medium' }),
            c('d', box(60), [si]),
            sub('d-1', 3, 'd', box(62, 4), [den])
        );
        const after = snap(
            c('a', box(0), [hex], { quality: 'high' }),
            c('b', box(20), [hex], { quality: 'high' }),
            c('c', box(40), [other], { quality: 'medium' }),
            c('e', box(80), [hex], { quality: 'low' })
        );

        expect(summary(compareSnapshots(before, after))).toEqual([
            'same a',
            'changed b [quality]',
            'changed c [class]',
            'added e',
            'removed d',
        ]);
    });

    it('reports nothing but "same" for identical snapshots, and nothing for two empty ones', () => {
        const s = snap(c('a', box(0), [si]), sub('a-1', 0, 'a', box(1, 4), [den]));
        expect(summary(compareSnapshots(s, s))).toEqual(['same a']);
        expect(compareSnapshots(snap(), snap())).toEqual([]);
    });

    it('reports every crystal as added when the version before was empty', () => {
        const after = snap(c('a', box(0), [hex]), c('b', box(20), [si]));
        expect(summary(compareSnapshots(snap(), after))).toEqual(['added a', 'added b']);
    });

    it('keeps the groups in the result, sub-categories included', () => {
        const before = snap(c('a', box(0), [mi]), sub('a-1', 0, 'a', box(1, 4), [den]));
        const after = snap(c('a', box(0), [mi]), sub('a-1', 0, 'a', box(1, 4), [hex]));
        const [change] = compareSnapshots(before, after);

        expect(change.kind).toBe('changed');
        if (change.kind !== 'changed') return;
        expect(change.fields).toEqual(['subcategories']);
        expect(change.before.subcategories.map(mainClassOf)).toEqual(['Dendrite']);
        expect(change.after.subcategories.map(mainClassOf)).toEqual(['1.2']);
    });

    describe('class', () => {
        it('compares the rank-1 class only', () => {
            const before = snap(c('a', box(0), [hex, si]));
            const after = snap(c('a', box(0), [hex, mi]));
            expect(summary(compareSnapshots(before, after))).toEqual(['same a']);
        });

        it('compares by name when the class has no code', () => {
            const sameName = compareSnapshots(snap(c('a', box(0), [den])), snap(c('a', box(0), [den])));
            const otherName = compareSnapshots(snap(c('a', box(0), [den])), snap(c('a', box(0), [hex])));
            expect(summary(sameName)).toEqual(['same a']);
            expect(summary(otherName)).toEqual(['changed a [class]']);
        });
    });

    describe('sub-categories', () => {
        it('flags an added or removed sub-category', () => {
            const one = snap(c('a', box(0), [mi]), sub('a-1', 0, 'a', box(1, 4), [den]));
            const two = snap(
                c('a', box(0), [mi]),
                sub('a-1', 0, 'a', box(1, 4), [den]),
                sub('a-2', 0, 'a', box(5, 4), [den])
            );
            // Repeats count: one Dendrite → two Dendrites is a change.
            expect(summary(compareSnapshots(one, two))).toEqual(['changed a [subcategories]']);
            expect(summary(compareSnapshots(two, one))).toEqual(['changed a [subcategories]']);
        });

        it('ignores the order of the sub-categories', () => {
            const before = snap(
                c('a', box(0), [mi]),
                sub('a-1', 0, 'a', box(1, 4), [den]),
                sub('a-2', 0, 'a', box(5, 4), [hex])
            );
            const after = snap(
                c('a', box(0), [mi]),
                sub('a-2', 0, 'a', box(5, 4), [hex]),
                sub('a-1', 0, 'a', box(1, 4), [den])
            );
            expect(summary(compareSnapshots(before, after))).toEqual(['same a']);
        });

        it('does not compare sub-categories as crystals of their own', () => {
            // The sub-category is redrawn (new key): its crystal is unchanged.
            const before = snap(c('a', box(0), [mi]), sub('a-1', 0, 'a', box(1, 4), [den]));
            const after = snap(c('a', box(0), [mi]), sub('a-9', 0, 'a', box(3, 4), [den]));
            expect(summary(compareSnapshots(before, after))).toEqual(['same a']);
        });
    });

    it('matches by key, not by position, when a crystal before it was removed', () => {
        const before = snap(
            c('x', box(0), [hex]),
            c('b', box(20), [mi]),
            sub('b-1', 1, 'b', box(21, 4), [den])
        );
        // B moved from index 1 to 0: its sub-category's parentIndex changed with it.
        const after = snap(c('b', box(20), [mi]), sub('b-1', 0, 'b', box(21, 4), [den]));
        expect(summary(compareSnapshots(before, after))).toEqual(['same b', 'removed x']);
    });

    describe('versions without keys (saved before F1-07)', () => {
        it('matches by region and nests sub-categories by parentIndex', () => {
            const before = snap(
                c(null, box(0), [hex], { quality: 'high' }),
                c(null, box(20.4), [mi]),
                sub(null, 1, null, box(21, 4), [den])
            );
            const after = snap(
                c('a', box(0), [hex], { quality: 'low' }),
                c('b', box(20), [mi]),
                sub('b-1', 1, 'b', box(21, 4), [den])
            );
            const changes = compareSnapshots(before, after);

            expect(summary(changes)).toEqual(['changed a [quality]', 'same b']);
            const b = changes[1];
            expect(b.kind === 'same' && b.crystal.subcategories).toHaveLength(1);
        });

        it('does not match regions that differ after rounding to 1 px', () => {
            const before = snap(c(null, box(10.6), [hex]));
            const after = snap(c('a', box(10), [hex]));
            const r = regionKey(box(10.6));
            expect(summary(compareSnapshots(before, after))).toEqual(['added a', `removed ${r}`]);
        });

        it('matches polygons by their rounded points', () => {
            const before = snap(c(null, [[0.2, 0], [10, 0.4], [5, 9.6]], [si]));
            const after = snap(c('a', [[0, 0], [10, 0], [5, 10]], [si]));
            expect(summary(compareSnapshots(before, after))).toEqual(['same a']);
        });

        it('matches each crystal once when two have the same region', () => {
            const before = snap(c(null, box(0), [hex]), c(null, box(0), [si]));
            const after = snap(c('a', box(0), [hex]));
            const r = regionKey(box(0));
            expect(summary(compareSnapshots(before, after))).toEqual(['same a', `removed ${r}`]);
        });
    });

    it('treats a redrawn crystal (new key, same region) as removed and added', () => {
        const before = snap(c('a', box(0), [hex]));
        const after = snap(c('a2', box(0), [hex]));
        expect(summary(compareSnapshots(before, after))).toEqual(['added a2', 'removed a']);
    });

    describe('image-level answers (nothing drawn)', () => {
        it('match each other', () => {
            const before = snap(c(null, null, [noCrystal]));
            const after = snap(c(null, null, [noCrystal]));
            expect(summary(compareSnapshots(before, after))).toEqual(['same image']);
        });

        it('"No crystal" then a crystal drawn: the crystal is added, the answer removed', () => {
            const before = snap(c(null, null, [noCrystal]));
            const after = snap(c('a', box(0), [hex]));
            expect(summary(compareSnapshots(before, after))).toEqual(['added a', 'removed image']);
        });
    });

    it('shows a quality kept from YAML 1.2.0 on an irregular crystal as a change (decision 26)', () => {
        const before = snap(c('a', box(0), [si], { quality: 'medium' }));
        const after = snap(c('a', box(0), [si]));
        expect(summary(compareSnapshots(before, after))).toEqual(['changed a [quality]']);
    });

    it('flags "region" when the same key comes with a different area', () => {
        const before = snap(c('a', box(0), [hex]));
        const after = snap(c('a', box(5), [hex]));
        expect(summary(compareSnapshots(before, after))).toEqual(['changed a [region]']);
    });
});

describe('groupCrystals', () => {
    it('nests by parentIndex even when parentKey is null', () => {
        const groups = groupCrystals(
            snap(
                c(null, box(0), [hex]),
                c(null, box(20), [mi]),
                sub(null, 1, null, box(21, 4), [den]),
                sub(null, 1, null, box(25, 4), [hex])
            )
        );
        expect(groups.map((g) => g.subcategories.length)).toEqual([0, 2]);
    });

    it('puts a sub-category of a sub-category under its root crystal', () => {
        const groups = groupCrystals(
            snap(
                c('a', box(0), [mi]),
                sub('a-1', 0, 'a', box(1, 4), [si]),
                sub('a-1-1', 1, 'a-1', box(2, 2), [den])
            )
        );
        expect(groups).toHaveLength(1);
        expect(groups[0].subcategories.map(mainClassOf)).toEqual(['1.7', 'Dendrite']);
    });

    it('drops an entry whose parentIndex points nowhere', () => {
        const groups = groupCrystals(snap(c('a', box(0), [hex]), sub('x', 7, null, box(1, 4), [den])));
        expect(groups).toHaveLength(1);
        expect(groups[0].subcategories).toEqual([]);
    });
});

describe('regionKey', () => {
    it('ignores key order and rounds to 1 px', () => {
        expect(regionKey({ y: 0.4, x: 10.2, width: 5, height: 5 })).toBe(
            regionKey({ x: 10, y: 0, width: 5, height: 5 })
        );
    });

    it('is null when nothing was drawn', () => {
        expect(regionKey(null)).toBeNull();
        expect(regionKey(undefined)).toBeNull();
    });
});

describe('mainClassOf', () => {
    it('takes the lowest rank whatever the order, and is null without classes', () => {
        const crystal = c('a', box(0), []);
        crystal.classes = [
            { ...si, rank: 2 },
            { ...hex, rank: 1 },
        ];
        expect(mainClassOf(crystal)).toBe('1.2');
        expect(mainClassOf(c('b', box(0), []))).toBeNull();
    });
});