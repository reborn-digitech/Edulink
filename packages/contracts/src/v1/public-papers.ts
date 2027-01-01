import { z } from "zod";

/**
 * THE COLLEGE'S PUBLIC PAPERS (29 December 2026): the PDFs the office puts under a heading and an academic year for anybody
 * to open, each at an address that never changes. A year is its first calendar year: 2026 for 2026-27.
 */
export const PUBLIC_PAPER_HEADINGS = ["SSR", "AQAR", "IQAC_MINUTES", "CERTIFICATE", "GRADE_SHEET", "VISIT_REPORT", "SURVEY_DATA", "NIRF_DATA", "NBA_REPORT", "CREDIT_BANK", "AUDITED_STATEMENT", "ANNUAL_REPORT", "OTHER"] as const;
export const publicPaperHeadingSchema = z.enum(PUBLIC_PAPER_HEADINGS);
export type PublicPaperHeading = z.infer<typeof publicPaperHeadingSchema>;

/**
 * Who asks a college to keep a heading open, by the papers read: NAAC's manual for affiliated colleges (20 July 2023, pages
 * 26 and 34), the ranking's conditions of 2022 (the data sent, for three years) and the credit bank regulations of 2021
 * (regulation 7(6)). `afterVisit`: NAAC gives the paper only once it has assessed the college. A heading not named here is
 * offered and never called missing.
 */
export const PUBLIC_PAPERS_ASKED: readonly { by: "NAAC" | "NIRF" | "UGC"; heading: PublicPaperHeading; years?: number; afterVisit?: true }[] = [
  { by: "NAAC", heading: "SSR" },
  { by: "NAAC", heading: "AQAR" },
  { by: "NAAC", heading: "IQAC_MINUTES" },
  { by: "NAAC", heading: "SURVEY_DATA" },
  { by: "NAAC", heading: "CERTIFICATE", afterVisit: true },
  { by: "NAAC", heading: "GRADE_SHEET", afterVisit: true },
  { by: "NAAC", heading: "VISIT_REPORT", afterVisit: true },
  { by: "NIRF", heading: "NIRF_DATA", years: 3 },
  { by: "UGC", heading: "CREDIT_BANK" },
];

/** NAAC was founded in 1994: no paper of the shelf is older. */
export const PUBLIC_PAPER_FIRST_YEAR = 1994;

const words = { heading: publicPaperHeadingSchema, year: z.number().int().min(PUBLIC_PAPER_FIRST_YEAR).max(2200), title: z.string().trim().min(3).max(160) };
export const publicPaperPutUpSchema = z.object({
  ...words,
  /** A PDF the caller has just uploaded. */
  fileId: z.string().trim().min(1).max(200),
});
export type PublicPaperPutUp = z.infer<typeof publicPaperPutUpSchema>;
export const publicPaperCorrectSchema = z.object({
  ...words,
  /** The paper's `updatedAt` as it was read: refused if somebody has changed it since. */
  seen: z.string().min(1).max(40),
});
export type PublicPaperCorrect = z.infer<typeof publicPaperCorrectSchema>;

export const shelfPaperSchema = z.object({
  id: z.string(),
  heading: publicPaperHeadingSchema,
  year: z.number().int(),
  title: z.string(),
  /** The whole address, the same for as long as the row stands. */
  address: z.string(),
  publishedAt: z.string(),
  /** Null: up, and open to anybody. */
  takenDownAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type ShelfPaper = z.infer<typeof shelfPaperSchema>;
export const publicShelfDeskSchema = z.object({
  /** The public page's own address. */
  address: z.string(),
  papers: z.array(shelfPaperSchema),
  /** What is asked for and has no paper up; `years` where the last three are asked for one by one. */
  empty: z.array(z.object({ by: z.enum(["NAAC", "NIRF", "UGC"]), heading: publicPaperHeadingSchema, years: z.array(z.number().int()).nullable() })),
  /** Whether a grade from NAAC is on record; without one its certificate, grade sheet and visit report are not called missing. */
  graded: z.boolean(),
  /** The academic year today falls in: the newest a paper may stand under. */
  thisYear: z.number().int(),
});
export type PublicShelfDesk = z.infer<typeof publicShelfDeskSchema>;
