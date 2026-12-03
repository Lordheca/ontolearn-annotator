// How the three kinds of image category are stored in the Annotation table.
//
//   Expert        author = EXPERT, no AreaOfInterest, one AnnotationType (rank 1). Never edited.
//   ML suggestion author = ML, no AreaOfInterest, up to 3 AnnotationTypes ranked by
//                 confidence, plus modelVersion. Never edited; a new model version adds
//                 another annotation.
//   Annotator     author = USER, written by POST /api/workflow/save. Not handled here.
//
// Only type imports from @prisma/client: summarizeCategories is pure, so this module
// can be imported from client components as well as from server code and scripts.
import type { Annotation, Prisma } from "@prisma/client";

/** A transaction client. A plain PrismaClient is accepted too. */
export type PrismaTx = Prisma.TransactionClient;

export const MAX_ML_LABELS = 3;

export class ExpertAnnotationExistsError extends Error {
  constructor(
    public readonly dataFileId: string,
    public readonly existingAnnotationId: string
  ) {
    super(`DataFile ${dataFileId} already has an expert annotation (${existingAnnotationId}).`);
    this.name = "ExpertAnnotationExistsError";
  }
}

/**
 * Creates the image-level EXPERT annotation of a DataFile.
 * Throws ExpertAnnotationExistsError if one already exists: an expert category is
 * source data and is never edited or replaced.
 *
 * The check is done here, inside the caller's transaction, because MySQL cannot
 * express "unique where author = EXPERT" as a partial index.
 */
export async function createExpertAnnotation(
  tx: PrismaTx,
  dataFileId: string,
  classTypeId: string
): Promise<Annotation> {
  const existing = await tx.annotation.findFirst({
    where: { dataFileId, author: "EXPERT" },
    select: { id: true },
  });
  if (existing) {
    throw new ExpertAnnotationExistsError(dataFileId, existing.id);
  }

  return tx.annotation.create({
    data: {
      dataFileId,
      author: "EXPERT",
      annotationTypes: { create: [{ classTypeId, rank: 1 }] },
    },
  });
}

/** What the class code sent with an upload turned out to be. */
export type ExpertCodeLookup =
  | { status: "ABSENT" }
  | { status: "FOUND"; code: string; classTypeId: string }
  | { status: "UNKNOWN"; code: string };

/**
 * Looks up the class code sent with an uploaded image (label file of a zip, or the
 * dropdown of a small batch). Any ACTIVE class of the project is accepted, parent or
 * leaf. An unknown code is reported, never guessed.
 */
export async function resolveExpertCode(
  db: Pick<PrismaTx, "classType">,
  projectId: string,
  rawCode: string | null | undefined
): Promise<ExpertCodeLookup> {
  const code = (rawCode ?? "").trim();
  if (!code) return { status: "ABSENT" };

  const classType = await db.classType.findFirst({
    where: { projectId, code, status: "ACTIVE" },
    select: { id: true, code: true },
  });
  if (!classType || classType.code === null) return { status: "UNKNOWN", code };

  // The stored code, not the received one: it is what goes into the object metadata.
  return { status: "FOUND", code: classType.code, classTypeId: classType.id };
}

/**
 * Creates one image-level ML annotation with up to 3 labels.
 * Labels are ranked by confidence (highest = rank 1), whatever order they arrive in;
 * Annotation.confidence holds the rank-1 confidence.
 *
 * Idempotent per (dataFileId, modelVersion): if that model version already predicted
 * this image, the existing annotation is returned unchanged.
 */
export async function createMlAnnotation(
  tx: PrismaTx,
  dataFileId: string,
  modelVersion: string,
  labels: { classTypeId: string; confidence: number }[]
): Promise<Annotation> {
  if (!modelVersion.trim()) {
    throw new Error("modelVersion is required for an ML annotation.");
  }
  if (labels.length < 1 || labels.length > MAX_ML_LABELS) {
    throw new Error(`An ML annotation takes 1 to ${MAX_ML_LABELS} labels, got ${labels.length}.`);
  }
  for (const label of labels) {
    if (!Number.isFinite(label.confidence) || label.confidence < 0 || label.confidence > 1) {
      throw new Error(`Confidence must be between 0 and 1, got ${label.confidence}.`);
    }
  }
  if (new Set(labels.map((l) => l.classTypeId)).size !== labels.length) {
    throw new Error("An ML annotation cannot list the same class twice.");
  }

  const existing = await tx.annotation.findFirst({
    where: { dataFileId, author: "ML", modelVersion },
  });
  if (existing) {
    return existing;
  }

  const ranked = [...labels].sort((a, b) => b.confidence - a.confidence);

  return tx.annotation.create({
    data: {
      dataFileId,
      author: "ML",
      modelVersion,
      confidence: ranked[0].confidence,
      annotationTypes: {
        create: ranked.map((label, index) => ({
          classTypeId: label.classTypeId,
          rank: index + 1,
          confidence: label.confidence,
        })),
      },
    },
  });
}

/**
 * The minimum summarizeCategories needs from an annotation. A Prisma Annotation loaded
 * with `annotationTypes: { include: { classType: true } }` satisfies it.
 * `code` is optional because ClassType.code only exists once the class-types import
 * ticket is applied.
 */
