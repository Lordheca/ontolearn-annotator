"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useServerAction } from "zsa-react";
import { Archive, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/app/_components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/app/_components/ui/dialog";
import { useToast } from "@/app/_components/ui/use-toast";
import {
    archiveImage,
    deleteImage,
    getImageDeleteInfo,
    type ImageActionErrorCode,
} from "@/actions/data-lifecycle";

type Props = { projectId: string; dataFileId: string; name: string };

/**
 * Trash button of a Data table row: archive (any member) or delete permanently
 * (admins; the uploader while nobody else has annotated the image). The server
 * checks everything again; the dialog only shows what is possible.
 */
export function ImageActionsDialog({ projectId, dataFileId, name }: Props) {
    const t = useTranslations("Data.Actions");
    const router = useRouter();
    const { toast } = useToast();
    const [open, setOpen] = useState(false);
    // Delete asks for a second click: it cannot be undone.
    const [confirmingDelete, setConfirmingDelete] = useState(false);

    const info = useServerAction(getImageDeleteInfo);
    const archive = useServerAction(archiveImage);
    const remove = useServerAction(deleteImage);
    const busy = archive.isPending || remove.isPending;

    function onOpenChange(next: boolean) {
        if (busy) return;
        setOpen(next);
        setConfirmingDelete(false);
        if (next) info.execute({ projectId, dataFileId });
    }

    function showError(code: ImageActionErrorCode | undefined) {
        toast({ variant: "destructive", title: t(`errors.${code ?? "UNKNOWN"}`) });
    }

    function done(message: string) {
        toast({ title: message });
        setOpen(false);
        router.refresh();
    }

    async function onArchive() {
        const [result, err] = await archive.execute({ projectId, dataFileId });
        if (err || !result) return showError(undefined);
        if (!result.ok) return showError(result.code);
        done(t("archived", { name }));
    }

    async function onDelete() {
        if (!confirmingDelete) {
            setConfirmingDelete(true);
            return;
        }
        const [result, err] = await remove.execute({ projectId, dataFileId });
        if (err || !result) return showError(undefined);
        if (!result.ok) return showError(result.code);
        done(t("deleted", { name }));
    }

    const details = info.data?.ok ? info.data : null;
    const blocker = details?.blocker ?? null;
    const canDelete = details !== null && blocker === null;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogTrigger asChild>
                <Button variant="ghost" size="icon" title={t("open")} aria-label={t("open")}>
                    <Trash2 className="h-4 w-4" />
                </Button>
            </DialogTrigger>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("title", { name })}</DialogTitle>
                    <DialogDescription>{t("archiveHelp")}</DialogDescription>
                </DialogHeader>

                <div className="space-y-2 text-sm">
                    <p>{t("deleteHelp")}</p>
                    {info.isPending && (
                        <p className="flex items-center text-muted-foreground">
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            {t("loading")}
                        </p>
                    )}
                    {details && details.userAnnotationCount > 0 && (
                        <p className="font-medium">{t("annotationsLost", { count: details.userAnnotationCount })}</p>
                    )}
                    {blocker && <p className="text-muted-foreground">{t(`blocked.${blocker}`)}</p>}
                    {info.data && !info.data.ok && (
                        <p className="text-destructive">{t(`errors.${info.data.code}`)}</p>
                    )}
                </div>

                <DialogFooter className="gap-2 sm:gap-0">
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                        {t("cancel")}
                    </Button>
                    <Button variant="secondary" onClick={onArchive} disabled={busy}>
                        {archive.isPending ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                            <Archive className="mr-2 h-4 w-4" />
                        )}
                        {t("archive")}
                    </Button>
                    <Button variant="destructive" onClick={onDelete} disabled={busy || !canDelete}>
                        {remove.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        {confirmingDelete ? t("confirmDelete") : t("delete")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}