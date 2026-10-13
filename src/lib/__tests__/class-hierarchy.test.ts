import { describe, it, expect } from "vitest";
import { toClassTree, type ClassRow } from "../class-hierarchy";

// A slice of classes.csv, given out of order on purpose (the route reads them by name).
const rows: ClassRow[] = [
  { id: "c173", name: "Deficient Hexagonal", code: "1.7.3", position: 10, relatedId: "c17" },
  { id: "c12", name: "Hexagon", code: "1.2", position: 2, relatedId: null },
  { id: "c3", name: "No crystal", code: "3", position: 27, relatedId: null },
  { id: "c17", name: "Singular Irregular", code: "1.7", position: 7, relatedId: null },
  { id: "c171", name: "Simple Plate", code: "1.7.1", position: 8, relatedId: "c17" },
];

describe("toClassTree", () => {
  it("returns every class in legend order with its parent and whether it has children", () => {
    expect(toClassTree(rows)).toEqual([
      { name: "Hexagon", code: "1.2", parent: null, hasChildren: false },
      { name: "Singular Irregular", code: "1.7", parent: null, hasChildren: true },
      { name: "Simple Plate", code: "1.7.1", parent: "Singular Irregular", hasChildren: false },
      { name: "Deficient Hexagonal", code: "1.7.3", parent: "Singular Irregular", hasChildren: false },
      { name: "No crystal", code: "3", parent: null, hasChildren: false },
    ]);
  });

  it("removes excluded classes without losing the hierarchy of the others", () => {
    const tree = toClassTree(rows, ["No crystal", "Singular Irregular"]);
    expect(tree.map((c) => c.name)).toEqual(["Hexagon", "Simple Plate", "Deficient Hexagonal"]);
    expect(tree.find((c) => c.name === "Simple Plate")?.parent).toBe("Singular Irregular");
  });

  it("treats the children of an inactive parent as top-level", () => {
    const active = rows.filter((r) => r.id !== "c17");
    const tree = toClassTree(active);
    expect(tree.find((c) => c.name === "Simple Plate")?.parent).toBeNull();
    expect(tree.every((c) => !c.hasChildren)).toBe(true);
  });

  it("puts hand-typed classes (no position) after the imported ones", () => {
    const tree = toClassTree([
      { id: "x", name: "Hand typed", code: null, position: null, relatedId: null },
      ...rows,
    ]);
    expect(tree.at(-1)).toEqual({ name: "Hand typed", code: null, parent: null, hasChildren: false });
  });
});