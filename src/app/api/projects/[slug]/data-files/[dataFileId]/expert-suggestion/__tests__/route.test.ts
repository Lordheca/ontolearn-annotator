// @vitest-environment node
// POST expert-suggestion over HTTP (F1-21): session, project, permission, role, label,
// and one expert suggestion per image, also under two simultaneous requests.
import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = Record<string, any>;

const holder = vi.hoisted(() => ({ db: null as any }));
const authMock = vi.hoisted(() => vi.fn());
const requireReadMock = vi.hoisted(() => vi.fn());
const requireWriteMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({
    default: new Proxy({}, { get: (_target, key) => holder.db[key] }),
}));
vi.mock("@/server/auth", () => ({ auth: authMock }));
vi.mock("@/lib/abac-guards", () => {
    class PermissionDeniedError extends Error {}
    return { PermissionDeniedError, requireRead: requireReadMock, requireWrite: requireWriteMock };
});

import { POST } from "../route";
import { PermissionDeniedError } from "@/lib/abac-guards";

const SLUG = "crystals";
const PROJECT = "project-1";
const IMAGE = "image-1";
const IMAGE_WITH_EXPERT = "image-2";

function createFakeDb() {
    const members: Row[] = [
        { projectId: PROJECT, userId: "user-1", role: "USER" },
        { projectId: PROJECT, userId: "user-2", role: "USER" },
        { projectId: PROJECT, userId: "admin-1", role: "ADMIN" },
    ];
    const dataFiles: Row[] = [
        { id: IMAGE, projectId: PROJECT },
        { id: IMAGE_WITH_EXPERT, projectId: PROJECT },
        { id: "image-other", projectId: "project-2" },
    ];
    const classTypes: Row[] = [
        { id: "label-1", projectId: PROJECT, status: "ACTIVE" },
        { id: "label-inactive", projectId: PROJECT, status: "INACTIVE" },
        { id: "label-deprecated", projectId: PROJECT, status: "DEPRECATED" },
        { id: "label-other", projectId: "project-2", status: "ACTIVE" },
    ];
    const annotations: Row[] = [
        { id: "ann-e", dataFileId: IMAGE_WITH_EXPERT, author: "EXPERT", areaOfInterestId: null, annotationTypes: [{ classTypeId: "label-1", rank: 1 }] },
    ];
    const lockedQueries: string[] = [];
    let lockTail: Promise<void> = Promise.resolve();
    let nextId = 1;
    let checksWaiting: Array<() => void> = [];

    const annotation = {
        findFirst: async ({ where }: any) => {
            // Wait (up to 50 ms) for a second, concurrent check, then release both together:
            // without the route's lock, two requests both see "none" and both create. With
            // the lock, the second request is still waiting on it and never arrives here.
            await new Promise<void>((resolve) => {
                checksWaiting.push(resolve);
                if (checksWaiting.length >= 2) {
                    const ready = checksWaiting;
                    checksWaiting = [];
                    ready.forEach((release) => release());
                } else {
                    setTimeout(() => {
                        checksWaiting = checksWaiting.filter((r) => r !== resolve);
                        resolve();
                    }, 50);
                }
            });
            const row = annotations.find((a) => a.dataFileId === where.dataFileId && a.author === where.author);
            return row ? { id: row.id } : null;
        },
        create: async ({ data }: any) => {
            const row = {
                id: `ann-${nextId++}`,
                dataFileId: data.dataFileId,
                author: data.author,
                areaOfInterestId: data.areaOfInterestId ?? null,
                annotationTypes: data.annotationTypes?.create ?? [],
            };
            annotations.push(row);
            return row;
        },
    };

    return {
        annotations,
        lockedQueries,
        project: {
            findUnique: async ({ where }: any) => (where.slug === SLUG ? { id: PROJECT } : null),
        },
        projectMember: {
            findFirst: async ({ where }: any) => {
                const row = members.find((m) => m.projectId === where.projectId && m.userId === where.userId);
                return row ? { role: row.role } : null;
            },
        },
        dataFile: {
            findFirst: async ({ where }: any) => {
                const row = dataFiles.find((f) => f.id === where.id && f.projectId === where.source.projectId);
                return row ? { id: row.id } : null;
            },
        },
        classType: {
            findFirst: async ({ where }: any) => {
                const row = classTypes.find(
                    (c) => c.id === where.id && c.projectId === where.projectId && c.status === where.status
                );
                return row ? { id: row.id } : null;
            },
        },
        $transaction: async (fn: (tx: any) => Promise<unknown>) => {
            let release = () => {};
            const tx = {
                // Stands in for SELECT ... FOR UPDATE: one transaction at a time gets past
                // this call, until it ends.
                $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
                    lockedQueries.push(`${strings.join("?")} [${values.join(",")}]`);
                    const previous = lockTail;
                    lockTail = new Promise<void>((resolve) => {
                        release = resolve;
                    });
                    await previous;
                    return [];
                },
                annotation,
            };
            try {
                return await fn(tx);
            } finally {
                release();
            }
        },
    };
}

const loginAs = (userId: string) => authMock.mockResolvedValue({ user: { id: userId } });

