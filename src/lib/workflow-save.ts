// Saving the annotator's work on one image (POST /api/workflow/save).
//
// A save replaces the image's USER annotations: the previous ones are deleted and the
// new ones are created from the Annotator's event log, inside the caller's transaction,
// together with the AnnotationSession that lets the Annotator reopen the image
// (ticket 7c). Expert and ML annotations are never touched.

import { Prisma } from "@prisma/client";
import type { Annotation, AnnotationType } from "@prisma/client";
import { z } from "zod";
import type { PrismaTx } from "@/lib/annotations";
import { keepLatestAnswers } from "@/lib/workflow-answers";

/** Version of the stored trace's shape. Bump it if the shape changes. */
export const TRACE_FORMAT = 1;

/** Upper bound on the events of one save; a real image needs a few dozen. */
export const MAX_EVENTS = 2000;

/**
 * One event the Annotator sent to the workflow machine, in order. The log includes
 * the answers to a loop's "add another?" question (stateId "__loop_check"), which are
 * not workflow states: that is what makes it replayable, unlike the step history.
 */
const workflowEventObject = z.object({
  id: z.string(),
  stateId: z.string().min(1),
  type: z.enum(["area", "choice", "multi_choice", "yes_no"]),
  timestamp: z.string(),
  payload: z.any(),
  parentState: z.string().optional(),
  iteration: z.number().int().nonnegative().optional(),
});
// zod infers an `any` field as optional; every event has a payload.
export type WorkflowEvent = z.infer<typeof workflowEventObject> & { payload: any };
export const workflowEventSchema = workflowEventObject.transform((event) => event as WorkflowEvent);

export const saveBodySchema = z.object({
  projectId: z.string().min(1),
  dataFileId: z.string().min(1),
  userId: z.string().optional(),
  annotations: z.array(workflowEventSchema).max(MAX_EVENTS),
  // From the YAML metadata: a trace only replays on the workflow that recorded it.
  workflow: z.object({
    id: z.string().min(1),
    version: z.string().min(1),
  }),
  // updatedAt of the session the user started from; null when there was none.
  baseUpdatedAt: z.string().datetime({ offset: true }).nullable(),
  workflowContext: z.unknown().optional(),
  completedAt: z.string().optional(),
});
export type SaveBody = z.infer<typeof saveBodySchema>;

/** Someone else saved this image after the user opened it (decision 6: 409). */
export class SessionConflictError extends Error {
  constructor() {
    super("This image was saved by someone else after you opened it.");
    this.name = "SessionConflictError";
  }
}

export interface CreatedAnnotation {
  id: string;
  areaOfInterestId: string | null;
  classCount: number;
  annotationTypes: AnnotationType[];
}

export interface SaveResult {
  replaced: number;
  created: CreatedAnnotation[];
  sessionUpdatedAt: Date;
}

/**
 * Replaces the image's USER annotations and stores the event log, all in `tx`.
 * The session row is written first, so a concurrent save is detected (and the whole
 * transaction rolled back) before anything is deleted.
 */
export async function saveAnnotatorWork(
  tx: PrismaTx,
  input: {
    dataFileId: string;
    userId: string;
    workflow: { id: string; version: string };
    events: WorkflowEvent[];
    baseUpdatedAt: Date | null;
    classTypeIdByName: Map<string, string>;
  }
): Promise<SaveResult> {
  const sessionUpdatedAt = await writeSession(tx, input);
  const replaced = await deleteUserAnnotations(tx, input.dataFileId);
  const created = await createUserAnnotations(tx, input);
  return { replaced, created, sessionUpdatedAt };
}

/**
 * Optimistic check (decision 6). With no starting point the row must not exist yet:
 * creating it fails on the unique dataFileId if someone saved first. Otherwise the row
 * is only updated if it still has the updatedAt the user started from.
 */
export async function writeSession(
  tx: PrismaTx,
  input: {
    dataFileId: string;
    userId: string;
    workflow: { id: string; version: string };
    events: WorkflowEvent[];
    baseUpdatedAt: Date | null;
  }
): Promise<Date> {
  const data = {
    workflowId: input.workflow.id,
    workflowVersion: input.workflow.version,
    trace: { format: TRACE_FORMAT, events: input.events } as Prisma.InputJsonObject,
    userId: input.userId,
  };

  if (input.baseUpdatedAt === null) {
    try {
      const created = await tx.annotationSession.create({
        data: { dataFileId: input.dataFileId, ...data },
      });
      return created.updatedAt;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new SessionConflictError();
      }
      throw error;
    }
  }

  const { count } = await tx.annotationSession.updateMany({
    where: { dataFileId: input.dataFileId, updatedAt: input.baseUpdatedAt },
    data,
  });
  if (count !== 1) {
    throw new SessionConflictError();
  }

  const session = await tx.annotationSession.findUniqueOrThrow({
    where: { dataFileId: input.dataFileId },
    select: { updatedAt: true },
  });
  return session.updatedAt;
}

