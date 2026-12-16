import { classLabelWithCode } from "@/lib/class-label";
import prisma from "@/lib/prisma";
import { requireRead } from "@/lib/abac-guards";
import { summarizeCategories, summarizeFinalCategories, currentCategories } from "@/lib/annotations";
import { groupUploads, parseUploadKey, type UploadEntry, type UploadCsvRow } from "@/lib/upload-history";

// Upload history (F1-24): the uploads of a project and the CSV rows of one upload.

export async function fetchUploadHistory(projectId: string): Promise<UploadEntry[]> {
    await requireRead(projectId, "data");

    const sources = await prisma.source.findMany({
        where: { projectId },
        orderBy: { uploadedAt: "desc" },
        select: {
            id: true,
            uploadedAt: true,
            uploadBatchId: true,
            uploadedBy: { select: { name: true, email: true } },
            _count: { select: { dataFiles: { where: { archivedAt: null } } } },
        },
    });

    return groupUploads(sources.map((s) => ({
        id: s.id,
        uploadedAt: s.uploadedAt,
        uploadBatchId: s.uploadBatchId,
        uploaderName: s.uploadedBy?.name ?? s.uploadedBy?.email ?? null,
        imageCount: s._count.dataFiles,
    })));
}

// Class names in the viewer's language (F1-11 issue 9).
export async function fetchUploadCsvRows(projectId: string, key: string, locale = "en"): Promise<UploadCsvRow[]> {
    await requireRead(projectId, "data");

    const parsed = parseUploadKey(key);
    if (!parsed) return [];
    const source = "uploadBatchId" in parsed
        ? { projectId, uploadBatchId: parsed.uploadBatchId }
        : { projectId, id: parsed.sourceId };

    const files = await prisma.dataFile.findMany({
        where: { source, archivedAt: null },
        orderBy: { name: "asc" },
        select: {
            name: true,
            createdAt: true,
            // Same fields as fetchAllDataFiles: the CSV shows what the tables show.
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

    return files.map((file) => {
        const categories = summarizeCategories(file.annotations);
        const top = categories.ml?.labels[0] ?? null;
        const current = currentCategories(summarizeFinalCategories(file.annotations), categories);
        return {
            name: file.name,
            uploadedAt: file.createdAt.toISOString(),
            mlSuggestion: top ? classLabelWithCode(top, locale) : "",
            mlConfidence: top ? top.confidence : null,
            currentCategory: current.map((c) => classLabelWithCode(c, locale)).join(" | "),
        };
    });
}
