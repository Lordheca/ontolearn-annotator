"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "../ui/button";
import { ClassSelect, type ClassOption } from "../common/class-select";

// Adds the expert suggestion of an image uploaded without one (F1-21). Shown in the
// suggestions panel's empty expert slot, to a USER of the project only (the route checks
// it again). Its own button: the Annotator's Save redirects and rewrites the drawings.
// On success the page data is refreshed, so the suggestion then shows like an uploaded one.

type Props = { slug: string; dataFileId: string; classTypes: ClassOption[] };

type ErrorKind = "ALREADY_HAS_EXPERT_SUGGESTION" | "LABEL_NOT_FOUND" | "NOT_AN_EXPERT" | "generic";

function errorKind(code: unknown): ErrorKind {
    return code === "ALREADY_HAS_EXPERT_SUGGESTION" || code === "LABEL_NOT_FOUND" || code === "NOT_AN_EXPERT"
        ? code
        : "generic";
}

export function AddExpertSuggestion({ slug, dataFileId, classTypes }: Props) {
    const t = useTranslations("Annotations.suggestions");
    const router = useRouter();
    const [classTypeId, setClassTypeId] = useState("");
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<ErrorKind | null>(null);

    const errorText = (kind: ErrorKind) => {
        switch (kind) {
            case "ALREADY_HAS_EXPERT_SUGGESTION":
                return t("addErrors.ALREADY_HAS_EXPERT_SUGGESTION");
            case "LABEL_NOT_FOUND":
                return t("addErrors.LABEL_NOT_FOUND");
            case "NOT_AN_EXPERT":
                return t("addErrors.NOT_AN_EXPERT");
            default:
                return t("addErrors.generic");
        }
    };

    async function add() {
        if (!classTypeId || sending) return;
        setSending(true);
        setError(null);
        try {
            const response = await fetch(
                `/api/projects/${encodeURIComponent(slug)}/data-files/${encodeURIComponent(dataFileId)}/expert-suggestion`,
                {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ classTypeId }),
                }
            );
            if (response.ok) {
                // Stays disabled until the refreshed panel replaces this component.
                router.refresh();
                return;
            }
            const body = await response.json().catch(() => null);
            const kind = errorKind(body?.code);
            setError(kind);
            // Another expert added one meanwhile: refresh to show it.
            if (kind === "ALREADY_HAS_EXPERT_SUGGESTION") router.refresh();
        } catch {
            setError("generic");
        }
        setSending(false);
    }

    return (
        <div className="space-y-2">
            <p className="text-sm text-gray-500 dark:text-gray-400">{t("noExpert")}</p>
            <ClassSelect
                classTypes={classTypes}
                value={classTypeId}
                onChange={(id) => {
                    setClassTypeId(id);
                    setError(null);
                }}
                label={t("expert")}
                emptyLabel={t("chooseLabel")}
                disabled={sending}
            />
            <Button type="button" size="sm" onClick={add} disabled={!classTypeId || sending}>
                {sending ? t("adding") : t("add")}
            </Button>
            {error && (
                <p role="alert" className="text-sm text-destructive">
                    {errorText(error)}
                </p>
            )}
        </div>
    );
}
