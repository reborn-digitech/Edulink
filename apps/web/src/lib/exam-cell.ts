import "server-only";
import { randomBytes } from "node:crypto";
import type {
  ExamActionResult,
  ExamDutyClash,
  ExamScheduleSaved,
  ExamCellHome,
  ExamFormRow,
  ExamSeating,
  ExamSessionSave,
  ExamSessionStatus,
  ExamSessionView,
  PaperMark,
} from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { assertModuleOn, isAutonomous } from "./modules";
import { audit } from "./audit";
import { notify } from "./notify";
import { todayKey } from "./dates";
import { dayToDate } from "./fees";
import { currentAcademicYear } from "./academic-year";
import { writeJson, readJsonArray } from "./json";
import { getT } from "./i18n/server";
import { translator, type TranslationKey } from "./i18n/dictionary";
import { normaliseLocale } from "./i18n/locales";
import { RuleRefusal } from "./rule-refusal";
import { noDuesFor } from "./no-dues";
import { SCHOOL_STAFF_ROLES } from "./staff-records";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";
import { marksRead } from "./academics-attendance";
import { academicsSettings } from "./academics";
import { raiseOnceOn } from "./college-fees";
import { courseStandings, coursesOf, eligibilityOf, passedIn, registrationsOf, seatsOf, termCourses, termNames, termOf, termsOf, type CourseFacts } from "./exam-cell-academics";
import { oldPapersOf } from "./exam-old-papers";
import { resultDaysOf } from "./exam-result-days";
import { carriedParts, sittingKey, type Carry } from "./marks-carry";
import { examParts, partsCounted, typedParts } from "./marks-entry";
import { readPartMarks } from "./marks-plan";
import { daysOfCase, alternateSeats, chargesStatus, checkCode, csvFileName, csvLine, formFee, hallKey, hallSides, overlaps, paperFee, sharesChair, lateFeeOn, NOT_SENT, parseSlabs, sgpaNumber, tenths } from "./exam-cell-rules";

/**
 * THE EXAM CELL (module EXAMS, role EXAM_CONTROLLER; the owner's plan of
 * 4 October 2026) — who, sessions, forms and the logistics of a sitting.
 * Marks and results are in exam-cell-marks.ts; what follows a result, the
 * autonomous college's conduct and the student's own view in
 * exam-cell-after.ts; the arithmetic in exam-cell-rules.ts; what is read of
 * the academics module in exam-cell-academics.ts.
 *
 * WHO. The EXAM_CONTROLLER runs the cell and is the only writer; the office
 * (ADMIN) and the head (PRINCIPAL) read it, and the head alone decides a
 * grace proposal. A student reads and acts on their own (the form, a
 * revaluation, a backlog); a guardian reads a child's under the RESULTS
 * grant (an adult's) or always (a minor's). Faculty read their own duties.
 * Every door also answers MODULE_OFF while the college has EXAMS off.
 *
 * AFFILIATED OR AUTONOMOUS (isAutonomous, the tenant's kind): an affiliated
 * college's university conducts, and the cell imports its result file; an
 * autonomous college conducts — question papers, printing lists, central
 * assessment, the convocation and the degree — and those doors refuse an
 * affiliated college.
 *
 * MONEY NEVER TOUCHES THE PLATFORM (decision 0003): an exam fee is a
 * FeeDemand on the student's ledger under the session's EXAM head, paid by
 * the family's usual routes; waiving it marks the demand WAIVED.
 */

const WRITERS: readonly Role[] = ["EXAM_CONTROLLER"];
const READERS: readonly Role[] = ["EXAM_CONTROLLER", "ADMIN", "PRINCIPAL"];
export const STATUS_ORDER: readonly ExamSessionStatus[] = ["DRAFT", "FORMS", "CONDUCT", "ASSESSMENT", "PUBLISHED", "CLOSED"];

type Tx = typeof db;
export type Cell = { schoolId: string; userId: string; role: Role; membershipId: string; timeZone: string; autonomous: boolean; canWrite: boolean };

async function zoneOf(schoolId: string): Promise<string> {
  return (await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
}

/** The cell at the session's college with EXAMS on; `read` lets the office and the head in. */
export async function cellOf(ctx: ActiveContext, mode: "write" | "read" = "write"): Promise<Cell> {
  const roles = mode === "write" ? WRITERS : READERS;
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  const [timeZone, autonomous] = await Promise.all([zoneOf(ctx.schoolId), isAutonomous(ctx.schoolId)]);
  return { schoolId: ctx.schoolId, userId: ctx.user.id, role: ctx.role, membershipId: ctx.membershipId, timeZone, autonomous, canWrite: WRITERS.includes(ctx.role) };
}

/** An autonomous college's alone: the doors of conduct refuse an affiliated college with 403. */
export function assertAutonomous(cell: Cell): void {
  if (!cell.autonomous) throw new AccessError("examCell.refuseNotAutonomous");
}

export async function sessionOf(cell: Pick<Cell, "schoolId">, sessionId: string) {
  const s = await db.examSession.findFirst({ where: { id: sessionId, schoolId: cell.schoolId } });
  if (!s) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  return s;
}

/** The name of the examination part a grace is for; nothing in a course without its own table. */
const gracePart = (course: CourseFacts | undefined, key: string | null): { partName?: string } => {
  const part = course?.plan?.parts.find((p) => p.key === key);
  return part ? { partName: part.name } : {};
};

export const statusAtLeast = (status: string, floor: ExamSessionStatus) => STATUS_ORDER.indexOf(status as ExamSessionStatus) >= STATUS_ORDER.indexOf(floor);

/**
 * One paper of a form. `mark`: an old paper the student LEFT for a later examination, or a regular one the college
 * BARRED for a shortage of attendance; neither is sat. `paise`: what it was charged at, once the form was sent.
 * `order`: the university's written order by which an old paper is sat after its last day.
 */
export type FormCourse = { courseId: string; kind: "REGULAR" | "BACKLOG"; mark?: PaperMark; paise?: number; order?: { number: string; day: string } };
const paperOf = (c: Pick<FormCourse, "courseId" | "kind" | "order">, mark?: PaperMark, paise?: number): FormCourse => ({ courseId: c.courseId, kind: c.kind, ...(mark ? { mark } : {}), ...(paise === undefined ? {} : { paise }), ...(c.order ? { order: c.order } : {}) });
/** Everything a form holds, the papers left and barred among it. What is sat, charged, seated, printed and marked is `papersToSit`. */
export const formCourses = (raw: string): FormCourse[] =>
  readJsonArray<FormCourse>(raw).filter((c) => c && typeof c.courseId === "string" && (c.kind === "REGULAR" || c.kind === "BACKLOG"));
/** THE PAPERS TO SIT: the one rule the fee, the seats, the hall ticket, the printing, the marks and the result all read. */
export const papersToSit = (raw: string | readonly FormCourse[]): FormCourse[] => (typeof raw === "string" ? formCourses(raw) : raw).filter((c) => !c.mark);

/** The subjects of a form a shortage of attendance barred. */
export const barredCourses = (raw: string): string[] => formCourses(raw).filter((c) => c.mark === "BARRED").map((c) => c.courseId);

export type FormCharge = { id: string; status: string; grossPaise: number; paidPaise: number; raisedKey: string | null };
const ADDED_PAPERS = "EXAMFORM:";
export const standingCharges = (charges: readonly FormCharge[] | undefined): FormCharge[] => (charges ?? []).filter((c) => c.status !== "CANCELLED");
/**
 * THE CHARGES OF EACH FORM: its first demand (`feeDemandId`, answered even when cancelled) and, by their key, those
 * raised since for papers added to a form already paid. Oldest first.
 */
export async function chargesOf(client: Tx, schoolId: string, forms: readonly { id: string; studentMembershipId: string; feeDemandId: string | null }[]): Promise<Map<string, FormCharge[]>> {
  const out = new Map<string, FormCharge[]>(forms.map((f) => [f.id, []]));
  const firsts = forms.flatMap((f) => (f.feeDemandId ? [f.feeDemandId] : []));
  if (forms.length === 0) return out;
  const select = { id: true, status: true, grossPaise: true, paidPaise: true, raisedKey: true } as const;
  const [first, added] = await Promise.all([
    client.feeDemand.findMany({ where: { schoolId, id: { in: firsts } }, select }),
    client.feeDemand.findMany({ where: { schoolId, studentMembershipId: { in: [...new Set(forms.map((f) => f.studentMembershipId))] }, raisedKey: { startsWith: ADDED_PAPERS }, status: { not: "CANCELLED" } }, orderBy: { createdAt: "asc" }, select }),
  ]);
  const firstBy = new Map(first.map((d) => [d.id, d]));
  for (const f of forms) {
    const d = f.feeDemandId ? firstBy.get(f.feeDemandId) : undefined;
    if (d) out.get(f.id)!.push(d);
  }
  for (const d of added) out.get(d.raisedKey!.split(":")[1]!)?.push(d);
  return out;
}

/** What a page says of a form's charges: how they stand together, and each one raised after the first. */
export function chargesView(charges: readonly FormCharge[] | undefined) {
  const all = charges ?? [];
  return { demandStatus: chargesStatus(all), moreCharges: all.slice(1).map((d) => ({ demandId: d.id, feePaise: d.grossPaise, demandStatus: d.status })) };
}

const done = (id: string | null = null, count: number | null = null): ExamActionResult => ({ ok: true, id, count });

/* -------------------------------------------------------------------------- */
/* Home and sessions                                                           */
/* -------------------------------------------------------------------------- */

export async function examCellHome(ctx: ActiveContext): Promise<ExamCellHome> {
  const cell = await cellOf(ctx, "read");
  const [terms, sessions, heads, signature, graces, counts] = await Promise.all([
    termsOf(cell.schoolId),
    db.examSession.findMany({ where: { schoolId: cell.schoolId }, orderBy: [{ createdAt: "desc" }], include: { runs: { where: { status: "PUBLISHED" }, select: { publishedAt: true } } } }),
    db.feeHead.findMany({ where: { schoolId: cell.schoolId, retiredAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.signatureImage.findFirst({ where: { schoolId: cell.schoolId, membershipId: cell.membershipId, kind: "PERSON" }, select: { id: true } }),
    db.examGrace.findMany({ where: { schoolId: cell.schoolId, status: "PROPOSED" }, orderBy: { createdAt: "asc" }, include: { session: { select: { name: true } }, student: { select: { user: { select: { name: true } } } } } }),
    db.examForm.groupBy({ by: ["sessionId", "status"], where: { schoolId: cell.schoolId }, _count: { _all: true } }),
  ]);
  const [days, held] = await Promise.all([resultDaysOf(sessions, cell.timeZone, todayKey(cell.timeZone)), db.examWithheld.groupBy({ by: ["sessionId"], where: { schoolId: cell.schoolId, releasedAt: null }, _count: { _all: true } })]);
  const heldIn = new Map(held.map((h) => [h.sessionId, h._count._all]));
  const termName = new Map(terms.map((t) => [t.id, t.name]));
  const courses = await coursesOf(cell.schoolId, graces.map((g) => g.courseId));
  const count = (sessionId: string, statuses?: string[]) => counts.filter((c) => c.sessionId === sessionId && (!statuses || statuses.includes(c.status))).reduce((a, c) => a + c._count._all, 0);
  return {
    autonomous: cell.autonomous,
    canWrite: cell.canWrite,
    canApproveGrace: ctx.role === "PRINCIPAL",
    signatureSet: Boolean(signature),
    terms: terms.map((t) => ({ id: t.id, name: t.name })),
    feeHeads: heads,
    sessions: sessions.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind as "REGULAR" | "SUPPLEMENTARY",
      termId: s.termId,
      termName: termName.get(s.termId) ?? "—",
      status: s.status as ExamSessionStatus,
      formOpensAt: s.formOpensAt?.toISOString() ?? null,
      formClosesAt: s.formClosesAt?.toISOString() ?? null,
      forms: count(s.id),
      submitted: count(s.id, ["SUBMITTED"]),
      approved: count(s.id, ["APPROVED"]),
      publishedAt: s.runs[0]?.publishedAt?.toISOString() ?? null,
      ...(days.has(s.id) ? { resultDays: days.get(s.id)! } : {}),
      ...(heldIn.has(s.id) ? { heldBack: heldIn.get(s.id)! } : {}),
    })),
    graceWaiting: graces.map((g) => ({ id: g.id, sessionName: g.session.name, courseCode: courses.get(g.courseId)?.code ?? "—", studentName: g.student.user.name, marks: g.graceMilli / 1000, reason: g.reason, rule: g.rule as "TO_PASS" | "TO_CLASS", ...gracePart(courses.get(g.courseId), g.partKey) })),
  };
}

async function checkSessionInput(cell: Cell, input: ExamSessionSave): Promise<void> {
  if (!(await termOf(cell.schoolId, input.termId))) throw new RuleRefusal("examCell.refuseTerm", 422, undefined, "termId");
  if (input.feeHeadId && !(await db.feeHead.findFirst({ where: { id: input.feeHeadId, schoolId: cell.schoolId, retiredAt: null }, select: { id: true } }))) throw new RuleRefusal("examCell.refuseFeeHead", 422, undefined, "feeHeadId");
  if (input.formOpensAt && input.formClosesAt && input.formClosesAt <= input.formOpensAt) throw new RuleRefusal("examCell.refuseWindow", 422, undefined, "formClosesAt");
}

const sessionData = (input: ExamSessionSave) => ({
  name: input.name,
  kind: input.kind,
  termId: input.termId,
  formOpensAt: input.formOpensAt ? new Date(input.formOpensAt) : null,
  formClosesAt: input.formClosesAt ? new Date(input.formClosesAt) : null,
  feePerCoursePaise: input.feePerCoursePaise,
  feePerBacklogPaise: input.feePerBacklogPaise,
  photocopyFeePaise: input.photocopyFeePaise,
  revalFeePaise: input.revalFeePaise,
  lateFeeSlabsJson: writeJson(input.lateFeeSlabs),
  feeHeadId: input.feeHeadId ?? null,
});

export async function createSession(ctx: ActiveContext, input: ExamSessionSave): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  await checkSessionInput(cell, input);
  if (await db.examSession.findFirst({ where: { schoolId: cell.schoolId, name: input.name }, select: { id: true } })) throw new RuleRefusal("examCell.refuseSessionName", 409, { name: input.name }, "name");
  const row = await db.examSession.create({ data: { schoolId: cell.schoolId, ...sessionData(input), createdByUserId: cell.userId }, select: { id: true } });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.session.create", targetType: "ExamSession", targetId: row.id, meta: { name: input.name, kind: input.kind, termId: input.termId } });
  return done(row.id);
}

