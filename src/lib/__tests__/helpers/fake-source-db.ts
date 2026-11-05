// In-memory stand-in for the Prisma calls of storeSourceImage and the v1 files route
// (TICKET-F1-13). $transaction restores a snapshot when the callback throws, like a
// real rollback. Only the query shapes those two use are supported.

type Row = Record<string, any>;

export type FakeSourceState = {
    sources: Row[]; // { id, projectId, status, destination }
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
        source: {
            findFirst: async ({ where }: any) => {
                const row = state.sources.find((s) => s.id === where.id && s.projectId === where.projectId);
                return row ? { id: row.id, status: row.status, destination: row.destination } : null;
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

export function imageFile(name: string, content: BlobPart, type = "image/jpeg"): File {
    return new File([content], name, { type });
}