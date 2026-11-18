import type { DrawnRegion, RegionLevel } from "@/lib/annotation-style";

type Rectangle = { x: number; y: number; width: number; height: number };

export type AoiPreviewAnnotation = {
  author?: string;
  userId?: string | null;
  /** The annotator's name; absent or null when there is none to show (the author type is shown). */
  userName?: string | null;
  confidence?: number | null;
  quality?: string | null;
  createdAt?: string | Date;
  classes?: Array<{ value: string; label?: string; rank: number }>;
};

type AoiMeta = { id?: string; level?: RegionLevel; annotations?: AoiPreviewAnnotation[] };

export type AoiPreview =
  | { type: "rectangle"; coordinates: Rectangle; meta?: AoiMeta }
  | { type: "polygon"; coordinates: number[][]; meta?: AoiMeta };

export type AnnotationWithArea = {
  author: string;
  userId: string | null;
  userName?: string | null;
  confidence: number | null;
  quality: string | null;
  createdAt: Date | string;
  parentAnnotationId?: string | null;
  areaOfInterest: unknown;
  annotationTypes?: Array<{ rank: number; classType: unknown }>;
};

export function buildAoiPreviews(annotations: AnnotationWithArea[]): AoiPreview[] {
  const aoiMap = new Map<string, AoiPreview>();

  for (const ann of annotations) {
    const aoi = ann.areaOfInterest as any;
    if (!aoi?.area || !aoi?.id) continue;
    if (!aoiMap.has(aoi.id)) {
      const area = aoi.area as any;
      const level: RegionLevel = ann.parentAnnotationId ? "subsection" : "crystal";
      aoiMap.set(
        aoi.id,
        Array.isArray(area)
          ? { type: "polygon", coordinates: area, meta: { id: aoi.id, level, annotations: [] } }
          : { type: "rectangle", coordinates: area, meta: { id: aoi.id, level, annotations: [] } }
      );
    }
  }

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
      userName: ann.userName,
      confidence: ann.confidence,
      quality: ann.quality,
      createdAt: ann.createdAt,
      classes,
    });
  }

  return Array.from(aoiMap.values());
}

export function regionsFromAoiPreviews(aois: AoiPreview[]): DrawnRegion[] {
  return aois.map((aoi, idx) => {
    const ranked = (aoi.meta?.annotations ?? [])
      .flatMap((ann) => ann.classes ?? [])
      .slice()
      .sort((a, b) => a.rank - b.rank);
    return {
      id: aoi.meta?.id ?? `aoi-${idx}`,
      coordinates: aoi.coordinates,
      level: aoi.meta?.level ?? "crystal",
      className: ranked[0]?.value ?? null,
    };
  });
}