/** A session's dates, fees and term, while it is a draft or its forms are open. */
export async function updateSession(ctx: ActiveContext, sessionId: string, input: ExamSessionSave): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  if (statusAtLeast(s.status, "CONDUCT")) throw new RuleRefusal("examCell.refuseSessionLocked", 409);
  await checkSessionInput(cell, input);
  const clash = await db.examSession.findFirst({ where: { schoolId: cell.schoolId, name: input.name, id: { not: s.id } }, select: { id: true } });
  if (clash) throw new RuleRefusal("examCell.refuseSessionName", 409, { name: input.name }, "name");
  if (input.termId !== s.termId && (await db.examForm.count({ where: { sessionId: s.id } })) > 0) throw new RuleRefusal("examCell.refuseTermChange", 409, undefined, "termId");
  await db.examSession.update({ where: { id: s.id }, data: sessionData(input) });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.session.update", targetType: "ExamSession", targetId: s.id, meta: { name: input.name } });
  return done(s.id);
}

/**
 * Forward through the session's steps. Moving to CONDUCT locks every
 * approved form (and refuses while a submitted form is undecided); CLOSED
 * follows a publication. PUBLISHED is the result's to set, never this.
 */
export async function setSessionStatus(ctx: ActiveContext, sessionId: string, status: "FORMS" | "CONDUCT" | "ASSESSMENT" | "CLOSED"): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  if (s.status === status) return done(s.id);
  if (STATUS_ORDER.indexOf(status) <= STATUS_ORDER.indexOf(s.status as ExamSessionStatus)) throw new RuleRefusal("examCell.refuseStatusBack", 409);
  if (status === "CLOSED" && s.status !== "PUBLISHED") throw new RuleRefusal("examCell.refuseCloseUnpublished", 409);
  if (statusAtLeast(status, "CONDUCT") && !statusAtLeast(s.status, "CONDUCT")) {
    const undecided = await db.examForm.count({ where: { sessionId: s.id, status: "SUBMITTED" } });
    if (undecided > 0) throw new RuleRefusal("examCell.refuseFormsUndecided", 409, { count: undecided });
  }
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.examSession.update({ where: { id: s.id }, data: { status } });
    if (statusAtLeast(status, "CONDUCT")) await tx.examForm.updateMany({ where: { sessionId: s.id, status: "APPROVED", lockedAt: null }, data: { lockedAt: new Date() } });
  });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.session.status", targetType: "ExamSession", targetId: s.id, meta: { from: s.status, to: status } });
  return done(s.id);
}

/* -------------------------------------------------------------------------- */
/* Forms                                                                        */
/* -------------------------------------------------------------------------- */

/** The papers of a form carried as backlogs that the student no longer owes: passed since, on revaluation or in another session. */
async function papersPassed(client: Tx, schoolId: string, studentMembershipId: string, courses: readonly FormCourse[]): Promise<string[]> {
  const carried = courses.filter((c) => c.kind === "BACKLOG").map((c) => c.courseId);
  if (carried.length === 0) return [];
  const owed = new Set((await client.backlog.findMany({ where: { schoolId, studentMembershipId, courseId: { in: carried }, status: { not: "CLEARED" } }, select: { courseId: true } })).map((b) => b.courseId));
  return carried.filter((id) => !owed.has(id));
}

export type PaperOff = { studentMembershipId: string; sessionName: string; courseIds: string[] };

/**
 * What stands on a form's charges beyond `keep`, the fee of the papers still to be sat, comes off those nobody has paid,
 * the newest first. `held`: what of it is on a charge that is paid, part-paid or reduced, and so stays.
 */
export async function chargeLess(tx: Tx, schoolId: string, f: { id: string; studentMembershipId: string; feeDemandId: string | null; feePaise: number; lateFeePaise: number }, keep: number): Promise<{ charged: { feePaise: number; lateFeePaise: number; feeDemandId: string | null }; held: number }> {
  let charged = { feePaise: f.feePaise, lateFeePaise: f.lateFeePaise, feeDemandId: f.feeDemandId };
  const standing = standingCharges((await chargesOf(tx, schoolId, [f])).get(f.id));
  let over = standing.reduce((a, d) => a + d.grossPaise, 0) - keep;
  for (const { id: demandId } of standing.reverse()) {
    if (over <= 0) break;
    await tx.$queryRaw`SELECT "id" FROM "FeeDemand" WHERE "id" = ${demandId} AND "schoolId" = ${schoolId} FOR UPDATE`;
    const d = await tx.feeDemand.findFirst({ where: { id: demandId, schoolId, status: "OPEN", paidPaise: 0, concessionPaise: 0, allocations: { none: {} } }, select: { id: true, grossPaise: true, linesJson: true } });
    if (!d) continue;
    const off = Math.min(over, d.grossPaise);
    const total = d.grossPaise - off;
    over -= off;
    const lines = readJsonArray<{ grossPaise: number }>(d.linesJson);
    await tx.feeDemand.update({ where: { id: d.id }, data: total > 0 ? { grossPaise: total, netPaise: total, linesJson: writeJson(lines.map((l, i) => (i === 0 ? { ...l, grossPaise: total } : l))) } : { status: "CANCELLED" } });
    charged = d.id === f.feeDemandId && total === 0 && standing.length === 1 ? { feePaise: 0, lateFeePaise: 0, feeDemandId: null } : { ...charged, feePaise: Math.max(0, charged.feePaise - off) };
  }
  return { charged, held: Math.max(0, over) };
}

/**
 * A PAPER PASSED SINCE THE FORM WAS PREPARED COMES OFF IT (a revaluation usually runs in the weeks a repeat session
 * takes its forms): left on, the student who rightly stays away is marked absent and the paper is open again. Every
 * form not yet locked, whatever its step (a refused one too, as it may be sent again), with its share of a fee nobody
 * has paid; a fee already paid is the office's to return. A form left with no paper goes back to a draft. A locked
 * form is left as printed on the hall ticket, and the run leaves the paper out (exam-cell-marks.ts runResults). Runs on
 * the caller's transaction.
 */
