"use client";

import { Button } from "@/app/_components/ui/button";
import { RecentDataFile } from "@/services/data";
import { ColumnDef } from "@tanstack/react-table";
import { Download } from "lucide-react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { classLabel, classLabelWithCode } from "@/lib/class-label";
import type { DataTableMeta } from "./data-table";
import { ImageActionsDialog } from "./image-actions-dialog";

// Dates follow the UI language (they were fixed to en-US).
function DateCell({ date }: { date: Date }) {
    const locale = useLocale();
    const formatter = new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
    });
    return <div>{formatter.format(date)}</div>;
}

const empty = <span className="text-gray-400 dark:text-gray-500">-</span>;

function MlSuggestionCell({ file }: { file: RecentDataFile }) {
    const locale = useLocale();
    const top = file.categories?.ml?.labels[0];
    if (!top) return empty;
    return (
        <span>
            {classLabelWithCode(top, locale)}
            <span className="text-gray-500 dark:text-gray-400">
                {" · "}
                {Math.round(top.confidence * 100)}%
            </span>
        </span>
    );
}

// The annotator's categories, or the category given at upload (F1-22).
function CurrentCategoryCell({ file }: { file: RecentDataFile }) {
    const locale = useLocale();
    const finals = file.currentCategories ?? [];
    if (finals.length === 0) return empty;
    return (
        <span title={finals.map((c) => classLabelWithCode(c, locale)).join(", ")}>
            {finals.slice(0, 2).map((c) => classLabel(c, locale)).join(", ")}
            {finals.length > 2 && <span className="text-gray-500 dark:text-gray-400"> +{finals.length - 2}</span>}
        </span>
    );
}

// Thumbnail: the ~1000 px preview JPEG made at upload (?variant=preview), loaded only when
// its row is on screen. Hidden if it fails to load (e.g. a deep-zoom file has no preview).
function NameCell({ id, name }: { id: string; name: string }) {
    return (
        <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={`/api/files/${id}?variant=preview`}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-12 w-12 shrink-0 rounded bg-muted object-cover"
                onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
            />
            <span className="break-all">{name}</span>
        </div>
    );
}

export const columns: ColumnDef<RecentDataFile>[] = [
    {
        accessorKey: "name",
        header: 'name',
        cell: ({ row }) => <NameCell id={row.original.id} name={row.original.name} />,
    },
    {
        accessorKey: "uploadedAt",
        header: 'uploadedAt',
        cell: ({ row }) => <DateCell date={row.getValue("uploadedAt") as Date} />,
    },
    {
        id: "mlSuggestion",
        header: "mlSuggestion",
        cell: ({ row }) => <MlSuggestionCell file={row.original} />,
    },
    {
        id: "finalCategory",
        header: "finalCategory",
        cell: ({ row }) => <CurrentCategoryCell file={row.original} />,
    },
    {
        id: 'actions',
        header: 'actions',
        cell: ({ row, table }) => {
            const projectId = (table.options.meta as DataTableMeta | undefined)?.projectId;
            return (
                <div className="flex items-center">
                    <Button variant="ghost" size="icon" asChild>
                        {/*
                            File Storage Remediation Plan, Step 3: served through the
                            authenticated /api/files/[id] proxy (Step 2) instead of the
                            raw public/storage filePath.
                         */}
                        <Link href={`/api/files/${row.original.id}`} target="_blank" rel="noopener noreferrer" locale={false} download>
                            <Download className="h-4 w-4" />
                        </Link>
                    </Button>
                    {/* Only where the table knows its project (Data page, recent data). */}
                    {projectId && (
                        <ImageActionsDialog projectId={projectId} dataFileId={row.original.id} name={row.original.name} />
                    )}
                </div>
            )
        }
    }
];