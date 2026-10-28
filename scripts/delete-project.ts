import { existsSync, unlinkSync } from "fs";
import path from "path";
import prisma from "../src/lib/prisma";
import { deleteObject } from "../src/lib/storage";

// Dev/test cleanup utility -- NOT wired into any app code path.
// Deletes one project and everything that belongs only to it: sources, data
// files, annotations (USER, EXPERT and ML) with their regions, class types,
// questions, playground tasks, API keys, members, and the project's files in
// object storage (images, uploaded zips, playground inputs, icon).
// Shared rows are left untouched: Category, User and Expert.
//
// Safe by default: without --confirm, it only prints what it *would* delete.
// Re-run with --confirm once you've checked the project name and the counts.
//
// The database rows are deleted first, in one transaction; the stored files
// only afterwards. If the transaction fails, nothing at all is deleted. If a
// file cannot be deleted, its key is printed: it is an orphan object in the
// bucket, with no row pointing at it.
//
// Usage:
//   npx tsx scripts/delete-project.ts                        (lists the projects)
//   npx tsx scripts/delete-project.ts <projectId>            (dry run)
//   npx tsx scripts/delete-project.ts <projectId> --confirm  (actually deletes)

const STORAGE_CONCURRENCY = 10;
const ID_CHUNK = 1000;

async function listProjects() {
  const projects = await prisma.project.findMany({
    select: {
      id: true,
      name: true,
      slug: true,
      _count: { select: { sources: true, classTypes: true, members: true } },
    },
    orderBy: { name: "asc" },
  });

  for (const project of projects) {
    const dataFiles = await prisma.dataFile.count({ where: { source: { projectId: project.id } } });
    console.log(
      `${project.id}  ${project.name} (${project.slug}): ` +
        `${project._count.sources} sources, ${dataFiles} data files, ` +
        `${project._count.classTypes} class types, ${project._count.members} members`
    );
  }
  console.log("\nUsage: npx tsx scripts/delete-project.ts <projectId> [--confirm]");
  console.log("Run WITHOUT --confirm first to see what would be deleted.");
}

/** A value with a leading "/" is a pre-storage path on local disk, not a bucket key. */
function isStorageKey(value: unknown): value is string {
  return typeof value === "string" && value !== "" && !value.startsWith("/");
}

