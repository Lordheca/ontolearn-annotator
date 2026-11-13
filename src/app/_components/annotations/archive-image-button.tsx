"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useServerAction } from "zsa-react";
import { Archive, Loader2 } from "lucide-react";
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
import { archiveImage } from "@/actions/data-lifecycle";

type Props = { projectId: string; projectSlug: string; dataFileId: string; name: string };

/**
 * Annotator header: archive an unusable photo without going back to the Data page.
 * Archive only; permanent deletion stays on the Data page, where its dialog explains
 * what is lost.
 */
export function ArchiveImageButton({ projectId, projectSlug, dataFileId, name }: Props) {
    const t = useTranslations("Data.Actions");
    const router = useRouter();
    const { toast } = useToast();
    const [open, setOpen] = useState(false);
    const archive = useServerAction(archiveImage);

    async function onArchive() {
        const [result, err] = await archive.execute({ projectId, dataFileId });
        if (err || !result) {
            toast({ variant: "destructive", title: t("errors.UNKNOWN") });
            return;
        }
        if (!result.ok) {
            toast({ variant: "destructive", title: t(`errors.${result.code}`) });
            return;
        }
        toast({ title: t("archived", { name }) });
        setOpen(false);
        // The image is hidden now: back to the list.
        router.push(`/projects/${projectSlug}/annotations`);
    }

    return (
        <Dialog open={open} onOpenChange={(next) => !archive.isPending && setOpen(next)}>
            <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                    <Archive className="mr-2 h-4 w-4" />
                    {t("archiveImage")}
                </Button>
            </DialogTrigger>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("archiveConfirmTitle", { name })}</DialogTitle>
                    <DialogDescription>{t("archiveConfirmHelp")}</DialogDescription>
                </DialogHeader>
                <DialogFooter className="gap-2 sm:gap-0">
                    <Button variant="outline" onClick={() => setOpen(false)} disabled={archive.isPending}>
                        {t("cancel")}
                    </Button>
                    <Button variant="secondary" onClick={onArchive} disabled={archive.isPending}>
                        {archive.isPending ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                            <Archive className="mr-2 h-4 w-4" />
                        )}
                        {t("archive")}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}