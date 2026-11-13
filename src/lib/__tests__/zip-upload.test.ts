// @vitest-environment node
// sharp (readability check) works on Node buffers.
import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { createHash } from "crypto";
import sharp from "sharp";
import { createFakeSourceDb, imageFile, type FakeSourceState } from "./helpers/fake-source-db";

const holder = vi.hoisted(() => ({ db: null as any }));
const putObjectMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({
    default: new Proxy({}, { get: (_target, key) => holder.db.client[key] }),
}));
vi.mock("@/lib/storage", () => ({ putObject: putObjectMock }));
vi.mock("@/lib/image-upload", () => ({
    storePreview: vi.fn(async (key: string) => `previews/${key}.jpg`),
    deleteStoredObjects: vi.fn(),
}));

import { MAX_LISTED } from "../source-problems";
import { LabelFileMismatchError } from "../zip-labels";
import {
    ZIP_GROUP_SIZE,
    ZipUploadError,
    finishZipUpload,
    startZipUpload,
    storeZipImages,
    type StartZipUploadInput,
} from "../zip-upload";

// Small real JPEGs, one colour each: different bytes, decodable.
const jpeg: Record<string, Buffer> = {};
beforeAll(async () => {
    const colours: Record<string, [number, number, number]> = { a: [255, 0, 0], b: [0, 255, 0], c: [0, 0, 255], d: [9, 9, 9] };
    for (const [name, [r, g, b]] of Object.entries(colours)) {
        jpeg[name] = await sharp({ create: { width: 8, height: 6, channels: 3, background: { r, g, b } } })
            .jpeg()
            .toBuffer();
    }
});

const PROJECT = "project-1";
const TYPE = "type-zip";
const encode = (text: string) => new TextEncoder().encode(text);

function seed(): FakeSourceState {
    return {
        sourceTypes: [
            { id: TYPE, projectId: PROJECT, fields: [{ id: "field-file", type: "FILE" }] },
            { id: "type-form", projectId: PROJECT, fields: [{ id: "f1", type: "FILE" }, { id: "f2", type: "STRING" }] },
        ],
        sources: [],
        dataFiles: [],
        classTypes: [
            { id: "class-hexagon", projectId: PROJECT, code: "1.2", status: "ACTIVE" },
            { id: "class-plate", projectId: PROJECT, code: "2", status: "ACTIVE" },
        ],
        annotations: [],
    };
}

// The client's layout: a Windows "Compress" zip with the Excel inside the folder.
const ENTRIES = [
    "photos/",
    "photos/a.jpg",
    "photos/b.jpg",
    "photos/c.jpg",
    "photos/d.jpg",
    "photos/copy-of-a.jpg",
    "photos/broken.jpg",
    "photos/labels.csv",
    "photos/notes.txt",
];
const LABELS = encode(
    ["image_name;label", "a.jpg;1.2", "b.jpg;7.7", "c.jpg;2", "copy-of-a.jpg;1.2", "gone.jpg;1.2"].join("\n")
);

function start(overrides: Partial<StartZipUploadInput> = {}) {
    return startZipUpload({
        projectId: PROJECT,
        uploadedById: "user-1",
        sourceTypeId: TYPE,
        zipName: "photos.zip",
        zipSize: 123456,
        entries: ENTRIES,
        labelFile: { name: "photos/labels.csv", bytes: LABELS },
        ...overrides,
    });
}

function image(entry: string, bytes: Uint8Array | string, codes: Record<string, string>) {
    const name = entry.slice(entry.lastIndexOf("/") + 1);
    return { entry, file: imageFile(name, bytes), expertCode: codes[entry] ?? null };
}

const source = (id: string) => holder.db.state().sources.find((s: any) => s.id === id);

beforeEach(() => {
    holder.db = createFakeSourceDb(seed());
    putObjectMock.mockReset().mockResolvedValue(undefined);
});

