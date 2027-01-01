import "server-only";
import { createHash } from "node:crypto";
import {
  ACCOUNT_HEADS,
  deadlineApplies,
  deadlineWindows,
  FEE_CUT_AFTER_MISSED,
  FEE_CUT_PERCENT,
  FEE_DECISION_DAYS,
  FEE_PROPOSAL_ADMISSIONS,
  FEE_PROPOSAL_LINES,
  FEE_PROPOSAL_STUDENT_YEARS,
  FEE_REVIEW_DAYS,
  parseStreams,
  REGULATOR_DEADLINES,
  withNotices,
  type FeeProposalAdmission,
  type FeeProposalLine,
  type FeeProposalSave,
  type FeeProposalSaved,
  type FeeProposalStage,
  type FeeProposalView,
  type RegulatorNoticeDates,
} from "@edulink/contracts";
import type { FeeProposal, Prisma } from "@prisma/client";
import { db } from "./db";
import { AccessError, RuleRefusal } from "./access-error";
import { audit } from "./audit";
import { collegeDesk, MONEY_READ, MONEY_WRITE, officeUserIds, yearKeyOf, type Desk } from "./college-office";
import { addDaysToKey, todayKey } from "./dates";
import { approvalOf, APPROVAL_SELECT, orderFromProposal, tellPrincipals } from "./fee-approval";
import { takeOwnUpload } from "./fresh-file";
import type { TranslationKey } from "./i18n/dictionary";
import { readJson, readJsonArray } from "./json";
import { noticeDate } from "./notice-dates";
import { notify } from "./notify";
import { onRolls, rollOf, yearSpan } from "./on-the-rolls";
import { enteredNotices } from "./regulator-calendar";
import type { ActiveContext } from "./session";
import { mayNote } from "./university-dues";
import { yearLinesOf } from "./year-account-heads";

/**
 * THE YEARLY FEE PROPOSAL TO THE STATE'S FEE AUTHORITY (MONEY-11, 24 December 2026): prepared here, sent through the
 * authority's own portal, and followed to its order. One row for a session, `year` being the year in which it begins.
 *
 * THE RULES are Maharashtra's (the Act of 2015 on unaided private professional colleges, section 14 as amended in 2026):
 * the proposal for a session goes by 31 October of the year before with the audited accounts of the financial year that
 * ended that March; the authority decides in 120 days; a review is asked within 15 days; two sessions missed in a row cut
 * the last approved fee by 20 per cent. A college of another State only follows its proposal here (`deadlineApplies`
 * says which college is which, as the reminders do).
 *
 * WHAT WAS SENT STANDS AS IT WAS SENT: with a day of sending the asked amounts, the cost sheet and the student numbers are
 * closed, until the day is taken off again.
 */

export const sessionName = (year: number) => yearKeyOf(new Date(Date.UTC(year, 6, 1)));
/** The April of the last financial year that is over when the proposal is due. */
export const accountYearOf = (year: number) => year - 2;

type Line = { paise: number; from: "YEAR_ACCOUNT" | "TYPED" };
type Lines = Partial<Record<FeeProposalLine, Line>>;
type Course = { programmeId: string; yearOfStudy: number | null; askedPaise: number | null; interimPaise: number | null; finalPaise: number | null };
type Students = { year: number; programmeId: string; admissionKind: FeeProposalAdmission; students: number; from: "RECORDS" | "TYPED" };

const whole = (v: unknown): number | null => (Number.isSafeInteger(v) ? (v as number) : null);
function linesOf(json: string): Lines {
  const raw = readJson<Record<string, { paise?: unknown; from?: unknown } | null>>(json, {});
  return Object.fromEntries(FEE_PROPOSAL_LINES.flatMap((code) => (whole(raw[code]?.paise) === null ? [] : [[code, { paise: raw[code]!.paise as number, from: raw[code]!.from === "YEAR_ACCOUNT" ? "YEAR_ACCOUNT" : "TYPED" }]])));
}
const coursesOf = (json: string): Course[] =>
  readJsonArray<Partial<Course> | null>(json).flatMap((c) => (typeof c?.programmeId === "string" ? [{ programmeId: c.programmeId, yearOfStudy: whole(c.yearOfStudy), askedPaise: whole(c.askedPaise), interimPaise: whole(c.interimPaise), finalPaise: whole(c.finalPaise) }] : []));
