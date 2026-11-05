// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import sharp from "sharp";
import { createFakeSourceDb, imageFile, type FakeSourceState } from "./helpers/fake-source-db";
import { createHash } from "crypto";

const holder = vi.hoisted(() => ({ db: null as any }));
const putObjectMock = vi.hoisted(() => vi.fn());
const storePreviewMock = vi.hoisted(() => vi.fn());
const deleteStoredObjectsMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({
    default: new Proxy({}, { get: (_target, key) => holder.db.client[key] }),
}));
vi.mock("@/lib/storage", () => ({ putObject: putObjectMock }));
vi.mock("@/lib/image-upload", () => ({
    storePreview: storePreviewMock,
    deleteStoredObjects: deleteStoredObjectsMock,
}));

import { SOURCE_IMAGE_MAX_BYTES, storeSourceImage } from "../store-source-image";

const PROJECT = "project-1";
const SOURCE = { id: "source-1", destination: "MANUAL" as const };

function seed(): FakeSourceState {
    return {
        sources: [
            { id: "source-1", projectId: PROJECT, status: "PROCESSING", destination: "MANUAL" },
            { id: "source-old", projectId: PROJECT, status: "COMPLETED", destination: "MANUAL" },
            { id: "source-elsewhere", projectId: "project-2", status: "COMPLETED", destination: "MANUAL" },
        ],
        dataFiles: [],
        classTypes: [
            { id: "class-hexagon", projectId: PROJECT, code: "1.2", status: "ACTIVE" },
            { id: "class-old", projectId: PROJECT, code: "9", status: "INACTIVE" },
        ],
        annotations: [],
    };
}

const store = (file: File, extra: { expertCode?: string | null; zipEntry?: string } = {}) =>
    storeSourceImage({ projectId: PROJECT, source: SOURCE, file, expertCode: extra.expertCode ?? null, zipEntry: extra.zipEntry });

beforeEach(() => {
    holder.db = createFakeSourceDb(seed());
    putObjectMock.mockReset().mockResolvedValue(undefined);
    storePreviewMock.mockReset().mockImplementation(async (key: string) => `previews/${key}.jpg`);
    deleteStoredObjectsMock.mockReset().mockResolvedValue(undefined);
});