export async function takePassedPapersOff(tx: Tx, schoolId: string, of: { sessionId?: string; studentIds?: readonly string[] }): Promise<PaperOff[]> {
  const where = { schoolId, status: { in: [...NOT_SENT, "SUBMITTED", "APPROVED"] }, lockedAt: null, session: { status: { in: ["DRAFT", "FORMS"] } }, ...(of.sessionId ? { sessionId: of.sessionId } : {}), ...(of.studentIds ? { studentMembershipId: { in: [...of.studentIds] } } : {}) };
  const out: PaperOff[] = [];
  for (const { id } of await tx.examForm.findMany({ where: { ...where, coursesJson: { contains: "BACKLOG" } }, select: { id: true } })) {
    await tx.$queryRaw`SELECT "id" FROM "ExamForm" WHERE "id" = ${id} AND "schoolId" = ${schoolId} FOR UPDATE`;
    const f = await tx.examForm.findFirst({ where: { ...where, id }, include: { session: true } });
    if (!f) continue;
    const courses = formCourses(f.coursesJson);
    const passed = await papersPassed(tx, schoolId, f.studentMembershipId, courses);
    if (passed.length === 0) continue;
    const left = courses.filter((c) => c.kind !== "BACKLOG" || !passed.includes(c.courseId));
    const sat = papersToSit(left);
    const fee = formFee(sat, f.session);
    const late = sat.length > 0 ? f.lateFeePaise : 0;
    let charged = { feePaise: f.feePaise, lateFeePaise: f.lateFeePaise, feeDemandId: f.feeDemandId };
    if (f.feeDemandId) charged = (await chargeLess(tx, schoolId, f, fee + late)).charged;
    else charged = { feePaise: f.status === "DRAFT" ? f.feePaise : fee, lateFeePaise: late, feeDemandId: null };
    await tx.examForm.update({ where: { id: f.id }, data: { coursesJson: writeJson(left), ...charged, ...(sat.length === 0 ? { status: "DRAFT", submittedAt: null, decidedAt: null, decidedByUserId: null, waiverReason: null, refusalReason: null } : {}) } });
    await tx.seating.deleteMany({ where: { formId: f.id, schedule: { courseId: { in: passed } } } });
    out.push({ studentMembershipId: f.studentMembershipId, sessionName: f.session.name, courseIds: passed });
  }
  return out;
}

/** The students whose form let go of a paper are told, once it is written. */
export async function tellPapersOff(schoolId: string, off: readonly PaperOff[]): Promise<void> {
  if (off.length === 0) return;
  const [courses, people] = await Promise.all([coursesOf(schoolId, off.flatMap((o) => o.courseIds)), db.membership.findMany({ where: { schoolId, id: { in: off.map((o) => o.studentMembershipId) } }, select: { id: true, userId: true } })]);
  const userOf = new Map(people.map((p) => [p.id, p.userId]));
  for (const o of off) {
    const userId = userOf.get(o.studentMembershipId);
    if (userId) await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "examCell.notifyPaperOff", titleVars: { courses: o.courseIds.map((id) => courses.get(id)?.code ?? "—").join(", ") }, bodyKey: "examCell.notifyPaperOffBody", bodyVars: { session: o.sessionName }, url: "/student/exams" });
  }
}

/** Refuses a form that still carries a paper the student has passed. */
async function assertNonePassed(schoolId: string, studentMembershipId: string, courses: readonly FormCourse[]): Promise<void> {
  const passed = await papersPassed(db, schoolId, studentMembershipId, courses);
  if (passed.length === 0) return;
  const names = await coursesOf(schoolId, passed);
  throw new RuleRefusal("examCell.refusePaperPassed", 409, { courses: passed.map((id) => names.get(id)?.code ?? "—").join(", ") });
}

/**
 * Refuses a form whose old papers have nothing left to sit since it was prepared, a correction having passed the
 * examination in them; at the sending, one past the programme's last day too, unless the university ordered it, and
 * one whose classes are to be attended again first. A form already sent with such a paper is left as it was sent.
 */
async function assertStillOwed(schoolId: string, studentMembershipId: string, courses: readonly FormCourse[], timeZone: string, sending: boolean): Promise<void> {
  const old = courses.filter((c) => c.kind === "BACKLOG");
  if (old.length === 0) return;
  const rows = await db.backlog.findMany({ where: { schoolId, studentMembershipId, courseId: { in: old.map((c) => c.courseId) }, status: "OPEN" }, select: { studentMembershipId: true, courseId: true, firstFailedAt: true } });
  const at = await oldPapersOf(schoolId, rows, todayKey(timeZone));
  const stateOf = (c: FormCourse) => at.get(sittingKey({ studentMembershipId, courseId: c.courseId }));
  const again = sending ? old.filter((c) => stateOf(c)?.again) : [];
  if (again.length > 0) {
    const names = await coursesOf(schoolId, again.map((c) => c.courseId));
    throw new RuleRefusal("examCell.refuseFormAttendAgain", 409, { courses: again.map((c) => names.get(c.courseId)?.code ?? "—").join(", ") });
  }
  const waits = old.filter((c) => stateOf(c)?.waits);
  const off = waits.length > 0 || !sending ? waits : old.filter((c) => !c.order && stateOf(c)?.comesOff);
  if (off.length === 0) return;
  const names = await coursesOf(schoolId, off.map((c) => c.courseId));
  throw new RuleRefusal(waits.length > 0 ? "examCell.refuseNothingToSit" : "examCell.refusePaperLapsed", 409, { courses: off.map((c) => names.get(c.courseId)?.code ?? "—").join(", ") });
}

/**
 * Every student's form for the session, from what they are registered on
 * this term (a regular session) and every backlog they may still sit, as
 * DRAFTs. Idempotent: a draft is brought up to date, and so is a refused form,
 * which may be sent again; a submitted or approved form is left alone but for
 * a paper passed since, and nobody gets two. A course passed already is no
 * paper of the student's, though they are registered on it: staying away from
 * it would take the pass back. A paper past its last day is on
 * the form only by the university's order, and one with nothing to sit is off
 * it, unpaid, until the college locks new marks (exam-old-papers.ts). A subject
 * barred for attendance is off it too, until its classes are attended again: it
 * is then on the form as one of the term's own, by its registration.
 */
export async function generateForms(ctx: ActiveContext, sessionId: string): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  if (statusAtLeast(s.status, "CONDUCT")) throw new RuleRefusal("examCell.refuseSessionLocked", 409);
  const today = todayKey(cell.timeZone);
  await tellPapersOff(cell.schoolId, await db.$tenantTransaction((raw) => takePassedPapersOff(raw as Tx, cell.schoolId, { sessionId: s.id })));
  const [regs, backlogs, existing] = await Promise.all([
    s.kind === "REGULAR" ? registrationsOf(cell.schoolId, s.termId) : Promise.resolve(new Map<string, string[]>()),
    db.backlog.findMany({ where: { schoolId: cell.schoolId, status: "OPEN", student: { status: "ACTIVE" } }, select: { studentMembershipId: true, courseId: true, firstFailedAt: true } }),
    db.examForm.findMany({ where: { sessionId: s.id }, select: { id: true, studentMembershipId: true, status: true, coursesJson: true } }),
  ]);
  const old = await oldPapersOf(cell.schoolId, backlogs, today);
  const want = new Map<string, FormCourse[]>();
  const [standings, facts] = await Promise.all([courseStandings(cell.schoolId, [...regs.keys()]), coursesOf(cell.schoolId, [...new Set([...regs.values()].flat())])]);
  const passed = (student: string, courseId: string) => passedIn(standings.get(student), { id: courseId, code: facts.get(courseId)?.code ?? "" }) !== null;
  for (const [student, courseIds] of regs) want.set(student, courseIds.filter((id) => !passed(student, id)).map((courseId) => ({ courseId, kind: "REGULAR" as const })));
  for (const b of backlogs) {
    const at = old.get(sittingKey(b))!;
    if (at.lapsed || at.waits || at.again) continue;
    const list = want.get(b.studentMembershipId) ?? [];
    if (!list.some((c) => c.courseId === b.courseId)) list.push({ courseId: b.courseId, kind: "BACKLOG" });
    want.set(b.studentMembershipId, list);
  }
  const have = new Map(existing.map((f) => [f.studentMembershipId, f]));
  const comesOff = (studentMembershipId: string, c: FormCourse) => {
    const at = c.kind === "BACKLOG" ? old.get(sittingKey({ studentMembershipId, courseId: c.courseId })) : undefined;
    return Boolean(at && (at.waits || at.again || (at.comesOff && !c.order)));
  };
  // The form of a student with nothing else to sit now lets go of such a paper too.
  for (const f of existing) {
    const courses = formCourses(f.coursesJson);
    if (!want.has(f.studentMembershipId) && courses.some((c) => comesOff(f.studentMembershipId, c))) want.set(f.studentMembershipId, courses.filter((c) => !comesOff(f.studentMembershipId, c)));
  }
  // What a form says of a paper is kept: one the student left stays left, one charged keeps what it was charged at, and
  // one the university ordered stays on after its last day.
  const asKept = (student: string, courses: readonly FormCourse[], raw: string | undefined) => {
    const papers = formCourses(raw ?? "[]");
    const had = new Map(papers.map((c) => [`${c.kind}|${c.courseId}`, c]));
    const kept = courses.map((c) => {
      const before = had.get(`${c.kind}|${c.courseId}`);
      return paperOf({ ...c, order: before?.order }, before?.mark, before?.paise);
    });
    return [...kept, ...papers.filter((c) => c.order && !courses.some((x) => x.courseId === c.courseId) && !comesOff(student, c))];
  };
  let written = 0;
  for (const [student, courses] of want) {
    const f = have.get(student);
    const json = writeJson(asKept(student, courses, f?.coursesJson));
    if (!f && courses.length === 0) continue;
    if (!f) {
      const made = (await db.examForm.createMany({ data: { schoolId: cell.schoolId, sessionId: s.id, studentMembershipId: student, coursesJson: json }, skipDuplicates: true })).count;
      written += made;
      if (made) continue;
    } else if (!NOT_SENT.includes(f.status) || f.coursesJson === json) continue;
    // Read again, and written only as read: a paper may be left, or added, while the forms are prepared.
    const now = await db.examForm.findUnique({ where: { sessionId_studentMembershipId: { sessionId: s.id, studentMembershipId: student } }, select: { id: true, status: true, coursesJson: true } });
    if (!now || !NOT_SENT.includes(now.status)) continue;
    written += (await db.examForm.updateMany({ where: { id: now.id, status: now.status, coursesJson: now.coursesJson }, data: { coursesJson: writeJson(asKept(student, courses, now.coursesJson)) } })).count;
  }
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.form.generate", targetType: "ExamSession", targetId: s.id, meta: { written, students: [...want.values()].filter((x) => x.length > 0).length } });
  return done(s.id, written);
}

/**
 * DEBARRED FROM THE NEXT SESSION (TA-303): the committee's DEBAR_NEXT was recorded and never applied. It holds the
 * student out of the next session they would sit — the first one created after the deciding session in which they
 * hold a form. The deciding session's name, or null when the student is not debarred from this one.
 */
