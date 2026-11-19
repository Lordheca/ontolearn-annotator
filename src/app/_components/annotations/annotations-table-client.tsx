"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { classLabelWithCode } from "@/lib/class-label";
import { Search, User, CheckCircle2, Clock, Eye, FileImage, AlertTriangle, ChevronLeft, ChevronRight, History as HistoryIcon } from "lucide-react";
import { Button } from "@/app/_components/ui/button";
import { Input } from "@/app/_components/ui/input";
import AoiPreviewModal from "@/app/_components/annotations/aoi-preview-modal";
import { expertMlDisagree, type ImageCategories, type FinalCategory } from "@/lib/annotations"
import type { CrystalQuality, ImageQualities } from "@/lib/quality-votes";
import { buildAoiPreviews } from "@/lib/aoi-preview";
import { annotatorsOf } from "@/lib/annotator-names";
import type { StyledClass } from "@/lib/annotation-style";

// The fields annotations/page.tsx selects for each image.
type DataFile = {
  id: string;
  name: string | null;
  type: string;
  createdAt: Date;
  annotations: Array<{
    id: string;
    author: string;
    userId: string | null;
    /** The annotator's name; null when the user has none (the author type is shown). */
    userName: string | null;
    confidence: number | null;
    quality: string | null;
    createdAt: Date;
    parentAnnotationId: string | null;
    areaOfInterest: { id: string; area: unknown } | null;
    annotationTypes: Array<{
      rank: number;
      confidence: number | null;
      classType: { id: string; code: string | null; name: string; translations?: unknown };
    }>;
  }>;
  categories: ImageCategories;
  finalCategories: FinalCategory[];
  /** Past versions kept by F1-07; the History link shows only when > 0. */
  revisionCount: number;
  /** Final quality of each votable crystal, as the viewer may see it (F1-09, decision 13). */
  qualities: ImageQualities;
};

type Props = {
  slug: string;
  dataFiles: DataFile[];
  classes?: StyledClass[];
};

const NO_CLASSES: StyledClass[] = [];
const PAGE_SIZE = 50; 

type FilterStatus = "all" | "annotated" | "pending" | "disagree" | "undecided";
type SortField = "name" | "createdAt" | "annotationDate" | "annotationCount";
type SortOrder = "asc" | "desc";

