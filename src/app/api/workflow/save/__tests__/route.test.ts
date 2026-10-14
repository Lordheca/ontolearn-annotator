// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';

// ---------------------------------------------------------------------------
// In-memory stand-in for the Prisma calls the route makes. $transaction restores a
// snapshot when the callback throws, like a real rollback.
// ---------------------------------------------------------------------------

type Row = Record<string, any>;
interface State {
    dataFiles: Row[];
    classTypes: Row[];
    annotations: Row[];
    annotationTypes: Row[];
    areas: Row[];
    sessions: Row[];
}

function createFakeDb(seed: State) {
    let state: State = structuredClone(seed);
    let seq = 0;
    const newId = (prefix: string) => `${prefix}-${++seq}`;
    let clock = Date.parse('2026-10-14T00:00:00.000Z');
    const now = () => new Date((clock += 1000));
    const hooks = { failOnAnnotationCreate: false };

    const client = {
        dataFile: {
            findFirst: async ({ where }: any) =>
                state.dataFiles.find(
                    (f) => f.id === where.id && f.projectId === where.source.projectId
                ) ?? null,
        },
        classType: {
            findMany: async ({ where }: any) =>
                state.classTypes
                    .filter((c) => c.projectId === where.projectId && c.status === where.status)
                    .map(({ id, name }) => ({ id, name })),
        },
        annotation: {
            findMany: async ({ where }: any) =>
                state.annotations
                    .filter(
                        (a) =>
                            a.dataFileId === where.dataFileId &&
                            (where.author === undefined || a.author === where.author)
                    )
                    .map((a) => ({ id: a.id, areaOfInterestId: a.areaOfInterestId ?? null })),
            create: async ({ data }: any) => {
                if (hooks.failOnAnnotationCreate) throw new Error('simulated failure');
                const row = { id: newId('ann'), ...data, areaOfInterestId: data.areaOfInterestId ?? null };
                state.annotations.push(row);
                return row;
            },
            deleteMany: async ({ where }: any) => {
                const before = state.annotations.length;
                state.annotations = state.annotations.filter((a) => !where.id.in.includes(a.id));
                return { count: before - state.annotations.length };
            },
        },
        annotationType: {
            create: async ({ data }: any) => {
                state.annotationTypes.push({ ...data });
                return { ...data };
            },
            deleteMany: async ({ where }: any) => {
                const before = state.annotationTypes.length;
                state.annotationTypes = state.annotationTypes.filter(
                    (t) => !where.annotationId.in.includes(t.annotationId)
                );
                return { count: before - state.annotationTypes.length };
            },
        },
        areaOfInterest: {
            create: async ({ data }: any) => {
                const row = { id: newId('aoi'), ...data };
                state.areas.push(row);
                return row;
            },
            deleteMany: async ({ where }: any) => {
                const before = state.areas.length;
                state.areas = state.areas.filter(
                    (area) =>
                        !where.id.in.includes(area.id) ||
                        state.annotations.some((a) => a.areaOfInterestId === area.id)
                );
                return { count: before - state.areas.length };
            },
        },
        annotationSession: {
            create: async ({ data }: any) => {
                if (state.sessions.some((s) => s.dataFileId === data.dataFileId)) {
                    throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
                        code: 'P2002',
                        clientVersion: 'test',
                    });
                }
                const t = now();
                const row = { id: newId('ses'), ...data, createdAt: t, updatedAt: t };
                state.sessions.push(row);
                return row;
            },
            updateMany: async ({ where, data }: any) => {
                const row = state.sessions.find(
                    (s) =>
                        s.dataFileId === where.dataFileId &&
                        s.updatedAt.getTime() === where.updatedAt.getTime()
                );
                if (!row) return { count: 0 };
                Object.assign(row, data, { updatedAt: now() });
                return { count: 1 };
            },
            findUniqueOrThrow: async ({ where }: any) => {
                const row = state.sessions.find((s) => s.dataFileId === where.dataFileId);
                if (!row) throw new Error('not found');
                return row;
            },
        },
    };

    return {
        ...client,
        $transaction: async (fn: (tx: any) => Promise<unknown>) => {
            const snapshot = structuredClone(state);
            try {
                return await fn(client);
            } catch (error) {
                state = snapshot;
                throw error;
            }
        },
        get state() {
            return state;
        },
        hooks,
    };
}

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const holder = vi.hoisted(() => ({ db: null as any }));
const authMock = vi.hoisted(() => vi.fn());
const requireWriteMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/prisma', () => ({
    default: new Proxy({}, { get: (_target, key) => holder.db[key] }),
}));
vi.mock('@/server/auth', () => ({ auth: authMock }));
vi.mock('@/lib/abac-guards', () => {
    class PermissionDeniedError extends Error {}
    return { PermissionDeniedError, requireWrite: requireWriteMock };
});