export async function debarredFrom(schoolId: string, studentMembershipId: string, session: { id: string; createdAt: Date }): Promise<string | null> {
  const cases = await db.malpractice.findMany({ where: { schoolId, studentMembershipId, decision: "DEBAR_NEXT", sessionId: { not: session.id }, session: { createdAt: { lt: session.createdAt } } }, select: { session: { select: { name: true, createdAt: true } } } });
  for (const c of cases) {
    const between = await db.examForm.count({ where: { schoolId, studentMembershipId, sessionId: { not: session.id }, session: { createdAt: { gt: c.session.createdAt, lt: session.createdAt } } } });
    if (between === 0) return c.session.name;
  }
  return null;
}

/** Whether the window is open now: the session takes forms and the day is inside its dates. */
function windowOpen(s: { status: string; formOpensAt: Date | null; formClosesAt: Date | null }, now = new Date()): boolean {
  return s.status === "FORMS" && (!s.formOpensAt || s.formOpensAt <= now) && (!s.formClosesAt || now <= s.formClosesAt);
}

/** Thrown inside submitForm's transaction to take the sending back; never leaves it. */
class MarksMoved extends Error {}

/**
 * A form submitted: the student's own (within the window) or the controller's
 * for them (at any time the session takes forms). REFUSED, 409, when any
 * regular course is short of attendance and not condoned, or the student's
 * no-dues for the exam form is not complete — the snapshot of what was read
 * is kept on the form either way. Submitted, the fee (late fee from the
 * slabs) is raised as a demand on the student's ledger.
 *
 * WHAT A SHORTAGE BARS IS THE COLLEGE'S CHOICE (the owner, 23 December 2026):
 * the whole form, which is what a college that has not chosen has, or that
 * subject alone. Then the form goes in without the short subject, marked
 * BARRED on it; with nothing left to sit it is refused as before. A barred
 * subject is an open old paper once the session's result is out (publishRun),
 * and its classes are attended again before it is sat (attendance-bars.ts).
 *
 * A REFUSED FORM IS SENT AGAIN the same way, every condition asked afresh. Its
 * late fee is the one of its first sending, as the days since were the
 * college's, and the charges still standing (paid before the refusal) serve
 * for the second sending: nobody is asked twice for one paper. Papers added
 * since are charged by themselves, at the session's rate, as a charge of their
 * own; one paper changed for another at the same rate costs nothing.
 */
export async function submitForm(ctx: ActiveContext, formId: string): Promise<ExamActionResult> {
  if (!ctx.schoolId || !ctx.membershipId || (ctx.role !== "STUDENT" && ctx.role !== "EXAM_CONTROLLER")) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  const schoolId = ctx.schoolId;
  const form = await db.examForm.findFirst({ where: { id: formId, schoolId, ...(ctx.role === "STUDENT" ? { studentMembershipId: ctx.membershipId } : {}) }, include: { session: true } });
  if (!form) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  const s = form.session;
  if (!NOT_SENT.includes(form.status)) throw new RuleRefusal("examCell.refuseFormNotDraft", 409);
  if (s.status !== "FORMS") throw new RuleRefusal("examCell.refuseFormsClosed", 409);
  if (ctx.role === "STUDENT" && !windowOpen(s)) throw new RuleRefusal("examCell.refuseWindowClosed", 409);
  const debarred = await debarredFrom(schoolId, form.studentMembershipId, s);
  if (debarred) throw new RuleRefusal("examCell.refuseDebarred", 409, { session: debarred });
  // What was barred at an earlier sending is asked afresh; a paper the student left stays left.
  const asked = formCourses(form.coursesJson).map((c) => (c.mark === "BARRED" ? paperOf(c, undefined, c.paise) : c));
  const entered = papersToSit(asked);
  if (entered.length === 0) throw new RuleRefusal("examCell.refuseFormEmpty", 409);
  await assertNonePassed(schoolId, form.studentMembershipId, entered);
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true, locale: true } });
  await assertStillOwed(schoolId, form.studentMembershipId, entered, school.timezone, true);
  const today = todayKey(school.timezone);
  const regular = entered.filter((c) => c.kind === "REGULAR").map((c) => c.courseId);
  // Taken before the eligibility is read and again once the form is sent (below).
  const marksBefore = await marksRead(db, form.studentMembershipId, s.termId);
  const elig = regular.length > 0 ? (await eligibilityOf(schoolId, s.termId, [form.studentMembershipId])).get(form.studentMembershipId) : undefined;
  const short = new Set((elig?.courses ?? []).filter((c) => regular.includes(c.courseId) && !(c.condoned || c.percent === null || c.percent >= c.threshold)).map((c) => c.courseId));
  const subjectAlone = short.size > 0 && (await academicsSettings(schoolId)).shortageBars === "SUBJECT";
  const judged = subjectAlone ? asked.map((c) => (c.kind === "REGULAR" && short.has(c.courseId) ? paperOf(c, "BARRED", c.paise) : c)) : asked;
  const eligible = short.size === 0 || (subjectAlone && papersToSit(judged).length > 0);
  const standingIds = standingCharges((await chargesOf(db, schoolId, [form])).get(form.id)).map((d) => d.id);
  const dues = await noDuesFor(form.studentMembershipId, "EXAM_FORM", new Date(), standingIds);
  const snapshot = writeJson({ eligible, courses: elig?.courses ?? [], noDues: dues.lines.map((l) => ({ desk: l.desk, cleared: l.cleared, owedPaise: l.owedPaise, itemsOut: l.itemsOut })) });
  if (!eligible || !dues.completed) {
    await db.examForm.updateMany({ where: { id: form.id, status: form.status, ...(eligible ? {} : { coursesJson: form.coursesJson }) }, data: { eligibilityJson: snapshot, eligible, noDues: dues.completed, ...(eligible ? {} : { coursesJson: writeJson(judged) }) } });
    await audit({ schoolId, actorUserId: ctx.user.id, action: "exam.form.refuse", targetType: "ExamForm", targetId: form.id, meta: { at: "submit", eligible, noDues: dues.completed } });
    if (!eligible) throw new RuleRefusal("examCell.refuseNotEligible", 409);
    // Say which desk still holds a line, so the student knows whom to see (LIFECYCLE-3).
    const tr = await getT();
    const desks = dues.lines.filter((l) => !l.cleared).map((l) => tr(`collegeOffice.desk${l.desk}` as TranslationKey));
    throw new RuleRefusal("examCell.refuseNoDuesDesks", 409, { desks: desks.join(", ") });
  }
  const [head, year] = await Promise.all([s.feeHeadId ? db.feeHead.findFirst({ where: { id: s.feeHeadId, schoolId }, select: { id: true, code: true, name: true } }) : null, currentAcademicYear(schoolId)]);
  const t = await getT();
  const submitted = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const standing = standingCharges((await chargesOf(tx, schoolId, [form])).get(form.id));
    const charged = standing.reduce((a, d) => a + d.grossPaise, 0);
    // While a charge stands a paper keeps what it was charged at, so a rate changed since asks nothing more for it.
    const papers = judged.map((c) => (c.mark ? c : paperOf(c, undefined, (standing.length > 0 ? c.paise : undefined) ?? paperFee(c.kind, s))));
    const late = standing.length > 0 || form.status === "REFUSED" ? form.lateFeePaise : lateFeeOn(parseSlabs(s.lateFeeSlabsJson), today);
    const fee = Math.max(formFee(papersToSit(papers), s), charged - late);
    const total = fee + late - charged;
    const flipped = await tx.examForm.updateMany({ where: { id: form.id, status: form.status, coursesJson: form.coursesJson }, data: { status: "SUBMITTED", coursesJson: writeJson(papers), submittedAt: new Date(), decidedAt: null, decidedByUserId: null, eligibilityJson: snapshot, eligible: true, noDues: true, feePaise: fee, lateFeePaise: late, refusalReason: null } });
    if (flipped.count !== 1) return null;
    // markLecture holds a form not yet sent while it writes, so a save that landed since the eligibility was read is
    // seen here: the sending is taken back and the form is judged on the marks as they now stand.
    if ((await marksRead(tx, form.studentMembershipId, s.termId)) !== marksBefore) throw new MarksMoved();
    if (standing.length > 0 && total > 0) {
      if (!head || !year) throw new RuleRefusal("examCell.refuseFeeNotRaised", 409);
      const taken = new Set(standing.map((d) => d.raisedKey));
      let n = 1;
      while (taken.has(`${ADDED_PAPERS}${form.id}:${n}`)) n += 1;
      const label = translator(normaliseLocale(school.locale), "COLLEGE")("examCell.feeAddedLabel", { session: s.name });
      await raiseOnceOn(tx, schoolId, year.id, form.studentMembershipId, { key: `${ADDED_PAPERS}${form.id}:${n}`, label, legacyLabels: [] }, today, head, total);
    } else if (head && year && total > 0) {
      const demand = await tx.feeDemand.create({
        data: { schoolId, studentMembershipId: form.studentMembershipId, academicYearId: year.id, instalmentId: null, label: t("examCell.feeLabel", { session: s.name }), dueDate: dayToDate(today), grossPaise: total, concessionPaise: 0, netPaise: total, linesJson: writeJson([{ headId: head.id, code: head.code, name: head.name, grossPaise: total, concessionPaise: 0 }]), status: "OPEN" },
        select: { id: true },
      });
      await tx.examForm.update({ where: { id: form.id }, data: { feeDemandId: demand.id } });
    }
    return { fee, late };
  }).catch((error: unknown) => {
    if (error instanceof MarksMoved) return "marks moved" as const;
    throw error;
  });
  if (submitted === "marks moved") return submitForm(ctx, formId);
  if (!submitted) throw new RuleRefusal("examCell.refuseFormNotDraft", 409);
  const barred = judged.filter((c) => c.mark === "BARRED").map((c) => c.courseId);
  await audit({ schoolId, actorUserId: ctx.user.id, action: "exam.form.submit", targetType: "ExamForm", targetId: form.id, meta: { feePaise: submitted.fee, lateFeePaise: submitted.late, byController: ctx.role === "EXAM_CONTROLLER", ...(form.status === "REFUSED" ? { again: true } : {}), ...(barred.length ? { barred: barred.length } : {}) } });
  if (barred.length) {
    const [names, student] = await Promise.all([coursesOf(schoolId, barred), db.membership.findUnique({ where: { id: form.studentMembershipId }, select: { userId: true } })]);
    if (student) await notify({ userId: student.userId, schoolId, kind: "SYSTEM", titleKey: "examCell.notifyBarred", titleVars: { courses: barred.map((id) => names.get(id)?.code ?? "—").join(", ") }, bodyKey: "examCell.notifyBarredBody", bodyVars: { session: s.name }, url: "/student/exams" });
  }
  // `count` is how many subjects the form went in without, so the page can say so.
  return done(form.id, barred.length || null);
}

