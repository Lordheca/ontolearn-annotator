/**
 * F1-04: an irregular crystal saved with a quality gets Annotation.quality; its
 * sub-sections do not. createUserAnnotations runs on a fake transaction that records
 * what would be written.
 */
import { describe, expect, it } from 'vitest';
import type { PrismaTx } from '../annotations';
import { createUserAnnotations, type WorkflowEvent } from '../workflow-save';

/** A fake tx: hands out ids and keeps every annotation row it was asked to create. */
function fakeTx() {
  let next = 0;
  const annotations: any[] = [];
  const tx = {
    areaOfInterest: { create: async ({ data }: any) => ({ id: `aoi-${++next}`, ...data }) },
    annotation: {
      create: async ({ data }: any) => {
        const row = { id: `ann-${++next}`, ...data };
        annotations.push(row);
        return row;
      },
    },
    annotationType: { create: async ({ data }: any) => ({ id: `at-${++next}`, ...data }) },
  } as unknown as PrismaTx;
  return { tx, annotations };
}

let clock = 0;
const event = (
  stateId: string,
  type: WorkflowEvent['type'],
  payload: any,
  loop?: { iteration: number }
): WorkflowEvent => ({
  id: `e${clock}`,
  stateId,
  type,
  timestamp: new Date(Date.UTC(2026, 9, 28, 0, 0, clock++)).toISOString(),
  payload,
  ...(loop ? { parentState: 'subsection_loop', iteration: loop.iteration } : {}),
});
const area = (x: number) => ({ coordinates: { x, y: 0, width: 10, height: 10 } });

/** The log of a v1.2.0 session: one regular crystal, one irregular refined to a child with two sub-sections. */
const EVENTS: WorkflowEvent[] = [
  event('select_crystal_area', 'area', area(1)),
  event('select_crystal_class', 'choice', { crystal: { class: 'Hexagon' } }),
  event('quality_assessment', 'choice', { crystal: { quality: 'high' } }),
  event('ask_more_crystals', 'yes_no', { answer: true }),
  event('select_crystal_area', 'area', area(2)),
  event('select_crystal_class', 'choice', { crystal: { class: 'Singular Irregular' } }),
  event('refine_crystal_class', 'choice', { crystal: { class: 'Irregular child' } }),
  event('quality_assessment_irregular', 'choice', { crystal: { quality: 'medium' } }),
  event('ask_subsections', 'yes_no', { answer: true }),
  event('select_subsection_area', 'area', area(3), { iteration: 0 }),
  event('select_subsection_classes', 'multi_choice', { subsection: { classes: ['Hexagon'] } }, { iteration: 0 }),
  event('__loop_check', 'yes_no', { answer: true }, { iteration: 0 }),
  event('select_subsection_area', 'area', area(4), { iteration: 1 }),
  event('select_subsection_classes', 'multi_choice', { subsection: { classes: ['Dendrite'] } }, { iteration: 1 }),
  event('__loop_check', 'yes_no', { answer: false }, { iteration: 1 }),
  event('ask_more_crystals', 'yes_no', { answer: false }),
];

const CLASS_IDS = new Map([
  ['Hexagon', 'ct-hexagon'],
  ['Dendrite', 'ct-dendrite'],
  ['Singular Irregular', 'ct-singular'],
  ['Irregular child', 'ct-child'],
]);

describe('createUserAnnotations: quality of irregular crystals (F1-04)', () => {
  it('sets quality on the irregular crystal and leaves its sub-sections without one', async () => {
    const { tx, annotations } = fakeTx();
    const created = await createUserAnnotations(tx, {
      dataFileId: 'file-1',
      userId: 'user-1',
      events: EVENTS,
      classTypeIdByName: CLASS_IDS,
    });

    expect(annotations).toHaveLength(4);
    const [regular, irregular, sub1, sub2] = annotations;

    // Regular crystal: unchanged.
    expect(regular.quality).toBe('high');
    expect(regular.parentAnnotationId).toBeUndefined();

    // Irregular crystal: now has its quality, and only the refined class is saved.
    expect(irregular.quality).toBe('medium');
    expect(irregular.parentAnnotationId).toBeUndefined();
    expect(created[1].annotationTypes.map((t) => t.classTypeId)).toEqual(['ct-child']);

    // Sub-sections: linked to the irregular crystal, no quality.
    for (const sub of [sub1, sub2]) {
      expect(sub.quality).toBeNull();
      expect(sub.parentAnnotationId).toBe(irregular.id);
    }
  });
});