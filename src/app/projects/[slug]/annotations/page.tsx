import prisma from "@/lib/prisma";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { AnnotationsTableClient } from "@/app/_components/annotations/annotations-table-client";
// Goes through the service so a denied project:read becomes null -> notFound(), instead
// of the unguarded lookup this page used to do.
import { fetchProject } from "@/services/projects";
import { canAnnotate, getSetupStatus, setupInclude } from "@/lib/project-setup";
import { currentCategories, summarizeCategories, summarizeFinalCategories } from "@/lib/annotations";
import { fetchLegendClasses } from "@/lib/class-legend";
import type { StyledClass } from "@/lib/annotation-style";
import { DataFileDestination } from "@prisma/client";
import { annotatorIds, withUserNames } from "@/lib/annotator-names";
import { fetchUserNames } from "@/services/user";
import { auth } from "@/server/auth";
import { loadImageQualities } from "@/lib/quality-vote-store";

async function fetchDataFiles(projectId: string) {
  // Only the fields the table, the category summaries and the preview read.
  // `include` loaded every column of every row, most of it never shown.
  return prisma.dataFile.findMany({
    where: {
      source: {
        projectId,
      },
      type: { in: ["IMAGE", "DEEP_ZOOM_IMAGE"] },
      archivedAt: null,
    },
    select: {
      id: true,
      name: true,
      type: true,
      createdAt: true,
      annotations: {
        select: {
          id: true,
          author: true,
          userId: true,
          confidence: true,
          quality: true,
          createdAt: true,
          parentAnnotationId: true,
          modelVersion: true,
          areaOfInterest: { select: { id: true, area: true } },
          annotationTypes: {
            select: {
              rank: true,
              confidence: true,
              classType: { select: { id: true, code: true, name: true, translations: true } },
            },
          },
        },
      },
      _count: { select: { annotationRevisions: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}


export default async function AnnotationsPage({ params }: { params: { slug: string } }) {
  const { slug } = params;
  const project = await fetchProject({ slug, args: { include: setupInclude } });  if (!project) {
    return notFound();
  }
  const projectId = project.id;

  const [allDataFiles, legendClasses] = await Promise.all([
    fetchDataFiles(projectId),
    fetchLegendClasses(projectId),
  ]);

  if (!allDataFiles) return notFound();

  // Final quality column (F1-09): an ADMIN sees every result, a USER only those of the
  // crystals they voted on (decision 13). Without a session or membership, only counts.
  const session = await auth();
  const viewerId = session?.user?.id ?? null;
  const member = viewerId
    ? await prisma.projectMember.findFirst({
        where: { projectId, userId: viewerId },
        select: { role: true },
      })
    : null;
  const qualities = await loadImageQualities(
    prisma,
    allDataFiles.map((dataFile) => dataFile.id),
    { userId: viewerId ?? "", seesAll: member?.role === "ADMIN" },
  );

  // The table's counts, status, authors and previews mean "annotated by a person".
  // Expert and ML annotations are loaded too (the category columns will read them),
  // but are kept out of what the existing table logic sees.
  const names = await fetchUserNames(
    annotatorIds(allDataFiles.flatMap((dataFile) => dataFile.annotations.filter((a) => a.author === "USER"))),
  );
  const dataFiles = allDataFiles.map((dataFile) => {
    const userAnnotations = withUserNames(
      dataFile.annotations.filter((annotations) => annotations.author === "USER"),
      names,
    );
    const categories = summarizeCategories(dataFile.annotations);
    return {
      ...dataFile,
      annotations: userAnnotations,
      categories,
      // The annotator's categories, or the category given at upload (F1-22).
      currentCategories: currentCategories(summarizeFinalCategories(userAnnotations), categories),
      revisionCount: dataFile._count.annotationRevisions,
      qualities: qualities.get(dataFile.id) ?? { crystals: [], hasUndecided: false },
    };
  });

  return (
    <AnnotationsPageContent
      slug={slug}
      dataFiles={dataFiles}
      projectName={project.name}
      classes={legendClasses}
      ready={canAnnotate(getSetupStatus(project))}
    />
  );
}

function AnnotationsPageContent({ slug, dataFiles, projectName, classes, ready }: { slug: string; dataFiles: any; projectName: string; classes: StyledClass[]; ready: boolean }) {  const t = useTranslations("Annotations");

  return (
    <div className="p-8 space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">{t("title")}</h1>
        <p className="text-gray-600 dark:text-gray-400 mt-1">{t("subtitle", { projectName })}</p>
      </div>

      {!ready && (
        <div
          role="status"
          className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          <p className="font-medium">{t("notReady.title")}</p>
          <p>{t("notReady.description")}</p>
        </div>
      )}

      <AnnotationsTableClient slug={slug} dataFiles={dataFiles} classes={classes} />
    </div>
  );
}
