// The class hierarchy as the Annotator's class steps need it. Pure: no Prisma, so it
// can be used by API routes and client components alike.
import { sortByPosition } from "@/lib/class-types-order";

/** One class in `GET /api/projects/[slug]/classes?format=tree`. */
export type ClassNode = {
  name: string;
  code: string | null;
  /** Name of the parent class, null for a top-level class. */
  parent: string | null;
  hasChildren: boolean;
};

/** The ClassType fields the tree is built from. */
export type ClassRow = {
  id: string;
  name: string;
  code: string | null;
  position: number | null;
  relatedId: string | null;
};

/**
 * Builds the class tree in legend order. `classTypes` are the project's active classes:
 * a parent that is not among them (inactive) is ignored, so its children are treated
 * as top-level. `exclude` removes classes by name after the tree is built, so a class
 * keeps `hasChildren` and its children keep their `parent` even if it is excluded.
 */
export function toClassTree(classTypes: ClassRow[], exclude: string[] = []): ClassNode[] {
  const nameById = new Map(classTypes.map((c) => [c.id, c.name]));
  const parentIds = new Set(
    classTypes.flatMap((c) => (c.relatedId && nameById.has(c.relatedId) ? [c.relatedId] : []))
  );

  return sortByPosition(classTypes)
    .filter((c) => !exclude.includes(c.name))
    .map((c) => ({
      name: c.name,
      code: c.code,
      parent: (c.relatedId && nameById.get(c.relatedId)) || null,
      hasChildren: parentIds.has(c.id),
    }));
}