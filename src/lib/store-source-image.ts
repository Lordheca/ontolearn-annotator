import { createHash } from "crypto";
import { v4 as uuidv4 } from "uuid";
import type { DataFile, DataFileDestination } from "@prisma/client";
import prisma from "@/lib/prisma";
import { putObject } from "@/lib/storage";
import { createExpertAnnotation, resolveExpertCode } from "@/lib/annotations";
import { deleteStoredObjects, storePreview } from "@/lib/image-upload";
import { makePreview } from "@/lib/image-preview";

// Stores one image of a multi-file Source (TICKET-F1-13, step 2). Shared by:
//   - POST /api/v1/projects/[projectId]/sources/[id]/files (API key; upload.py unpacking a zip)
//   - the zip-upload route of the browser (session; F1-13 step 3)
//
// The bytes go to the bucket (original + preview, F1-01) and a DataFile is created under
// the Source, with the expert category of the label file if the code is a class of the
// project. Its destination is inherited from the Source, never taken from the caller.
//
// The caller has already checked the permission and that the Source is open.

/** Image extensions accepted inside a zip (upload-limits.ts minus svg / dzi). */
export const SOURCE_IMAGE_EXTENSIONS: readonly string[] = ["jpg", "jpeg", "png", "gif", "bmp", "webp", "tiff"];
export const SOURCE_IMAGE_MAX_BYTES = 20 * 1024 * 1024;

export type StoreSourceImageInput = {
    projectId: string;
    source: { id: string; destination: DataFileDestination };
    file: File;
    /** Class code given by the expert (label file), or null. */
    expertCode: string | null;
    /**
     * Name of the image inside its zip ("photos/a.jpg"), sent by the browser route only.
     * Stored in DataFile.metadata.zipEntry; with it, an image whose bytes are already in
     * this same Source is told apart: same entry = resumed upload (ALREADY_STORED),
     * another entry = two copies inside the zip (DUPLICATE_IN_ZIP).
     */
    zipEntry?: string;
    /**
     * Refuse images that cannot be decoded (UNREADABLE), as upload.py's check_readable
     * does before sending. The browser route only: upload.py checks on its side. The
     * decoded image is reused for the preview, so the original is decoded once.
     */
    checkReadable?: boolean;
};

export type ExpertCategoryResult =
    | { stored: true; code: string }
    | { stored: false; reason: "UNKNOWN_CODE"; code: string };

type Existing = { id: string; name: string };

export type StoreSourceImageResult =
    | { status: "STORED"; dataFile: DataFile; expertCategory?: ExpertCategoryResult }
    | { status: "REFUSED"; code: "TOO_LARGE" | "UNSUPPORTED_TYPE" | "BAD_REQUEST"; error: string }
    /** Only with checkReadable: the bytes are not a decodable image. */
    | { status: "UNREADABLE"; detail: string }
    /** Same bytes as an image of another Source of the project. */
    | { status: "DUPLICATE"; checksum: string; existing: Existing }
    /** Same bytes as an archived image of the project, with no visible copy: it can be restored. */
    | { status: "ARCHIVED"; checksum: string; existing: Existing }
    /** Only with zipEntry: this entry of this Source is already stored (resume). */
    | { status: "ALREADY_STORED"; checksum: string; existing: Existing }
    /** Only with zipEntry: same bytes as another entry of the same zip, already stored. */
    | { status: "DUPLICATE_IN_ZIP"; checksum: string; existing: Existing & { zipEntry: string | null } };

function zipEntryOf(metadata: unknown): string | null {
    if (metadata && typeof metadata === "object" && "zipEntry" in metadata) {
        const value = (metadata as { zipEntry?: unknown }).zipEntry;
        return typeof value === "string" ? value : null;
    }
    return null;
}

/** MD5 of the bytes: the identity used for duplicate checks, as upload.py has always used. */
export function checksumOf(buffer: Buffer): string {
    return createHash("md5").update(buffer).digest("hex");
}

/**
 * The project's image with these bytes, if any. A visible copy comes first (MySQL sorts
 * NULL first): the match is archived only when every copy is archived, so restoring it
 * never shows the same image twice.
 */
