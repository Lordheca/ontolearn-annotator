// @vitest-environment node
// The two quality-vote routes over HTTP (F1-09): session, project, permission, role,
// what each person may see, and voting. The rules are tested in
// src/lib/__tests__/quality-votes.test.ts and quality-vote-store.test.ts.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fakeQualityVoteModel, type VoteRow } from "@/lib/__tests__/helpers/fake-quality-votes";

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

import { GET } from "../route";
import { PUT } from "../[crystalKey]/route";
import { PermissionDeniedError } from "@/lib/abac-guards";

const SLUG = "crystals";
const PROJECT = "project-1";
const IMAGE = "image-1";

/** Crystal A and B are regular; C is irregular; S is a sub-category; L was saved before F1-07. */
function createFakeDb() {
    const members: Row[] = [
        { projectId: PROJECT, userId: "user-1", role: "USER" },
        { projectId: PROJECT, userId: "user-2", role: "USER" },
        { projectId: PROJECT, userId: "user-3", role: "USER" },
        { projectId: PROJECT, userId: "admin-1", role: "ADMIN" },
    ];
    const dataFiles: Row[] = [
        { id: IMAGE, projectId: PROJECT },
        { id: "image-other", projectId: "project-2" },
    ];
    const at = (s: number) => new Date(Date.UTC(2026, 10, 13, 0, 0, s));
    const annotations: Row[] = [
        { id: "ann-b", dataFileId: IMAGE, author: "USER", crystalKey: "b", quality: "low", areaOfInterestId: "aoi-b", parentAnnotationId: null, createdAt: at(2) },
        { id: "ann-a", dataFileId: IMAGE, author: "USER", crystalKey: "a", quality: "high", areaOfInterestId: "aoi-a", parentAnnotationId: null, createdAt: at(1) },
        { id: "ann-c", dataFileId: IMAGE, author: "USER", crystalKey: "c", quality: null, areaOfInterestId: "aoi-c", parentAnnotationId: null, createdAt: at(3) },
        { id: "ann-s", dataFileId: IMAGE, author: "USER", crystalKey: "s", quality: "low", areaOfInterestId: "aoi-s", parentAnnotationId: "ann-c", createdAt: at(4) },
        { id: "ann-l", dataFileId: IMAGE, author: "USER", crystalKey: null, quality: "high", areaOfInterestId: "aoi-l", parentAnnotationId: null, createdAt: at(5) },
        { id: "ann-e", dataFileId: IMAGE, author: "EXPERT", crystalKey: null, quality: null, areaOfInterestId: null, parentAnnotationId: null, createdAt: at(0) },
    ];
    const votes: VoteRow[] = [];

    return {
        votes,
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
        annotation: {
            // votableCrystalKeys: every condition of its `where`, in save order.
            findMany: async ({ where }: any) =>
                annotations
                    .filter(
                        (a) =>
                            a.dataFileId === where.dataFileId &&
                            a.author === where.author &&
                            a.parentAnnotationId === where.parentAnnotationId &&
                            a.crystalKey !== null &&
                            a.quality !== null &&
                            a.areaOfInterestId !== null
                    )
                    .sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime())
                    .map((a) => ({ crystalKey: a.crystalKey })),
        },
        qualityVote: fakeQualityVoteModel(() => votes),
    };
}

const loginAs = (userId: string) => authMock.mockResolvedValue({ user: { id: userId } });

const get = (dataFileId = IMAGE, slug = SLUG) =>
    GET(new Request("http://localhost/api"), { params: { slug, dataFileId } });

const put = (crystalKey: string, body: unknown, dataFileId = IMAGE) =>
    PUT(
        new Request("http://localhost/api", {
            method: "PUT",
            body: typeof body === "string" ? body : JSON.stringify(body),
            headers: { "content-type": "application/json" },
        }),
        { params: { slug: SLUG, dataFileId, crystalKey } }
    );

const vote = async (userId: string, crystalKey: string, value: string) => {
    loginAs(userId);
    return put(crystalKey, { value });
};

beforeEach(() => {
    holder.db = createFakeDb();
    authMock.mockReset();
    loginAs("user-1");
    requireReadMock.mockReset().mockResolvedValue(undefined);
    requireWriteMock.mockReset().mockResolvedValue(undefined);
});

