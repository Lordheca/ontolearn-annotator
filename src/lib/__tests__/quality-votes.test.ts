import { describe, expect, it } from 'vitest';
import type { AnnotationSnapshot, SnapshotCrystal } from '../annotation-snapshot';
import { isQualityValue, tally, votesToCast, votesToReset } from '../quality-votes';

type Cls = { code: string | null; name: string };

const hex: Cls = { code: '1.2', name: 'Hexagon' };
const other: Cls = { code: '1.3', name: 'Other regular' };
const si: Cls = { code: '1.7', name: 'Singular Irregular' };
const mi: Cls = { code: '2.4', name: 'Multiple Irregulars' };
const den: Cls = { code: null, name: 'Dendrite' };

const box = (x: number, size = 10) => ({ x, y: 0, width: size, height: size });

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

const sub = (key: string | null, parentIndex: number, parentKey: string | null, classes: Cls[]) =>
    c(key, box(1, 4), classes, { parentIndex, parentKey });

const snap = (...crystals: SnapshotCrystal[]): AnnotationSnapshot => ({ format: 1, crystals });

describe('tally', () => {
    it('has no final value without votes', () => {
        expect(tally([])).toEqual({ low: 0, medium: 0, high: 0, total: 0, final: null });
    });

    it('a single vote decides', () => {
        expect(tally(['high'])).toEqual({ low: 0, medium: 0, high: 1, total: 1, final: 'high' });
    });

    it('the value with the most votes wins, without needing more than half', () => {
        expect(tally(['low', 'low', 'medium', 'high']).final).toBe('low');
        expect(tally(['high', 'low', 'low'])).toMatchObject({ low: 2, high: 1, total: 3, final: 'low' });
    });

    it('is undecided on a tie for first place', () => {
        expect(tally(['high', 'low']).final).toBe('undecided');
        expect(tally(['low', 'medium', 'high']).final).toBe('undecided');
        expect(tally(['low', 'low', 'high', 'high', 'medium']).final).toBe('undecided');
    });

    it('a new vote breaks the tie', () => {
        expect(tally(['high', 'low', 'low']).final).toBe('low');
    });

    it('ignores values that are not a quality', () => {
        expect(tally(['high', 'HIGH', '', 'excellent'])).toEqual({
            low: 0,
            medium: 0,
            high: 1,
            total: 1,
            final: 'high',
        });
    });
});

describe('isQualityValue', () => {
    it('accepts only low, medium and high', () => {
        expect(['low', 'medium', 'high'].every(isQualityValue)).toBe(true);
        expect([null, undefined, 3, 'High', ''].some(isQualityValue)).toBe(false);
    });
});

