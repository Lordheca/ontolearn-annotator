import prisma from "@/lib/prisma";
import { sortByPosition } from "@/lib/class-types-order";
import type { StyledClass } from "@/lib/annotation-style";

export async function fetchLegendClasses(projectId: string): Promise<StyledClass[]> {
  const classTypes = await prisma.classType.findMany({
    where: { projectId },
    select: { name: true, code: true, position: true, translations: true },
    orderBy: { createdAt: "desc" },
  });
  return sortByPosition(classTypes).map(({ code, name, translations }) => ({ code: code ?? null, name, translations }));
}