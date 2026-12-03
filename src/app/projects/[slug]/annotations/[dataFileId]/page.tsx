import prisma from "@/lib/prisma";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { WorkflowAnnotator } from "@/app/_components/workflow/workflow-annotator";
import { auth } from "@/server/auth";
// Goes through the service so a denied project:read becomes null -> notFound().
import { fetchProject } from "@/services/projects";
import { canAnnotate, getSetupStatus, setupInclude } from "@/lib/project-setup";
import { summarizeCategories, toImageClasses } from "@/lib/annotations";
import { SuggestionsPanel } from "@/app/_components/annotations/suggestions-panel";
import { QualityPanel } from "@/app/_components/annotations/quality-panel";
import { panelCrystals } from "@/lib/quality-panel";
import { eventsFromTrace } from "@/lib/workflow-engine/event-log";
import { buildAoiPreviews } from "@/lib/aoi-preview";
import { annotatorIds, annotatorsOf, withUserNames } from "@/lib/annotator-names";
import { fetchUserNames } from "@/services/user";
import { fetchLegendClasses } from "@/lib/class-legend";
import { sortByPosition } from "@/lib/class-types-order";
import { LegacyAnnotation } from "@/app/_components/annotations/legacy-annotation";
import { getFormatter, getTranslations } from "next-intl/server";
import { BackButton } from "@/app/_components/common/back-button";
import { ArchiveImageButton } from "@/app/_components/annotations/archive-image-button";
import { checkPermission } from "@/lib/abac-client";

async function fetchDataFile(projectId: string, dataFileId: string) {
  return prisma.dataFile.findFirst({
    where: {
      id: dataFileId,
      source: { projectId },
      archivedAt: null,
    },
  });
}

// Only annotations made by a person count as "already annotated". Expert categories
// and ML suggestions are also Annotation rows on the same image, and must not hide
// the Annotator.
async function fetchAnnotations(projectId: string, dataFileId: string) {
  return prisma.annotation.findMany({
    where: {
      dataFileId,
      author: "USER",
      dataFile: { source: { projectId } },
    },
    // Regions and classes, for the read-only view of an image annotated before ticket 7c.
    include: {
      areaOfInterest: true,
      annotationTypes: { include: { classType: true }, orderBy: { rank: "asc" } },
    },
  });
}

async function fetchSuggestions(projectId: string, dataFileId: string) {
  return prisma.annotation.findMany({
    where: {
      dataFileId,
      author: { in: ["EXPERT", "ML"] },
      dataFile: { source: { projectId } }
    },
    include: {
      annotationTypes: {
        include: { classType: true },
        orderBy: { rank: "asc" },
      },
    },
  });
}

// The project's active labels for the expert-suggestion dropdown (F1-21): exactly the
// labels the route accepts, in the legend's order.
async function fetchActiveClassOptions(projectId: string) {
  const classTypes = await prisma.classType.findMany({
    where: { projectId, status: "ACTIVE" },
    select: { id: true, name: true, code: true, position: true, translations: true },
    orderBy: { createdAt: "desc" },
  });
  return sortByPosition(classTypes).map(({ id, name, code, translations }) => ({
    id,
    name,
    code: code ?? null,
    translations,
  }));
}

// The annotator's saved work on the image (ticket 7c), with the name of who saved it.
// The data file was already checked to belong to the project.
async function fetchAnnotationSession(dataFileId: string) {
  const session = await prisma.annotationSession.findUnique({
    where: { dataFileId },
    select: { trace: true, workflowId: true, workflowVersion: true, userId: true, updatedAt: true },
  });
  if (!session) {
    return null;
  }
  const savedBy = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { name: true, email: true },
  });
  return { ...session, savedByName: savedBy?.name || savedBy?.email || null };
}

async function fetchWorkflowConfig(projectId: string): Promise<string | null> {
  const config = await prisma.configuration.findUnique({
    where: {
      projectId_type: {
        projectId,
        type: "annotation_workflow",
      },
    },
  });

  return (config?.settings as { workflow?: string })?.workflow || null;
}