import { POST } from '../route';
import { PermissionDeniedError } from '@/lib/abac-guards';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PROJECT = 'project-1';
const IMAGE = 'image-1';
const WORKFLOW = { id: 'water_crystal_annotation_v1', version: '1.1.0' };

function seed(): State {
    return {
        dataFiles: [
            { id: IMAGE, projectId: PROJECT },
            { id: 'image-other', projectId: 'project-2' },
        ],
        classTypes: [
            { id: 'ct-hex', name: 'Hexagon', projectId: PROJECT, status: 'ACTIVE' },
            { id: 'ct-den', name: 'Dendrite', projectId: PROJECT, status: 'ACTIVE' },
            { id: 'ct-si', name: 'Singular Irregular', projectId: PROJECT, status: 'ACTIVE' },
        ],
        // The image's expert category and model suggestion: must never change.
        annotations: [
            { id: 'expert-1', dataFileId: IMAGE, author: 'EXPERT', areaOfInterestId: null },
            { id: 'ml-1', dataFileId: IMAGE, author: 'ML', modelVersion: 'epp26-v1', areaOfInterestId: null },
        ],
        annotationTypes: [
            { annotationId: 'expert-1', classTypeId: 'ct-hex', rank: 1 },
            { annotationId: 'ml-1', classTypeId: 'ct-den', rank: 1, confidence: 0.8 },
        ],
        areas: [],
        sessions: [],
    };
}

let t = 0;
const ev = (stateId: string, type: string, payload: unknown, loop?: { parentState: string; iteration?: number }) => ({
    id: `${stateId}-${++t}`,
    stateId,
    type,
    timestamp: new Date(Date.UTC(2026, 9, 14, 0, 0, t)).toISOString(),
    payload,
    ...(loop ?? {}),
});
const area = (x: number) => ({ coordinates: { x, y: 0, w: 10, h: 10 } });
const LOOP = { parentState: 'subsection_loop' };

/** A regular crystal with a quality, then an irregular one with two sub-sections. */
function twoCrystals(firstClass = 'Hexagon') {
    return [
        ev('select_crystal_area', 'area', area(1)),
        ev('select_crystal_class', 'choice', { crystal: { class: firstClass } }),
        ev('quality_assessment', 'choice', { crystal: { quality: 'high' } }),
        ev('ask_more_crystals', 'yes_no', { answer: true }),
        ev('select_crystal_area', 'area', area(2)),
        ev('select_crystal_class', 'choice', { crystal: { class: 'Singular Irregular' } }),
        ev('refine_crystal_class', 'choice', { crystal: { class: 'Singular Irregular' } }),
        ev('ask_subsections', 'yes_no', { answer: true }),
        ev('select_subsection_area', 'area', area(3), LOOP),
        ev('select_subsection_classes', 'multi_choice', { subsection: { classes: ['Hexagon'] } }, LOOP),
        ev('__loop_check', 'yes_no', { answer: true }, LOOP),
        ev('select_subsection_area', 'area', area(4), { ...LOOP, iteration: 1 }),
        ev('select_subsection_classes', 'multi_choice', { subsection: { classes: ['Dendrite'] } }, { ...LOOP, iteration: 1 }),
        ev('__loop_check', 'yes_no', { answer: false }, { ...LOOP, iteration: 1 }),
        ev('ask_more_crystals', 'yes_no', { answer: false }),
    ];
}

