import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { createExpertAnnotation, ExpertAnnotationExistsError } from "@/lib/annotations";
// Same session / project / permission / membership / image checks as the quality votes.
import { errorResponse, votingContext } from "../quality-votes/_lib";

// POST /api/projects/[slug]/data-files/[dataFileId]/expert-suggestion (F1-21)
//
// Body { classTypeId }: adds the image's expert suggestion when it was uploaded without
// one. Stored exactly as an upload stores it (createExpertAnnotation: author EXPERT, no
// region, one rank-1 AnnotationType). The MinIO metadata copy is not written (decision 5).
// 201 { annotationId, classTypeId }.
// 403 NOT_AN_EXPERT for an ADMIN; 404 LABEL_NOT_FOUND unless the label is an ACTIVE class
// of this project; 409 ALREADY_HAS_EXPERT_SUGGESTION, since an expert suggestion is never
// replaced.

const bodySchema = z.object({ classTypeId: z.string().min(1) });

export async function POST(
    request: Request,
    { params }: { params: { slug: string; dataFileId: string } }
) {
    const context = await votingContext(params, "write");
    if (context instanceof Response) return context;

    if (context.role !== "USER") {
        return errorResponse(403, "NOT_AN_EXPERT", "Only the experts of the project add an expert suggestion.");
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
        return errorResponse(400, "BAD_REQUEST", "classTypeId is required.");
    }

    const label = await prisma.classType.findFirst({
        where: { id: parsed.data.classTypeId, projectId: context.projectId, status: "ACTIVE" },
        select: { id: true },
    });
    if (!label) {
        return errorResponse(404, "LABEL_NOT_FOUND", "This label is not an active class of the project.");
    }

    try {
        const annotation = await prisma.$transaction(async (tx) => {
            // Lock the image row: a second request waits here until the first commits, then
            // createExpertAnnotation sees its row and throws. Without the lock, both could
            // pass the existence check (MySQL has no partial unique index for this).
            await tx.$queryRaw`SELECT id FROM DataFile WHERE id = ${context.dataFileId} FOR UPDATE`;
            return createExpertAnnotation(tx, context.dataFileId, label.id);
        });
        return NextResponse.json({ annotationId: annotation.id, classTypeId: label.id }, { status: 201 });
    } catch (error) {
        if (error instanceof ExpertAnnotationExistsError) {
            return errorResponse(409, "ALREADY_HAS_EXPERT_SUGGESTION", "This image already has an expert suggestion.");
        }
        throw error;
    }
}
