import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import type { Annotation as PrismaAnnotation } from '@prisma/client';
import { auth } from '@/server/auth';
import { PermissionDeniedError, requireWrite } from '@/lib/abac-guards';
import { keepLatestAnswers } from '@/lib/workflow-answers';

interface WorkflowAnnotation {
    id: string;
    stateId: string;
    type: 'area' | 'choice' | 'multi_choice' | 'yes_no';
    timestamp: string;
    payload: any;
    parentState?: string;
    iteration?: number;
}

interface SaveWorkflowRequest {
    projectId: string;
    dataFileId: string;
    userId: string;
    workflowContext: any;
    annotations: WorkflowAnnotation[];
    completedAt: string;
}

/**
 * POST /api/workflow/save
 * Saves workflow annotations to database
 * 
 * Creates AreaOfInterest for each area annotation and AnnotationType for each choice annotation
 */
export async function POST(request: NextRequest) {
    // Check authentication
    const session = await auth();
    if (!session?.user) {
        return NextResponse.json(
            { error: 'Unauthorized' },
            { status: 401 }
        );
    }

    /**
     * Extracts class values from the annotation payload
     * Handles different payload structures for choice and multi_choice
     */
    function extractClassesFromPayload(payload: any, knownClassNames: Set<string>): string[] {
        // The client nests each choice under its own `storeAs` path
        // (workflow-annotator.tsx), so the shape is workflow-specific: crystal.class,
        // subsection.classes, qa.tags, detail.class... Hardcoding those paths meant any
        // workflow other than the water-crystal one silently saved zero classes.
        //
        // Instead, walk the payload and keep the leaf values the project actually
        // declares as ClassTypes. Anything else (a quality rating, a free-text note) is
        // simply not a class.
        const found: string[] = [];

        const visit = (value: any) => {
            if (typeof value === 'string') {
                if (knownClassNames.has(value) && !found.includes(value)) {
                    found.push(value);
                }
                return;
            }

            if (Array.isArray(value)) {
                // Order matters: multi_choice is a ranked selection.
                value.forEach(visit);
                return;
            }

            if (value && typeof value === 'object') {
                Object.values(value).forEach(visit);
            }
        };

        visit(payload);

        return found;
    }
    try {
        const body: SaveWorkflowRequest = await request.json();

        const { projectId, dataFileId, userId, annotations, completedAt } = body;

        // Validate required fields
        if (!projectId || !dataFileId || !annotations || !Array.isArray(annotations)) {
            return NextResponse.json(
                { error: 'Missing required fields: projectId, dataFileId, annotations' },
                { status: 400 }
            );
        }

        // Verify userId matches authenticated user
        if (userId && userId !== session.user.id) {
            return NextResponse.json(
                { error: 'User ID mismatch - cannot save annotations for another user' },
                { status: 403 }
            );
        }

        // Use authenticated user's ID (prioritize session over request body)
        const authenticatedUserId = session.user.id;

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

        // Scoped through Source so a data file from another project cannot be targeted,
        // the same shape the annotation pages use.
        const dataFile = await prisma.dataFile.findFirst({
            where: {
                id: dataFileId,
                source: { projectId },
            },
        });

        if (!dataFile) {
            return NextResponse.json(
                { error: `DataFile with id ${dataFileId} not found` },
                { status: 404 }
            );
        }

        // The project's declared classes, fetched once: they are both the vocabulary
        // used to recognise a class in a payload and the rows we link to.
        const projectClassTypes = await prisma.classType.findMany({
            where: { projectId, status: 'ACTIVE' },
            select: { id: true, name: true },
        });
        const classTypeIdByName = new Map(projectClassTypes.map((ct) => [ct.name, ct.id]));
        const knownClassNames = new Set(classTypeIdByName.keys());

        // Group annotations by logical item (crystal or subsection)
        const annotationGroups = groupAnnotationsByContext(annotations);
        const createdAnnotations = [];
        let lastRootAnnotationId: string | null = null;

        for (const group of annotationGroups) {
            // Create AreaOfInterest from the first area annotation in the group
            // Each group must start with an area annotation
            // An image-level group has no area: nothing was drawn, so no
            // AreaOfInterest is created and the annotation keeps a null one.
            const areaAnnotation = group.annotations.find(a => a.type === 'area');

            const areaOfInterest = areaAnnotation
                ? await prisma.areaOfInterest.create({
                    data: {
                        area: areaAnnotation.payload.coordinates,
                    },
                })
                : null;

            // Collect class values and quality separately from this group
            const allClassValues: Array<{ className: string; rank: number }> = [];
            let rankCounter = 1;
            let qualityValue: string | null = null;

            // A refinement step rewrites the field of the step before it (crystal class,
            // then the more specific class): only the latest answer is saved.
            for (const ann of keepLatestAnswers(group.annotations)) {
                if (ann.type === 'choice' || ann.type === 'multi_choice') {
                    const q = extractQualityFromPayload(ann.payload);
                    if (q) {
                        qualityValue = q;
                    }

                    const classValues = extractClassesFromPayload(ann.payload, knownClassNames);
                    for (const className of classValues) {
                        allClassValues.push({ className, rank: rankCounter++ });
                    }
                }
            }

            // Create Annotation record linked to the area
            // Parent links subsections to the last root annotation
            const annotationRecord: PrismaAnnotation = await prisma.annotation.create({
                data: {
                    dataFileId,
                    areaOfInterestId: areaOfInterest?.id,
                    author: 'USER',
                    userId: authenticatedUserId,
                    quality: qualityValue,
                    parentAnnotationId: group.parentState ? lastRootAnnotationId || undefined : undefined,
                    createdAt: new Date((areaAnnotation ?? group.annotations[0]).timestamp),
                },
            });

            // Remember latest root for nested groups. Only a group that actually has
            // an area can parent a sub-section, otherwise a loop entered straight after
            // an image-level answer would attach its sub-sections to that answer.
            if (!group.parentState && areaOfInterest) {
                lastRootAnnotationId = annotationRecord.id;
            }

            // Create AnnotationType records for all collected classes
            const annotationTypes = [];
            for (const { className, rank } of allClassValues) {
                // Resolved from the map fetched above - never created if missing.
                const classTypeId = classTypeIdByName.get(className);

                if (!classTypeId) {
                    // Log warning but don't fail - just skip this class
                    console.warn(`[POST /api/workflow/save] ClassType "${className}" not found for project ${projectId}. Skipping.`);
                    continue;
                }

                // Create AnnotationType with rank
                const annotationType = await prisma.annotationType.create({
                    data: {
                        annotationId: annotationRecord.id,
                        classTypeId,
                        rank,
                    },
                });

                annotationTypes.push(annotationType);
            }

            createdAnnotations.push({
                id: annotationRecord.id,
                areaOfInterestId: areaOfInterest?.id ?? null,
                classCount: allClassValues.length,
                annotationTypes,
            });
        }

        return NextResponse.json({
            success: true,
            message: 'Workflow annotations saved successfully',
            dataFileId,
            annotationsCreated: createdAnnotations.length,
            completedAt,
            details: createdAnnotations,
        });
    } catch (error) {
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

/**
 * Groups annotations by context (crystal/subsection)
 * Each group should have one area annotation followed by its associated choices
 * Groups are separated when:
 * - A new area annotation is encountered
 * - The parentState changes (entering/exiting loops)
 */
type AnnotationGroup = { parentState?: string; annotations: WorkflowAnnotation[] };

function groupAnnotationsByContext(annotations: WorkflowAnnotation[]): AnnotationGroup[] {
    const groups: AnnotationGroup[] = [];
    let currentGroup: AnnotationGroup | null = null;

    for (const annotation of annotations) {
        // Skip yes_no annotations (they're just navigation)
        if (annotation.type === 'yes_no') {
            continue;
        }

        // Start a new group when we encounter an area annotation
        if (annotation.type === 'area') {
            // Save previous group if it has content
            if (currentGroup && currentGroup.annotations.length > 0) {
                groups.push(currentGroup);
            }
            // Start new group with this area
            currentGroup = { parentState: annotation.parentState, annotations: [annotation] };
        } else if (annotation.type === 'choice' || annotation.type === 'multi_choice') {
            // A choice met before the first area is about the image as a whole - a
            // global classification, an overall rating. It used to be dropped here
            // because there was no group to put it in; it now opens an image-level
            // group, saved with no AreaOfInterest.
            if (!currentGroup) {
                currentGroup = { annotations: [] };
            }

            currentGroup.annotations.push(annotation);
        }
    }

    // Don't forget the last group
    if (currentGroup && currentGroup.annotations.length > 0) {
        groups.push(currentGroup);
    }

    return groups;
}

function extractQualityFromPayload(payload: any): string | null {
    // Quality is stored at payload.crystal.quality
    if (payload?.crystal?.quality && typeof payload.crystal.quality === 'string') {
        return payload.crystal.quality;
    }
    return null;
}
