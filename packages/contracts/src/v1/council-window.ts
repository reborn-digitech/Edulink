import { z } from "zod";

/** The next window of a council that keeps no usual days, as its notice was entered. `code` is one of REGULATOR_DEADLINE_CODES. */
export const councilWindowSchema = z.object({
  code: z.string(),
  council: z.string(),
  label: z.string(),
  source: z.string(),
  from: z.string(),
  to: z.string(),
  lateUntil: z.string().nullable(),
  /** The first calendar year of the session it is for. */
  session: z.number().int(),
  note: z.string(),
  appliedOn: z.string().nullable(),
});
export type CouncilWindow = z.infer<typeof councilWindowSchema>;
