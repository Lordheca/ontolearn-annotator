// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { uploadError } from "@/lib/upload-errors";
// ---------------------------------------------------------------------------
// Mocks: no database, no MinIO, no ABAC. Only the calls the upload paths make.
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => ({
    auth: vi.fn(),
    checkPermission: vi.fn(),
    putObject: vi.fn(),
    deleteObject: vi.fn(),
    db: {
        user: { findUnique: vi.fn() },
        sourceType: { findUnique: vi.fn() },
        project: { findFirst: vi.fn(), findUnique: vi.fn() },
        source: { create: vi.fn() },
        dataFile: { findFirst: vi.fn() },
        $transaction: vi.fn(),
    },
}));

vi.mock("@/server/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ default: mocks.db }));
vi.mock("@/lib/abac-client", () => ({
    checkPermission: mocks.checkPermission,
    AbacUnreachableError: class AbacUnreachableError extends Error {},
}));
vi.mock("@/lib/storage", () => ({ putObject: mocks.putObject, deleteObject: mocks.deleteObject }));
vi.mock("@/lib/image-upload", () => ({
    storePreview: vi.fn(async () => null),
    deleteStoredObjects: vi.fn(),
}));
vi.mock("@/lib/annotations", () => ({ createExpertAnnotation: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
    redirect: vi.fn(() => {
        throw new Error("NEXT_REDIRECT");
    }),
}));

import { createData, createImageBatch } from "../data";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PROJECT = { id: "project-1", slug: "project-1" };
const FIELD = { id: "field-1", type: "FILE", label: "File" };
const SOURCE_TYPE = { id: "type-1", projectId: PROJECT.id, fields: [FIELD] };
const FORBIDDEN = uploadError("forbidden").message;

function createDataForm(fileName: string): FormData {
    const form = new FormData();
    form.append("sourceTypeId", SOURCE_TYPE.id);
    form.append(`fields[${FIELD.id}]`, new File(["bytes"], fileName));
    return form;
}

function batchForm(): FormData {
    const form = new FormData();
    form.append("sourceTypeId", SOURCE_TYPE.id);
    form.append("files", new File(["bytes"], "crystal.jpg", { type: "image/jpeg" }));
    return form;
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "user-1" } });
    mocks.db.user.findUnique.mockResolvedValue({ id: "user-1" });
    mocks.db.sourceType.findUnique.mockResolvedValue(SOURCE_TYPE);
    mocks.db.project.findFirst.mockResolvedValue(PROJECT);
    mocks.db.project.findUnique.mockResolvedValue(PROJECT);
    mocks.db.source.create.mockResolvedValue({ id: "source-1" });
    // No image with the same bytes in the project, unless a test says otherwise.
    mocks.db.dataFile.findFirst.mockResolvedValue(null);
    mocks.db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
        fn({
            source: {
                create: vi.fn(async () => ({ id: "source-1", dataFiles: [{ id: "file-1" }] })),
            },
        })
    );
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("upload permission (F1-12)", () => {
    it.each(["crystals.zip", "crystal.jpg"])(
        "createData refuses %s without data:write and stores nothing",
        async (fileName) => {
            mocks.checkPermission.mockResolvedValue(false);

            const [, err] = await createData(createDataForm(fileName));

            expect(err?.message).toBe(FORBIDDEN);
            expect(mocks.checkPermission).toHaveBeenCalledWith(PROJECT.id, "data:write");
            expect(mocks.putObject).not.toHaveBeenCalled();
            expect(mocks.db.source.create).not.toHaveBeenCalled();
            expect(mocks.db.$transaction).not.toHaveBeenCalled();
        }
    );

    it.each(["crystals.zip", "crystal.jpg"])(
        "createData stores %s with data:write",
        async (fileName) => {
            mocks.checkPermission.mockResolvedValue(true);

            // A successful upload ends with redirect() to the Data page, which zsa
            // rethrows instead of returning as [data, err].
            await expect(createData(createDataForm(fileName))).rejects.toThrow("NEXT_REDIRECT");

            expect(mocks.checkPermission).toHaveBeenCalledWith(PROJECT.id, "data:write");
            expect(mocks.putObject).toHaveBeenCalledTimes(1);
        }
    );

    it("createImageBatch refuses with the same message", async () => {
        mocks.checkPermission.mockResolvedValue(false);

        const [, err] = await createImageBatch(batchForm());

        expect(err?.message).toBe(FORBIDDEN);
        expect(mocks.putObject).not.toHaveBeenCalled();
    });
});

describe("duplicates in direct uploads", () => {
    beforeEach(() => {
        mocks.checkPermission.mockResolvedValue(true);
    });

    it("createImageBatch skips an image already in the project and stores nothing", async () => {
        mocks.db.dataFile.findFirst.mockResolvedValue({ id: "df-1", name: "old.jpg", archivedAt: null });

        const [data, err] = await createImageBatch(batchForm());

        expect(err).toBeNull();
        expect(data).toEqual({
            uploaded: 0,
            failed: [{ name: "crystal.jpg", reason: uploadError("duplicate", { other: "old.jpg" }).message }],
            archived: [],
        });
        expect(mocks.putObject).not.toHaveBeenCalled();
    });

    it("createImageBatch reports an image found only in the archive, so it can be restored", async () => {
        mocks.db.dataFile.findFirst.mockResolvedValue({ id: "df-1", name: "old.jpg", archivedAt: new Date() });

        const [data, err] = await createImageBatch(batchForm());

        expect(err).toBeNull();
        expect(data).toEqual({
            uploaded: 0,
            failed: [],
            archived: [{ name: "crystal.jpg", dataFileId: "df-1", other: "old.jpg" }],
        });
        expect(mocks.putObject).not.toHaveBeenCalled();
    });
});