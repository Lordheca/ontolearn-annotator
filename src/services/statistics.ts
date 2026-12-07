import prisma from "@/lib/prisma";
import { requireRead } from "@/lib/abac-guards";
import { currentCategories, summarizeCategories, summarizeFinalCategories, type AnnotationWithTypes } from "@/lib/annotations";
import { sortByPosition } from "@/lib/class-types-order";
import { MODEL_TEST_ACCURACY, activeOrNewest } from "@/lib/model-info";

export type DashboardCategories = {
    modelVersion: string | null;
    testAccuracy: number | null;
    /** Images the current model has classified, out of all images. */
    coverage: { classified: number; total: number };
    /** Images per current category (F1-22), one row per class. */
    distribution: { code: string | null; name: string; translations?: unknown; count: number }[];
    /** Images per top-1 class of the current model, same rows and order as distribution. */
    mlDistribution: { code: string | null; name: string; translations?: unknown; count: number }[];
    withCurrent: number;
    withoutCurrent: number;
};

type DashboardFile = { annotations: AnnotationWithTypes[] };

/**
 * The current model: the version of the newest ML prediction in the project. Only that
 * version's predictions are counted, so a reclassification in progress does not mix models.
 */
export function currentModelVersion(files: DashboardFile[]): string | null {
    let modelVersion: string | null = null;
    let newestAt = -Infinity;
    for (const file of files) {
        for (const a of file.annotations) {
            if (a.author !== "ML" || !a.modelVersion || a.annotationTypes.length === 0) continue;
            const at = new Date(a.createdAt).getTime();
            if (at > newestAt) {
                newestAt = at;
                modelVersion = a.modelVersion;
            }
        }
    }
    return modelVersion;
}

/**
 * Per image: its current categories (F1-22: the annotator's, else the category given at
 * upload; each class once per image) and the current model's top-1 class.
 */
export function countCategories(files: DashboardFile[], modelVersion: string | null) {
    const countByClassId = new Map<string, number>();
    const mlCountByClassId = new Map<string, number>();
    let withCurrent = 0;
    let classified = 0;

    for (const file of files) {
        const latest = file.annotations.filter(
            (a) => a.author === "EXPERT" || (a.author === "ML" && a.modelVersion === modelVersion),
        );
        const categories = summarizeCategories(latest);
        const current = currentCategories(summarizeFinalCategories(file.annotations), categories);
        if (current.length > 0) withCurrent++;
        for (const c of current) {
            if (c.id) countByClassId.set(c.id, (countByClassId.get(c.id) ?? 0) + 1);
        }
        const top = categories.ml?.labels[0];
        if (top) classified++;
        if (top?.id) mlCountByClassId.set(top.id, (mlCountByClassId.get(top.id) ?? 0) + 1);
    }
    return { countByClassId, mlCountByClassId, withCurrent, classified };
}

/** The Dashboard's model figures and its two class charts (current categories, ML). */
export async function fetchDashboardCategories(projectId: string): Promise<DashboardCategories> {
    await requireRead(projectId, "statistics");

    const [files, classTypes, project] = await Promise.all([
        prisma.dataFile.findMany({
            where: { source: { projectId }, archivedAt: null },
            select: {
                annotations: {
                    // USER: the annotator's crystals, for the current category (F1-22).
                    where: { author: { in: ["EXPERT", "ML", "USER"] } },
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
        }),
        prisma.classType.findMany({
            where: { projectId },
            select: { id: true, name: true, code: true, position: true, status: true, translations: true },
        }),
        prisma.project.findUnique({ where: { id: projectId }, select: { activeModelVersion: true } }),
    ]);

    const modelVersion = activeOrNewest(project?.activeModelVersion, currentModelVersion(files));
    const { countByClassId, mlCountByClassId, withCurrent, classified } = countCategories(files, modelVersion);

    // Same rows for both charts, so the current and ML bars line up class by class.
    const shown = sortByPosition(classTypes).filter(
        (c) => c.status === "ACTIVE" || countByClassId.has(c.id) || mlCountByClassId.has(c.id),
    );
    const rows = (counts: Map<string, number>) =>
        shown.map((c) => ({ code: c.code, name: c.name, translations: c.translations, count: counts.get(c.id) ?? 0 }));

    return {
        modelVersion,
        testAccuracy: modelVersion ? MODEL_TEST_ACCURACY[modelVersion] ?? null : null,
        coverage: { classified, total: files.length },
        distribution: rows(countByClassId),
        mlDistribution: rows(mlCountByClassId),
        withCurrent,
        withoutCurrent: files.length - withCurrent,
    };
}

export type HeaderStatistics = {
    accuracy: {
        value: number;
    };
    data: {
        value: number;
    };
    annotatedData: {
        value: number;
    };
    users: {
        value: number;
    };
}

export async function fetchHeaderStatistics(projectId: string): Promise<HeaderStatistics> {
    // Check permission to read statistics
    await requireRead(projectId, "statistics");

    const numberOfUsers = await prisma.projectMember.count({
        where: {
            projectId: projectId
        }
    })

    // Counts DataFile, not the older Data model: uploads made through the UI land in
    // DataFile (under a Source), so this tile used to read 0 for a project that had
    // files. Data is still what /api/v1/.../data writes — see TODO.md.
    const numberOfData = await prisma.dataFile.count({
        where: {
            source: {
                projectId: projectId
            },
            archivedAt: null,
        }
    });

    // Was hardcoded to 0, so the tile could never show anything else.
    // "Annotated" means annotated by a person: an image that only has an expert
    // category or an ML suggestion is still waiting for annotation.
    const numberOfAnnotatedData = await prisma.dataFile.count({
        where: {
            source: {
                projectId: projectId
            },
            archivedAt: null,
            annotations: {
                some: { author: "USER"}
            }
        }
    });

    const accuracy = await prisma.statistics.findFirst({
        where: {
            projectId: projectId,
            epoch: {
                gte: 0
            }
        },
        orderBy: {
            epoch: 'desc'
        }
    });

    return {
        // The only ML-fed figure here: written by POST /api/v1/projects/[id]/statistics
        // during training, so it stays at 0 until a model has run.
        accuracy: {
            value: accuracy ? accuracy.accuracy : 0.0,
        },
        data: {
            value: numberOfData,
        },
        annotatedData: {
            value: numberOfAnnotatedData,
        },
        users: {
            value: numberOfUsers,
        }
    }
}