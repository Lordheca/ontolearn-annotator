// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { fakeQualityVoteModel, type VoteRow } from '@/lib/__tests__/helpers/fake-quality-votes';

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
    revisions: Row[];
    members: Row[];
    votes: Row[];
}

function createFakeDb(seed: State) {
    let state: State = structuredClone(seed);
    let seq = 0;
    const newId = (prefix: string) => `${prefix}-${++seq}`;
    let clock = Date.parse('2026-10-14T00:00:00.000Z');
    const now = () => new Date((clock += 1000));
    const hooks = { failOnAnnotationCreate: false };

    const client = {
        projectMember: {
            findFirst: async ({ where }: any) => {
                const row = state.members.find(
                    (m) => m.projectId === where.projectId && m.userId === where.userId
                );
                return row ? { role: row.role } : null;
            },
        },
        qualityVote: fakeQualityVoteModel(() => state.votes as VoteRow[]),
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
            findMany: async ({ where, select }: any) => {
                const rows = state.annotations.filter(
                    (a) =>
                        a.dataFileId === where.dataFileId &&
                        (where.author === undefined || a.author === where.author)
                );
                if (!select?.annotationTypes) {
                    return rows.map((a) => ({ id: a.id, areaOfInterestId: a.areaOfInterestId ?? null }));
                }
                // loadUserAnnotationRows: save order, with region and ranked classes.
                return [...rows]
                    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
                    .map((a) => ({
                        id: a.id,
                        crystalKey: a.crystalKey ?? null,
                        parentAnnotationId: a.parentAnnotationId ?? null,
                        quality: a.quality ?? null,
                        userId: a.userId ?? null,
                        createdAt: a.createdAt,
                        areaOfInterest: a.areaOfInterestId
                            ? { area: state.areas.find((r) => r.id === a.areaOfInterestId)?.area }
                            : null,
                        annotationTypes: state.annotationTypes
                            .filter((t) => t.annotationId === a.id)
                            .sort((x, y) => x.rank - y.rank)
                            .map((t) => {
                                const ct = state.classTypes.find((c) => c.id === t.classTypeId)!;
                                return { rank: t.rank, classType: { code: ct.code ?? null, name: ct.name } };
                            }),
                    }));
            },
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
            findFirst: async ({ where }: any) => {
                const row = state.sessions.find(
                    (s) =>
                        s.dataFileId === where.dataFileId &&
                        s.updatedAt.getTime() === where.updatedAt.getTime()
                );
                return row
                    ? {
                        workflowId: row.workflowId,
                        workflowVersion: row.workflowVersion,
                        trace: structuredClone(row.trace),
                        userId: row.userId,
                        updatedAt: new Date(row.updatedAt),
                    }
                    : null;
            },
        },
        annotationRevision: {
            findFirst: async ({ where }: any) => {
                const mine = state.revisions.filter((r) => r.dataFileId === where.dataFileId);
                return mine.length ? { revision: Math.max(...mine.map((r) => r.revision)) } : null;
            },
            create: async ({ data }: any) => {
                if (state.revisions.some((r) => r.dataFileId === data.dataFileId && r.revision === data.revision)) {
                    throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
                        code: 'P2002',
                        clientVersion: 'test',
                    });
                }
                const row = {
                    id: newId('rev'),
                    ...data,
                    trace: data.trace === Prisma.DbNull ? null : data.trace,
                    createdAt: now(),
                };
                state.revisions.push(row);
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
    class PermissionDeniedError extends Error { }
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
            { id: 'ct-hex', name: 'Hexagon', code: '1.2', projectId: PROJECT, status: 'ACTIVE' },
            { id: 'ct-den', name: 'Dendrite', code: null, projectId: PROJECT, status: 'ACTIVE' },
            { id: 'ct-si', name: 'Singular Irregular', code: '1.7', projectId: PROJECT, status: 'ACTIVE' },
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
        revisions: [],
        members: [
            { projectId: PROJECT, userId: 'user-1', role: 'USER' },
            { projectId: PROJECT, userId: 'user-2', role: 'USER' },
            { projectId: PROJECT, userId: 'admin-1', role: 'ADMIN' },
        ],
        votes: [],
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
const revisions = () =>
    holder.db.state.revisions
        .filter((r: Row) => r.dataFileId === IMAGE)
        .sort((a: Row, b: Row) => a.revision - b.revision);
const areaIds = (events: Row[]) => events.filter((e) => e.type === 'area').map((e) => e.id);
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
    vi.spyOn(console, 'error').mockImplementation(() => { });
    vi.spyOn(console, 'warn').mockImplementation(() => { });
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
        holder.db.state.annotations.push({ id: 'legacy-1', dataFileId: IMAGE, author: 'USER', userId: 'old-user', createdAt: new Date('2026-09-30T08:00:00.000Z'), areaOfInterestId: 'aoi-legacy' });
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

describe('POST /api/workflow/save — revisions and crystal keys (F1-07)', () => {
    it('first save: no revision; crystals and sub-sections get their area event id as key', async () => {
        const events = twoCrystals();
        const body = await (await save({ annotations: events })).json();

        expect(body.revision).toBeNull();
        expect(holder.db.state.revisions).toHaveLength(0);
        expect(userAnnotations().map((a: Row) => a.crystalKey)).toEqual(areaIds(events));
    });

    it('edit: one revision with the previous crystals, user, date, workflow and trace', async () => {
        const events = twoCrystals();
        const keys = areaIds(events);
        const first = await (await save({ annotations: events })).json();

        const body = await (
            await save({ annotations: oneCrystal('Dendrite'), baseUpdatedAt: first.sessionUpdatedAt })
        ).json();

        expect(body.revision).toBe(1);
        const [rev] = revisions();
        expect(rev).toMatchObject({
            revision: 1,
            userId: 'user-1',
            workflowId: WORKFLOW.id,
            workflowVersion: WORKFLOW.version,
            trace: { format: 1, events },
        });
        expect(rev.savedAt.toISOString()).toBe(first.sessionUpdatedAt);
        expect(rev.annotations).toEqual({
            format: 1,
            crystals: [
                { crystalKey: keys[0], parentKey: null, parentIndex: null, area: area(1).coordinates, classes: [{ code: '1.2', name: 'Hexagon', rank: 1 }], quality: 'high' },
                { crystalKey: keys[1], parentKey: null, parentIndex: null, area: area(2).coordinates, classes: [{ code: '1.7', name: 'Singular Irregular', rank: 1 }], quality: null },
                { crystalKey: keys[2], parentKey: keys[1], parentIndex: 1, area: area(3).coordinates, classes: [{ code: '1.2', name: 'Hexagon', rank: 1 }], quality: null },
                { crystalKey: keys[3], parentKey: keys[1], parentIndex: 1, area: area(4).coordinates, classes: [{ code: null, name: 'Dendrite', rank: 1 }], quality: null },
            ],
        });
        // The current version lives in Annotation only.
        expect(userAnnotations()).toHaveLength(1);
    });

    it('three edits by two users: revisions 1-3 with the right users', async () => {
        let base: string | null = null;
        for (const user of ['user-1', 'user-2', 'user-1', 'user-2']) {
            authMock.mockResolvedValue({ user: { id: user } });
            const body = await (
                await save({ userId: user, annotations: oneCrystal('Hexagon'), baseUpdatedAt: base })
            ).json();
            base = body.sessionUpdatedAt;
        }

        expect(revisions().map((r: Row) => [r.revision, r.userId])).toEqual([
            [1, 'user-1'],
            [2, 'user-2'],
            [3, 'user-1'],
        ]);
        expect(userAnnotations()).toHaveLength(1);
        expect(userAnnotations()[0].userId).toBe('user-2');
    });

    it('a 409 leaves no revision', async () => {
        const first = await (await save()).json();
        await save({ annotations: oneCrystal('Dendrite'), baseUpdatedAt: first.sessionUpdatedAt });
        expect(revisions()).toHaveLength(1);

        const late = await save({ annotations: oneCrystal('Hexagon'), baseUpdatedAt: first.sessionUpdatedAt });
        expect(late.status).toBe(409);
        expect(revisions()).toHaveLength(1);
    });

    it('image annotated before 7c: the first save creates revision 1 with no trace', async () => {
        const legacyAt = new Date('2026-09-30T08:00:00.000Z');
        holder.db.state.annotations.push({ id: 'legacy-1', dataFileId: IMAGE, author: 'USER', userId: 'old-user', quality: 'low', createdAt: legacyAt, areaOfInterestId: 'aoi-legacy' });
        holder.db.state.areas.push({ id: 'aoi-legacy', area: { x: 9 } });
        holder.db.state.annotationTypes.push({ annotationId: 'legacy-1', classTypeId: 'ct-hex', rank: 1 });

        const body = await (await save({ annotations: oneCrystal('Dendrite') })).json();

        expect(body.revision).toBe(1);
        const [rev] = revisions();
        expect(rev).toMatchObject({ revision: 1, trace: null, workflowId: null, workflowVersion: null, userId: 'old-user' });
        expect(rev.savedAt).toEqual(legacyAt);
        expect(rev.annotations.crystals).toEqual([
            { crystalKey: null, parentKey: null, parentIndex: null, area: { x: 9 }, classes: [{ code: '1.2', name: 'Hexagon', rank: 1 }], quality: 'low' },
        ]);
    });

    it('crystal keys: unchanged crystals keep their key, a redrawn one gets a new key', async () => {
        const events = twoCrystals();
        const keys = areaIds(events);
        const first = await (await save({ annotations: events })).json();

        // Go back one step and answer it again: every area event is kept.
        const lastAnswerRedone = [...events.slice(0, -1), ev('ask_more_crystals', 'yes_no', { answer: false })];
        const second = await (
            await save({ annotations: lastAnswerRedone, baseUpdatedAt: first.sessionUpdatedAt })
        ).json();
        expect(userAnnotations().map((a: Row) => a.crystalKey)).toEqual(keys);

        // Go back to the second crystal's area and redraw it (and its sub-sections).
        const redrawn = [...events.slice(0, 4), ...twoCrystals().slice(4)];
        await save({ annotations: redrawn, baseUpdatedAt: second.sessionUpdatedAt });

        const current = userAnnotations().map((a: Row) => a.crystalKey);
        expect(current[0]).toBe(keys[0]);
        expect(current.slice(1)).toEqual(areaIds(redrawn).slice(1));
        for (const key of current.slice(1)) expect(keys).not.toContain(key);
        // The replaced version still holds the old keys.
        expect(revisions()[1].annotations.crystals.map((c: Row) => c.crystalKey)).toEqual(keys);
    });

    it('an image-level answer has no crystal key', async () => {
        await save({ annotations: [ev('global_class', 'choice', { image: { class: 'Hexagon' } })] });
        const [row] = userAnnotations();
        expect(row.areaOfInterestId).toBeNull();
        expect(row.crystalKey).toBeNull();
    });
});

describe('POST /api/workflow/save — quality votes (F1-09)', () => {
    const votes = () => holder.db.state.votes as Row[];
    const activeVotes = () =>
        votes().filter((v) => v.active === true).map((v) => `${v.userId} ${v.value}`);
    const loginAs = (userId: string) => authMock.mockResolvedValue({ user: { id: userId } });

    it('first save by a USER: one vote, on the regular crystal', async () => {
        const events = twoCrystals();
        const body = await (await save({ annotations: events })).json();

        expect(body.votes).toEqual({ reset: 0, cast: 1 });
        expect(votes()).toHaveLength(1);
        expect(votes()[0]).toMatchObject({
            dataFileId: IMAGE,
            crystalKey: areaIds(events)[0],
            userId: 'user-1',
            value: 'high',
            active: true,
        });
    });

    it('a save by an ADMIN casts no vote', async () => {
        loginAs('admin-1');
        const res = await save({ userId: 'admin-1' });
        expect(res.status).toBe(200);
        expect(votes()).toEqual([]);
    });

    it('edit: a quality change keeps the votes, a class change resets them', async () => {
        const events = twoCrystals();
        const first = await (await save({ annotations: events })).json();

        // user-2 changes the first crystal's quality only: same area event, same class.
        loginAs('user-2');
        const lowQuality = [...events];
        lowQuality[2] = ev('quality_assessment', 'choice', { crystal: { quality: 'low' } });
        const second = await (
            await save({ userId: 'user-2', annotations: lowQuality, baseUpdatedAt: first.sessionUpdatedAt })
        ).json();
        expect(second.votes).toEqual({ reset: 0, cast: 1 });
        expect(activeVotes()).toEqual(['user-1 high', 'user-2 low']);

        // Then its class: both votes are reset, and user-2 votes on the new crystal.
        const otherClass = [...lowQuality];
        otherClass[1] = ev('select_crystal_class', 'choice', { crystal: { class: 'Dendrite' } });
        const third = await (
            await save({ userId: 'user-2', annotations: otherClass, baseUpdatedAt: second.sessionUpdatedAt })
        ).json();

        expect(third.revision).toBe(2);
        expect(third.votes).toEqual({ reset: 2, cast: 1 });
        expect(
            votes().filter((v) => v.active === null).map((v) => `${v.userId} r${v.resetInRevision}`)
        ).toEqual(['user-1 r2', 'user-2 r2']);
        expect(activeVotes()).toEqual(['user-2 low']);
    });
});