function oneCrystal(className: string) {
    return [
        ev('select_crystal_area', 'area', area(5)),
        ev('select_crystal_class', 'choice', { crystal: { class: className } }),
        ev('quality_assessment', 'choice', { crystal: { quality: 'low' } }),
        ev('ask_more_crystals', 'yes_no', { answer: false }),
    ];
}

function save(overrides: Record<string, unknown> = {}) {
    const body = {
        projectId: PROJECT,
        dataFileId: IMAGE,
        userId: 'user-1',
        workflowContext: {},
        annotations: twoCrystals(),
        workflow: WORKFLOW,
        baseUpdatedAt: null,
        completedAt: '2026-10-14T00:00:00.000Z',
        ...overrides,
    };
    return POST(
        new NextRequest('http://localhost/api/workflow/save', {
            method: 'POST',
            body: JSON.stringify(body),
            headers: { 'content-type': 'application/json' },
        })
    );
}

const userAnnotations = () =>
    holder.db.state.annotations.filter((a: Row) => a.dataFileId === IMAGE && a.author === 'USER');
const nonUserRows = () => ({
    annotations: holder.db.state.annotations.filter((a: Row) => a.author !== 'USER'),
    annotationTypes: holder.db.state.annotationTypes.filter((t: Row) =>
        ['expert-1', 'ml-1'].includes(t.annotationId)
    ),
});
const classesOf = (annotationId: string) =>
    holder.db.state.annotationTypes
        .filter((t: Row) => t.annotationId === annotationId)
        .sort((a: Row, b: Row) => a.rank - b.rank)
        .map((t: Row) => t.classTypeId);

