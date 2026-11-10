// In-memory stand-in for the Prisma calls of the upload paths: storeSourceImage, the v1
// files route and the browser zip-upload routes (TICKET-F1-13). $transaction restores a
// snapshot when the callback throws, like a real rollback. Only the query shapes they use are supported.

type Row = Record<string, any>;

export type FakeSourceState = {
    projects?: Row[]; // { id, slug }
    sourceTypes?: Row[]; // { id, projectId, fields: [{ id, type }] }
    sources: Row[]; // { id, projectId, status, destination, sourceTypeId?, statusInfo?, uploadedAt? }
    dataFiles: Row[]; // { id, sourceId, name, metadata, ... }
    classTypes: Row[]; // { id, projectId, code, status }
    annotations: Row[]; // { id, dataFileId, author, annotationTypes }
};

// Only the selected fields, as Prisma returns them.
function pick(row: Row, select: Record<string, boolean>): Row {
    return Object.fromEntries(Object.keys(select).filter((key) => select[key]).map((key) => [key, row[key]]));
}

export function createFakeSourceDb(seed: FakeSourceState) {
    let state: FakeSourceState = structuredClone(seed);
    let seq = 0;
    const hooks = { failOnDataFileCreate: false };

    const projectOfSource = (sourceId: string) => state.sources.find((s) => s.id === sourceId)?.projectId;

    const client: any = {
        project: {
            findUnique: async ({ where }: any) => {
                const row = (state.projects ?? []).find((p) => p.slug === where.slug);
                return row ? { id: row.id } : null;
            },
        },
        sourceType: {
            findFirst: async ({ where }: any) => {
                const row = (state.sourceTypes ?? []).find((t) => t.id === where.id && t.projectId === where.projectId);
                return row ? { id: row.id, fields: row.fields } : null;
            },
        },
        source: {
            findFirst: async ({ where, select }: any) => {
                const row = state.sources.find((s) => s.id === where.id && s.projectId === where.projectId);
                return row ? pick(row, select) : null;
            },
            findMany: async ({ where, select }: any) =>
                state.sources
                    .filter(
                        (s) =>
                            s.projectId === where.projectId &&
                            s.sourceTypeId === where.sourceTypeId &&
                            s.status === where.status
                    )
                    .sort((a, b) => b.uploadedAt - a.uploadedAt)
                    .map((s) => pick(s, select)),
            create: async ({ data, select }: any) => {
                const { fields, ...rest } = data;
                const row = { id: `src-${++seq}`, uploadedAt: new Date(Date.UTC(2026, 10, 5, 0, 0, seq)), fields: fields.create, ...rest };
                state.sources.push(row);
                return pick(row, select);
            },
            update: async ({ where, data }: any) => {
                const row = state.sources.find((s) => s.id === where.id);
                Object.assign(row!, structuredClone(data));
                return row;
            },
        },
        dataFile: {
            findFirst: async ({ where, select }: any) => {
                const row = state.dataFiles.find(
                    (f) =>
                        projectOfSource(f.sourceId) === where.source.projectId &&
                        where.metadata.path === "$.checksum" &&
                        f.metadata?.checksum === where.metadata.equals
                );
                return row ? pick(row, select) : null;
            },
            findMany: async ({ where, select }: any) =>
                state.dataFiles.filter((f) => f.sourceId === where.sourceId).map((f) => pick(f, select)),
            count: async ({ where }: any) => state.dataFiles.filter((f) => f.sourceId === where.sourceId).length,
            create: async ({ data }: any) => {
                if (hooks.failOnDataFileCreate) throw new Error("simulated failure");
                const row = { id: `df-${++seq}`, createdAt: new Date(0), updatedAt: new Date(0), ...data };
                state.dataFiles.push(row);
                return row;
            },
        },
        classType: {
            findFirst: async ({ where }: any) => {
                const row = state.classTypes.find(
                    (c) => c.projectId === where.projectId && c.code === where.code && c.status === where.status
                );
                return row ? { id: row.id, code: row.code } : null;
            },
        },
        annotation: {
            count: async ({ where }: any) =>
                state.annotations.filter(
                    (a) =>
                        a.author === where.author &&
                        state.dataFiles.some((f) => f.id === a.dataFileId && f.sourceId === where.dataFile.sourceId)
                ).length,
            findFirst: async ({ where }: any) => {
                const row = state.annotations.find((a) => a.dataFileId === where.dataFileId && a.author === where.author);
                return row ? { id: row.id } : null;
            },
            create: async ({ data }: any) => {
                const row = {
                    id: `ann-${++seq}`,
                    dataFileId: data.dataFileId,
                    author: data.author,
                    annotationTypes: data.annotationTypes.create,
                };
                state.annotations.push(row);
                return row;
            },
        },
        $transaction: async (fn: (tx: any) => Promise<unknown>) => {
            const snapshot = structuredClone(state);
            try {
                return await fn(client);
            } catch (error) {
                state = snapshot;
                throw error;
            }
        },
    };

    return { client, hooks, state: () => state };
}

export function imageFile(name: string, content: string | Uint8Array, type = "image/jpeg"): File {
    // A copy as a plain Uint8Array: Buffer / Uint8Array<ArrayBufferLike> are not a
    // BlobPart for newer TypeScript lib types.
    return new File([typeof content === "string" ? content : new Uint8Array(content)], name, { type });
}