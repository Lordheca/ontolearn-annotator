import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, it, expect } from 'vitest';
import { parseWorkflowDefinition } from '../parser';
import { localize } from '../utils/localize';

const yaml = readFileSync(
  join(process.cwd(), 'workflows/examples/water-crystal-annotation.yaml'),
  'utf8',
);

// Keys whose values are stored or compared: never translated, ignored by the text check.
const INTERNAL_KEYS = ['id', 'storeAs', 'as', 'target', 'yesTarget', 'noTarget', 'source', 'when', 'imageSource', 'childrenOf', 'entry'];

describe('water-crystal-annotation.yaml (F1-05)', () => {
  const def = parseWorkflowDefinition(yaml);
  const allStates: any[] = [
    ...def.workflow.states,
    ...def.workflow.states.flatMap((s: any) => s.steps ?? []),
  ];

  it('parses, version 1.3.1', () => {
    expect(def.metadata.version).toBe('1.3.1');
  });

  it('every area step offers rectangle and polygon (F1-11 issue 15)', () => {
    const areaSteps = allStates.filter((s) => s.type === 'area_select');
    expect(areaSteps.map((s) => s.id)).toContain('select_subsection_area');
    for (const s of areaSteps) {
      expect(s.toolType, s.id).toEqual(expect.arrayContaining(['rectangle', 'polygon']));
    }
  });

  it('every step name has en and ja', () => {
    for (const s of allStates.filter((s) => s.type !== 'final')) {
      expect(s.name?.en, s.id).toBeTruthy();
      expect(s.name?.ja, s.id).toBeTruthy();
    }
  });

  it('no displayed text says "sub-section"', () => {
    const shown = JSON.stringify(def.workflow.states, (k, v) => (INTERNAL_KEYS.includes(k) ? undefined : v));
    expect(shown.toLowerCase()).not.toMatch(/sub-?sections?/);
  });

  it('internal names are unchanged', () => {
    expect(allStates.map((s) => s.id)).toContain('subsection_loop');
    expect(yaml).toContain('storeAs: subsection.area');
    expect(yaml).toContain('storeAs: crystal.subsections');
  });

  it('quality shows 低 / 中 / 高 and stores low / medium / high', () => {
    const data = (def.dataSources!.quality_levels as any).data;
    expect(data.map((d: any) => d.value)).toEqual(['low', 'medium', 'high']);
    expect(data.map((d: any) => localize(d.label, 'ja'))).toEqual(['低', '中', '高']);
  });
});