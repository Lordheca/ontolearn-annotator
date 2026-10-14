import { describe, it, expect } from "vitest";
import { keepLatestAnswers } from "../workflow-answers";

const area = { type: "area", payload: { coordinates: { x: 1 } } };
const choice = (payload: unknown) => ({ type: "choice", payload });

describe("keepLatestAnswers", () => {
  it("keeps only the refined class when the same field is answered twice", () => {
    const parent = choice({ crystal: { class: "Singular Irregular" } });
    const child = choice({ crystal: { class: "Deficient Hexagonal" } });
    expect(keepLatestAnswers([area, parent, child])).toEqual([area, child]);
  });

  it("keeps the parent when it is chosen again as 'no more specific'", () => {
    const first = choice({ crystal: { class: "Singular Irregular" } });
    const kept = choice({ crystal: { class: "Singular Irregular" } });
    expect(keepLatestAnswers([area, first, kept])).toEqual([area, kept]);
  });

  it("keeps answers to different fields", () => {
    const cls = choice({ crystal: { class: "Hexagon" } });
    const quality = choice({ crystal: { quality: "high" } });
    expect(keepLatestAnswers([area, cls, quality])).toEqual([area, cls, quality]);
  });

  it("never drops multi_choice answers or answers without a field", () => {
    const ranked = { type: "multi_choice", payload: { subsection: { classes: ["A", "B"] } } };
    const rankedAgain = { type: "multi_choice", payload: { subsection: { classes: ["C"] } } };
    const empty = choice({});
    expect(keepLatestAnswers([ranked, rankedAgain, empty, choice({})])).toHaveLength(4);
  });
});