import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/en.json';
import type { PanelCrystal } from '@/lib/quality-panel';
import { QualityPanel } from '../quality-panel';

const A: PanelCrystal = { crystalKey: 'k-a', number: 1, cls: { name: 'Hexagon', code: '1.2' }, color: '#3CB44B' };
const B: PanelCrystal = { crystalKey: 'k-b', number: 3, cls: { name: 'Fan-like Hexagon', code: '1.3' }, color: '#4363D8' };

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const fetchMock = vi.fn();

// Real en.json, so a missing or misspelt key fails the test.
const show = (crystals: PanelCrystal[], needsSave = false) =>
    render(
        <NextIntlClientProvider locale="en" messages={messages}>
            <QualityPanel slug="crystals" dataFileId="image-1" crystals={crystals} needsSave={needsSave} />
        </NextIntlClientProvider>,
    );

beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
    vi.unstubAllGlobals();
});

describe('QualityPanel', () => {
    it('before voting: the number of votes, the three buttons, no counts', async () => {
        fetchMock.mockResolvedValueOnce(
            json({
                canVote: true,
                crystals: [
                    { crystalKey: 'k-a', myVote: null, hasVoted: false, total: 1, tally: null },
                    { crystalKey: 'k-b', myVote: null, hasVoted: false, total: 0, tally: null },
                ],
            }),
        );
        show([A, B]);

        expect(await screen.findByText('Crystal 1 · 1.2 Hexagon')).toBeInTheDocument();
        expect(screen.getByText('Crystal 3 · 1.3 Fan-like Hexagon')).toBeInTheDocument();
        expect(fetchMock).toHaveBeenCalledWith('/api/projects/crystals/data-files/image-1/quality-votes');

        expect(screen.getByText('1 vote · Vote to see the results.')).toBeInTheDocument();
        expect(screen.getByText('No votes yet')).toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: 'High' })).toHaveLength(2);
        expect(screen.queryByText(/Final quality/)).toBeNull();
    });

    it('voting sends the value and then shows the counts and the final quality', async () => {
        fetchMock
            .mockResolvedValueOnce(
                json({ canVote: true, crystals: [{ crystalKey: 'k-a', myVote: null, hasVoted: false, total: 1, tally: null }] }),
            )
            .mockResolvedValueOnce(
                json({
                    crystal: {
                        crystalKey: 'k-a',
                        myVote: 'low',
                        hasVoted: true,
                        total: 2,
                        tally: { low: 1, medium: 0, high: 1, total: 2, final: 'undecided' },
                    },
                }),
            );
        show([A]);

        fireEvent.click(await screen.findByRole('button', { name: 'Low' }));

        expect(await screen.findByText('Undecided (tie)')).toBeInTheDocument();
        expect(fetchMock).toHaveBeenLastCalledWith(
            '/api/projects/crystals/data-files/image-1/quality-votes/k-a',
            expect.objectContaining({ method: 'PUT', body: JSON.stringify({ value: 'low' }) }),
        );
        expect(screen.getByText('2 votes')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Low' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: 'High' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('a decided crystal shows its final quality', async () => {
        fetchMock.mockResolvedValueOnce(
            json({
                canVote: true,
                crystals: [
                    { crystalKey: 'k-a', myVote: 'low', hasVoted: true, total: 3, tally: { low: 2, medium: 0, high: 1, total: 3, final: 'low' } },
                ],
            }),
        );
        show([A]);
        expect(await screen.findByText('Final quality: Low')).toBeInTheDocument();
        expect(screen.getByText('3 votes')).toBeInTheDocument();
    });

    it('an ADMIN sees the counts and no buttons', async () => {
        fetchMock.mockResolvedValueOnce(
            json({
                canVote: false,
                crystals: [
                    { crystalKey: 'k-a', myVote: null, hasVoted: false, total: 1, tally: { low: 0, medium: 0, high: 1, total: 1, final: 'high' } },
                ],
            }),
        );
        show([A]);

        expect(await screen.findByText('Final quality: High')).toBeInTheDocument();
        expect(screen.getByText("Only the project's experts vote. You can see the results.")).toBeInTheDocument();
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('a vote that fails says so and keeps what was shown', async () => {
        fetchMock
            .mockResolvedValueOnce(
                json({ canVote: true, crystals: [{ crystalKey: 'k-a', myVote: null, hasVoted: false, total: 0, tally: null }] }),
            )
            .mockResolvedValueOnce(json({ code: 'CRYSTAL_NOT_VOTABLE' }, 404));
        show([A]);

        fireEvent.click(await screen.findByRole('button', { name: 'High' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('Your vote could not be saved. Try again.');
        expect(screen.getByText('No votes yet')).toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole('button', { name: 'High' })).toBeEnabled());
    });

    it('votes that cannot be loaded: an error, no buttons', async () => {
        fetchMock.mockResolvedValueOnce(json({ code: 'FORBIDDEN' }, 403));
        show([A]);
        expect(await screen.findByRole('alert')).toHaveTextContent('The votes could not be loaded.');
        expect(screen.queryByRole('button')).toBeNull();
    });

    it('renders nothing without crystals, and only the note for crystals saved before voting', () => {
        const { container } = show([]);
        expect(container).toBeEmptyDOMElement();
        expect(fetchMock).not.toHaveBeenCalled();

        const second = show([], true);
        expect(
            within(second.container).getByText(/Save the image again to vote on them/),
        ).toBeInTheDocument();
        expect(fetchMock).not.toHaveBeenCalled();
    });
});