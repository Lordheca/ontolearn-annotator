// @vitest-environment node
// The three zip-upload routes of the browser over HTTP (TICKET-F1-13): session, project,
// data:write, input parsing, error codes, and one zip from start to finish. The logic
// itself is tested in src/lib/__tests__/zip-upload.test.ts.
import { describe, it, expect, vi, beforeEach } from "vitest";
import sharp from "sharp";
import { createFakeSourceDb, imageFile, type FakeSourceState } from "@/lib/__tests__/helpers/fake-source-db";

const holder = vi.hoisted(() => ({ db: null as any }));
const authMock = vi.hoisted(() => vi.fn());
const requireWriteMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({
    default: new Proxy({}, { get: (_target, key) => holder.db.client[key] }),
}));
vi.mock("@/server/auth", () => ({ auth: authMock }));
vi.mock("@/lib/abac-guards", () => {
    class PermissionDeniedError extends Error {}
    return { PermissionDeniedError, requireWrite: requireWriteMock };
});
vi.mock("@/lib/storage", () => ({ putObject: vi.fn() }));
vi.mock("@/lib/image-upload", () => ({
    storePreview: vi.fn(async () => null),
    deleteStoredObjects: vi.fn(),
}));

import { POST as start } from "../route";
import { POST as files } from "../[sourceId]/files/route";
import { POST as finish } from "../[sourceId]/finish/route";
import { PermissionDeniedError } from "@/lib/abac-guards";

const SLUG = "crystals";

function seed(): FakeSourceState {
    return {
        projects: [{ id: "project-1", slug: SLUG }],
        sourceTypes: [{ id: "type-zip", projectId: "project-1", fields: [{ id: "field-file", type: "FILE" }] }],
        sources: [],
        dataFiles: [],
        classTypes: [{ id: "class-hexagon", projectId: "project-1", code: "1.2", status: "ACTIVE" }],
        annotations: [],
    };
}

function multipart(fields: Array<[string, string | File]>) {
    const form = new FormData();
    for (const [key, value] of fields) form.append(key, value);
    return new Request("http://localhost/api", { method: "POST", body: form });
}

function startRequest(entries: unknown, extra: Array<[string, string | File]> = []) {
    return start(
        multipart([
            ["sourceTypeId", "type-zip"],
            ["zipName", "photos.zip"],
            ["zipSize", "2048"],
            ["entries", JSON.stringify(entries)],
            ...extra,
        ]),
        { params: { slug: SLUG } }
    );
}

beforeEach(() => {
    holder.db = createFakeSourceDb(seed());
    authMock.mockReset().mockResolvedValue({ user: { id: "user-1" } });
    requireWriteMock.mockReset().mockResolvedValue(undefined);
});

