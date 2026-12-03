import { describe, it, expect } from "vitest";
import {
  createExpertAnnotation,
  createMlAnnotation,
  summarizeCategories,
  summarizeFinalCategories,
  currentCategories,
  expertMlDisagree,
  type ImageCategories,
  ExpertAnnotationExistsError,
  type AnnotationWithTypes,
  type PrismaTx,
  resolveExpertCode,
} from "../annotations";
import { ClassTypesClient } from "@/app/projects/[slug]/settings/class-types/class-types-client";
import { buildClassSuggestions, toImageClasses } from "../annotations";

// In-memory stand-in for the two Prisma calls the helpers make.
function makeTx() {
  const rows: any[] = [];
  const tx = {
    annotation: {
      findFirst: async ({ where }: any) =>
        rows.find((row) => Object.keys(where).every((key) => row[key] === where[key])) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `ann-${rows.length + 1}`, ...data };
        rows.push(row);
        return row;
      },
    },
  } as unknown as PrismaTx;
  return { tx, rows };
}

describe("summarizeFinalCategories", () => {
  const hexagon = { id: "class-12", name: "Hexagon", code: "1.2" };
  const dendrite = { id: "class-3", name: "Dendrite", code: "3" };
  const irregular = { id: "class-173", name: "Singular Irregular", code: "1.7.3" };

  const userAnn = (
    createdAt: string,
    classTypes: { id?: string; name: string; code?: string | null }[],
    parentAnnotationId: string | null = null
  ): AnnotationWithTypes => ({
    author: "USER",
    createdAt,
    parentAnnotationId,
    annotationTypes: classTypes.map((classType, i) => ({ rank: i + 1, classType })),
  });

  it("returns an empty list when the image has no human annotation", () => {
    expect(summarizeFinalCategories([])).toEqual([]);
    const expert: AnnotationWithTypes = {
      author: "EXPERT",
      createdAt: "2026-10-01T00:00:00Z",
      annotationTypes: [{ rank: 1, classType: hexagon }],
    };
    const ml: AnnotationWithTypes = {
      author: "ML",
      modelVersion: "epp26-v1",
      createdAt: "2026-10-02T00:00:00Z",
      annotationTypes: [{ rank: 1, confidence: 0.7, classType: dendrite }],
    };
    expect(summarizeFinalCategories([expert, ml])).toEqual([]);
  });

  it("returns the class of a single crystal", () => {
    expect(summarizeFinalCategories([userAnn("2026-10-03T00:00:00Z", [hexagon])])).toEqual([
      { id: "class-12", code: "1.2", name: "Hexagon" },
    ]);
  });

  it("lists two crystals of different classes in drawing order, whatever the input order", () => {
    const first = userAnn("2026-10-03T00:00:00Z", [hexagon]);
    const second = userAnn("2026-10-03T00:01:00Z", [dendrite]);
    const expected = [
      { id: "class-12", code: "1.2", name: "Hexagon" },
      { id: "class-3", code: "3", name: "Dendrite" },
    ];
    expect(summarizeFinalCategories([first, second])).toEqual(expected);
    expect(summarizeFinalCategories([second, first])).toEqual(expected);
  });
  it("does not list sub-section classes", () => {
    const crystal = userAnn("2026-10-03T00:00:00Z", [irregular]);
    const sub1 = userAnn("2026-10-03T00:01:00Z", [hexagon], "ann-1");
    const sub2 = userAnn("2026-10-03T00:02:00Z", [dendrite], "ann-1");
    expect(summarizeFinalCategories([crystal, sub1, sub2])).toEqual([
      { id: "class-173", code: "1.7.3", name: "Singular Irregular" },
    ]);
  });

  it("lists a class only once when several crystals share it", () => {
    const result = summarizeFinalCategories([
      userAnn("2026-10-03T00:00:00Z", [hexagon]),
      userAnn("2026-10-03T00:01:00Z", [hexagon]),
      userAnn("2026-10-03T00:02:00Z", [dendrite]),
    ]);
    expect(result.map((c) => c.name)).toEqual(["Hexagon", "Dendrite"]);
  });

  it("uses the rank-1 class of a ranked choice, whatever the stored order", () => {
    const ranked: AnnotationWithTypes = {
      author: "USER",
      createdAt: "2026-10-03T00:00:00Z",
      parentAnnotationId: null,
      annotationTypes: [
        { rank: 2, classType: dendrite },
        { rank: 1, classType: hexagon },
      ],
    };
    expect(summarizeFinalCategories([ranked])).toEqual([
      { id: "class-12", code: "1.2", name: "Hexagon" },
    ]);
  });

  it("skips a crystal saved without a class", () => {
    const result = summarizeFinalCategories([
      userAnn("2026-10-03T00:00:00Z", []),
      userAnn("2026-10-03T00:01:00Z", [hexagon]),
    ]);
    expect(result.map((c) => c.name)).toEqual(["Hexagon"]);
  });

  it("works when classes have no id or no code", () => {
    const result = summarizeFinalCategories([
      userAnn("2026-10-03T00:00:00Z", [{ name: "No crystal" }]),
      userAnn("2026-10-03T00:01:00Z", [{ name: "No crystal" }]),
      userAnn("2026-10-03T00:02:00Z", [{ name: "Hexagon", code: "1.2" }]),
    ]);
    expect(result).toEqual([
      { id: null, code: null, name: "No crystal" },
      { id: null, code: "1.2", name: "Hexagon" },
    ]);
  });

  it("does not mutate its input", () => {
    const second = userAnn("2026-10-03T00:01:00Z", [dendrite]);
    const first = userAnn("2026-10-03T00:00:00Z", [hexagon]);
    const input = [second, first];
    summarizeFinalCategories(input);
    expect(input).toEqual([second, first]);
  });
});

