import { describe, expect, it } from 'vitest';
import type { PrismaTx } from '../annotations';
import type { AnnotationSnapshot, SnapshotCrystal } from '../annotation-snapshot';
import { castVote, resetVotes, syncVotesOnSave } from '../quality-vote-store';
import { fakeQualityVoteModel, type VoteRow } from './helpers/fake-quality-votes';

const IMAGE = 'image-1';

function fakeTx() {
    const votes: VoteRow[] = [];
    const model = fakeQualityVoteModel(() => votes);
    return { tx: { qualityVote: model } as unknown as PrismaTx, votes, model };
}

const crystal = (key: string, className: string, quality: string | null): SnapshotCrystal => ({
    crystalKey: key,
    parentKey: null,
    parentIndex: null,
    area: { x: 0, y: 0, width: 10, height: 10 },
    classes: [{ code: null, name: className, rank: 1 }],
    quality,
});
const snap = (...crystals: SnapshotCrystal[]): AnnotationSnapshot => ({ format: 1, crystals });

const active = (votes: VoteRow[]) =>
    votes.filter((v) => v.active === true).map((v) => `${v.crystalKey} ${v.userId} ${v.value}`);

describe('castVote', () => {
    it('creates the vote, then changes it: never two active votes', async () => {
        const { tx, votes } = fakeTx();
        const vote = { dataFileId: IMAGE, crystalKey: 'a', userId: 'user-1' };

        await castVote(tx, { ...vote, value: 'high' });
        await castVote(tx, { ...vote, value: 'low' });

        expect(votes).toHaveLength(1);
        expect(active(votes)).toEqual(['a user-1 low']);
    });

    it('keeps one vote per user and per crystal', async () => {
        const { tx, votes } = fakeTx();
        await castVote(tx, { dataFileId: IMAGE, crystalKey: 'a', userId: 'user-1', value: 'high' });
        await castVote(tx, { dataFileId: IMAGE, crystalKey: 'a', userId: 'user-2', value: 'low' });
        await castVote(tx, { dataFileId: IMAGE, crystalKey: 'b', userId: 'user-1', value: 'medium' });
        expect(active(votes)).toEqual(['a user-1 high', 'a user-2 low', 'b user-1 medium']);
    });

    it('two requests at once: the create that loses becomes a change', async () => {
        const { tx, votes, model } = fakeTx();
        const vote = { dataFileId: IMAGE, crystalKey: 'a', userId: 'user-1' };

        // The other request creates its vote between this one's look-up and its create.
        const updateMany = model.updateMany;
        let first = true;
        model.updateMany = async (args) => {
            if (first) {
                first = false;
                await model.create({ data: { ...vote, value: 'high' } });
                return { count: 0 };
            }
            return updateMany(args);
        };

        await castVote(tx, { ...vote, value: 'low' });

        expect(votes).toHaveLength(1);
        expect(active(votes)).toEqual(['a user-1 low']);
    });

    it('votes again after a reset: the reset vote stays, a new one counts', async () => {
        const { tx, votes } = fakeTx();
        const vote = { dataFileId: IMAGE, crystalKey: 'a', userId: 'user-1' };

        await castVote(tx, { ...vote, value: 'high' });
        await resetVotes(tx, { dataFileId: IMAGE, crystalKeys: ['a'], revision: 1 });
        await castVote(tx, { ...vote, value: 'low' });

        expect(votes).toHaveLength(2);
        expect(votes[0]).toMatchObject({ value: 'high', active: null, resetInRevision: 1 });
        expect(active(votes)).toEqual(['a user-1 low']);
    });
});

describe('resetVotes', () => {
    it('resets every active vote of the given crystals and nothing else', async () => {
        const { tx, votes } = fakeTx();
        await castVote(tx, { dataFileId: IMAGE, crystalKey: 'a', userId: 'user-1', value: 'high' });
        await castVote(tx, { dataFileId: IMAGE, crystalKey: 'a', userId: 'user-2', value: 'low' });
        await castVote(tx, { dataFileId: IMAGE, crystalKey: 'b', userId: 'user-1', value: 'medium' });
        await castVote(tx, { dataFileId: 'image-2', crystalKey: 'a', userId: 'user-1', value: 'high' });

        const count = await resetVotes(tx, { dataFileId: IMAGE, crystalKeys: ['a'], revision: 3 });

        expect(count).toBe(2);
        expect(votes.filter((v) => v.active === null)).toHaveLength(2);
        for (const vote of votes.filter((v) => v.active === null)) {
            expect(vote).toMatchObject({ dataFileId: IMAGE, crystalKey: 'a', resetInRevision: 3 });
            expect(vote.resetAt).toBeInstanceOf(Date);
        }
        expect(active(votes)).toEqual(['b user-1 medium', 'a user-1 high']);
    });

    it('does nothing without keys', async () => {
        const { tx } = fakeTx();
        expect(await resetVotes(tx, { dataFileId: IMAGE, crystalKeys: [], revision: 1 })).toBe(0);
    });
});

