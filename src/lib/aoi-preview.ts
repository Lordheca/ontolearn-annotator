// The regions of an image's annotations, in the shape AoiPreviewModal draws. Shared by the
// Annotations table ("View") and the Annotator page of an image annotated before ticket 7c.
// Pure, so it can be tested without React.

type Rectangle = { x: number; y: number; width: number; height: number };

export type AoiPreviewAnnotation = {
  author?: string;
  userId?: string | null;
  confidence?: number | null;
  quality?: string | null;
  createdAt?: string | Date;
  classes?: Array<{ value: string; label?: string; rank: number }>;
};

export type AoiPreview =
  | { type: "rectangle"; coordinates: Rectangle; meta?: { id?: string; annotations?: AoiPreviewAnnotation[] } }
  | { type: "polygon"; coordinates: number[][]; meta?: { id?: string; annotations?: AoiPreviewAnnotation[] } };

export type AnnotationWithArea = {
  author: string;
  userId: string | null;
  confidence: number | null;
  quality: string | null;
  createdAt: Date | string;
  areaOfInterest: unknown;
  annotationTypes?: Array<{ rank: number; classType: unknown }>;
};

/** One entry per AreaOfInterest, with every annotation drawn on it. Annotations without a region are skipped. */
export function buildAoiPreviews(annotations: AnnotationWithArea[]): AoiPreview[] {
  const aoiMap = new Map<string, AoiPreview>();

  // First pass: one entry per region
  for (const ann of annotations) {
    const aoi = ann.areaOfInterest as any;
    if (!aoi?.area || !aoi?.id) continue;
    if (!aoiMap.has(aoi.id)) {
      const area = aoi.area as any;
      aoiMap.set(
        aoi.id,
        Array.isArray(area)
          ? { type: "polygon", coordinates: area, meta: { id: aoi.id, annotations: [] } }
          : { type: "rectangle", coordinates: area, meta: { id: aoi.id, annotations: [] } }
      );
    }
  }

  // Second pass: attach each annotation to its region
  for (const ann of annotations) {
    const aoi = ann.areaOfInterest as any;
    if (!aoi?.id) continue;
    const entry = aoiMap.get(aoi.id);
    if (!entry) continue;
    const classes = (ann.annotationTypes || []).map((at) => {
      const ct: any = at.classType;
      const value = ct?.value ?? ct?.name ?? String(ct?.id ?? "");
      return {
        value,
        label: ct?.name ?? ct?.label ?? undefined,
        rank: at.rank,
      };
    });
    entry.meta!.annotations!.push({
      author: ann.author,
      userId: ann.userId,
      confidence: ann.confidence,
      quality: ann.quality,
      createdAt: ann.createdAt,
      classes,
    });
  }

  return Array.from(aoiMap.values());
}