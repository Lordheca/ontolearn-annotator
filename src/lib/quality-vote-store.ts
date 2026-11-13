// Quality votes in the database (F1-09). The rules are in quality-votes.ts (pure).
//
// QualityVote.active is true for a vote that counts and NULL once reset, never false:
// the unique index (dataFileId, crystalKey, userId, active) then allows one active vote
// per user per crystal and any number of reset ones.

import { Prisma } from "@prisma/client";
import type { PrismaTx } from "@/lib/annotations";
import type { AnnotationSnapshot } from "@/lib/annotation-snapshot";
import { votesToCast, votesToReset, type QualityValue } from "@/lib/quality-votes";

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