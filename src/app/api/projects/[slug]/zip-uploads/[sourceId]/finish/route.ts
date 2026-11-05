import { NextResponse } from "next/server";
import { finishZipUpload } from "@/lib/zip-upload";
import { knownErrorResponse, projectForUpload } from "../../_lib";

// POST /api/projects/[slug]/zip-uploads/[sourceId]/finish: close a zip upload once every
// image was sent (TICKET-F1-13). No body: everything is recounted from the database.
// 200 with { imagesStored, statusInfo } (statusInfo as the Sources tab shows it);
// 409 INCOMPLETE with { missing } if some images of the zip were never sent.

export async function POST(
    _request: Request,
    { params }: { params: { slug: string; sourceId: string } }
) {
    const project = await projectForUpload(params.slug);
    if (project instanceof Response) return project;

    try {
        return NextResponse.json(await finishZipUpload({ projectId: project.id, sourceId: params.sourceId }));
    } catch (error) {
        return knownErrorResponse(error);
    }
}