import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { loadCrystalVotes } from "@/lib/quality-vote-store";
import { votingContext } from "./_lib";

// GET /api/projects/[slug]/data-files/[dataFileId]/quality-votes (F1-09)
//
// The quality votes of an image's crystals, as the caller may see them:
//   { canVote, crystals: [{ crystalKey, myVote, hasVoted, total, tally }] }
// `canVote` is true for a USER of the project. `tally` (counts and final value) is null
// until the caller has voted on that crystal; an ADMIN, who does not vote, always gets
// it (decision 13). Only crystals that can be voted on are listed: regular crystals
// saved since F1-07.

export async function GET(
    _request: Request,
    { params }: { params: { slug: string; dataFileId: string } }
) {
    const context = await votingContext(params, "read");
    if (context instanceof Response) return context;

    const crystals = await loadCrystalVotes(prisma, {
        dataFileId: context.dataFileId,
        userId: context.userId,
        seesAll: context.role === "ADMIN",
    });
    return NextResponse.json({ canVote: context.role === "USER", crystals });
}