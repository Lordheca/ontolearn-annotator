"use server";

import { z } from "zod";
import { authedProcedure } from "@/lib/zsa-procedures";
import { checkPermission } from "@/lib/abac-client";
import { requirePermission, PermissionDeniedError } from "@/lib/abac-guards";
import {
    DataFileLifecycleError,
    archiveDataFile,
    deleteDataFilePermanently,
    restoreDataFile,
    uploaderDeleteBlocker,
    type DataFileLifecycleErrorCode,
    type UploaderDeleteBlocker,
} from "@/lib/data-file-lifecycle";

// Archive, restore and permanent deletion of an image, for the Data page, the
// Annotator and the admins' archive in Settings.
//
// Expected refusals come back as { ok: false, code } and are translated in the
// browser (like upload errors, never on the server). Anything unexpected, such as
// ABAC being unreachable, still throws.

export type ImageActionErrorCode = DataFileLifecycleErrorCode | UploaderDeleteBlocker | "FORBIDDEN";
export type ImageActionResult = { ok: true } | { ok: false; code: ImageActionErrorCode };

const imageInput = z.object({
    projectId: z.string().min(1),
    dataFileId: z.string().min(1),
});

async function run(work: () => Promise<ImageActionResult | void>): Promise<ImageActionResult> {
    try {
        return (await work()) ?? { ok: true };
    } catch (error) {
        if (error instanceof PermissionDeniedError) return { ok: false, code: "FORBIDDEN" };
        if (error instanceof DataFileLifecycleError) return { ok: false, code: error.code };
        throw error;
    }
}

/**
 * Null if this user may delete the image permanently, otherwise why not.
 * data:delete (admins) may delete any image; a member who may upload (data:write)
 * may delete their own upload while nobody else has annotated it.
 */
async function deleteBlocker(
    projectId: string,
    dataFileId: string,
    userId: string
): Promise<ImageActionErrorCode | null> {
    if (await checkPermission(projectId, "data:delete")) return null;
    if (!(await checkPermission(projectId, "data:write"))) return "FORBIDDEN";
    return uploaderDeleteBlocker(projectId, dataFileId, userId);
}

export const archiveImage = authedProcedure
    .createServerAction()
    .input(imageInput)
    .handler(async ({ input, ctx }) =>
        run(async () => {
            await requirePermission(input.projectId, "data", "archive");
            await archiveDataFile(input.projectId, input.dataFileId, ctx.user.id);
        })
    );

export const restoreImage = authedProcedure
    .createServerAction()
    .input(imageInput)
    .handler(async ({ input }) =>
        run(async () => {
            await requirePermission(input.projectId, "data", "restore");
            await restoreDataFile(input.projectId, input.dataFileId);
        })
    );

export const deleteImage = authedProcedure
    .createServerAction()
    .input(imageInput)
    .handler(async ({ input, ctx }) =>
        run(async () => {
            const blocker = await deleteBlocker(input.projectId, input.dataFileId, ctx.user.id);
            if (blocker) return { ok: false, code: blocker };
            await deleteDataFilePermanently(input.projectId, input.dataFileId);
        })
    );

/**
 * What the delete dialog needs before showing its buttons: whether "Delete
 * permanently" is available (and if not, why), and how many annotations drawn by
 * people would be lost.
 */
export const getImageDeleteInfo = authedProcedure
    .createServerAction()
    .input(imageInput)
    .handler(async ({ input, ctx }) => {
        try {
            const blocker = await deleteBlocker(input.projectId, input.dataFileId, ctx.user.id);
            const userAnnotationCount = await ctx.prisma.annotation.count({
                where: {
                    dataFileId: input.dataFileId,
                    author: "USER",
                    dataFile: { source: { projectId: input.projectId } },
                },
            });
            return { ok: true as const, blocker, userAnnotationCount };
        } catch (error) {
            if (error instanceof DataFileLifecycleError) {
                return { ok: false as const, code: error.code as ImageActionErrorCode };
            }
            throw error;
        }
    });

    
/**
 * "Found in the archive, restore?" after an upload. Checked with data:write rather
 * than data:restore: the uploader just tried to add these exact images, and restoring
 * loses nothing. Ids that are not archived images of this project (already restored
 * meanwhile, another project) are left alone.
 */
export const restoreUploadMatches = authedProcedure
    .createServerAction()
    .input(
        z.object({
            projectId: z.string().min(1),
            // A 5K zip can find many; one call restores them all.
            dataFileIds: z.array(z.string().min(1)).min(1).max(10000),
        })
    )
    .handler(async ({ input, ctx }) => {
        try {
            await requirePermission(input.projectId, "data", "write");
        } catch (error) {
            if (error instanceof PermissionDeniedError) return { ok: false as const, code: "FORBIDDEN" as const };
            throw error;
        }
        const { count } = await ctx.prisma.dataFile.updateMany({
            where: {
                id: { in: Array.from(new Set(input.dataFileIds)) },
                source: { projectId: input.projectId },
                archivedAt: { not: null },
            },
            data: { archivedAt: null, archivedById: null },
        });
        return { ok: true as const, restored: count };
    });