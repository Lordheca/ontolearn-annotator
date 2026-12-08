"use server"

import { randomBytes } from "crypto";
import { z } from "zod";
import { createDataInputSchema, destinationSchema } from "@/lib/validation-schemas/data";
import { authedProcedure } from "@/lib/zsa-procedures";
import { putObject, deleteObject } from "@/lib/storage";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { v4 as uuidv4 } from 'uuid';
import { PrismaClient, SourceStatus } from "@prisma/client";
import { MAX_BATCH_IMAGES, extensionOf, isImageFileName } from "@/lib/upload-limits";
import { uploadError } from "@/lib/upload-errors";
import { checkPermission } from "@/lib/abac-client";
import { createExpertAnnotation } from "@/lib/annotations";
import { deleteStoredObjects, storePreview } from "@/lib/image-upload";
import { checksumOf, findChecksumMatch } from "@/lib/store-source-image";

export type FormState = {
    message: string;
    fields?: Record<string, string>;
    issues?: string[];
};

// Same refusal on every upload path (F1-12): zip, single image and small batch.

function singleFileFieldId(sourceType: { fields: { id: string; type: string }[] }): string | null {
    const [only, ...rest] = sourceType.fields;
    return only && rest.length === 0 && only.type === "FILE" ? only.id : null;
}
type ExistingImage = { id: string; name: string };
type StoreImageSourceResult =
    | { status: "STORED"; sourceId: string; dataFileId: string }
    /** Same bytes as a visible image of the project: nothing stored. */
    | { status: "DUPLICATE"; existing: ExistingImage }
    /** Same bytes as an archived image only: nothing stored, the archived one can be restored. */
    | { status: "ARCHIVED"; existing: ExistingImage };