const studentsOf = (json: string): Students[] =>
  readJsonArray<Partial<Students> | null>(json).flatMap((s) => (typeof s?.programmeId === "string" && whole(s.year) !== null && whole(s.students) !== null && FEE_PROPOSAL_ADMISSIONS.includes(s.admissionKind as FeeProposalAdmission) ? [{ year: s.year!, programmeId: s.programmeId, admissionKind: s.admissionKind!, students: s.students!, from: s.from === "RECORDS" ? "RECORDS" : "TYPED" }] : []));

const print = (...of: unknown[]) => createHash("sha256").update(JSON.stringify(of)).digest("hex").slice(0, 24);
const versionsOf = (r: FeeProposal | null) => ({
  sent: print(r?.sentOn ?? null, r?.applicationNumber ?? null, r?.lateCause ?? null),
  orders: print(r?.interimOrderOn ?? null, r?.finalOrderOn ?? null, r?.reviewAskedOn ?? null, r?.interimFileId ?? null, r?.orderFileId ?? null),
  courses: print(r?.coursesJson ?? "[]"),
  lines: print(r?.linesJson ?? "{}"),
  students: print(r?.studentsJson ?? "[]"),
});

/* -------------------------------------------------------------------------- */
/* The dates                                                                   */
/* -------------------------------------------------------------------------- */

const [DUE_ROW, LATE_ROW] = (["FEE_PROPOSAL", "FEE_PROPOSAL_LATE"] as const).map((code) => REGULATOR_DEADLINES.find((r) => r.code === code)!) as [(typeof REGULATOR_DEADLINES)[number], (typeof REGULATOR_DEADLINES)[number]];

/** The last day for a session's proposal, and the last with good cause, as the calendar has them: the operator's notice first. */
export function proposalDays(year: number, notices: readonly RegulatorNoticeDates[]): { dueOn: string; lateOn: string } {
  const closes = (row: typeof DUE_ROW) => deadlineWindows(withNotices(row, notices), `${year - 1}-01-01`, `${year}-12-31`).find((w) => w.year === year - 1)?.to ?? `${year - 1}-${row === DUE_ROW ? "10" : "12"}-31`;
  const [dueOn, lateOn] = [closes(DUE_ROW), closes(LATE_ROW)];
  return { dueOn, lateOn: lateOn > dueOn ? lateOn : dueOn };
}

type Facts = { zone: string; today: string; state: string | null; bound: boolean; notices: RegulatorNoticeDates[] };
async function factsOf(schoolId: string): Promise<Facts> {
  const [s, notices] = await Promise.all([db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true, region: true, kind: true, aicteApprovalRef: true, naacGrade: true, streamsJson: true, identityJson: true } }), enteredNotices()]);
  return { zone: s.timezone, today: todayKey(s.timezone), state: s.region?.trim() || null, bound: deadlineApplies(DUE_ROW, { ...s, streams: parseStreams(s.streamsJson), aid: aidOf(s.identityJson) }), notices };
}

/** The sessions whose proposal is marked as sent, for the reminders; a college is told of a last day only while its own stands open. */
export async function sessionsSent(schoolId: string): Promise<Set<number>> {
  return new Set((await db.feeProposal.findMany({ where: { schoolId, sentOn: { not: null } }, select: { year: true } })).map((r) => r.year));
}

/** What the college's profile says of aid (School.identityJson); null where it says nothing. */
export const aidOf = (identityJson: string | null): string | null => {
  const { aid } = readJson<{ aid?: unknown }>(identityJson, {});
  return typeof aid === "string" ? aid : null;
};

function stageOf(row: Pick<FeeProposal, "sentOn" | "interimOrderOn" | "finalOrderOn"> | undefined, year: number, f: Facts): FeeProposalStage {
  if (!row) return "NOT_STARTED";
  if (row.finalOrderOn) return "FINAL";
  if (row.interimOrderOn) return "INTERIM";
  if (row.sentOn) return "SENT";
  if (!f.bound) return "OPEN";
  const { dueOn, lateOn } = proposalDays(year, f.notices);
  return f.today > lateOn ? "MISSED" : f.today > dueOn ? "LATE" : "OPEN";
}

/** The session a page opens on: the one whose proposal is prepared from July, else the one whose order is followed. */
const sessionNow = (today: string) => Number(today.slice(0, 4)) + (today.slice(5) >= "07-01" ? 1 : 0);
const newestSession = (today: string) => Number(today.slice(0, 4)) + 1;
const SESSIONS_OFFERED = 7;

/* -------------------------------------------------------------------------- */
/* The page                                                                    */
/* -------------------------------------------------------------------------- */

const cellKey = (year: number, programmeId: string, kind: string) => `${year}|${programmeId}|${kind}`;