describe('syncVotesOnSave', () => {
    const save = (
        tx: PrismaTx,
        userId: string,
        before: AnnotationSnapshot,
        after: AnnotationSnapshot,
        revision: number | null,
        saverVotes = true
    ) => syncVotesOnSave(tx, { dataFileId: IMAGE, userId, saverVotes, before, after, revision });

    const v1 = snap(crystal('a', 'Hexagon', 'high'), crystal('b', 'Hexagon', 'low'), crystal('c', 'Singular Irregular', null));

    it('first save: the annotator votes on the crystals they rated', async () => {
        const { tx, votes } = fakeTx();
        expect(await save(tx, 'user-1', snap(), v1, null)).toEqual({ reset: 0, cast: 2 });
        expect(active(votes)).toEqual(['a user-1 high', 'b user-1 low']);
    });

    it('an ADMIN saving casts no vote', async () => {
        const { tx, votes } = fakeTx();
        expect(await save(tx, 'admin-1', snap(), v1, null, false)).toEqual({ reset: 0, cast: 0 });
        expect(votes).toEqual([]);
    });

    it("editing B's quality only keeps A's votes and does not touch the editor's vote on A", async () => {
        const { tx, votes } = fakeTx();
        await save(tx, 'user-1', snap(), v1, null);
        // user-2 disagrees on A from the quality panel.
        await castVote(tx, { dataFileId: IMAGE, crystalKey: 'a', userId: 'user-2', value: 'low' });

        const v2 = snap(crystal('a', 'Hexagon', 'high'), crystal('b', 'Hexagon', 'medium'), crystal('c', 'Singular Irregular', null));
        expect(await save(tx, 'user-2', v1, v2, 1)).toEqual({ reset: 0, cast: 1 });

        expect(active(votes)).toEqual(['a user-1 high', 'b user-1 low', 'a user-2 low', 'b user-2 medium']);
    });

    it("changing A's class resets A's votes and casts the editor's new one", async () => {
        const { tx, votes } = fakeTx();
        await save(tx, 'user-1', snap(), v1, null);
        await castVote(tx, { dataFileId: IMAGE, crystalKey: 'a', userId: 'user-2', value: 'low' });

        const v2 = snap(crystal('a', 'Dendrite', 'medium'), crystal('b', 'Hexagon', 'low'), crystal('c', 'Singular Irregular', null));
        expect(await save(tx, 'user-1', v1, v2, 1)).toEqual({ reset: 2, cast: 1 });

        expect(votes.filter((v) => v.active === null).map((v) => `${v.crystalKey} ${v.userId} r${v.resetInRevision}`)).toEqual([
            'a user-1 r1',
            'a user-2 r1',
        ]);
        expect(active(votes)).toEqual(['b user-1 low', 'a user-1 medium']);
    });

    it('a redrawn or removed crystal loses its votes; an ADMIN edit resets too', async () => {
        const { tx, votes } = fakeTx();
        await save(tx, 'user-1', snap(), v1, null);

        // A redrawn (new key), B removed, by an ADMIN.
        const v2 = snap(crystal('a2', 'Hexagon', 'high'), crystal('c', 'Singular Irregular', null));
        expect(await save(tx, 'admin-1', v1, v2, 1, false)).toEqual({ reset: 2, cast: 0 });
        expect(active(votes)).toEqual([]);
    });

    it('a regular crystal that becomes irregular loses its votes and gets none', async () => {
        const { tx, votes } = fakeTx();
        await save(tx, 'user-1', snap(), v1, null);

        const v2 = snap(crystal('a', 'Singular Irregular', null), crystal('b', 'Hexagon', 'low'), crystal('c', 'Singular Irregular', null));
        expect(await save(tx, 'user-1', v1, v2, 1)).toEqual({ reset: 1, cast: 0 });
        expect(active(votes)).toEqual(['b user-1 low']);
    });
});