describe("startZipUpload", () => {
    it("creates one PROCESSING Source with the zip name and returns the codes to send", async () => {
        const result = await start();
        expect(result).toMatchObject({
            resumed: false,
            imageCount: 6,
            expertCodeByName: {
                "photos/a.jpg": "1.2",
                "photos/b.jpg": "7.7",
                "photos/c.jpg": "2",
                "photos/copy-of-a.jpg": "1.2",
            },
            storedEntries: [],
            reportedEntries: [],
        });
        expect(result.problems).toEqual([
            { code: "NOT_IMAGE", file: "photos/notes.txt" },
            { code: "LABEL_NOT_IN_ZIP", file: "gone.jpg" },
            { code: "LABEL_MISSING", file: "photos/d.jpg" },
            { code: "LABEL_MISSING", file: "photos/broken.jpg" },
        ]);

        const created = source(result.sourceId);
        // Never PENDING: upload.py would look for a stored zip.
        expect(created).toMatchObject({ status: "PROCESSING", sourceTypeId: TYPE, destination: "MANUAL" });
        expect(created.fields).toEqual([{ fieldId: "field-file", value: "photos.zip" }]);
        expect(created.statusInfo.problems).toEqual(result.problems);
        expect(created.statusInfo.zipUpload).toMatchObject({ zipName: "photos.zip", imageCount: 6, labelled: 4 });
    });

    it("refuses an unknown type, a type that is not one file field, and a wrong label file", async () => {
        await expect(start({ sourceTypeId: "nope" })).rejects.toMatchObject({ code: "SOURCE_TYPE_NOT_FOUND", status: 404 });
        await expect(start({ sourceTypeId: "type-form" })).rejects.toMatchObject({ code: "SOURCE_TYPE_NOT_FILE" });
        await expect(start({ labelFile: null })).rejects.toThrow(LabelFileMismatchError);
        expect(holder.db.state().sources).toEqual([]);
    });

    it("resumes the PROCESSING Source of the same zip (name, size and entry count)", async () => {
        const first = await start();
        await storeZipImages({
            projectId: PROJECT,
            sourceId: first.sourceId,
            images: [image("photos/a.jpg", jpeg.a!, first.expertCodeByName), image("photos/broken.jpg", "not a jpeg", {})],
        });

        const again = await start();
        expect(again).toMatchObject({
            sourceId: first.sourceId,
            resumed: true,
            startedAt: first.startedAt,
            storedEntries: ["photos/a.jpg"],
            reportedEntries: ["photos/broken.jpg"],
        });
        expect(holder.db.state().sources).toHaveLength(1);

        // Another zip (different size): a new Source.
        expect((await start({ zipSize: 999 })).resumed).toBe(false);
    });
});