/** The students on the rolls of each of these sessions by course and the way they were admitted, counted from the records. A session that has not begun has none. */
async function recordedStudents(schoolId: string, f: Pick<Facts, "zone" | "today">, years: readonly number[]): Promise<Map<string, number>> {
  const [roll, records, enrolments] = await Promise.all([
    rollOf(schoolId, f.zone),
    db.pupilRecord.findMany({ where: { schoolId, admissionQuota: { not: null } }, select: { studentMembershipId: true, admissionQuota: true } }),
    db.programmeEnrolment.findMany({ where: { schoolId }, select: { studentMembershipId: true, programmeId: true, quota: true } }),
  ]);
  const byRecord = new Map(records.map((r) => [r.studentMembershipId, r.admissionQuota]));
  const byEnrolment = new Map(enrolments.map((e) => [`${e.studentMembershipId}|${e.programmeId}`, e.quota]));
  const out = new Map<string, number>();
  for (const year of years) {
    const span = yearSpan(year);
    if (span.from > f.today) continue;
    for (const s of roll) {
      if (!s.seat || !onRolls(s, span)) continue;
      const said = byEnrolment.get(`${s.id}|${s.seat.programmeId}`) ?? byRecord.get(s.id) ?? "";
      const kind = FEE_PROPOSAL_ADMISSIONS.includes(said as FeeProposalAdmission) ? said : "NOT_RECORDED";
      const key = cellKey(year, s.seat.programmeId, kind);
      out.set(key, (out.get(key) ?? 0) + 1);
    }
  }
  return out;
}

const studentYearsOf = (year: number) => Array.from({ length: FEE_PROPOSAL_STUDENT_YEARS }, (_, i) => year - FEE_PROPOSAL_STUDENT_YEARS + i);

/** The course's row for a year of study: the one that names the year before the one for every year. */
const rowFor = (courses: readonly Course[], programmeId: string, yearOfStudy: number | null) => {
  const mine = courses.filter((c) => c.programmeId === programmeId && c.finalPaise !== null);
  return mine.find((c) => c.yearOfStudy !== null && c.yearOfStudy === yearOfStudy) ?? mine.find((c) => c.yearOfStudy === null);
};

/** The structures of the session that begins in `year`, by the year its academic year starts. */
const structuresWhere = (schoolId: string, year: number): Prisma.FeeStructureWhereInput => ({ schoolId, programmeId: { not: null }, archivedAt: null, year: { startDate: { gte: new Date(`${year}-01-01T00:00:00.000Z`), lte: new Date(`${year}-12-31T23:59:59.999Z`) } } });

