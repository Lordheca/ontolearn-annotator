import { describe, it, expect } from 'vitest';
import { localize } from '../localize';
import { YesNoStateSchema } from '../../schema';

describe('localize', () => {
  it('returns undefined for undefined', () => {
    expect(localize(undefined, 'ja')).toBeUndefined();
  });

  it('returns a plain string as it is, whatever the locale', () => {
    expect(localize('Crystal quality', 'ja')).toBe('Crystal quality');
  });

  it('picks the user locale', () => {
    expect(localize({ en: 'Crystal quality', ja: '結晶の品質' }, 'ja')).toBe('結晶の品質');
  });

  it('accepts region locales like ja-JP', () => {
    expect(localize({ en: 'Low', ja: '低' }, 'ja-JP')).toBe('低');
  });

  it('falls back to en when the locale is missing', () => {
    expect(localize({ en: 'Low', ja: '低' }, 'fr')).toBe('Low');
  });

  it('falls back to the first value when en is missing', () => {
    expect(localize({ ja: '低' }, 'fr')).toBe('低');
  });

  it('falls back to en for an unknown locale', () => {
    expect(localize({ en: 'Low', ja: '低' }, 'de')).toBe('Low');
  });
});

describe('LocalizedText in the schema', () => {
  const base = { id: 'q', type: 'yes_no', yesTarget: 'a', noTarget: 'b' };

  it('accepts a plain string question', () => {
    expect(YesNoStateSchema.safeParse({ ...base, question: 'Irregular?' }).success).toBe(true);
  });

  it('accepts a per-language question', () => {
    const r = YesNoStateSchema.safeParse({ ...base, question: { en: 'Irregular?', ja: '不規則ですか？' } });
    expect(r.success).toBe(true);
  });

  it('rejects an unknown language key with a clear message', () => {
    const r = YesNoStateSchema.safeParse({ ...base, question: { en: 'Irregular?', de: 'Unregelmäßig?' } });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain('Unknown language key(s): de');
  });

  it('rejects a per-language object without en', () => {
    const r = YesNoStateSchema.safeParse({ ...base, question: { ja: '不規則ですか？' } });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.message).join(' ')).toContain('must include "en"');
  });

  it('rejects an empty string', () => {
    expect(YesNoStateSchema.safeParse({ ...base, question: '' }).success).toBe(false);
  });
});