beforeEach(() => {
    holder.db = createFakeDb(seed());
    authMock.mockResolvedValue({ user: { id: 'user-1' } });
    requireWriteMock.mockReset();
    requireWriteMock.mockResolvedValue(undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

// ---------------------------------------------------------------------------

describe('POST /api/workflow/save', () => {
    it('first save: creates the annotations and the session with the event log', async () => {
        const events = twoCrystals();
        const response = await save({ annotations: events });
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body.annotationsCreated).toBe(4); // two crystals, two sub-sections
        expect(body.replaced).toBe(0);

        const rows = userAnnotations();
        expect(rows).toHaveLength(4);
        const [hexagon, irregular, sub1, sub2] = rows;
        expect(hexagon.quality).toBe('high');
        expect(classesOf(hexagon.id)).toEqual(['ct-hex']);
        expect(classesOf(irregular.id)).toEqual(['ct-si']);
        expect(sub1.parentAnnotationId).toBe(irregular.id);
        expect(sub2.parentAnnotationId).toBe(irregular.id);
        expect(classesOf(sub2.id)).toEqual(['ct-den']);
        expect(holder.db.state.areas).toHaveLength(4);

        const [session] = holder.db.state.sessions;
        expect(session.workflowId).toBe(WORKFLOW.id);
        expect(session.workflowVersion).toBe(WORKFLOW.version);
        expect(session.userId).toBe('user-1');
        // The loop answers are part of the stored log.
        expect(session.trace).toEqual({ format: 1, events });
        expect(session.trace.events.filter((e: Row) => e.stateId === '__loop_check')).toHaveLength(2);
        expect(body.sessionUpdatedAt).toBe(session.updatedAt.toISOString());
    });

    it('edit: replaces the USER annotations without duplicates and keeps expert and ML rows', async () => {
        const before = nonUserRows();
        const first = await (await save()).json();
        const oldAreaIds = holder.db.state.areas.map((a: Row) => a.id);

        const response = await save({
            annotations: oneCrystal('Dendrite'),
            baseUpdatedAt: first.sessionUpdatedAt,
        });
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body.replaced).toBe(4);
        expect(body.annotationsCreated).toBe(1);

        const rows = userAnnotations();
        expect(rows).toHaveLength(1);
        expect(classesOf(rows[0].id)).toEqual(['ct-den']);
        expect(rows[0].quality).toBe('low');
        // Old regions and class links are gone; only the new ones remain.
        const areaIds = holder.db.state.areas.map((a: Row) => a.id);
        for (const id of oldAreaIds) expect(areaIds).not.toContain(id);
        expect(holder.db.state.areas).toHaveLength(1);
        expect(holder.db.state.annotationTypes).toHaveLength(2 + 1);

        expect(nonUserRows()).toEqual(before);
        expect(holder.db.state.sessions).toHaveLength(1);
        expect(body.sessionUpdatedAt).not.toBe(first.sessionUpdatedAt);
    });

    it('conflict: a save started before another save gets 409 and changes nothing', async () => {
        const first = await (await save()).json();

        // Two editors opened the image at the same version; A saves first.
        const a = await save({ annotations: oneCrystal('Dendrite'), baseUpdatedAt: first.sessionUpdatedAt });
        expect(a.status).toBe(200);
        const afterA = structuredClone(holder.db.state);

        const b = await save({ annotations: oneCrystal('Hexagon'), baseUpdatedAt: first.sessionUpdatedAt });
        expect(b.status).toBe(409);
        expect((await b.json()).error).toBe('conflict');
        expect(holder.db.state).toEqual(afterA);
    });

    it('conflict: two first saves of the same image, the second gets 409', async () => {
        expect((await save()).status).toBe(200);
        const afterFirst = structuredClone(holder.db.state);

        const second = await save({ annotations: oneCrystal('Dendrite'), baseUpdatedAt: null });
        expect(second.status).toBe(409);
        expect(holder.db.state).toEqual(afterFirst);
    });

    it("another project's image: 404 and nothing written", async () => {
        const response = await save({ dataFileId: 'image-other' });
        expect(response.status).toBe(404);
        expect(holder.db.state).toEqual(seed());
    });

    it('a failure in the middle of the save leaves the previous annotation intact', async () => {
        const first = await (await save()).json();
        const afterFirst = structuredClone(holder.db.state);

        holder.db.hooks.failOnAnnotationCreate = true;
        const response = await save({
            annotations: oneCrystal('Dendrite'),
            baseUpdatedAt: first.sessionUpdatedAt,
        });

        expect(response.status).toBe(500);
        expect(holder.db.state).toEqual(afterFirst);
    });

    it('an image annotated before ticket 7c (no session) is replaced by a first save', async () => {
        holder.db.state.annotations.push({ id: 'legacy-1', dataFileId: IMAGE, author: 'USER', areaOfInterestId: 'aoi-legacy' });
        holder.db.state.areas.push({ id: 'aoi-legacy', area: {} });
        holder.db.state.annotationTypes.push({ annotationId: 'legacy-1', classTypeId: 'ct-hex', rank: 1 });

        const body = await (await save({ annotations: oneCrystal('Dendrite') })).json();

        expect(body.replaced).toBe(1);
        expect(userAnnotations()).toHaveLength(1);
        expect(holder.db.state.areas.some((a: Row) => a.id === 'aoi-legacy')).toBe(false);
        expect(holder.db.state.annotationTypes.some((t: Row) => t.annotationId === 'legacy-1')).toBe(false);
    });

    it('403 without task:write', async () => {
        requireWriteMock.mockRejectedValue(new PermissionDeniedError());
        const response = await save();
        expect(response.status).toBe(403);
        expect(holder.db.state).toEqual(seed());
    });

    it('400 without the workflow metadata', async () => {
        const response = await save({ workflow: undefined });
        expect(response.status).toBe(400);
        expect(holder.db.state).toEqual(seed());
    });

    it('401 without a session', async () => {
        authMock.mockResolvedValue(null);
        expect((await save()).status).toBe(401);
    });
});