/** One session's proposal, for the accounts office, the office and the principal. */
export async function feeProposal(ctx: ActiveContext, asked?: number): Promise<FeeProposalView> {
  const d = await collegeDesk(ctx, MONEY_READ);
  const f = await factsOf(d.schoolId);
  const newest = newestSession(f.today);
  const year = asked ?? sessionNow(f.today);
  if (year > newest) throw new RuleRefusal("collegeOffice.refuseProposalYear", 422, undefined, "year");
  const [rows, programmes, accounts, canWrite] = await Promise.all([
    db.feeProposal.findMany({ where: { schoolId: d.schoolId }, orderBy: { year: "desc" } }),
    db.programme.findMany({ where: { schoolId: d.schoolId }, orderBy: [{ code: "asc" }, { id: "asc" }], select: { id: true, code: true, name: true, durationYears: true, archivedAt: true } }),
    db.yearAccount.findUnique({ where: { schoolId_year: { schoolId: d.schoolId, year: accountYearOf(year) } }, select: { linesJson: true, auditedOn: true } }),
    mayNote(d),
  ]);
  const row = rows.find((r) => r.year === year) ?? null;
  const name = new Map(programmes.map((p) => [p.id, `${p.code} · ${p.name}`]));
  const nameOf = (id: string) => name.get(id) ?? "—";
  const [lines, courses, typed] = [linesOf(row?.linesJson ?? "{}"), coursesOf(row?.coursesJson ?? "[]"), studentsOf(row?.studentsJson ?? "[]")];
  const years = studentYearsOf(year);
  const [recorded, structures] = await Promise.all([
    f.bound ? recordedStudents(d.schoolId, f, years) : new Map<string, number>(),
    row?.finalOrderOn ? db.feeStructure.findMany({ where: { ...structuresWhere(d.schoolId, year), programmeId: { in: courses.map((c) => c.programmeId) } }, orderBy: [{ programmeId: "asc" }, { yearOfStudy: "asc" }, { category: "asc" }, { id: "asc" }], select: { ...APPROVAL_SELECT, yearOfStudy: true } }) : [],
  ]);

  const stages = new Map(rows.map((r) => [r.year, stageOf(r, r.year, f)]));
  const stage = stages.get(year) ?? "NOT_STARTED";
  const missed: number[] = [];
  if (f.bound && ["NOT_STARTED", "OPEN", "LATE", "MISSED"].includes(stage)) for (let y = stage === "MISSED" ? year : year - 1; stages.get(y) === "MISSED"; y--) missed.push(y);
  const last = missed.length >= FEE_CUT_AFTER_MISSED ? rows.find((r) => r.year < missed.at(-1)! && r.finalOrderOn !== null && coursesOf(r.coursesJson).some((c) => c.finalPaise !== null)) : undefined;

  const accountLines = yearLinesOf(accounts?.linesJson ?? "{}");
  const side = new Map<string, "INCOME" | "SPENDING">(ACCOUNT_HEADS.map((h) => [h.code, h.side]));
  const cells = new Map(typed.map((s) => [cellKey(s.year, s.programmeId, s.admissionKind), s]));
  const named = new Set([...courses.map((c) => c.programmeId), ...typed.map((s) => s.programmeId), ...[...recorded.keys()].map((k) => k.split("|")[1]!)]);
  const listed = programmes.filter((p) => !p.archivedAt || named.has(p.id));
  return {
    year,
    years: [...new Set([...Array.from({ length: SESSIONS_OFFERED }, (_, i) => newest - i), ...rows.map((r) => r.year), year])].sort((a, b) => b - a).map((y) => ({ year: y, stage: stages.get(y) ?? "NOT_STARTED" })),
    stage,
    state: row?.state ?? f.state,
    bound: f.bound,
    sentOn: row?.sentOn ?? null,
    applicationNumber: row?.applicationNumber ?? null,
    lateCause: row?.lateCause ?? null,
    interimOrderOn: row?.interimOrderOn ?? null,
    finalOrderOn: row?.finalOrderOn ?? null,
    reviewAskedOn: row?.reviewAskedOn ?? null,
    interimFileId: row?.interimFileId ?? null,
    orderFileId: row?.orderFileId ?? null,
    dates: f.bound ? { ...proposalDays(year, f.notices), decisionBy: row?.sentOn ? addDaysToKey(row.sentOn, FEE_DECISION_DAYS) : null, reviewBy: row?.finalOrderOn ? addDaysToKey(row.finalOrderOn, FEE_REVIEW_DAYS) : null } : null,
    missed,
    cut: last ? coursesOf(last.coursesJson).flatMap((c) => (c.finalPaise === null ? [] : [{ programmeName: nameOf(c.programmeId), yearOfStudy: c.yearOfStudy, session: last.year, approvedPaise: c.finalPaise, afterPaise: Math.round((c.finalPaise * (100 - FEE_CUT_PERCENT)) / 100) }])) : [],
    accountYear: accountYearOf(year),
    accountAuditedOn: accounts?.auditedOn ?? null,
    lines: FEE_PROPOSAL_LINES.map((code) => ({ code, side: side.get(code) ?? "APART", paise: lines[code]?.paise ?? null, from: lines[code]?.from ?? null, accountPaise: side.has(code) ? (accountLines[code as keyof typeof accountLines]?.paise ?? null) : null })),
    courses: courses.map((c) => ({ ...c, programmeName: nameOf(c.programmeId) })),
    programmes: listed.map((p) => ({ id: p.id, name: nameOf(p.id), years: p.durationYears, open: !p.archivedAt })),
    students: years.flatMap((y) => listed.flatMap((p) => FEE_PROPOSAL_ADMISSIONS.flatMap((admissionKind) => {
      const key = cellKey(y, p.id, admissionKind);
      const [cell, here] = [cells.get(key), recorded.get(key) ?? 0];
      return cell || here ? [{ year: y, programmeId: p.id, programmeName: nameOf(p.id), admissionKind, students: cell?.students ?? null, from: cell?.from ?? null, recorded: here }] : [];
    }))),
    fill: structures.flatMap((s) => {
      const c = rowFor(courses, s.programmeId!, s.yearOfStudy);
      return c ? [{ structureId: s.id, name: s.name, programmeName: nameOf(s.programmeId!), yearOfStudy: s.yearOfStudy, nowPaise: s.approvedPaise, willPaise: c.finalPaise!, chargedPaise: approvalOf(s).comparedPaise }] : [];
    }),
    canWrite,
    versions: versionsOf(row),
  };
}

/* -------------------------------------------------------------------------- */
/* What the accounts office writes                                             */
/* -------------------------------------------------------------------------- */

