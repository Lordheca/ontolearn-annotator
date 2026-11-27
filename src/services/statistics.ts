import prisma from "@/lib/prisma";
import { requireRead } from "@/lib/abac-guards";
import { summarizeCategories,expertMlDisagree } from "@/lib/annotations";
import { sortByPosition } from "@/lib/class-types-order";
import { MODEL_TEST_ACCURACY } from "@/lib/model-info";

export type DashboardCategories = {
    agreement: { agree: number; compared: number };
    modelVersion: string | null;
    testAccuracy: number | null;
    /** Images the current model has classified, out of all images. */
    coverage: { classified: number; total: number };
    distribution: { code: string | null; name: string; translations?: unknown; count: number }[];
    /** Images per top-1 class of the current model, same rows and order as distribution. */
    mlDistribution: { code: string | null; name: string; translations?: unknown; count: number }[];
    withExpert: number;
    withoutExpert: number;
};

/**
 * Expert/model agreement and the images per expert category, for the Dashboard.
 * Same rule as the Annotations "disagree" filter: newest ML annotation of each image,
 * top 1, exact class (expertMlDisagree).
 */
export async function fetchDashboardCategories(projectId: string): Promise<DashboardCategories> {
    await requireRead(projectId, "statistics");

    const [files, classTypes] = await Promise.all([
        prisma.dataFile.findMany({
            where: { source: { projectId }, archivedAt: null },
            select: {
                annotations: {
                    where: { author: { in: ["EXPERT", "ML"] } },
                    select: {
                        author: true,
                        modelVersion: true,
                        createdAt: true,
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
    ]);

        // Current model: the version of the newest ML prediction in the project. Agreement only
    // counts that version's predictions, so a reclassification in progress does not mix models.
    let modelVersion: string | null = null;
    let newestAt = -Infinity;
    for (const file of files) {
        for (const a of file.annotations) {
            if (a.author !== "ML" || !a.modelVersion || a.annotationTypes.length === 0) continue;
            const at = a.createdAt.getTime();
            if (at > newestAt) {
                newestAt = at;
                modelVersion = a.modelVersion;
            }
        }
    }

    const countByClassId = new Map<string, number>();
    const mlCountByClassId = new Map<string, number>();
    let agree = 0;
    let compared = 0;
    let withExpert = 0;
    let classified = 0;

    for (const file of files) {
        const current = file.annotations.filter(
            (a) => a.author === "EXPERT" || (a.author === "ML" && a.modelVersion === modelVersion),
        );
        const categories = summarizeCategories(current);
        const expertId = categories.expert?.id;
        if (expertId) {
            withExpert++;
            countByClassId.set(expertId, (countByClassId.get(expertId) ?? 0) + 1);
        }
        if (categories.ml?.labels[0]) classified++;
        const mlId = categories.ml?.labels[0]?.id;
        if (mlId) mlCountByClassId.set(mlId, (mlCountByClassId.get(mlId) ?? 0) + 1);
        if (categories.expert && categories.ml?.labels[0]) {
            compared++;
            if (!expertMlDisagree(categories)) agree++;
        }
    }

    // Same rows for both charts, so the expert and ML bars line up class by class.
    const shown = sortByPosition(classTypes).filter(
        (c) => c.status === "ACTIVE" || countByClassId.has(c.id) || mlCountByClassId.has(c.id),
    );
    const rows = (counts: Map<string, number>) =>
        shown.map((c) => ({ code: c.code, name: c.name, translations: c.translations, count: counts.get(c.id) ?? 0 }));
    const distribution = rows(countByClassId);
    const mlDistribution = rows(mlCountByClassId);

    return {
        agreement: { agree, compared },
        modelVersion,
        testAccuracy: modelVersion ? MODEL_TEST_ACCURACY[modelVersion] ?? null : null,
        coverage: { classified, total: files.length },
        distribution,
        mlDistribution,
        withExpert,
        withoutExpert: files.length - withExpert,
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