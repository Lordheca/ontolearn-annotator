import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import prisma from "@/lib/prisma";
import { PermissionDeniedError, requireWrite } from "@/lib/abac-guards";
import { ZipUploadError } from "@/lib/zip-upload";
import { LabelFileMismatchError } from "@/lib/zip-labels";

// Shared by the zip-upload routes of the browser (TICKET-F1-13): session, project,
// data:write (F1-12 lets USER upload), and the error responses. Errors always carry a
// `code` the browser can switch on; `error` is English, for logs.

export function errorResponse(status: number, code: string, error: string, extra: Record<string, unknown> = {}) {
    return NextResponse.json({ code, error, ...extra }, { status });
}

/** The project the user may upload to, or the Response to send. */
export async function projectForUpload(slug: string): Promise<{ id: string; userId: string } | Response> {
    const session = await auth();
    if (!session?.user?.id) return errorResponse(401, "UNAUTHORIZED", "Unauthorized");
    const userId = session.user.id;

    const project = await prisma.project.findUnique({ where: { slug }, select: { id: true } });
    if (!project) return errorResponse(404, "PROJECT_NOT_FOUND", "Project not found");

    try {
        await requireWrite(project.id, "data");
    } catch (error) {
        if (error instanceof PermissionDeniedError) {
            return errorResponse(403, "FORBIDDEN", "You do not have permission to upload data to this project.");
        }
        throw error;
    }
    return { id: project.id, userId };
}

/** ZipUploadError and LabelFileMismatchError as responses; anything else is rethrown (500). */
export function knownErrorResponse(error: unknown): Response {
    if (error instanceof ZipUploadError) {
        return errorResponse(error.status, error.code, error.message, error.extra);
    }
    if (error instanceof LabelFileMismatchError) {
        return errorResponse(400, "LABEL_FILE_MISMATCH", error.message, { expected: error.expected });
    }
    throw error;
}