/**
 * The controller approves a submitted form (waiving the fee with a reason, if so) or refuses it with one. A form approved
 * without a subject barred for attendance may be SENT BACK, refused with a reason, while forms are being taken: the
 * register opens again for that student, and the form, sent again, is judged afresh on a shortage excused or corrected since.
 */
export async function decideForm(ctx: ActiveContext, formId: string, input: { approve: boolean; waiveFee: boolean; reason?: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const form = await db.examForm.findFirst({ where: { id: formId, schoolId: cell.schoolId }, include: { session: { select: { name: true, status: true, createdAt: true } } } });
  if (!form) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (form.lockedAt || statusAtLeast(form.session.status, "CONDUCT")) throw new RuleRefusal("examCell.refuseFormLocked", 409);
  const sentBack = !input.approve && form.status === "APPROVED" && form.session.status === "FORMS" && formCourses(form.coursesJson).some((c) => c.mark === "BARRED");
  if (form.status !== "SUBMITTED" && !sentBack) throw new RuleRefusal("examCell.refuseFormNotSubmitted", 409);
  if (input.approve) {
    const debarred = await debarredFrom(cell.schoolId, form.studentMembershipId, { id: form.sessionId, createdAt: form.session.createdAt });
    if (debarred) throw new RuleRefusal("examCell.refuseDebarred", 409, { session: debarred });
    await assertNonePassed(cell.schoolId, form.studentMembershipId, papersToSit(form.coursesJson));
    await assertStillOwed(cell.schoolId, form.studentMembershipId, papersToSit(form.coursesJson), cell.timeZone, false);
  }
  const reason = input.reason?.trim() || null;
  const charges = standingCharges((await chargesOf(db, cell.schoolId, [form])).get(form.id));
  const unpaid = charges.filter((d) => d.status === "OPEN" && d.paidPaise === 0);
  // A waiver is of a charge nobody has begun to pay: refused where one is paid in part, or where all are paid.
  if (input.approve && input.waiveFee && charges.some((d) => d.paidPaise > 0 && (d.status !== "PAID" || unpaid.length === 0))) throw new RuleRefusal("examCell.refuseWaivePaid", 409);
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const flipped = await tx.examForm.updateMany({ where: { id: form.id, status: form.status, lockedAt: null }, data: { status: input.approve ? "APPROVED" : "REFUSED", decidedAt: new Date(), decidedByUserId: cell.userId, waiverReason: input.approve && input.waiveFee ? reason : null, refusalReason: input.approve ? null : reason } });
    if (flipped.count !== 1) return;
    for (const demand of !input.approve || input.waiveFee ? unpaid : []) {
      // TA-517: the demand's own lock, then a write only while nothing is paid on it: a payment that went first keeps
      // its PAID (a waiver then refused whole; a refused form leaves the paid fee to the office's refund).
      await tx.$queryRaw`SELECT "id" FROM "FeeDemand" WHERE "id" = ${demand.id} AND "schoolId" = ${cell.schoolId} FOR UPDATE`;
      const moved = await tx.feeDemand.updateMany({ where: { id: demand.id, schoolId: cell.schoolId, status: "OPEN", paidPaise: 0, allocations: { none: {} } }, data: { status: input.approve ? "WAIVED" : "CANCELLED" } });
      if (moved.count === 0 && input.approve) throw new RuleRefusal("examCell.refuseWaivePaid", 409);
    }
  });
  // The reason is on the form (waiverReason or refusalReason); the log says only that one was given (TA-409).
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: input.approve ? "exam.form.approve" : "exam.form.refuse", targetType: "ExamForm", targetId: form.id, meta: { waiveFee: input.approve && input.waiveFee, reasonGiven: reason !== null } });
  const student = await db.membership.findUnique({ where: { id: form.studentMembershipId }, select: { userId: true } });
  if (student) {
    await notify({ userId: student.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: input.approve ? "examCell.notifyFormApproved" : "examCell.notifyFormRefused", titleVars: { session: form.session.name }, bodyKey: input.approve ? "examCell.notifyFormApprovedBody" : "examCell.notifyFormRefusedBody", bodyVars: { reason: reason ?? "—" }, url: "/student/exams" });
  }
  return done(form.id);
}

/**
 * THE EXAM-FORM LIST AS THE UNIVERSITY TAKES IT: one line per approved form,
 * PRN, roll (the college's student code), name, programme, semester, the
 * regular and backlog course codes, fee and late fee in rupees. The column
 * order follows SPPU's exam-form register as the owner described it;
 * UNTESTED against the university's upload. File headings are the
 * university's and stay in English. Once the university's seat numbers are
 * pasted they stand in one more column at the end; the ten stay as they are.
 */
export const FORMS_FILE_COLUMNS = ["PRN", "ROLL", "NAME", "PROGRAMME", "SEMESTER", "REGULAR_COURSES", "BACKLOG_COURSES", "FEE", "LATE_FEE", "STATUS"] as const;
export async function formsCsv(ctx: ActiveContext, sessionId: string): Promise<{ name: string; csv: string }> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  const forms = await db.examForm.findMany({ where: { sessionId: s.id, status: { in: ["SUBMITTED", "APPROVED"] } }, include: { ticket: { select: { universitySeatNo: true } }, student: { select: { studentCode: true, user: { select: { name: true } } } } }, orderBy: { student: { studentCode: "asc" } } });
  const all = forms.flatMap((f) => papersToSit(f.coursesJson).map((c) => c.courseId));
  const [courses, seats] = await Promise.all([coursesOf(cell.schoolId, all), seatsOf(cell.schoolId, forms.map((f) => f.studentMembershipId))]);
  const numbered = forms.some((f) => f.ticket?.universitySeatNo);
  const lines = [csvLine([...FORMS_FILE_COLUMNS, ...(numbered ? ["SEAT_NO"] : [])])];
  for (const f of forms) {
    const cs = papersToSit(f.coursesJson);
    const seat = seats.get(f.studentMembershipId);
    const codes = (kind: string) => cs.filter((c) => c.kind === kind).map((c) => courses.get(c.courseId)?.code ?? c.courseId).join(" ");
    lines.push(csvLine([seat?.prn ?? "", f.student.studentCode ?? "", f.student.user.name, seat?.programmeName ?? "", seat?.semester ?? "", codes("REGULAR"), codes("BACKLOG"), (f.feePaise / 100).toFixed(2), (f.lateFeePaise / 100).toFixed(2), f.status, ...(numbered ? [f.ticket?.universitySeatNo ?? ""] : [])]));
  }
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.form.export", targetType: "ExamSession", targetId: s.id, meta: { rows: forms.length } });
  return { name: csvFileName("exam-forms", s.name), csv: lines.join("\n") + "\n" };
}

/* -------------------------------------------------------------------------- */
/* Logistics                                                                    */
/* -------------------------------------------------------------------------- */

export function assertLogistics(s: { status: string }): void {
  if (statusAtLeast(s.status, "PUBLISHED")) throw new RuleRefusal("examCell.refuseSessionLocked", 409);
}

/**
 * One course's paper on the date sheet, written or moved. A move is never refused for its invigilators: those who now
 * watch two halls at once are named in the answer and stay on the session's page (`dutyClashes`), and the cell is told.
 */
export async function saveSchedule(ctx: ActiveContext, sessionId: string, input: { courseId: string; at: string; durationMin: number }): Promise<ExamScheduleSaved> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  assertLogistics(s);
  const course = (await coursesOf(cell.schoolId, [input.courseId])).get(input.courseId);
  if (!course) throw new RuleRefusal("examCell.refuseCourse", 422, undefined, "courseId");
  const to = { at: new Date(input.at), durationMin: input.durationMin };
  const { id, cleared, moved } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    assertLogistics(await tx.examSession.findUniqueOrThrow({ where: { id: s.id }, select: { status: true } }));
    const papers = await tx.examSchedule.findMany({ where: { sessionId: s.id }, select: { id: true, courseId: true, at: true, durationMin: true, rooms: { select: { name: true, closedAt: true, seats: { select: { seatNo: true, present: true, answerBook: true } } } } } });
    const was = papers.find((p) => p.courseId === course.id);
    const moved = was !== undefined && (was.at.getTime() !== to.at.getTime() || was.durationMin !== to.durationMin);
    if (moved && was.rooms.some((r) => r.closedAt || r.seats.some((x) => x.present !== null || x.answerBook !== null))) throw new RuleRefusal("examCell.refuseScheduleMarked", 409, { course: course.code }, "at");
    const row = await tx.examSchedule.upsert({
      where: { sessionId_courseId: { sessionId: s.id, courseId: course.id } },
      create: { schoolId: cell.schoolId, sessionId: s.id, courseId: course.id, courseCode: course.code, courseName: course.name, ...to },
      update: { ...to, courseCode: course.code, courseName: course.name },
      select: { id: true },
    });
    const { count } = moved && sharesChair({ ...was, ...to }, papers) ? await tx.seating.deleteMany({ where: { scheduleId: was.id } }) : { count: 0 };
    return { id: row.id, cleared: count, moved };
  });
  // Read once the move stands: of two papers moved onto each other at one moment, the later one finds it.
  const clashes = moved ? await dutyClashes(cell.schoolId, s.id, id) : [];
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.schedule.save", targetType: "ExamSchedule", targetId: id, meta: { courseCode: course.code, at: input.at, ...(cleared > 0 ? { seatsCleared: cleared } : {}), ...(clashes.length ? { dutyClashes: clashes.length } : {}) } });
  if (clashes.length) await tellCellOfClashes(cell.schoolId, s.id, course.code, new Set(clashes.map((x) => x.membershipId)).size);
  return { ...done(id, cleared || null), ...(clashes.length ? { clashes } : {}) };
}

/** A hall for a paper, with how many it seats; never fewer than already sit in it. */
export async function saveRoom(ctx: ActiveContext, sessionId: string, input: { scheduleId: string; name: string; capacity: number; roomId?: string | null }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  assertLogistics(s);
  const schedule = await db.examSchedule.findFirst({ where: { id: input.scheduleId, sessionId: s.id }, select: { id: true } });
  if (!schedule) throw new RuleRefusal("examCell.refuseSchedule", 422, undefined, "scheduleId");
  const existing = await db.examRoom.findUnique({ where: { scheduleId_name: { scheduleId: schedule.id, name: input.name } }, select: { id: true, _count: { select: { seats: true } } } });
  if (existing && existing._count.seats > Math.ceil(input.capacity / 2)) throw new RuleRefusal("examCell.refuseCapacity", 409, { seated: existing._count.seats }, "capacity");
  const row = existing
    ? await db.examRoom.update({ where: { id: existing.id }, data: { capacity: input.capacity, roomId: input.roomId ?? null }, select: { id: true } })
    : await db.examRoom.create({ data: { schoolId: cell.schoolId, sessionId: s.id, scheduleId: schedule.id, name: input.name, capacity: input.capacity, roomId: input.roomId ?? null }, select: { id: true } });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.room.save", targetType: "ExamRoom", targetId: row.id, meta: { name: input.name, capacity: input.capacity } });
  return done(row.id);
}

