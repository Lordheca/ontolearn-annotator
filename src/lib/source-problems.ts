import { z } from "zod";

// Problems of an upload, as stored in Source.statusInfo.problems (TICKET-F1-14).
//
// Writers (upload.py, and the zip-upload routes of F1-13) store one entry per problem:
// a code plus the file names it is about. The sentence is built in the UI with t(),
// so the expert reads it in their own language. Sources stored before this ticket
// hold plain English sentences; they stay valid and are shown as-is under "Other".

export const PROBLEM_CODES = [
    // One image (never capped: the user needs every file name)
    "NOT_IMAGE", // file: a non-image file in the zip, skipped
    "UNREADABLE", // file, detail: cannot be decoded as an image
    "DUPLICATE_IN_ZIP", // file, other: same bytes as another image of the zip
    "DUPLICATE", // file, other: same bytes as an image already in the project; labelLost?
    "ARCHIVED", // file, other: same bytes as an archived image of the project; can be restored
    "TOO_LARGE", // file, detail: over the platform's size limit; labelLost?
    "UNSUPPORTED_TYPE", // file, detail: extension the platform does not accept; labelLost?
    "REFUSED", // file, detail: any other 400 from the platform; labelLost?
    "UNKNOWN_CODE", // file, classCode: label is not a class of the project; stored without category
    // Label file (lists capped at MAX_LISTED; the totals are in statusInfo.labels)
    "LABEL_FILE_MULTIPLE", // files: several label files at the root; none used
    "LABEL_FILE_UNREADABLE", // file, detail
    "LABEL_FILE_COLUMNS", // file: no image_name / label columns
    "LABEL_CONFLICT", // file, codes: one file name with several labels; none applied
    "LABEL_SAME_NAME", // files: images sharing a file name; label not applied
    "LABEL_NOT_IN_ZIP", // file: label row with no image
    "LABEL_MISSING", // file: image with no label row; stored without category
    "MORE", // of: <code>, count: n — the rest of a capped list
] as const;

export type ProblemCode = (typeof PROBLEM_CODES)[number];

// At most this many entries of one label-file list are stored; the rest become one MORE.
export const MAX_LISTED = 15;

// Error details come from PIL or the platform and can be long; they are shown small,
// after the translated sentence. Truncated instead of refused, so a long detail never
// makes a worker's PATCH fail.
const MAX_DETAIL = 500;

// The code is any non-empty text, not the enum: an entry written by a newer worker
// (unknown code) is kept and shown under "Other" instead of rejecting the whole PATCH.
export const sourceProblemSchema = z.object({
    code: z.string().min(1),
    file: z.string().optional(),
    files: z.array(z.string()).optional(),
    other: z.string().optional(),
    classCode: z.string().optional(), // UNKNOWN_CODE: the label as written
    codes: z.array(z.string()).optional(), // LABEL_CONFLICT
    detail: z
        .string()
        .transform((text) => text.slice(0, MAX_DETAIL))
        .optional(),
    labelLost: z.boolean().optional(),
    of: z.string().optional(),
    count: z.number().int().nonnegative().optional(),
});

export type StoredProblem = z.infer<typeof sourceProblemSchema>;
export type SourceProblem = Omit<StoredProblem, "code"> & { code: ProblemCode };

// Plain strings: Sources stored before this ticket.
export const problemsSchema = z.array(z.union([z.string(), sourceProblemSchema]));

// Why a whole upload failed. `message` stays next to it (logs, old Sources).
export const FAILURE_CODES = ["NOT_A_ZIP", "UNEXPECTED"] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

export const failureSchema = z.object({
    code: z.enum(FAILURE_CODES),
    detail: z
        .string()
        .transform((text) => text.slice(0, MAX_DETAIL))
        .optional(),
});

