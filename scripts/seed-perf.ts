/**
 * Performance test data. NOT for commit.
 *
 * Seed:    npx tsx scripts/seed-perf.ts <projectId> <count> --confirm
 * Cleanup: npx tsx scripts/seed-perf.ts <projectId> --cleanup --confirm
 *
 * Every row it creates lives under one Source named "PERF SEED".
 * Cleanup deletes only that Source and what is under it.
 * The fake images have made-up file paths: tables work, opening them does not.
 */
import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "crypto";

const prisma = new PrismaClient();
const SOURCE_NAME = "PERF SEED";
const CHUNK = 1000;
const DAY = 24 * 60 * 60 * 1000;

type Cls = { id: string };

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function pickDistinct<T>(items: T[], n: number): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (out.length < n && pool.length > 0) {
    out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return out;
}

/** Three descending confidences, e.g. [0.62, 0.21, 0.08]. */
function confidences(): number[] {
  const c1 = 0.35 + Math.random() * 0.4;
  const c2 = c1 * (0.3 + Math.random() * 0.4);
  const c3 = c2 * (0.3 + Math.random() * 0.4);
  return [c1, c2, c3].map((c) => Math.round(c * 1000) / 1000);
}

async function seed(projectId: string, count: number) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { sourceTypes: true },
  });
  if (!project) throw new Error(`No project with id ${projectId}.`);
  if (project.sourceTypes.length === 0) throw new Error("The project has no source type.");

  const existing = await prisma.source.count({ where: { projectId, name: SOURCE_NAME } });
  if (existing > 0) throw new Error(`"${SOURCE_NAME}" already exists in this project. Run --cleanup first.`);

  const classes: Cls[] = await prisma.classType.findMany({
    where: { projectId, status: "ACTIVE" },
    select: { id: true },
  });
  if (classes.length < 4) throw new Error("The project needs at least 4 active classes.");

  const source = await prisma.source.create({
    data: {
      name: SOURCE_NAME,
      projectId,
      sourceTypeId: project.sourceTypes[0].id,
      status: "COMPLETED",
    },
  });

  const now = Date.now();

  for (let start = 0; start < count; start += CHUNK) {
    const files: Prisma.DataFileCreateManyInput[] = [];
    const annotations: Prisma.AnnotationCreateManyInput[] = [];
    const labels: Prisma.AnnotationTypeCreateManyInput[] = [];

    for (let i = start; i < Math.min(start + CHUNK, count); i++) {
      const fileId = randomUUID();
      files.push({
        id: fileId,
        sourceId: source.id,
        name: `perf-${String(i).padStart(5, "0")}.jpg`,
        type: "IMAGE",
        filePath: `perf-seed/${fileId}.jpg`,
        destination: "MANUAL",
      });

      // Expert category on 80% of images.
      const expert = Math.random() < 0.8 ? pick(classes) : null;
      if (expert) {
        const id = randomUUID();
        annotations.push({ id, dataFileId: fileId, author: "EXPERT" });
        labels.push({ annotationId: id, classTypeId: expert.id, rank: 1 });
      }

      // ML suggestion on 90% of images; 20% of those also have an older model version.
      if (Math.random() < 0.9) {
        const versions = Math.random() < 0.2 ? ["perf-v0", "perf-v1"] : ["perf-v1"];
        versions.forEach((modelVersion, v) => {
          const top3 = pickDistinct(classes.filter((c) => c.id !== expert?.id), 3);
          // Half of the images with an expert category: the model agrees.
          if (expert && Math.random() < 0.5) top3[0] = expert;
          const conf = confidences();
          const id = randomUUID();
          annotations.push({
            id,
            dataFileId: fileId,
            author: "ML",
            modelVersion,
            confidence: conf[0],
            createdAt: new Date(now - (versions.length - v) * DAY),
          });
          top3.forEach((cls, r) =>
            labels.push({ annotationId: id, classTypeId: cls.id, rank: r + 1, confidence: conf[r] }),
          );
        });
      }

      // A human annotation (final category) on 30% of images.
      if (Math.random() < 0.3) {
        const id = randomUUID();
        annotations.push({ id, dataFileId: fileId, author: "USER" });
        labels.push({ annotationId: id, classTypeId: pick(classes).id, rank: 1 });
      }
    }

    await prisma.$transaction([
      prisma.dataFile.createMany({ data: files }),
      prisma.annotation.createMany({ data: annotations }),
      prisma.annotationType.createMany({ data: labels }),
    ]);
    console.log(`${Math.min(start + CHUNK, count)} / ${count} images`);
  }
}

async function cleanup(projectId: string) {
  const sources = await prisma.source.findMany({
    where: { projectId, name: SOURCE_NAME },
    select: { id: true },
  });
  if (sources.length === 0) {
    console.log("Nothing to clean up.");
    return;
  }
  for (const { id } of sources) {
    // Bottom-up: no relation cascades, so children must go first.
    const l = await prisma.annotationType.deleteMany({ where: { annotation: { dataFile: { sourceId: id } } } });
    const a = await prisma.annotation.deleteMany({ where: { dataFile: { sourceId: id } } });
    const f = await prisma.dataFile.deleteMany({ where: { sourceId: id } });
    await prisma.source.delete({ where: { id } });
    console.log(`Deleted ${f.count} images, ${a.count} annotations, ${l.count} labels.`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const [projectId, countArg] = args;
  if (!projectId || !args.includes("--confirm")) {
    console.log("Seed:    npx tsx scripts/seed-perf.ts <projectId> <count> --confirm");
    console.log("Cleanup: npx tsx scripts/seed-perf.ts <projectId> --cleanup --confirm");
    process.exit(1);
  }
  if (args.includes("--cleanup")) {
    await cleanup(projectId);
  } else {
    const count = Number(countArg);
    if (!Number.isInteger(count) || count < 1) throw new Error("count must be a positive whole number.");
    await seed(projectId, count);
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());