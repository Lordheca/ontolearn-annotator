import prisma from "@/lib/prisma";
import { deleteStoredObjects } from "@/lib/image-upload";

// Archive, restore and permanent deletion of an image (DataFile).
//
// Permission checks (data:archive, data:restore, data:delete) are done by the callers;
// these functions only enforce the rules that depend on the data itself. Every lookup
// is scoped to the project, so an id from another project is NOT_FOUND.

export type DataFileLifecycleErrorCode =
    | "NOT_FOUND"
    | "ALREADY_ARCHIVED"
    | "NOT_ARCHIVED"
    | "HAS_QUESTIONS";

export class DataFileLifecycleError extends Error {
    constructor(public readonly code: DataFileLifecycleErrorCode, message: string) {
        super(message);
        this.name = "DataFileLifecycleError";
    }
}

/** Why a member without data:delete may not delete this image, or null if they may. */
export type UploaderDeleteBlocker = "NOT_UPLOADER" | "ANNOTATED_BY_OTHERS";

async function findInProject(projectId: string, dataFileId: string) {
    const dataFile = await prisma.dataFile.findFirst({
        where: { id: dataFileId, source: { projectId } },
        select: {
            id: true,
            filePath: true,
            previewPath: true,
            archivedAt: true,
            source: { select: { uploadedById: true } },
        },
    });
    if (!dataFile) {
        throw new DataFileLifecycleError("NOT_FOUND", `Image ${dataFileId} not found in project ${projectId}`);
    }
    return dataFile;
}

/** Hides the image everywhere except the admins' archive. Nothing is deleted. */
export async function archiveDataFile(projectId: string, dataFileId: string, userId: string): Promise<void> {
    const dataFile = await findInProject(projectId, dataFileId);
    if (dataFile.archivedAt) {
        throw new DataFileLifecycleError("ALREADY_ARCHIVED", `Image ${dataFileId} is already archived`);
    }
    await prisma.dataFile.update({
        where: { id: dataFile.id },
        data: { archivedAt: new Date(), archivedById: userId },
    });
}

/** Brings an archived image back, with all its annotations. */
export async function restoreDataFile(projectId: string, dataFileId: string): Promise<void> {
    const dataFile = await findInProject(projectId, dataFileId);
    if (!dataFile.archivedAt) {
        throw new DataFileLifecycleError("NOT_ARCHIVED", `Image ${dataFileId} is not archived`);
    }
    await prisma.dataFile.update({
        where: { id: dataFile.id },
        data: { archivedAt: null, archivedById: null },
    });
}

/**
 * The rule for members who may not delete any image: they may delete an image they
 * uploaded while nobody else has annotated it. Expert and ML annotations do not count:
 * the expert category came with the upload and the ML suggestion can be computed again.
 * Images uploaded before the uploader was recorded have no uploader: admins only.
 */
export async function uploaderDeleteBlocker(
    projectId: string,
    dataFileId: string,
    userId: string
): Promise<UploaderDeleteBlocker | null> {
    const dataFile = await findInProject(projectId, dataFileId);
    if (dataFile.source.uploadedById !== userId) return "NOT_UPLOADER";

    const byOthers = await prisma.annotation.count({
        where: {
            dataFileId: dataFile.id,
            author: "USER",
            // `not` alone would skip rows with no userId; those count as someone else's.
            OR: [{ userId: { not: userId } }, { userId: null }],
        },
    });
    return byOthers > 0 ? "ANNOTATED_BY_OTHERS" : null;
}

/**
 * Deletes the image, its annotations (expert, ML and user), their labels and regions,
 * and its saved workflow trace, then its original and preview in storage.
 * Refused for an image used by a Headwork question.
 */
export async function deleteDataFilePermanently(
    projectId: string,
    dataFileId: string
): Promise<{ annotationsDeleted: number }> {
    const dataFile = await findInProject(projectId, dataFileId);

    const questions = await prisma.question.count({ where: { dataFileId: dataFile.id } });
    if (questions > 0) {
        throw new DataFileLifecycleError("HAS_QUESTIONS", `Image ${dataFileId} is used by ${questions} question(s)`);
    }

    // Children first: the relations to DataFile and Annotation are Restrict, so the
    // database refuses to delete a row that still has annotations or labels.
    const annotationsDeleted = await prisma.$transaction(async (tx) => {
        const annotations = await tx.annotation.findMany({
            where: { dataFileId: dataFile.id },
            select: { id: true, areaOfInterestId: true },
        });
        const annotationIds = annotations.map((a) => a.id);
        const areaIds = annotations
            .map((a) => a.areaOfInterestId)
            .filter((id): id is string => id !== null);

        await tx.annotationType.deleteMany({ where: { annotationId: { in: annotationIds } } });
        await tx.annotation.deleteMany({ where: { id: { in: annotationIds } } });
        // A region still used by another annotation stays.
        await tx.areaOfInterest.deleteMany({ where: { id: { in: areaIds }, annotations: { none: {} } } });
        // The AnnotationSession goes with the DataFile (onDelete: Cascade).
        await tx.dataFile.delete({ where: { id: dataFile.id } });
        return annotationIds.length;
    });

    // After the commit: if storage fails, an unused file is left behind, never a row
    // pointing at a missing file. deleteStoredObjects logs failures and never throws.
    await deleteStoredObjects([dataFile.filePath, dataFile.previewPath]);
    return { annotationsDeleted };
}