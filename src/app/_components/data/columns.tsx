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

const empty = <span className="text-gray-400 dark:text-gray-500">-</span>;

function ExpertCategoryCell({ file }: { file: RecentDataFile }) {
    const locale = useLocale();
    const expert = file.categories?.expert;
    return expert ? <span>{classLabelWithCode(expert, locale)}</span> : empty;
}

function MlSuggestionCell({ file }: { file: RecentDataFile }) {
    const locale = useLocale();
    const top = file.categories?.ml?.labels[0];
    if (!top) return empty;
    return (
        <span>
            {classLabelWithCode(top, locale)}
            <span className="text-gray-500 dark:text-gray-400">
                {" . "}
                {Math.round(top.confidence * 100)}%
            </span>
        </span>
    );
}

function FinalCategoryCell({ file }: { file: RecentDataFile }) {
    const locale = useLocale();
    const finals = file.finalCategories ?? [];
    if (finals.length === 0) return empty;
    return (
        <span title={finals.map((c) => classLabelWithCode(c, locale)).join(", ")}>
            {finals.slice(0, 2).map((c) => classLabel(c, locale)).join(", ")}
            {finals.length > 2 && <span className="text-gray-500 dark:text-gray-400"> +{finals.length - 2}</span>}
        </span>
    );
}

export const columns: ColumnDef<RecentDataFile>[] = [
    {
        accessorKey: "name",
        header: 'name',
    },
    {
        accessorKey: "uploadedAt",
        header: 'uploadedAt',
        cell: ({ row }) => {
            const date: Date = row.getValue("uploadedAt");
            const dateFormatter = new Intl.DateTimeFormat("en-US", {
                year: "numeric",
                month: "long",
                day: "numeric",
                hour: "numeric",
                minute: "numeric",
                second: "numeric",
            });

            return <div>{dateFormatter.format(date)}</div>;
        },
    },
    {
        id: "expertCategory",
        header: "expertCategory",
        cell: ({ row }) => <ExpertCategoryCell file={row.original} />,
    },
    {
        id: "mlSuggestion",
        header: "mlSuggestion",
        cell: ({ row }) => <MlSuggestionCell file={row.original} />,
    },
    {
        id: "finalCategory",
        header: "finalCategory",
        cell: ({ row }) => <FinalCategoryCell file={row.original} />,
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