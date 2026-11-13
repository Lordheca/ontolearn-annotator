import { existsSync, readFileSync, unlinkSync, writeFileSync } from "fs";
import path from "path";
import { Prisma } from "@prisma/client";
import prisma from "../src/lib/prisma";
import {
    snapshotUserAnnotations,
    type AnnotationSnapshot,
    type SnapshotClass,
} from "../src/lib/annotation-snapshot";

// F1-08 (history viewer), step 1b: the revisions that can no longer be made by hand.
//
// Every save since F1-07 writes crystal keys and a trace, so these two cases only exist
// in old data. This script adds them, below any real save, to one image:
//   revision 1 — "before ticket 7c": no trace, no workflow version, no crystal keys.
//                Same crystals as the current version: the viewer must match them by
//                region and show "recorded before annotation steps were kept".
//   revision 2 — "workflow 1.1.0": no crystal keys, a trace whose first step does not
//                exist in the current workflow (so it does not replay), and the first
//                crystal with another class: the viewer must show "recorded with
//                workflow 1.1.0" and the comparison "class changed" for that crystal.
// Both are copies of the image's current USER annotation (sub-categories included, still
// nested by parentIndex), so they line up with what is drawn on the image.
//
// The other cases of F1-08 §8 (added, removed, class and quality changed, two users) are
// made with real saves in the Annotator, after running this script: see the ticket.
//
// The image must have been saved in the Annotator (it has a session) and never edited
// (no revisions yet), so the seeded revisions are the oldest ones.
//
// What was created is recorded in scripts/.seed-f1-08-history.<dataFileId>.json, which
// --undo reads to delete exactly those rows. Real revisions are never touched.
//
// Safe by default: without --confirm, only prints what it *would* do.
//
// Usage:
//   npx tsx scripts/seed-f1-08-history.ts <dataFileId>                   (dry run)
//   npx tsx scripts/seed-f1-08-history.ts <dataFileId> --confirm         (creates the revisions)
//   npx tsx scripts/seed-f1-08-history.ts <dataFileId> --undo            (dry run of the removal)
//   npx tsx scripts/seed-f1-08-history.ts <dataFileId> --undo --confirm  (removes them)

const OLD_WORKFLOW_VERSION = "1.1.0";
/** Replaces the first step of the 1.1.0 trace: a step the current workflow does not have. */
const REMOVED_STEP_ID = "seed_step_removed_after_1_1_0";
const HOUR_MS = 60 * 60 * 1000;

type SeedState = {
    dataFileId: string;
    createdAt: string;
    revisionIds: string[];
};

const args = process.argv.slice(2);
const confirm = args.includes("--confirm");
const undo = args.includes("--undo");
const dataFileId = args.find((arg) => !arg.startsWith("--"));

function stateFilePath(id: string): string {
    return path.join(process.cwd(), "scripts", `.seed-f1-08-history.${id}.json`);
}

/** The snapshot as it was stored before F1-07: same entries, no keys. */
function withoutKeys(snapshot: AnnotationSnapshot): AnnotationSnapshot {
    return {
        ...snapshot,
        crystals: snapshot.crystals.map((c) => ({ ...c, crystalKey: null, parentKey: null })),
    };
}

/** The first top-level crystal with an area gets `replacement` as its rank-1 class. */
function withFirstClassReplaced(
    snapshot: AnnotationSnapshot,
    replacement: { code: string | null; name: string }
): AnnotationSnapshot {
    const target = snapshot.crystals.findIndex((c) => c.parentIndex === null && c.area !== null);
    return {
        ...snapshot,
        crystals: snapshot.crystals.map((c, i) =>
            i !== target
                ? c
                : {
                    ...c,
                    classes: c.classes.map(
                        (cls): SnapshotClass => (cls.rank === 1 ? { ...replacement, rank: 1 } : cls)
                    ),
                }
        ),
    };
}

/** The session's trace with its first step renamed, so the replay stops at once. */
function nonReplayableTrace(trace: Prisma.JsonValue): Prisma.InputJsonObject {
    const { events } = trace as { events: Array<Record<string, unknown>> };
    return {
        format: 1,
        events: events.map((event, i) => (i === 0 ? { ...event, stateId: REMOVED_STEP_ID } : event)),
    } as Prisma.InputJsonObject;
}

const firstClassOf = (snapshot: AnnotationSnapshot) =>
    snapshot.crystals.find((c) => c.parentIndex === null && c.area !== null)?.classes.find(
        (cls) => cls.rank === 1
    );

