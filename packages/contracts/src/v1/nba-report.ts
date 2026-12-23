import { z } from "zod";
import { missingLineSchema } from "./iqac";

/**
 * THE ENGINEERING REPORT AS A WORKING PAPER (24 December 2026): what its doors answer. The report is one row a
 * programme and year, and one a year for the college's own part, Criterion 9; `scope` is the programme's id, or
 * NBA_COLLEGE_SCOPE for that part. What the doors take is in nba-formats.ts, with the tables it is checked against; this
 * file does without them, as the councils' answer, which carries it, is read on the phone.
 *
 * Codes the phone reads (format, label, reason) are plain strings, so that one added later is not refused by a phone in use.
 */

const year = z.number().int().min(2000).max(2100);

/** One programme as the overview and the set-up name it. */
const programmeRef = z.object({ id: z.string(), code: z.string(), name: z.string(), level: z.string(), departmentId: z.string(), departmentName: z.string() });
/** `none`: why no report is made for it here, in the reader's language; null where one is. */
export const nbaProgrammeLineSchema = programmeRef.extend({ none: z.string().nullable() });

export const nbaReportItemSchema = z.object({
  code: z.string(),
  criterion: z.string(),
  text: z.string(),
  /** The most it can bring. */
  marks: z.number(),
  /** Who gives the mark: WORKED, TYPED or JUDGED. */
  markedBy: z.string(),
  /** One of ITEM_LABELS: what it wears now. */
  label: z.string(),
  /** Null is open, never nought. */
  score: z.number().nullable(),
  words: z.string(),
  /** What the mark is given for, not rounded. */
  figure: z.number().nullable(),
  /** The sum year by year, with the same in words. `year` null is the last step over all of them. */
  working: z.array(z.object({ year: z.number().int().nullable(), parts: z.record(z.string(), z.number()), result: z.number().nullable(), words: z.string() })),
  /** Why a worked item is open, and what is said beside its mark: sentences in the reader's language. */
  open: z.array(z.string()),
  notes: z.array(z.string()),
});

const teacher = z.object({ membershipId: z.string(), name: z.string(), departmentId: z.string(), designation: z.string().nullable(), qualification: z.string().nullable(), joined: z.string().nullable(), left: z.string().nullable() });

/** The whole working paper, beside the council's own answer, which the phone reads. */
export const nbaReportSchema = z.object({
  /** The programme's id, or NBA_COLLEGE_SCOPE. */
  scope: z.string(),
  programme: programmeRef.nullable(),
  year: z.number().int(),
  /** The year of a report going in today, and the years that have one. */
  suggestedYear: z.number().int(),
  years: z.array(z.number().int()),
  /** The format of the report, or the one suggested while it is not set up; null: the coordinator chooses. */
  format: z.string().nullable(),
  suggestedFormat: z.string().nullable(),
  formatChoices: z.array(z.string()),
  /** False: nobody has compared the format's tables with the Board's own file, and the page says so. */
  compared: z.boolean(),
  /** False: what is shown is suggested, and nothing can be written yet. */
  setUpDone: z.boolean(),
  canSetUp: z.boolean(),
  /** An NbaSetUp (nba-formats.ts). */
  setUp: z.object({
    engineeringProgrammeIds: z.array(z.string()),
    alliedDepartmentIds: z.array(z.string()),
    seatKindsAboveApproved: z.array(z.string()),
    teachersTakenOff: z.array(z.object({ membershipId: z.string(), year, reason: z.string() })),
    firstSessions: z.array(z.object({ programmeId: z.string(), year })),
  }),
  /** The courses the set-up may count. */
  courses: z.array(programmeRef),
  items: z.array(nbaReportItemSchema),
  criteria: z.array(z.object({ code: z.string(), text: z.string(), marks: z.number(), scope: z.string(), worked: z.number(), typed: z.number(), judged: z.number(), openItems: z.number().int() })),
  /** `openMarks`: what the open items could still bring. The total is the college's own reckoning and never a result. */
  totals: z.object({ worked: z.number(), typed: z.number(), judged: z.number(), all: z.number(), max: z.number(), openItems: z.number().int(), openMarks: z.number() }),
  /** `known` false: no letter names the year's seats, and `seats` is the number typed on the course, a help and never read. */
  seats: z.array(z.object({ programmeId: z.string(), year: z.number().int(), seats: z.number(), known: z.boolean(), notBegun: z.boolean(), missing: z.array(z.string()) })),
  teachers: z.array(
    z.object({
      year: z.number().int(),
      finished: z.boolean(),
      held: z.boolean(),
      counted: z.array(teacher),
      leftOut: z.array(teacher.extend({ why: z.string() })),
      suggested: z.array(z.object({ membershipId: z.string(), reason: z.string() })),
    }),
  ),
  /** Every figure the college may type, with what it has typed. `needsNoRecords`: a total of a year of which no records are kept here. */
  typable: z.array(z.object({ item: z.string(), year: z.number().int(), figure: z.string(), programmeId: z.string().optional(), needsNoRecords: z.boolean(), value: z.number().nullable() })),
  /** What is still to be filled in is in the council answer's `missing`; here is what the reader is told besides. */
  said: z.array(missingLineSchema),
  /** The paper made of the report, opened through the filings' file door by its programme's head too; null while none is made. While it is with the principal or signed, all above is what it kept. */
  paper: z.object({ id: z.string(), status: z.string(), generatedAt: z.string() }).nullable().optional(),
});
/** The homes' tile, web and phone: the papers of the newest year that has one. `status` and `openItems`: of the only paper; null where there are more, and `openItems` for the former format. `byCourse` false: all are departments', in the former format. */
export const nbaTileFiguresSchema = z.object({ year: z.number().int(), papers: z.number().int(), signedOff: z.number().int(), status: z.string().nullable(), openItems: z.number().int().nullable(), byCourse: z.boolean() });
export type NbaTileFigures = z.infer<typeof nbaTileFiguresSchema>;
export type NbaReport = z.infer<typeof nbaReportSchema>;
export type NbaReportItem = z.infer<typeof nbaReportItemSchema>;
