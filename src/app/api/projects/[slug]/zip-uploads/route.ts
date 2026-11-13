import { z } from "zod";
import { NextResponse } from "next/server";
import { MAX_ZIP_ENTRIES, startZipUpload } from "@/lib/zip-upload";
import { errorResponse, knownErrorResponse, projectForUpload } from "./_lib";

// POST /api/projects/[slug]/zip-uploads: start (or resume) the upload of a zip read in
// the browser (TICKET-F1-13). Multipart:
//   sourceTypeId  the upload type chosen in the form
//   zipName       the zip's file name
//   zipSize       its size in bytes
//   entries       JSON array of every entry name of the zip
//   labelFile     the zip's label file (labelFileToSend in zip-entries.ts), if any
//   labelFileName its name inside the zip ("photos/labels.xlsx"); the File's own name
//                 is used if absent (browsers may drop folders from multipart file names)
// The zip itself is never sent. 201 for a new upload, 200 when resumed.

// A label file of 5K rows is ~150 KB; 10 MB leaves room for a large Excel.
const MAX_LABEL_FILE_BYTES = 10 * 1024 * 1024;

const startSchema = z.object({
    sourceTypeId: z.string().min(1),
    zipName: z.string().trim().min(1).max(255),
    zipSize: z.coerce.number().int().nonnegative(),
    entries: z.array(z.string().min(1).max(1024)).max(MAX_ZIP_ENTRIES),
});

export async function POST(request: Request, { params }: { params: { slug: string } }) {
    const project = await projectForUpload(params.slug);
    if (project instanceof Response) return project;

    let form: FormData;
    try {
        form = await request.formData();
    } catch {
        return errorResponse(400, "BAD_REQUEST", "Expected a multipart/form-data body");
    }

    let entries: unknown;
    try {
        entries = JSON.parse(String(form.get("entries") ?? ""));
    } catch {
        return errorResponse(400, "BAD_REQUEST", "Field 'entries' must be a JSON array of names");
    }
    const parsed = startSchema.safeParse({
        sourceTypeId: form.get("sourceTypeId"),
        zipName: form.get("zipName"),
        zipSize: form.get("zipSize"),
        entries,
    });
    if (!parsed.success) {
        return errorResponse(400, "BAD_REQUEST", "Invalid input", { details: parsed.error.errors });
    }

    const rawLabel = form.get("labelFile");
    if (rawLabel !== null && !(rawLabel instanceof File)) {
        return errorResponse(400, "BAD_REQUEST", "Field 'labelFile' must be a file");
    }
    if (rawLabel && rawLabel.size > MAX_LABEL_FILE_BYTES) {
        return errorResponse(400, "TOO_LARGE", `The label file must be at most ${MAX_LABEL_FILE_BYTES} bytes`);
    }

    const rawLabelName = form.get("labelFileName");
    const labelName = typeof rawLabelName === "string" && rawLabelName ? rawLabelName : rawLabel?.name;

    try {
        const result = await startZipUpload({
            projectId: project.id,
            uploadedById: project.userId,
            ...parsed.data,
            labelFile: rawLabel
                ? { name: labelName!, bytes: new Uint8Array(await rawLabel.arrayBuffer()) }
                : null,
        });
        return NextResponse.json(result, { status: result.resumed ? 200 : 201 });
    } catch (error) {
        return knownErrorResponse(error);
    }
}