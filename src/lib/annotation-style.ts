import { keepLatestAnswers } from "@/lib/workflow-answers";
import {
  extractClassesFromPayload,
  groupAnnotationsByContext,
  type GroupableEvent,
} from "@/lib/workflow-grouping";
import { classLabelWithCode } from "./class-label";

/**
 * Visual rules for drawn regions (ticket 7d): one colour per class, one line style
 * per level. Used by the Annotator and the AOI preview modal, so both look the same.
 */

export type RegionLevel = "crystal" | "subsection";

export interface StyledClass {
  code: string | null;
  name: string;
  /** ClassType.translations, for the region labels (display only). */
  translations?: unknown;
}

/** Colour of a region whose class has not been chosen yet. Not in the palette. */
export const NEUTRAL_COLOR = "#9CA3AF";

/**
 * Visually distinct colours (Sasha Trubetskoy's list, without grey, white and black).
 * A class gets the colour at its position in the project's class list (legend order),
 * so the same class always has the same colour. With more classes than colours the
 * palette repeats; every region also carries a text label, so colour is never the
 * only signal.
 */
export const CLASS_PALETTE: readonly string[] = [
  "#E6194B", // red
  "#3CB44B", // green
  "#4363D8", // blue
  "#F58231", // orange
  "#911EB4", // purple
  "#42D4F4", // cyan
  "#F032E6", // magenta
  "#BFEF45", // lime
  "#FABED4", // pink
  "#469990", // teal
  "#DCBEFF", // lavender
  "#9A6324", // brown
  "#FFE119", // yellow
  "#800000", // maroon
  "#AAFFC3", // mint
  "#808000", // olive
  "#FFD8B1", // apricot
  "#000075", // navy
];

/**
 * Stable colour for a class. Matched by name, because that is what the workflow
 * stores as the answer to a class step. Unknown or missing class: neutral colour.
 */
export function classColor(cls: StyledClass | null, allClasses: StyledClass[]): string {
  if (!cls) return NEUTRAL_COLOR;
  const index = allClasses.findIndex((c) => c.name === cls.name);
  if (index === -1) return NEUTRAL_COLOR;
  return CLASS_PALETTE[index % CLASS_PALETTE.length];
}

/** Line style by level: crystals solid and thicker, sub-sections dashed and thinner. */
export function levelStyle(level: RegionLevel): { strokeWidth: number; dash: string | null } {
  return level === "crystal"
    ? { strokeWidth: 3, dash: null }
    : { strokeWidth: 2, dash: "6 4" };
}

/** A region already drawn on the image, ready to be displayed. */
export interface DrawnRegion {
  /** Id of the area event: unique and stable across replays, so usable as a React key. */
  id: string;
  coordinates: unknown;
  level: RegionLevel;
  /** Null while the class has not been chosen yet. */
  className: string | null;
}

/**
 * The regions drawn so far, from the Annotator's event log. Uses the same rules as the
 * save route, so what is shown is what will be saved:
 * - one region per area event; a sub-section when the area belongs to a loop;
 * - yes/no answers (including "add another?") are skipped;
 * - only values that are real class names count, so a quality answer ("high") is not a class;
 * - when a refinement step rewrites the class, the latest answer wins;
 * - the class is the first one found (rank 1 for a ranked multi-choice).
 */
export function regionsFromAnnotations(
  events: (GroupableEvent & { id: string })[],
  knownClassNames: Set<string>
): DrawnRegion[] {
  const regions: DrawnRegion[] = [];

  for (const group of groupAnnotationsByContext(events)) {
    const area = group.annotations.find((event) => event.type === "area");
    if (!area) continue; // Image-level answers: nothing was drawn.

    let className: string | null = null;
    for (const event of keepLatestAnswers(group.annotations)) {
      if (event.type !== "choice" && event.type !== "multi_choice") continue;
      const [first] = extractClassesFromPayload(event.payload, knownClassNames);
      if (first) {
        className = first;
        break;
      }
    }

    regions.push({
      id: area.id,
      coordinates: area.payload?.coordinates,
      level: group.parentState ? "subsection" : "crystal",
      className,
    });
  }

  return regions;
}

export interface StyledRegion extends DrawnRegion {
  color: string;
  strokeWidth: number;
  dash: string | null;
  /** "1.2 Hexagon"; "Hexagon" for a class without a code; null before the class is chosen. */
  label: string | null;
  highlighted?: boolean;
}

/** Colour, line style and label for each region, from the project's class list. */
export function styleRegions(regions: DrawnRegion[], allClasses: StyledClass[], locale: string = "en" ): StyledRegion[] {
  return regions.map((region) => {
    const cls = region.className
      ? allClasses.find((c) => c.name === region.className) ?? { code: null, name: region.className }
      : null;
    return {
      ...region,
      color: classColor(cls, allClasses),
      ...levelStyle(region.level),
      // Display only: colour and matching use the English name.
      label: cls ? classLabelWithCode(cls, locale) : null,
    };
  });
}