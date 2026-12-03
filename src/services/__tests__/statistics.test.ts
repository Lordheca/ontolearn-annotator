import { describe, it, expect, vi } from "vitest";
import type { AnnotationWithTypes } from "@/lib/annotations";

// Only the counting is tested: the database and the ABAC guards are not needed for it.
vi.mock("@/lib/prisma", () => ({ default: {} }));
vi.mock("@/lib/abac-guards", () => ({ requireRead: vi.fn() }));

import { countCategories, currentModelVersion } from "../statistics";

const hexagon = { id: "class-12", name: "Hexagon", code: "1.2" };
const dendrite = { id: "class-3", name: "Dendrite", code: "3" };

const upload = (classType: typeof hexagon): AnnotationWithTypes => ({
    author: "EXPERT",
    createdAt: "2026-10-01T00:00:00Z",
    annotationTypes: [{ rank: 1, classType }],
});
const crystal = (classType: typeof hexagon, parentAnnotationId: string | null = null): AnnotationWithTypes => ({
    author: "USER",
    createdAt: "2026-10-03T00:00:00Z",
    parentAnnotationId,
    annotationTypes: [{ rank: 1, classType }],
});
const ml = (classType: typeof hexagon, modelVersion = "v2", createdAt = "2026-10-02T00:00:00Z"): AnnotationWithTypes => ({
    author: "ML",
    modelVersion,
    createdAt,
    annotationTypes: [{ rank: 1, confidence: 0.7, classType }],
});
const image = (...annotations: AnnotationWithTypes[]) => ({ annotations });

describe("countCategories (F1-22: current categories)", () => {
    it("an image with only an upload label counts under that label", () => {
        const counts = countCategories([image(upload(hexagon))], null);
        expect(counts.countByClassId.get("class-12")).toBe(1);
        expect(counts.withCurrent).toBe(1);
    });

    it("an annotated image counts under the annotator's class, not its upload label", () => {
        const counts = countCategories([image(upload(hexagon), crystal(dendrite))], null);
        expect(counts.countByClassId.get("class-3")).toBe(1);
        expect(counts.countByClassId.has("class-12")).toBe(false);
    });

    it("each class once per image; each image once in withCurrent", () => {
        const counts = countCategories(
            [image(crystal(hexagon), crystal(hexagon), crystal(dendrite)), image(crystal(hexagon))],
            null,
        );
        expect(counts.countByClassId.get("class-12")).toBe(2);
        expect(counts.countByClassId.get("class-3")).toBe(1);
        expect(counts.withCurrent).toBe(2);
    });

    it("sub-categories do not count as the image's category", () => {
        const counts = countCategories([image(crystal(hexagon), crystal(dendrite, "ann-parent"))], null);
        expect(counts.countByClassId.has("class-3")).toBe(false);
    });

    it("an ML suggestion is never a current category; it counts in the ML chart", () => {
        const counts = countCategories([image(ml(dendrite)), image()], "v2");
        expect(counts.withCurrent).toBe(0);
        expect(counts.countByClassId.size).toBe(0);
        expect(counts.mlCountByClassId.get("class-3")).toBe(1);
        expect(counts.classified).toBe(1);
    });

    it("only the current model version's predictions count", () => {
        const counts = countCategories([image(ml(dendrite, "v1"))], "v2");
        expect(counts.classified).toBe(0);
        expect(counts.mlCountByClassId.size).toBe(0);
    });
});

describe("currentModelVersion", () => {
    it("is the version of the newest ML prediction", () => {
        const files = [
            image(ml(hexagon, "v1", "2026-10-01T00:00:00Z")),
            image(ml(hexagon, "v2", "2026-10-05T00:00:00Z")),
        ];
        expect(currentModelVersion(files)).toBe("v2");
    });

    it("is null without ML predictions", () => {
        expect(currentModelVersion([image(upload(hexagon), crystal(dendrite))])).toBeNull();
    });
});
