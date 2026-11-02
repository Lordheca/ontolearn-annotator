
import { Suspense } from "react";
import HeaderMenu from "@/app/_components/header/header-menu";
import { GettingStarted } from "@/app/_components/projects/getting-started";
import { checkPermission } from "@/lib/abac-client";
import { canAnnotate, getSetupStatus, setupInclude } from "@/lib/project-setup";
import { fetchProject } from "@/services/projects";
import { notFound } from "next/navigation";

export default async function Layout({
    children,
    params
}: {
    children: React.ReactNode,
    params: {
        slug: string
    }
}) {
    const project = await fetchProject({
        slug: params.slug,
        args: { include: setupInclude },
    });
    if (!project) {
        notFound();
    }

    const status = getSetupStatus(project);
    const canEditSettings = await checkPermission(project.id, "settings:write");

    return (
        <div className="flex min-h-screen w-full flex-col">
            <HeaderMenu
                project={project}
                annotationsEnabled={canAnnotate(status)}
                gettingStarted={{ slug: params.slug, status, canEditSettings }}
            />
            <main className="flex min-h-[calc(100vh_-_theme(spacing.16))] flex-1 flex-col gap-4 bg-muted/40 p-4 md:gap-8 md:p-10">
                {/* useSearchParams needs a Suspense boundary in the App Router. */}
                <Suspense fallback={null}>
                    <GettingStarted slug={params.slug} status={status} canEditSettings={canEditSettings} />
                </Suspense>
                {children}
            </main>
        </div>
    )
}