describe('votesToReset', () => {
    it('keeps the votes of a crystal with the same key and class', () => {
        const s = snap(c('a', box(0), [hex], { quality: 'high' }));
        expect(votesToReset(s, s)).toEqual([]);
    });

    it('keeps the votes when only the quality changes', () => {
        const before = snap(c('a', box(0), [hex], { quality: 'high' }), c('b', box(20), [hex], { quality: 'low' }));
        const after = snap(c('a', box(0), [hex], { quality: 'high' }), c('b', box(20), [hex], { quality: 'medium' }));
        expect(votesToReset(before, after)).toEqual([]);
    });

    it('resets when the class changes', () => {
        const before = snap(c('a', box(0), [hex]), c('b', box(20), [hex]));
        const after = snap(c('a', box(0), [other]), c('b', box(20), [hex]));
        expect(votesToReset(before, after)).toEqual(['a']);
    });

    it('resets when a regular crystal becomes irregular (decision 26)', () => {
        const before = snap(c('a', box(0), [hex], { quality: 'high' }));
        const after = snap(c('a', box(0), [si]));
        expect(votesToReset(before, after)).toEqual(['a']);
    });

    it('resets a redrawn crystal: the old key is gone even if the region is the same', () => {
        const before = snap(c('a', box(0), [hex]));
        const after = snap(c('a2', box(0), [hex]));
        expect(votesToReset(before, after)).toEqual(['a']);
    });

    it('resets a removed crystal, and everything when the new version is empty', () => {
        const before = snap(c('a', box(0), [hex]), c('b', box(20), [hex]));
        expect(votesToReset(before, snap(c('b', box(20), [hex])))).toEqual(['a']);
        expect(votesToReset(before, snap())).toEqual(['a', 'b']);
    });

    it('has nothing to reset for an added crystal or a first save', () => {
        const after = snap(c('a', box(0), [hex]), c('b', box(20), [hex]));
        expect(votesToReset(snap(c('a', box(0), [hex])), after)).toEqual([]);
        expect(votesToReset(snap(), after)).toEqual([]);
    });

    it('looks at the rank-1 class only', () => {
        const before = snap(c('a', box(0), [hex, si]));
        const after = snap(c('a', box(0), [hex, mi]));
        expect(votesToReset(before, after)).toEqual([]);
    });

    it('compares by name when the class has no code', () => {
        expect(votesToReset(snap(c('a', box(0), [den])), snap(c('a', box(0), [den])))).toEqual([]);
        expect(votesToReset(snap(c('a', box(0), [den])), snap(c('a', box(0), [hex])))).toEqual(['a']);
    });

    it('ignores crystals without a key and image-level answers', () => {
        const before = snap(c(null, box(0), [hex]), c(null, null, [den]));
        expect(votesToReset(before, snap())).toEqual([]);
    });

    it('ignores sub-categories: only their crystal counts', () => {
        const before = snap(c('a', box(0), [mi]), sub('a-1', 0, 'a', [den]));
        const after = snap(c('a', box(0), [mi]), sub('a-9', 0, 'a', [hex]));
        expect(votesToReset(before, after)).toEqual([]);
    });

    it('matches by key when positions shift', () => {
        const before = snap(c('x', box(0), [hex]), c('b', box(20), [hex]));
        const after = snap(c('b', box(20), [hex]));
        expect(votesToReset(before, after)).toEqual(['x']);
    });
});

describe('votesToCast', () => {
    it('casts the quality of every new crystal that has one', () => {
        const after = snap(
            c('a', box(0), [hex], { quality: 'high' }),
            c('b', box(20), [si]),
            sub('b-1', 1, 'b', [den])
        );
        expect(votesToCast(snap(), after)).toEqual([{ crystalKey: 'a', value: 'high' }]);
    });

    it('casts nothing for an untouched crystal', () => {
        const s = snap(c('a', box(0), [hex], { quality: 'high' }));
        expect(votesToCast(s, s)).toEqual([]);
    });

    it('casts when the quality changes', () => {
        const before = snap(c('a', box(0), [hex], { quality: 'high' }), c('b', box(20), [hex], { quality: 'low' }));
        const after = snap(c('a', box(0), [hex], { quality: 'high' }), c('b', box(20), [hex], { quality: 'medium' }));
        expect(votesToCast(before, after)).toEqual([{ crystalKey: 'b', value: 'medium' }]);
    });

    it('casts again when the class changes (the old votes are reset) or the crystal is redrawn', () => {
        const before = snap(c('a', box(0), [hex], { quality: 'high' }), c('b', box(20), [hex], { quality: 'low' }));
        const after = snap(c('a', box(0), [other], { quality: 'high' }), c('b2', box(20), [hex], { quality: 'low' }));
        expect(votesToCast(before, after)).toEqual([
            { crystalKey: 'a', value: 'high' },
            { crystalKey: 'b2', value: 'low' },
        ]);
    });

    it('casts nothing without a key, without a quality, or for a value that is not a quality', () => {
        const after = snap(
            c(null, box(0), [hex], { quality: 'high' }),
            c('b', box(20), [si]),
            c('c', box(40), [hex], { quality: 'excellent' })
        );
        expect(votesToCast(snap(), after)).toEqual([]);
    });
});