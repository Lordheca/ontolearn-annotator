import { describe, expect, it } from "vitest";
import { buildAoiPreviews, type AnnotationWithArea } from "../aoi-preview";

const ann = (over: Partial<AnnotationWithArea>): AnnotationWithArea => ({
  author: "USER",
  userId: "user-1",
  confidence: null,
  quality: null,
  createdAt: "2026-10-01T00:00:00Z",
  areaOfInterest: null,
  annotationTypes: [],
  ...over,
});

describe("buildAoiPreviews", () => {
  it("makes one rectangle per region, with its classes in rank order", () => {
    const area = { id: "aoi-1", area: { x: 1, y: 2, width: 3, height: 4 } };
    const previews = buildAoiPreviews([
      ann({
        areaOfInterest: area,
        quality: "high",
        annotationTypes: [
          { rank: 1, classType: { id: "c1", name: "Hexagon" } },
          { rank: 2, classType: { id: "c2", name: "Dendrite" } },
        ],
      }),
    ]);

    expect(previews).toEqual([
      {
        type: "rectangle",
        coordinates: area.area,
        meta: {
          id: "aoi-1",
          annotations: [
            {
              author: "USER",
              userId: "user-1",
              confidence: null,
              quality: "high",
              createdAt: "2026-10-01T00:00:00Z",
              classes: [
                { value: "Hexagon", label: "Hexagon", rank: 1 },
                { value: "Dendrite", label: "Dendrite", rank: 2 },
              ],
            },
          ],
        },
      },
    ]);
  });

  it("draws a polygon when the area is a list of points", () => {
    const [preview] = buildAoiPreviews([ann({ areaOfInterest: { id: "p", area: [[0, 0], [1, 0], [1, 1]] } })]);
    expect(preview.type).toBe("polygon");
  });

  it("groups annotations that share a region and skips those without one", () => {
    const shared = { id: "aoi-1", area: { x: 0, y: 0, width: 1, height: 1 } };
    const previews = buildAoiPreviews([
      ann({ areaOfInterest: shared }),
      ann({ areaOfInterest: shared, author: "ML" }),
      ann({ areaOfInterest: null }), // image-level answer
    ]);
    expect(previews).toHaveLength(1);
    expect(previews[0].meta!.annotations!.map((a) => a.author)).toEqual(["USER", "ML"]);
  });
});