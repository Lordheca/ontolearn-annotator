import prisma from "@/lib/prisma";
import { auth } from "@/server/auth";
import { User } from "@prisma/client";
import { toNameMap } from "../lib/annotator-names";

export const fetchUserWithEmail = async (email: string): Promise<any> => {
    return prisma.user.findUnique({
        where: {
            email
        }
    });
}

export const getUser = async(): Promise<User> => {
    const session = await auth();
    if (!session?.user?.id) {
        throw new Error("You must be logged in to get your user information");
    }

    const user = await prisma.user.findUnique({
        where: {
            id: session.user.id
        }
    });

    if (!user) {
        throw new Error("User not found");
    }

    return user;
}

/**
 * userId → name of the given users, in one query whatever the number of images.
 * Users without a name are left out (see src/lib/annotator-names.ts).
 */
export const fetchUserNames = async (ids: string[]): Promise<Map<string, string>> => {
    if (ids.length === 0) {
        return new Map();
    }
    const users = await prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, email: true },
    });
    return toNameMap(users);
}