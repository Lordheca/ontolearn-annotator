import type { AnnotationSnapshot } from "@/lib/annotation-snapshot";
import type { ResetCrystalVotes } from "@/lib/quality-votes";
/** One version of an image's annotation, as the history screens receive it (F1-08). */
export type HistoryVersion = {
  /** Revision number (1 = oldest); null for the current version. */
  revision: number | null;
  userName: string | null;
  /** ISO date; null only if nothing says when it was saved. */
  savedAt: string | null;
  /** Null for versions saved before ticket 7c. */
  workflowVersion: string | null;
  /** Null for versions saved before ticket 7c. */
  trace: unknown | null;
  snapshot: AnnotationSnapshot;
  /** Quality votes reset when this version was replaced (F1-09); empty or absent otherwise. */
  resetVotes?: ResetCrystalVotes[];
};
