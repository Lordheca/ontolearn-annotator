"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/app/_components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/_components/ui/table";
import { useToast } from "@/app/_components/ui/use-toast";
import { getUploadCsvRows } from "@/actions/upload-history";
import { toCsv } from "@/lib/upload-history";

export type UploadHistoryEntry = { key: string; uploadedAt: string; uploader: string | null; imageCount: number };

const pad = (n: number) => String(n).padStart(2, "0");

/** 2026-12-08 11:15 in the viewer's time zone: sorts correctly and Excel reads it as a date. */
function csvTime(iso: string): string {
    const d = new Date(iso);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Upload history (F1-24): one row per upload, each with its CSV. */
export function UploadHistory({ projectId, uploads }: { projectId: string; uploads: UploadHistoryEntry[] }) {
    const t = useTranslations("Data.Uploads");
    const tt = useTranslations("Data.Table");
    const locale = useLocale();
    const { toast } = useToast();
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

    async function download(entry: UploadHistoryEntry) {
        setBusyKey(entry.key);
        try {
            const [rows, err] = await getUploadCsvRows({ projectId, key: entry.key, locale });
            if (err || !rows) {
                toast({ variant: "destructive", title: t("failed") });
                return;
            }
            if (rows.length === 0) {
                toast({ title: t("noImages") });
                return;
            }
            const csv = toCsv(
                [tt("name"), tt("uploadedAt"), tt("mlSuggestion"), t("mlConfidence"), tt("finalCategory")],
                rows,
                csvTime
            );
            const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
            const link = document.createElement("a");
            link.href = url;
            link.download = `upload-${csvTime(entry.uploadedAt).replace(/[: ]/g, "-")}.csv`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
        } finally {
            setBusyKey(null);
        }
    }

    if (uploads.length === 0) {
        return <p className="py-6 text-sm text-muted-foreground">{t("empty")}</p>;
    }

    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>{t("when")}</TableHead>
                    <TableHead>{t("uploader")}</TableHead>
                    <TableHead className="text-right">{t("images")}</TableHead>
                    <TableHead className="text-right">{t("csv")}</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {uploads.map((entry) => (
                    <TableRow key={entry.key}>
                        <TableCell>{when.format(new Date(entry.uploadedAt))}</TableCell>
                        <TableCell>{entry.uploader ?? "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{entry.imageCount}</TableCell>
                        <TableCell className="text-right">
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={busyKey !== null}
                                onClick={() => download(entry)}
                            >
                                {busyKey === entry.key
                                    ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    : <Download className="mr-2 h-4 w-4" />}
                                {t("download")}
                            </Button>
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}