describe("quality-vote routes: access", () => {
    it("401 without a session", async () => {
        authMock.mockResolvedValue(null);
        expect((await get()).status).toBe(401);
        expect((await put("a", { value: "high" })).status).toBe(401);
    });

    it("404 for an unknown project or an image of another project", async () => {
        const project = await get(IMAGE, "nope");
        expect(project.status).toBe(404);
        expect(await project.json()).toMatchObject({ code: "PROJECT_NOT_FOUND" });

        const image = await get("image-other");
        expect(image.status).toBe(404);
        expect(await image.json()).toMatchObject({ code: "IMAGE_NOT_FOUND" });
        expect((await put("a", { value: "high" }, "image-other")).status).toBe(404);
    });

    it("403 without the permission: task:read to see, task:write to vote", async () => {
        requireReadMock.mockRejectedValueOnce(new PermissionDeniedError("no"));
        expect((await get()).status).toBe(403);
        expect(requireReadMock).toHaveBeenCalledWith(PROJECT, "task");

        requireWriteMock.mockRejectedValueOnce(new PermissionDeniedError("no"));
        expect((await put("a", { value: "high" })).status).toBe(403);
        expect(requireWriteMock).toHaveBeenCalledWith(PROJECT, "task");
        expect(holder.db.votes).toEqual([]);
    });

    it("403 for someone who is not a member of the project", async () => {
        loginAs("stranger");
        expect((await get()).status).toBe(403);
    });
});

describe("GET quality-votes", () => {
    it("lists only the crystals that can be voted on, in save order", async () => {
        const body = await (await get()).json();
        expect(body.canVote).toBe(true);
        expect(body.crystals).toEqual([
            { crystalKey: "a", myVote: null, hasVoted: false, total: 0, tally: null },
            { crystalKey: "b", myVote: null, hasVoted: false, total: 0, tally: null },
        ]);
    });

    it("before voting a USER sees only the number of votes; after voting, the counts", async () => {
        await vote("user-1", "a", "high");

        loginAs("user-2");
        const before = (await (await get()).json()).crystals[0];
        expect(before).toEqual({ crystalKey: "a", myVote: null, hasVoted: false, total: 1, tally: null });

        await vote("user-2", "a", "low");
        const after = (await (await get()).json()).crystals;
        expect(after[0]).toEqual({
            crystalKey: "a",
            myVote: "low",
            hasVoted: true,
            total: 2,
            tally: { low: 1, medium: 0, high: 1, total: 2, final: "undecided" },
        });
        // Voting on A does not open B.
        expect(after[1].tally).toBeNull();
    });

    it("an ADMIN sees the counts without voting, and cannot vote", async () => {
        await vote("user-1", "a", "high");

        loginAs("admin-1");
        const body = await (await get()).json();
        expect(body.canVote).toBe(false);
        expect(body.crystals[0]).toMatchObject({
            hasVoted: false,
            total: 1,
            tally: { high: 1, final: "high" },
        });
    });
});

describe("PUT quality-votes/[crystalKey]", () => {
    it("three experts: high, low (undecided), low (final low)", async () => {
        const first = await vote("user-1", "a", "high");
        expect(first.status).toBe(200);
        expect((await first.json()).crystal.tally).toMatchObject({ total: 1, final: "high" });

        const second = await (await vote("user-2", "a", "low")).json();
        expect(second.crystal.tally).toMatchObject({ total: 2, final: "undecided" });

        const third = await (await vote("user-3", "a", "low")).json();
        expect(third.crystal).toEqual({
            crystalKey: "a",
            myVote: "low",
            hasVoted: true,
            total: 3,
            tally: { low: 2, medium: 0, high: 1, total: 3, final: "low" },
        });
    });

    it("changing a vote does not add a second one", async () => {
        await vote("user-1", "a", "high");
        const changed = await (await vote("user-1", "a", "medium")).json();

        expect(holder.db.votes).toHaveLength(1);
        expect(changed.crystal).toMatchObject({ myVote: "medium", total: 1 });
    });

    it("403 NOT_A_VOTER for an ADMIN", async () => {
        const res = await vote("admin-1", "a", "high");
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ code: "NOT_A_VOTER" });
        expect(holder.db.votes).toEqual([]);
    });

    it("404 for an irregular crystal, a sub-category, and an unknown key", async () => {
        for (const key of ["c", "s", "nope"]) {
            const res = await put(key, { value: "high" });
            expect(res.status).toBe(404);
            expect(await res.json()).toMatchObject({ code: "CRYSTAL_NOT_VOTABLE" });
        }
        expect(holder.db.votes).toEqual([]);
    });

    it("400 for a value that is not a quality or a body that is not JSON", async () => {
        expect((await put("a", { value: "excellent" })).status).toBe(400);
        expect((await put("a", {})).status).toBe(400);
        expect((await put("a", "not json")).status).toBe(400);
        expect(holder.db.votes).toEqual([]);
    });
});