type Tx = typeof db;
type Written = { data: Prisma.FeeProposalUpdateInput; changed: number; meta: Prisma.InputJsonObject } | null;
type Of<P extends FeeProposalSave["part"]> = Extract<FeeProposalSave, { part: P }>;

const refuse = (key: ConstructorParameters<typeof RuleRefusal>[0], field?: string, vars?: Record<string, string | number>, status: 409 | 422 = 422) => new RuleRefusal(key, status, vars, field);
const older = () => refuse("collegeOffice.refuseYearChanged", undefined, undefined, 409);
/** What was sent is closed: the asked amounts, the cost sheet and the numbers. */
const assertNotSent = (row: FeeProposal) => {
  if (row.sentOn) throw refuse("collegeOffice.refuseProposalSent", undefined, undefined, 409);
};

function sentPart(row: FeeProposal, p: Of<"SENT">, f: Facts): Written {
  const { dueOn } = proposalDays(p.year, f.notices);
  const late = f.bound && p.sentOn !== null && p.sentOn > dueOn;
  const next = { sentOn: p.sentOn, applicationNumber: p.applicationNumber || null, lateCause: late ? p.lateCause || null : null };
  if (next.sentOn === row.sentOn && next.applicationNumber === row.applicationNumber && next.lateCause === row.lateCause) return null;
  if (p.version !== versionsOf(row).sent) throw older();
  if (p.sentOn === null && (row.interimOrderOn || row.finalOrderOn)) throw refuse("collegeOffice.refuseProposalOrdered", "sentOn", undefined, 409);
  if (p.sentOn === null && (p.applicationNumber || p.lateCause)) throw refuse("collegeOffice.refuseProposalSentDay", "sentOn");
  if (p.sentOn !== null) {
    if (p.sentOn > f.today || p.sentOn < `${p.year - 1}-01-01`) throw refuse("collegeOffice.refuseProposalSentOn", "sentOn", { from: p.year - 1 });
    const first = [row.interimOrderOn, row.finalOrderOn].filter((x) => x !== null).sort()[0];
    if (first && p.sentOn > first) throw refuse("collegeOffice.refuseProposalSentAfterOrder", "sentOn");
    if (late && !next.lateCause) throw refuse("collegeOffice.refuseProposalCause", "lateCause");
  }
  return { data: next, changed: 1, meta: { sentOn: next.sentOn, was: row.sentOn, late } };
}

async function ordersPart(tx: Tx, d: Desk, row: FeeProposal, p: Of<"ORDERS">, f: Facts): Promise<Written> {
  const days = { interimOrderOn: p.interimOrderOn, finalOrderOn: p.finalOrderOn, reviewAskedOn: p.reviewAskedOn };
  const files = { interimFileId: p.interimFileId === undefined ? row.interimFileId : p.interimFileId, orderFileId: p.orderFileId === undefined ? row.orderFileId : p.orderFileId };
  const next = { ...days, ...files };
  const moved = (Object.keys(next) as (keyof typeof next)[]).filter((k) => next[k] !== row[k]);
  if (!moved.length) return null;
  if (p.version !== versionsOf(row).orders) throw older();
  if (!row.sentOn && (p.interimOrderOn || p.finalOrderOn)) throw refuse("collegeOffice.refuseProposalNotSent", p.interimOrderOn ? "interimOrderOn" : "finalOrderOn");
  for (const k of ["interimOrderOn", "finalOrderOn", "reviewAskedOn"] as const) if (days[k] && (days[k]! > f.today || days[k]! < row.sentOn!)) throw refuse("collegeOffice.refuseProposalOrderDay", k);
  if (p.reviewAskedOn && !p.finalOrderOn) throw refuse("collegeOffice.refuseProposalReview", "reviewAskedOn");
  // After a review the authority may give a new final order: its day then stands after the day the review was asked.
  if (p.reviewAskedOn && p.reviewAskedOn < p.finalOrderOn! && p.reviewAskedOn !== row.reviewAskedOn) throw refuse("collegeOffice.refuseProposalReview", "reviewAskedOn");
  if (p.interimOrderOn && p.finalOrderOn && p.finalOrderOn < p.interimOrderOn) throw refuse("collegeOffice.refuseProposalOrderTurned", "finalOrderOn");
  if (files.interimFileId && !p.interimOrderOn) throw refuse("collegeOffice.refuseProposalPaperDay", "interimOrderOn");
  if (files.orderFileId && !p.finalOrderOn) throw refuse("collegeOffice.refuseProposalPaperDay", "finalOrderOn");
  for (const k of ["interimFileId", "orderFileId"] as const)
    if (files[k] && files[k] !== row[k])
      await takeOwnUpload(d, files[k]!, null, tx).catch((error) => {
        throw error instanceof RuleRefusal ? refuse(error.key, k) : error;
      });
  return { data: next, changed: moved.length, meta: { ...days, papers: moved.filter((k) => k.endsWith("FileId")) } };
}

