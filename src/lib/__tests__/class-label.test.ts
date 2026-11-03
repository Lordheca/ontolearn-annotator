import { describe, it, expect } from "vitest";
import { classLabel, classLabelWithCode, readTranslations, labelForValue, setTranslation } from "../class-label";

const hexagon = { name: "Hexagon", code: "1.2", translations: { ja: "六角形", fr: "Hexagone" } };

describe("classLabel", () => {
  it("returns the translation for the locale", () => {
    expect(classLabel(hexagon, "ja")).toBe("六角形");
    expect(classLabel(hexagon, "fr")).toBe("Hexagone");
  });

  it("returns the English name in English", () => {
    expect(classLabel(hexagon, "en")).toBe("Hexagon");
  });

  it("accepts a region in the locale", () => {
    expect(classLabel(hexagon, "ja-JP")).toBe("六角形");
  });

  it.each([
    ["no translations", { name: "Hexagon" }],
    ["null translations (database NULL)", { name: "Hexagon", translations: null }],
    ["no translation for this locale", { name: "Hexagon", translations: { fr: "Hexagone" } }],
    ["an empty translation", { name: "Hexagon", translations: { ja: "  " } }],
    ["malformed JSON", { name: "Hexagon", translations: ["六角形"] }],
  ])("falls back to the English name with %s", (_case, c) => {
    expect(classLabel(c, "ja")).toBe("Hexagon");
  });
});

describe("classLabelWithCode", () => {
  it("puts the code before the label", () => {
    expect(classLabelWithCode(hexagon, "ja")).toBe("1.2 六角形");
    expect(classLabelWithCode(hexagon, "en")).toBe("1.2 Hexagon");
  });

  it("shows only the label for a class without a code", () => {
    expect(classLabelWithCode({ name: "Hand typed", code: null }, "ja")).toBe("Hand typed");
  });
});

describe("readTranslations", () => {
  it("keeps only non-empty strings", () => {
    expect(readTranslations({ ja: "六角形", fr: "", es: 3 })).toEqual({ ja: "六角形" });
  });

  it.each([null, undefined, "六角形", 42, ["六角形"]])("returns {} for %j", (value) => {
    expect(readTranslations(value)).toEqual({});
  });
});

describe("labelForValue", () => {
  const classes = [hexagon, { name: "Combination" }];

  it("shows a stored class name as its label", () => {
    expect(labelForValue("Hexagon", classes, "ja")).toBe("六角形");
  });

  it("leaves other values and untranslated classes as they are", () => {
    expect(labelForValue("Good", classes, "ja")).toBe("Good");
    expect(labelForValue("Combination", classes, "ja")).toBe("Combination");
    expect(labelForValue("Hexagon", classes, "en")).toBe("Hexagon");
  });
});

describe("setTranslation", () => {
  it("sets or replaces a locale and keeps the others", () => {
    expect(setTranslation({ fr: "Hexagone" }, "ja", " 六角形 ")).toEqual({ fr: "Hexagone", ja: "六角形" });
    expect(setTranslation({ ja: "古い" }, "ja", "六角形")).toEqual({ ja: "六角形" });
  });

  it("removes the locale when the text is empty", () => {
    expect(setTranslation({ ja: "六角形", fr: "Hexagone" }, "ja", "  ")).toEqual({ fr: "Hexagone" });
    expect(setTranslation(null, "ja", "")).toEqual({});
  });
});