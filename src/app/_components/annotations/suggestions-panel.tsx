import type { ImageCategories } from "@/lib/annotations";
import { useLocale, useTranslations } from "next-intl";
import { classLabelWithCode } from "@/lib/class-label";
import type { ClassOption } from "@/app/_components/common/class-select";
import { AddExpertSuggestion } from "./add-expert-suggestion";

type Props = {
    categories: ImageCategories;
    /** Set when the caller may add the expert suggestion: a USER, image without one (F1-21). */
    addExpert?: { slug: string; dataFileId: string; classTypes: ClassOption[] } | null;
};
type Category = { code: string | null; name: string; translations?: unknown};

function percent(confidence: number) {
    return `${Math.round(confidence * 100)}%`;
}

function sameClass(a: Category, b: Category) {
    return a.code && b.code ? a.code === b.code : a.name === b.name;
}

export function SuggestionsPanel({ categories, addExpert }: Props) {
    const t = useTranslations("Annotations.suggestions")
    const locale = useLocale();
    const labelText = (category: Category) => classLabelWithCode(category, locale);
    const { expert, ml } = categories;
    const topLabel = ml?.labels[0];
    const agreement = expert && topLabel ? (sameClass(expert, topLabel) ? "agree" : "differ") : null;

    return (
        <section
            aria-label={t("label")}
            className="rounded-lg border p-4 space-y-4 bg-white dark:bg-gray-900 dark:border-gray-700"
        >
            <div className="space-y-1">
                <h2 className="text-sm font-semibold">{t("expert")}</h2>
                {expert ? (
                    <p>{labelText(expert)}</p>
                ) : addExpert ? (
                    <AddExpertSuggestion {...addExpert} />
                ) : (
                    <p className="text-sm text-gray-500 dark:text-gray-400">{t("noExpert")}</p>
                )}
            </div>

            <div className="space-y-1">
                <h2 className="text-sm font-semibold">{t("model")}</h2>
                {ml ? (
                    <>
                        <ol className="space-y-1">
                            {ml.labels.map((label, i) => (
                                <li
                                    key={i}
                                    className={`flex justify-between gap-4 ${i === 0 ? "font-semibold" : "text-sm"}`}
                                >
                                    <span>{labelText(label)}</span>
                                    <span>{percent(label.confidence)}</span>
                                </li>
                            ))}
                        </ol>
                        {ml.modelVersion && (
                            <p className="text-xs text-gray-500 dark:text-gray-400">{t("modelVersion", { version: ml.modelVersion })}</p>
                        )}
                    </>
                ) : (
                    <>
                        <p className="font-medium">{t("pending")}</p>
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                            {t("pendingHelp")}
                        </p>
                    </>
                )}
            </div>
            {agreement === "agree" && (
                <p className="text-sm font-medium text-green-700 dark:text-green-400">
                    <span aria-hidden="true">✓ </span>{t("agree")}
                </p>
            )}
            {agreement === "differ" && (
                <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
                    <span aria-hidden="true">≠ </span>{t("differ")}
                </p>
            )}
        </section>
    );
}