export default async function AnnotateDataFilePage({ params }: { params: { slug: string; dataFileId: string } }) {
  const { slug, dataFileId } = params;

  // Check authentication
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  const project = await fetchProject({ slug, args: { include: setupInclude } });
  if (!project) {
    return notFound();
  }
  // Getting started: no active classes or no workflow YAML means the Annotator would open
  // with an empty class list. The annotations page explains what is missing.
  if (!canAnnotate(getSetupStatus(project))) {
    redirect(`/projects/${slug}/annotations`);
  }
  const dataFile = await fetchDataFile(project.id, dataFileId);
  const annotations = await fetchAnnotations(project.id, dataFileId);

  if (!dataFile || !dataFile.filePath) {
    return notFound();
  }
  
  // Any member may archive (data:archive); checked again by the action.
  const canArchive = await checkPermission(project.id, "data:archive");

  const categories = summarizeCategories(await fetchSuggestions(project.id, dataFileId));
  // Expert suggestion after upload (F1-21): a USER of the project, on an image without one.
  // The route checks the same again; this only decides what the panel shows.
  const member = await prisma.projectMember.findFirst({
    where: { projectId: project.id, userId: session.user.id },
    select: { role: true },
  });
  const addExpert =
    member?.role === "USER" && !categories.expert
      ? { slug, dataFileId: dataFile.id, classTypes: await fetchActiveClassOptions(project.id) }
      : null;
  const legendClasses = await fetchLegendClasses(project.id);
  // The regular crystals of the image, for the quality votes (F1-09).
  const quality = panelCrystals(annotations, legendClasses);
  const annotationSession = await fetchAnnotationSession(dataFile.id);
  // Past versions of the image (F1-07), for the History link (F1-08).
  const revisionCount = await prisma.annotationRevision.count({ where: { dataFileId: dataFile.id } });
  const savedEvents = annotationSession ? eventsFromTrace(annotationSession.trace) : null;

  // An image with a saved session reopens in the Annotator. One annotated before ticket 7c
  // has USER annotations but no session to replay: it is shown read-only and can be
  // annotated again from the start (decision 4).
  const isLegacyAnnotation = annotations.length > 0 && !savedEvents;
  // Names only for the read-only view; an image with a session does not show them.
  const namedAnnotations = isLegacyAnnotation
    ? withUserNames(annotations, await fetchUserNames(annotatorIds(annotations)))
    : [];
  const lastAnnotated = annotations.reduce<Date | null>(
    (latest, a) => (!latest || a.createdAt > latest ? a.createdAt : latest),
    null
  );

  // Fetch workflow configuration from database
  const workflowYaml = await fetchWorkflowConfig(project.id);

  // Use authenticated user's ID
  const userId = session.user.id;

  const t = await getTranslations("Workflow.editing");
  const tPage = await getTranslations("Workflow.page");
  const format = await getFormatter();

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-start gap-4">
        <BackButton fallbackHref={`/projects/${slug}/annotations`} label={tPage("back")} />
        <div>
          <h1 className="text-2xl font-bold">{tPage("title")}</h1>
          <p className="text-gray-600">{dataFile.name}</p>
        </div>
        {canArchive && (
          <div className="ml-auto">
            <ArchiveImageButton
              projectId={project.id}
              projectSlug={slug}
              dataFileId={dataFile.id}
              name={dataFile.name}
            />
          </div>
        )}
      </div>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="lg:w-72 lg:shrink-0 space-y-6">
          <SuggestionsPanel categories={categories} addExpert={addExpert} />
          <QualityPanel
            slug={slug}
            dataFileId={dataFile.id}
            crystals={quality.crystals}
            needsSave={quality.needsSave}
          />
        </div>

        <div className="flex-1 min-w-0">
          {isLegacyAnnotation ? (
            <LegacyAnnotation
              imageUrl={`/api/files/${dataFile.id}`}
              title={dataFile.name}
              aois={buildAoiPreviews(namedAnnotations)}
              annotationCount={annotations.length}
              annotators={annotatorsOf(namedAnnotations)}
              lastAnnotated={lastAnnotated}
              classes={legendClasses}
            >
              {/* Starts empty; its first save replaces the old USER annotations (no session to check). */}
              <WorkflowAnnotator
                projectId={project.id}
                projectSlug={slug}
                dataFileId={dataFileId}
                userId={userId}
                imageUrl={`/api/files/${dataFile.id}`}
                workflowYaml={workflowYaml || undefined}
                imageClasses={toImageClasses(categories)}
                classes={legendClasses}
              />
            </LegacyAnnotation>
          ) : (
            <>
              {annotationSession && savedEvents && (
                <div className="mb-4 p-3 bg-blue-50 border-l-4 border-blue-400 text-sm text-blue-900 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {(() => {
                      const date = format.dateTime(annotationSession.updatedAt, { dateStyle: "medium", timeStyle: "short" });
                      return annotationSession.savedByName
                        ? t("savedSession", { date, name: annotationSession.savedByName })
                        : t("savedSessionNoName", { date });
                    })()}
                  </span>
                  {revisionCount > 0 && (
                    <Link
                      href={`/projects/${slug}/annotations/${dataFile.id}/history`}
                      className="font-medium underline"
                    >
                      {t("history", { count: revisionCount })}
                    </Link>
                  )}
                </div>
              )}
              <WorkflowAnnotator
                projectId={project.id}
                projectSlug={slug}
                dataFileId={dataFileId}
                userId={userId}
                imageUrl={`/api/files/${dataFile.id}`}
                workflowYaml={workflowYaml || undefined}
                imageClasses={toImageClasses(categories)}
                classes={legendClasses}
                initialEvents={savedEvents ?? undefined}
                sessionUpdatedAt={annotationSession && savedEvents ?
                  annotationSession.updatedAt.toISOString() : null}
                savedWorkflowVersion={annotationSession?.workflowVersion ?? null}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}