describe("expertMlDisagree", () => {
  type Cat = { id: string | null; code: string | null; name: string };
  const hexagon: Cat = { id: "class-12", code: "1.2", name: "Hexagon" };
  const fanHexagon: Cat = { id: "class-13", code: "1.3", name: "Fan-like Hexagon" };
  const parent: Cat = { id: "class-17", code: "1.7", name: "Singular" };
  const child: Cat = { id: "class-173", code: "1.7.3", name: "Singular Irregular" };

  const categories = (expert: Cat | null, top: Cat | null): ImageCategories => ({
    expert,
    ml: top
      ? { modelVersion: "epp26-v1", createdAt: new Date("2026-10-02T00:00:00Z"), labels: [{ ...top, confidence: 0.5 }] }
      : null,
  });

  it("is false when expert and model give the same class", () => {
    expect(expertMlDisagree(categories(hexagon, hexagon))).toBe(false);
  });

  it("is true when they give different classes", () => {
    expect(expertMlDisagree(categories(hexagon, fanHexagon))).toBe(true);
  });

  it("treats a parent and its child as different classes", () => {
    expect(expertMlDisagree(categories(parent, child))).toBe(true);
  });

  it("is false when either side is missing", () => {
    expect(expertMlDisagree(categories(null, hexagon))).toBe(false);
    expect(expertMlDisagree(categories(hexagon, null))).toBe(false);
    expect(expertMlDisagree(categories(null, null))).toBe(false);
  });

  it("only looks at the model's first label", () => {
    const c = categories(hexagon, fanHexagon);
    c.ml!.labels.push({ ...hexagon, confidence: 0.3 });
    expect(expertMlDisagree(c)).toBe(true);
  });

  it("falls back to code and name when ids are missing", () => {
    const noId = (c: Cat): Cat => ({ ...c, id: null });
    expect(expertMlDisagree(categories(noId(hexagon), noId(hexagon)))).toBe(false);
    expect(expertMlDisagree(categories(noId(hexagon), noId(fanHexagon)))).toBe(true);
  });
});

describe("createExpertAnnotation", () => {
  it("creates an image-level EXPERT annotation with one rank-1 class", async () => {
    const { tx, rows } = makeTx();
    await createExpertAnnotation(tx, "file-1", "class-a");

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ dataFileId: "file-1", author: "EXPERT" });
    expect(rows[0].areaOfInterestId).toBeUndefined();
    expect(rows[0].annotationTypes.create).toEqual([{ classTypeId: "class-a", rank: 1 }]);
  });

  it("refuses a second expert annotation on the same image", async () => {
    const { tx, rows } = makeTx();
    await createExpertAnnotation(tx, "file-1", "class-a");

    await expect(createExpertAnnotation(tx, "file-1", "class-b")).rejects.toBeInstanceOf(
      ExpertAnnotationExistsError
    );
    expect(rows).toHaveLength(1);
  });

  it("allows expert annotations on different images", async () => {
    const { tx, rows } = makeTx();
    await createExpertAnnotation(tx, "file-1", "class-a");
    await createExpertAnnotation(tx, "file-2", "class-a");
    expect(rows).toHaveLength(2);
  });

  it("is not blocked by an ML annotation on the same image", async () => {
    const { tx, rows } = makeTx();
    await createMlAnnotation(tx, "file-1", "v1", [{ classTypeId: "class-a", confidence: 0.9 }]);
    await createExpertAnnotation(tx, "file-1", "class-a");
    expect(rows).toHaveLength(2);
  });
});

