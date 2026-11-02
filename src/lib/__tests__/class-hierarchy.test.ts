import { describe, it, expect } from "vitest";
import { toClassTree, type ClassRow } from "../class-hierarchy";
import { selectClassOptions, ClassNode, suggestionsForStep } from "../class-hierarchy";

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

  it("carries each class's translations, and omits them for a class without any", () => {
    const tree = toClassTree([
      { id: "c12", name: "Hexagon", code: "1.2", position: 2, relatedId: null, translations: { ja: "六角形" } },
      { id: "x", name: "Hand typed", code: null, position: null, relatedId: null, translations: null },
    ]);
    expect(tree[0]).toEqual({
      name: "Hexagon",
      code: "1.2",
      parent: null,
      hasChildren: false,
      translations: { ja: "六角形" },
    });
    expect(tree[1]).not.toHaveProperty("translations");
  });
});

describe("selectClassOptions", () => {
  // As /classes?format=tree&exclude=No crystal returns it, trimmed.
  const tree: ClassNode[] = [
    { name: "Hexagon", code: "1.2", parent: null, hasChildren: false },
    { name: "Dendrite Hexagon", code: "1.4", parent: null, hasChildren: false },
    { name: "Singular Irregular", code: "1.7", parent: null, hasChildren: true },
    { name: "Simple Plate", code: "1.7.1", parent: "Singular Irregular", hasChildren: false },
    { name: "Deficient Hexagonal", code: "1.7.3", parent: "Singular Irregular", hasChildren: false },
    { name: "Combination", code: "2.1", parent: null, hasChildren: false },
    { name: "Multiple Irregulars", code: "2.4", parent: null, hasChildren: true },
    { name: "Multiple Simple Plates", code: "2.4.1", parent: "Multiple Irregulars", hasChildren: false },
  ];
  const classStep = { level: "top" as const, filterByExpert: true };
  const allTop = ["Hexagon", "Dendrite Hexagon", "Singular Irregular", "Combination", "Multiple Irregulars"];
  const pick = (expertClass: string | null, showAll = false) =>
    selectClassOptions(tree, classStep, { expertClass, data: {}, showAll });

  it("expert regular: only the top-level classes without children", () => {
    expect(pick("Hexagon")).toEqual({
      names: ["Hexagon", "Dendrite Hexagon", "Combination"],
      keptParent: null,
      filtered: true,
    });
  });

  it("expert irregular, parent or child: both irregular parents", () => {
    const irregulars = { names: ["Singular Irregular", "Multiple Irregulars"], keptParent: null, filtered: true };
    expect(pick("Singular Irregular")).toEqual(irregulars);
    expect(pick("Deficient Hexagonal")).toEqual(irregulars);
    expect(pick("Multiple Simple Plates")).toEqual(irregulars);
  });

  it("no filter without an expert class, for one not in the tree, or with showAll", () => {
    expect(pick(null)).toEqual({ names: allTop, keptParent: null, filtered: false });
    expect(pick("No crystal")).toEqual({ names: allTop, keptParent: null, filtered: false });
    expect(pick("Hexagon", true)).toEqual({ names: allTop, keptParent: null, filtered: false });
  });

  it("level top without filterByExpert ignores the expert class", () => {
    expect(selectClassOptions(tree, { level: "top" }, { expertClass: "Hexagon", data: {} }).names).toEqual(allTop);
  });

  it("childrenOf: the children of the class in data, with the parent first if kept", () => {
    const data = { crystal: { class: "Singular Irregular" } };
    expect(
      selectClassOptions(tree, { childrenOf: "crystal.class", includeParent: true }, { expertClass: null, data })
    ).toEqual({
      names: ["Singular Irregular", "Simple Plate", "Deficient Hexagonal"],
      keptParent: "Singular Irregular",
      filtered: false,
    });
    expect(
      selectClassOptions(tree, { childrenOf: "crystal.class" }, { expertClass: null, data }).names
    ).toEqual(["Simple Plate", "Deficient Hexagonal"]);
  });

  it("childrenOf with nothing usable in data gives no options", () => {
    const rules = { childrenOf: "crystal.class", includeParent: true };
    expect(selectClassOptions(tree, rules, { expertClass: null, data: {} }).names).toEqual([]);
    expect(
      selectClassOptions(tree, rules, { expertClass: null, data: { crystal: { class: "Unknown" } } }).names
    ).toEqual([]);
  });

  it("without rules: every class", () => {
    expect(selectClassOptions(tree, {}, { expertClass: "Hexagon", data: {} }).names).toHaveLength(tree.length);
  });
});

describe("suggestionsForStep", () => {
  const tree: ClassNode[] = [
    { name: "Hexagon", code: "1.2", parent: null, hasChildren: false },
    { name: "Singular Irregular", code: "1.7", parent: null, hasChildren: true },
    { name: "Simple Plate", code: "1.7.1", parent: "Singular Irregular", hasChildren: false },
    { name: "Deficient Hexagonal", code: "1.7.3", parent: "Singular Irregular", hasChildren: false },
    { name: "Multiple Irregulars", code: "2.4", parent: null, hasChildren: true },
  ];
  const expert = (name: string) => ({ name, expert: true, ml: null });
  const model = (name: string, rank: number, confidence: number) => ({
    name,
    expert: false,
    ml: { rank, confidence },
  });

  it("offers suggestions that are options, expert first", () => {
    expect(
      suggestionsForStep([expert("Hexagon"), model("Singular Irregular", 1, 0.7)], ["Hexagon", "Singular Irregular"], tree)
    ).toEqual([
      { value: "Hexagon", sources: [{ by: "expert", confidence: null, via: null }] },
      { value: "Singular Irregular", sources: [{ by: "model", confidence: 0.7, via: null }] },
    ]);
  });

  it("offers a child through its parent, and merges sources that land on the same option", () => {
    const result = suggestionsForStep(
      [expert("Deficient Hexagonal"), model("Simple Plate", 1, 0.64)],
      ["Singular Irregular", "Multiple Irregulars"],
      tree
    );
    expect(result).toEqual([
      {
        value: "Singular Irregular",
        sources: [
          { by: "expert", confidence: null, via: "Deficient Hexagonal" },
          { by: "model", confidence: 0.64, via: "Simple Plate" },
        ],
      },
    ]);
  });

  it("marks a class given by both sources with both", () => {
    const both = { name: "Hexagon", expert: true, ml: { rank: 2, confidence: 0.3 } };
    expect(suggestionsForStep([both], ["Hexagon"], tree)).toEqual([
      {
        value: "Hexagon",
        sources: [
          { by: "expert", confidence: null, via: null },
          { by: "model", confidence: 0.3, via: null },
        ],
      },
    ]);
  });

  it("drops suggestions that are neither an option nor the child of one", () => {
    expect(suggestionsForStep([model("Hexagon", 1, 0.9)], ["Singular Irregular"], tree)).toEqual([]);
    expect(suggestionsForStep([model("No crystal", 1, 0.9)], ["Hexagon"], tree)).toEqual([]);
  });

  it("without a tree, only exact matches", () => {
    expect(suggestionsForStep([expert("Simple Plate")], ["Singular Irregular"], [])).toEqual([]);
    expect(suggestionsForStep([expert("Simple Plate")], ["Simple Plate"], [])).toHaveLength(1);
  });
});