async function main() {
  const projectId = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  const confirm = process.argv.includes("--confirm");

  if (!projectId) {
    await listProjects();
    return;
  }

  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) {
    console.error(`No project found with id ${projectId}`);
    process.exitCode = 1;
    return;
  }

  // Relation filters instead of id lists: a project can hold thousands of files.
  const inProjectFile = { source: { projectId } };
  const inProjectAnnotation = { dataFile: inProjectFile };
  const inProjectQuestion = { OR: [{ projectId }, { dataFile: inProjectFile }] };

  // ---- Stored files, collected before the rows that name them are gone ----
  const dataFiles = await prisma.dataFile.findMany({
    where: inProjectFile,
    select: { filePath: true, previewPath: true },
  });
  const fileFields = await prisma.sourceField.findMany({
    where: { source: { projectId }, field: { type: "FILE" } },
    select: { value: true },
  });
  const playgroundTasks = await prisma.playgroundTask.findMany({
    where: { projectId },
    select: { input: true },
  });

  const candidates: unknown[] = [
    ...dataFiles.flatMap((dataFile) => [dataFile.filePath, dataFile.previewPath]),
    ...fileFields.map((field) => field.value),
    ...playgroundTasks.map((task) => (task.input as { file?: unknown } | null)?.file),
    project.icon ? `icons/${project.icon}` : null,
  ];
  const storageKeys = Array.from(new Set(candidates.filter(isStorageKey)));
  const legacyPaths = candidates.filter(
    (value) => typeof value === "string" && value.startsWith("/")
  ).length;

  // ---- Regions: not linked to the project directly, only through annotations ----
  const areaIds = Array.from(
    new Set(
      (
        await prisma.annotation.findMany({
          where: { ...inProjectAnnotation, areaOfInterestId: { not: null } },
          select: { areaOfInterestId: true },
        })
      ).map((annotation) => annotation.areaOfInterestId as string)
    ),
  );

  const annotationsByAuthor = await prisma.annotation.groupBy({
    by: ["author"],
    where: inProjectAnnotation,
    _count: true,
  });

  const counts = {
    project: `${project.name} (${project.slug}, ${project.id})`,
    sources: await prisma.source.count({ where: { projectId } }),
    dataFiles: dataFiles.length,
    annotations: Object.fromEntries(annotationsByAuthor.map((row) => [row.author, row._count])),
    areasOfInterest: areaIds.length,
    classTypes: await prisma.classType.count({ where: { projectId } }),
    sourceTypes: await prisma.sourceType.count({ where: { projectId } }),
    questions: await prisma.question.count({ where: inProjectQuestion }),
    playgroundTasks: playgroundTasks.length,
    tasks: await prisma.task.count({ where: { projectId } }),
    apiKeys: await prisma.apiKey.count({ where: { projectId } }),
    members: await prisma.projectMember.count({ where: { projectId } }),
    statistics: await prisma.statistics.count({ where: { projectId } }),
    configurations: await prisma.configuration.count({ where: { projectId } }),
    storedFiles: storageKeys.length,
    legacyDiskPathsNotTouched: legacyPaths,
  };

  console.log("About to delete:");
  console.log(JSON.stringify(counts, null, 2));

  if (!confirm) {
    console.log("\nDry run only -- nothing was deleted.");
    console.log("If this is the right project, re-run with --confirm to actually delete it.");
    return;
  }

  // ---- 1. Database rows, children before parents ----
  await prisma.$transaction(
    async (tx) => {
      await tx.expertAssignment.deleteMany({ where: { question: inProjectQuestion } });
      // Sub-questions point at their parent: cut that link so the order of deletion does not matter.
      await tx.question.updateMany({ where: inProjectQuestion, data: { parentQuestionId: null } });
      await tx.question.deleteMany({ where: inProjectQuestion });

      await tx.annotationType.deleteMany({
        where: { OR: [{ annotation: inProjectAnnotation }, { classType: { projectId } }] },
      });
      await tx.annotation.deleteMany({ where: inProjectAnnotation });
      for (let start = 0; start < areaIds.length; start += ID_CHUNK) {
        await tx.areaOfInterest.deleteMany({
          // "none" keeps any region that an annotation outside this project still uses.
          where: { id: { in: areaIds.slice(start, start + ID_CHUNK) }, annotations: { none: {} } },
        });
      }

      await tx.dataFile.deleteMany({ where: inProjectFile });
      await tx.sourceField.deleteMany({ where: { source: { projectId } } });
      await tx.source.deleteMany({ where: { projectId } });
      await tx.sourceTypeField.deleteMany({ where: { sourceType: { projectId } } });
      await tx.sourceType.deleteMany({ where: { projectId } });
      // Sub-classes point at their parent with ON DELETE SET NULL, so one statement is enough.
      await tx.classType.deleteMany({ where: { projectId } });

      await tx.playgroundTask.deleteMany({ where: { projectId } });
      await tx.task.deleteMany({ where: { projectId } });
      await tx.configuration.deleteMany({ where: { projectId } });
      await tx.statistics.deleteMany({ where: { projectId } });
      await tx.apiKey.deleteMany({ where: { projectId } });
      await tx.projectMember.deleteMany({ where: { projectId } });
      // Also removes the project's links to its categories; the Category rows stay.
      await tx.project.delete({ where: { id: projectId } });
    },
    { timeout: 120_000, maxWait: 10_000 }
  );
  console.log(`\nDeleted project "${project.name}" (${projectId}) from the database.`);

  // ---- 2. Stored files ----
  const failed: string[] = [];
  for (let start = 0; start < storageKeys.length; start += STORAGE_CONCURRENCY) {
    await Promise.all(
      storageKeys.slice(start, start + STORAGE_CONCURRENCY).map(async (key) => {
        try {
          await deleteObject(key);
        } catch {
          failed.push(key);
        }
      })
    );
  }
  console.log(`Deleted ${storageKeys.length - failed.length} of ${storageKeys.length} stored files.`);
  if (failed.length > 0) {
    console.error(`\n${failed.length} stored files could not be deleted (orphan objects in the bucket):`);
    failed.forEach((key) => console.error(`  ${key}`));
    process.exitCode = 1;
  }

  // ---- 3. Local record of scripts/seed-new-workflow.ts for this project ----
  const seedRecord = path.join(__dirname, `.seed-new-workflow.${projectId}.json`);
  if (existsSync(seedRecord)) {
    unlinkSync(seedRecord);
    console.log("Removed the seed record of this project.");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());