async function storeImageSource(
    prisma: PrismaClient,
    project: { id: string },
    sourceTypeId: string,
    fieldId: string,
    file: File,
    uploadedById: string,
    opts?: { expertClassTypeId?: string; expertCode?: string | null; uploadBatchId?: string }
): Promise<StoreImageSourceResult> {
    const extension = extensionOf(file.name);
    const storageKey = `uploads/manual/${uuidv4()}.${extension}`;
    const type = extension === "dzi" ? "DEEP_ZOOM_IMAGE" : "IMAGE";

    const metadata = opts?.expertClassTypeId && opts.expertCode
        ? { "expert-category": opts.expertCode }
        : undefined;

    const buffer = Buffer.from(await file.arrayBuffer());

    // Same identity check as zip uploads, before anything is stored.
    const checksum = checksumOf(buffer);
    const match = await findChecksumMatch(project.id, checksum);
    if (match) {
        const existing = { id: match.id, name: match.name };
        return match.archivedAt ? { status: "ARCHIVED", existing } : { status: "DUPLICATE", existing };
    }

    await putObject(storageKey, buffer, file.type || "application/octet-stream", metadata);
    // A deep-zoom descriptor is not a picture: no preview.
    const previewKey = type === "IMAGE" ? await storePreview(storageKey, buffer) : null;

    try {
        return await prisma.$transaction(async (tx) => {
            // tx, not prisma: the Source must roll back with the expert annotation.
            const source = await tx.source.create({
                data: {
                    name: "New data",
                    sourceTypeId,
                    projectId: project.id,
                    status: "COMPLETED",
                    uploadedById,
                    uploadBatchId: opts?.uploadBatchId ?? null,
                    destination: "MANUAL",
                    fields: { create: [{ fieldId, value: storageKey }] },
                    dataFiles: {
                        create: [{
                            name: file.name,
                            filePath: storageKey,
                            previewPath: previewKey,
                            type,
                            destination: "MANUAL",
                            metadata: { checksum },
                        }],
                    },
                },
                include: { dataFiles: { select: { id: true } } },
            });

            const dataFileId = source.dataFiles[0].id;
            if (opts?.expertClassTypeId) {
                await createExpertAnnotation(tx, dataFileId, opts.expertClassTypeId);
            }
            return { status: "STORED" as const, sourceId: source.id, dataFileId };
        });
    } catch (error) {
        await deleteStoredObjects([storageKey, previewKey]);
        throw error;
    }
}
// Receives raw form submission from the browser
export const createData = authedProcedure
    .createServerAction()
    .input(createDataInputSchema, {
        type: "formData"
    })
    .handler(async ({ input, ctx }) => {
        const { sourceTypeId } = input;
        const destination = destinationSchema.parse(input.destination ?? "MANUAL");

        const { user, prisma } = ctx;

        // Change:  A FILE field can now hold several files and always work with an array

        const filesOf = (fieldId: string) : File[] => {
            const raw = input[`fields[${fieldId}]`];
            const list = Array.isArray(raw) ? raw : [raw];
            return list.filter((v): v is File => v instanceof File && v.size > 0);
        };

        const sourceType = await prisma.sourceType.findUnique({
            where: {
                id: sourceTypeId
            },
            include: {
                fields: true
            }
        });

        if (!sourceType) {
            throw uploadError("sourceTypeNotFound");
        }

        sourceType.fields.forEach((field) => {
            if (field.type !== "STRING") return;
            if (!input[`fields[${field.id}]`]) {
                throw uploadError("fieldRequired", { field: field.label });
            }
            if (typeof input[`fields[${field.id}]`] !== "string") {
                throw uploadError("fieldMustBeString", { field: field.label });
            }
        });

        // Validate each fields
        for (const field of sourceType.fields) {
            if (field.type !== "FILE") continue;
            const files = filesOf(field.id);
            if (files.length === 0) throw uploadError("fieldRequired", { field: field.label });
            if (files.length > 1) {
                throw uploadError("fieldOneFile", { field: field.label });
            }
        }

        const project = await prisma.project.findFirst({
            where: {
                sourceTypes: {
                    some: {
                        id: sourceTypeId
                    }
                }
            }
        });

        if (!project) {
            throw uploadError("projectNotFound");
        }

        // F1-12: createImageBatch already checked data:write; the zip and single-image
        // paths did not. checkPermission also refuses non-members, which this action
        // never checked either (it finds the project from the sourceTypeId alone).
        if (!(await checkPermission(project.id, "data:write"))) {
            throw uploadError("forbidden");
        }

        const singleFieldId = singleFileFieldId(sourceType);
        if (singleFieldId) {
            const files = filesOf(singleFieldId);
            if (files.length === 1 && isImageFileName(files[0].name)) {
                const result = await storeImageSource(prisma, project, sourceTypeId, singleFieldId, files[0], user.id);
                if (result.status !== "STORED") {
                    throw uploadError(result.status === "ARCHIVED" ? "archived" : "duplicate", {
                        other: result.existing.name,
                        dataFileId: result.existing.id,
                    });
                }
                revalidatePath(`/projects/${project.slug}/data`);                revalidatePath(`/projects/${project.slug}/data`);
                redirect(`/projects/${project.slug}/data`);
            }
        }


        // Determine upload sub-directory based on destination. Empty for anything but
        // MANUAL: "uploads" here was joined onto storage/uploads, so those files landed in
        // storage/uploads/uploads and were stored as uploads/uploads/<file>.
        //
        // File Storage Remediation Plan, Phase 1 Step 1: this used to write into
        // public/uploads, which Next.js serves statically to anyone with the URL, with no
        // permission check at all. It now writes into storage/uploads instead -- a
        // directory outside public/, not served by Next.js -- so a DataFile's bytes are
        // reachable only once Step 2's /api/files/[id] route (ABAC-gated) exists. filePath
        // is stored without a leading slash from here on: it is a storage key, not a URL a
        // browser can hit directly.
        //
        // File Storage Remediation Plan, Phase 2 Step 8: "storage/uploads" above is now
        // the object key prefix inside the MinIO bucket (storage.ts), not a local disk
        // path -- no local directory is created or written to here anymore.
        const uploadSubdir = destination === "MANUAL" ? "manual" : "";

        // Handle all file uploads
        const uploadedFiles: Array<{ fieldId: string; filePath: string; fileName: string; extension: string; isImage: boolean }> = [];
        try {
            for (const field of sourceType.fields) {
                if (field.type !== "FILE") continue;

                for (const file of filesOf(field.id)) {
                    const extension = extensionOf(file.name);
                    const fileName = `${uuidv4()}.${extension}`;

                    const storageKey = uploadSubdir
                        ? `uploads/${uploadSubdir}/${fileName}`
                        : `uploads/${fileName}`;
                    
                    const buffer = Buffer.from(await file.arrayBuffer());
                    await putObject(storageKey, buffer, file.type || "application/octet-stream");

                    uploadedFiles.push({
                        fieldId: field.id,
                        filePath: storageKey,
                        fileName: file.name,
                        extension,
                        isImage: isImageFileName(file.name),
                    });
                }
            }


            const hasFiles = uploadedFiles.length > 0;
            const allFilesBecameDataFiles = uploadedFiles.every((f) => f.isImage);
            const status: SourceStatus = hasFiles && allFilesBecameDataFiles ? "COMPLETED" : "PENDING";

            const fields: Array<{
                fieldId: string; value: string
            }> = [];

            for (const f of uploadedFiles) {
                fields.push({ fieldId: f.fieldId, value: f.filePath });
            }

            for (const field of sourceType.fields) {
                if (field.type === "STRING") {
                    fields.push({ fieldId: field.id, value: input[`fields[${field.id}]`] as string});
                }
            }

            await prisma.source.create({
                data: {
                    name: "New data",
                    sourceTypeId,
                    projectId: project.id,
                    status,
                    destination,
                    uploadedById: user.id,
                    fields: {
                        create: fields,
                    },

                    // DataFiles only for image files, zips get theirs from upload.py
                    dataFiles: {
                        create: uploadedFiles
                            .filter((f) => f.isImage)
                            .map((f) => ({
                            name: f.fileName,
                            filePath: f.filePath,
                            type: f.extension === "dzi" ? ("DEEP_ZOOM_IMAGE" as const) : ("IMAGE" as const),
                            destination,
                        })),
                    },
                },
            });
        } catch (error) {
            for (const f of uploadedFiles) {
                try {
                    await deleteObject (f.filePath);
                } catch (deleteError) {
                    console.error(`Failed to delete orphaned object ${f.filePath}:`, deleteError);
                }
            }
            throw error;
        }
        

        revalidatePath(`/projects/${project.slug}/data`);
        redirect(`/projects/${project.slug}/data`)
    })

    const createImageBatchInput = z.object({
        sourceTypeId: z.string().min(1),
        files: z.union([z.instanceof(File), z.array(z.instanceof(File))]),
        expertClassTypeIds: z.union([z.string(), z.array(z.string())]).optional(),
        uploadBatchId: z.string().regex(/^[0-9a-f]{24}$/).optional(),
    });

    export const createImageBatch = authedProcedure
        .createServerAction()
        .input(createImageBatchInput, {
            type: "formData"
        })
        .handler(async ({ input, ctx }) => {
            const { user, prisma } = ctx;

            const rawFiles = Array.isArray(input.files) ? input.files : [input.files];
            const rawClassIds = input.expertClassTypeIds === undefined
                ? []
                : Array.isArray(input.expertClassTypeIds) ? input.expertClassTypeIds : [input.expertClassTypeIds];
            
            if (rawClassIds.length > 0 && rawClassIds.length !== rawFiles.length) {
                throw uploadError("categoryPerImage");
            }

            const items = rawFiles
                .map((file, index) => ({ file, expertClassTypeId: rawClassIds[index] || undefined }))
                .filter((item) => item.file.size > 0);
            const files = items.map((item) => item.file);

            if (files.length === 0) {
                throw uploadError("noImages");
            }
            if (files.length > MAX_BATCH_IMAGES) {
                throw uploadError("tooManyImages", { max: MAX_BATCH_IMAGES });
            }
            const notImages = files.filter((file) => !isImageFileName(file.name));
            if (notImages.length > 0) {
                throw uploadError("notImages", { names: notImages.map((file) => file.name).join(", ") });
            }

            const sourceType = await prisma.sourceType.findUnique({
                where: { id: input.sourceTypeId },
                include: { fields: true },
            });
            if (!sourceType) {
                throw uploadError("sourceTypeNotFound");
            }

            const fieldId = singleFileFieldId(sourceType);
            if (!fieldId) {
                throw uploadError("noMultipleImages");
            }

            const project = await prisma.project.findUnique({
                where: { id: sourceType.projectId },
            });
            if (!project) {
                throw uploadError("projectNotFound");
            }

            if (!(await checkPermission(project.id, "data:write"))) {
                throw uploadError("forbidden");
            }

            const chosenIds = Array.from(new Set(
                items.flatMap((item) => (item.expertClassTypeId ? [item.expertClassTypeId] : []))
            ));
            const chosenClasses = chosenIds.length === 0 ? [] : await prisma.classType.findMany({
                where: { id: { in: chosenIds }, projectId: project.id, status: "ACTIVE" },
                select: { id: true, code: true },
            });
            if (chosenClasses.length !== chosenIds.length) {
                throw uploadError("inactiveCategory");
            }
            const codeByClassId = new Map(chosenClasses.map((c) => [c.id, c.code]));

            let uploaded = 0;
            const failed: Array<{ name: string; reason: string }>  = [];
            // Images found in the archive: not stored, offered for restore by the form.
            const archived: Array<{ name: string; dataFileId: string; other: string }> = [];

            // One id for the whole batch (F1-24): sent by the form with every chunk, else one per request.
            const uploadBatchId = input.uploadBatchId ?? randomBytes(12).toString("hex");
            for (const { file, expertClassTypeId } of items) {
                try {
                    const result = await storeImageSource(prisma, project, sourceType.id, fieldId, file, user.id, {
                        expertClassTypeId,
                        expertCode: expertClassTypeId ? codeByClassId.get(expertClassTypeId) ?? null : null,
                        uploadBatchId,
                    });
                    if (result.status === "STORED") {
                        uploaded++;
                    } else if (result.status === "ARCHIVED") {
                        archived.push({ name: file.name, dataFileId: result.existing.id, other: result.existing.name });
                    } else {
                        failed.push({ name: file.name, reason: uploadError("duplicate", { other: result.existing.name }).message });
                    }
                } catch (error) {
                    console.error(`Batch upload: ${file.name} could not be stored:`, error);
                    failed.push({ name: file.name, reason: uploadError("storeFailed").message });
                }
            }

            if (uploaded > 0) {
                revalidatePath(`/projects/${project.slug}/data`);
            }

            return { uploaded, failed, archived };
        })
    