"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useServerAction } from "zsa-react";
import { ArchiveRestore, Loader2 } from "lucide-react";
import { Button } from "@/app/_components/ui/button";
import { useToast } from "@/app/_components/ui/use-toast";
import { deleteImage, restoreImage, type ImageActionErrorCode } from "@/actions/data-lifecycle";

export type ArchivedImage = {
  id: string;
  name: string;
  archivedAt: string;
  archivedBy: string | null;
  uploadedBy: string | null;
  userAnnotationCount: number;
};

export function ArchiveClient({ projectId, images }: { projectId: string; images: ArchivedImage[] }) {
  const t = useTranslations("Project.Settings.ArchivePage");

  return (
    <div className="grid gap-4">
      <div>
        <h2 className="text-xl font-semibold">{t("title")}</h2>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>
      {images.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="grid gap-3">
          {images.map((image) => (
            <ArchivedRow key={image.id} projectId={projectId} image={image} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ArchivedRow({ projectId, image }: { projectId: string; image: ArchivedImage }) {
  const t = useTranslations("Project.Settings.ArchivePage");
  const tErrors = useTranslations("Data.Actions.errors");
  const format = useFormatter();
  const router = useRouter();
  const { toast } = useToast();
  // Delete asks for a second click: it cannot be undone.
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const restore = useServerAction(restoreImage);
  const remove = useServerAction(deleteImage);
  const busy = restore.isPending || remove.isPending;
  const input = { projectId, dataFileId: image.id };

  function showError(code: ImageActionErrorCode | undefined) {
    toast({ variant: "destructive", title: tErrors(code ?? "UNKNOWN") });
  }

  async function onRestore() {
    const [result, err] = await restore.execute(input);
    if (err || !result) return showError(undefined);
    if (!result.ok) return showError(result.code);
    toast({ title: t("restored", { name: image.name }) });
    router.refresh();
  }

  async function onDelete() {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    const [result, err] = await remove.execute(input);
    if (err || !result) return showError(undefined);
    if (!result.ok) return showError(result.code);
    toast({ title: t("deleted", { name: image.name }) });
    router.refresh();
  }

  return (
    <li className="flex items-center gap-4 rounded-md border p-3">
      {/* Served to admins only: /api/files refuses archived images to everyone else. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/api/files/${image.id}?variant=preview`}
        alt={image.name}
        className="h-16 w-16 flex-none rounded object-cover bg-muted"
      />
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate font-medium">{image.name}</p>
        <p className="text-muted-foreground">
          {t("archivedBy", {
            date: format.dateTime(new Date(image.archivedAt), { dateStyle: "medium", timeStyle: "short" }),
            who: image.archivedBy ?? t("unknownUser"),
          })}
        </p>
        <p className="text-muted-foreground">
          {t("uploadedBy", { who: image.uploadedBy ?? t("unknownUser") })}
          {" · "}
          {t("annotations", { count: image.userAnnotationCount })}
        </p>
      </div>
      <div className="flex flex-none gap-2">
        <Button variant="secondary" size="sm" onClick={onRestore} disabled={busy}>
          {restore.isPending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <ArchiveRestore className="mr-2 h-4 w-4" />
          )}
          {t("restore")}
        </Button>
        <Button variant="destructive" size="sm" onClick={onDelete} disabled={busy}>
          {remove.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {confirmingDelete ? t("confirmDelete") : t("delete")}
        </Button>
      </div>
    </li>
  );
}