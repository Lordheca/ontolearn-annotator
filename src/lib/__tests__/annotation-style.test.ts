import { describe, it, expect } from "vitest";
import {
  CLASS_PALETTE,
  NEUTRAL_COLOR,
  classColor,
  levelStyle,
  regionsFromAnnotations,
  styleRegions,
  type StyledClass,
} from "../annotation-style";
import type { LoggedEvent } from "../workflow-engine/event-log";

const classes: StyledClass[] = [
  { code: "1", name: "Singular Regular" },
  { code: "1.2", name: "Hexagon" },
  { code: "1.7", name: "Singular Irregular" },
  { code: "1.7.3", name: "Deficient Hexagonal" },
];

describe("classColor", () => {
  it("gives the same colour to the same class, whatever object is passed", () => {
    const a = classColor({ code: "1.2", name: "Hexagon" }, classes);
    const b = classColor(classes[1], classes);
    expect(a).toBe(b);
  });

  it("follows the order of the class list", () => {
    expect(classColor(classes[0], classes)).toBe(CLASS_PALETTE[0]);
    expect(classColor(classes[1], classes)).toBe(CLASS_PALETTE[1]);
    expect(classColor(classes[3], classes)).toBe(CLASS_PALETTE[3]);
  });

  it("gives different classes different colours", () => {
    const colours = classes.map((c) => classColor(c, classes));
    expect(new Set(colours).size).toBe(classes.length);
  });

  it("does not change existing colours when a class is added at the end", () => {
    const before = classColor(classes[2], classes);
    const after = classColor(classes[2], [...classes, { code: "3", name: "New class" }]);
    expect(after).toBe(before);
  });

  it("works for classes without codes", () => {
    const noCodes: StyledClass[] = [
      { code: null, name: "Round" },
      { code: null, name: "Square" },
    ];
    expect(classColor(noCodes[1], noCodes)).toBe(CLASS_PALETTE[1]);
  });

  it("uses the neutral colour for no class or an unknown class", () => {
    expect(classColor(null, classes)).toBe(NEUTRAL_COLOR);
    expect(classColor({ code: null, name: "Not a class" }, classes)).toBe(NEUTRAL_COLOR);
  });

  it("never uses the neutral colour for a real class", () => {
    expect(CLASS_PALETTE).not.toContain(NEUTRAL_COLOR);
  });

  it("repeats the palette when there are more classes than colours", () => {
    const many: StyledClass[] = Array.from({ length: CLASS_PALETTE.length + 1 }, (_, i) => ({
      code: null,
      name: `Class ${i}`,
    }));
    expect(classColor(many[CLASS_PALETTE.length], many)).toBe(CLASS_PALETTE[0]);
  });
});

describe("levelStyle", () => {
  it("draws crystals solid and thicker than sub-sections", () => {
    const crystal = levelStyle("crystal");
    const subsection = levelStyle("subsection");
    expect(crystal.dash).toBeNull();
    expect(subsection.dash).not.toBeNull();
    expect(crystal.strokeWidth).toBeGreaterThan(subsection.strokeWidth);
  });
});