async function seed(id: string, projectId: string) {
    const statePath = stateFilePath(id);
    if (existsSync(statePath)) {
        console.log(`This image is already seeded (${path.relative(process.cwd(), statePath)} exists).`);
        console.log("Run with --undo --confirm first if you want to seed it again.");
        return;
    }

    const session = await prisma.annotationSession.findUnique({
        where: { dataFileId: id },
        select: { workflowId: true, trace: true, userId: true, updatedAt: true },
    });
    if (!session) {
        console.log("This image has no annotation session: save it once in the Annotator first.");
        return;
    }

    const existing = await prisma.annotationRevision.count({ where: { dataFileId: id } });
    if (existing > 0) {
        console.log(`This image already has ${existing} revision(s): pick an image saved once and never edited.`);
        return;
    }

    const current = await prisma.$transaction((tx) => snapshotUserAnnotations(tx, id));
    const first = firstClassOf(current);
    if (!first) {
        console.log("The current annotation has no drawn crystal: draw at least one and save.");
        return;
    }

    const replacement = await prisma.classType.findFirst({
        where: { projectId, status: "ACTIVE", name: { not: first.name } },
        orderBy: [{ position: "asc" }, { name: "asc" }],
        select: { code: true, name: true },
    });
    if (!replacement) {
        console.log("The project needs a second active class type.");
        return;
    }

    // Revision 1 by another member when there is one, so the list shows two users.
    const otherMember = await prisma.projectMember.findFirst({
        where: { projectId, userId: { not: session.userId } },
        select: { userId: true },
    });
    const firstUser = otherMember?.userId ?? session.userId;

    const keyless = withoutKeys(current);
    const top = current.crystals.filter((c) => c.parentIndex === null).length;
    const subs = current.crystals.length - top;
    const t1 = new Date(session.updatedAt.getTime() - 48 * HOUR_MS);
    const t2 = new Date(session.updatedAt.getTime() - 24 * HOUR_MS);

    const rows: Prisma.AnnotationRevisionUncheckedCreateInput[] = [
        {
            dataFileId: id,
            revision: 1,
            workflowId: null,
            workflowVersion: null,
            trace: Prisma.DbNull,
            annotations: keyless as unknown as Prisma.InputJsonObject,
            userId: firstUser,
            savedAt: t1,
            createdAt: t2, // replaced by revision 2
        },
        {
            dataFileId: id,
            revision: 2,
            workflowId: session.workflowId,
            workflowVersion: OLD_WORKFLOW_VERSION,
            trace: nonReplayableTrace(session.trace),
            annotations: withFirstClassReplaced(keyless, replacement) as unknown as Prisma.InputJsonObject,
            userId: session.userId,
            savedAt: t2,
            createdAt: session.updatedAt, // replaced by the current version
        },
    ];

    console.log(`Current version: ${top} top-level entr${top === 1 ? "y" : "ies"}, ${subs} sub-categor${subs === 1 ? "y" : "ies"}.`);
    console.log(`${confirm ? "Creating" : "Would create"}:`);
    console.log(`  revision 1  ${t1.toISOString()}  before 7c: no trace, no keys, same crystals` +
        (otherMember ? "  (other member)" : "  (only one member: same user)"));
    console.log(`  revision 2  ${t2.toISOString()}  workflow ${OLD_WORKFLOW_VERSION}: no keys, trace that does not replay,`);
    console.log(`              first crystal ${first.code ?? ""} ${first.name} → ${replacement.code ?? ""} ${replacement.name}`);

    if (!confirm) {
        console.log("\nDry run: nothing was written. Re-run with --confirm to create the revisions.");
        return;
    }

    const created = await prisma.$transaction(async (tx) => {
        const ids: { id: string }[] = [];
        for (const data of rows) {
            ids.push(await tx.annotationRevision.create({ data, select: { id: true } }));
        }
        return ids;
    });

    const state: SeedState = {
        dataFileId: id,
        createdAt: new Date().toISOString(),
        revisionIds: created.map((row) => row.id),
    };
    writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");

    console.log(`\nCreated ${created.length} revision(s).`);
    console.log(`Recorded in ${path.relative(process.cwd(), statePath)} (needed by --undo; do not commit it).`);
    console.log("Next: the edits of F1-08 §8 in the Annotator (they become revisions 3, 4, …).");
}

async function undoSeed(id: string) {
    const statePath = stateFilePath(id);
    if (!existsSync(statePath)) {
        console.log(`No ${path.relative(process.cwd(), statePath)} found: nothing seeded on this image.`);
        return;
    }
    const state: SeedState = JSON.parse(readFileSync(statePath, "utf-8"));

    const found = await prisma.annotationRevision.count({ where: { id: { in: state.revisionIds } } });
    console.log(`${confirm ? "Removing" : "Would remove"} ${found} seeded revision(s); real revisions are kept.`);

    if (!confirm) {
        console.log("Dry run: nothing was deleted. Re-run with --undo --confirm to remove them.");
        return;
    }

    await prisma.annotationRevision.deleteMany({ where: { id: { in: state.revisionIds } } });
    unlinkSync(statePath);
    console.log("Done.");
}

async function main() {
    if (!dataFileId) {
        console.log("Usage: npx tsx scripts/seed-f1-08-history.ts <dataFileId> [--undo] [--confirm]");
        process.exitCode = 1;
        return;
    }

    const dataFile = await prisma.dataFile.findUnique({
        where: { id: dataFileId },
        select: { id: true, name: true, source: { select: { projectId: true } } },
    });
    if (!dataFile) {
        console.log(`Image ${dataFileId} not found.`);
        process.exitCode = 1;
        return;
    }
    console.log(`Image: ${dataFile.name} (${dataFile.id})\n`);

    if (undo) {
        await undoSeed(dataFile.id);
    } else {
        await seed(dataFile.id, dataFile.source.projectId);
    }
}

main()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());