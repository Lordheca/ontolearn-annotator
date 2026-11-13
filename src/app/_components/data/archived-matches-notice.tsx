"use client";

import { useTranslations } from "next-intl";
import { useServerAction } from "zsa-react";
import { ArchiveRestore, Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/app/_components/ui/alert";
import { Button } from "@/app/_components/ui/button";
import { useToast } from "@/app/_components/ui/use-toast";
import { restoreUploadMatches } from "@/actions/data-lifecycle";

export type ArchivedMatch = { name: string; dataFileId: string };

const MAX_LISTED = 15;

/**
 * After an upload: the images that were not stored because the same image is in the
 * archive, with one button to restore them all. Renders nothing when there are none.
 */
export function ArchivedMatchesNotice({
    projectId,
    matches,
    onRestored,
}: {
    projectId: string;
    matches: ArchivedMatch[];
    onRestored: () => void;
}) {
    const t = useTranslations("Data.Form.archivedMatches");
    const { toast } = useToast();
    const restore = useServerAction(restoreUploadMatches);

    if (matches.length === 0) return null;

    async function onRestore() {
        const [result, err] = await restore.execute({
            projectId,
            dataFileIds: matches.map((match) => match.dataFileId),
        });
        if (err || !result || !result.ok) {
            toast({ variant: "destructive", title: t("failed") });
            return;
        }
        toast({ title: t("restored", { count: result.restored }) });
        onRestored();
    }

    return (
        <Alert>
            <ArchiveRestore className="h-4 w-4" />
            <AlertTitle>{t("title", { count: matches.length })}</AlertTitle>
            <AlertDescription className="space-y-2">
                <p>{t("description")}</p>
                <ul className="list-disc pl-5">
                    {matches.slice(0, MAX_LISTED).map((match) => (
                        <li key={match.dataFileId + match.name}>{match.name}</li>
                    ))}
                    {matches.length > MAX_LISTED && <li>{t("more", { count: matches.length - MAX_LISTED })}</li>}
                </ul>
                {/* type="button": this sits inside the upload <form> and must not submit it. */}
                <Button type="button" size="sm" onClick={onRestore} disabled={restore.isPending}>
                    {restore.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {t("restore")}
                </Button>
            </AlertDescription>
        </Alert>
    );
}