describe("regionsFromAnnotations", () => {
  const LOOP = "subsection_loop";
  const known = new Set(["Hexagon", "Dendrite", "Singular Irregular", "Deficient Hexagonal"]);

  let n = 0;
  const event = (
    type: LoggedEvent["type"],
    payload: unknown,
    parentState?: string,
    stateId = "step"
  ): LoggedEvent => ({
    id: `e${n++}`,
    stateId,
    type,
    timestamp: new Date(2026, 9, 19).toISOString(),
    payload,
    parentState,
  });

  const area = (x: number, parentState?: string) =>
    event("area", { coordinates: { x, y: 0, w: 10, h: 10 } }, parentState);
  const crystalClass = (name: string) => event("choice", { crystal: { class: name } });
  const subClass = (name: string) => event("choice", { subsection: { class: name } }, LOOP);
  const quality = (value: string) => event("choice", { crystal: { quality: value } });
  const addAnother = (answer: boolean) => event("yes_no", { answer }, LOOP, "__loop_check");

  it("returns nothing for an empty log", () => {
    expect(regionsFromAnnotations([], known)).toEqual([]);
  });

  it("one crystal: one solid region with its class, id and coordinates", () => {
    const a = area(1);
    const regions = regionsFromAnnotations([a, crystalClass("Hexagon")], known);
    expect(regions).toEqual([
      { id: a.id, coordinates: { x: 1, y: 0, w: 10, h: 10 }, level: "crystal", className: "Hexagon" },
    ]);
  });

  it("two crystals: two regions in order, each with its own class", () => {
    const regions = regionsFromAnnotations(
      [area(1), crystalClass("Hexagon"), area(2), crystalClass("Dendrite")],
      known
    );
    expect(regions.map((r) => [r.level, r.className])).toEqual([
      ["crystal", "Hexagon"],
      ["crystal", "Dendrite"],
    ]);
  });

  it("an irregular crystal with two sub-sections: refined class wins, loop answers skipped", () => {
    const regions = regionsFromAnnotations(
      [
        area(1),
        crystalClass("Singular Irregular"),
        crystalClass("Deficient Hexagonal"), // refinement rewrites the same field
        area(2, LOOP),
        subClass("Hexagon"),
        addAnother(true),
        area(3, LOOP),
        subClass("Dendrite"),
        addAnother(false),
      ],
      known
    );
    expect(regions.map((r) => [r.level, r.className])).toEqual([
      ["crystal", "Deficient Hexagonal"],
      ["subsection", "Hexagon"],
      ["subsection", "Dendrite"],
    ]);
  });

  it("a region whose class is not chosen yet has no class", () => {
    const regions = regionsFromAnnotations([area(1), crystalClass("Hexagon"), area(2)], known);
    expect(regions[1].className).toBeNull();
  });

  it("a quality answer is never taken as the class", () => {
    const regions = regionsFromAnnotations([area(1), quality("high")], known);
    expect(regions[0].className).toBeNull();

    const withBoth = regionsFromAnnotations([area(1), crystalClass("Hexagon"), quality("high")], known);
    expect(withBoth[0].className).toBe("Hexagon");
  });

  it("a ranked multi-choice gives its first class", () => {
    const regions = regionsFromAnnotations(
      [area(1), event("multi_choice", { crystal: { classes: ["Dendrite", "Hexagon"] } })],
      known
    );
    expect(regions[0].className).toBe("Dendrite");
  });

  it("an image-level answer before the first area does not become a region or a class", () => {
    const regions = regionsFromAnnotations([crystalClass("Hexagon"), area(1)], known);
    expect(regions).toHaveLength(1);
    expect(regions[0].className).toBeNull();
  });
});

describe("styleRegions", () => {
  const region = (className: string | null, level: "crystal" | "subsection" = "crystal") => ({
    id: "r",
    coordinates: { x: 0, y: 0, width: 10, height: 10 },
    level,
    className,
  });

  it("labels a class with its code and name, in its colour, solid for a crystal", () => {
    const [styled] = styleRegions([region("Hexagon")], classes);
    expect(styled.label).toBe("1.2 Hexagon");
    expect(styled.color).toBe(CLASS_PALETTE[1]);
    expect(styled.dash).toBeNull();
  });

  it("draws a sub-section dashed", () => {
    const [styled] = styleRegions([region("Hexagon", "subsection")], classes);
    expect(styled.dash).not.toBeNull();
  });

  it("gives a region without a class the neutral colour and no label", () => {
    const [styled] = styleRegions([region(null)], classes);
    expect(styled.color).toBe(NEUTRAL_COLOR);
    expect(styled.label).toBeNull();
  });

  it("labels a class without a code with its name only", () => {
    const noCodes: StyledClass[] = [{ code: null, name: "Round" }];
    const [styled] = styleRegions([region("Round")], noCodes);
    expect(styled.label).toBe("Round");
    expect(styled.color).toBe(CLASS_PALETTE[0]);
  });

  it("labels a region in the user's language, with the same colour, falling back to English", () => {
  const withJa: StyledClass[] = classes.map((c) =>
    c.name === "Hexagon" ? { ...c, translations: { ja: "六角形" } } : c
  );
  const styled = styleRegions([region("Hexagon"), region("Singular Irregular")], withJa, "ja");
  expect(styled.map((r) => r.label)).toEqual(["1.2 六角形", "1.7 Singular Irregular"]);
  expect(styled[0]!.color).toBe(styleRegions([region("Hexagon")], classes)[0]!.color);
  });
});
