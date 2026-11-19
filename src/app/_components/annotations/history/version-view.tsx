"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { RegionPreview } from "@/app/_components/data/region-preview";
import { groupCrystals } from "@/lib/annotation-compare";
import type { SnapshotCrystal } from "@/lib/annotation-snapshot";
import { styleRegions, type StyledClass } from "@/lib/annotation-style";
import { groupRegionId, hasArea, mainClass, regionsFromGroups, snapshotClassLabel } from "./snapshot-regions";
import type { HistoryVersion } from "./types";

type Props = {
  imageUrl: string;
  version: HistoryVersion;
  versionNumber: number;
  /** The project's class list, for colours and translated labels. */
  classes: StyledClass[];
  /** Below the image and the list: the steps or a note (step 4b). */
  children?: ReactNode;
};

/** One version of an image's annotation, read-only: its regions and its crystals (F1-08). */
export function VersionView({ imageUrl, version, versionNumber, classes, children }: Props) {
  const t = useTranslations("Annotations.history.view");
  const locale = useLocale();
  const format = useFormatter();
  // Region highlighted on the image while the mouse is over its row.
  const [hovered, setHovered] = useState<string | null>(null);

  const groups = useMemo(() => groupCrystals(version.snapshot), [version.snapshot]);
  const regions = useMemo(() => regionsFromGroups(groups), [groups]);
  // Same colour as on the image, for the swatch beside each crystal.
  const colorOf = useMemo(
    () => new Map(styleRegions(regions, classes, locale).map((r) => [r.id, r.color])),
    [regions, classes, locale]
  );
  // Quality votes reset when this version was replaced, by crystal key (F1-09).
  const resetByKey = useMemo(
    () => new Map((version.resetVotes ?? []).map((r) => [r.crystalKey, r.tally])),
    [version.resetVotes]
  );

  const classText = (crystal: SnapshotCrystal) => {
    const c = mainClass(crystal);
    return c ? snapshotClassLabel(c, classes, locale) : t("noClass");
  };
  // Stored values are low / medium / high; anything else is shown as stored.
  const qualityLabels: Record<string, string> = {
    low: t("quality.low"),
    medium: t("quality.medium"),
    high: t("quality.high"),
  };

  const date = version.savedAt
    ? format.dateTime(new Date(version.savedAt), { dateStyle: "medium", timeStyle: "short" })
    : null;
  const savedLine = date
    ? version.userName
      ? t("savedBy", { date, name: version.userName })
      : t("savedOn", { date })
    : null;

  let crystalNumber = 0;

  return (
    <section className="space-y-4 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
      <div>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
          {version.revision === null
            ? t("titleCurrent", { n: versionNumber })
            : t("title", { n: versionNumber })}
        </h2>
        {savedLine && <p className="text-sm text-gray-600 dark:text-gray-400">{savedLine}</p>}
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="flex-1 min-w-0">
          <RegionPreview imageUrl={imageUrl} regions={regions} classes={classes} selectedId={hovered} />
        </div>

        <div className="lg:w-80 lg:shrink-0">
          <h3 className="mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">{t("crystals")}</h3>
          {groups.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">{t("empty")}</p>
          ) : (
            <ol className="space-y-2">
              {groups.map((group, g) => {
                const drawn = hasArea(group.crystal);
                const id = groupRegionId(g);
                const heading = drawn ? t("crystal", { n: ++crystalNumber }) : t("imageLevel");
                const reset = group.crystal.crystalKey ? resetByKey.get(group.crystal.crystalKey) : undefined;
                return (
                  <li
                    key={id}
                    onMouseEnter={() => setHovered(drawn ? id : null)}
                    onMouseLeave={() => setHovered(null)}
                    className="rounded border border-gray-200 dark:border-gray-700 p-2 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      {drawn && (
                        <span
                          className="inline-block h-3 w-3 shrink-0 rounded-sm border border-black/20"
                          style={{ backgroundColor: colorOf.get(id) }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="font-medium text-gray-900 dark:text-gray-100">{heading}</span>
                    </div>
                    <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-gray-700 dark:text-gray-300">
                      <dt className="text-gray-500 dark:text-gray-400">{t("class")}</dt>
                      <dd>{classText(group.crystal)}</dd>
                      {group.crystal.quality !== null && (
                        <>
                          <dt className="text-gray-500 dark:text-gray-400">{t("qualityLabel")}</dt>
                          <dd>{qualityLabels[group.crystal.quality] ?? group.crystal.quality}</dd>
                        </>
                      )}
                    </dl>
                    {reset && (
                      <div className="mt-1 rounded bg-gray-50 dark:bg-gray-900 px-2 py-1 text-xs text-gray-600 dark:text-gray-400">
                        <div>{t("resetVotes", { count: reset.total })}</div>
                        <div>
                          {qualityLabels.low} {reset.low} · {qualityLabels.medium} {reset.medium} ·{" "}
                          {qualityLabels.high} {reset.high}
                          {reset.final && (
                            <>
                              {" → "}
                              {reset.final === "undecided" ? t("resetUndecided") : qualityLabels[reset.final]}
                            </>
                          )}
                        </div>
                      </div>
                    )}
                    {group.subcategories.length > 0 && (
                      <div className="mt-1">
                        <span className="text-gray-500 dark:text-gray-400">{t("subcategories")}</span>
                        <ul className="ml-5 list-disc text-gray-700 dark:text-gray-300">
                          {group.subcategories.map((sub, s) => {
                            const subId = groupRegionId(g, s);
                            return (
                              <li
                                key={subId}
                                onMouseEnter={() => setHovered(hasArea(sub) ? subId : id)}
                                onMouseLeave={() => setHovered(drawn ? id : null)}
                              >
                                {classText(sub)}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>

      {children}
    </section>
  );
}