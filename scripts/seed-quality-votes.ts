import { existsSync, readFileSync, unlinkSync, writeFileSync } from "fs";
import path from "path";
import prisma from "../src/lib/prisma";

// F1-09 (quality voting): sample votes on one image, to show how the quality panel
// looks once several experts have voted. Only for demos and tests: these are not
// anyone's real opinion.
//
// For every crystal of the image that can be voted on (a regular crystal saved since
// F1-07), the project's USER members vote following a fixed pattern, so the image shows
// a clear majority on its first crystal, a tie ("Undecided") on the second when two or
// three people vote, and an almost unanimous third. A member who already has a vote on
// a crystal keeps it: real votes are never changed.
//
// --except <email> leaves one member out (repeat it for more). Leave out the account
// used in the demo: it then sees "3 votes · Vote to see the results" and the bars
// appear when it votes.
//
// What was created is recorded in scripts/.seed-quality-votes.<dataFileId>.json, which
// --undo reads to delete exactly those votes.
//
// Safe by default: without --confirm, only prints what it *would* do.
//
// Usage:
//   npx tsx scripts/seed-quality-votes.ts <dataFileId> [--except <email>]             (dry run)
//   npx tsx scripts/seed-quality-votes.ts <dataFileId> [--except <email>] --confirm   (creates the votes)
//   npx tsx scripts/seed-quality-votes.ts <dataFileId> --undo                         (dry run of the removal)
//   npx tsx scripts/seed-quality-votes.ts <dataFileId> --undo --confirm               (removes them)

type Quality = "low" | "medium" | "high";

// One row per crystal (cycled), one value per voter in order (cycled).
// Row 1: "high" always leads. Row 2: a tie with two or three voters. Row 3: "medium".
const PATTERNS: Quality[][] = [
    ["high", "high", "low", "high", "medium"],
    ["low", "high", "medium", "medium", "low"],
    ["medium", "medium", "medium", "low", "medium"],
];

type SeedState = { dataFileId: string; createdAt: string; voteIds: string[] };

const args = process.argv.slice(2);
const confirm = args.includes("--confirm");
const undo = args.includes("--undo");
const except = args.flatMap((arg, i) => (arg === "--except" && args[i + 1] ? [args[i + 1].toLowerCase()] : []));
const dataFileId = args.find((arg, i) => !arg.startsWith("--") && args[i - 1] !== "--except");

function stateFilePath(id: string): string {
    return path.join(process.cwd(), "scripts", `.seed-quality-votes.${id}.json`);
}

function summary(values: Quality[]): string {
    const count = (q: Quality) => values.filter((v) => v === q).length;
    const counts = { low: count("low"), medium: count("medium"), high: count("high") };
    const most = Math.max(counts.low, counts.medium, counts.high);
    const leaders = (Object.keys(counts) as Quality[]).filter((q) => counts[q] === most);
    const final = values.length === 0 ? "no votes" : leaders.length === 1 ? leaders[0] : "undecided";
    return `low ${counts.low}, medium ${counts.medium}, high ${counts.high} → ${final}`;
}

