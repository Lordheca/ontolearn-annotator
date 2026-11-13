// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mocks: a fake database and storage. The transaction runs on the same fake.
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => ({
    db: {
        dataFile: { findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
        annotation: { count: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
        annotationType: { deleteMany: vi.fn() },
        areaOfInterest: { deleteMany: vi.fn() },
        question: { count: vi.fn() },
        $transaction: vi.fn(),
    },
    deleteStoredObjects: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.db }));
vi.mock("@/lib/image-upload", () => ({ deleteStoredObjects: mocks.deleteStoredObjects }));

import {
    DataFileLifecycleError,
    archiveDataFile,
    deleteDataFilePermanently,
    restoreDataFile,
    uploaderDeleteBlocker,
} from "../data-file-lifecycle";

const PROJECT = "project-1";
const UPLOADER = "user-1";
const FILE = {
    id: "df-1",
    filePath: "uploads/a.jpg",
    previewPath: "previews/a.jpg",
    archivedAt: null as Date | null,
    source: { uploadedById: UPLOADER as string | null },
};

/** The DataFileLifecycleError code a promise rejects with, or null if it resolves. */
function errorCode(promise: Promise<unknown>) {
    return promise.then(
        () => null,
        (error) => (error instanceof DataFileLifecycleError ? error.code : error)
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.db.dataFile.findFirst.mockResolvedValue(FILE);
    mocks.db.annotation.count.mockResolvedValue(0);
    mocks.db.annotation.findMany.mockResolvedValue([]);
    mocks.db.question.count.mockResolvedValue(0);
    mocks.db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(mocks.db));
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("project scope", () => {
    it("looks the image up inside the project only, and refuses an unknown id", async () => {
        mocks.db.dataFile.findFirst.mockResolvedValue(null);

        expect(await errorCode(archiveDataFile(PROJECT, "other-df", UPLOADER))).toBe("NOT_FOUND");
        expect(mocks.db.dataFile.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({ where: { id: "other-df", source: { projectId: PROJECT } } })
        );
        expect(mocks.db.dataFile.update).not.toHaveBeenCalled();
    });
});

describe("archive and restore", () => {
    it("archives with the date and who did it", async () => {
        await archiveDataFile(PROJECT, FILE.id, "user-2");

        expect(mocks.db.dataFile.update).toHaveBeenCalledWith({
            where: { id: FILE.id },
            data: { archivedAt: expect.any(Date), archivedById: "user-2" },
        });
    });

    it("refuses to archive an image twice", async () => {
        mocks.db.dataFile.findFirst.mockResolvedValue({ ...FILE, archivedAt: new Date() });

        expect(await errorCode(archiveDataFile(PROJECT, FILE.id, UPLOADER))).toBe("ALREADY_ARCHIVED");
        expect(mocks.db.dataFile.update).not.toHaveBeenCalled();
    });

    it("restores an archived image", async () => {
        mocks.db.dataFile.findFirst.mockResolvedValue({ ...FILE, archivedAt: new Date() });

        await restoreDataFile(PROJECT, FILE.id);

        expect(mocks.db.dataFile.update).toHaveBeenCalledWith({
            where: { id: FILE.id },
            data: { archivedAt: null, archivedById: null },
        });
    });

    it("refuses to restore an image that is not archived", async () => {
        expect(await errorCode(restoreDataFile(PROJECT, FILE.id))).toBe("NOT_ARCHIVED");
        expect(mocks.db.dataFile.update).not.toHaveBeenCalled();
    });
});

describe("uploaderDeleteBlocker (members without data:delete)", () => {
    it("lets the uploader delete while nobody else has annotated the image", async () => {
        expect(await uploaderDeleteBlocker(PROJECT, FILE.id, UPLOADER)).toBeNull();
    });

    it("blocks someone who did not upload the image", async () => {
        expect(await uploaderDeleteBlocker(PROJECT, FILE.id, "user-2")).toBe("NOT_UPLOADER");
    });

    it("blocks everyone on an image with no recorded uploader (uploaded before the field existed)", async () => {
        mocks.db.dataFile.findFirst.mockResolvedValue({ ...FILE, source: { uploadedById: null } });

        expect(await uploaderDeleteBlocker(PROJECT, FILE.id, UPLOADER)).toBe("NOT_UPLOADER");
    });

    it("blocks the uploader once someone else has annotated the image", async () => {
        mocks.db.annotation.count.mockResolvedValue(2);

        expect(await uploaderDeleteBlocker(PROJECT, FILE.id, UPLOADER)).toBe("ANNOTATED_BY_OTHERS");
    });

    it("counts only people's annotations by someone else, including ones with no user", async () => {
        await uploaderDeleteBlocker(PROJECT, FILE.id, UPLOADER);

        expect(mocks.db.annotation.count).toHaveBeenCalledWith({
            where: {
                dataFileId: FILE.id,
                author: "USER",
                OR: [{ userId: { not: UPLOADER } }, { userId: null }],
            },
        });
    });
});

describe("deleteDataFilePermanently", () => {
    it("deletes children before the image, then the stored files", async () => {
        mocks.db.annotation.findMany.mockResolvedValue([
            { id: "a-1", areaOfInterestId: "aoi-1" },
            { id: "a-2", areaOfInterestId: null },
        ]);

        const result = await deleteDataFilePermanently(PROJECT, FILE.id);

        expect(result).toEqual({ annotationsDeleted: 2 });
        expect(mocks.db.annotationType.deleteMany).toHaveBeenCalledWith({ where: { annotationId: { in: ["a-1", "a-2"] } } });
        expect(mocks.db.annotation.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["a-1", "a-2"] } } });
        // Only regions no other annotation still uses.
        expect(mocks.db.areaOfInterest.deleteMany).toHaveBeenCalledWith({
            where: { id: { in: ["aoi-1"] }, annotations: { none: {} } },
        });
        expect(mocks.db.dataFile.delete).toHaveBeenCalledWith({ where: { id: FILE.id } });
        expect(mocks.deleteStoredObjects).toHaveBeenCalledWith([FILE.filePath, FILE.previewPath]);

        // The database refuses a parent with children (Restrict): the order matters.
        const order = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder[0];
        expect(order(mocks.db.annotationType.deleteMany)).toBeLessThan(order(mocks.db.annotation.deleteMany));
        expect(order(mocks.db.annotation.deleteMany)).toBeLessThan(order(mocks.db.dataFile.delete));
        expect(order(mocks.db.dataFile.delete)).toBeLessThan(order(mocks.deleteStoredObjects));
    });

    it("refuses an image used by a question and deletes nothing", async () => {
        mocks.db.question.count.mockResolvedValue(1);

        expect(await errorCode(deleteDataFilePermanently(PROJECT, FILE.id))).toBe("HAS_QUESTIONS");
        expect(mocks.db.$transaction).not.toHaveBeenCalled();
        expect(mocks.deleteStoredObjects).not.toHaveBeenCalled();
    });

    it("keeps the stored files when the database delete fails", async () => {
        mocks.db.dataFile.delete.mockRejectedValue(new Error("database down"));

        await expect(deleteDataFilePermanently(PROJECT, FILE.id)).rejects.toThrow("database down");
        expect(mocks.deleteStoredObjects).not.toHaveBeenCalled();
    });
});