export function AnnotationsTableClient({ slug, dataFiles, classes = NO_CLASSES }: Props) {
  const t = useTranslations("Annotations");
  const locale = useLocale();
    // Text of one crystal's chip in the Final quality column (F1-09).
  const qualityText = (crystal: CrystalQuality) => {
    if (crystal.final !== null) return t(`table.quality.${crystal.final}`);
    if (crystal.hidden) return t("table.quality.votes", { count: crystal.total });
    return "—";
  };
  const classText = (c: { code: string | null; name: string; translations?: unknown }) =>
    classLabelWithCode(c, locale);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("all");
  const [sortField, setSortField] = useState<SortField>("createdAt");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [page, setPage] = useState(0);

  // Process and filter data
  const filteredAndSorted = useMemo(() => {
    let filtered = dataFiles;

    // Search filter
    if (search) {
      const searchLower = search.toLowerCase();
      filtered = filtered.filter((df) =>
        (df.name || "").toLowerCase().includes(searchLower)
      );
    }

    // Status filter
    if (filterStatus === "annotated") {
      filtered = filtered.filter((df) => df.annotations.length > 0);
    } else if (filterStatus === "pending") {
      filtered = filtered.filter((df) => df.annotations.length === 0);
    } else if (filterStatus === "disagree") {
      filtered = filtered.filter((df) => expertMlDisagree(df.categories));
    } else if (filterStatus === "undecided") {
      filtered = filtered.filter((df) => df.qualities.hasUndecided);
    }

    // Sort
    const sorted = [...filtered].sort((a, b) => {
      let aValue: any;
      let bValue: any;

      switch (sortField) {
        case "name":
          aValue = (a.name || "").toLowerCase();
          bValue = (b.name || "").toLowerCase();
          break;
        case "createdAt":
          aValue = new Date(a.createdAt).getTime();
          bValue = new Date(b.createdAt).getTime();
          break;
        case "annotationDate":
          aValue = a.annotations.length > 0
            ? Math.max(...a.annotations.map((ann) => new Date(ann.createdAt).getTime()))
            : 0;
          bValue = b.annotations.length > 0
            ? Math.max(...b.annotations.map((ann) => new Date(ann.createdAt).getTime()))
            : 0;
          break;
        case "annotationCount":
          aValue = a.annotations.length;
          bValue = b.annotations.length;
          break;
      }

      if (sortOrder === "asc") {
        return aValue > bValue ? 1 : -1;
      } else {
        return aValue < bValue ? 1 : -1;
      }
    });

    return sorted;
  }, [dataFiles, search, filterStatus, sortField, sortOrder]);

  useEffect(() => {
    setPage(0);
  }, [search, filterStatus, sortField, sortOrder]);

  const pageCount = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = filteredAndSorted.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  const stats = useMemo(() => {
    const total = dataFiles.length;
    const annotated = dataFiles.filter((df) => df.annotations.length > 0).length;
    const pending = total - annotated;
    const totalAnnotations = dataFiles.reduce((sum, df) => sum + df.annotations.length, 0);
    const disagree = dataFiles.filter((df) => expertMlDisagree(df.categories)).length;
    const undecided = dataFiles.filter((df) => df.qualities.hasUndecided).length;

    return { total, annotated, pending, totalAnnotations, disagree, undecided };
  }, [dataFiles]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField(field);
      setSortOrder("desc");
    }
  };

  const getLatestAnnotationDate = (df: DataFile) => {
    if (df.annotations.length === 0) return null;
    const latest = df.annotations.reduce((latest, ann) =>
      new Date(ann.createdAt) > new Date(latest.createdAt) ? ann : latest
    );
    return new Date(latest.createdAt);
  };

  // Names, or the author type ("USER", translated where it is shown) when there is none.
  const getAnnotators = (df: DataFile) => annotatorsOf(df.annotations);

  return (
    <div className="space-y-6">
      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-lg p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
              <FileImage className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <p className="text-sm text-gray-600 dark:text-gray-400">{t("stats.totalFiles")}</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{stats.total}</p>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-lg p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-green-100 dark:bg-green-900/30 rounded-lg">
              <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
            </div>
            <div>
              <p className="text-sm text-gray-600 dark:text-gray-400">{t("stats.annotated")}</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{stats.annotated}</p>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-lg p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-yellow-100 dark:bg-yellow-900/30 rounded-lg">
              <Clock className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
            </div>
            <div>
              <p className="text-sm text-gray-600 dark:text-gray-400">{t("stats.pending")}</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{stats.pending}</p>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-lg p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
              <User className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            </div>
            <div>
              <p className="text-sm text-gray-600 dark:text-gray-400">{t("stats.totalAnnotations")}</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">{stats.totalAnnotations}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Filters and Search */}
      <div className="bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-lg p-4 shadow-sm">
        <div className="flex flex-col md:flex-row gap-4">
          {/* Search */}
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              type="text"
              placeholder={t("search.placeholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-100"
            />
          </div>

          {/* Status Filter */}
          <div className="flex flex-wrap gap-2">
            <Button
              variant={filterStatus === "all" ? "default" : "outline"}
              size="sm"
              onClick={() => setFilterStatus("all")}
            >
              {t("filters.all")} ({stats.total})
            </Button>
            <Button
              variant={filterStatus === "annotated" ? "default" : "outline"}
              size="sm"
              onClick={() => setFilterStatus("annotated")}
              className={filterStatus === "annotated" ? "bg-green-600 hover:bg-green-700 text-white" : ""}
            >
              <CheckCircle2 className="w-4 h-4 mr-1" />
              {t("filters.annotatedBtn")} ({stats.annotated})
            </Button>
            <Button
              variant={filterStatus === "pending" ? "default" : "outline"}
              size="sm"
              onClick={() => setFilterStatus("pending")}
              className={filterStatus === "pending" ? "bg-yellow-600 hover:bg-yellow-700 text-white" : ""}
            >
              <Clock className="w-4 h-4 mr-1" />
              {t("filters.pendingBtn")} ({stats.pending})
            </Button>
            <Button
              variant={filterStatus === "disagree" ? "default" : "outline"}
              size="sm"
              onClick={() => setFilterStatus("disagree")}
              className={filterStatus === "disagree" ? "bg-orange-600 hover:bg-orange-700 text-white" : ""}
            >
              <AlertTriangle className="w-4 h-4 mr-1" />
              {t("filters.disagreeBtn")} ({stats.disagree})
            </Button>
            <Button
              variant={filterStatus === "undecided" ? "default" : "outline"}
              size="sm"
              onClick={() => setFilterStatus("undecided")}
              className={filterStatus === "undecided" ? "bg-amber-600 hover:bg-amber-700 text-white" : ""}
            >
              {t("filters.undecidedBtn")} ({stats.undecided})
            </Button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-lg shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gray-50 dark:bg-gray-900">
              <tr>
                <th
                  className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800"
                  onClick={() => handleSort("name")}
                >
                  <div className="flex items-center gap-2">
                    {t("table.filename")}
                    {sortField === "name" && (
                      <span className="text-gray-400 dark:text-gray-500">{sortOrder === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t("table.type")}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t("table.status")}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t("table.expertCategory")}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t("table.mlSuggestion")}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t("table.finalCategory")}
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t("table.finalQuality")}
                </th>
                <th
                  className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800"
                  onClick={() => handleSort("annotationCount")}
                >
                  <div className="flex items-center gap-2">
                    {t("table.annotations")}
                    {sortField === "annotationCount" && (
                      <span className="text-gray-400 dark:text-gray-500">{sortOrder === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                <th
                  className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800"
                  onClick={() => handleSort("annotationDate")}
                >
                  <div className="flex items-center gap-2">
                    {t("table.lastAnnotated")}
                    {sortField === "annotationDate" && (
                      <span className="text-gray-400 dark:text-gray-500">{sortOrder === "asc" ? "↑" : "↓"}</span>
                    )}
                  </div>
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t("table.annotators")}
                </th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  {t("table.actions")}
                </th>
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
              {pageRows.map((df) => {
                const annotated = df.annotations.length > 0;
                const latestDate = getLatestAnnotationDate(df);
                const annotators = getAnnotators(df);
                const topMl = df.categories.ml?.labels[0];
                const finals = df.finalCategories;

                return (
                  <tr key={df.id} className="hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        <div className="flex-shrink-0 h-10 w-10 bg-gray-100 dark:bg-gray-700 rounded flex items-center justify-center">
                          <FileImage className="w-5 h-5 text-gray-400 dark:text-gray-500" />
                        </div>
                        <div className="ml-4">
                          <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{df.name}</div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">
                            {t("table.added", { date: new Date(df.createdAt).toLocaleDateString() })}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className="px-2 py-1 text-xs font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded">
                        {df.type}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {annotated ? (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          {t("status.complete")}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800">
                          <Clock className="w-3 h-3 mr-1" />
                          {t("status.pending")}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                      {df.categories.expert ? (
                        classText(df.categories.expert)
                      ) : (
                        <span className="text-gray-400 dark:text-gray-500">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm">
                      {topMl ? (
                        <span className="text-gray-900 dark:text-gray-100">
                          {classText(topMl)}
                          <span className="text-gray-500 dark:text-gray-400">
                            {" · "}
                            {Math.round(topMl.confidence * 100)}%
                          </span>
                        </span>
                      ) : (
                        <span className="text-gray-400 dark:text-gray-500">{t("table.mlPending")}</span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 dark:text-gray-100">
                      {finals.length > 0 ? (
                        <span title={finals.map(classText).join(", ")}>
                          {finals.slice(0, 2).map(classText).join(", ")}
                          {finals.length > 2 && (
                            <span className="text-gray-500 dark:text-gray-400"> +{finals.length - 2}</span>
                          )}
                        </span>
                      ) : (
                        <span className="text-gray-400 dark:text-gray-500">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-sm">
                      {df.qualities.crystals.length === 0 ? (
                        <span className="text-gray-400 dark:text-gray-500">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1 max-w-[14rem]">
                          {df.qualities.crystals.map((crystal, index) => (
                            <span
                              key={crystal.crystalKey}
                              title={t("table.quality.votes", { count: crystal.total })}
                              className={
                                crystal.final === "undecided"
                                  ? "whitespace-nowrap px-1.5 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-100"
                                  : crystal.final !== null
                                    ? "whitespace-nowrap px-1.5 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-100"
                                    : "whitespace-nowrap px-1.5 py-0.5 rounded text-xs text-gray-500 dark:text-gray-400"
                              }
                            >
                              {index + 1}. {qualityText(crystal)}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm text-gray-900 dark:text-gray-100 font-medium">
                        {df.annotations.length}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {latestDate ? (
                        <div>
                          <div className="text-sm text-gray-900 dark:text-gray-100">
                            {latestDate.toLocaleDateString()}
                          </div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">
                            {latestDate.toLocaleTimeString()}
                          </div>
                        </div>
                      ) : (
                        <span className="text-sm text-gray-400 dark:text-gray-500">{t("table.noAnnotator")}</span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {annotators.length > 0 ? (
                        <div className="flex items-center gap-1">
                          <User className="w-4 h-4 text-gray-400 dark:text-gray-500" />
                          <span className="text-sm text-gray-700 dark:text-gray-300">{annotators
                              .map((a) => (a === "USER" || a === "EXPERT" || a === "ML" ? t(`preview.authors.${a}`) : a))
                              .join(", ")}</span>
                        </div>
                      ) : (
                        <span className="text-sm text-gray-400 dark:text-gray-500">{t("table.noAnnotator")}</span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                      <div className="flex items-center justify-end gap-2">
                        {/* An annotated image reopens in the Annotator to be edited (ticket 7c). */}
                        <Link href={`/projects/${slug}/annotations/${df.id}`}>
                          <Button size="sm" variant={annotated ? "outline" : "default"}>
                            {annotated ? t("actions.edit") : t("actions.annotate")}
                          </Button>
                        </Link>
                        {annotated && (() => {
                          const aois = buildAoiPreviews(df.annotations);
                          return (
                            <AoiPreviewModal
                              trigger={
                                <Button size="sm" variant="outline">
                                  <Eye className="w-4 h-4 mr-1" />
                                  {t("actions.view")}
                                </Button>
                              }
                              imageUrl={`/api/files/${df.id}`}
                              aois={aois as any}
                              title={df.name || t("modal.title")}
                              annotationCount={df.annotations.length}
                              aoiCount={aois.length}
                              annotators={annotators}
                              lastAnnotated={latestDate}
                              classes={classes}
                            />
                          );
                        })()}
                        {df.revisionCount > 0 && (
                          <Link href={`/projects/${slug}/annotations/${df.id}/history`}>
                            <Button size="sm" variant="outline">
                              <HistoryIcon className="w-4 h-4 mr-1" />
                              {t("actions.history", { count: df.revisionCount })}
                            </Button>
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filteredAndSorted.length > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-gray-200 dark:border-gray-700 px-6 py-3">
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {t("pagination.showing", {
                from: currentPage * PAGE_SIZE + 1,
                to: Math.min((currentPage + 1) * PAGE_SIZE, filteredAndSorted.length),
                total: filteredAndSorted.length,
              })}
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPage(currentPage - 1)}
                disabled={currentPage === 0}
              >
                <ChevronLeft className="w-4 h-4 mr-1" />
                {t("pagination.previous")}
              </Button>
              <span className="text-sm text-gray-600 dark:text-gray-400">
                {t("pagination.page", { page: currentPage + 1, pages: pageCount })}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPage(currentPage + 1)}
                disabled={currentPage >= pageCount - 1}
              >
                {t("pagination.next")}
                <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          </div>
        )}
        {filteredAndSorted.length === 0 && (
          <div className="text-center py-12">
            <FileImage className="w-12 h-12 text-gray-300 dark:text-gray-600 mx-auto mb-4" />
            <p className="text-gray-500 dark:text-gray-400 text-sm">{t("search.noResults")}</p>
            {search && (
              <Button
                variant="link"
                size="sm"
                onClick={() => setSearch("")}
                className="mt-2"
              >
                {t("search.clearSearch")}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
