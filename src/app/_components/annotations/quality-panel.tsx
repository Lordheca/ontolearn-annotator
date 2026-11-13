"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { classLabelWithCode } from "@/lib/class-label";
import { QUALITY_VALUES, type QualityValue } from "@/lib/quality-votes";
import type { CrystalVotes } from "@/lib/quality-vote-store";
import type { PanelCrystal } from "@/lib/quality-panel";

// Quality votes of the image's crystals (F1-09), under the suggestions panel of the
// Annotator page. Each expert (USER) rates every regular crystal; before voting they
// only see how many votes there are, after voting the counts and the final quality
// (decision 13). An ADMIN sees the results and does not vote.

type Props = {
    slug: string;
    dataFileId: string;
    /** The crystals that can be voted on, from the server (panelCrystals). */
    crystals: PanelCrystal[];
    /** Some crystals were saved before F1-07 and cannot be voted on yet. */
    needsSave: boolean;
};

type Loaded = { canVote: boolean; votes: Record<string, CrystalVotes> };

export function QualityPanel({ slug, dataFileId, crystals, needsSave }: Props) {
    const t = useTranslations("Annotations.quality");
    const locale = useLocale();
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    /** Key of the crystal whose vote is being sent. */
    const [sending, setSending] = useState<string | null>(null);
    const [voteFailed, setVoteFailed] = useState(false);

    const base = `/api/projects/${encodeURIComponent(slug)}/data-files/${encodeURIComponent(dataFileId)}/quality-votes`;
    const hasCrystals = crystals.length > 0;

    useEffect(() => {
        if (!hasCrystals) return;
        let cancelled = false;
        (async () => {
            try {
                const response = await fetch(base);
                if (!response.ok) throw new Error(String(response.status));
                const body: { canVote: boolean; crystals: CrystalVotes[] } = await response.json();
                if (cancelled) return;
                setLoaded({
                    canVote: body.canVote,
                    votes: Object.fromEntries(body.crystals.map((c) => [c.crystalKey, c])),
                });
            } catch {
                if (!cancelled) setLoadFailed(true);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [base, hasCrystals]);

    async function vote(crystalKey: string, value: QualityValue) {
        setSending(crystalKey);
        setVoteFailed(false);
        try {
            const response = await fetch(`${base}/${encodeURIComponent(crystalKey)}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ value }),
            });
            if (!response.ok) throw new Error(String(response.status));
            const body: { crystal: CrystalVotes } = await response.json();
            setLoaded((current) =>
                current ? { ...current, votes: { ...current.votes, [crystalKey]: body.crystal } } : current
            );
        } catch {
            setVoteFailed(true);
        } finally {
            setSending(null);
        }
    }

    // Nothing to vote on (image not annotated yet, or only irregular crystals).
    if (!hasCrystals && !needsSave) return null;

    return (
        <section
            aria-label={t("title")}
            className="rounded-lg border p-4 space-y-4 bg-white dark:bg-gray-900 dark:border-gray-700"
        >
            <div className="space-y-1">
                <h2 className="text-sm font-semibold">{t("title")}</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t("help")}</p>
            </div>

            {hasCrystals && !loaded && !loadFailed && (
                <p className="text-sm text-gray-500 dark:text-gray-400">{t("loading")}</p>
            )}
            {loadFailed && (
                <p role="alert" className="text-sm text-red-700 dark:text-red-400">{t("loadError")}</p>
            )}
            {loaded && !loaded.canVote && (
                <p className="text-sm text-gray-600 dark:text-gray-300">{t("adminNote")}</p>
            )}
            {voteFailed && (
                <p role="alert" className="text-sm text-red-700 dark:text-red-400">{t("voteError")}</p>
            )}

            {loaded && (
                <ul className="space-y-4">
                    {crystals.map((crystal) => {
                        const votes = loaded.votes[crystal.crystalKey];
                        if (!votes) return null;
                        const tally = votes.tally;
                        return (
                            <li key={crystal.crystalKey} className="space-y-2">
                                <p className="flex items-center gap-2 text-sm font-medium">
                                    <span
                                        aria-hidden="true"
                                        className="inline-block h-3 w-3 shrink-0 rounded-sm"
                                        style={{ backgroundColor: crystal.color }}
                                    />
                                    <span>
                                        {t("crystal", { number: crystal.number })}
                                        {crystal.cls ? ` · ${classLabelWithCode(crystal.cls, locale)}` : ""}
                                    </span>
                                </p>

                                {loaded.canVote && (
                                    <div className="grid grid-cols-3 gap-2">
                                        {QUALITY_VALUES.map((value) => {
                                            const selected = votes.myVote === value;
                                            return (
                                                <button
                                                    key={value}
                                                    type="button"
                                                    aria-pressed={selected}
                                                    disabled={sending !== null}
                                                    onClick={() => vote(crystal.crystalKey, value)}
                                                    className={`rounded-md border px-2 py-2 text-sm font-medium disabled:opacity-60 ${selected
                                                            ? "border-blue-600 bg-blue-600 text-white"
                                                            : "border-gray-300 bg-white text-gray-800 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                                                        }`}
                                                >
                                                    {t(`values.${value}`)}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}

                                <p className="text-xs text-gray-600 dark:text-gray-300">
                                    {t("votes", { count: votes.total })}
                                    {!tally && loaded.canVote && votes.total > 0 ? ` · ${t("voteToSee")}` : ""}
                                </p>

                                {tally && tally.total > 0 && (
                                    <div className="space-y-1">
                                        {QUALITY_VALUES.map((value) => (
                                            <div key={value} className="flex items-center gap-2 text-xs">
                                                <span className="w-14 shrink-0">{t(`values.${value}`)}</span>
                                                <span className="h-3 flex-1 rounded bg-gray-100 dark:bg-gray-800">
                                                    <span
                                                        className="block h-3 rounded bg-blue-500"
                                                        style={{ width: `${(tally[value] / tally.total) * 100}%` }}
                                                    />
                                                </span>
                                                <span className="w-4 shrink-0 text-right tabular-nums">{tally[value]}</span>
                                            </div>
                                        ))}
                                        <p className="pt-1 text-sm font-medium">
                                            {tally.final === "undecided"
                                                ? t("undecided")
                                                : tally.final
                                                    ? t("final", { value: t(`values.${tally.final}`) })
                                                    : null}
                                        </p>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            {needsSave && (
                <p className="text-xs text-amber-700 dark:text-amber-400">{t("needsSave")}</p>
            )}
        </section>
    );
}