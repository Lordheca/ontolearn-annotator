"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/app/_components/ui/button";
import { groupCrystals } from "@/lib/annotation-compare";
import type { HistoryVersion } from "./types";

type Props = {
  slug: string;
  dataFileId: string;
  /** Newest first, the current version (revision null) on top. */
  versions: HistoryVersion[];
};

/**
 * Crystals drawn in a version: top-level entries with an area. Sub-categories and the
 * image-level answer ("No crystal") do not count.
 */
function crystalCount(version: HistoryVersion): number {
  return groupCrystals(version.snapshot).filter(
    (group) => group.crystal.area !== null && group.crystal.area !== undefined
  ).length;
}

export function HistoryList({ slug, dataFileId, versions }: Props) {
  const t = useTranslations("Annotations.history.list");
  const format = useFormatter();
  const base = `/projects/${slug}/annotations/${dataFileId}/history`;
  // The current version comes after the newest revision.
  const currentNumber = Math.max(0, ...versions.map((v) => v.revision ?? 0)) + 1;

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
      <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700 text-sm">
        <thead className="bg-gray-50 dark:bg-gray-800">
          <tr className="text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
            <th className="px-4 py-3">{t("version")}</th>
            <th className="px-4 py-3">{t("user")}</th>
            <th className="px-4 py-3">{t("date")}</th>
            <th className="px-4 py-3">{t("crystals")}</th>
            <th className="px-4 py-3">{t("workflow")}</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-200 dark:divide-gray-700 bg-white dark:bg-gray-900">
          {versions.map((version) => {
            const isCurrent = version.revision === null;
            // Used in the URL: ?view=current or ?view=3.
            const key = isCurrent ? "current" : String(version.revision);
            return (
              <tr key={key}>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span className="font-medium text-gray-900 dark:text-gray-100">
                    {t("versionNumber", { n: isCurrent ? currentNumber : version.revision! })}
                  </span>
                  {isCurrent && (
                    <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800 dark:bg-green-900 dark:text-green-100">
                      {t("current")}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-gray-300">
                  {version.userName ?? "—"}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-gray-300">
                  {version.savedAt
                    ? format.dateTime(new Date(version.savedAt), { dateStyle: "medium", timeStyle: "short" })
                    : "—"}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-gray-300">
                  {crystalCount(version)}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-gray-700 dark:text-gray-300">
                  {version.workflowVersion ?? "—"}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-right">
                  <div className="flex items-center justify-end gap-2">
                    <Link href={`${base}?view=${key}`}>
                      <Button size="sm" variant="outline">{t("view")}</Button>
                    </Link>
                    {!isCurrent && (
                      <Link href={`${base}?compare=${key}`}>
                        <Button size="sm" variant="outline">{t("compare")}</Button>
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
  );
}