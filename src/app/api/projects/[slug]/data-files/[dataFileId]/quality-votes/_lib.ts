import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import prisma from "@/lib/prisma";
import { PermissionDeniedError, requireRead, requireWrite } from "@/lib/abac-guards";

// Shared by the quality-vote routes (F1-09): session, project, permission, the image
// and the caller's role in the project. Errors carry a `code` the panel can switch on;
// `error` is English, for logs.

export function errorResponse(status: number, code: string, error: string) {
    return NextResponse.json({ code, error }, { status });
}

export type VotingContext = {
    projectId: string;
    dataFileId: string;
    userId: string;
    /** The caller's role in the project: only USER votes; ADMIN sees the counts. */
    role: "ADMIN" | "USER";
};

/**
 * Who is calling and on which image, or the Response to send. Reading the votes needs
 * task:read and voting task:write, the annotator's own permissions: no policy change.
 */
export async function votingContext(
    params: { slug: string; dataFileId: string },
    need: "read" | "write"
): Promise<VotingContext | Response> {
    const session = await auth();
    if (!session?.user?.id) return errorResponse(401, "UNAUTHORIZED", "Unauthorized");
    const userId = session.user.id;

    const project = await prisma.project.findUnique({
        where: { slug: params.slug },
        select: { id: true },
    });
    if (!project) return errorResponse(404, "PROJECT_NOT_FOUND", "Project not found");

    try {
        await (need === "write" ? requireWrite : requireRead)(project.id, "task");
    } catch (error) {
        if (error instanceof PermissionDeniedError) {
            return errorResponse(403, "FORBIDDEN", "You do not have access to this project's annotations.");
        }
        throw error;
    }

    const member = await prisma.projectMember.findFirst({
        where: { projectId: project.id, userId },
        select: { role: true },
    });
    if (!member) return errorResponse(403, "FORBIDDEN", "You are not a member of this project.");

    // Scoped through Source so an image of another project cannot be targeted.
    const dataFile = await prisma.dataFile.findFirst({
        where: { id: params.dataFileId, source: { projectId: project.id } },
        select: { id: true },
    });
    if (!dataFile) return errorResponse(404, "IMAGE_NOT_FOUND", "Image not found");

    return { projectId: project.id, dataFileId: dataFile.id, userId, role: member.role };
}