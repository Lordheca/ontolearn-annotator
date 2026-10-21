import prisma from "@/lib/prisma";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { AnnotationsTableClient } from "@/app/_components/annotations/annotations-table-client";
// Goes through the service so a denied project:read becomes null -> notFound(), instead
// of the unguarded lookup this page used to do.
import { fetchProject } from "@/services/projects";
import { summarizeCategories, summarizeFinalCategories } from "@/lib/annotations";
import { fetchLegendClasses } from "@/lib/class-legend";
import type { StyledClass } from "@/lib/annotation-style";
import { DataFileDestination } from "@prisma/client";

async function fetchDataFiles(projectId: string) {
  // Only the fields the table, the category summaries and the preview read.
  // `include` loaded every column of every row, most of it never shown.
  return prisma.dataFile.findMany({
    where: {
      source: {
        projectId,
      },
      type: { in: ["IMAGE", "DEEP_ZOOM_IMAGE"] },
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
              classType: { select: { id: true, code: true, name: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}


export default async function AnnotationsPage({ params }: { params: { slug: string } }) {
  const { slug } = params;
  const project = await fetchProject({ slug });
  if (!project) {
    return notFound();
  }
  const projectId = project.id;

  const t0 = Date.now();
  const allDataFiles = await fetchDataFiles(projectId);
  console.log(`[perf] query: ${Date.now() - t0} ms, ${allDataFiles.length} files`);  const legendClasses = await fetchLegendClasses(projectId);

  if (!allDataFiles) return notFound();

  // The table's counts, status, authors and previews mean "annotated by a person".
  // Expert and ML annotations are loaded too (the category columns will read them),
  // but are kept out of what the existing table logic sees.
  const dataFiles = allDataFiles.map((dataFile) => {
    const userAnnotations = dataFile.annotations.filter((annotations) => annotations.author === "USER");
    return {
      ...dataFile,
      annotations: userAnnotations,
      categories: summarizeCategories(dataFile.annotations),
      finalCategories: summarizeFinalCategories(userAnnotations),
    };
  });

  console.log(`[perf] total so far: ${Date.now() - t0} ms, payload: ${Math.round(JSON.stringify(dataFiles).length / 1024)} KB`);
  return (
    <AnnotationsPageContent slug={slug} dataFiles={dataFiles} projectName={project.name} classes={legendClasses} />
  );
}

function AnnotationsPageContent({ slug, dataFiles, projectName, classes }: { slug: string; dataFiles: any; projectName: string; classes: StyledClass[] }) {
  const t = useTranslations("Annotations");

  return (
    <div className="p-8 space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-gray-100">{t("title")}</h1>
        <p className="text-gray-600 dark:text-gray-400 mt-1">{t("subtitle", { projectName })}</p>
      </div>

      <AnnotationsTableClient slug={slug} dataFiles={dataFiles} classes={classes} />
    </div>
  );
}
