// @vitest-environment node
// The responses upload.py relies on, pinned before and after moving the storing code
// to storeSourceImage (TICKET-F1-13, step 2: no behaviour change).
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    createFakeSourceDb,
    imageFile,
    type FakeSourceState,
} from "@/lib/__tests__/helpers/fake-source-db";

const holder = vi.hoisted(() => ({ db: null as any }));
const allowMock = vi.hoisted(() => vi.fn());
const putObjectMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({
    default: new Proxy({}, { get: (_target, key) => holder.db.client[key] }),
}));
vi.mock("@/lib/abac-client", () => {
    class AbacUnreachableError extends Error {}
    return { AbacUnreachableError, checkPermissionForApiKey: allowMock };
});
vi.mock("@/lib/storage", () => ({ putObject: putObjectMock }));
vi.mock("@/lib/image-upload", () => ({
    storePreview: vi.fn(async (key: string) => `previews/${key}.jpg`),
    deleteStoredObjects: vi.fn(),
}));

import { POST } from "../route";

const PROJECT = "project-1";

function seed(): FakeSourceState {
    return {
        sources: [
            { id: "zip-1", projectId: PROJECT, status: "PROCESSING", destination: "MANUAL" },
            { id: "zip-done", projectId: PROJECT, status: "COMPLETED", destination: "MANUAL" },
            { id: "zip-other", projectId: "project-2", status: "PROCESSING", destination: "MANUAL" },
        ],
        dataFiles: [],
        classTypes: [{ id: "class-hexagon", projectId: PROJECT, code: "1.2", status: "ACTIVE" }],
        annotations: [],
    };
}

function post(sourceId: string, fields: Record<string, string | File> | null, projectId = PROJECT) {
    let body: BodyInit | undefined;
    if (fields) {
        const form = new FormData();
        for (const [key, value] of Object.entries(fields)) form.append(key, value);
        body = form;
    }
    const request = new Request(`http://localhost/api/v1/projects/${projectId}/sources/${sourceId}/files`, {
        method: "POST",
        body: body ?? "not multipart",
        headers: body ? undefined : { "content-type": "text/plain" },
    });
    return POST(request, { params: { projectId, id: sourceId } });
}

beforeEach(() => {
    holder.db = createFakeSourceDb(seed());
    allowMock.mockReset().mockResolvedValue(true);
    putObjectMock.mockReset().mockResolvedValue(undefined);
});

describe("POST /api/v1/projects/[projectId]/sources/[id]/files", () => {
    it("401 without permission, 404 for a Source of another project, 409 when closed", async () => {
        allowMock.mockResolvedValueOnce(false);
        expect((await post("zip-1", { file: imageFile("a.jpg", "x") })).status).toBe(401);

        const notFound = await post("zip-other", { file: imageFile("a.jpg", "x") });
        expect(notFound.status).toBe(404);
        expect(await notFound.json()).toEqual({ error: "Source not found" });

        const closed = await post("zip-done", { file: imageFile("a.jpg", "x") });
        expect(closed.status).toBe(409);
        expect(await closed.json()).toEqual({
            code: "SOURCE_CLOSED",
            error: "Source is COMPLETED and no longer accepts files",
        });
    });

    it("400 with a code for a bad body, a missing file, an empty or unsupported file", async () => {
        const cases: Array<[Record<string, string | File> | null, unknown]> = [
            [null, { code: "BAD_REQUEST", error: "Expected a multipart/form-data body" }],
            [{ other: "x" }, { code: "BAD_REQUEST", error: "Missing multipart field 'file'" }],
            [{ file: imageFile("a.jpg", "") }, { code: "BAD_REQUEST", error: "File is empty" }],
            [{ file: imageFile("a.svg", "<svg/>") }, { code: "UNSUPPORTED_TYPE", error: "Unsupported file extension 'svg'" }],
            [
                { file: imageFile("a.jpg", "x"), expertCode: imageFile("code.txt", "1.2") },
                { code: "BAD_REQUEST", error: "Field 'expertCode' must be text" },
            ],
        ];
        for (const [fields, body] of cases) {
            const response = await post("zip-1", fields);
            expect(response.status).toBe(400);
            expect(await response.json()).toEqual(body);
        }
        expect(putObjectMock).not.toHaveBeenCalled();
    });

    it("201 with the DataFile; expertCategory only when a code was sent", async () => {
        const plain = await post("zip-1", { file: imageFile("a.jpg", "bytes-a") });
        expect(plain.status).toBe(201);
        const plainBody = await plain.json();
        expect(plainBody).toMatchObject({ sourceId: "zip-1", name: "a.jpg", type: "IMAGE", destination: "MANUAL" });
        expect(plainBody).not.toHaveProperty("expertCategory");
        expect(Object.keys(plainBody.metadata)).toEqual(["checksum"]);

        const known = await post("zip-1", { file: imageFile("b.jpg", "bytes-b"), expertCode: "1.2" });
        expect((await known.json()).expertCategory).toEqual({ stored: true, code: "1.2" });

        const unknown = await post("zip-1", { file: imageFile("c.jpg", "bytes-c"), expertCode: "7.7" });
        expect(unknown.status).toBe(201);
        expect((await unknown.json()).expertCategory).toEqual({ stored: false, reason: "UNKNOWN_CODE", code: "7.7" });
    });

    it("409 DUPLICATE with the existing image, also for a copy inside the same Source", async () => {
        const first = await (await post("zip-1", { file: imageFile("a.jpg", "bytes-a") })).json();
        const duplicate = await post("zip-1", { file: imageFile("b.jpg", "bytes-a"), expertCode: "1.2" });
        expect(duplicate.status).toBe(409);
        expect(await duplicate.json()).toEqual({
            code: "DUPLICATE",
            error: "Duplicate image",
            archived: false,
            checksum: first.metadata.checksum,
            existing: { id: first.id, name: "a.jpg" },
        });
        expect(holder.db.state().annotations).toEqual([]);
    });
});