async function coursesPart(tx: Tx, d: Desk, row: FeeProposal, p: Of<"COURSES">): Promise<Written> {
  const was = coursesOf(row.coursesJson);
  const next: Course[] = p.courses.filter((c) => c.askedPaise !== null || c.interimPaise !== null || c.finalPaise !== null);
  const json = JSON.stringify(next);
  if (json === JSON.stringify(was)) return null;
  if (p.version !== versionsOf(row).courses) throw older();
  const at = (c: Pick<Course, "programmeId" | "yearOfStudy">) => `${c.programmeId}|${c.yearOfStudy ?? ""}`;
  const before = new Map(was.map((c) => [at(c), c]));
  const programmes = new Map((await tx.programme.findMany({ where: { schoolId: d.schoolId, id: { in: next.map((c) => c.programmeId) } }, select: { id: true, code: true, durationYears: true, archivedAt: true } })).map((x) => [x.id, x]));
  const seen = new Set<string>();
  for (const c of next) {
    const programme = programmes.get(c.programmeId);
    if (!programme) throw refuse("collegeOffice.refuseProposalCourse");
    if (seen.has(at(c))) throw refuse("collegeOffice.refuseProposalTwice", undefined, { course: programme.code });
    seen.add(at(c));
    if (programme.archivedAt && !was.some((w) => w.programmeId === c.programmeId)) throw refuse("collegeOffice.refuseProposalClosed", undefined, { course: programme.code });
    if (c.yearOfStudy !== null && c.yearOfStudy > programme.durationYears) throw refuse(programme.durationYears === 1 ? "collegeOffice.refuseProposalStudyYearOne" : "collegeOffice.refuseProposalStudyYear", undefined, { course: programme.code, n: programme.durationYears });
    if (!row.sentOn && (c.interimPaise !== null || c.finalPaise !== null)) throw refuse("collegeOffice.refuseProposalNotSent");
  }
  // Asked amounts stand as they were sent; the authority may still give an amount for a course nothing was asked for.
  const asked = (list: readonly Course[]) => JSON.stringify(list.filter((c) => c.askedPaise !== null).map((c) => [at(c), c.askedPaise]).sort());
  if (row.sentOn && asked(next) !== asked(was)) throw refuse("collegeOffice.refuseProposalSent", undefined, undefined, 409);
  const changes = [...next.filter((c) => JSON.stringify(before.get(at(c))) !== JSON.stringify(c)), ...was.filter((c) => !seen.has(at(c))).map((c) => ({ ...c, askedPaise: null, interimPaise: null, finalPaise: null }))];
  return { data: { coursesJson: json }, changed: Math.max(1, changes.length), meta: { courses: changes } };
}

async function linesPart(tx: Tx, d: Desk, row: FeeProposal, p: Of<"LINES">): Promise<Written> {
  const account = await tx.yearAccount.findUnique({ where: { schoolId_year: { schoolId: d.schoolId, year: accountYearOf(p.year) } }, select: { linesJson: true } });
  const heads = yearLinesOf(account?.linesJson ?? "{}") as Partial<Record<FeeProposalLine, { paise: number }>>;
  const was = linesOf(row.linesJson);
  const next: Lines = {};
  for (const code of FEE_PROPOSAL_LINES) {
    const paise = p.lines[code] ?? (p.take ? heads[code]?.paise : undefined);
    if (paise === undefined) continue;
    // One taken from the accounts keeps saying so though the accounts were changed later: the page shows both amounts.
    next[code] = was[code]?.paise === paise ? was[code] : { paise, from: heads[code]?.paise === paise ? "YEAR_ACCOUNT" : "TYPED" };
  }
  const moved = FEE_PROPOSAL_LINES.filter((c) => next[c]?.paise !== was[c]?.paise);
  if (!moved.length) return null;
  assertNotSent(row);
  if (p.version !== versionsOf(row).lines) throw older();
  return { data: { linesJson: JSON.stringify(next) }, changed: moved.length, meta: { lines: Object.fromEntries(moved.map((c) => [c, [was[c]?.paise ?? null, next[c]?.paise ?? null]])) } };
}