describe("createMlAnnotation", () => {
  const labels = [
    { classTypeId: "class-b", confidence: 0.2 },
    { classTypeId: "class-a", confidence: 0.6 },
    { classTypeId: "class-c", confidence: 0.1 },
  ];

  it("ranks labels by confidence and copies the top confidence to the annotation", async () => {
    const { tx, rows } = makeTx();
    await createMlAnnotation(tx, "file-1", "epp26-v1", labels);

    expect(rows[0]).toMatchObject({
      dataFileId: "file-1",
      author: "ML",
      modelVersion: "epp26-v1",
      confidence: 0.6,
    });
    expect(rows[0].annotationTypes.create).toEqual([
      { classTypeId: "class-a", rank: 1, confidence: 0.6 },
      { classTypeId: "class-b", rank: 2, confidence: 0.2 },
      { classTypeId: "class-c", rank: 3, confidence: 0.1 },
    ]);
  });

  it("is idempotent per image and model version", async () => {
    const { tx, rows } = makeTx();
    const first = await createMlAnnotation(tx, "file-1", "epp26-v1", labels);
    const second = await createMlAnnotation(tx, "file-1", "epp26-v1", labels);

    expect(rows).toHaveLength(1);
    expect(second.id).toBe(first.id);
  });

  it("keeps the old prediction when a new model version predicts the same image", async () => {
    const { tx, rows } = makeTx();
    await createMlAnnotation(tx, "file-1", "epp26-v1", labels);
    await createMlAnnotation(tx, "file-1", "epp26-v2", labels);
    expect(rows.map((row) => row.modelVersion)).toEqual(["epp26-v1", "epp26-v2"]);
  });

  it("rejects invalid input without writing", async () => {
    const { tx, rows } = makeTx();
    const one = { classTypeId: "class-a", confidence: 0.5 };

    await expect(createMlAnnotation(tx, "file-1", " ", [one])).rejects.toThrow(/modelVersion/);
    await expect(createMlAnnotation(tx, "file-1", "v1", [])).rejects.toThrow(/1 to 3 labels/);
    await expect(
      createMlAnnotation(tx, "file-1", "v1", [...labels, { classTypeId: "class-d", confidence: 0.05 }])
    ).rejects.toThrow(/1 to 3 labels/);
    await expect(
      createMlAnnotation(tx, "file-1", "v1", [{ classTypeId: "class-a", confidence: 1.2 }])
    ).rejects.toThrow(/between 0 and 1/);
    await expect(
      createMlAnnotation(tx, "file-1", "v1", [{ classTypeId: "class-a", confidence: NaN }])
    ).rejects.toThrow(/between 0 and 1/);
    await expect(createMlAnnotation(tx, "file-1", "v1", [one, one])).rejects.toThrow(/same class twice/);

    expect(rows).toHaveLength(0);
  });
});

describe("summarizeCategories", () => {
  const expert: AnnotationWithTypes = {
    author: "EXPERT",
    createdAt: new Date("2026-10-01T00:00:00Z"),
    annotationTypes: [{ rank: 1, classType: { name: "Beautiful", code: "1.7.3" } }],
  };
  const ml = (modelVersion: string, createdAt: string): AnnotationWithTypes => ({
    author: "ML",
    modelVersion,
    createdAt,
    annotationTypes: [
      { rank: 2, confidence: 0.2, classType: { name: "Polygonal", code: "1.5" } },
      { rank: 1, confidence: 0.6, classType: { name: "Beautiful", code: "1.7.3" } },
      { rank: 3, confidence: 0.1, classType: { name: "No crystal" } },
    ],
  });
  const user: AnnotationWithTypes = {
    author: "USER",
    createdAt: new Date("2026-10-03T00:00:00Z"),
    annotationTypes: [{ rank: 1, classType: { name: "Singular Irregular" } }],
  };

  it("returns nulls when there is nothing to show", () => {
    expect(summarizeCategories([])).toEqual({ expert: null, ml: null });
    expect(summarizeCategories([user])).toEqual({ expert: null, ml: null });
  });

  it("returns the expert category", () => {
    expect(summarizeCategories([user, expert]).expert).toEqual({ id: null, code: "1.7.3", name: "Beautiful" });
  });

  it("returns ML labels in rank order, with a null code when the class has none", () => {
    const result = summarizeCategories([ml("epp26-v1", "2026-10-02T00:00:00Z")]);
    expect(result.expert).toBeNull();
    expect(result.ml?.modelVersion).toBe("epp26-v1");
    expect(result.ml?.labels).toEqual([
      { id: null, code: "1.7.3", name: "Beautiful", confidence: 0.6 },
      { id: null, code: "1.5", name: "Polygonal", confidence: 0.2 },
      { id: null, code: null, name: "No crystal", confidence: 0.1 },
    ]);
  });

  it("picks the newest ML annotation, whatever the input order", () => {
    const older = ml("epp26-v1", "2026-10-02T00:00:00Z");
    const newer = ml("epp26-v2", "2026-10-05T00:00:00Z");
    expect(summarizeCategories([newer, older]).ml?.modelVersion).toBe("epp26-v2");
    expect(summarizeCategories([older, newer]).ml?.modelVersion).toBe("epp26-v2");
    expect(summarizeCategories([older, newer]).ml?.createdAt).toEqual(new Date("2026-10-05T00:00:00Z"));
  });

  it("does not mutate its input", () => {
    const input = [ml("epp26-v1", "2026-10-02T00:00:00Z")];
    summarizeCategories(input);
    expect(input[0].annotationTypes.map((t) => t.rank)).toEqual([2, 1, 3]);
  });
});

