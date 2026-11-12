import prisma from "@/lib/prisma";
import { checkPermissionForApiKey } from "@/lib/abac-client";
import { checkAccessOrRespond } from "@/lib/abac-route-guard";
import { storeSourceImage } from "@/lib/store-source-image";

// Machine upload for the files extracted from a Source (today: upload.py unpacking a
// zip-file Source). Replaces the legacy POST /api/v1/projects/[projectId]/data, which
// created a `Data` row with a filename and never received the image bytes.
//
// One image per request, multipart field "file". Storing it (checksum dedupe, bucket,
// preview, DataFile, expert category) is storeSourceImage, shared with the browser's
// zip upload (TICKET-F1-13).
//
// Optional multipart field "expertCode": the class code the expert gave this image
// (label file of an annotated zip). A known code is stored as an EXPERT annotation and
// copied into the object metadata. An unknown code never blocks the image: it is stored
// without category and the response says so.

type Props = {
    params: {
        projectId: string;
        id: string;
    };
};

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
    });
}

export async function POST(request: Request, { params }: Props) {
    const denied = await checkAccessOrRespond(() =>
        checkPermissionForApiKey(request, params.projectId, "data:write")
    );
    if (denied) return denied;

    // Scoped by projectId: a key from project A cannot write under a Source of project B
    // even if it knows the Source id.
    const source = await prisma.source.findFirst({
        where: { id: params.id, projectId: params.projectId },
        select: { id: true, status: true, destination: true },
    });
    if (!source) {
        return json({ error: "Source not found" }, 404);
    }
    if (source.status === "COMPLETED" || source.status === "FAILED") {
        return json(
            { code: "SOURCE_CLOSED", error: `Source is ${source.status} and no longer accepts files` },
            409
        );
    }

    let form: FormData;
    try {
        form = await request.formData();
    } catch {
        return json({ code: "BAD_REQUEST", error: "Expected a multipart/form-data body" }, 400);
    }

    const file = form.get("file");
    if (!(file instanceof File)) {
        return json({ code: "BAD_REQUEST", error: "Missing multipart field 'file'" }, 400);
    }

    const rawExpertCode = form.get("expertCode");
    if (rawExpertCode !== null && typeof rawExpertCode !== "string") {
        return json({ code: "BAD_REQUEST", error: "Field 'expertCode' must be text" }, 400);
    }

    // No zipEntry: upload.py dedupes inside the zip itself, so any image already in the
    // project, in this Source or another, is a plain DUPLICATE here.
    const result = await storeSourceImage({
        projectId: params.projectId,
        source,
        file,
        expertCode: rawExpertCode,
    });

    switch (result.status) {
        case "REFUSED":
            return json({ code: result.code, error: result.error }, 400);
        case "DUPLICATE":
        case "ARCHIVED":
        case "ALREADY_STORED":
        case "DUPLICATE_IN_ZIP":
            // Still a DUPLICATE for upload.py, which skips the image either way;
            // `archived` tells a caller that it can be restored instead.
            return json(
                {
                    code: "DUPLICATE",
                    error: "Duplicate image",
                    checksum: result.checksum,
                    existing: result.existing,
                    archived: result.status === "ARCHIVED",
                },
                409
            );
        case "STORED":
            return result.expertCategory
                ? json({ ...result.dataFile, expertCategory: result.expertCategory }, 201)
                : json(result.dataFile, 201);
        case "UNREADABLE":
            // Not reached: this route does not ask for checkReadable (upload.py checks
            // readability itself). Kept so the switch covers every result.
            return json({ code: "BAD_REQUEST", error: result.detail }, 400);
    }
}