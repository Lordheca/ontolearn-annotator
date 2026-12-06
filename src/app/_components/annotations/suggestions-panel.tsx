import type { FinalCategory, ImageCategories } from "@/lib/annotations";
import { useLocale, useTranslations } from "next-intl";
import { classLabelWithCode } from "@/lib/class-label";

type Props = {
    categories: ImageCategories;
    /** The annotator's categories, or the category given at upload (F1-22). */
    current: FinalCategory[];
};
type Category = { code: string | null; name: string; translations?: unknown};

function percent(confidence: number) {
    return `${Math.round(confidence * 100)}%`;
}

export function SuggestionsPanel({ categories, current }: Props) {
    const t = useTranslations("Annotations.suggestions")
    const locale = useLocale();
    const labelText = (category: Category) => classLabelWithCode(category, locale);
    const { ml } = categories;

    return (
        <section
            aria-label={t("label")}
            className="rounded-lg border p-4 space-y-4 bg-white dark:bg-gray-900 dark:border-gray-700"
        >
            <div className="space-y-1">
                <h2 className="text-sm font-semibold">{t("current")}</h2>
                {current.length > 0 ? (
                    <p>{current.map(labelText).join(", ")}</p>
                ) : (
                    <p className="text-sm text-gray-500 dark:text-gray-400">{t("noCurrent")}</p>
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
        </section>
    );
}