describe("resolveExpertCode", () => {
  const classes = [
    { id: "class-173", projectId: "project-a", code: "1.7.3", status: "ACTIVE" },
    { id: "class-17", projectId: "project-a", code: "1.7", status: "ACTIVE" },
    { id: "class-old", projectId: "project-a", code: "9", status: "INACTIVE" },
    { id: "class-b", projectId: "project-b", code: "2.1", status: "ACTIVE" },
  ];
  const db = {
    classType: {
      findFirst: async ({ where }: any) =>
        classes.find(
          (c) =>
            c.projectId === where.projectId && c.code === where.code && c.status === where.status
        ) ?? null,
    },
  } as unknown as Pick<PrismaTx, "classType">;

  it("finds an active class of the project by its code", async () => {
    expect(await resolveExpertCode(db, "project-a", "1.7.3")).toEqual({
      status: "FOUND",
      code: "1.7.3",
      classTypeId: "class-173",
    });
  });

  it("accepts a parent class as well as a leaf", async () => {
    expect(await resolveExpertCode(db, "project-a", "1.7")).toMatchObject({
      status: "FOUND",
      classTypeId: "class-17",
    });
  });

  it("ignores spaces around the code", async () => {
    expect(await resolveExpertCode(db, "project-a", " 1.7.3 ")).toMatchObject({ status: "FOUND" });
  });

  it("reports a code that is not a class of the project", async () => {
    expect(await resolveExpertCode(db, "project-a", "9.9")).toEqual({
      status: "UNKNOWN",
      code: "9.9",
    });
  });

  it("does not use a class of another project", async () => {
    expect(await resolveExpertCode(db, "project-a", "2.1")).toEqual({
      status: "UNKNOWN",
      code: "2.1",
    });
  });

  it("does not use a class that is not active", async () => {
    expect(await resolveExpertCode(db, "project-a", "9")).toEqual({ status: "UNKNOWN", code: "9" });
  });

  it("treats a missing or blank code as absent", async () => {
    expect(await resolveExpertCode(db, "project-a", null)).toEqual({ status: "ABSENT" });
    expect(await resolveExpertCode(db, "project-a", undefined)).toEqual({ status: "ABSENT" });
    expect(await resolveExpertCode(db, "project-a", "   ")).toEqual({ status: "ABSENT" });
  });
});