/** `recorded` is counted before the transaction: it is a help the desk takes, and no refusal hangs on it. */
async function studentsPart(tx: Tx, d: Desk, row: FeeProposal, p: Of<"STUDENTS">, recorded: ReadonlyMap<string, number>): Promise<Written> {
  const was = studentsOf(row.studentsJson);
  const mine = new Map(p.students.map((s) => [cellKey(p.studentsYear, s.programmeId, s.admissionKind), s]));
  if (p.take) {
    const typed = new Set(p.students.map((s) => s.programmeId));
    // A course with somebody on record in that session is taken whole: 0 is then what the records say of the other kinds.
    for (const programmeId of new Set([...recorded.keys()].map((k) => k.split("|")[1]!)))
      if (!typed.has(programmeId))
        for (const admissionKind of FEE_PROPOSAL_ADMISSIONS) {
          const key = cellKey(p.studentsYear, programmeId, admissionKind);
          mine.set(key, { programmeId, admissionKind, students: recorded.get(key) ?? 0 });
        }
  }
  const known = new Set((await tx.programme.findMany({ where: { schoolId: d.schoolId, id: { in: [...mine.values()].map((s) => s.programmeId) } }, select: { id: true } })).map((x) => x.id));
  if ([...mine.values()].some((s) => !known.has(s.programmeId))) throw refuse("collegeOffice.refuseProposalCourse");
  const before = new Map(was.filter((s) => s.year === p.studentsYear).map((s) => [cellKey(s.year, s.programmeId, s.admissionKind), s]));
  const next = [...mine].map(([key, s]): Students => (before.get(key)?.students === s.students ? before.get(key)! : { year: p.studentsYear, programmeId: s.programmeId, admissionKind: s.admissionKind, students: s.students, from: recorded.get(key) === s.students || (p.take && !p.students.includes(s)) ? "RECORDS" : "TYPED" }));
  const changed = next.filter((s) => before.get(cellKey(s.year, s.programmeId, s.admissionKind))?.students !== s.students).length + [...before.keys()].filter((k) => !mine.has(k)).length;
  if (!changed) return null;
  assertNotSent(row);
  if (p.version !== versionsOf(row).students) throw older();
  const all = [...was.filter((s) => s.year !== p.studentsYear), ...next].sort((a, b) => a.year - b.year || a.programmeId.localeCompare(b.programmeId) || FEE_PROPOSAL_ADMISSIONS.indexOf(a.admissionKind) - FEE_PROPOSAL_ADMISSIONS.indexOf(b.admissionKind));
  return { data: { studentsJson: JSON.stringify(all) }, changed, meta: { studentsYear: p.studentsYear, students: next.reduce((a, s) => a + s.students, 0) } };
}

/** The final order's amounts, day and number on the session's structures; what is above it goes to the principal, as with an order typed on the structure itself. */
async function fillStructures(tx: Tx, d: Desk, row: FeeProposal, p: Of<"FILL">): Promise<{ changed: number; above: string[]; newly: string[] }> {
  const now = versionsOf(row);
  if (p.version !== now.courses || p.ordersVersion !== now.orders) throw older();
  if (!row.finalOrderOn) throw refuse("collegeOffice.refuseProposalNoFinal", undefined, undefined, 409);
  const courses = coursesOf(row.coursesJson);
  const structures = await tx.feeStructure.findMany({ where: structuresWhere(d.schoolId, p.year), orderBy: { id: "asc" }, select: { id: true, programmeId: true, yearOfStudy: true } });
  const out = { changed: 0, above: [] as string[], newly: [] as string[], met: 0 };
  for (const s of structures) {
    const c = rowFor(courses, s.programmeId!, s.yearOfStudy);
    if (!c) continue;
    out.met++;
    const done = await orderFromProposal(tx, d, s.id, { approvalRef: p.approvalRef, approvedPaise: c.finalPaise!, approvedOn: row.finalOrderOn, session: p.year });
    if (done.changed) out.changed++;
    if (done.above) out.above.push(done.name);
    if (done.newlyWaits) out.newly.push(done.name);
  }
  if (!out.met) throw refuse("collegeOffice.refuseProposalNoStructure", undefined, { session: sessionName(p.year) }, 409);
  return out;
}

const EMPTY = { sentOn: null, applicationNumber: null, lateCause: null, interimOrderOn: null, finalOrderOn: null, reviewAskedOn: null, interimFileId: null, orderFileId: null, linesJson: "{}", coursesJson: "[]", studentsJson: "[]" } as const;

