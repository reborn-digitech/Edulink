import { z } from "zod";

/**
 * THE WELFARE MEASURES FOR STAFF (26 December 2026), a list a year: what the college did, for whom, and how many used it.
 * Numbers alone, never a name. It is the evidence behind NAAC's question 6.3.1, and one FilingWorksheet row holds a year;
 * its kind stays out of WORKSHEET_KINDS, as the teachers counted do.
 */
export const STAFF_WELFARE_KIND = "STAFF_WELFARE";
export const WELFARE_FOR = ["TEACHING", "OTHER", "ALL"] as const;
export const WELFARE_MEASURES_MOST = 60;
export const WELFARE_FILES_MOST = 5;

const key = z.string().trim().min(1).max(64);
export const welfareMeasureSchema = z.object({ key, name: z.string().trim().min(1).max(160), kind: z.enum(WELFARE_FOR), staffUsed: z.number().int().min(0).max(100_000), amountPaise: z.number().int().min(0).max(1_000_000_000_000).optional(), fileIds: z.array(z.string().max(64)).max(WELFARE_FILES_MOST).default([]) });
export type WelfareMeasure = z.infer<typeof welfareMeasureSchema>;
export const welfareStoredSchema = z.object({ measures: z.array(welfareMeasureSchema) });

export const welfareQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });
/** `key` is made when the form opens, so a second press writes nothing. With `version`, the measure as it was read, it puts that one right. */
export const welfareSaveSchema = welfareMeasureSchema.omit({ fileIds: true }).extend({ year: z.number().int().min(2000).max(2100), version: z.string().max(64).optional(), amountPaise: z.number().int().min(0).max(1_000_000_000_000).nullable().default(null), /** A paper to add to it (POST /api/v1/uploads). */ fileId: z.string().min(8).max(64).optional() });
export type WelfareSave = z.infer<typeof welfareSaveSchema>;
export const welfareRemoveSchema = z.object({ year: z.number().int().min(2000).max(2100), key, version: z.string().min(1).max(64), /** Only this paper, and the measure stays. */ fileId: z.string().min(8).max(64).optional() });

export const staffWelfareSchema = z.object({
  year: z.number().int(),
  yearLabel: z.string(),
  years: z.array(z.object({ year: z.number().int(), label: z.string() })),
  canWrite: z.boolean(),
  measures: z.array(z.object({ key: z.string(), version: z.string(), name: z.string(), kind: z.string(), staffUsed: z.number().int(), amountPaise: z.number().int().nullable(), files: z.array(z.object({ fileId: z.string(), title: z.string() })) })),
});
export type StaffWelfare = z.infer<typeof staffWelfareSchema>;
