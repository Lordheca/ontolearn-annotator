import { z } from "zod";
import { NextResponse } from "next/server";
import { ZIP_GROUP_SIZE, storeZipImages, type ZipImageInput } from "@/lib/zip-upload";
import { errorResponse, knownErrorResponse, projectForUpload } from "../../_lib";

// POST /api/projects/[slug]/zip-uploads/[sourceId]/files: one group of images of a zip
// upload (TICKET-F1-13). Multipart:
//   file  repeated, 1 to ZIP_GROUP_SIZE images (the File name is the image's file name)
//   meta  JSON array, one item per file in the same order: { entry, expertCode }
//         entry = name inside the zip ("photos/a.jpg"); expertCode = from start, or null
// 200 with { results: [{ entry, status, problem? }] }, one per image, in order. A
// problem with one image never fails the request.

const metaSchema = z
    .array(z.object({ entry: z.string().min(1).max(1024), expertCode: z.string().max(64).nullable() }))
    .min(1)
    .max(ZIP_GROUP_SIZE);

export async function POST(
    request: Request,
    { params }: { params: { slug: string; sourceId: string } }
) {
    const project = await projectForUpload(params.slug);
    if (project instanceof Response) return project;

    let form: FormData;
    try {
        form = await request.formData();
    } catch {
        return errorResponse(400, "BAD_REQUEST", "Expected a multipart/form-data body");
    }

    const files = form.getAll("file");
    let meta: unknown;
    try {
        meta = JSON.parse(String(form.get("meta") ?? ""));
    } catch {
        return errorResponse(400, "BAD_REQUEST", "Field 'meta' must be a JSON array");
    }
    const parsed = metaSchema.safeParse(meta);
    if (!parsed.success) {
        return errorResponse(400, "BAD_REQUEST", "Invalid 'meta'", { details: parsed.error.errors });
    }
    if (files.length !== parsed.data.length || !files.every((file) => file instanceof File)) {
        return errorResponse(400, "BAD_REQUEST", "Send one 'file' per item of 'meta', in the same order");
    }

    const images: ZipImageInput[] = parsed.data.map((item, i) => ({
        entry: item.entry,
        file: files[i] as File,
        expertCode: item.expertCode,
    }));
    try {
        const results = await storeZipImages({ projectId: project.id, sourceId: params.sourceId, images });
        return NextResponse.json({ results });
    } catch (error) {
        return knownErrorResponse(error);
    }
}