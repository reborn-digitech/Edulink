import "server-only";
import { REGULATOR_DEADLINES, deadlineApplies, deadlineWindows, streamOffersDuty, windowFiled, withNotices, type HomeTileCode, type RegulatorNoticeDates, type SchoolModuleCode, type StreamCode } from "@edulink/contracts";
import { db } from "./db";
import { todayKey } from "./dates";
import type { TranslationKey } from "./i18n/dictionary";
import { nbaTile } from "./nba-pages";
import { enteredNotices } from "./regulator-calendar";
import { currentRecordsYear, labStreams } from "./stream-records";
import { corpsSummary, lawInternshipSummary, practicalRecordSummary, teachingPracticeSummary } from "./stream-summaries";

/**
 * THE FIGURES ON THE REGISTRAR'S AND THE PRINCIPAL'S TILES (5 Oct 2026): one
 * line of live numbers under each tile the college's streams put on the home
 * — students and faculty, programmes and divisions, exam sessions running,
 * applications and claims waiting, the returns whose window is open and that
 * are not filed yet, books out, lab batches and the practical record signed, drives
 * open, internships under way, the NBA report's state, the year's moot courts,
 * teaching-practice postings and lessons observed — and the NSS unit's year
 * where a stream offers NSS. Every figure is counted on read (nothing stored),
 * only for a tile that is drawn and whose module is on, and a line is a
 * label-and-number pair so no language needs a plural.
 */

/** A line's words and numbers; `words` are values that are themselves keys (the NBA report's state), said in the reader's language. */
export type HomeFigure = { key: TranslationKey; values: Record<string, string | number>; words?: Record<string, TranslationKey> };
export type HomeFigures = { tiles: Partial<Record<HomeTileCode, HomeFigure>>; nss: { enrolled: number; hours: number } | null };

const OPEN_DRIVES = ["OPEN", "SHORTLISTING", "ROUNDS", "OFFERS"];
const UNDER_WAY = ["PROPOSED", "APPROVED", "SUBMITTED"];
const FILING_STATUS_KEY: Record<string, TranslationKey> = {
  DRAFT: "iqac.filingStatus.DRAFT",
  AWAITING_SIGNOFF: "iqac.filingStatus.AWAITING_SIGNOFF",
  SIGNED_OFF: "iqac.filingStatus.SIGNED_OFF",
  RETURNED: "iqac.filingStatus.RETURNED",
  FILED: "iqac.filingStatus.FILED",
};

/** The returns whose window is open today and that are not marked filed: an examination season, the CAP and AICTE's application are no returns kept here. */
export function returnsOpen(college: Parameters<typeof deadlineApplies>[1], today: string, filings: readonly { kind: string; year: number; status: string }[], notices: readonly RegulatorNoticeDates[] = []): number {
  return REGULATOR_DEADLINES.filter((row) => row.filing !== null && deadlineApplies(row, college) && deadlineWindows(withNotices(row, notices), today, today).some((w) => !windowFiled(row.filing, w, filings))).length;
}

