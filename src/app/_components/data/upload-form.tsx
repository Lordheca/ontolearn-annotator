"use client";

import { createData, createImageBatch } from "@/actions/data";
import { createDataInputSchema } from "@/lib/validation-schemas/data";
import { zodResolver } from "@hookform/resolvers/zod";
import { Prisma, Project } from "@prisma/client";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { parseUploadError } from "@/lib/upload-errors";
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
    ZipUploadError,
    finishZipUpload,
    imagesToSend,
    openZip,
    sendZipGroup,
    startZipUpload,
} from "@/lib/zip-upload-client";

export type SourceTypeWithFields = Prisma.SourceTypeGetPayload<{
    include: {
        fields: true
    }
}>

export type Props = {
    project: Project;
    sourceTypes: SourceTypeWithFields[];
}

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
    const [zipFile, setZipFile] = useState<File | null>(null);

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

    const uploadZip = async (file: File, sourceTypeId: string) => {
        if (isUploading) return;
        setBatchFailed([]);
        setProgress({ done: 0, total: 0 }); // busy while the zip is opened and started

        const failed: Array<{ name: string; reason: string }> = [];
        let zip: OpenedZip | null = null;
        try {
            zip = await openZip(file);
            const start = await startZipUpload(project.slug, sourceTypeId, file, zip);
            const toSend = imagesToSend(zip, start);
            const total = start.imageCount;
            let done = total - toSend.length; // on resume, already-stored images count as done
            setProgress({ done, total });

            // One group at a time, never two in parallel (route contract §11.2)
            for (let i = 0; i < toSend.length; i += ZIP_GROUP_SIZE) {
                const group = toSend.slice(i, i + ZIP_GROUP_SIZE);
                try {
                    await sendZipGroup(project.slug, start.sourceId, zip, group, start.expertCodeByName);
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
            router.push(`/projects/${project.slug}/data`);
        } catch (err) {
            // Temporary: shows the error code; step 5 turns codes into translated messages
            const reason = err instanceof ZipUploadError ? err.code : String(err);
            setBatchFailed([{ name: file.name, reason }]);
        } finally {
            await zip?.close();
            setProgress(null);
        }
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
        setProgress({ done: 0, total: items.length });

        for (let start = 0; start < items.length; start += BATCH_SEND_SIZE) {
            const chunk = items.slice(start, start + BATCH_SEND_SIZE);

            // Each group sends its own files and their expert categories, in the same order
            const formData = new FormData();
            formData.append('sourceTypeId', sourceTypeId);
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
        if (failed.length > 0) {
            setBatchFailed(failed);
            setBatchItems(items.filter((item) => failed.some((f) => f.name === item.file.name)));
            return;
        }
        router.push(`/projects/${project.slug}/data`);
    };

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
                        disabled={isUploading || isPending} 
                    />
                ) : (
                    <UploadFields form={form} formFields={formFields} fields={fields} />
                )}
                <div className="flex justify-end">
                    {isBatch ? (
                        <Button type="submit" disabled={(batchItems.length === 0 && !zipFile) || isUploading || isPending}>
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