/**
 * THE SEATING, rebuilt for one paper or all: the approved forms that carry
 * the course, by roll, into the paper's halls in name order on alternate
 * seats (exam-cell-rules.ts `alternateSeats`). A hall named alike for two
 * papers sat at the same time, if only for a part of it, gives the first (by
 * start, then course code) the odd seats and the second the even; a third
 * paper there finds no seat (`hallSides`). Who did not fit is answered, so the
 * controller adds a hall. Under the session's lock, as a hall is marked and
 * closed (exam-hall.ts): the seats of a paper marked in a hall stay as they are.
 */
export async function buildSeating(ctx: ActiveContext, sessionId: string, scheduleId?: string): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  const { targets, seated, left } = await db.$tenantTransaction(
    async (raw) => {
      const tx = raw as Tx;
      await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
      assertLogistics(await tx.examSession.findUniqueOrThrow({ where: { id: s.id }, select: { status: true } }));
      const schedules = await tx.examSchedule.findMany({ where: { sessionId: s.id }, orderBy: [{ at: "asc" }, { courseCode: "asc" }], include: { rooms: { orderBy: { name: "asc" } } } });
      const targets = scheduleId ? schedules.filter((x) => x.id === scheduleId) : schedules;
      if (scheduleId && targets.length === 0) throw new RuleRefusal("examCell.refuseSchedule", 422, undefined, "scheduleId");
      const seats = await tx.seating.findMany({ where: { schedule: { sessionId: s.id } }, select: { scheduleId: true, seatNo: true, present: true, answerBook: true, room: { select: { name: true } } } });
      const marked = new Set([...seats.filter((x) => x.present !== null || x.answerBook !== null).map((x) => x.scheduleId), ...schedules.filter((x) => x.rooms.some((r) => r.closedAt)).map((x) => x.id)]);
      const kept = targets.filter((x) => marked.has(x.id)).map((x) => x.courseCode);
      if (kept.length > 0) throw new RuleRefusal(scheduleId ? "examCell.refuseSeatingMarked" : "examCell.refuseSeatingMarkedSome", 409, { courses: kept.join(", ") });
      const again = new Set(targets.map((x) => x.id));
      const sides = hallSides(schedules, new Map(seats.filter((x) => !again.has(x.scheduleId)).map((x) => [hallKey(x.scheduleId, x.room.name), x.seatNo % 2 === 1 ? 0 : 1])));
      const forms = await tx.examForm.findMany({ where: { sessionId: s.id, status: "APPROVED" }, select: { id: true, studentMembershipId: true, coursesJson: true, student: { select: { studentCode: true, user: { select: { name: true } } } } } });
      forms.sort((a, b) => (a.student.studentCode ?? a.student.user.name).localeCompare(b.student.studentCode ?? b.student.user.name));
      let seated = 0;
      let left = 0;
      for (const sch of targets) {
        const rows: { examRoomId: string; seatNo: number; formId: string; studentMembershipId: string }[] = [];
        let queue = forms.filter((f) => papersToSit(f.coursesJson).some((c) => c.courseId === sch.courseId));
        for (const room of sch.rooms) {
          const side = sides.get(hallKey(sch.id, room.name)) ?? null;
          if (side === null) continue;
          const placed = alternateSeats(queue, room.capacity, side);
          for (const p of placed.seated) rows.push({ examRoomId: room.id, seatNo: p.seatNo, formId: p.who.id, studentMembershipId: p.who.studentMembershipId });
          queue = placed.left;
        }
        await tx.seating.deleteMany({ where: { scheduleId: sch.id } });
        if (rows.length) await tx.seating.createMany({ data: rows.map((r) => ({ ...r, schoolId: cell.schoolId, scheduleId: sch.id })) });
        seated += rows.length;
        left += queue.length;
      }
      return { targets, seated, left };
    },
    { timeout: 30_000 },
  );
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.seating.build", targetType: "ExamSession", targetId: s.id, meta: { schedules: targets.length, seated, unseated: left } });
  return done(s.id, left);
}

export async function seatingView(ctx: ActiveContext, scheduleId: string): Promise<ExamSeating> {
  const cell = await cellOf(ctx, "read");
  const sch = await db.examSchedule.findFirst({ where: { id: scheduleId, schoolId: cell.schoolId }, include: { rooms: { orderBy: { name: "asc" }, include: { seats: { orderBy: { seatNo: "asc" }, include: { student: { select: { user: { select: { name: true } } } }, form: { select: { ticket: { select: { number: true, universitySeatNo: true } } } } } } } } } });
  if (!sch) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  const forms = await db.examForm.findMany({ where: { sessionId: sch.sessionId, status: "APPROVED" }, select: { id: true, studentMembershipId: true, coursesJson: true, student: { select: { user: { select: { name: true } } } } } });
  const seatedIds = new Set(sch.rooms.flatMap((r) => r.seats.map((x) => x.formId)));
  return {
    scheduleId: sch.id,
    code: sch.courseCode,
    name: sch.courseName,
    at: sch.at.toISOString(),
    rooms: sch.rooms.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity, seats: r.seats.map((x) => ({ seatNo: x.seatNo, studentMembershipId: x.studentMembershipId, name: x.student.user.name, ticket: x.form.ticket?.universitySeatNo ?? x.form.ticket?.number ?? null })) })),
    unseated: forms.filter((f) => !seatedIds.has(f.id) && papersToSit(f.coursesJson).some((c) => c.courseId === sch.courseId)).map((f) => ({ studentMembershipId: f.studentMembershipId, name: f.student.user.name })),
  };
}