export async function homeFigures(schoolId: string, input: { tiles: readonly HomeTileCode[]; modulesOn: readonly SchoolModuleCode[]; streams: readonly StreamCode[] }): Promise<HomeFigures> {
  const { tiles, modulesOn, streams } = input;
  const on = (m: SchoolModuleCode) => modulesOn.includes(m);
  const has = (tile: HomeTileCode) => tiles.includes(tile);
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true, kind: true, aicteApprovalRef: true, naacGrade: true } });
  const today = todayKey(school.timezone);
  const year = currentRecordsYear(school.timezone);
  const out: HomeFigures["tiles"] = {};
  const jobs: Promise<void>[] = [];
  const job = (fn: () => Promise<void>) => jobs.push(fn());

  if (has("people"))
    job(async () => {
      const [students, faculty] = await Promise.all([
        db.membership.count({ where: { schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null } }),
        db.membership.count({ where: { schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null } }),
      ]);
      out.people = { key: "streams.figure.people", values: { students, faculty } };
    });
  if (has("academics") && on("ACADEMICS"))
    job(async () => {
      const [programmes, divisions] = await Promise.all([db.programme.count({ where: { schoolId, archivedAt: null } }), db.division.count({ where: { schoolId } })]);
      out.academics = { key: "streams.figure.academics", values: { programmes, divisions } };
    });
  if (has("exams") && on("EXAMS"))
    job(async () => {
      const count = await db.examSession.count({ where: { schoolId, status: { notIn: ["PUBLISHED", "CLOSED"] } } });
      out.exams = { key: "streams.figure.exams", values: { count } };
    });
  if (has("admissions") && on("ADMISSIONS"))
    job(async () => {
      const count = await db.collegeApplication.count({ where: { schoolId, status: { in: ["APPLIED", "SCRUTINY"] } } });
      out.admissions = { key: "streams.figure.admissions", values: { count } };
    });
  if (has("scholarships") && on("SCHOLARSHIPS"))
    job(async () => {
      const count = await db.scholarshipClaim.count({ where: { schoolId, status: "APPLIED" } });
      out.scholarships = { key: "streams.figure.scholarships", values: { count } };
    });
  if (has("iqac") && on("IQAC"))
    job(async () => {
      const [filings, notices] = await Promise.all([db.collegeFiling.findMany({ where: { schoolId, status: "FILED" }, select: { kind: true, year: true, status: true } }), enteredNotices()]);
      const count = returnsOpen({ kind: school.kind, aicteApprovalRef: school.aicteApprovalRef, naacGrade: school.naacGrade, streams }, today, filings, notices);
      out.iqac = { key: "streams.figure.iqac", values: { count } };
    });
  if (has("library") && on("LIBRARY"))
    job(async () => {
      const count = await db.libraryIssue.count({ where: { schoolId, returnedAt: null } });
      out.library = { key: "streams.figure.library", values: { count } };
    });
  if (has("labs") && labStreams(streams))
    job(async () => {
      const p = await practicalRecordSummary(schoolId, year);
      out.labs = p.records === 0 ? { key: "streams.figure.labsNone", values: { batches: p.batches } } : { key: "streams.figure.labs", values: { batches: p.batches, signed: p.signed, records: p.records } };
    });
  if (has("placement") && on("PLACEMENT"))
    job(async () => {
      const count = await db.drive.count({ where: { schoolId, status: { in: OPEN_DRIVES } } });
      out.placement = { key: "streams.figure.placement", values: { count } };
    });
  if (has("internships") && on("PLACEMENT"))
    job(async () => {
      const count = await db.internship.count({ where: { schoolId, status: { in: UNDER_WAY } } });
      out.internships = { key: "streams.figure.internships", values: { count } };
    });
  if (has("nba") && on("IQAC"))
    job(async () => {
      // With two or more reports in the latest year the tile counts how many are signed off, rather than showing whichever was generated last (TA-479).
      const n = await nbaTile(schoolId);
      const year = n ? `${n.year}–${String((n.year + 1) % 100).padStart(2, "0")}` : "";
      const words = { state: FILING_STATUS_KEY[n?.status ?? ""] ?? ("iqac.filingStatus.DRAFT" as const) };
      out.nba = !n
        ? { key: "streams.figure.nbaNone", values: {} }
        : n.papers > 1
          ? { key: n.byCourse ? "nbaReport.page.tileReports" : "streams.figure.nbaDepartments", values: { year, done: n.signedOff, count: n.papers } }
          : n.openItems !== null
            ? { key: "nbaReport.page.tileReport", values: { year, open: n.openItems }, words }
            : { key: "streams.figure.nba", values: { year }, words };
    });
  if (has("mootCourt") && streams.includes("LAW"))
    job(async () => {
      const law = await lawInternshipSummary(schoolId, year);
      out.mootCourt = { key: "streams.figure.mootCourt", values: { count: law.mootCourts.total } };
    });
  if (has("teachingPractice") && streams.includes("EDUCATION"))
    job(async () => {
      const tp = await teachingPracticeSummary(schoolId, year);
      out.teachingPractice = tp.lessonsPlanned === 0 ? { key: "streams.figure.teachingPracticeNone", values: { postings: tp.postings } } : { key: "streams.figure.teachingPractice", values: { postings: tp.postings, observed: tp.lessonsObserved, planned: tp.lessonsPlanned } };
    });
  let nss: HomeFigures["nss"] = null;
  if (streams.some((s) => streamOffersDuty(s, "NSS_OFFICER")))
    job(async () => {
      const c = await corpsSummary(schoolId, "NSS", year);
      nss = { enrolled: c.enrolled, hours: c.hours };
    });
  await Promise.all(jobs);
  return { tiles: out, nss };
}
