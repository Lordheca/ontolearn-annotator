import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { auth } from '@/server/auth';
import { PermissionDeniedError, requireWrite } from '@/lib/abac-guards';
import {
    saveAnnotatorWork,
    saveBodySchema,
    SessionConflictError,
    type SaveBody,
} from '@/lib/workflow-save';

/**
 * POST /api/workflow/save
 *
 * Saves the annotator's work on one image. The same route serves a first save and an
 * edit: in one transaction it replaces the image's USER annotations (expert and ML
 * annotations are never touched) and stores the event log in AnnotationSession so the
 * Annotator can reopen the image (ticket 7c).
 * 
 *The replaced version is kept in AnnotationRevision (F1-07); 'revision' is it's number
 * 409 when someone else saved the image after the user opened it.
 */
export async function POST(request: NextRequest) {
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body: SaveBody;
    try {
        const parsed = saveBodySchema.safeParse(await request.json());
        if (!parsed.success) {
            return NextResponse.json(
                { error: 'Invalid request body', issues: parsed.error.issues },
                { status: 400 }
            );
        }
        body = parsed.data;
    } catch {
        return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const { projectId, dataFileId, userId, annotations, workflow, baseUpdatedAt, completedAt } = body;

    if (userId && userId !== session.user.id) {
        return NextResponse.json(
            { error: 'User ID mismatch - cannot save annotations for another user' },
            { status: 403 }
        );
    }
    const authenticatedUserId = session.user.id;

    try {
        // projectId comes from the client, so a session is not enough: without this any
        // logged-in user could annotate another project's data file and, through the
        // ClassType lookup below, enumerate that project's vocabulary. task:write is the
        // annotator's own action, granted to USER by the policy.
        try {
            await requireWrite(projectId, 'task');
        } catch (error) {
            if (error instanceof PermissionDeniedError) {
                return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            }
            throw error;
        }

        // Only the experts of the project (role USER) vote on quality (F1-09): an
        // ADMIN who annotates casts no vote.
        const member = await prisma.projectMember.findFirst({
            where: { projectId, userId: authenticatedUserId },
            select: { role: true },
        });

        // Scoped through Source so a data file from another project cannot be targeted.
        // An archived image cannot be annotated: someone may have archived it while
        // another person had it open.
        const dataFile = await prisma.dataFile.findFirst({
            where: { id: dataFileId, source: { projectId }, archivedAt: null },
        });
        if (!dataFile) {
            return NextResponse.json(
                { error: `DataFile with id ${dataFileId} not found` },
                { status: 404 }
            );
        }

        // The project's declared classes: the vocabulary used to recognise a class in a
        // payload, and the rows we link to.
        const projectClassTypes = await prisma.classType.findMany({
            where: { projectId, status: 'ACTIVE' },
            select: { id: true, name: true },
        });
        const classTypeIdByName = new Map(projectClassTypes.map((ct) => [ct.name, ct.id]));

        const result = await prisma.$transaction(
            (tx) =>
                saveAnnotatorWork(tx, {
                    dataFileId,
                    userId: authenticatedUserId,
                    workflow,
                    events: annotations,
                    baseUpdatedAt: baseUpdatedAt ? new Date(baseUpdatedAt) : null,
                    classTypeIdByName,
                    saverVotes: member?.role === 'USER',
                }),
            // One create per region, class and annotation: more than the 5 s default
            // can be needed for a crowded image.
            { timeout: 20_000 }
        );

        return NextResponse.json({
            success: true,
            message: 'Workflow annotations saved successfully',
            dataFileId,
            annotationsCreated: result.created.length,
            replaced: result.replaced,
            revision: result.revision,
            votes: result.votes,
            sessionUpdatedAt: result.sessionUpdatedAt.toISOString(),
            completedAt,
            details: result.created,
        });
    } catch (error) {
        if (error instanceof SessionConflictError) {
            return NextResponse.json(
                { error: 'conflict', message: error.message },
                { status: 409 }
            );
        }

        console.error('[POST /api/workflow/save] Error:', error);
        return NextResponse.json(
            {
                error: 'Failed to save workflow annotations',
                details: error instanceof Error ? error.message : String(error),
            },
            { status: 500 }
        );
    }
}