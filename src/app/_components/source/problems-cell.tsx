"use client"

import { Source } from "@prisma/client";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "../ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "../ui/dialog";
import {
    FAILURE_CODES,
    countProblems,
    groupProblems,
    type FailureCode,
    type ProblemGroup,
    type SourceProblem,
} from "@/lib/source-problems";

// Problems column of the Sources tab (TICKET-F1-14): why files of an upload were not
// stored, and why a whole upload failed. The workers store codes; every sentence is
// built here, in the user's language. statusInfo is free JSON: read it defensively.

type Failure = { code: FailureCode | null; message: string | null; detail: string | null };

function readFailure(statusInfo: unknown): Failure | null {
    if (!statusInfo || typeof statusInfo !== "object") return null;
    const info = statusInfo as { message?: unknown; failure?: unknown };
    const failure = (info.failure && typeof info.failure === "object" ? info.failure : {}) as {
        code?: unknown;
        detail?: unknown;
    };
    const code = (FAILURE_CODES as readonly unknown[]).includes(failure.code)
        ? (failure.code as FailureCode)
        : null;
    const message = typeof info.message === "string" ? info.message : null;
    const detail = typeof failure.detail === "string" ? failure.detail : null;
    if (!code && !message) return null;
    return { code, message, detail };
}

function readProblems(statusInfo: unknown): unknown {
    if (!statusInfo || typeof statusInfo !== "object") return undefined;
    return (statusInfo as { problems?: unknown }).problems;
}

// The file (or files) an entry is about, as shown at the start of its line.
function filesOf(problem: SourceProblem): string {
    return problem.file ?? problem.files?.join(", ") ?? "";
}

function ProblemLine({ problem }: { problem: SourceProblem }) {
    const t = useTranslations("Source.Problems");
    const sentence = t(`lines.${problem.code}`, {
        other: problem.other ?? "",
        classCode: problem.classCode ?? "",
        codes: problem.codes?.join(", ") ?? "",
    });
    return (
        <li className="py-1">
            <span className="font-medium break-all">{filesOf(problem)}</span>
            <span className="text-muted-foreground"> — </span>
            <span>{sentence}</span>
            {problem.labelLost && <span> {t("labelLost")}</span>}
            {problem.detail && (
                <div className="text-xs text-muted-foreground break-all">{problem.detail}</div>
            )}
        </li>
    );
}

function ProblemSection({ group }: { group: ProblemGroup }) {
    const t = useTranslations("Source.Problems");
    const heading = group.kind === "code" ? t(`headings.${group.code}`) : t("headings.OTHER");
    return (
        <section className="space-y-1">
            <h3 className="font-semibold">
                {heading} ({group.count})
            </h3>
            <ul className="text-sm">
                {group.kind === "code"
                    ? group.problems.map((problem, i) => <ProblemLine key={i} problem={problem} />)
                    : group.texts.map((text, i) => (
                        <li key={i} className="py-1 break-all">
                            {text}
                        </li>
                    ))}
            </ul>
            {group.kind === "code" && group.more > 0 && (
                <p className="text-sm text-muted-foreground">{t("more", { count: group.more })}</p>
            )}
        </section>
    );
}

// Only what the cell reads: a full Source (Sources tab) fits, and so does the
// summary the upload form builds after a zip upload (TICKET-F1-13).
export type ProblemsSource = Pick<Source, "name" | "status" | "uploadedAt"> & { statusInfo: unknown };

export function ProblemsCell({ source }: { source: ProblemsSource }) {
    const t = useTranslations("Source.Problems");
    const format = useFormatter();
    const problems = readProblems(source.statusInfo);
    const total = countProblems(problems);
    const failure = source.status === "FAILED" ? readFailure(source.statusInfo) : null;

    if (total === 0 && !failure) {
        return <span className="text-muted-foreground">—</span>;
    }

    return (
        <div className="space-y-1">
            {failure && (
                <div className="text-sm">
                    <div className="text-destructive">
                        {failure.code ? t(`failure.${failure.code}`) : failure.message}
                    </div>
                    {failure.code && failure.detail && (
                        <div className="text-xs text-muted-foreground break-all">{failure.detail}</div>
                    )}
                </div>
            )}
            {total > 0 && (
                <Dialog>
                    <DialogTrigger asChild>
                        <Button variant="outline" size="sm">
                            {t("button", { count: total })}
                        </Button>
                    </DialogTrigger>
                    <DialogContent className="max-w-2xl">
                        <DialogHeader>
                            <DialogTitle className="break-all">{source.name}</DialogTitle>
                            <DialogDescription>
                                {format.dateTime(source.uploadedAt, {
                                    dateStyle: "medium",
                                    timeStyle: "short",
                                })}
                            </DialogDescription>
                        </DialogHeader>
                        {/* A 5K zip may list hundreds of files: scroll, no pagination. A plain
                            overflow div, because the Radix ScrollArea needs a fixed height and
                            would leave an empty box for a short list. */}
                        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-4">
                            {groupProblems(problems).map((group) => (
                                <ProblemSection
                                    key={group.kind === "code" ? group.code : "OTHER"}
                                    group={group}
                                />
                            ))}
                        </div>
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
}