export type AnnotationWithTypes = {
  author: string;
  modelVersion?: string | null;
  createdAt: Date | string;
  parentAnnotationId?: string | null;
  annotationTypes: {
    rank: number;
    confidence?: number | null;
    classType: { id?: string; name: string; code?: string | null; translations?: unknown };
  }[];
};

/** What the UI shows for one image. */
export type ImageCategories = {
  /** `translations` (ClassType.translations) is for classLabel, display only. */
  expert: { id?: string | null; code: string | null; name: string; translations?: unknown } | null;
  /** The newest ML annotation, labels in rank order. */
  ml: {
    modelVersion: string;
    createdAt: Date;
    labels: { id?: string | null; code: string | null; name: string; translations?: unknown; confidence: number }[];
  } | null;
};

/** Picks the expert category and the newest ML suggestion out of an image's annotations. */
export function summarizeCategories(annotations: AnnotationWithTypes[]): ImageCategories {
  const byRank = (a: { rank: number }, b: { rank: number }) => a.rank - b.rank;
  const time = (a: AnnotationWithTypes) => new Date(a.createdAt).getTime();

  const expertType = annotations
    .filter((a) => a.author === "EXPERT")
    .flatMap((a) => [...a.annotationTypes].sort(byRank).slice(0, 1))[0];

  const newestMl = annotations
    .filter((a) => a.author === "ML" && a.annotationTypes.length > 0)
    .sort((a, b) => time(b) - time(a))[0];

  return {
    expert: expertType
      ? { 
        id: expertType.classType.id ?? null,
        code: expertType.classType.code ?? null,
        name: expertType.classType.name,
        translations: expertType.classType.translations,
      }
      : null,
    ml: newestMl
      ? {
        modelVersion: newestMl.modelVersion ?? "",
        createdAt: new Date(newestMl.createdAt),
        labels: [...newestMl.annotationTypes].sort(byRank).map((t) => ({
          id: t.classType.id ?? null,
          code: t.classType.code ?? null,
          name: t.classType.name,
          translations: t.classType.translations,
          confidence: t.confidence ?? 0,
        })),
      }
      : null,
  };
}

export type FinalCategory = { id: string | null; code: string | null; name: string; translations?: unknown };

export function summarizeFinalCategories(annotations: AnnotationWithTypes[]): FinalCategory[] {
  const time = (a: AnnotationWithTypes) => new Date(a.createdAt).getTime();
  const crystals = annotations
    .filter((a) => a.author === "USER" && !a.parentAnnotationId)
    .sort((a, b) => time(a) - time(b));

  const seen = new Set<string>();
  const result: FinalCategory[] = [];

  for (const crystal of crystals) {
    const top = [...crystal.annotationTypes].sort((a, b) => a.rank - b.rank)[0];
    if (!top) continue;

    const { id, code, name, translations } = top.classType;
    const key = id ?? `${code ?? ""}|${name}`;
    if (seen.has(key)) continue;
    seen.add(key);

    result.push({ id: id ?? null, code: code ?? null, name, translations });
  }

  return result;
}

/**
 * The image's current category (F1-22): the annotator's categories when the image is
 * annotated, otherwise the category given at upload (stored as the EXPERT annotation),
 * otherwise none. Built from the two summaries the callers already have.
 */
export function currentCategories(
  finalCategories: FinalCategory[],
  categories: Pick<ImageCategories, "expert">
): FinalCategory[] {
  if (finalCategories.length > 0) return finalCategories;
  const upload = categories.expert;
  return upload
    ? [{ id: upload.id ?? null, code: upload.code, name: upload.name, translations: upload.translations }]
    : [];
}

export function expertMlDisagree(categories: ImageCategories): boolean {
  const expert = categories.expert;
  const top = categories.ml?.labels[0];
  if (!expert || !top) return false;

  if (expert.id && top.id) return expert.id !== top.id;
  return `${expert.code ?? ""}|${expert.name}` !== `${top.code ?? ""}|${top.name}`;
}
/**
 * One class the Annotator offers as a one-click choice. Built from ImageCategories:
 * the expert class first, then the ML labels in rank order. A class given by both
 * appears once, with both sources filled in. Its parent is not needed here: the class
 * steps get the hierarchy from their class tree.
 */
export type ClassSuggestion = {
  /** ClassType.name: the value a choice step stores. */
  name: string;
  expert: boolean;
  /** Rank (1 = first) and confidence in the newest ML suggestion, if it contains this class. */
  ml: { rank: number; confidence: number } | null;
};

/** What the Annotator's workflow steps know about the image's categories. */
export type ImageClasses = {
  /** Name of the expert class, used to filter the class step. */
  expert: string | null;
  suggestions: ClassSuggestion[];
};

export function buildClassSuggestions(categories: ImageCategories): ClassSuggestion[] {
  const suggestions: ClassSuggestion[] = [];

  if (categories.expert) {
    suggestions.push({ name: categories.expert.name, expert: true, ml: null });
  }

  categories.ml?.labels.forEach((label, i) => {
    const ml = { rank: i + 1, confidence: label.confidence };
    const existing = suggestions.find((s) => s.name === label.name);
    if (existing) {
      if (!existing.ml) existing.ml = ml;
    } else {
      suggestions.push({ name: label.name, expert: false, ml });
    }
  });

  return suggestions;
}

export function toImageClasses(categories: ImageCategories): ImageClasses {
  return {
    expert: categories.expert?.name ?? null,
    suggestions: buildClassSuggestions(categories),
  };
}