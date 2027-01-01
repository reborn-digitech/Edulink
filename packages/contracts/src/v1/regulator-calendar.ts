import { z } from "zod";
import { realDateKey } from "./calendar-keys";
import { REGULATOR_CALENDAR, type RegulatorCalendarCode, type RegulatorWindow } from "./naac";
import type { CollegeFilingKind } from "./iqac";
import type { InstitutionKind } from "./modules";
import type { StreamCode } from "./streams";
import type { Regulator } from "./academics";
import { streamsBringing } from "./council-filings";

/**
 * THE REGULATORS' CALENDAR ACROSS TENANTS (the operator's college console,
 * 4 October 2026): when each body expects something of a college, as a month
 * range that repeats every year, who it applies to, and whom at the college
 * to remind. The operator's /root/colleges/calendar reads it for the next
 * 120 days, and accounts:tidy reminds each college's IQAC and office once per
 * window when one opens within fourteen days.
 *
 * ONE TRUTH WITH THE IQAC DESK. The five returns the IQAC builder already
 * fixed in REGULATOR_CALENDAR (naac.ts) — AQAR July to December, AISHE and
 * NIRF November to January, the AICTE extension of approval 28 November to 17
 * January, the affiliation return March to May — are read from that table here,
 * never restated, so the two calendars cannot disagree. Two rows are the fee
 * proposal's, told of below. Three are the operator's own: the affiliating university's two exam seasons and the State
 * CET Cell's centralised admission (CAP) rounds.
 *
 * EVERY WINDOW IS APPROXIMATE until the operator enters the regulator's notice
 * for its year (RegulatorNotice, 23 December 2026; `withNotices` puts it in
 * place of the usual window). A regulator moves its dates by notice each
 * year; every row carries the regulator's site as `source`, and every page
 * and reminder that shows one says "check the regulator's notice". A day is
 * the first of `fromMonth` to the last of `toMonth` unless the row names the
 * day or a notice has fixed the window (RegulatorWindow, naac.ts); a range
 * whose `toMonth` is before its `fromMonth` crosses the year's end.
 *
 * WHO A ROW APPLIES TO: `kinds` (a college or an autonomous one; the
 * university affiliates both, and examines only the first), and `needs`
 * — "AICTE" only where the college has an AICTE approval reference (a
 * professional programme), "NAAC" only where it holds a NAAC grade or keeps
 * the IQAC module on — or null for every college of those kinds.
 *
 * BY STREAM (5 Oct 2026): a row may name `streams`, and then applies only to a
 * college teaching one of them, so a law college is not reminded of AICTE's
 * extension of approval. The affiliation return names the streams whose preset
 * brings its filing (`streamsBringing`, the same gate as the IQAC's documents
 * page); the AICTE extension names management and engineering, not pharmacy,
 * whose courses and seats the Pharmacy Council alone decides (Supreme Court, 5
 * March 2020), and applies besides to any college with a programme it recorded
 * under AICTE (`aicteProgramme`); the CET Cell's CAP names the
 * professional streams it admits to. Where a college's streams are known they
 * decide in place of `needs: "AICTE"` (the approval reference was the old
 * stand-in for "an AICTE programme"); a college with none recorded is judged
 * as before.
 *
 * THE OTHER COUNCILS (29 December 2026): pharmacy, law, teacher education, architecture, agriculture, medicine, nursing,
 * dentistry and the National Board of Accreditation publish new dates for each session and keep no usual ones, so none is
 * stated here. Their rows are `noticeOnly`: a window stands only once the operator has entered the notice, and `year` is
 * then the calendar year before the one the session begins in, as for AICTE. A row applies where the college runs a
 * programme under that council; for the three councils of the health sciences nothing else tells which is meant.
 *
 * Sources: NAAC's AQAR guidelines (naac.gov.in); AISHE's data-capture portal
 * (aishe.gov.in); NIRF (nirfindia.org); AICTE's approval process handbook
 * (aicte-india.org); the affiliating university's own notices (SPPU, the
 * fixtures' university, as the example: unipune.ac.in) — winter examinations
 * October to December and summer March to May for an affiliated college; the
 * State CET Cell's CAP schedule (cetcell.mahacet.org), June to August.
 */

