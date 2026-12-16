/**
 * Who annotated an image, for the Annotations table and the preview: the person's name
 * instead of the author type "USER". Annotation.userId has no Prisma relation to User,
 * so the names are loaded with one separate query (fetchUserNames in services/user.ts).
 *
 * A user with no name is shown by email (F1-11 issue 12). A user no longer in the database
 * gets no name: the UI then shows the translated author type ("Annotator").
 */

export type UserNameRow = { id: string; name: string | null; email?: string | null };

/** Distinct user ids of the annotations, without nulls. */
export function annotatorIds(annotations: Array<{ userId: string | null }>): string[] {
    return Array.from(new Set(annotations.flatMap((a) => (a.userId ? [a.userId] : []))));
}

/** userId → name, or the email when the name is null or blank. Users with neither are left out. */
export function toNameMap(users: UserNameRow[]): Map<string, string> {
    const names = new Map<string, string>();
    for (const user of users) {
        const name = user.name?.trim() || user.email?.trim();
        if (name) names.set(user.id, name);
    }
    return names;
}

/** Each annotation with `userName`: the name, or null when there is none to show. */
export function withUserNames<T extends { userId: string | null }>(
    annotations: T[],
    names: Map<string, string>,
): Array<T & { userName: string | null }> {
    return annotations.map((a) => ({ ...a, userName: (a.userId && names.get(a.userId)) || null }));
}

/**
 * The annotators of an image, once each: the name, or the author type ("USER") when there
 * is no name. The author type is translated where it is shown.
 */
export function annotatorsOf(annotations: Array<{ author: string; userName?: string | null }>): string[] {
    return Array.from(new Set(annotations.map((a) => a.userName || a.author)));
}