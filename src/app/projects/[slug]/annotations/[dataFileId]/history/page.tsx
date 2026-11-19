import prisma from "@/lib/prisma";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/server/auth";
// Same permission as the Annotations page: a denied project:read becomes null -> notFound().
import { fetchProject } from "@/services/projects";
import {
  buildSnapshot,
  loadUserAnnotationRows,
  type AnnotationSnapshot,
} from "@/lib/annotation-snapshot";
import { BackButton } from "@/app/_components/common/back-button";
import { Button } from "@/app/_components/ui/button";
import type { HistoryVersion } from "@/app/_components/annotations/history/types";
import { HistoryList } from "@/app/_components/annotations/history/history-list";
import { VersionView } from "@/app/_components/annotations/history/version-view";
import { VersionSteps } from "@/app/_components/annotations/history/version-steps";
import { VersionCompare } from "@/app/_components/annotations/history/version-compare";
import { fetchLegendClasses } from "@/lib/class-legend";
import { groupResetVotes } from "@/lib/quality-votes";


async function fetchDataFile(projectId: string, dataFileId: string) {
  return prisma.dataFile.findFirst({
    where: { id: dataFileId, source: { projectId }, archivedAt: null },
    select: { id: true, name: true },
  });
}

// The current version, described like recordRevision describes a replaced one:
// from the session when there is one, otherwise from the newest USER annotation.
async function fetchCurrentVersion(dataFileId: string) {
  const [rows, session] = await Promise.all([
    loadUserAnnotationRows(prisma, dataFileId),
    prisma.annotationSession.findUnique({
      where: { dataFileId },
      select: { trace: true, workflowVersion: true, userId: true, updatedAt: true },
    }),
  ]);
  if (rows.length === 0 && !session) {
    return null;
  }
  const newest = rows.reduce<(typeof rows)[number] | null>(
    (latest, row) => (!latest || row.createdAt > latest.createdAt ? row : latest),
    null
  );
  return {
    snapshot: buildSnapshot(rows),
    trace: session?.trace ?? null,
    workflowVersion: session?.workflowVersion ?? null,
    userId: session?.userId ?? newest?.userId ?? null,
    savedAt: session?.updatedAt ?? newest?.createdAt ?? null,
  };
}

async function fetchRevisions(dataFileId: string) {
  return prisma.annotationRevision.findMany({
    where: { dataFileId },
    orderBy: { revision: "desc" },
    select: {
      revision: true,
      userId: true,
      savedAt: true,
      workflowVersion: true,
      trace: true,
      annotations: true,
    },
  });
}
// The project's current workflow, to replay a version's trace on it.
async function fetchWorkflowConfig(projectId: string): Promise<string | null> {
  const config = await prisma.configuration.findUnique({
    where: { projectId_type: { projectId, type: "annotation_workflow" } },
  });
  return (config?.settings as { workflow?: string })?.workflow || null;
}
// AnnotationRevision has a userId but no relation to User: one query for all names.
async function fetchUserNames(ids: (string | null)[]) {
  const unique = Array.from(new Set(ids.filter((id): id is string => id !== null)));
  if (unique.length === 0) {
    return new Map<string, string>();
  }
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true, email: true },
  });
  return new Map(users.map((u) => [u.id, u.name || u.email || ""]));
}

export default async function AnnotationHistoryPage({
  params,
  searchParams,
}: {
  params: { slug: string; dataFileId: string };
  searchParams: { view?: string; compare?: string };
}) {
  const { slug, dataFileId } = params;

  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  const project = await fetchProject({ slug });
  if (!project) {
    return notFound();
  }
  const dataFile = await fetchDataFile(project.id, dataFileId);
  if (!dataFile) {
    return notFound();
  }

  const [current, revisions, resetVoteRows] = await Promise.all([
    fetchCurrentVersion(dataFile.id),
    fetchRevisions(dataFile.id),
    // Votes reset by an edit (F1-09): active is NULL once reset, never false.
    prisma.qualityVote.findMany({
      where: { dataFileId: dataFile.id, active: null, resetInRevision: { not: null } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { crystalKey: true, value: true, resetInRevision: true },
    }),
  ]);
  const resetVotesByRevision = groupResetVotes(resetVoteRows);
  const names = await fetchUserNames([current?.userId ?? null, ...revisions.map((r) => r.userId)]);
  const nameOf = (id: string | null) => (id ? names.get(id) || null : null);

  // Newest first: the current version on top, then the revisions.
  const versions: HistoryVersion[] = [
    ...(current
      ? [
          {
            revision: null,
            userName: nameOf(current.userId),
            savedAt: current.savedAt?.toISOString() ?? null,
            workflowVersion: current.workflowVersion,
            trace: current.trace,
            snapshot: current.snapshot,
          },
        ]
      : []),
    ...revisions.map((r) => ({
      revision: r.revision,
      userName: nameOf(r.userId),
      savedAt: r.savedAt.toISOString(),
      workflowVersion: r.workflowVersion,
      trace: r.trace,
      snapshot: r.annotations as unknown as AnnotationSnapshot,
      resetVotes: resetVotesByRevision.get(r.revision) ?? [],
    })),
  ];
  // Colours and translated labels for the version view.
  const legendClasses = await fetchLegendClasses(project.id);
  const workflowYaml = await fetchWorkflowConfig(project.id);
  // Same numbering as the list: revisions from 1, the current version after the newest.
  const currentNumber = Math.max(0, ...revisions.map((r) => r.revision)) + 1;
  const numberOf = (v: HistoryVersion) => v.revision ?? currentNumber;
  const urlKey = (v: HistoryVersion) => (v.revision === null ? "current" : String(v.revision));

  // ?view=current or ?view=3; an unknown value shows nothing.
  const viewed = searchParams.view
    ? versions.find((v) => urlKey(v) === searchParams.view) ?? null
    : null;

  // ?compare=3: a revision against the current version. Comparing the current version
  // with itself is not offered, and an image with no current version has nothing to compare to.
  const currentVersion = versions.find((v) => v.revision === null) ?? null;
  const compared = searchParams.compare
    ? versions.find((v) => v.revision !== null && urlKey(v) === searchParams.compare) ?? null
    : null;
  const t = await getTranslations("Annotations.history");

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-start gap-4">
        <BackButton fallbackHref={`/projects/${slug}/annotations`} label={t("back")} />
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-gray-600 dark:text-gray-400">{dataFile.name}</p>
        </div>
        <div className="ml-auto">
          <Link href={`/projects/${slug}/annotations/${dataFile.id}`}>
            <Button size="sm" variant="outline">{t("openAnnotator")}</Button>
          </Link>
        </div>
      </div>
      {viewed && (
        <VersionView
          imageUrl={`/api/files/${dataFile.id}`}
          version={viewed}
          versionNumber={numberOf(viewed)}
          classes={legendClasses}
        >
          <VersionSteps
            key={urlKey(viewed)}
            version={viewed}
            workflowYaml={workflowYaml}
            projectId={project.id}
            slug={slug}
            imageUrl={`/api/files/${dataFile.id}`}
            classes={legendClasses}
          />
        </VersionView>
      )}
      {compared && currentVersion && (
        <VersionCompare
          imageUrl={`/api/files/${dataFile.id}`}
          before={compared}
          after={currentVersion}
          beforeNumber={numberOf(compared)}
          afterNumber={currentNumber}
          classes={legendClasses}
        />
      )}
      <p className="text-sm text-gray-700 dark:text-gray-300">
        {t("versionCount", { count: versions.length })}
      </p>
      <HistoryList slug={slug} dataFileId={dataFile.id} versions={versions} />
    </div>
  );
}