export const REGULATOR_DEADLINE_CODES = ["AQAR", "AISHE", "NIRF", "AICTE_EOA", "AFFILIATION", "UNIVERSITY_EXAMS_WINTER", "UNIVERSITY_EXAMS_SUMMER", "CET_CAP", "FEE_PROPOSAL", "FEE_PROPOSAL_LATE", "PCI_YEARLY", "BCI_YEARLY", "NCTE_YEARLY", "COA_YEARLY", "ICAR_YEARLY", "NMC_YEARLY", "INC_YEARLY", "DCI_YEARLY", "NBA_APPLICATION"] as const;
export const regulatorDeadlineCodeSchema = z.enum(REGULATOR_DEADLINE_CODES);
export type RegulatorDeadlineCode = z.infer<typeof regulatorDeadlineCodeSchema>;

/** The college roles a reminder goes to: the IQAC coordinator, the office, and for the fee proposal the accounts office. */
export const REGULATOR_REMIND_ROLES = ["IQAC", "ADMIN", "ACCOUNTS"] as const;
export type RegulatorRemindRole = (typeof REGULATOR_REMIND_ROLES)[number];

export type RegulatorDeadline = RegulatorWindow & {
  code: RegulatorDeadlineCode;
  /** The return whose filing answers the window; null where the platform keeps none (an application, an examination season, the CAP). */
  filing: CollegeFilingKind | null;
  kinds: readonly InstitutionKind[];
  needs: "AICTE" | "NAAC" | null;
  remind: readonly RegulatorRemindRole[];
  source: string;
  /** The streams the row is for; null for every college of `kinds` (5 Oct 2026). */
  streams: readonly StreamCode[] | null;
  /** The council whose programmes bring the row, for the rows that stand by a notice alone. */
  council?: Regulator | "NBA";
};

/** The State CET Cell's centralised admission rounds: the professional streams it admits to (cetcell.mahacet.org). */
const CAP_STREAMS: readonly StreamCode[] = ["MANAGEMENT", "ENGINEERING", "PHARMACY", "LAW", "EDUCATION", "HEALTH_SCIENCES", "ARCHITECTURE", "AGRICULTURE"];

/**
 * THE FEE PROPOSAL'S TWO ROWS (24 Dec 2026): Maharashtra's Act of 2015 on unaided private professional colleges, section 14
 * as amended in 2026. The proposal for a session goes to the Fees Regulating Authority by 31 October of the year before,
 * or, with good cause and on paying costs, by 31 December. The Act names no opening day: a month's notice is ours. The Act
 * binds the other professional courses too; this one list is where a stream is added once its colleges are turned to.
 */
const FEE_PROPOSAL_STREAMS: readonly StreamCode[] = ["ENGINEERING", "MANAGEMENT", "ARCHITECTURE"];
export const isFeeProposalRow = (code: string): boolean => code === "FEE_PROPOSAL" || code === "FEE_PROPOSAL_LATE";

const BOTH_COLLEGES: readonly InstitutionKind[] = ["COLLEGE", "AUTONOMOUS_COLLEGE"];
const AFFILIATED: readonly InstitutionKind[] = ["COLLEGE"];

/** The AICTE extension's own streams: those that bring its disclosure, without pharmacy (see above). */
const EOA_STREAMS: readonly StreamCode[] = streamsBringing("AICTE_DISCLOSURE").filter((s) => s !== "PHARMACY");

/** The dates and the return of one of the IQAC desk's five rows: read, never restated. */
function iqacRow(code: RegulatorCalendarCode): RegulatorWindow & { filing: CollegeFilingKind | null } {
  const { code: _code, filing, ...window } = REGULATOR_CALENDAR.find((r) => r.code === code)!;
  return { ...window, filing: code === "AICTE_EOA" ? null : filing };
}

/** What every row that stands by a notice alone has in common. An application for approval is no return kept here, so no filing answers it: the approvals register does. */
const BY_NOTICE = { filing: null, noticeOnly: true, fromMonth: 12, toMonth: 12, kinds: BOTH_COLLEGES, needs: null, remind: ["IQAC", "ADMIN"] } as const;
const COUNCIL_ROWS: readonly RegulatorDeadline[] = [
  { ...BY_NOTICE, code: "PCI_YEARLY", council: "PCI", source: "https://pci.gov.in/", streams: ["PHARMACY"] },
  { ...BY_NOTICE, code: "BCI_YEARLY", council: "BCI", source: "https://www.barcouncilofindia.org/", streams: ["LAW"] },
  { ...BY_NOTICE, code: "NCTE_YEARLY", council: "NCTE", source: "https://ncte.gov.in/", streams: ["EDUCATION"] },
  { ...BY_NOTICE, code: "COA_YEARLY", council: "COA", source: "https://coa.org.in/", streams: ["ARCHITECTURE"] },
  { ...BY_NOTICE, code: "ICAR_YEARLY", council: "ICAR", source: "https://icar.org.in/", streams: ["AGRICULTURE"] },
  { ...BY_NOTICE, code: "NMC_YEARLY", council: "NMC", source: "https://www.nmc.org.in/", streams: ["HEALTH_SCIENCES"] },
  { ...BY_NOTICE, code: "INC_YEARLY", council: "INC", source: "https://www.indiannursingcouncil.org/", streams: ["HEALTH_SCIENCES"] },
  { ...BY_NOTICE, code: "DCI_YEARLY", council: "DCI", source: "https://dciindia.gov.in/", streams: ["HEALTH_SCIENCES"] },
  { ...BY_NOTICE, code: "NBA_APPLICATION", council: "NBA", source: "https://www.nbaind.org/", streams: streamsBringing("NBA_SAR") },
];