const post = (body: unknown, dataFileId = IMAGE, slug = SLUG) =>
    POST(
        new Request("http://localhost/api", {
            method: "POST",
            body: typeof body === "string" ? body : JSON.stringify(body),
            headers: { "content-type": "application/json" },
        }),
        { params: { slug, dataFileId } }
    );

const expertRows = (dataFileId: string) =>
    holder.db.annotations.filter((a: Row) => a.dataFileId === dataFileId && a.author === "EXPERT");

async function expectError(response: Response, status: number, code: string) {
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code });
}

beforeEach(() => {
    holder.db = createFakeDb();
    authMock.mockReset();
    loginAs("user-1");
    requireReadMock.mockReset().mockResolvedValue(undefined);
    requireWriteMock.mockReset().mockResolvedValue(undefined);
});

describe("expert-suggestion route: access", () => {
    it("401 without a session", async () => {
        authMock.mockResolvedValue(null);
        await expectError(await post({ classTypeId: "label-1" }), 401, "UNAUTHORIZED");
    });

    it("404 for an unknown project", async () => {
        await expectError(await post({ classTypeId: "label-1" }, IMAGE, "nope"), 404, "PROJECT_NOT_FOUND");
    });

    it("checks task:write and answers 403 FORBIDDEN without it", async () => {
        requireWriteMock.mockRejectedValue(new PermissionDeniedError());
        await expectError(await post({ classTypeId: "label-1" }), 403, "FORBIDDEN");
        expect(requireWriteMock).toHaveBeenCalledWith(PROJECT, "task");
        expect(expertRows(IMAGE)).toHaveLength(0);
    });

    it("403 FORBIDDEN for someone who is not a member", async () => {
        loginAs("outsider");
        await expectError(await post({ classTypeId: "label-1" }), 403, "FORBIDDEN");
    });

    it("404 for an image of another project", async () => {
        await expectError(await post({ classTypeId: "label-1" }, "image-other"), 404, "IMAGE_NOT_FOUND");
    });

    it("403 NOT_AN_EXPERT for an ADMIN, and nothing is stored", async () => {
        loginAs("admin-1");
        await expectError(await post({ classTypeId: "label-1" }), 403, "NOT_AN_EXPERT");
        expect(expertRows(IMAGE)).toHaveLength(0);
    });
});

describe("expert-suggestion route: body and label", () => {
    it.each([
        ["no body", undefined],
        ["invalid JSON", "{not json"],
        ["no classTypeId", {}],
        ["empty classTypeId", { classTypeId: "" }],
        ["classTypeId not a string", { classTypeId: 42 }],
    ])("400 BAD_REQUEST for %s", async (_name, body) => {
        await expectError(await post(body), 400, "BAD_REQUEST");
        expect(expertRows(IMAGE)).toHaveLength(0);
    });

    it.each([
        ["an unknown label", "label-nope"],
        ["an inactive label", "label-inactive"],
        ["a deprecated label", "label-deprecated"],
        ["a label of another project", "label-other"],
    ])("404 LABEL_NOT_FOUND for %s", async (_name, classTypeId) => {
        await expectError(await post({ classTypeId }), 404, "LABEL_NOT_FOUND");
        expect(expertRows(IMAGE)).toHaveLength(0);
    });
});

describe("expert-suggestion route: adding", () => {
    it("201: stores one image-level EXPERT annotation with the label at rank 1, under a lock on the image", async () => {
        const response = await post({ classTypeId: "label-1" });
        expect(response.status).toBe(201);
        const body = await response.json();
        expect(body).toMatchObject({ classTypeId: "label-1" });

        const rows = expertRows(IMAGE);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
            id: body.annotationId,
            areaOfInterestId: null,
            annotationTypes: [{ classTypeId: "label-1", rank: 1 }],
        });
        expect(holder.db.lockedQueries).toHaveLength(1);
        expect(holder.db.lockedQueries[0]).toMatch(/FOR UPDATE/);
        expect(holder.db.lockedQueries[0]).toContain(IMAGE);
    });

    it("409 when the image already has an expert suggestion; the existing one is untouched", async () => {
        await expectError(
            await post({ classTypeId: "label-1" }, IMAGE_WITH_EXPERT),
            409,
            "ALREADY_HAS_EXPERT_SUGGESTION"
        );
        expect(expertRows(IMAGE_WITH_EXPERT).map((a: Row) => a.id)).toEqual(["ann-e"]);
    });

    it("a second request after a successful one answers 409", async () => {
        expect((await post({ classTypeId: "label-1" })).status).toBe(201);
        loginAs("user-2");
        await expectError(await post({ classTypeId: "label-1" }), 409, "ALREADY_HAS_EXPERT_SUGGESTION");
        expect(expertRows(IMAGE)).toHaveLength(1);
    });

    it("two simultaneous requests create one annotation (one 201, one 409)", async () => {
        const [a, b] = await Promise.all([post({ classTypeId: "label-1" }), post({ classTypeId: "label-1" })]);
        expect([a.status, b.status].sort()).toEqual([201, 409]);
        expect(expertRows(IMAGE)).toHaveLength(1);
    });
});