describe("storeZipImages and finishZipUpload", () => {
    it("gives upload.py's statusInfo for the whole zip", async () => {
        const started = await start();
        const codes = started.expertCodeByName;
        // An image of the same project uploaded before, by another Source.
        holder.db.state().sources.push({ id: "older", projectId: PROJECT, status: "COMPLETED", destination: "MANUAL" });
        const checksum = createHash("md5").update(jpeg.d!).digest("hex");
        holder.db.state().dataFiles.push({ id: "df-old", sourceId: "older", name: "old-d.jpg", metadata: { checksum } });

        const results = await storeZipImages({
            projectId: PROJECT,
            sourceId: started.sourceId,
            images: [
                image("photos/a.jpg", jpeg.a!, codes),
                image("photos/b.jpg", jpeg.b!, codes), // label 7.7 is not a class
                image("photos/c.jpg", jpeg.c!, codes),
                image("photos/d.jpg", jpeg.d!, codes), // same bytes as old-d.jpg
                image("photos/copy-of-a.jpg", jpeg.a!, codes), // same bytes as a.jpg
                image("photos/broken.jpg", "not a jpeg", codes),
            ],
        });
        expect(results.map((r) => [r.entry, r.status])).toEqual([
            ["photos/a.jpg", "STORED"],
            ["photos/b.jpg", "UNKNOWN_CODE"],
            ["photos/c.jpg", "STORED"],
            ["photos/d.jpg", "DUPLICATE"],
            ["photos/copy-of-a.jpg", "DUPLICATE_IN_ZIP"],
            ["photos/broken.jpg", "UNREADABLE"],
        ]);
        // The Sources tab already shows the problems while the upload runs.
        expect(source(started.sourceId).statusInfo.problems).toHaveLength(started.problems.length + 4);

        const finished = await finishZipUpload({ projectId: PROJECT, sourceId: started.sourceId });
        expect(finished.imagesStored).toBe(3);
        expect(finished.statusInfo.problems).toEqual([
            ...started.problems,
            { code: "DUPLICATE", file: "photos/d.jpg", other: "old-d.jpg" },
            { code: "DUPLICATE_IN_ZIP", file: "photos/copy-of-a.jpg", other: "photos/a.jpg" },
            { code: "UNREADABLE", file: "photos/broken.jpg", detail: "The file is not a readable image" },
            { code: "UNKNOWN_CODE", file: "photos/b.jpg", classCode: "7.7" },
        ]);
        // 4 labelled images: a and c stored, b unknown, copy-of-a not applied.
        expect(finished.statusInfo.labels).toEqual({
            file: "photos/labels.csv",
            rows: 5,
            stored: 2,
            unknownCode: 1,
            notInZip: 1,
            withoutLabel: 2,
            notApplied: 1,
        });

        const closed = source(started.sourceId);
        expect(closed.status).toBe("COMPLETED");
        expect(closed.statusInfo).not.toHaveProperty("zipUpload");
        await expect(
            storeZipImages({ projectId: PROJECT, sourceId: started.sourceId, images: [image("photos/a.jpg", jpeg.a!, {})] })
        ).rejects.toMatchObject({ code: "SOURCE_CLOSED", status: 409 });
    });

    it("resumes without storing anything twice and counts labels stored before", async () => {
        const first = await start();
        const codes = first.expertCodeByName;
        await storeZipImages({
            projectId: PROJECT,
            sourceId: first.sourceId,
            images: [image("photos/a.jpg", jpeg.a!, codes), image("photos/b.jpg", jpeg.b!, codes)],
        });

        // Tab closed; the same zip chosen again. The browser resends a.jpg by mistake.
        const again = await start();
        const results = await storeZipImages({
            projectId: PROJECT,
            sourceId: again.sourceId,
            images: [
                image("photos/a.jpg", jpeg.a!, codes),
                image("photos/c.jpg", jpeg.c!, codes),
                image("photos/d.jpg", jpeg.d!, codes),
                image("photos/copy-of-a.jpg", jpeg.a!, codes),
                image("photos/broken.jpg", "x", codes),
            ],
        });
        expect(results[0]).toEqual({ entry: "photos/a.jpg", status: "ALREADY_STORED" });
        expect(holder.db.state().dataFiles).toHaveLength(4);

        const finished = await finishZipUpload({ projectId: PROJECT, sourceId: again.sourceId });
        expect(finished.imagesStored).toBe(4);
        // b's UNKNOWN_CODE from the first session is kept.
        expect(finished.statusInfo.labels).toMatchObject({ stored: 2, unknownCode: 1, notApplied: 1 });
    });

    it("keeps the latest outcome of a retried image", async () => {
        const started = await start({ entries: ["a.jpg"], labelFile: null });
        const first = await storeZipImages({
            projectId: PROJECT,
            sourceId: started.sourceId,
            images: [image("a.jpg", "truncated", {})],
        });
        expect(first[0]!.status).toBe("UNREADABLE");
        await storeZipImages({ projectId: PROJECT, sourceId: started.sourceId, images: [image("a.jpg", jpeg.a!, {})] });

        const finished = await finishZipUpload({ projectId: PROJECT, sourceId: started.sourceId });
        expect(finished.statusInfo).toEqual({ problems: [] });
        expect(finished.imagesStored).toBe(1);
    });

    it("refuses to finish while images of the zip were not sent", async () => {
        const started = await start();
        await storeZipImages({
            projectId: PROJECT,
            sourceId: started.sourceId,
            images: [image("photos/a.jpg", jpeg.a!, started.expertCodeByName)],
        });
        const error = await finishZipUpload({ projectId: PROJECT, sourceId: started.sourceId }).catch((e) => e);
        expect(error).toBeInstanceOf(ZipUploadError);
        expect(error).toMatchObject({ code: "INCOMPLETE", status: 409, extra: { missing: 5 } });
        expect(source(started.sourceId).status).toBe("PROCESSING");
    });

    it("refuses an empty or too large group, and a Source of another project", async () => {
        const started = await start();
        await expect(storeZipImages({ projectId: PROJECT, sourceId: started.sourceId, images: [] })).rejects.toMatchObject({
            code: "BAD_REQUEST",
        });
        const many = Array.from({ length: ZIP_GROUP_SIZE + 1 }, (_, i) => image(`x${i}.jpg`, jpeg.a!, {}));
        await expect(storeZipImages({ projectId: PROJECT, sourceId: started.sourceId, images: many })).rejects.toMatchObject({
            code: "BAD_REQUEST",
        });
        await expect(
            finishZipUpload({ projectId: "project-2", sourceId: started.sourceId })
        ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
    });

    it("caps label lists at start, never the per-image problems", async () => {
        const names = Array.from({ length: MAX_LISTED + 3 }, (_, i) => `img${i}.jpg`);
        const started = await start({ entries: [...names, "labels.csv"], labelFile: { name: "labels.csv", bytes: encode("image_name;label\n") } });
        expect(started.problems).toHaveLength(MAX_LISTED + 1);
        expect(started.problems[MAX_LISTED]).toEqual({ code: "MORE", of: "LABEL_MISSING", count: 3 });
    });
});