export const REGULATOR_DEADLINES: readonly RegulatorDeadline[] = [
  { code: "AQAR", ...iqacRow("AQAR"), kinds: BOTH_COLLEGES, needs: "NAAC", remind: ["IQAC", "ADMIN"], source: "https://naac.gov.in/", streams: null },
  { code: "AISHE", ...iqacRow("AISHE"), kinds: BOTH_COLLEGES, needs: null, remind: ["IQAC", "ADMIN"], source: "https://aishe.gov.in/", streams: null },
  { code: "NIRF", ...iqacRow("NIRF"), kinds: BOTH_COLLEGES, needs: null, remind: ["IQAC", "ADMIN"], source: "https://www.nirfindia.org/", streams: null },
  { code: "AICTE_EOA", ...iqacRow("AICTE_EOA"), kinds: BOTH_COLLEGES, needs: "AICTE", remind: ["IQAC", "ADMIN"], source: "https://www.aicte-india.org/", streams: EOA_STREAMS },
  { code: "AFFILIATION", ...iqacRow("AFFILIATION"), kinds: BOTH_COLLEGES, needs: null, remind: ["ADMIN"], source: "https://www.unipune.ac.in/", streams: streamsBringing("AFFILIATION_RETURN") },
  { code: "UNIVERSITY_EXAMS_WINTER", filing: null, fromMonth: 10, toMonth: 12, kinds: AFFILIATED, needs: null, remind: ["ADMIN"], source: "https://www.unipune.ac.in/", streams: null },
  { code: "UNIVERSITY_EXAMS_SUMMER", filing: null, fromMonth: 3, toMonth: 5, kinds: AFFILIATED, needs: null, remind: ["ADMIN"], source: "https://www.unipune.ac.in/", streams: null },
  { code: "CET_CAP", filing: null, fromMonth: 6, toMonth: 8, kinds: BOTH_COLLEGES, needs: "AICTE", remind: ["ADMIN"], source: "https://cetcell.mahacet.org/", streams: CAP_STREAMS },
  { code: "FEE_PROPOSAL", filing: null, fromMonth: 10, toMonth: 10, kinds: BOTH_COLLEGES, needs: "AICTE", remind: ["ADMIN", "ACCOUNTS"], source: "https://dte.maharashtra.gov.in/", streams: FEE_PROPOSAL_STREAMS },
  { code: "FEE_PROPOSAL_LATE", filing: null, fromMonth: 11, toMonth: 12, kinds: BOTH_COLLEGES, needs: "AICTE", remind: ["ADMIN", "ACCOUNTS"], source: "https://dte.maharashtra.gov.in/", streams: FEE_PROPOSAL_STREAMS },
  ...COUNCIL_ROWS,
];

/** What the calendar needs to know of a college to say whether a row applies; `streams` as School.streamsJson holds them (absent or empty: none recorded); `aicteProgramme` where it runs a programme, other than a pharmacy one, recorded under AICTE; `region` the State in its address and `aid` what it says of aid (AIDED, PARTLY, UNAIDED), which the fee proposal alone asks for. */
export type RegulatorSubject = { kind: string; aicteApprovalRef: string | null; naacGrade: string | null; streams?: readonly string[]; aicteProgramme?: boolean; region?: string | null; aid?: string | null; /** The councils of the programmes it runs; left out where the caller has not read them. */ councils?: readonly string[] };

