import { Prisma } from '@prisma/client';

// In-memory stand-in for prisma.qualityVote, shared by the tests that save or vote
// (F1-09). It enforces the table's unique index: one active vote per user per crystal.

export type VoteRow = {
    id: string;
    dataFileId: string;
    crystalKey: string;
    userId: string;
    value: string;
    active: true | null;
    resetAt: Date | null;
    resetInRevision: number | null;
};

type Where = {
    dataFileId: string;
    crystalKey?: string | { in: string[] };
    userId?: string;
    active?: true | null;
};

const matches = (vote: VoteRow, where: Where) =>
    vote.dataFileId === where.dataFileId &&
    (where.crystalKey === undefined ||
        (typeof where.crystalKey === 'string'
            ? vote.crystalKey === where.crystalKey
            : where.crystalKey.in.includes(vote.crystalKey))) &&
    (where.userId === undefined || vote.userId === where.userId) &&
    (where.active === undefined || vote.active === where.active);

/** `votes` returns the current array each time, so a fake rollback can replace it. */
export function fakeQualityVoteModel(votes: () => VoteRow[]) {
    let seq = 0;
    return {
        findMany: async ({ where }: { where: Where }) => votes().filter((v) => matches(v, where)),
        updateMany: async ({ where, data }: { where: Where; data: Partial<VoteRow> }) => {
            const rows = votes().filter((v) => matches(v, where));
            for (const row of rows) Object.assign(row, data);
            return { count: rows.length };
        },
        create: async ({ data }: { data: Pick<VoteRow, 'dataFileId' | 'crystalKey' | 'userId' | 'value'> }) => {
            if (votes().some((v) => matches(v, { ...data, active: true }))) {
                throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
                    code: 'P2002',
                    clientVersion: 'test',
                });
            }
            const row: VoteRow = {
                id: `vote-${++seq}`,
                ...data,
                active: true,
                resetAt: null,
                resetInRevision: null,
            };
            votes().push(row);
            return row;
        },
    };
}