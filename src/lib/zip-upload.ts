import { z } from "zod";
import type { DataFileDestination, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { sourceProblemSchema, statusInfoSchema, type SourceProblem, type StatusInfo } from "@/lib/source-problems";
import { storeSourceImage } from "@/lib/store-source-image";
import { planZipLabels } from "@/lib/zip-labels";

// Zip read in the browser, uploaded image by image (TICKET-F1-13, step 3).
//
//   start  -> one Source per zip, created PROCESSING (never PENDING: upload.py polls
//             PENDING zip-file Sources and would look for a zip that is not stored);
//             label file parsed here; the same zip chosen again resumes its Source.
//   files  -> up to ZIP_GROUP_SIZE images per request, stored one by one.
//   finish -> recounts from the database, writes statusInfo in upload.py's shape
//             (problems + labels summary) and sets COMPLETED.
//
// While PROCESSING, Source.statusInfo holds the problems found so far (shown in the
// Sources tab) and the upload state under `zipUpload`. finish removes `zipUpload`.

export const ZIP_GROUP_SIZE = 10;
export const MAX_ZIP_ENTRIES = 100_000;

export class ZipUploadError extends Error {
    constructor(
        readonly code: string,
        readonly status: number,
        message: string,
        readonly extra: Record<string, unknown> = {}
    ) {
        super(message);
        this.name = "ZipUploadError";
    }
}

const zipUploadStateSchema = z.object({
    zipName: z.string(),
    zipSize: z.number(),
    entryCount: z.number(),
    imageCount: z.number(),
    /** Images that got a code from the label file. */
    labelled: z.number(),
    /** Label rows not applied because of LABEL_CONFLICT / LABEL_SAME_NAME. */
    conflicts: z.number(),
    /** NOT_IMAGE and label-file problems, from start. */
    startProblems: z.array(sourceProblemSchema),
    /** Part of the labels summary known at start; null without a label file. */
    labels: z
        .object({ file: z.string(), rows: z.number(), notInZip: z.number(), withoutLabel: z.number() })
        .nullable(),
    /** At most one problem per image entry (`file`), the latest outcome. */
    imageProblems: z.array(sourceProblemSchema),
});

export type ZipUploadState = z.infer<typeof zipUploadStateSchema>;

function stateOf(statusInfo: unknown): ZipUploadState | null {
    if (!statusInfo || typeof statusInfo !== "object") return null;
    const parsed = zipUploadStateSchema.safeParse((statusInfo as { zipUpload?: unknown }).zipUpload);
    return parsed.success ? parsed.data : null;
}

function processingStatusInfo(state: ZipUploadState): Prisma.InputJsonValue {
    return { problems: [...state.startProblems, ...state.imageProblems], zipUpload: state } as Prisma.InputJsonValue;
}

function zipEntryOf(metadata: unknown): string | null {
    if (metadata && typeof metadata === "object" && "zipEntry" in metadata) {
        const value = (metadata as { zipEntry?: unknown }).zipEntry;
        return typeof value === "string" ? value : null;
    }
    return null;
}

async function storedEntriesOf(sourceId: string): Promise<string[]> {
    const rows = await prisma.dataFile.findMany({ where: { sourceId }, select: { metadata: true } });
    return rows.map((row) => zipEntryOf(row.metadata)).filter((entry): entry is string => entry !== null);
}

async function openSource(projectId: string, sourceId: string) {
    const source = await prisma.source.findFirst({
        where: { id: sourceId, projectId },
        select: { id: true, status: true, destination: true, statusInfo: true },
    });
    if (!source) throw new ZipUploadError("NOT_FOUND", 404, "Upload not found");
    const state = stateOf(source.statusInfo);
    if (source.status !== "PROCESSING" || !state) {
        throw new ZipUploadError("SOURCE_CLOSED", 409, `Upload is ${source.status} and no longer accepts files`);
    }
    return { source, state };
}

// ---------------------------------------------------------------------------- start

export type StartZipUploadInput = {
    projectId: string;
    uploadedById: string;
    sourceTypeId: string;
    zipName: string;
    zipSize: number;
    /** All entry names of the zip, as zip.js lists them (folders included or not). */
    entries: string[];
    /** The file labelFileToSend() picked, or null. */
    labelFile: { name: string; bytes: Uint8Array } | null;
};

export type StartZipUploadResult = {
    sourceId: string;
    resumed: boolean;
    /** When the Source was created (resumed: the first time this zip was chosen). */
    startedAt: string;
    imageCount: number;
    /** Image entry -> expert code to send with it. Images without a code are absent. */
    expertCodeByName: Record<string, string>;
    /** NOT_IMAGE and label-file problems. */
    problems: SourceProblem[];
    /** Resumed only: entries stored, and entries already reported (skip both). */
    storedEntries: string[];
    reportedEntries: string[];
};

export async function startZipUpload(input: StartZipUploadInput): Promise<StartZipUploadResult> {
    const sourceType = await prisma.sourceType.findFirst({
        where: { id: input.sourceTypeId, projectId: input.projectId },
        select: { id: true, fields: { select: { id: true, type: true } } },
    });
    if (!sourceType) throw new ZipUploadError("SOURCE_TYPE_NOT_FOUND", 404, "Upload type not found");
    // The upload form sends a zip only through a single-FILE type (batch selector).
    const [field, ...rest] = sourceType.fields;
    if (!field || rest.length > 0 || field.type !== "FILE") {
        throw new ZipUploadError("SOURCE_TYPE_NOT_FILE", 400, "Upload type must have one file field");
    }

    // Throws LabelFileMismatchError (the route answers 400).
    const plan = await planZipLabels(input.entries, input.labelFile);
    const expertCodeByName = Object.fromEntries(plan.labels);

    // Same zip chosen again: a PROCESSING Source of this project with the same name,
    // size and entry count (the zip itself is never stored, so nothing else identifies it).
    const open = await prisma.source.findMany({
        where: { projectId: input.projectId, sourceTypeId: sourceType.id, status: "PROCESSING" },
        select: { id: true, statusInfo: true, uploadedAt: true },
        orderBy: { uploadedAt: "desc" },
    });
    const previous = open.find((source) => {
        const state = stateOf(source.statusInfo);
        return (
            state !== null &&
            state.zipName === input.zipName &&
            state.zipSize === input.zipSize &&
            state.entryCount === input.entries.length
        );
    });
    if (previous) {
        const state = stateOf(previous.statusInfo)!;
        return {
            sourceId: previous.id,
            resumed: true,
            startedAt: previous.uploadedAt.toISOString(),
            imageCount: state.imageCount,
            expertCodeByName,
            problems: state.startProblems as SourceProblem[],
            storedEntries: await storedEntriesOf(previous.id),
            // UNKNOWN_CODE images are stored: they are in storedEntries already.
            reportedEntries: state.imageProblems
                .filter((problem) => problem.code !== "UNKNOWN_CODE" && problem.file)
                .map((problem) => problem.file!),
        };
    }

    const state: ZipUploadState = {
        zipName: input.zipName,
        zipSize: input.zipSize,
        entryCount: input.entries.length,
        imageCount: plan.images.length,
        labelled: plan.labels.size,
        conflicts: plan.labelSummary?.conflicts ?? 0,
        startProblems: plan.problems,
        labels: plan.labelSummary
            ? {
                file: plan.labelSummary.file,
                rows: plan.labelSummary.rows,
                notInZip: plan.labelSummary.notInZip,
                withoutLabel: plan.labelSummary.withoutLabel,
            }
            : null,
        imageProblems: [],
    };
    const source = await prisma.source.create({
        data: {
            name: "New data",
            sourceTypeId: sourceType.id,
            projectId: input.projectId,
            status: "PROCESSING",
            uploadedById: input.uploadedById,
            destination: "MANUAL",
            // The zip's own name: the zip is not stored, so there is no storage key.
            fields: { create: [{ fieldId: field.id, value: input.zipName }] },
            statusInfo: processingStatusInfo(state),
        },
        select: { id: true, uploadedAt: true },
    });
    return {
        sourceId: source.id,
        resumed: false,
        startedAt: source.uploadedAt.toISOString(),
        imageCount: state.imageCount,
        expertCodeByName,
        problems: plan.problems,
        storedEntries: [],
        reportedEntries: [],
    };
}

// ---------------------------------------------------------------------------- files

export type ZipImageStatus =
    | "STORED"
    | "ALREADY_STORED"
    | "UNKNOWN_CODE" // stored, without expert category
    | "DUPLICATE"
    | "ARCHIVED" // not stored: same bytes as an archived image, which can be restored
    | "DUPLICATE_IN_ZIP"
    | "UNREADABLE"
    | "REFUSED"; // problem.code says why: TOO_LARGE, UNSUPPORTED_TYPE or REFUSED

export type ZipImageInput = { entry: string; file: File; expertCode: string | null };
// archivedId: only with ARCHIVED, the archived image to offer to restore.
export type ZipImageResult = { entry: string; status: ZipImageStatus; problem?: SourceProblem; archivedId?: string };

async function storeOne(
    projectId: string,
    source: { id: string; destination: DataFileDestination },
    image: ZipImageInput
): Promise<ZipImageResult> {
    const { entry, file, expertCode } = image;
    // labelLost is only written when the image had a label that is now lost (upload.py).
    const labelLost = expertCode ? true : undefined;
    const result = await storeSourceImage({
        projectId,
        source,
        file,
        expertCode,
        zipEntry: entry,
        checkReadable: true,
    });
    switch (result.status) {
        case "STORED":
            if (result.expertCategory && !result.expertCategory.stored) {
                const problem: SourceProblem = { code: "UNKNOWN_CODE", file: entry, classCode: result.expertCategory.code };
                return { entry, status: "UNKNOWN_CODE", problem };
            }
            return { entry, status: "STORED" };
        case "ALREADY_STORED":
            return { entry, status: "ALREADY_STORED" };
        case "DUPLICATE":
            return {
                entry,
                status: "DUPLICATE",
                problem: { code: "DUPLICATE", file: entry, other: result.existing.name, labelLost },
            };
        case "ARCHIVED":
            return {
                entry,
                status: "ARCHIVED",
                archivedId: result.existing.id,
                problem: { code: "ARCHIVED", file: entry, other: result.existing.name, labelLost },
            };
        case "DUPLICATE_IN_ZIP":
            return {
                entry,
                status: "DUPLICATE_IN_ZIP",
                problem: { code: "DUPLICATE_IN_ZIP", file: entry, other: result.existing.zipEntry ?? result.existing.name },
            };
        case "UNREADABLE":
            return {
                entry,
                status: "UNREADABLE",
                problem: { code: "UNREADABLE", file: entry, detail: result.detail.slice(0, 500) },
            };
        case "REFUSED": {
            const code = result.code === "BAD_REQUEST" ? "REFUSED" : result.code;
            return { entry, status: "REFUSED", problem: { code, file: entry, detail: result.error, labelLost } };
        }
    }
}

// Entries left out: JSON drops undefined, but the state is compared in tests.
function withoutUndefined(problem: SourceProblem): SourceProblem {
    return Object.fromEntries(Object.entries(problem).filter(([, value]) => value !== undefined)) as SourceProblem;
}

/**
 * Stores a group of images of a PROCESSING zip upload, one after the other (never in
 * parallel: two copies inside the same group must not both pass the duplicate check).
 */
export async function storeZipImages(input: {
    projectId: string;
    sourceId: string;
    images: ZipImageInput[];
}): Promise<ZipImageResult[]> {
    if (input.images.length === 0 || input.images.length > ZIP_GROUP_SIZE) {
        throw new ZipUploadError("BAD_REQUEST", 400, `Send between 1 and ${ZIP_GROUP_SIZE} images`);
    }
    const { source, state } = await openSource(input.projectId, input.sourceId);

    const results: ZipImageResult[] = [];
    for (const image of input.images) {
        results.push(await storeOne(input.projectId, source, image));
    }

    // Latest outcome per entry: a retried image replaces its earlier problem; an image
    // found ALREADY_STORED keeps the one it had (UNKNOWN_CODE).
    const byEntry = new Map(state.imageProblems.map((problem) => [problem.file ?? "", problem]));
    for (const result of results) {
        if (result.problem) byEntry.set(result.entry, withoutUndefined(result.problem));
        else if (result.status === "STORED") byEntry.delete(result.entry);
    }
    const next: ZipUploadState = { ...state, imageProblems: Array.from(byEntry.values()) };
    await prisma.source.update({ where: { id: source.id }, data: { statusInfo: processingStatusInfo(next) } });

    return results;
}

// ---------------------------------------------------------------------------- finish

export type FinishZipUploadResult = { imagesStored: number; statusInfo: StatusInfo };

export async function finishZipUpload(input: { projectId: string; sourceId: string }): Promise<FinishZipUploadResult> {
    const { source, state } = await openSource(input.projectId, input.sourceId);

    const storedEntries = await storedEntriesOf(source.id);
    const imagesStored = await prisma.dataFile.count({ where: { sourceId: source.id } });
    const accounted = new Set([
        ...storedEntries,
        ...state.imageProblems.map((problem) => problem.file).filter((file): file is string => Boolean(file)),
    ]);
    if (accounted.size < state.imageCount) {
        const missing = state.imageCount - accounted.size;
        throw new ZipUploadError("INCOMPLETE", 409, `${missing} images of the zip were not sent yet`, { missing });
    }

    // Order as upload.py: zip and label-file problems, per-image problems, then the
    // images stored without category (UNKNOWN_CODE). Per-image problems are never capped.
    const unknownCode = state.imageProblems.filter((problem) => problem.code === "UNKNOWN_CODE");
    const others = state.imageProblems.filter((problem) => problem.code !== "UNKNOWN_CODE");
    const statusInfo: StatusInfo = { problems: [...state.startProblems, ...others, ...unknownCode] };

    if (state.labels) {
        // Counted from the database, not from the browser: a resumed upload has images
        // stored by an earlier session.
        const stored = await prisma.annotation.count({
            where: { author: "EXPERT", dataFile: { sourceId: source.id } },
        });
        // Same formula as upload.py: labels that had an image but were not stored
        // (conflicts, shared names, duplicate, unreadable or refused images).
        const notApplied = Math.max(0, state.conflicts + state.labelled - stored - unknownCode.length);
        statusInfo.labels = { ...state.labels, stored, unknownCode: unknownCode.length, notApplied };
    }

    const finalInfo = statusInfoSchema.parse(statusInfo);
    await prisma.source.update({
        where: { id: source.id },
        data: { status: "COMPLETED", statusInfo: finalInfo as Prisma.InputJsonValue },
    });
    return { imagesStored, statusInfo: finalInfo };
}