export function deadlineApplies(row: RegulatorDeadline, college: RegulatorSubject): boolean {
  if (!(row.kinds as readonly string[]).includes(college.kind)) return false;
  // NAAC asks its yearly report of a college it has accredited: only a recorded grade says so (24 Dec 2026).
  if (row.needs === "NAAC" && !college.naacGrade?.trim()) return false;
  // One State's Act, for colleges that are not wholly aided; a college that says nothing of aid is taken as unaided.
  if (isFeeProposalRow(row.code) && (college.region?.trim().toLowerCase() !== "maharashtra" || college.aid === "AIDED")) return false;
  if (row.code === "AICTE_EOA" && college.aicteProgramme) return true;
  const streams = college.streams ?? [];
  if (row.council) {
    if (college.councils?.includes(row.council)) return true;
    // Medicine, nursing and dentistry are one stream here, so once the programmes are read only they can say which council is meant.
    return Boolean(row.streams?.some((s) => streams.includes(s))) && !(college.councils && row.streams!.includes("HEALTH_SCIENCES"));
  }
  // The streams, where known, decide (a law college is not reminded of AICTE's extension); the approval reference is the old stand-in.
  if (streams.length > 0) return row.streams === null || row.streams.some((s) => streams.includes(s));
  if (row.needs === "AICTE") return Boolean(college.aicteApprovalRef?.trim());
  return true;
}

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** One year's window of a row. `year` is the calendar year in which the usual window opens; `entered`: the operator's notice gave the dates; `moved`: and they differ from those that stood before it. */
export type DeadlineWindow = { from: string; to: string; year: number; returnYear: number; entered: boolean; moved: boolean; note: string; /** The last day with a late charge, where the notice gives one: until then the window is still shown and chased. */ lateUntil?: string };

/** The window of one year as it stands without the operator's notice: a notice written in the code, else the usual days. A window ends a year later than it starts when it crosses the year's end. */
function standingWindow(row: RegulatorWindow, year: number): { from: string; to: string } {
  const endYear = row.toMonth < row.fromMonth ? year + 1 : year;
  return (
    row.noticed?.find((n) => n.year === year && !n.entered) ?? {
      from: `${year}-${pad(row.fromMonth)}-${pad(row.fromDay ?? 1)}`,
      to: `${endYear}-${pad(row.toMonth)}-${pad(row.toDay ?? lastDay(endYear, row.toMonth))}`,
    }
  );
}

/** The academic year (2025 for 2025-26) a window's return covers: the one before the year running when the USUAL window opens, as the documents page starts on (defaultFilingYear). Never read from a noticed opening day, which may fall in the next calendar year. */
export function windowReturnYear(row: RegulatorWindow, year: number): number {
  return year - (row.fromMonth >= 6 ? 1 : 2);
}

/**
 * Every occurrence of a row's window that touches [fromDay, toDay] (YYYY-MM-DD,
 * both inclusive), earliest first. One a notice fixed stands in place of the
 * usual one of its year; it may open or close in another calendar year than the
 * usual one, so the years beside the stretch, and every noticed one, are read too.
 */
export function deadlineWindows(row: RegulatorWindow, fromDay: string, toDay: string): DeadlineWindow[] {
  const years = new Set((row.noticed ?? []).map((n) => n.year));
  if (!row.noticeOnly) for (let year = Number(fromDay.slice(0, 4)) - 1; year <= Number(toDay.slice(0, 4)); year++) years.add(year);
  const out: DeadlineWindow[] = [];
  for (const year of years) {
    const usual = row.noticeOnly ? null : standingWindow(row, year);
    const notice = row.noticed?.find((n) => n.year === year && n.entered);
    const dates = notice ?? usual;
    if (!dates) continue;
    const { from, to } = dates;
    const lateUntil = notice?.lateUntil ?? undefined;
    if ((lateUntil ?? to) < fromDay || from > toDay) continue;
    out.push({ from, to, year, returnYear: windowReturnYear(row, year), entered: Boolean(notice), moved: from !== usual?.from || to !== usual.to, note: notice?.note ?? "", ...(lateUntil ? { lateUntil } : {}) });
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.year - b.year);
}

/** Whether the window's own return is in: marked filed (a draft or a signed-off report has not been sent), and for the year the window is for. */
export function windowFiled(filing: string | null, window: Pick<DeadlineWindow, "returnYear">, filings: readonly { kind: string; year: number; status: string }[]): boolean {
  return filing !== null && filings.some((f) => f.kind === filing && f.status === "FILED" && f.year === window.returnYear);
}

/** What the readers need of a notice the operator entered. */
export type RegulatorNoticeDates = { code: string; year: number; opensOn: string; closesOn: string; note: string; lateUntil?: string | null };

