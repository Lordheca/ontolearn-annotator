import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { castVote, loadCrystalVotes, votableCrystalKeys } from "@/lib/quality-vote-store";
import { QUALITY_VALUES } from "@/lib/quality-votes";
import { errorResponse, votingContext } from "../_lib";

// PUT /api/projects/[slug]/data-files/[dataFileId]/quality-votes/[crystalKey] (F1-09)
//
// Body { value: "low" | "medium" | "high" }: sets the caller's vote on one crystal
// (a second call changes it; there is never more than one active vote per person).
// 200 with { crystal }, the crystal's votes as the caller now sees them.
// 403 NOT_A_VOTER for an ADMIN; 404 CRYSTAL_NOT_VOTABLE for an unknown key, an
// irregular crystal or a sub-category.

const bodySchema = z.object({ value: z.enum(QUALITY_VALUES) });

export async function PUT(
    request: Request,
    { params }: { params: { slug: string; dataFileId: string; crystalKey: string } }
) {
    const context = await votingContext(params, "write");
    if (context instanceof Response) return context;

    if (context.role !== "USER") {
        return errorResponse(403, "NOT_A_VOTER", "Only the experts of the project vote on quality.");
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
        return errorResponse(400, "BAD_REQUEST", "value must be low, medium or high.");
    }

    const votable = await votableCrystalKeys(prisma, context.dataFileId);
    if (!votable.includes(params.crystalKey)) {
        return errorResponse(404, "CRYSTAL_NOT_VOTABLE", "This crystal cannot be voted on.");
    }

    await castVote(prisma, {
        dataFileId: context.dataFileId,
        crystalKey: params.crystalKey,
        userId: context.userId,
        value: parsed.data.value,
    });

    const crystals = await loadCrystalVotes(prisma, {
        dataFileId: context.dataFileId,
        userId: context.userId,
        seesAll: false,
    });
    return NextResponse.json({ crystal: crystals.find((c) => c.crystalKey === params.crystalKey) });
}