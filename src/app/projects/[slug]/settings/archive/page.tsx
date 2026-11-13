import prisma from "@/lib/prisma";
import { checkPermission } from "@/lib/abac-client";
import { fetchProject } from "@/services/projects";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ArchiveClient, type ArchivedImage } from "./archive-client";

type Props = {
  params: {
    slug: string;
  };
};

/**
 * Archived images of the project, for admins (data:restore): restore them or delete
 * them for good. Archived images are hidden everywhere else.
 */
export default async function ArchivePage({ params }: Props) {
  const t = await getTranslations("Project.Settings");
  const project = await fetchProject({ slug: params.slug });

  if (!project) {
    notFound();
  }

  if (!(await checkPermission(project.id, "data:restore"))) {
    return <div>{t("noAccess", { settings: t("archive") })}</div>;
  }

  const rows = await prisma.dataFile.findMany({
    where: { source: { projectId: project.id }, archivedAt: { not: null } },
    orderBy: { archivedAt: "desc" },
    select: {
      id: true,
      name: true,
      archivedAt: true,
      archivedBy: { select: { name: true, email: true } },
      source: { select: { uploadedBy: { select: { name: true, email: true } } } },
      _count: { select: { annotations: { where: { author: "USER" } } } },
    },
  });

  // Plain values only: dates as strings, people as one display name.
  const images: ArchivedImage[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    archivedAt: row.archivedAt!.toISOString(),
    archivedBy: row.archivedBy ? row.archivedBy.name ?? row.archivedBy.email : null,
    uploadedBy: row.source.uploadedBy ? row.source.uploadedBy.name ?? row.source.uploadedBy.email : null,
    userAnnotationCount: row._count.annotations,
  }));

  return <ArchiveClient projectId={project.id} images={images} />;
}