/** One part of a session's proposal, written under its row's lock; the accounts office's, or the college office's where nobody holds the desk. */
export async function saveFeeProposal(ctx: ActiveContext, p: FeeProposalSave): Promise<FeeProposalSaved> {
  const d = await collegeDesk(ctx, MONEY_WRITE);
  if (!(await mayNote(d))) throw new AccessError("collegeOffice.refuseProposalDesk");
  const f = await factsOf(d.schoolId);
  const { year } = p;
  if (year > newestSession(f.today)) throw refuse("collegeOffice.refuseProposalYear", "year");
  const log = (meta: Prisma.InputJsonObject, targetId: string, tx: Tx) => audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.proposal", targetType: "FeeProposal", targetId, meta: { part: p.part, year, ...meta } }, tx);

  if (p.part === "START" && !f.state) throw refuse("collegeOffice.refuseProposalState");
  if (p.part === "STUDENTS" && !studentYearsOf(year).includes(p.studentsYear)) throw refuse("collegeOffice.refuseProposalStudentsYear", "studentsYear");
  const recorded = p.part === "STUDENTS" ? await recordedStudents(d.schoolId, f, [p.studentsYear]) : new Map<string, number>();
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    if (p.part === "START") {
      const made = await tx.feeProposal.createMany({ data: [{ schoolId: d.schoolId, year, state: f.state!, updatedByUserId: d.userId }], skipDuplicates: true });
      if (made.count) await log({}, String(year), tx);
      return { changed: made.count };
    }
    await tx.$queryRaw`SELECT "id" FROM "FeeProposal" WHERE "schoolId" = ${d.schoolId} AND "year" = ${year} FOR UPDATE`;
    const row = await tx.feeProposal.findUnique({ where: { schoolId_year: { schoolId: d.schoolId, year } } });
    if (p.part === "REMOVE") {
      if (!row) return { changed: 0 };
      if ((Object.keys(EMPTY) as (keyof typeof EMPTY)[]).some((k) => row[k] !== EMPTY[k])) throw refuse("collegeOffice.refuseProposalHolds", undefined, undefined, 409);
      await tx.feeProposal.deleteMany({ where: { id: row.id, schoolId: d.schoolId } });
      await log({}, row.id, tx);
      return { changed: 1 };
    }
    if (!row) throw refuse("collegeOffice.refuseProposalNotStarted", undefined, undefined, 409);
    if (p.part === "FILL") {
      const filled = await fillStructures(tx, d, row, p);
      if (filled.changed) await log({ structures: filled.changed, above: filled.above.length }, row.id, tx);
      return filled;
    }
    const written: Written = p.part === "SENT" ? sentPart(row, p, f) : p.part === "ORDERS" ? await ordersPart(tx, d, row, p, f) : p.part === "COURSES" ? await coursesPart(tx, d, row, p) : p.part === "LINES" ? await linesPart(tx, d, row, p) : await studentsPart(tx, d, row, p, recorded);
    if (!written) return { changed: 0 };
    await tx.feeProposal.update({ where: { id: row.id }, data: { ...written.data, updatedByUserId: d.userId } });
    await log(written.meta, row.id, tx);
    return { changed: written.changed, finalOn: p.part === "ORDERS" && !row.finalOrderOn ? p.finalOrderOn : null };
  });
  if ("finalOn" in done && done.finalOn) await tellFinal(d, year, done.finalOn, f.bound);
  if ("newly" in done) {
    if (done.newly.length === 1) await tellPrincipals(d.schoolId, done.newly[0]!, d.userId);
    else if (done.newly.length > 1) await tell(d, { titleKey: "collegeOffice.notifAboveSeveral", titleVars: { n: done.newly.length }, url: "/accounts/structures" });
  }
  return { year, changed: done.changed, ...("above" in done ? { above: done.above } : {}) };
}

async function tell(d: Desk, notice: { titleKey: TranslationKey; titleVars: Record<string, string | number>; url: string }): Promise<void> {
  const principals = (await officeUserIds(d.schoolId, ["PRINCIPAL"])).filter((id) => id !== d.userId);
  await Promise.all(principals.map((userId) => notify({ userId, schoolId: d.schoolId, kind: "SYSTEM", ...notice }).catch(() => undefined)));
}
/** The principal hears of the final order once, with the last day to ask for a review while it is still ahead. */
async function tellFinal(d: Desk, year: number, on: string, bound: boolean): Promise<void> {
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: d.schoolId }, select: { timezone: true } });
  const by = addDaysToKey(on, FEE_REVIEW_DAYS);
  const ahead = bound && by >= todayKey(timezone);
  await tell(d, { titleKey: ahead ? "collegeOffice.notifFeeFinalReview" : "collegeOffice.notifFeeFinal", titleVars: { session: sessionName(year), ...(ahead ? { date: noticeDate(by, "long") } : {}) }, url: `/accounts/fee-proposal?year=${year}` });
}