/** A row with the operator's notices for it, each in place of its year's window. */
export function withNotices<T extends RegulatorWindow & { code: string }>(row: T, notices: readonly RegulatorNoticeDates[]): T {
  const mine = notices.filter((n) => n.code === row.code).map((n) => ({ year: n.year, from: n.opensOn, to: n.closesOn, entered: true, note: n.note, lateUntil: n.lateUntil ?? null }));
  return mine.length === 0 ? row : { ...row, noticed: [...mine, ...(row.noticed ?? [])] };
}

/** The session a window's application is for: that of the year after the one its window opens in. */
export const windowSession = (window: { year: number }): number => window.year + 1;

/**
 * The windows a notice with this opening day may move, the nearest first: that year's, the one before and the one after.
 * The operator confirms which. A council with no usual days has no window to move: there the operator confirms the session,
 * and the days named are the opening day itself.
 */
export function noticeYears(code: RegulatorDeadlineCode, opensOn: string): { year: number; from: string; to: string }[] {
  const row = REGULATOR_DEADLINES.find((r) => r.code === code)!;
  if (row.noticeOnly) {
    const about = Number(opensOn.slice(0, 4)) - (Number(opensOn.slice(5, 7)) < 6 ? 1 : 0);
    return [about, about - 1, about + 1].map((year) => ({ year, from: opensOn, to: opensOn }));
  }
  const windowIn = (year: number) => {
    const { from, to } = standingWindow(row, year);
    return { year, from, to };
  };
  const away = (w: { from: string }) => Math.abs(Date.parse(`${w.from}T00:00:00Z`) - Date.parse(`${opensOn}T00:00:00Z`));
  const about = Number(opensOn.slice(0, 4));
  const nearest = [about, about - 1, about + 1].map(windowIn).reduce((best, w) => (away(w) < away(best) ? w : best));
  return [nearest, windowIn(nearest.year - 1), windowIn(nearest.year + 1)];
}

/** GET /api/v1/operator/colleges/calendar — the next 120 days across the colleges, one entry per row and window. */
export const operatorCollegeCalendarSchema = z.object({
  today: z.string(),
  until: z.string(),
  items: z.array(
    z.object({
      code: regulatorDeadlineCodeSchema,
      from: z.string(),
      to: z.string(),
      openNow: z.boolean(),
      daysToOpen: z.number().int(),
      remind: z.array(z.enum(REGULATOR_REMIND_ROLES)),
      source: z.string(),
      colleges: z.array(z.object({ schoolId: z.string(), name: z.string(), kind: z.string() })),
      /** The dates are those of the regulator's notice as the operator entered it, with its note (23 Dec 2026). */
      noticed: z.boolean().optional(),
      note: z.string().optional(),
      lateUntil: z.string().optional(),
    }),
  ),
});
export type OperatorCollegeCalendar = z.infer<typeof operatorCollegeCalendarSchema>;

/**
 * A COUNCIL'S NOTICE THAT MOVED ONE OF ITS WINDOWS, written by the operator and read by every college. `year` is the
 * calendar year in which the usual window opens: the return's year is worked out from it, never from the noticed opening
 * day, which may fall in the next year.
 */
export const regulatorNoticeSaveSchema = z
  .object({
    code: regulatorDeadlineCodeSchema,
    year: z.number().int().min(2020).max(2100),
    opensOn: realDateKey,
    closesOn: realDateKey,
    note: z.string().trim().max(300).default(""),
    /** The last day with a late charge, where the notice gives one. */
    lateUntil: realDateKey.nullable().optional(),
  })
  .refine((n) => n.closesOn >= n.opensOn, { message: "range", path: ["closesOn"] })
  .refine((n) => !n.lateUntil || n.lateUntil >= n.closesOn, { message: "late", path: ["lateUntil"] });
export type RegulatorNoticeSave = z.infer<typeof regulatorNoticeSaveSchema>;
export const regulatorNoticeSchema = z.object({ id: z.string(), code: regulatorDeadlineCodeSchema, year: z.number().int(), opensOn: z.string(), closesOn: z.string(), note: z.string(), lateUntil: z.string().nullable().optional(), updatedAt: z.string().datetime() });
export type RegulatorNoticeView = z.infer<typeof regulatorNoticeSchema>;
/** `proposed`: where a filing and an opening day are asked with, the windows such a notice may move, the nearest first. */
export const regulatorNoticesSchema = z.object({ items: z.array(regulatorNoticeSchema), proposed: z.array(z.object({ year: z.number().int(), from: z.string(), to: z.string() })).optional() });
export const regulatorNoticesQuerySchema = z.object({ code: regulatorDeadlineCodeSchema.optional(), opensOn: realDateKey.optional() });
