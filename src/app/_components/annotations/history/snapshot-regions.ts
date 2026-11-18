// Turns a version's snapshot into what the existing viewers take (F1-08).
// Pure, type-only imports apart from classLabelWithCode: usable from client components.

import type { CrystalGroup } from "@/lib/annotation-compare";
import type { SnapshotClass, SnapshotCrystal } from "@/lib/annotation-snapshot";
import type { DrawnRegion, StyledClass } from "@/lib/annotation-style";
import { classLabelWithCode } from "@/lib/class-label";

export function hasArea(crystal: SnapshotCrystal): boolean {
  return crystal.area !== null && crystal.area !== undefined;
}

/** The rank-1 class of an entry, or null when it has none. */
export function mainClass(crystal: SnapshotCrystal): SnapshotClass | null {
  return [...crystal.classes].sort((a, b) => a.rank - b.rank)[0] ?? null;
}

/**
 * Region id of a group's crystal, or of one of its sub-categories. The image and the
 * crystal list use the same id, so hovering a row can highlight its region.
 */
export function groupRegionId(groupIndex: number, subIndex?: number): string {
  return subIndex === undefined ? `g${groupIndex}` : `g${groupIndex}-s${subIndex}`;
}

/**
 * The regions of a version, for RegionPreview: each crystal, then its sub-categories
 * (drawn with the sub-section line style). Entries without an area are skipped.
 */
export function regionsFromGroups(groups: CrystalGroup[]): DrawnRegion[] {
  const regions: DrawnRegion[] = [];
  groups.forEach((group, g) => {
    if (hasArea(group.crystal)) {
      regions.push({
        id: groupRegionId(g),
        coordinates: group.crystal.area,
        level: "crystal",
        className: mainClass(group.crystal)?.name ?? null,
      });
    }
    group.subcategories.forEach((sub, s) => {
      if (hasArea(sub)) {
        regions.push({
          id: groupRegionId(g, s),
          coordinates: sub.area,
          level: "subsection",
          className: mainClass(sub)?.name ?? null,
        });
      }
    });
  });
  return regions;
}

/**
 * "1.2 六角形" for a class stored in a snapshot. The snapshot keeps only code and name,
 * so the translations come from the project's current class list (matched by code,
 * then by name); a class that no longer exists shows its stored name.
 */
export function snapshotClassLabel(c: SnapshotClass, classes: StyledClass[], locale: string): string {
  const match =
    (c.code ? classes.find((l) => l.code === c.code) : undefined) ??
    classes.find((l) => l.name === c.name);
  return classLabelWithCode({ code: c.code, name: c.name, translations: match?.translations }, locale);
}