// Summary of an annotated zip: how many rows of the label file ended up as expert
// categories, and why the others did not.
export const labelsSummarySchema = z.object({
    file: z.string(),
    rows: z.number().int().nonnegative(),
    stored: z.number().int().nonnegative(),
    unknownCode: z.number().int().nonnegative(),
    notInZip: z.number().int().nonnegative(),
    withoutLabel: z.number().int().nonnegative(),
    notApplied: z.number().int().nonnegative(),
});

export type LabelsSummary = z.infer<typeof labelsSummarySchema>;

export const statusInfoSchema = z.object({
    message: z.string().optional(),
    failure: failureSchema.optional(),
    problems: problemsSchema.optional(),
    labels: labelsSummarySchema.optional(),
});

export type StatusInfo = z.infer<typeof statusInfoSchema>;

export function isProblemCode(code: unknown): code is ProblemCode {
    return typeof code === "string" && (PROBLEM_CODES as readonly string[]).includes(code);
}

/**
 * Keep the first MAX_LISTED entries of a label-file list and replace the rest with one
 * MORE entry. Same rule as upload.py's capped(). Per-image problems are never capped.
 */
export function capProblems(problems: SourceProblem[], of: ProblemCode): SourceProblem[] {
    if (problems.length <= MAX_LISTED) return problems;
    return [
        ...problems.slice(0, MAX_LISTED),
        { code: "MORE", of, count: problems.length - MAX_LISTED },
    ];
}

export type ProblemGroup =
    | {
          kind: "code";
          code: Exclude<ProblemCode, "MORE">;
          problems: SourceProblem[];
          // Entries left out of a capped list (sum of its MORE entries).
          more: number;
          // problems.length + more: what the heading count and the button total show.
          count: number;
      }
    | {
          kind: "other";
          // Old English sentences, and entries with a code this version does not know.
          texts: string[];
          count: number;
      };

// An entry with an unknown code still says which files it is about.
function describeUnknown(entry: StoredProblem): string {
    const files = entry.file ?? entry.files?.join(", ");
    const parts = [entry.code, files, entry.detail].filter(Boolean);
    return parts.join(": ");
}

/**
 * Group the problems of a Source for display: one group per code in PROBLEM_CODES order,
 * then "other" last. MORE entries add to their group's `more`. Pure; reads statusInfo
 * defensively (anything that is not a list gives no groups, invalid entries are skipped).
 */
export function groupProblems(problems: unknown): ProblemGroup[] {
    if (!Array.isArray(problems)) return [];

    const byCode = new Map<ProblemCode, { problems: SourceProblem[]; more: number }>();
    const texts: string[] = [];
    const groupOf = (code: ProblemCode) => {
        let group = byCode.get(code);
        if (!group) {
            group = { problems: [], more: 0 };
            byCode.set(code, group);
        }
        return group;
    };

    for (const raw of problems) {
        if (typeof raw === "string") {
            texts.push(raw);
            continue;
        }
        const parsed = sourceProblemSchema.safeParse(raw);
        if (!parsed.success) continue;
        const entry = parsed.data;

        if (entry.code === "MORE") {
            const count = entry.count ?? 0;
            if (isProblemCode(entry.of) && entry.of !== "MORE") {
                groupOf(entry.of).more += count;
            } else {
                texts.push(`… ${count} more (${entry.of ?? "?"})`);
            }
            continue;
        }
        if (isProblemCode(entry.code)) {
            groupOf(entry.code).problems.push(entry as SourceProblem);
        } else {
            texts.push(describeUnknown(entry));
        }
    }

    const groups: ProblemGroup[] = [];
    for (const code of PROBLEM_CODES) {
        if (code === "MORE") continue;
        const group = byCode.get(code);
        if (!group) continue;
        groups.push({
            kind: "code",
            code,
            problems: group.problems,
            more: group.more,
            count: group.problems.length + group.more,
        });
    }
    if (texts.length > 0) {
        groups.push({ kind: "other", texts, count: texts.length });
    }
    return groups;
}

/** Total shown on the Sources tab button ("N problems"); MORE counts included. */
export function countProblems(problems: unknown): number {
    return groupProblems(problems).reduce((total, group) => total + group.count, 0);
}