describe("zip-upload routes", () => {
    it("401 without session, 404 for an unknown project, 403 without data:write", async () => {
        authMock.mockResolvedValueOnce(null);
        const noSession = await startRequest(["a.jpg"]);
        expect(noSession.status).toBe(401);
        expect(await noSession.json()).toMatchObject({ code: "UNAUTHORIZED" });

        const unknown = await start(multipart([]), { params: { slug: "nope" } });
        expect(unknown.status).toBe(404);

        requireWriteMock.mockRejectedValueOnce(new PermissionDeniedError("no"));
        const forbidden = await finish(new Request("http://localhost/api", { method: "POST" }), {
            params: { slug: SLUG, sourceId: "x" },
        });
        expect(forbidden.status).toBe(403);
        expect(await forbidden.json()).toMatchObject({ code: "FORBIDDEN" });
        expect(requireWriteMock).toHaveBeenCalledWith("project-1", "data");
    });

    it("400 with a code for bad input to start", async () => {
        const notJson = await start(multipart([["entries", "not json"]]), { params: { slug: SLUG } });
        expect(await notJson.json()).toMatchObject({ code: "BAD_REQUEST" });

        const badSize = await start(
            multipart([["sourceTypeId", "type-zip"], ["zipName", "z.zip"], ["zipSize", "-1"], ["entries", "[]"]]),
            { params: { slug: SLUG } }
        );
        expect(badSize.status).toBe(400);

        // The zip has a label file the browser did not send.
        const mismatch = await startRequest(["a.jpg", "labels.csv"]);
        expect(mismatch.status).toBe(400);
        expect(await mismatch.json()).toMatchObject({ code: "LABEL_FILE_MISMATCH", expected: "labels.csv" });
    });

    it("runs one zip: start 201, files 200, finish 409 until complete, then 200; start again 200 resumed", async () => {
        const a = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#f00" } }).jpeg().toBuffer();
        const b = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#0f0" } }).jpeg().toBuffer();
        const labels = new File(["image_name;label\na.jpg;1.2\n"], "labels.csv");

        // labelFileName wins over the File's name (a browser may drop the folder).
        const wrongFolder = await startRequest(["a.jpg", "b.jpg", "labels.csv"], [
            ["labelFile", new File(["x"], "other.csv")],
            ["labelFileName", "photos/labels.csv"],
        ]);
        expect(await wrongFolder.json()).toMatchObject({ code: "LABEL_FILE_MISMATCH" });

        const started = await startRequest(["a.jpg", "b.jpg", "labels.csv"], [
            ["labelFile", labels],
            ["labelFileName", "labels.csv"],
        ]);
        expect(started.status).toBe(201);
        const body = await started.json();
        expect(body).toMatchObject({ resumed: false, imageCount: 2, expertCodeByName: { "a.jpg": "1.2" } });
        const params = { params: { slug: SLUG, sourceId: body.sourceId } };

        const first = await files(
            multipart([["file", imageFile("a.jpg", a)], ["meta", JSON.stringify([{ entry: "a.jpg", expertCode: "1.2" }])]]),
            params
        );
        expect(first.status).toBe(200);
        expect(await first.json()).toEqual({ results: [{ entry: "a.jpg", status: "STORED" }] });

        const early = await finish(new Request("http://localhost/api", { method: "POST" }), params);
        expect(early.status).toBe(409);
        expect(await early.json()).toMatchObject({ code: "INCOMPLETE", missing: 1 });

        // Tab closed and the same zip chosen again.
        const resumed = await startRequest(["a.jpg", "b.jpg", "labels.csv"], [["labelFile", labels]]);
        expect(resumed.status).toBe(200);
        expect(await resumed.json()).toMatchObject({ sourceId: body.sourceId, resumed: true, storedEntries: ["a.jpg"] });

        await files(
            multipart([["file", imageFile("b.jpg", b)], ["meta", JSON.stringify([{ entry: "b.jpg", expertCode: null }])]]),
            params
        );
        const done = await finish(new Request("http://localhost/api", { method: "POST" }), params);
        expect(done.status).toBe(200);
        expect(await done.json()).toMatchObject({
            imagesStored: 2,
            statusInfo: { labels: { file: "labels.csv", rows: 1, stored: 1, withoutLabel: 1, notApplied: 0 } },
        });

        const closed = await files(
            multipart([["file", imageFile("b.jpg", b)], ["meta", JSON.stringify([{ entry: "b.jpg", expertCode: null }])]]),
            params
        );
        expect(closed.status).toBe(409);
        expect(await closed.json()).toMatchObject({ code: "SOURCE_CLOSED" });
    });

    it("400 when files and meta do not match", async () => {
        const params = { params: { slug: SLUG, sourceId: "any" } };
        const response = await files(
            multipart([["file", imageFile("a.jpg", "x")], ["meta", JSON.stringify([{ entry: "a.jpg", expertCode: null }, { entry: "b.jpg", expertCode: null }])]]),
            params
        );
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ code: "BAD_REQUEST" });
    });
});