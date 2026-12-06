import prisma from "@/lib/prisma";
import { requireRead } from "@/lib/abac-guards";
import {
    currentCategories,
    summarizeCategories,
    summarizeFinalCategories,
    type AnnotationWithTypes,
    type ImageCategories,
    type FinalCategory,
} from "@/lib/annotations";

/**
 * A recently uploaded file, as the dashboard table needs it.
 *
 * `DataFile` hangs off a `Source` rather than off the project, so the project-scoped
 * shape is built here instead of leaking the join into the table columns.
 */
export type RecentDataFile = {
    id: string;
    name: string;
    uploadedAt: Date;
    filePath: string;
    categories?: ImageCategories;
    /** The annotator's categories, or the category given at upload (F1-22). */
    currentCategories?: FinalCategory[];
};

// The category columns of one image: ML suggestions, and the current category (F1-22).
function categoryColumns(annotations: AnnotationWithTypes[]) {
    const categories = summarizeCategories(annotations);
    return { categories, currentCategories: currentCategories(summarizeFinalCategories(annotations), categories) };
}

export default async function fetchLastData(projectId: string): Promise<RecentDataFile[]> {
    // Check permission to read data
    await requireRead(projectId, "data");

    // Reads DataFile: every upload path (UI and upload.py via
    // /api/v1/projects/[projectId]/sources/[id]/files) lands there. The legacy
    // Data model was dropped in migration drop_legacy_data.
    const files = await prisma.dataFile.findMany({
        where: {
            source: {
                projectId: projectId,
            },
            archivedAt: null,
        },
        orderBy: {
            createdAt: "desc",
        },
        take: 5,
        select: {
            id: true,
            name: true,
            createdAt: true,
            filePath: true,
            // Same fields as fetchAllDataFiles
            annotations: {
                select: {
                    author: true,
                    modelVersion: true,
                    createdAt: true,
                    parentAnnotationId: true,
                    annotationTypes: {
                        select: {
                            rank: true,
                            confidence: true,
                            classType: { select: { id: true, name: true, code: true, translations: true } },
                        },
                    },
                },
            },
        },
    });

    return files.map((file) => ({
        id: file.id,
        name: file.name,
        uploadedAt: file.createdAt,
        filePath: file.filePath,
        ...categoryColumns(file.annotations),
    }));
}

/**
 * Every DataFile in a project, newest first -- what the Data page's own
 * "Data" tab needs. Kept separate from fetchLastData (the Dashboard's
 * 5-most-recent widget) so that call site's behavior doesn't change.
 */
export async function fetchAllDataFiles(projectId: string): Promise<RecentDataFile[]> {
    await requireRead(projectId, "data");

    const files = await prisma.dataFile.findMany({
        where: {
            source: {
                projectId: projectId,
            },
            archivedAt: null,
        },
        orderBy: {
            createdAt: "desc",
        },
        select: {
            id: true,
            name: true,
            createdAt: true,
            filePath: true,
            // Only the fields the category columns need.
            annotations: {
                select: {
                    author: true,
                    modelVersion: true,
                    createdAt: true,
                    parentAnnotationId: true,
                    annotationTypes: {
                        select: {
                            rank: true,
                            confidence: true,
                            classType: { select: { id: true, name: true, code: true, translations: true } },
                        },
                    },
                },
            },
        },
    });

    return files.map((file) => ({
        id: file.id,
        name: file.name,
        uploadedAt: file.createdAt,
        filePath: file.filePath,
        ...categoryColumns(file.annotations),
    }));
}