/** Hall tickets for every approved form that has none, numbered in the session in roll order, each with a code for the public check. */
export async function issueHallTickets(ctx: ActiveContext, sessionId: string): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  if (s.status !== "FORMS" && s.status !== "CONDUCT") throw new RuleRefusal("examCell.refuseTicketsNow", 409);
  const issued = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    // No ticket for a student who has left (A3-S-15): their approved form stays, and a ticket is made if they come back.
    const forms = await tx.examForm.findMany({ where: { sessionId: s.id, status: "APPROVED", ticket: null, student: { status: "ACTIVE", leftAt: null } }, select: { id: true, studentMembershipId: true, student: { select: { studentCode: true, user: { select: { name: true } } } } } });
    forms.sort((a, b) => (a.student.studentCode ?? a.student.user.name).localeCompare(b.student.studentCode ?? b.student.user.name));
    const taken = await tx.hallTicket.count({ where: { sessionId: s.id } });
    const made: { id: string; studentMembershipId: string }[] = [];
    for (const [i, f] of forms.entries()) {
      const number = `HT${String(taken + i + 1).padStart(4, "0")}`;
      const row = await tx.hallTicket.create({ data: { schoolId: cell.schoolId, sessionId: s.id, formId: f.id, studentMembershipId: f.studentMembershipId, number, code: checkCode(randomBytes(10)), issuedByUserId: cell.userId }, select: { id: true, studentMembershipId: true } });
      made.push(row);
    }
    return made;
  });
  if (issued.length) {
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.hallTicket.issue", targetType: "ExamSession", targetId: s.id, meta: { count: issued.length } });
    const people = await db.membership.findMany({ where: { id: { in: issued.map((i) => i.studentMembershipId) } }, select: { userId: true } });
    await Promise.all(people.map((p) => notify({ userId: p.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyTicket", titleVars: { session: s.name }, bodyKey: "examCell.notifyTicketBody", url: "/student/exams" })));
  }
  return done(s.id, issued.length);
}

/** One of the college's staff: for a duty, somebody who is still here; to be paid, one who has left as well, for what they did before. */
async function staffAt(schoolId: string, membershipId: string, o: { leftToo?: boolean } = {}) {
  const m = await db.membership.findFirst({ where: { id: membershipId, schoolId, status: "ACTIVE", ...(o.leftToo ? {} : { leftAt: null }), role: { in: [...SCHOOL_STAFF_ROLES] } }, select: { id: true, userId: true, user: { select: { name: true } } } });
  if (!m) throw new RuleRefusal("examCell.refuseStaff", 422, undefined, "staffMembershipId");
  return m;
}

/** Whether this member of staff already watches another hall while the paper is sat: the hours meet, whichever began first. */
async function busyAt(schoolId: string, staffMembershipId: string, paper: { at: Date; durationMin: number }, exceptRoomId: string): Promise<boolean> {
  const theirs = await db.invigilation.findMany({ where: { schoolId, staffMembershipId, examRoomId: { not: exceptRoomId }, room: { schedule: { at: { gt: new Date(paper.at.getTime() - 86_400_000), lt: new Date(paper.at.getTime() + paper.durationMin * 60_000) } } } }, select: { room: { select: { schedule: { select: { at: true, durationMin: true } } } } } });
  return theirs.some((x) => overlaps(x.room.schedule, paper));
}

/** Who of a session (or of one paper of it) watches two halls at once, in any of the college's sessions; a pair whose duties are both done is past changing. */
export async function dutyClashes(schoolId: string, sessionId: string, scheduleId?: string): Promise<ExamDutyClash[]> {
  const select = { id: true, staffMembershipId: true, status: true, staff: { select: { user: { select: { name: true } } } }, room: { select: { name: true, schedule: { select: { courseCode: true, at: true, durationMin: true } } } } } as const;
  const orderBy = [{ room: { schedule: { at: "asc" as const } } }, { id: "asc" as const }];
  const mine = await db.invigilation.findMany({ where: { schoolId, sessionId, ...(scheduleId ? { room: { scheduleId } } : {}) }, orderBy, select });
  if (!mine.length) return [];
  const starts = mine.map((x) => x.room.schedule.at.getTime());
  const ends = mine.map((x) => x.room.schedule.at.getTime() + x.room.schedule.durationMin * 60_000);
  const all = await db.invigilation.findMany({ where: { schoolId, staffMembershipId: { in: [...new Set(mine.map((x) => x.staffMembershipId))] }, room: { schedule: { at: { gt: new Date(Math.min(...starts) - 86_400_000), lt: new Date(Math.max(...ends)) } } } }, orderBy, select });
  const said = new Set<string>();
  const out: ExamDutyClash[] = [];
  for (const a of mine) {
    for (const b of all) {
      if (a.id === b.id || a.staffMembershipId !== b.staffMembershipId || !overlaps(a.room.schedule, b.room.schedule) || (a.status === "DONE" && b.status === "DONE")) continue;
      const pair = [a.id, b.id].sort().join("|");
      if (said.has(pair)) continue;
      said.add(pair);
      out.push({ membershipId: a.staffMembershipId, name: a.staff.user.name, courseCode: a.room.schedule.courseCode, hall: a.room.name, at: a.room.schedule.at.toISOString(), otherCourseCode: b.room.schedule.courseCode, otherHall: b.room.name, otherAt: b.room.schedule.at.toISOString() });
    }
  }
  return out;
}

async function tellCellOfClashes(schoolId: string, sessionId: string, course: string, count: number): Promise<void> {
  const cell = await db.membership.findMany({ where: { schoolId, role: { in: [...WRITERS] }, status: "ACTIVE", leftAt: null }, select: { userId: true } });
  for (const userId of new Set(cell.map((m) => m.userId))) await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "examCell.notifyDutyClash", titleVars: { course }, bodyKey: "examCell.notifyDutyClashBody", bodyVars: { count }, url: `/exam-cell/sessions/${sessionId}/logistics` });
}

export async function assignInvigilator(ctx: ActiveContext, sessionId: string, input: { examRoomId: string; staffMembershipId: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  assertLogistics(s);
  const room = await db.examRoom.findFirst({ where: { id: input.examRoomId, sessionId: s.id }, select: { id: true, name: true, schedule: { select: { at: true, durationMin: true, courseCode: true } } } });
  if (!room) throw new RuleRefusal("examCell.refuseRoom", 422, undefined, "examRoomId");
  const staff = await staffAt(cell.schoolId, input.staffMembershipId);
  if (await busyAt(cell.schoolId, staff.id, room.schedule, room.id)) throw new RuleRefusal("examCell.refuseInvigilatorBusy", 409, { name: staff.user.name });
  const row = await db.invigilation.upsert({ where: { examRoomId_staffMembershipId: { examRoomId: room.id, staffMembershipId: staff.id } }, create: { schoolId: cell.schoolId, sessionId: s.id, examRoomId: room.id, staffMembershipId: staff.id }, update: {}, select: { id: true } });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.invigilation.assign", targetType: "Invigilation", targetId: row.id, meta: { room: room.name, staffMembershipId: staff.id } });
  await notify({ userId: staff.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyDuty", titleVars: { course: room.schedule.courseCode, room: room.name }, bodyKey: "examCell.notifyDutyBody", url: "/faculty/exams" });
  return done(row.id);
}

/** A swap: another member of staff takes the duty, with the reason; the one replaced is named on the row. */
export async function swapInvigilator(ctx: ActiveContext, invigilationId: string, input: { staffMembershipId: string; note: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const row = await db.invigilation.findFirst({ where: { id: invigilationId, schoolId: cell.schoolId }, include: { room: { select: { id: true, name: true, schedule: { select: { at: true, durationMin: true, courseCode: true } } } }, session: { select: { status: true } } } });
  if (!row) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  assertLogistics(row.session);
  if (row.status === "DONE") throw new RuleRefusal("examCell.refuseDutyDone", 409);
  const staff = await staffAt(cell.schoolId, input.staffMembershipId);
  if (staff.id === row.staffMembershipId) return done(row.id);
  if (await busyAt(cell.schoolId, staff.id, row.room.schedule, row.room.id)) throw new RuleRefusal("examCell.refuseInvigilatorBusy", 409, { name: staff.user.name });
  if (await db.invigilation.findUnique({ where: { examRoomId_staffMembershipId: { examRoomId: row.room.id, staffMembershipId: staff.id } }, select: { id: true } })) throw new RuleRefusal("examCell.refuseInvigilatorBusy", 409, { name: staff.user.name });
  await db.invigilation.update({ where: { id: row.id }, data: { staffMembershipId: staff.id, swappedFromMembershipId: row.staffMembershipId, status: "SWAPPED", note: input.note } });
  // The note is on the duty's row; the log says only that one was given (TA-409, decision 0002).
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.invigilation.swap", targetType: "Invigilation", targetId: row.id, meta: { from: row.staffMembershipId, to: staff.id, noteGiven: true } });
  await notify({ userId: staff.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyDuty", titleVars: { course: row.room.schedule.courseCode, room: row.room.name }, bodyKey: "examCell.notifyDutyBody", url: "/faculty/exams" });
  return done(row.id);
}

export async function markDutyDone(ctx: ActiveContext, invigilationId: string): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const row = await db.invigilation.findFirst({ where: { id: invigilationId, schoolId: cell.schoolId }, select: { id: true, status: true } });
  if (!row) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (row.status !== "DONE") {
    await db.invigilation.update({ where: { id: row.id }, data: { status: "DONE" } });
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.invigilation.done", targetType: "Invigilation", targetId: row.id });
  }
  return done(row.id);
}

export async function saveRemuneration(ctx: ActiveContext, sessionId: string, input: { staffMembershipId: string; kind: string; count: number; ratePaise: number }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  await staffAt(cell.schoolId, input.staffMembershipId, { leftToo: true });
  const row = await db.remuneration.upsert({
    where: { sessionId_staffMembershipId_kind: { sessionId: s.id, staffMembershipId: input.staffMembershipId, kind: input.kind } },
    create: { schoolId: cell.schoolId, sessionId: s.id, staffMembershipId: input.staffMembershipId, kind: input.kind, count: input.count, ratePaise: input.ratePaise },
    update: { count: input.count, ratePaise: input.ratePaise },
    select: { id: true },
  });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.remuneration.save", targetType: "Remuneration", targetId: row.id, meta: { kind: input.kind, count: input.count, ratePaise: input.ratePaise } });
  return done(row.id);
}

/* -------------------------------------------------------------------------- */
/* The session read                                                             */
/* -------------------------------------------------------------------------- */

/** The papers a form holds that are not sat, with their names. */
export const paperMarksOf = (raw: string, courses: ReadonlyMap<string, { code: string; name: string }>) => formCourses(raw).flatMap((c) => (c.mark ? [{ courseId: c.courseId, mark: c.mark, code: courses.get(c.courseId)?.code ?? "—", name: courses.get(c.courseId)?.name ?? "—" }] : []));

export async function sessionView(ctx: ActiveContext, sessionId: string): Promise<ExamSessionView> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  const [names, termCourseRows, forms, schedules, malpractice, remuneration, staff, runs, graces, notes, marks, papers, allocations] = await Promise.all([
    termNames(cell.schoolId, [s.termId]),
    termCourses(cell.schoolId, s.termId),
    db.examForm.findMany({ where: { sessionId: s.id }, include: { student: { select: { studentCode: true, user: { select: { name: true } } } }, ticket: { select: { id: true, number: true, universitySeatNo: true } } } }),
    db.examSchedule.findMany({ where: { sessionId: s.id }, orderBy: [{ at: "asc" }, { courseCode: "asc" }], include: { rooms: { orderBy: { name: "asc" }, include: { _count: { select: { seats: true } }, invigilation: { include: { staff: { select: { user: { select: { name: true } } } } } } } } } }),
    db.malpractice.findMany({ where: { sessionId: s.id }, orderBy: { createdAt: "desc" }, include: { schedule: { select: { courseCode: true } }, student: { select: { user: { select: { name: true } } } }, steps: { where: { kind: "DECISION" }, orderBy: { createdAt: "asc" }, take: 1, select: { kind: true, onDay: true } } } }),
    db.remuneration.findMany({ where: { sessionId: s.id }, include: { staff: { select: { user: { select: { name: true } } } } } }),
    db.membership.findMany({ where: { schoolId: cell.schoolId, status: "ACTIVE", role: { in: ["FACULTY", "HOD", "TEACHER", "EXAM_CONTROLLER", "PRINCIPAL", "ADMIN"] } }, select: { id: true, role: true, leftAt: true, user: { select: { name: true } } }, orderBy: { user: { name: "asc" } } }),
    db.resultRun.findMany({ where: { sessionId: s.id }, orderBy: { number: "desc" } }),
    db.examGrace.findMany({ where: { sessionId: s.id }, orderBy: { createdAt: "desc" }, include: { student: { select: { user: { select: { name: true } } } } } }),
    db.examModerationNote.findMany({ where: { sessionId: s.id }, orderBy: { createdAt: "desc" } }),
    db.examMark.findMany({ where: { sessionId: s.id }, select: { courseId: true, studentMembershipId: true, version: true, matched: true, entry1ByUserId: true, entry2ByUserId: true, partsJson: true, externalMilli: true, absent: true, graceMilli: true, entry1Milli: true, entry1Absent: true, entry1At: true, entry2Milli: true, entry2Absent: true, entry2At: true, updatedAt: true } }),
    db.questionPaper.groupBy({ by: ["setterMembershipId"], where: { sessionId: s.id }, _count: { _all: true } }),
    db.assessmentAllocation.groupBy({ by: ["assessorMembershipId"], where: { sessionId: s.id }, _count: { _all: true } }),
  ]);
  const rates = await runPassRates(runs.map((r) => ({ id: r.id, kind: s.kind })));
  const writerIds = [...new Set(notes.map((n) => n.writtenByUserId))];
  const writers = new Map((writerIds.length ? await db.user.findMany({ where: { id: { in: writerIds } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  const allCourseIds = [...new Set([...termCourseRows.map((c) => c.courseId), ...forms.flatMap((f) => formCourses(f.coursesJson).map((c) => c.courseId)), ...graces.map((g) => g.courseId), ...notes.map((n) => n.courseId).filter((x): x is string => Boolean(x))])];
  const courses = await coursesOf(cell.schoolId, allCourseIds);
  const charges = await chargesOf(db, cell.schoolId, forms);
  const approved = forms.filter((f) => f.status === "APPROVED");
  const expectedFor = (courseId: string) => approved.filter((f) => papersToSit(f.coursesJson).some((c) => c.courseId === courseId)).length;
  const latest = new Map<string, (typeof marks)[number]>();
  const firsts = new Map<string, (typeof marks)[number]>();
  for (const m of marks) {
    const k = `${m.courseId}|${m.studentMembershipId}`;
    if (!latest.has(k) || latest.get(k)!.version < m.version) latest.set(k, m);
    if (m.version === 1) firsts.set(k, m);
  }
  const markCourses = [...new Set([...schedules.map((x) => x.courseId), ...approved.flatMap((f) => papersToSit(f.coursesJson).map((c) => c.courseId))])];
  // A course with its own table is counted part by part: a student with the theory agreed and the practical not is one of two.
  const byPart = new Map<string, { expected: number; matched: number; mismatched: number }>();
  const inParts = approved.flatMap((f) => papersToSit(f.coursesJson).filter((c) => courses.get(c.courseId)?.plan).map((c) => ({ studentMembershipId: f.studentMembershipId, courseId: c.courseId })));
  const carries = inParts.length ? await carriedParts(cell.schoolId, s.id, inParts) : new Map<string, Carry>();
  for (const p of inParts) {
    const plan = courses.get(p.courseId)!.plan!;
    const m = latest.get(`${p.courseId}|${p.studentMembershipId}`);
    const sit = carries.get(sittingKey(p))?.sit ?? [];
    const counted = partsCounted(typedParts(plan, m && { ...m, parts: readPartMarks(m.partsJson) }), sit);
    const sum = byPart.get(p.courseId) ?? { expected: 0, matched: 0, mismatched: 0 };
    byPart.set(p.courseId, { expected: sum.expected + sit.length, matched: sum.matched + counted.matched, mismatched: sum.mismatched + counted.mismatched });
  }
  const dutyCount = (membershipId: string, kind: string) =>
    kind === "INVIGILATOR"
      ? schedules.reduce((a, x) => a + x.rooms.reduce((b, r) => b + r.invigilation.filter((i) => i.staffMembershipId === membershipId).length, 0), 0)
      : kind === "SETTER"
        ? (papers.find((p) => p.setterMembershipId === membershipId)?._count._all ?? 0)
        : kind === "ASSESSOR"
          ? (allocations.find((a) => a.assessorMembershipId === membershipId)?._count._all ?? 0)
          : 0;
  // One who has left is offered no duty. They stay in the list, marked, so that they can still be paid: where they worked at
  // this session, and where they left after it was made, as whoever moderated or marked for it stands in none of these rows.
  const worked = new Set([...schedules.flatMap((x) => x.rooms.flatMap((r) => r.invigilation.map((i) => i.staffMembershipId))), ...papers.map((p) => p.setterMembershipId), ...allocations.map((a) => a.assessorMembershipId), ...remuneration.map((r) => r.staffMembershipId)]);
  const published = runs.some((r) => r.status === "PUBLISHED" || r.status === "SUPERSEDED");
  return {
    id: s.id,
    name: s.name,
    kind: s.kind as "REGULAR" | "SUPPLEMENTARY",
    termId: s.termId,
    termName: names.get(s.termId) ?? "—",
    status: s.status as ExamSessionStatus,
    formOpensAt: s.formOpensAt?.toISOString() ?? null,
    formClosesAt: s.formClosesAt?.toISOString() ?? null,
    feePerCoursePaise: s.feePerCoursePaise,
    feePerBacklogPaise: s.feePerBacklogPaise,
    photocopyFeePaise: s.photocopyFeePaise,
    revalFeePaise: s.revalFeePaise,
    lateFeeSlabs: parseSlabs(s.lateFeeSlabsJson),
    feeHeadId: s.feeHeadId,
    autonomous: cell.autonomous,
    canWrite: cell.canWrite,
    published,
    courses: termCourseRows.map((c) => ({ courseId: c.courseId, code: c.code, name: c.name, credits: tenths(c.creditsTenths), registered: c.registered })),
    forms: forms
      .map((f): ExamFormRow => ({
        id: f.id,
        studentMembershipId: f.studentMembershipId,
        name: f.student.user.name,
        code: f.student.studentCode,
        status: f.status as ExamFormRow["status"],
        eligible: f.eligible,
        noDues: f.noDues,
        courses: papersToSit(f.coursesJson).map((c) => ({ courseId: c.courseId, code: courses.get(c.courseId)?.code ?? "—", name: courses.get(c.courseId)?.name ?? "—", kind: c.kind, ...(c.order ? { order: c.order } : {}) })),
        paperMarks: paperMarksOf(f.coursesJson, courses),
        feePaise: f.feePaise,
        lateFeePaise: f.lateFeePaise,
        feeDemandId: f.feeDemandId,
        ...chargesView(charges.get(f.id)),
        submittedAt: f.submittedAt?.toISOString() ?? null,
        lockedAt: f.lockedAt?.toISOString() ?? null,
        refusalReason: f.refusalReason,
        waiverReason: f.waiverReason,
        hallTicket: f.ticket ? { id: f.ticket.id, number: f.ticket.number, ...(f.ticket.universitySeatNo ? { universitySeatNo: f.ticket.universitySeatNo } : {}) } : null,
      }))
      .sort((a, b) => (a.code ?? a.name).localeCompare(b.code ?? b.name)),
    schedule: schedules.map((x) => ({
      id: x.id,
      courseId: x.courseId,
      code: x.courseCode,
      name: x.courseName,
      at: x.at.toISOString(),
      durationMin: x.durationMin,
      expected: expectedFor(x.courseId),
      rooms: x.rooms.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity, seated: r._count.seats, invigilators: r.invigilation.map((i) => ({ id: i.id, membershipId: i.staffMembershipId, name: i.staff.user.name, status: i.status as "ASSIGNED" | "SWAPPED" | "DONE" })) })),
    })),
    // The words of a case and what was found are the controller's and the principal's (exam-unfair.ts); the office sees that there is one, and how it stands.
    malpractice: malpractice.map((m) => ({ id: m.id, scheduleId: m.scheduleId, courseCode: m.schedule.courseCode, studentMembershipId: m.studentMembershipId, studentName: m.student.user.name, note: cell.role === "ADMIN" ? "" : m.note, decision: (m.decision as ExamSessionView["malpractice"][number]["decision"]) ?? null, decisionNote: cell.role === "ADMIN" || m.steps.length > 0 ? null : m.decisionNote, decidedAt: m.decidedAt?.toISOString() ?? null, number: m.number, offenceCode: cell.role === "ADMIN" ? null : m.offenceCode, days: daysOfCase(m, cell.timeZone) })),
    remuneration: remuneration.map((r) => ({ id: r.id, staffMembershipId: r.staffMembershipId, name: r.staff.user.name, kind: r.kind as "SETTER" | "MODERATOR" | "INVIGILATOR" | "ASSESSOR", count: r.count, ratePaise: r.ratePaise, amountPaise: r.count * r.ratePaise, duties: dutyCount(r.staffMembershipId, r.kind) })),
    staff: staff.filter((m) => !m.leftAt || m.leftAt >= s.createdAt || worked.has(m.id)).map((m) => ({ membershipId: m.id, name: m.user.name, role: m.role, ...(m.leftAt ? { left: true } : {}) })),
    runs: runs.map((r) => runView(r, rates.get(r.id)!)),
    graces: graces.map((g) => ({ id: g.id, courseId: g.courseId, courseCode: courses.get(g.courseId)?.code ?? "—", studentMembershipId: g.studentMembershipId, studentName: g.student.user.name, marks: g.graceMilli / 1000, rule: g.rule as "TO_PASS" | "TO_CLASS", reason: g.reason, status: g.status as "PROPOSED" | "APPROVED" | "REFUSED", decisionNote: g.decisionNote, decidedAt: g.decidedAt?.toISOString() ?? null, ...gracePart(courses.get(g.courseId), g.partKey) })),
    notes: notes.map((n) => ({ id: n.id, courseCode: n.courseId ? (courses.get(n.courseId)?.code ?? "—") : null, note: n.note, at: n.createdAt.toISOString(), by: writers.get(n.writtenByUserId) ?? "—" })),
    marks: markCourses
      .map((courseId) => {
        const plan = courses.get(courseId)?.plan;
        if (plan) {
          const sum = byPart.get(courseId) ?? { expected: 0, matched: 0, mismatched: 0 };
          return { courseId, code: courses.get(courseId)!.code, ...sum, pending: sum.expected - sum.matched - sum.mismatched, parts: examParts(plan).length };
        }
        const expected = expectedFor(courseId);
        let matched = 0;
        let mismatched = 0;
        for (const [k, m] of latest) {
          if (!k.startsWith(`${courseId}|`)) continue;
          if (m.matched) matched += 1;
          else if (firsts.get(k)?.entry1ByUserId && firsts.get(k)?.entry2ByUserId) mismatched += 1;
        }
        return { courseId, code: courses.get(courseId)?.code ?? schedules.find((x) => x.courseId === courseId)?.courseCode ?? "—", expected, matched, mismatched, pending: Math.max(0, expected - matched - mismatched) };
      })
      .sort((a, b) => a.code.localeCompare(b.code)),
  };
}

/**
 * THE PASS RATE OF A RUN, for the analytics page's sessions and the run's own line alike (NBA-09): of a regular session the
 * students who sat at least one of the term's own papers, of a supplementary one those who sat at all; an absent student
 * has not appeared. A student whose paper was opened again since the run was worked out has not passed the term (openedSince).
 */
export async function runPassRates(runs: readonly { id: string; kind: string }[]): Promise<Map<string, { appeared: number; passRatePercent: number }>> {
  if (!runs.length) return new Map();
  const repeat = runs.filter((r) => r.kind === "SUPPLEMENTARY").map((r) => r.id);
  const runId = { in: runs.map((r) => r.id) };
  const { openedSince } = await import("./exam-missed-papers");
  const [sat, terms, since] = await Promise.all([
    db.courseResult.groupBy({ by: ["runId", "studentMembershipId"], where: { runId, status: { not: "ABSENT" }, OR: [{ kind: "REGULAR" }, { runId: { in: repeat } }] } }),
    db.termResult.findMany({ where: { runId }, select: { runId: true, studentMembershipId: true, status: true } }),
    db.resultRun.findMany({ where: { id: runId }, select: { id: true, sessionId: true, schoolId: true } }).then((of) => (of[0] ? openedSince(of[0].schoolId, of) : new Map<string, number>())),
  ]);
  const satIn = new Set(sat.map((r) => `${r.runId}|${r.studentMembershipId}`));
  return new Map(runs.map((r) => {
    const rows = terms.filter((x) => x.runId === r.id && satIn.has(`${x.runId}|${x.studentMembershipId}`));
    return [r.id, { appeared: rows.length, passRatePercent: rows.length ? Math.round((rows.filter((x) => x.status === "PASS" && !since.has(`${x.runId}|${x.studentMembershipId}`)).length / rows.length) * 1000) / 10 : 0 }] as const;
  }));
}

export function runView(r: { id: string; number: number; status: string; computedAt: Date; publishedAt: Date | null; reason: string | null; summaryJson: string }, rate: { appeared: number; passRatePercent: number }) {
  let sum: { students?: number; passed?: number; atkt?: number; failed?: number } = {};
  try {
    sum = JSON.parse(r.summaryJson) as typeof sum;
  } catch {
    sum = {};
  }
  return {
    id: r.id,
    number: r.number,
    status: r.status as "DRAFT" | "PUBLISHED" | "SUPERSEDED",
    computedAt: r.computedAt.toISOString(),
    publishedAt: r.publishedAt?.toISOString() ?? null,
    reason: r.reason,
    students: sum.students ?? 0,
    passed: sum.passed ?? 0,
    atkt: sum.atkt ?? 0,
    failed: sum.failed ?? 0,
    ...rate,
  };
}

export { sgpaNumber };
