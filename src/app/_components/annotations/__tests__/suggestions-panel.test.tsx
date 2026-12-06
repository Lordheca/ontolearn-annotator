import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import ja from '@/messages/ja.json';
import type { FinalCategory, ImageCategories } from '@/lib/annotations';
import { SuggestionsPanel } from '../suggestions-panel';

type Category = { code: string | null; name: string };

const MICRO: Category = { code: '1.1', name: 'Microparticle' };
const HEXAGON: Category = { code: '1.2', name: 'Hexagon' };
const FAN: Category = { code: '1.3', name: 'Fan-like Hexagon' };

const asCurrent = (c: Category): FinalCategory => ({ id: null, ...c });

// An ML suggestion with three labels in rank order.
const ml = (
    labels: Category[],
    confidences = [0.71, 0.14, 0.06],
): NonNullable<ImageCategories['ml']> => ({
    modelVersion: 'seed-v0',
    createdAt: new Date('2026-10-08T00:00:00Z'),
    labels: labels.map((l, i) => ({ ...l, confidence: confidences[i] ?? 0 })),
});

// Real message files, so a missing or misspelt key fails the test.
const show = (categories: ImageCategories, current: FinalCategory[] = [], locale: 'en' | 'ja' = 'en') =>
    render(
        <NextIntlClientProvider locale={locale} messages={locale === 'ja' ? ja : en}>
            <SuggestionsPanel categories={categories} current={current} />
        </NextIntlClientProvider>,
    );

describe('SuggestionsPanel', () => {
    it('current category and ML labels in rank order', () => {
        show({ expert: null, ml: ml([MICRO, HEXAGON, FAN]) }, [asCurrent(MICRO)]);

        expect(screen.getByText('Current category')).toBeInTheDocument();
        // Once as the current category, once as the model's first label.
        expect(screen.getAllByText('1.1 Microparticle')).toHaveLength(2);
        expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
            '1.1 Microparticle71%',
            '1.2 Hexagon14%',
            '1.3 Fan-like Hexagon6%',
        ]);
        expect(screen.getByText('Model seed-v0')).toBeInTheDocument();
    });

    it('several current categories: all of them, comma-separated', () => {
        show({ expert: null, ml: null }, [asCurrent(MICRO), asCurrent(HEXAGON)]);

        expect(screen.getByText('1.1 Microparticle, 1.2 Hexagon')).toBeInTheDocument();
    });

    it('no current category: says so; ML percentages rounded', () => {
        show({ expert: null, ml: ml([FAN, HEXAGON, MICRO], [0.396, 0.335, 0.124]) });

        expect(screen.getByText('No current category')).toBeInTheDocument();
        expect(screen.getByText('40%')).toBeInTheDocument();
        expect(screen.getByText('34%')).toBeInTheDocument();
        expect(screen.getByText('12%')).toBeInTheDocument();
    });

    it('never shows an expert suggestion or an agree/differ mark (F1-22)', () => {
        // The page passes the upload label in `current`; categories.expert itself is not shown.
        show({ expert: MICRO, ml: ml([HEXAGON, MICRO, FAN]) });

        expect(screen.getByText('No current category')).toBeInTheDocument();
        expect(screen.queryByText(/expert/i)).toBeNull();
        expect(screen.queryByText(/agree|differ/i)).toBeNull();
    });

    it('ML pending: "Pending" with explanation, no labels', () => {
        show({ expert: null, ml: null }, [asCurrent(MICRO)]);

        expect(screen.getByText('1.1 Microparticle')).toBeInTheDocument();
        expect(screen.getByText('Pending')).toBeInTheDocument();
        expect(
            screen.getByText('The model has not classified this image yet. You can annotate it now.'),
        ).toBeInTheDocument();
        expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    });

    it('class without a code: name only', () => {
        show({ expert: null, ml: null }, [{ id: null, code: null, name: 'Microparticle' }]);

        expect(screen.getByText('Microparticle')).toBeInTheDocument();
    });

    it('Japanese: the panel keys exist', () => {
        show({ expert: null, ml: null }, [], 'ja');

        expect(screen.getByText(ja.Annotations.suggestions.current)).toBeInTheDocument();
        expect(screen.getByText(ja.Annotations.suggestions.noCurrent)).toBeInTheDocument();
    });
});
