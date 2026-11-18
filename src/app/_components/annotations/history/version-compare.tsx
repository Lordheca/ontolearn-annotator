"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { RegionPreview } from "@/app/_components/data/region-preview";
import {
  compareSnapshots,
  groupCrystals,
  type ChangedField,
  type CrystalChange,
  type CrystalGroup,
} from "@/lib/annotation-compare";
import type { SnapshotCrystal } from "@/lib/annotation-snapshot";
import type { StyledClass } from "@/lib/annotation-style";
import { hasArea, mainClass, regionsFromGroups, snapshotClassLabel } from "./snapshot-regions";
import type { HistoryVersion } from "./types";

type Props = {
  imageUrl: string;
  /** The older version (a revision). */
  before: HistoryVersion;
  /** The current version. */
  after: HistoryVersion;
  beforeNumber: number;
  afterNumber: number;
  classes: StyledClass[];
};

const BADGE_STYLE: Record<CrystalChange["kind"], string> = {
  added: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100",
  removed: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-100",
  changed: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-100",
  same: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
};

/** The group a change is about: the newer one when there is one. */
function groupOf(change: CrystalChange): CrystalGroup {
  switch (change.kind) {
    case "added":
    case "changed":
      return change.after;
    case "removed":
      return change.before;
    case "same":
      return change.crystal;
  }
}

/** A version compared with the current one (F1-08): both images, then what changed per crystal. */
export function VersionCompare({ imageUrl, before, after, beforeNumber, afterNumber, classes }: Props) {
  const t = useTranslations("Annotations.history");
  const locale = useLocale();

  const changes = useMemo(
    () => compareSnapshots(before.snapshot, after.snapshot),
    [before.snapshot, after.snapshot]
  );
  const beforeRegions = useMemo(() => regionsFromGroups(groupCrystals(before.snapshot)), [before.snapshot]);
  const afterRegions = useMemo(() => regionsFromGroups(groupCrystals(after.snapshot)), [after.snapshot]);

  const classText = (crystal: SnapshotCrystal) => {
    const c = mainClass(crystal);
    return c ? snapshotClassLabel(c, classes, locale) : t("view.noClass");
  };
  const qualityLabels: Record<string, string> = {
    low: t("view.quality.low"),
    medium: t("view.quality.medium"),
    high: t("view.quality.high"),
  };
  const qualityText = (quality: string | null) => (quality === null ? "—" : qualityLabels[quality] ?? quality);
  const subText = (group: CrystalGroup) =>
    group.subcategories.length > 0 ? group.subcategories.map(classText).join(", ") : "—";

  const kindLabel: Record<CrystalChange["kind"], string> = {
    added: t("compare.added"),
    removed: t("compare.removed"),
    changed: t("compare.changed"),
    same: t("compare.same"),
  };
  const fieldLabel: Record<ChangedField, string> = {
    class: t("view.class"),
    quality: t("view.qualityLabel"),
    subcategories: t("view.subcategories"),
    region: t("compare.region"),
  };
  const fieldValue = (field: ChangedField, group: CrystalGroup) =>
    field === "class"
      ? classText(group.crystal)
      : field === "quality"
        ? qualityText(group.crystal.quality)
        : subText(group);

  const count = (kind: CrystalChange["kind"]) => changes.filter((c) => c.kind === kind).length;
  const hasDifferences = changes.some((c) => c.kind !== "same");

  return (
    <section className="space-y-4 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
      <div>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
          {t("compare.title", { before: beforeNumber, after: afterNumber })}
        </h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {t("compare.summary", {
            added: count("added"),
            removed: count("removed"),
            changed: count("changed"),
            same: count("same"),
          })}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">
            {t("compare.beforeLabel", { n: beforeNumber })}
          </h3>
          <RegionPreview imageUrl={imageUrl} regions={beforeRegions} classes={classes} />
        </div>
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">
            {t("compare.afterLabel", { n: afterNumber })}
          </h3>
          <RegionPreview imageUrl={imageUrl} regions={afterRegions} classes={classes} />
        </div>
      </div>

      {!hasDifferences && (
        <p className="text-sm text-gray-600 dark:text-gray-400">{t("compare.noDifferences")}</p>
      )}

      <ul className="space-y-2">
        {changes.map((change, index) => {
          const group = groupOf(change);
          const title = hasArea(group.crystal) ? classText(group.crystal) : t("compare.imageLevel");
          return (
            <li key={index} className="rounded border border-gray-200 dark:border-gray-700 p-2 text-sm">
              <div className="flex items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${BADGE_STYLE[change.kind]}`}>
                  {kindLabel[change.kind]}
                </span>
                <span className="font-medium text-gray-900 dark:text-gray-100">{title}</span>
              </div>

              {change.kind === "changed" && (
                <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-gray-700 dark:text-gray-300">
                  {change.fields.map((field) => (
                    <div key={field} className="contents">
                      <dt className="text-gray-500 dark:text-gray-400">{fieldLabel[field]}</dt>
                      <dd>
                        {field === "region" ? (
                          t("compare.regionRedrawn")
                        ) : (
                          <>
                            <span className="line-through text-gray-500 dark:text-gray-400">
                              {fieldValue(field, change.before)}
                            </span>
                            {" → "}
                            <span className="font-medium">{fieldValue(field, change.after)}</span>
                          </>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}

              {(change.kind === "added" || change.kind === "removed") &&
                (group.crystal.quality !== null || group.subcategories.length > 0) && (
                  <p className="mt-1 text-gray-600 dark:text-gray-400">
                    {group.crystal.quality !== null &&
                      `${fieldLabel.quality}: ${qualityText(group.crystal.quality)}`}
                    {group.crystal.quality !== null && group.subcategories.length > 0 && " · "}
                    {group.subcategories.length > 0 &&
                      `${fieldLabel.subcategories}: ${subText(group)}`}
                  </p>
                )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}