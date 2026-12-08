"use client";

import { createData, createImageBatch } from "@/actions/data";
import { createDataInputSchema } from "@/lib/validation-schemas/data";
import { zodResolver } from "@hookform/resolvers/zod";
import { Prisma, Project } from "@prisma/client";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { parseUploadError } from "@/lib/upload-errors";
import { ArchivedMatchesNotice, type ArchivedMatch } from "./archived-matches-notice";
import { redirect, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { z } from "zod";
import { useServerAction } from 'zsa-react';
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../ui/form";
import { SubmitButton } from "../ui/submit-button";
import { useToast } from "../ui/use-toast";
import SelectDataType from "./select-data-type";
import UploadFields from "./upload-fields";
import BatchFileList, { BatchItem, ClassOption } from "./batch-file-list";
import { BATCH_SEND_SIZE } from "@/lib/upload-limits";
import { Button } from "../ui/button";
import {
    OpenedZip,
    ZIP_GROUP_SIZE,
    ZipFinishResult,
    ZipStartResult,
    ZipUploadError,
    finishZipUpload,
    imagesToSend,
    openZip,
    sendZipGroup,
    startZipUpload,
} from "@/lib/zip-upload-client";
import { LabelsSummaryCell } from "../source/columns";
import { ProblemsCell } from "../source/problems-cell";

export type SourceTypeWithFields = Prisma.SourceTypeGetPayload<{
    include: {
        fields: true
    }
}>

export type Props = {
    project: Project;
    sourceTypes: SourceTypeWithFields[];
}
// Error codes of the zip-upload routes (ticket §11) that have a message in Data.Form.zipErrors.
// ZIP_UNREADABLE: zip.js could not read the file; UNKNOWN: any code this version does not know.
const ZIP_ERROR_CODES = [
    "ZIP_UNREADABLE",
    "BAD_REQUEST",
    "TOO_LARGE",
    "LABEL_FILE_MISMATCH",
    "SOURCE_TYPE_NOT_FILE",
    "SOURCE_TYPE_NOT_FOUND",
    "PROJECT_NOT_FOUND",
    "UNAUTHORIZED",
    "FORBIDDEN",
    "NOT_FOUND",
    "SOURCE_CLOSED",
    "INCOMPLETE",
    "NETWORK",
    "UNKNOWN",
] as const;
type ZipErrorCode = (typeof ZIP_ERROR_CODES)[number];
export default function UploadForm({ project, sourceTypes }: Props) {
    const { toast } = useToast();
    const t = useTranslations('Data.Form');
    const describeError = (message: string | undefined) => {
        const parsed = parseUploadError(message);
        return parsed ? t(`errors.${parsed.code}`, parsed.params) : (message ?? '');
    };
    const router = useRouter();

    const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
    const [classTypes, setClassTypes] = useState<ClassOption[]>([]);
    const [batchFailed, setBatchFailed] = useState<Array<{ name: string; reason: string }>>([]);
        // Images not stored because the same image is in the archive (batch or zip upload).
    const [archivedMatches, setArchivedMatches] = useState<ArchivedMatch[]>([]);
    const [zipFile, setZipFile] = useState<File | null>(null);
        // Result of the last finished zip upload, shown like a row of the Sources tab
    const [zipSummary, setZipSummary] = useState<{ name: string; startedAt: string; result: ZipFinishResult } | null>(null);
        // A zip whose start said `resumed`: waiting for the user to choose Continue (the zip stays open)
    const [pendingResume, setPendingResume] = useState<{ file: File; zip: OpenedZip; start: ZipStartResult } | null>(null);
    const format = useFormatter();

    const form = useForm<z.infer<typeof createDataInputSchema>>({
        resolver: zodResolver(createDataInputSchema),
        defaultValues: {
            sourceTypeId: '',
            destination: 'MANUAL',
            fields: []
        }
    })

    const { fields: formFields, remove, append } = useFieldArray({
        keyName: "key",
        control: form.control,
        name: 'fields'
    })

    const fields = sourceTypes.find((sourceType) => sourceType.id === form.getValues().sourceTypeId)?.fields || [];
    const selectedSourceType = sourceTypes.find((sourceType) => sourceType.id === form.watch('sourceTypeId'));
    const isBatch = selectedSourceType?.fields.length === 1 && selectedSourceType.fields[0].type === "FILE";

    useEffect(() => {
        if (!isBatch) return;
        let cancelled = false;
        fetch(`/api/projects/${project.slug}/class-types?status=ACTIVE`)
            .then ((response) => (response.ok ? response.json() : []))
            .then ((rows: ClassOption[]) => {
                if (!cancelled) setClassTypes(rows.map(({ id, name, code, translations }) => ({ id, name, code, translations})));
            })
            .catch(() => {
                if (!cancelled) setClassTypes([]);
            });
        return () => {
            cancelled = true;
        };
    }, [isBatch, project.slug]);

    const { execute, isPending, isError, error } = useServerAction(createData, {
        onError: ({ err }) => {
            if (!err.fieldErrors) return;

            const keys = Object.keys(err.fieldErrors) as Array<keyof typeof err.fieldErrors>;
            keys.forEach((key) => {
                const errorMessage = err.fieldErrors[key]?.join(' ');

                form.setError(key.toString(), {
                    type: 'custom',
                    message: errorMessage
                })
            })
        },
        onSuccess: () => {
            toast({
                title: t('dataUploaded')
            })
            redirect(`/projects/${project.slug}/data`)
        }
    });

    const batch = useServerAction(createImageBatch);

    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const isUploading = progress !== null;

    // Ask for confirmation if the user tries to leave while groups are still being sent
    useEffect(() => {
        if (!isUploading) return;
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = ''; // needed for Chrome to show the dialog
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [isUploading]);

    // TICKET-F1-13: read the zip in the browser and send its images in groups of 10.
    // If a group fails, the upload stays PROCESSING: choosing the same zip and submitting
    // again resumes it (the server skips what it already has).

    // Switch on the code, never on the English `error` text (route contract §11).
    // An error that is not from a route comes from zip.js: the file is not a readable zip.
    const showZipError = (file: File, err: unknown) => {
        const raw = err instanceof ZipUploadError ? err.code : "ZIP_UNREADABLE";
        const code: ZipErrorCode = (ZIP_ERROR_CODES as readonly string[]).includes(raw)
            ? (raw as ZipErrorCode)
            : "UNKNOWN";
        const missing = err instanceof ZipUploadError ? Number(err.body.missing ?? 0) : 0;
        if (!(err instanceof ZipUploadError)) console.error(err); // keep the details for debugging
        setBatchFailed([{ name: file.name, reason: t(`zipErrors.${code}`, { missing }) }]);
    };

    // Sends the images the server does not have yet, then finishes. Always closes the zip.
    const sendZip = async (file: File, zip: OpenedZip, start: ZipStartResult) => {
        const failed: Array<{ name: string; reason: string }> = [];
        try {
            const toSend = imagesToSend(zip, start);
            const total = start.imageCount;
            let done = total - toSend.length; // on resume, already-stored images count as done
            setProgress({ done, total });

            // One group at a time, never two in parallel (route contract §11.2)
            for (let i = 0; i < toSend.length; i += ZIP_GROUP_SIZE) {
                const group = toSend.slice(i, i + ZIP_GROUP_SIZE);
                try {
                    const results = await sendZipGroup(project.slug, start.sourceId, zip, group, start.expertCodeByName);
                    const found = results.flatMap((r) =>
                        r.status === "ARCHIVED" && r.archivedId ? [{ name: r.entry, dataFileId: r.archivedId }] : []
                    );
                    if (found.length > 0) setArchivedMatches((previous) => [...previous, ...found]);
                } catch (err) {
                    // 400 / 404 / 409: something is wrong with the whole upload, stop
                    if (err instanceof ZipUploadError && !err.retryable) throw err;
                    // network error or 5xx: this group failed, keep going
                    group.forEach((name) => failed.push({ name, reason: t('batchChunkFailed') }));
                }
                done += group.length;
                setProgress({ done, total });
            }

            if (failed.length > 0) {
                setBatchFailed(failed);
                return; // not finished: submitting the same zip again sends only what is missing
            }

            const result = await finishZipUpload(project.slug, start.sourceId);
            toast({ title: t('batchUploaded', { count: result.imagesStored }) });
            // Stay on the page and show the summary; the user goes to Data when ready
            setZipSummary({ name: file.name, startedAt: start.startedAt, result });
            setZipFile(null);
        } catch (err) {
            showZipError(file, err);
        } finally {
            await zip.close();
            setProgress(null);
        }
    };

    // Opens the zip and calls start. A new upload is sent at once; a resumed one asks first.
    const uploadZip = async (file: File, sourceTypeId: string) => {
        if (isUploading || pendingResume) return;
        setBatchFailed([]);
        setArchivedMatches([]);
        setZipSummary(null);
        setProgress({ done: 0, total: 0 }); // busy while the zip is opened and started

        let zip: OpenedZip | null = null;
        try {
            zip = await openZip(file);
            const start = await startZipUpload(project.slug, sourceTypeId, file, zip);
            const opened = zip;
            zip = null; // from here, sendZip or the resume prompt closes it
            if (start.resumed) {
                setPendingResume({ file, zip: opened, start });
                return;
            }
            await sendZip(file, opened, start);
        } catch (err) {
            showZipError(file, err);
        } finally {
            await zip?.close(); // only if start failed
            setProgress(null);
        }
    };

    const continueResume = () => {
        if (!pendingResume) return;
        const { file, zip, start } = pendingResume;
        setPendingResume(null);
        void sendZip(file, zip, start);
    };

    // The upload stays PROCESSING: choosing the zip again later asks again
    const cancelResume = () => {
        void pendingResume?.zip.close();
        setPendingResume(null);
    };

    const submitData = form.handleSubmit(async (data) => {
        const formData = new FormData();
        formData.append('sourceTypeId', data.sourceTypeId); 
        formData.append('destination', data.destination);

        data.fields.forEach((field: any) => {
            if (field.value instanceof FileList) {
                for (const file of Array.from(field.value as FileList)) {
                    formData.append(`fields[${field.id}]`, file);
                }
                return;
            }
            formData.append(`fields[${field.id}]`, field.value);
        });

        execute(formData);
    })

    const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        if (!isBatch) {
            submitData(event);
            return;
        }
        event.preventDefault();
        if (zipFile && selectedSourceType) {
            await uploadZip(zipFile, selectedSourceType.id);
            return;
        }

        if (batchItems.length === 0 || isUploading) return;

        const sourceTypeId = form.getValues('sourceTypeId');
        const items = batchItems; // snapshot of the list at submit time
        let uploaded = 0;
        const failed: Array<{ name: string; reason: string }> = [];
        const markChunkFailed = (chunk: BatchItem[], message?: string) =>
            chunk.forEach((item) =>
                failed.push({ name: item.file.name, reason: message ? describeError(message) : t('batchChunkFailed') }),
            );

        setBatchFailed([]);
        setArchivedMatches([]);
        const archivedFound: ArchivedMatch[] = [];
        setProgress({ done: 0, total: items.length });

        // One id for the whole batch, sent with every chunk: the upload history lists it once (F1-24).
        const uploadBatchId = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
        for (let start = 0; start < items.length; start += BATCH_SEND_SIZE) {
            const chunk = items.slice(start, start + BATCH_SEND_SIZE);

            // Each group sends its own files and their expert categories, in the same order
            const formData = new FormData();
            formData.append('sourceTypeId', sourceTypeId);
            formData.append('uploadBatchId', uploadBatchId);
            chunk.forEach((item) => {
                formData.append('files', item.file);
                formData.append('expertClassTypeIds', item.classTypeId);
            });

            try {
                const [data, err] = await batch.execute(formData);
                if (err || !data) {
                    markChunkFailed(chunk, err?.message);
                } else {
                    uploaded += data.uploaded;
                    failed.push(...data.failed.map((f) => ({ ...f, reason: describeError(f.reason) })));
                    archivedFound.push(...data.archived);
                }
            } catch {
                // network error, server stopped, etc.: this group failed, keep going
                markChunkFailed(chunk);
            }

            setProgress({ done: Math.min(start + BATCH_SEND_SIZE, items.length), total: items.length });
        }

        setProgress(null);

        if (uploaded > 0) {
            toast({ title: t('batchUploaded', { count: uploaded }) });
        }
        setArchivedMatches(archivedFound);
        if (failed.length > 0) {
            setBatchFailed(failed);
            setBatchItems(items.filter((item) => failed.some((f) => f.name === item.file.name)));
            return;
        }
        // Stay to offer the restore; otherwise go to Data as before.
        if (archivedFound.length > 0) return;
        router.push(`/projects/${project.slug}/data`);
    };
    // Single-image upload refused because the same image is archived: offer the restore.
    const singleError = isError ? parseUploadError(error?.message) : null;
    const singleArchived: ArchivedMatch | null =
        singleError?.code === "archived" && typeof singleError.params.dataFileId === "string"
            ? { name: String(singleError.params.other), dataFileId: singleError.params.dataFileId }
            : null;
    return (
        <Form {...form}>
            <form className="space-y-8" onSubmit={onSubmit}>
                {isError && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertTitle>{t('errorOccurred')}</AlertTitle>
                        <AlertDescription>
                            {describeError(error.message)}
                        </AlertDescription>
                    </Alert>
                )}
                {batchFailed.length > 0 && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertTitle>{t('batchFailed')}</AlertTitle>
                        <AlertDescription>
                            <ul className="list-disc pl-5">
                                {batchFailed.map((f) => (
                                    <li key={f.name}>{f.name}: {f.reason}</li>
                                ))}
                            </ul>
                        </AlertDescription>
                    </Alert>
                )}
                {singleArchived && (
                    <ArchivedMatchesNotice
                        projectId={project.id}
                        matches={[singleArchived]}
                        onRestored={() => router.push(`/projects/${project.slug}/data`)}
                    />
                )}
                <ArchivedMatchesNotice
                    projectId={project.id}
                    matches={archivedMatches}
                    onRestored={() => setArchivedMatches([])}
                />
                {zipSummary && (
                    <Alert>
                        <CheckCircle2 className="h-4 w-4" />
                        <AlertTitle>
                            {t('zipDone', { name: zipSummary.name, count: zipSummary.result.imagesStored })}
                        </AlertTitle>
                        <AlertDescription className="space-y-2">
                            <LabelsSummaryCell statusInfo={zipSummary.result.statusInfo} />
                            <ProblemsCell
                                source={{
                                    name: zipSummary.name,
                                    status: "COMPLETED",
                                    statusInfo: zipSummary.result.statusInfo,
                                    uploadedAt: new Date(zipSummary.startedAt),
                                }}
                            />
                            <Button
                                type="button"
                                variant="link"
                                className="h-auto px-0"
                                onClick={() => router.push(`/projects/${project.slug}/data`)}
                            >
                                {t('zipGoToData')}
                            </Button>
                        </AlertDescription>
                    </Alert>
                )}
                                {pendingResume && (
                    <Alert>
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="space-y-3">
                            <p>
                                {t('zipResume', {
                                    date: format.dateTime(new Date(pendingResume.start.startedAt), {
                                        dateStyle: 'medium',
                                        timeStyle: 'short',
                                    }),
                                    stored: pendingResume.start.storedEntries.length,
                                    total: pendingResume.start.imageCount,
                                })}
                            </p>
                            <div className="flex gap-2">
                                <Button type="button" size="sm" onClick={continueResume}>
                                    {t('zipResumeContinue')}
                                </Button>
                                <Button type="button" size="sm" variant="outline" onClick={cancelResume}>
                                    {t('zipResumeCancel')}
                                </Button>
                            </div>
                        </AlertDescription>
                    </Alert>
                )}

                <FormField
                    control={form.control}
                    name="sourceTypeId"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>{t('sourceType')}</FormLabel>
                            <FormControl>
                                <SelectDataType dataTypes={sourceTypes} value={field.value} onValueChange={(value) => {
                                    const fields = sourceTypes.find((sourceType) => sourceType.id === value)?.fields || [];
                                    remove()
                                    setBatchItems([]);
                                    setZipFile(null);
                                    setBatchFailed([]);
                                    setArchivedMatches([]);
                                    setZipSummary(null);
                                    cancelResume();
                                    fields.forEach((field) => {
                                        append({ id: field.id, value: '' })
                                    });
                                    field.onChange(value);
                                }} />
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />
                {isBatch ? (
                    <BatchFileList 
                        items={batchItems} 
                        onItemsChange={setBatchItems} 
                        zipFile={zipFile}
                        onZipChange={setZipFile}
                        classTypes={classTypes} 
                        disabled={isUploading || isPending || pendingResume !== null}
                    />
                ) : (
                    <UploadFields form={form} formFields={formFields} fields={fields} />
                )}
                <div className="flex justify-end">
                    {isBatch ? (
                        <Button type="submit" disabled={(batchItems.length === 0 && !zipFile) || isUploading || isPending || pendingResume !== null}>
                            {progress
                                ? t('batchProgress', { done: progress.done, total: progress.total })
                                : t('submit')}
                        </Button>
                    ) : (
                        <SubmitButton text={t('submit')} />
                    )}
                </div>
            </form>
        </Form>
    )
}