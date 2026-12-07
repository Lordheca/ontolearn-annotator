import { z } from "zod";
import prisma from "@/lib/prisma";
import { checkPermissionForApiKey } from "@/lib/abac-client";
import { checkAccessOrRespond } from "@/lib/abac-route-guard";

type Props = {
    params: {
        projectId: string;
    };
};

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
    });
}

// Same 50-character limit as the modelVersion stored with every prediction.
const activeModelBodySchema = z.object({ modelVersion: z.string().trim().min(1).max(50) });

/**
 * PUT /api/v1/projects/[projectId]/active-model
 * The inference worker reports the model version it is running (F1-23): once when it
 * starts and again on every poll, so activeModelSeenAt shows when it was last alive.
 * The Dashboard shows this model instead of guessing it from the newest prediction,
 * which goes stale when the worker switches back to a model that already classified
 * every image.
 *
 * Authenticated with the project API key (data:write), like the predictions route.
 */
export async function PUT(request: Request, { params }: Props) {
    const denied = await checkAccessOrRespond(() =>
        checkPermissionForApiKey(request, params.projectId, "data:write")
    );
    if (denied) return denied;

    let raw: unknown;
    try {
        raw = await request.json();
    } catch {
        return json({ error: "Expected a JSON body" }, 400);
    }

    const parsed = activeModelBodySchema.safeParse(raw);
    if (!parsed.success) {
        return json(
            {
                error: "Invalid body",
                issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
            },
            400
        );
    }

    const { count } = await prisma.project.updateMany({
        where: { id: params.projectId },
        data: { activeModelVersion: parsed.data.modelVersion, activeModelSeenAt: new Date() },
    });
    if (count === 0) {
        return json({ error: "Project not found" }, 404);
    }
    return json({ modelVersion: parsed.data.modelVersion });
}
