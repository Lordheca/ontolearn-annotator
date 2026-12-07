// @vitest-environment node
// PUT /api/v1/projects/[projectId]/active-model (TICKET-F1-23): the inference worker
// reports the model version it is running; the Dashboard shows that model.
import { describe, it, expect, vi, beforeEach } from "vitest";

const allowMock = vi.hoisted(() => vi.fn());
const updateManyMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ default: { project: { updateMany: updateManyMock } } }));
vi.mock("@/lib/abac-client", () => {
    class AbacUnreachableError extends Error {}
    return { AbacUnreachableError, checkPermissionForApiKey: allowMock };
});

import { PUT } from "../route";

function put(body: unknown, projectId = "project-1") {
    return PUT(
        new Request("http://localhost/api", {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: typeof body === "string" ? body : JSON.stringify(body),
        }),
        { params: { projectId } }
    );
}

beforeEach(() => {
    allowMock.mockReset().mockResolvedValue(true);
    updateManyMock.mockReset().mockResolvedValue({ count: 1 });
});

describe("PUT /api/v1/projects/[projectId]/active-model", () => {
    it("stores the version and when it was reported", async () => {
        const res = await put({ modelVersion: "dinov3-vitl16-224x336-ft1" });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ modelVersion: "dinov3-vitl16-224x336-ft1" });
        const arg = updateManyMock.mock.calls[0][0];
        expect(arg.where).toEqual({ id: "project-1" });
        expect(arg.data.activeModelVersion).toBe("dinov3-vitl16-224x336-ft1");
        expect(arg.data.activeModelSeenAt).toBeInstanceOf(Date);
    });

    it("checks data:write with the project's API key", async () => {
        await put({ modelVersion: "v1" });
        expect(allowMock).toHaveBeenCalledWith(expect.any(Request), "project-1", "data:write");
    });

    it("answers 401 for a refused key and writes nothing", async () => {
        allowMock.mockResolvedValueOnce(false);
        expect((await put({ modelVersion: "v1" })).status).toBe(401);
        expect(updateManyMock).not.toHaveBeenCalled();
    });

    it("answers 400 for a missing, blank or too long version, or a body that is not JSON", async () => {
        for (const body of [{}, { modelVersion: "" }, { modelVersion: "   " }, { modelVersion: "x".repeat(51) }, "not json"]) {
            expect((await put(body)).status).toBe(400);
        }
        expect(updateManyMock).not.toHaveBeenCalled();
    });

    it("answers 404 when the project does not exist", async () => {
        updateManyMock.mockResolvedValueOnce({ count: 0 });
        expect((await put({ modelVersion: "v1" })).status).toBe(404);
    });
});