describe("buildClassSuggestions", () => {
  const expert = (name: string): ImageCategories["expert"] => ({ code: null, name });
  const ml = (...labels: [string, number][]): ImageCategories["ml"] => ({
    modelVersion: "epp26-v1",
    createdAt: new Date("2026-10-09T00:00:00Z"),
    labels: labels.map(([name, confidence]) => ({ code: null, name, confidence })),
  });

  it("returns nothing when the image has no categories", () => {
    expect(buildClassSuggestions({ expert: null, ml: null })).toEqual([]);
  });

  it("puts the expert class first, then the ML labels in rank order", () => {
    const result = buildClassSuggestions({
      expert: expert("Hexagon"),
      ml: ml(["Dendrite Hexagon", 0.71], ["Combination", 0.2], ["No crystal", 0.05]),
    });
    expect(result).toEqual([
      { name: "Hexagon", expert: true, ml: null },
      { name: "Dendrite Hexagon", expert: false, ml: { rank: 1, confidence: 0.71 } },
      { name: "Combination", expert: false, ml: { rank: 2, confidence: 0.2 } },
      { name: "No crystal", expert: false, ml: { rank: 3, confidence: 0.05 } },
    ]);
  });

  it("lists a class given by both sources once, with both marked", () => {
    const result = buildClassSuggestions({
      expert: expert("Deficient Hexagonal"),
      ml: ml(["Hexagon", 0.6], ["Deficient Hexagonal", 0.3]),
    });
    expect(result).toEqual([
      { name: "Deficient Hexagonal", expert: true, ml: { rank: 2, confidence: 0.3 } },
      { name: "Hexagon", expert: false, ml: { rank: 1, confidence: 0.6 } },
    ]);
  });

  it("works with only one of the two sources", () => {
    expect(buildClassSuggestions({ expert: expert("Hexagon"), ml: null })).toEqual([
      { name: "Hexagon", expert: true, ml: null },
    ]);
    expect(buildClassSuggestions({ expert: null, ml: ml(["Combination", 0.5]) })).toEqual([
      { name: "Combination", expert: false, ml: { rank: 1, confidence: 0.5 } },
    ]);
  });

  it("toImageClasses adds the expert class name", () => {
    expect(toImageClasses({ expert: expert("Hexagon"), ml: null })).toEqual({
      expert: "Hexagon",
      suggestions: [{ name: "Hexagon", expert: true, ml: null }],
    });
    expect(toImageClasses({ expert: null, ml: null })).toEqual({ expert: null, suggestions: [] });
  });
});

describe("translations for display (F1-06)", () => {
  const hexagon = { id: "c12", code: "1.2", name: "Hexagon", translations: { ja: "六角形" } };

  it("summarizeCategories carries the class translations", () => {
    const categories = summarizeCategories([
      { author: "EXPERT", createdAt: "2026-11-01", annotationTypes: [{ rank: 1, classType: hexagon }] },
      { author: "ML", modelVersion: "v1", createdAt: "2026-11-01", annotationTypes: [{ rank: 1, confidence: 0.9, classType: hexagon }] },
    ]);
    expect(categories.expert?.translations).toEqual({ ja: "六角形" });
    expect(categories.ml?.labels[0]?.translations).toEqual({ ja: "六角形" });
  });

  it("summarizeFinalCategories carries the class translations", () => {
    const finals = summarizeFinalCategories([
      { author: "USER", createdAt: "2026-11-01", parentAnnotationId: null, annotationTypes: [{ rank: 1, classType: hexagon }] },
    ]);
    expect(finals).toEqual([{ id: "c12", code: "1.2", name: "Hexagon", translations: { ja: "六角形" } }]);
  });
});

describe("currentCategories (F1-22)", () => {
  const hexagon = { id: "class-12", name: "Hexagon", code: "1.2" };
  const dendrite = { id: "class-3", name: "Dendrite", code: "3" };
  const upload: AnnotationWithTypes = {
    author: "EXPERT",
    createdAt: "2026-10-01T00:00:00Z",
    annotationTypes: [{ rank: 1, classType: hexagon }],
  };
  const ml: AnnotationWithTypes = {
    author: "ML",
    modelVersion: "epp26-v1",
    createdAt: "2026-10-02T00:00:00Z",
    annotationTypes: [{ rank: 1, confidence: 0.7, classType: dendrite }],
  };
  const crystal = (classType: { id: string; name: string; code: string }): AnnotationWithTypes => ({
    author: "USER",
    createdAt: "2026-10-03T00:00:00Z",
    parentAnnotationId: null,
    annotationTypes: [{ rank: 1, classType }],
  });
  const current = (list: AnnotationWithTypes[]) =>
    currentCategories(summarizeFinalCategories(list), summarizeCategories(list));

  it("not annotated: the category given at upload", () => {
    expect(current([upload, ml])).toEqual([{ id: "class-12", code: "1.2", name: "Hexagon" }]);
  });

  it("annotated: the annotator's categories, also when they differ from the upload", () => {
    expect(current([upload, ml, crystal(hexagon)]).map((c) => c.name)).toEqual(["Hexagon"]);
    expect(current([upload, ml, crystal(dendrite)]).map((c) => c.name)).toEqual(["Dendrite"]);
  });

  it("neither annotated nor labelled at upload: none (an ML suggestion is never current)", () => {
    expect(current([])).toEqual([]);
    expect(current([ml])).toEqual([]);
  });

  it("an upload category without id: id null", () => {
    expect(currentCategories([], { expert: { code: "1.2", name: "Hexagon" } })).toEqual([
      { id: null, code: "1.2", name: "Hexagon", translations: undefined },
    ]);
  });
});