export function findChecksumMatch(projectId: string, checksum: string) {
    return prisma.dataFile.findFirst({
        where: {
            source: { projectId },
            // MySQL JSON path syntax ("$.checksum"), not the Postgres array form.
            metadata: { path: "$.checksum", equals: checksum },
        },
        select: { id: true, name: true, sourceId: true, metadata: true, archivedAt: true },
        orderBy: { archivedAt: "asc" },
    });
}

export async function storeSourceImage(input: StoreSourceImageInput): Promise<StoreSourceImageResult> {
    const { projectId, source, file, expertCode, zipEntry, checkReadable } = input;

    if (file.size > SOURCE_IMAGE_MAX_BYTES) {
        return {
            status: "REFUSED",
            code: "TOO_LARGE",
            error: `File must be between 1 byte and ${SOURCE_IMAGE_MAX_BYTES} bytes`,
        };
    }
    if (file.size === 0) {
        return { status: "REFUSED", code: "BAD_REQUEST", error: "File is empty" };
    }
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!SOURCE_IMAGE_EXTENSIONS.includes(extension)) {
        return { status: "REFUSED", code: "UNSUPPORTED_TYPE", error: `Unsupported file extension '${extension}'` };
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // undefined: not made yet (storePreview makes it). Checked before the dedupe, like
    // upload.py: an unreadable file is reported as such even if its bytes are a copy.
    let preview: Buffer | null | undefined;
    if (checkReadable) {
        try {
            preview = await makePreview(buffer);
        } catch (error) {
            return { status: "UNREADABLE", detail: error instanceof Error ? error.message : String(error) };
        }
        // null: sharp did not recognise the bytes. Only bmp is a real image sharp cannot
        // read; it is stored without preview, as on the other upload paths.
        if (preview === null && extension !== "bmp") {
            return { status: "UNREADABLE", detail: "The file is not a readable image" };
        }
    }

    // Checksum computed here, not trusted from the caller. MD5 matches what upload.py
    // has always used for dedupe; it is an identity check, not a security control.
    const checksum = checksumOf(buffer);
    const duplicate = await findChecksumMatch(projectId, checksum);
    if (duplicate) {
        const existing = { id: duplicate.id, name: duplicate.name };
        if (zipEntry !== undefined && duplicate.sourceId === source.id) {
            const existingEntry = zipEntryOf(duplicate.metadata);
            if (existingEntry === zipEntry) return { status: "ALREADY_STORED", checksum, existing };
            return { status: "DUPLICATE_IN_ZIP", checksum, existing: { ...existing, zipEntry: existingEntry } };
        }
        if (duplicate.archivedAt) return { status: "ARCHIVED", checksum, existing };
        return { status: "DUPLICATE", checksum, existing };
    }

    // Looked up after the duplicate check: a duplicate image never receives the label
    // (the existing image may already have an expert category, which is immutable).
    const expert = await resolveExpertCode(prisma, projectId, expertCode);

    // Grouped by Source so everything a zip produced sits under one prefix.
    const storageKey = `uploads/zip/${source.id}/${uuidv4()}.${extension}`;
    await putObject(
        storageKey,
        buffer,
        file.type || "application/octet-stream",
        expert.status === "FOUND" ? { "expert-category": expert.code } : undefined
    );
    // The original is what is stored and checksummed; the preview is only for display.
    const previewKey = await storePreview(storageKey, buffer, preview);

    let dataFile: DataFile;
    try {
        // One transaction: an image never exists without the expert category it came with.
        dataFile = await prisma.$transaction(async (tx) => {
            const created = await tx.dataFile.create({
                data: {
                    sourceId: source.id,
                    name: file.name,
                    filePath: storageKey,
                    previewPath: previewKey,
                    type: "IMAGE",
                    destination: source.destination,
                    metadata: zipEntry !== undefined ? { checksum, zipEntry } : { checksum },
                },
            });
            if (expert.status === "FOUND") {
                await createExpertAnnotation(tx, created.id, expert.classTypeId);
            }
            return created;
        });
    } catch (error) {
        // Do not leave orphan objects in the bucket if the rows could not be created.
        await deleteStoredObjects([storageKey, previewKey]);
        throw error;
    }

    if (expert.status === "ABSENT") return { status: "STORED", dataFile };
    const expertCategory: ExpertCategoryResult =
        expert.status === "FOUND"
            ? { stored: true, code: expert.code }
            : { stored: false, reason: "UNKNOWN_CODE", code: expert.code };
    return { status: "STORED", dataFile, expertCategory };
}