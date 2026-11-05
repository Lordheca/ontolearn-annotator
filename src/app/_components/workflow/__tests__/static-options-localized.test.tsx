import { describe, it, expect } from 'vitest';
import { resolveChoiceOptions } from '../workflow-state-renderer';

const noClasses = { expert: null } as any;

const context = {
  data: {},
  dataSources: {
    quality_levels: {
      type: 'static',
      data: [
        { value: 'low', label: { en: 'Low', ja: '低', fr: 'Faible' } },
        { value: 'medium', label: { en: 'Medium', ja: '中', fr: 'Moyen' } },
        { value: 'high', label: { en: 'High', ja: '高', fr: 'Élevé' } },
      ],
    },
    plain_levels: { type: 'static', data: ['low', 'medium', 'high'] },
  },
};

const meta = (source: string) => ({ options: { source } });

describe('static options with per-language labels', () => {
  it('shows Japanese labels but keeps the stored values', () => {
    const { options } = resolveChoiceOptions(meta('quality_levels'), context, noClasses, false, 'ja');
    expect(options.map((o) => o.label)).toEqual(['低', '中', '高']);
    expect(options.map((o) => o.value)).toEqual(['low', 'medium', 'high']);
  });

  it('falls back to en', () => {
    const { options } = resolveChoiceOptions(meta('quality_levels'), context, noClasses, false, 'de');
    expect(options.map((o) => o.label)).toEqual(['Low', 'Medium', 'High']);
  });

  it('defaults to en when no locale is passed', () => {
    const { options } = resolveChoiceOptions(meta('quality_levels'), context, noClasses, false);
    expect(options.map((o) => o.label)).toEqual(['Low', 'Medium', 'High']);
  });

  it('still accepts plain strings (value = label)', () => {
    const { options } = resolveChoiceOptions(meta('plain_levels'), context, noClasses, false, 'ja');
    expect(options).toEqual([
      { value: 'low', label: 'low' },
      { value: 'medium', label: 'medium' },
      { value: 'high', label: 'high' },
    ]);
  });

  it('localizes inline values too', () => {
    const inline = { options: { values: [{ value: 'yes', label: { en: 'Yes', ja: 'はい' } }] } };
    const { options } = resolveChoiceOptions(inline, context, noClasses, false, 'ja');
    expect(options).toEqual([{ value: 'yes', label: 'はい' }]);
  });
});