/** Deletes the image's USER annotations with their class links and regions. Returns how many. */
export async function deleteUserAnnotations(tx: PrismaTx, dataFileId: string): Promise<number> {
  const previous = await tx.annotation.findMany({
    where: { dataFileId, author: "USER" },
    select: { id: true, areaOfInterestId: true },
  });
  if (previous.length === 0) {
    return 0;
  }

  const ids = previous.map((annotation) => annotation.id);
  const areaIds = previous.flatMap((annotation) =>
    annotation.areaOfInterestId ? [annotation.areaOfInterestId] : []
  );

  await tx.annotationType.deleteMany({ where: { annotationId: { in: ids } } });
  // parentAnnotationId is a plain column, not a foreign key: parents and sub-sections
  // can go in one statement.
  await tx.annotation.deleteMany({ where: { id: { in: ids } } });
  if (areaIds.length > 0) {
    await tx.areaOfInterest.deleteMany({
      // "none" keeps a region that some other annotation still uses.
      where: { id: { in: areaIds }, annotations: { none: {} } },
    });
  }

  return previous.length;
}

/**
 * Creates one USER annotation per drawn area (crystal or sub-section), with its region
 * and its classes ranked. Unchanged from the original route, now on `tx`.
 */
export async function createUserAnnotations(
  tx: PrismaTx,
  input: {
    dataFileId: string;
    userId: string;
    events: WorkflowEvent[];
    classTypeIdByName: Map<string, string>;
  }
): Promise<CreatedAnnotation[]> {
  const knownClassNames = new Set(input.classTypeIdByName.keys());
  const created: CreatedAnnotation[] = [];
  let lastRootAnnotationId: string | null = null;

  for (const group of groupAnnotationsByContext(input.events)) {
    // An image-level group has no area: nothing was drawn, so no AreaOfInterest is
    // created and the annotation keeps a null one.
    const areaEvent = group.annotations.find((a) => a.type === "area");
    const areaOfInterest = areaEvent
      ? await tx.areaOfInterest.create({ data: { area: areaEvent.payload.coordinates } })
      : null;

    const classValues: Array<{ className: string; rank: number }> = [];
    let rankCounter = 1;
    let qualityValue: string | null = null;

    // A refinement step rewrites the field of the step before it (crystal class, then
    // the more specific class): only the latest answer is saved.
    for (const event of keepLatestAnswers(group.annotations)) {
      if (event.type === "choice" || event.type === "multi_choice") {
        const quality = extractQualityFromPayload(event.payload);
        if (quality) {
          qualityValue = quality;
        }
        for (const className of extractClassesFromPayload(event.payload, knownClassNames)) {
          classValues.push({ className, rank: rankCounter++ });
        }
      }
    }

    // Sub-sections are linked to the last crystal.
    const annotation: Annotation = await tx.annotation.create({
      data: {
        dataFileId: input.dataFileId,
        areaOfInterestId: areaOfInterest?.id,
        author: "USER",
        userId: input.userId,
        quality: qualityValue,
        parentAnnotationId: group.parentState ? lastRootAnnotationId ?? undefined : undefined,
        createdAt: new Date((areaEvent ?? group.annotations[0]).timestamp),
      },
    });

    // Only a group that has an area can parent a sub-section, otherwise a loop entered
    // straight after an image-level answer would attach its sub-sections to that answer.
    if (!group.parentState && areaOfInterest) {
      lastRootAnnotationId = annotation.id;
    }

    const annotationTypes: AnnotationType[] = [];
    for (const { className, rank } of classValues) {
      const classTypeId = input.classTypeIdByName.get(className);
      if (!classTypeId) {
        console.warn(`[workflow-save] ClassType "${className}" not found. Skipping.`);
        continue;
      }
      annotationTypes.push(
        await tx.annotationType.create({
          data: { annotationId: annotation.id, classTypeId, rank },
        })
      );
    }

    created.push({
      id: annotation.id,
      areaOfInterestId: areaOfInterest?.id ?? null,
      classCount: classValues.length,
      annotationTypes,
    });
  }

  return created;
}

type AnnotationGroup = { parentState?: string; annotations: WorkflowEvent[] };

/**
 * Groups the events by annotated item (crystal or sub-section). A new group starts at
 * each area; yes/no answers are navigation and are skipped.
 */
export function groupAnnotationsByContext(events: WorkflowEvent[]): AnnotationGroup[] {
  const groups: AnnotationGroup[] = [];
  let currentGroup: AnnotationGroup | null = null;

  for (const event of events) {
    if (event.type === "yes_no") {
      continue;
    }

    if (event.type === "area") {
      if (currentGroup && currentGroup.annotations.length > 0) {
        groups.push(currentGroup);
      }
      currentGroup = { parentState: event.parentState, annotations: [event] };
    } else {
      // A choice met before the first area is about the image as a whole (a global
      // classification, an overall rating): it opens an image-level group.
      if (!currentGroup) {
        currentGroup = { annotations: [] };
      }
      currentGroup.annotations.push(event);
    }
  }

  if (currentGroup && currentGroup.annotations.length > 0) {
    groups.push(currentGroup);
  }

  return groups;
}

/**
 * The class names in a payload. The client nests each choice under its own `storeAs`
 * path, so the shape is workflow-specific: walk the payload and keep the leaf values
 * the project declares as ClassTypes. Order matters: multi_choice is ranked.
 */
function extractClassesFromPayload(payload: unknown, knownClassNames: Set<string>): string[] {
  const found: string[] = [];

  const visit = (value: unknown) => {
    if (typeof value === "string") {
      if (knownClassNames.has(value) && !found.includes(value)) {
        found.push(value);
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value && typeof value === "object") {
      Object.values(value).forEach(visit);
    }
  };

  visit(payload);
  return found;
}

/** Quality is stored at payload.crystal.quality. */
function extractQualityFromPayload(payload: any): string | null {
  if (payload?.crystal?.quality && typeof payload.crystal.quality === "string") {
    return payload.crystal.quality;
  }
  return null;
}