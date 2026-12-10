"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { Button } from "@/app/_components/ui/button";
import { User, Calendar, Award, Target, Layers } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/app/_components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/_components/ui/tabs";
import { styleRegions, type StyledClass } from "@/lib/annotation-style";
import { regionsFromAoiPreviews, type AoiPreview } from "@/lib/aoi-preview";
import { useLocale } from "next-intl";
import { labelForValue } from "@/lib/class-label";

const RegionPreview = dynamic(
  () => import("@/app/_components/data/region-preview").then((m) => m.RegionPreview),
  { ssr: false }
);

const NO_CLASSES: StyledClass[] = [];
type Aoi = AoiPreview;

interface AoiPreviewModalProps {
  trigger: React.ReactNode;
  imageUrl: string;
  aois: Aoi[];
  title?: string;
  annotationCount?: number;
  aoiCount?: number;
  annotators?: string[];
  lastAnnotated?: Date | null;
  classes?: StyledClass[];
}

export default function AoiPreviewModal({
  trigger,
  imageUrl,
  aois,
  title = "Annotation Preview",
  annotationCount = 0,
  aoiCount = 0,
  annotators = [],
  lastAnnotated,
  classes = NO_CLASSES,
}: AoiPreviewModalProps) {
  const t = useTranslations("Annotations.preview");
  const [open, setOpen] = useState(false);
  const [selectedAoi, setSelectedAoi] = useState<number | null>(null);

  const locale = useLocale();
  const classText = (value: string) => labelForValue(value, classes, locale);
  /** USER / EXPERT / ML → "Annotator" / "Upload" / "Model"; anything else as it is. */
  const authorText = (author?: string) =>
    author === "USER" || author === "EXPERT" || author === "ML" ? t(`authors.${author}`) : author;

  const regions = useMemo(() => regionsFromAoiPreviews(aois), [aois]);
  const styled = useMemo(() => styleRegions(regions, classes, locale), [regions, classes, locale]);
  const selectedId = selectedAoi !== null ? regions[selectedAoi]?.id ?? null : null;

  // Get all unique classes across all AOIs
  const allClasses = Array.from(
    new Set(
      aois.flatMap((aoi) =>
        aoi.meta?.annotations?.flatMap((ann) => ann.classes?.map((c) => c.value) || []) || []
      )
    )
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-7xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader className="border-b dark:border-gray-700 pb-4">
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-xl">{title}</DialogTitle>
              <div className="flex items-center gap-4 mt-2 text-sm text-gray-600 dark:text-gray-400">
                <div className="flex items-center gap-1">
                  <Target className="w-4 h-4" />
                  <span>{t("annotationCount", { count: annotationCount })}</span>
                </div>
                <div className="flex items-center gap-1">
                  <Layers className="w-4 h-4" />
                  <span>{t("aoiCount", { count: aoiCount })}</span>
                </div>
                {lastAnnotated && (
                  <div className="flex items-center gap-1">
                    <Calendar className="w-4 h-4" />
                    <span>{lastAnnotated.toLocaleDateString(locale)}</span>
                  </div>
                )}
                {annotators.length > 0 && (
                  <div className="flex items-center gap-1">
                    <User className="w-4 h-4" />
                    <span>{annotators.map(authorText).join(", ")}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
          <Tabs defaultValue="overview" className="flex-1 min-h-0 flex flex-col">
            <TabsList className="w-full justify-start border-b dark:border-gray-700 rounded-none bg-transparent p-0">
              <TabsTrigger value="overview" className="rounded-none border-b-2 border-transparent data-[state=active]:border-blue-600 dark:data-[state=active]:border-blue-400">
                {t("tabs.overview")}
              </TabsTrigger>
              <TabsTrigger value="details" className="rounded-none border-b-2 border-transparent data-[state=active]:border-blue-600 dark:data-[state=active]:border-blue-400">
	              {t("tabs.details")}
              </TabsTrigger>
              <TabsTrigger value="classes" className="rounded-none border-b-2 border-transparent data-[state=active]:border-blue-600 dark:data-[state=active]:border-blue-400">
                {t("tabs.classes", { count: allClasses.length })}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="flex-1 min-h-0 overflow-auto mt-4">
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_350px] gap-6 h-full">
                {/* Image */}
                <div>
                  <RegionPreview
                    imageUrl={imageUrl}
                    regions={regions}
                    classes={classes}
                    selectedId={selectedId}
                    height="500px"
                  />
                </div>

                {/* AOI List */}
                <div className="space-y-3 overflow-auto">
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 sticky top-0 bg-white dark:bg-gray-800 py-2 px-3 rounded-lg">
                    {t("aoiListTitle", { count: aois.length })}
                  </h3>
                  {aois.map((aoi, idx) => {
                    const isSelected = selectedAoi === idx;
                    const annCount = aoi.meta?.annotations?.length || 0;
                    const classCount =
                      new Set(
                        aoi.meta?.annotations?.flatMap((ann) => ann.classes?.map((c) => c.value) || []) || []
                      ).size;

                    return (
                      <div
                        key={`aoi-${idx}`}
                        className={`border rounded-lg p-4 cursor-pointer transition-all hover:shadow-md ${
                          isSelected ? "border-purple-500 dark:border-purple-400 bg-purple-50 dark:bg-purple-900/20 shadow-md" : "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800"
                        }`}
                        onClick={() => setSelectedAoi(isSelected ? null : idx)}
                      >
                        <div className="flex items-start justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <div
                              className="w-3 h-3 rounded-full"
                              style={{ backgroundColor: styled[idx]?.color }}
                            />
                            <span className="font-medium text-sm dark:text-gray-200">{t("aoiLabel", { number: idx + 1 })}</span>
                          </div>
                          <span className="text-xs text-gray-500 dark:text-gray-400">{t(`shapes.${aoi.type}`)}</span>
                        </div>
                        <div className="space-y-1 text-xs text-gray-600 dark:text-gray-400">
                          <div className="flex items-center gap-1">
                            <Target className="w-3 h-3" />
                            <span>{t("annotationCount", { count: annCount })}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Award className="w-3 h-3" />
                            <span>{t("classCount", { count: classCount })}</span>
                          </div>
                        </div>
                        {aoi.meta?.annotations && aoi.meta.annotations.length > 0 && (
                          <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
                            <div className="flex flex-wrap gap-1">
                              {Array.from(
                                new Set(
                                  aoi.meta.annotations.flatMap((ann) => ann.classes?.map((c) => c.value) || [])
                                )
                              ).map((cls) => (
                                <span
                                  key={cls}
                                  className="px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded text-xs font-medium"
                                >
                                  {classText(cls)}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </TabsContent>

            <TabsContent value="details" className="flex-1 min-h-0 overflow-auto mt-4">
              <div className="space-y-4">
                {aois.map((aoi, idx) => (
                  <div key={`aoi-detail-${idx}`} className="border dark:border-gray-700 rounded-lg p-4 bg-white dark:bg-gray-800">
                    <div className="flex items-center gap-2 mb-3 pb-3 border-b dark:border-gray-700">
                      <div
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: styled[idx]?.color }}
                      />
                      <span className="font-semibold dark:text-gray-200">{t("aoiLabel", { number: idx + 1 })}</span>
                      {aoi.meta?.id && <span className="text-xs text-gray-500 dark:text-gray-400">({aoi.meta.id})</span>}
                    </div>
                    {aoi.meta?.annotations && aoi.meta.annotations.length > 0 ? (
                      <div className="space-y-3">
                        {aoi.meta.annotations.map((ann, i) => (
                          <div key={`ann-${i}`} className="p-3 bg-gray-50 dark:bg-gray-900/50 border dark:border-gray-700 rounded-lg">
                            <div className="grid grid-cols-2 gap-2 text-xs mb-2">
                              <div className="flex items-center gap-1">
                                <User className="w-3 h-3 text-gray-400 dark:text-gray-500" />
                                <span className="text-gray-600 dark:text-gray-400">{t("author")}</span>
                                <span className="font-medium dark:text-gray-200">{ann.userName || authorText(ann.author) || "—"}</span>
                              </div>
                              {ann.createdAt && (
                                <div className="flex items-center gap-1">
                                  <Calendar className="w-3 h-3 text-gray-400 dark:text-gray-500" />
                                  <span className="text-gray-600 dark:text-gray-400">{t("date")}</span>
                                  <span className="font-medium dark:text-gray-200">
                                    {new Date(ann.createdAt).toLocaleDateString(locale)}
                                  </span>
                                </div>
                              )}
                              {typeof ann.confidence === "number" && (
                                <div className="flex items-center gap-1">
                                  <Target className="w-3 h-3 text-gray-400 dark:text-gray-500" />
                                  <span className="text-gray-600 dark:text-gray-400">{t("confidence")}</span>
                                  <span className="font-medium dark:text-gray-200">{(ann.confidence * 100).toFixed(0)}%</span>
                                </div>
                              )}
                              {ann.quality && (
                                <div className="flex items-center gap-1">
                                  <Award className="w-3 h-3 text-gray-400 dark:text-gray-500" />
                                  <span className="text-gray-600 dark:text-gray-400">{t("quality")}</span>
                                  <span className="font-medium dark:text-gray-200">
                                    {ann.quality === "low" || ann.quality === "medium" || ann.quality === "high"
                                      ? t(`qualityLevels.${ann.quality}`)
                                      : ann.quality}
                                  </span>                                </div>
                              )}
                            </div>
                            {ann.classes && ann.classes.length > 0 && (
                              <div className="mt-2 pt-2 border-t border-gray-200 dark:border-gray-700">
                                <div className="text-xs text-gray-600 dark:text-gray-400 mb-1">{t("classifications")}</div>
                                <div className="flex flex-wrap gap-1">
                                  {ann.classes
                                    .slice()
                                    .sort((a, b) => a.rank - b.rank)
                                    .map((cls) => (
                                      <span
                                        key={`${cls.value}-${cls.rank}`}
                                        className="px-2 py-1 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded text-xs font-medium"
                                        title={cls.label || cls.value }
                                      >
                                        {classText(cls.value)}
                                        {cls.rank > 0 && <span className="ml-1 text-blue-400 dark:text-blue-500">#{cls.rank}</span>}
                                      </span>
                                    ))}
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-500 dark:text-gray-400">{t("noDetails")}</p>
                    )}
                  </div>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="classes" className="flex-1 min-h-0 overflow-auto mt-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {allClasses.map((className) => {
                  const classAnnotations = aois.flatMap((aoi, aoiIdx) =>
                    (aoi.meta?.annotations || [])
                      .filter((ann) => ann.classes?.some((c) => c.value === className))
                      .map((ann) => ({ ann, aoiIdx }))
                  );

                  return (
                    <div key={className} className="border dark:border-gray-700 rounded-lg p-4 bg-white dark:bg-gray-800">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="font-semibold text-sm dark:text-gray-200">{classText(className)}</h4>
                        <span className="px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded text-xs font-medium">
                          {classAnnotations.length}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {classAnnotations.map(({ ann, aoiIdx }, idx) => (
                          <div key={idx} className="text-xs text-gray-600 dark:text-gray-400 border-l-2 border-blue-300 dark:border-blue-600 pl-2">
                            <div className="font-medium dark:text-gray-300">{t("aoiLabel", { number: aoiIdx + 1 })}</div>
                            <div className="flex items-center gap-2 mt-1">
                              <span>{ann.userName || authorText(ann.author)}</span>
                              {ann.createdAt && (
                                <span className="text-gray-400 dark:text-gray-500">
                                  {new Date(ann.createdAt).toLocaleDateString(locale)}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              {allClasses.length === 0 && (
                <div className="text-center py-12 text-gray-500 dark:text-gray-400">
                  <Award className="w-12 h-12 mx-auto mb-2 text-gray-300 dark:text-gray-600" />
                  <p>{t("noClassifications")}</p>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>

        <div className="flex justify-end pt-4 border-t dark:border-gray-700 mt-4">
          <Button onClick={() => setOpen(false)}>{t("close")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
