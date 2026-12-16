"use server"

import { z } from "zod";
import { authedProcedure } from "@/lib/zsa-procedures";
import { fetchUploadCsvRows } from "@/services/upload-history";

// Upload history (F1-24): the rows of one upload's CSV. The browser builds the file,
// so upload times are written in the viewer's time zone.
export const getUploadCsvRows = authedProcedure
    .createServerAction()
    .input(z.object({ projectId: z.string().min(1), key: z.string().min(1).max(80), locale: z.string().min(2).max(10).optional() }))
    .handler(async ({ input }) => fetchUploadCsvRows(input.projectId, input.key, input.locale));
