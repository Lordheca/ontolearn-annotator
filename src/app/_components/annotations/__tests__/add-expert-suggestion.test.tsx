import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NextIntlClientProvider } from 'next-intl';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import ja from '@/messages/ja.json';
import type { ImageCategories } from '@/lib/annotations';
import { SuggestionsPanel } from '../suggestions-panel';
import { ClassSelect } from '../../common/class-select';

// The expert suggestion added after upload (F1-21): the panel's empty expert slot, the
// Add button and its errors. Real message files, so a missing key fails the test.

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: nav.refresh }) }));

const CLASSES = [
    { id: 'c-micro', code: '1.1', name: 'Microparticle' },
    { id: 'c-hex', code: '1.2', name: 'Hexagon', translations: { ja: '六角形' } },
];
const NONE: ImageCategories = { expert: null, ml: null };
const ADD = { slug: 'crystals', dataFileId: 'image-1', classTypes: CLASSES };

const fetchMock = vi.fn();
const reply = (status: number, body: unknown) =>
    fetchMock.mockResolvedValue({ ok: status >= 200 && status < 300, status, json: async () => body });

function show(categories: ImageCategories, addExpert: typeof ADD | null = ADD, locale: 'en' | 'ja' = 'en') {
    return render(
        <NextIntlClientProvider locale={locale} messages={locale === 'ja' ? ja : en}>
            <SuggestionsPanel categories={categories} addExpert={addExpert} />
        </NextIntlClientProvider>,
    );
}

const select = () => screen.getByRole('combobox', { name: 'Expert suggestion' });
const addButton = () => screen.getByRole('button', { name: 'Add' });

function chooseAndAdd(classTypeId = 'c-hex') {
    fireEvent.change(select(), { target: { value: classTypeId } });
    fireEvent.click(addButton());
}

beforeEach(() => {
    nav.refresh.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('SuggestionsPanel: adding an expert suggestion', () => {
    it('USER, image without one: labels in the given order, Add disabled until one is chosen', () => {
        show(NONE);
        expect(screen.getByText('No expert suggestion')).toBeInTheDocument();
        expect(within(select()).getAllByRole('option').map((o) => o.textContent)).toEqual([
            'Choose a label',
            '1.1 Microparticle',
            '1.2 Hexagon',
        ]);
        expect(addButton()).toBeDisabled();
        fireEvent.change(select(), { target: { value: 'c-micro' } });
        expect(addButton()).toBeEnabled();
    });

    it('without addExpert (an ADMIN): "No expert suggestion" only, no dropdown', () => {
        show(NONE, null);
        expect(screen.getByText('No expert suggestion')).toBeInTheDocument();
        expect(screen.queryByRole('combobox')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    });

    it('image with an expert suggestion: shows it, never the dropdown', () => {
        show({ expert: { code: '1.1', name: 'Microparticle' }, ml: null });
        expect(screen.getByText('1.1 Microparticle')).toBeInTheDocument();
        expect(screen.queryByRole('combobox')).toBeNull();
    });

    it('Add: posts the label, refreshes the page, and stays disabled until the panel is replaced', async () => {
        reply(201, { annotationId: 'ann-1', classTypeId: 'c-hex' });
        show(NONE);
        chooseAndAdd('c-hex');

        await waitFor(() => expect(nav.refresh).toHaveBeenCalledTimes(1));
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('/api/projects/crystals/data-files/image-1/expert-suggestion');
        expect(init).toMatchObject({ method: 'POST' });
        expect(JSON.parse(init.body)).toEqual({ classTypeId: 'c-hex' });

        const button = screen.getByRole('button', { name: 'Adding…' });
        expect(button).toBeDisabled();
        fireEvent.click(button);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('409: says another expert added one, and refreshes to show it', async () => {
        reply(409, { code: 'ALREADY_HAS_EXPERT_SUGGESTION', error: 'x' });
        show(NONE);
        chooseAndAdd();
        expect(await screen.findByRole('alert')).toHaveTextContent('Another expert has just added an expert suggestion.');
        expect(nav.refresh).toHaveBeenCalledTimes(1);
    });

    it('LABEL_NOT_FOUND: explains, no refresh, the button can be used again', async () => {
        reply(404, { code: 'LABEL_NOT_FOUND', error: 'x' });
        show(NONE);
        chooseAndAdd();
        expect(await screen.findByRole('alert')).toHaveTextContent('This label is no longer available.');
        expect(nav.refresh).not.toHaveBeenCalled();
        expect(addButton()).toBeEnabled();
    });

    it('unknown error code or network failure: the generic message', async () => {
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
        show(NONE);
        chooseAndAdd();
        expect(await screen.findByRole('alert')).toHaveTextContent('The expert suggestion could not be added.');
        expect(addButton()).toBeEnabled();
    });

    it('Japanese: button, empty option and translated label names', () => {
        show(NONE, ADD, 'ja');
        expect(screen.getByRole('button', { name: '追加' })).toBeInTheDocument();
        const options = within(screen.getByRole('combobox')).getAllByRole('option').map((o) => o.textContent);
        expect(options).toContain('ラベルを選択してください');
        expect(options).toContain('1.2 六角形');
    });

    it('French: the new keys exist', () => {
        const s = fr.Annotations.suggestions;
        expect([s.chooseLabel, s.add, s.adding]).toEqual(['Choisir une étiquette', 'Ajouter', 'Ajout…']);
        expect(Object.keys(s.addErrors).sort()).toEqual(
            ['ALREADY_HAS_EXPERT_SUGGESTION', 'LABEL_NOT_FOUND', 'NOT_AN_EXPERT', 'generic'].sort(),
        );
    });
});

describe('ClassSelect', () => {
    it('labels the dropdown, starts with the empty option, and reports the chosen class id', () => {
        const onChange = vi.fn();
        render(
            <NextIntlClientProvider locale="en" messages={en}>
                <ClassSelect classTypes={CLASSES} value="" onChange={onChange} label="Expert" emptyLabel="None" />
            </NextIntlClientProvider>,
        );
        const dropdown = screen.getByRole('combobox', { name: 'Expert' });
        expect(dropdown).toHaveAttribute('title', 'Expert');
        expect(within(dropdown).getAllByRole('option')[0]).toHaveTextContent('None');
        fireEvent.change(dropdown, { target: { value: 'c-micro' } });
        expect(onChange).toHaveBeenCalledWith('c-micro');
    });
});
