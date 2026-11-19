// Quality votes in the database (F1-09). The rules are in quality-votes.ts (pure).
//
// QualityVote.active is true for a vote that counts and NULL once reset, never false:
// the unique index (dataFileId, crystalKey, userId, active) then allows one active vote
// per user per crystal and any number of reset ones.

import { Prisma } from "@prisma/client";
import type { PrismaTx } from "@/lib/annotations";
import type { AnnotationSnapshot } from "@/lib/annotation-snapshot";
import {
    summarizeImageQualities,
    tally,
    votesToCast,
    votesToReset,
    type ImageQualities,
    type QualityValue,
    type VoteTally,
} from "@/lib/quality-votes";

/**
 * Sets the person's active vote on a crystal: changes it if there is one, creates it
 * otherwise. Two requests at once cannot leave two active votes: the second create
 * fails on the unique index and becomes a change.
 */
export async function castVote(
    tx: PrismaTx,
    vote: { dataFileId: string; crystalKey: string; userId: string; value: QualityValue }
): Promise<void> {
    const { value, ...who } = vote;
    const where = { ...who, active: true };

    const changed = await tx.qualityVote.updateMany({ where, data: { value } });
    if (changed.count > 0) {
        return;
    }

    try {
        await tx.qualityVote.create({ data: vote });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
            await tx.qualityVote.updateMany({ where, data: { value } });
            return;
        }
        throw error;
    }
}

/**
 * Resets every active vote of the given crystals: they stay in the table, no longer
 * count, and remember the revision that holds the crystal they were cast on.
 * Returns how many votes were reset.
 */
export async function resetVotes(
    tx: PrismaTx,
    input: { dataFileId: string; crystalKeys: string[]; revision: number | null }
): Promise<number> {
    if (input.crystalKeys.length === 0) {
        return 0;
    }
    const { count } = await tx.qualityVote.updateMany({
        where: { dataFileId: input.dataFileId, crystalKey: { in: input.crystalKeys }, active: true },
        data: { active: null, resetAt: new Date(), resetInRevision: input.revision },
    });
    return count;
}

/**
 * The votes side of a save, in the save's transaction (decision 14): resets the votes
 * of crystals that were redrawn, removed or changed class, then casts the saver's own
 * vote for the crystals they just rated. `saverVotes` is false for someone who is not
 * a USER of the project (ADMIN does not vote): their save still resets votes.
 */
export async function syncVotesOnSave(
    tx: PrismaTx,
    input: {
        dataFileId: string;
        userId: string;
        saverVotes: boolean;
        /** The version being replaced (empty on a first save). */
        before: AnnotationSnapshot;
        /** The version just saved. */
        after: AnnotationSnapshot;
        /** Number of the revision that now holds `before`; null on a first save. */
        revision: number | null;
    }
): Promise<{ reset: number; cast: number }> {
    const reset = await resetVotes(tx, {
        dataFileId: input.dataFileId,
        crystalKeys: votesToReset(input.before, input.after),
        revision: input.revision,
    });

    const toCast = input.saverVotes ? votesToCast(input.before, input.after) : [];
    for (const { crystalKey, value } of toCast) {
        await castVote(tx, { dataFileId: input.dataFileId, crystalKey, userId: input.userId, value });
    }

    return { reset, cast: toCast.length };
}

/** What one person may see of a crystal's votes. */
export type CrystalVotes = {
    crystalKey: string;
    /** The person's own active vote, if any. */
    myVote: string | null;
    hasVoted: boolean;
    /** Number of active votes: always visible. */
    total: number;
    /** Counts and final value: only after voting, or for someone who sees all (decision 13). */
    tally: VoteTally | null;
};

/** A votable crystal: a USER annotation with a region, a key and a quality, not a sub-category. */
const VOTABLE_CRYSTAL: Prisma.AnnotationWhereInput = {
    author: "USER",
    parentAnnotationId: null,
    crystalKey: { not: null },
    quality: { not: null },
    areaOfInterestId: { not: null },
};
/**
 * Keys of the crystals of an image that can be voted on, in save order: USER
 * annotations with a region, a key and a quality, that are not sub-categories. Irregular
 * crystals have no quality (decision 26); crystals saved before F1-07 have no key.
 */
export async function votableCrystalKeys(tx: PrismaTx, dataFileId: string): Promise<string[]> {
    const rows = await tx.annotation.findMany({
        where: { dataFileId, ...VOTABLE_CRYSTAL },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { crystalKey: true },
    });
    return rows.flatMap((row) => (row.crystalKey ? [row.crystalKey] : []));
}

/**
 * The votes of an image's votable crystals as `userId` may see them. `seesAll` is for
 * an ADMIN, who does not vote and always sees the counts.
 */
export async function loadCrystalVotes(
    tx: PrismaTx,
    input: { dataFileId: string; userId: string; seesAll: boolean }
): Promise<CrystalVotes[]> {
    const keys = await votableCrystalKeys(tx, input.dataFileId);
    if (keys.length === 0) {
        return [];
    }

    const votes = await tx.qualityVote.findMany({
        where: { dataFileId: input.dataFileId, crystalKey: { in: keys }, active: true },
        select: { crystalKey: true, userId: true, value: true },
    });

    return keys.map((crystalKey) => {
        const mine = votes.filter((vote) => vote.crystalKey === crystalKey);
        const counted = tally(mine.map((vote) => vote.value));
        const myVote = mine.find((vote) => vote.userId === input.userId)?.value ?? null;
        return {
            crystalKey,
            myVote,
            hasVoted: myVote !== null,
            total: counted.total,
            tally: myVote !== null || input.seesAll ? counted : null,
        };
    });
}

/**
 * The quality of the votable crystals of many images, as `viewer` may see it: the
 * Annotations table's "Final quality" column (F1-09 step 5). Two queries for the whole
 * table instead of two per image. Images without votable crystals are left out.
 */
export async function loadImageQualities(
    tx: PrismaTx,
    dataFileIds: string[],
    viewer: { userId: string; seesAll: boolean }
): Promise<Map<string, ImageQualities>> {
    const result = new Map<string, ImageQualities>();
    if (dataFileIds.length === 0) {
        return result;
    }

    const [crystals, votes] = await Promise.all([
        tx.annotation.findMany({
            where: { dataFileId: { in: dataFileIds }, ...VOTABLE_CRYSTAL },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { dataFileId: true, crystalKey: true },
        }),
        tx.qualityVote.findMany({
            where: { dataFileId: { in: dataFileIds }, active: true },
            select: { dataFileId: true, crystalKey: true, userId: true, value: true },
        }),
    ]);

    const keysByImage = new Map<string, string[]>();
    for (const { dataFileId, crystalKey } of crystals) {
        if (!dataFileId || !crystalKey) continue;
        const keys = keysByImage.get(dataFileId) ?? [];
        keys.push(crystalKey);
        keysByImage.set(dataFileId, keys);
    }

    const votesByImage = new Map<string, typeof votes>();
    for (const vote of votes) {
        const imageVotes = votesByImage.get(vote.dataFileId) ?? [];
        imageVotes.push(vote);
        votesByImage.set(vote.dataFileId, imageVotes);
    }

    keysByImage.forEach((keys, dataFileId) => {
        result.set(dataFileId, summarizeImageQualities(keys, votesByImage.get(dataFileId) ?? [], viewer));
    });
    return result;
}