describe("storeSourceImage", () => {
    it("stores the original, the preview and the DataFile under the Source", async () => {
        const result = await store(imageFile("a.JPG", "bytes-a"));
        expect(result.status).toBe("STORED");
        if (result.status !== "STORED") return;

        const key = putObjectMock.mock.calls[0]![0] as string;
        expect(key).toMatch(/^uploads\/zip\/source-1\/[0-9a-f-]{36}\.jpg$/);
        expect(putObjectMock.mock.calls[0]![2]).toBe("image/jpeg");
        expect(putObjectMock.mock.calls[0]![3]).toBeUndefined();
        expect(result.dataFile).toMatchObject({
            sourceId: "source-1",
            name: "a.JPG",
            filePath: key,
            previewPath: `previews/${key}.jpg`,
            type: "IMAGE",
            destination: "MANUAL",
            metadata: { checksum: expect.stringMatching(/^[0-9a-f]{32}$/) },
        });
        expect(result.expertCategory).toBeUndefined();
    });

    it("stores a known expert code as an EXPERT annotation and object metadata", async () => {
        const result = await store(imageFile("a.jpg", "bytes-a"), { expertCode: " 1.2 " });
        expect(result).toMatchObject({ status: "STORED", expertCategory: { stored: true, code: "1.2" } });
        expect(putObjectMock.mock.calls[0]![3]).toEqual({ "expert-category": "1.2" });
        expect(holder.db.state().annotations).toEqual([
            expect.objectContaining({ author: "EXPERT", annotationTypes: [{ classTypeId: "class-hexagon", rank: 1 }] }),
        ]);
    });

    it("stores the image without category when the code is unknown or inactive", async () => {
        const unknown = await store(imageFile("a.jpg", "bytes-a"), { expertCode: "7.7" });
        expect(unknown).toMatchObject({
            status: "STORED",
            expertCategory: { stored: false, reason: "UNKNOWN_CODE", code: "7.7" },
        });
        const inactive = await store(imageFile("b.jpg", "bytes-b"), { expertCode: "9" });
        expect(inactive).toMatchObject({ expertCategory: { stored: false, code: "9" } });
        expect(holder.db.state().annotations).toEqual([]);
        expect(holder.db.state().dataFiles).toHaveLength(2);
    });

    it("refuses empty, too large and unsupported files before storing anything", async () => {
        expect(await store(imageFile("a.jpg", ""))).toEqual({
            status: "REFUSED",
            code: "BAD_REQUEST",
            error: "File is empty",
        });
        const big = imageFile("big.jpg", new Uint8Array(SOURCE_IMAGE_MAX_BYTES + 1));
        expect(await store(big)).toMatchObject({ status: "REFUSED", code: "TOO_LARGE" });
        expect(await store(imageFile("x.svg", "<svg/>"))).toEqual({
            status: "REFUSED",
            code: "UNSUPPORTED_TYPE",
            error: "Unsupported file extension 'svg'",
        });
        expect(putObjectMock).not.toHaveBeenCalled();
        expect(holder.db.state().dataFiles).toEqual([]);
    });

    it("reports a duplicate of another Source and never applies its label", async () => {
        const first = await store(imageFile("a.jpg", "bytes-a"));
        if (first.status !== "STORED") throw new Error("setup");
        holder.db.state().dataFiles[0].sourceId = "source-old";

        const again = await store(imageFile("copy.jpg", "bytes-a"), { expertCode: "1.2", zipEntry: "copy.jpg" });
        expect(again).toEqual({
            status: "DUPLICATE",
            checksum: createHash("md5").update("bytes-a").digest("hex"),
            existing: { id: first.dataFile.id, name: "a.jpg" },
        });
        expect(putObjectMock).toHaveBeenCalledTimes(1);
        expect(holder.db.state().annotations).toEqual([]);
    });

    it("dedupes per project only", async () => {
        await store(imageFile("a.jpg", "bytes-a"));
        holder.db.state().dataFiles[0].sourceId = "source-elsewhere";
        expect((await store(imageFile("a.jpg", "bytes-a"))).status).toBe("STORED");
    });

    it("with zipEntry: same entry of the same Source is ALREADY_STORED (resume)", async () => {
        const first = await store(imageFile("a.jpg", "bytes-a"), { zipEntry: "photos/a.jpg" });
        if (first.status !== "STORED") throw new Error("setup");
        expect(first.dataFile.metadata).toEqual({ checksum: expect.any(String), zipEntry: "photos/a.jpg" });

        const again = await store(imageFile("a.jpg", "bytes-a"), { zipEntry: "photos/a.jpg", expertCode: "1.2" });
        expect(again).toMatchObject({ status: "ALREADY_STORED", existing: { id: first.dataFile.id, name: "a.jpg" } });
        expect(holder.db.state().dataFiles).toHaveLength(1);
        expect(putObjectMock).toHaveBeenCalledTimes(1);
    });

    it("with zipEntry: another entry with the same bytes in the Source is DUPLICATE_IN_ZIP", async () => {
        await store(imageFile("a.jpg", "bytes-a"), { zipEntry: "photos/a.jpg" });
        const copy = await store(imageFile("a (2).jpg", "bytes-a"), { zipEntry: "photos/a (2).jpg" });
        expect(copy).toMatchObject({
            status: "DUPLICATE_IN_ZIP",
            existing: { name: "a.jpg", zipEntry: "photos/a.jpg" },
        });
    });

    it("without zipEntry (upload.py), a copy in the same Source is a plain DUPLICATE", async () => {
        await store(imageFile("a.jpg", "bytes-a"));
        expect((await store(imageFile("b.jpg", "bytes-a"))).status).toBe("DUPLICATE");
    });

    it("deletes the stored objects and rolls back when the rows cannot be created", async () => {
        holder.db.hooks.failOnDataFileCreate = true;
        await expect(store(imageFile("a.jpg", "bytes-a"), { expertCode: "1.2" })).rejects.toThrow("simulated failure");
        const key = putObjectMock.mock.calls[0]![0] as string;
        expect(deleteStoredObjectsMock).toHaveBeenCalledWith([key, `previews/${key}.jpg`]);
        expect(holder.db.state().dataFiles).toEqual([]);
        expect(holder.db.state().annotations).toEqual([]);
    });

        it("with checkReadable: refuses bytes that are not a decodable image, before the dedupe", async () => {
        const result = await storeSourceImage({
            projectId: PROJECT,
            source: SOURCE,
            file: imageFile("broken.jpg", "not a jpeg"),
            expertCode: "1.2",
            zipEntry: "broken.jpg",
            checkReadable: true,
        });
        expect(result).toEqual({ status: "UNREADABLE", detail: "The file is not a readable image" });
        expect(putObjectMock).not.toHaveBeenCalled();
        expect(holder.db.state().dataFiles).toEqual([]);
    });

    it("with checkReadable: the preview made by the check is the one stored (one decode)", async () => {
        const bytes = await sharp({ create: { width: 8, height: 6, channels: 3, background: "#f00" } }).jpeg().toBuffer();
        const result = await storeSourceImage({
            projectId: PROJECT,
            source: SOURCE,
            file: imageFile("a.jpg", bytes),
            expertCode: null,
            zipEntry: "a.jpg",
            checkReadable: true,
        });
        expect(result.status).toBe("STORED");
        const made = storePreviewMock.mock.calls[0]![2];
        expect(Buffer.isBuffer(made)).toBe(true);
        // Without checkReadable (upload.py's route) storePreview makes it itself.
        await store(imageFile("b.jpg", "bytes-b"));
        expect(storePreviewMock.mock.calls[1]![2]).toBeUndefined();
    });
});