async function seed(id: string, projectId: string) {
    const statePath = stateFilePath(id);
    if (existsSync(statePath)) {
        console.log(`This image is already seeded (${path.relative(process.cwd(), statePath)} exists).`);
        console.log("Run with --undo --confirm first if you want to seed it again.");
        return;
    }

    // Same rule as the vote routes (votableCrystalKeys): drawn, not a sub-category,
    // with a key and a quality; in the order they were drawn.
    const crystals = await prisma.annotation.findMany({
        where: {
            dataFileId: id,
            author: "USER",
            parentAnnotationId: null,
            crystalKey: { not: null },
            quality: { not: null },
            areaOfInterestId: { not: null },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { crystalKey: true },
    });
    const keys = crystals.flatMap((c) => (c.crystalKey ? [c.crystalKey] : []));
    if (keys.length === 0) {
        console.log("No crystal to vote on: annotate a regular crystal (with a quality) and save first.");
        return;
    }

    const members = await prisma.projectMember.findMany({
        where: { projectId, role: "USER" },
        select: { user: { select: { id: true, email: true, name: true } } },
        orderBy: { id: "asc" },
    });
    const voters = members.map((m) => m.user).filter((u) => !except.includes(u.email.toLowerCase()));
    const skipped = members.length - voters.length;
    if (voters.length === 0) {
        console.log("No USER member left to vote. Add members with role USER to the project (ADMIN does not vote).");
        return;
    }
    if (voters.length < 2) {
        console.log("Note: only one voter. Add more USER members to show a majority or a tie.\n");
    }

    const existing = await prisma.qualityVote.findMany({
        where: { dataFileId: id, crystalKey: { in: keys }, active: true },
        select: { crystalKey: true, userId: true, value: true },
    });
    const hasVote = (crystalKey: string, userId: string) =>
        existing.some((v) => v.crystalKey === crystalKey && v.userId === userId);

    const plan: { crystalKey: string; userId: string; value: Quality }[] = [];
    console.log(`Voters (${voters.length}${skipped ? `, ${skipped} left out with --except` : ""}):`);
    for (const voter of voters) console.log(`  ${voter.email}${voter.name ? ` (${voter.name})` : ""}`);
    console.log("");

    keys.forEach((crystalKey, c) => {
        const pattern = PATTERNS[c % PATTERNS.length];
        const kept = existing.filter((v) => v.crystalKey === crystalKey);
        const added: Quality[] = [];
        voters.forEach((voter, v) => {
            if (hasVote(crystalKey, voter.id)) return;
            const value = pattern[v % pattern.length];
            plan.push({ crystalKey, userId: voter.id, value });
            added.push(value);
        });
        const all = [...kept.map((v) => v.value as Quality), ...added];
        console.log(
            `  Regular crystal ${c + 1}: ${added.length} new vote(s)` +
            (kept.length ? `, ${kept.length} kept` : "") +
            `  →  ${summary(all)}`
        );
    });

    if (plan.length === 0) {
        console.log("\nEvery voter already voted on every crystal: nothing to add.");
        return;
    }
    if (!confirm) {
        console.log(`\nDry run: nothing was written. Re-run with --confirm to create ${plan.length} vote(s).`);
        return;
    }

    const created = await prisma.$transaction(async (tx) => {
        const ids: string[] = [];
        for (const data of plan) {
            const vote = await tx.qualityVote.create({ data: { dataFileId: id, ...data }, select: { id: true } });
            ids.push(vote.id);
        }
        return ids;
    });

    const state: SeedState = { dataFileId: id, createdAt: new Date().toISOString(), voteIds: created };
    writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");
    console.log(`\nCreated ${created.length} vote(s).`);
    console.log(`Recorded in ${path.relative(process.cwd(), statePath)} (needed by --undo; do not commit it).`);
}

async function undoSeed(id: string) {
    const statePath = stateFilePath(id);
    if (!existsSync(statePath)) {
        console.log(`No ${path.relative(process.cwd(), statePath)} found: nothing seeded on this image.`);
        return;
    }
    const state: SeedState = JSON.parse(readFileSync(statePath, "utf-8"));

    // Seeded votes are removed whether they still count or were reset by an edit.
    const found = await prisma.qualityVote.count({ where: { id: { in: state.voteIds } } });
    console.log(`${confirm ? "Removing" : "Would remove"} ${found} seeded vote(s); real votes are kept.`);
    if (!confirm) {
        console.log("Dry run: nothing was deleted. Re-run with --undo --confirm to remove them.");
        return;
    }

    await prisma.qualityVote.deleteMany({ where: { id: { in: state.voteIds } } });
    unlinkSync(statePath);
    console.log("Done.");
}

async function main() {
    if (!dataFileId) {
        console.log("Usage: npx tsx scripts/seed-quality-votes.ts <dataFileId> [--except <email>] [--undo] [--confirm]");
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