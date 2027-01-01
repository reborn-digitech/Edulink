import "server-only";
import type { Prisma } from "@prisma/client";
import { ENTRY_KIND_YEAR, ACTIVITY_POINT_HOURS, ACTIVITY_POINTS_PAGE, activityPointsAsked, activityPointsFor, type ActivityPointClaim, type ActivityPointDecision, type ActivityPointRow, type ActivityPoints, type ActivityPointView, type MyActivityPoints } from "@edulink/contracts";
import { academicsCaller, nameOf, SEATED_NOW, type Caller } from "./academics";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { isDateKey, todayKey } from "./dates";
import { db } from "./db";
import { takeOwnUpload } from "./fresh-file";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { deleteStoredFile } from "./storage";
import { streamsOf } from "./streams";

/**
 * THE TECHNICAL COUNCIL'S ACTIVITY POINTS (WELFARE-22, 29 December 2026): a student claims points for work in the
 * community, with the day, the hours and a proof; the mentor or another teacher they name approves it, for fewer points
 * if they think so, or refuses it. The approved points are the student's total, whatever programme they were made in (a change
 * of branch does not begin the count again), while the present programme is one the council asks for points, beside what it
 * asks of the year of study they entered. The office decides where nobody is named, or the one who was has left. The
 * total is one line on the transcript (`pointsForPaper`); it is no mark, enters no average, and a shortage stops no degree.
 *
 * Only a claim that waits is decided or withdrawn, asked again under its own row. One refused or withdrawn is sent again on
 * the same row, and the log keeps the answer it had.
 */
type Tx = typeof db;
const STUDENT_PAGE = "/student/points";
const TEACHER_PAGE = "/faculty/points";
const OFFICE_PAGE = "/admin/academics/points";
const TEACHERS = { role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null } satisfies Prisma.MembershipWhereInput;
const NAME = { select: { name: true, preferredName: true } } as const;
const READ = { id: true, kind: true, title: true, onDay: true, hours: true, asked: true, given: true, status: true, fileId: true, teacherMembershipId: true, decidedAt: true, decisionNote: true, teacher: { select: { user: NAME } } } satisfies Prisma.ActivityPointSelect;
const ROW = { ...READ, updatedAt: true, studentMembershipId: true, student: { select: { studentCode: true, leftAt: true, userId: true, user: NAME, academicSeat: { select: { programme: { select: { code: true } } } } } }, programme: { select: { code: true } } } satisfies Prisma.ActivityPointSelect;
type Read = Prisma.ActivityPointGetPayload<{ select: typeof READ }>;
const viewOf = (r: Read): ActivityPointView => ({ id: r.id, kind: r.kind, title: r.title, onDay: r.onDay, hours: r.hours, asked: r.asked, given: r.given, status: r.status, hasProof: r.fileId !== null, fileId: r.fileId, teacherMembershipId: r.teacherMembershipId, teacherName: r.teacher ? nameOf(r.teacher.user) : null, decidedAt: r.decidedAt?.toISOString() ?? null, decisionNote: r.decisionNote });

/** The year of study a student entered, as the office has recorded it; a way of entry that leads into one year alone says it. */
const enteredIn = (s: { entryKind: string | null; entryYearOfStudy: number | null }): number | null => s.entryYearOfStudy ?? (ENTRY_KIND_YEAR as Record<string, number | undefined>)[s.entryKind ?? ""] ?? null;

/** The programme a student's points are for, and what is asked of them; null where the policy is not for their programme. */
async function planOf(schoolId: string, studentMembershipId: string) {
  const seat = await db.studentProgramme.findFirst({ where: { schoolId, studentMembershipId }, select: { status: true, entryYear: true, entryKind: true, entryYearOfStudy: true, programmeId: true, programme: { select: { code: true, regulator: true, level: true, stream: true } }, student: { select: { leftAt: true } } } });
  if (!seat) return null;
  const only = seat.programme.stream ?? (await onlyStream(schoolId));
  if (!activityPointsFor({ ...seat.programme, stream: only })) return null;
  return { programmeId: seat.programmeId, programmeCode: seat.programme.code, level: seat.programme.level, entryYear: seat.entryYear, entrySaid: enteredIn(seat) !== null, target: activityPointsAsked(seat.programme.level, enteredIn(seat)), open: seat.status === "ACTIVE" && seat.student.leftAt === null };
}
/** The programmes the policy is for. */
async function programmesAsked(schoolId: string): Promise<{ id: string; code: string }[]> {
  const only = await onlyStream(schoolId);
  return (await db.programme.findMany({ where: { schoolId, regulator: "AICTE" }, orderBy: { code: "asc" }, select: { id: true, code: true, regulator: true, level: true, stream: true } })).filter((p) => activityPointsFor({ ...p, stream: p.stream ?? only }));
}
async function onlyStream(schoolId: string): Promise<string | null> {
  const streams = await streamsOf(schoolId);
  return streams.length === 1 ? streams[0]! : null;
}
const totalOf = async (schoolId: string, studentMembershipId: string) => (await db.activityPoint.aggregate({ where: { schoolId, studentMembershipId, status: "APPROVED" }, _sum: { given: true } }))._sum.given ?? 0;

/** The student's mentor now: of the newest group they are in, if that teacher is still here. */
async function mentorOf(schoolId: string, studentMembershipId: string): Promise<string | null> {
  const row = await db.mentoringMember.findFirst({ where: { schoolId, studentMembershipId }, orderBy: [{ group: { term: { startsOn: "desc" } } }, { id: "desc" }], select: { group: { select: { facultyMembershipId: true } } } });
  return row?.group.facultyMembershipId ?? null;
}

/** Every claim of a student, for their own download. */
export const pointsOf = async (schoolId: string, studentMembershipId: string): Promise<ActivityPointView[]> =>
  (await db.activityPoint.findMany({ where: { schoolId, studentMembershipId }, orderBy: [{ onDay: "desc" }, { id: "asc" }], select: READ })).map(viewOf);

/** A student's own page: what is asked, the total, every claim, and whom one may be sent to. */
export async function myPoints(ctx: ActiveContext): Promise<MyActivityPoints> {
  const c = await academicsCaller(ctx, ["STUDENT"]);
  const plan = await planOf(c.schoolId, c.membershipId);
  if (!plan) return { applies: false, programmeCode: null, target: null, entrySaid: true, total: 0, waiting: 0, hours: null, items: [], teachers: [] };
  const [rows, total, teachers, mentor] = await Promise.all([
    db.activityPoint.findMany({ where: { schoolId: c.schoolId, studentMembershipId: c.membershipId }, orderBy: [{ onDay: "desc" }, { createdAt: "desc" }, { id: "asc" }], select: READ }),
    totalOf(c.schoolId, c.membershipId),
    db.membership.findMany({ where: { schoolId: c.schoolId, ...TEACHERS }, select: { id: true, user: NAME } }),
    mentorOf(c.schoolId, c.membershipId),
  ]);
  return {
    applies: true, programmeCode: plan.programmeCode, target: plan.target, entrySaid: plan.entrySaid, total,
    waiting: rows.filter((r) => r.status === "CLAIMED").length,
    hours: plan.level === "DIPLOMA" ? ACTIVITY_POINT_HOURS.DIPLOMA : ACTIVITY_POINT_HOURS.DEGREE,
    items: rows.map(viewOf),
    teachers: teachers.map((m) => ({ membershipId: m.id, name: nameOf(m.user), mentor: m.id === mentor })).sort((a, b) => Number(b.mentor) - Number(a.mentor) || a.name.localeCompare(b.name) || (a.membershipId < b.membershipId ? -1 : 1)),
  };
}

const hold = (tx: Tx, c: Caller, id: string) => tx.$queryRaw`SELECT "id" FROM "ActivityPoint" WHERE "id" = ${id} AND "schoolId" = ${c.schoolId} FOR UPDATE`;

/** A claim made, or one refused or withdrawn sent again. The same activity of the same day and name is one claim, however often it is pressed. */
export async function claimPoints(ctx: ActiveContext, input: ActivityPointClaim): Promise<{ id: string; changed: boolean }> {
  const c = await academicsCaller(ctx, ["STUDENT"]);
  const plan = await planOf(c.schoolId, c.membershipId);
  if (!plan) throw new RuleRefusal("activityPoints.refuseNotAsked", 409);
  if (!plan.open) throw new RuleRefusal("academics.refuseNoSeat", 422);
  const today = todayKey(c.timeZone);
  if (!isDateKey(input.onDay) || input.onDay > today) throw new RuleRefusal("activityPoints.refuseAhead", 422, undefined, "onDay");
  if (input.onDay < `${plan.entryYear}-01-01`) throw new RuleRefusal("activityPoints.refuseBefore", 422, { year: plan.entryYear }, "onDay");
  const title = input.title.trim();
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // One student's claims come one after the other, so that two presses make one row.
    await tx.$queryRaw`SELECT "id" FROM "StudentProgramme" WHERE "studentMembershipId" = ${c.membershipId} AND "schoolId" = ${c.schoolId} FOR UPDATE`;
    if (!(await tx.studentProgramme.findFirst({ where: { schoolId: c.schoolId, studentMembershipId: c.membershipId, programmeId: plan.programmeId, ...SEATED_NOW }, select: { id: true } }))) throw new RuleRefusal("academics.refuseNoSeat", 422);
    // The teacher's own row, against their leaving at the same moment (claimsOfLeaver).
    if (input.teacherMembershipId) await tx.$queryRaw`SELECT "id" FROM "Membership" WHERE "id" = ${input.teacherMembershipId} FOR SHARE`;
    const teacher = input.teacherMembershipId ? await tx.membership.findFirst({ where: { id: input.teacherMembershipId, schoolId: c.schoolId, ...TEACHERS }, select: { id: true, userId: true } }) : null;
    if (input.teacherMembershipId && !teacher) throw new RuleRefusal("activityPoints.refuseTeacher", 422, undefined, "teacherMembershipId");
    const own = { schoolId: c.schoolId, studentMembershipId: c.membershipId };
    const same = await tx.activityPoint.findFirst({ where: { ...own, kind: input.kind, onDay: input.onDay, title: { equals: title, mode: "insensitive" } }, select: { id: true } });
    const at = input.id ?? same?.id;
    if (at) await hold(tx, c, at);
    const was = at ? await tx.activityPoint.findFirst({ where: { id: at, ...own }, select: { ...READ, programmeId: true } }) : null;
    if (input.id && !was) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    if (same && was && same.id !== was.id) throw new RuleRefusal("activityPoints.refuseTwice", 409, undefined, "title");
    const data = { kind: input.kind, title, onDay: input.onDay, hours: input.hours ?? null, asked: input.asked, teacherMembershipId: teacher?.id ?? null };
    if (was && was.status !== "REFUSED" && was.status !== "WITHDRAWN") {
      // Pressed twice: as it is. Anything else about a claim that waits is said by withdrawing it first.
      const as = (["kind", "title", "onDay", "hours", "asked", "teacherMembershipId"] as const).every((k) => was[k] === data[k]);
      if (as && was.status === "CLAIMED" && !input.fileId) return { id: was.id, changed: false, tell: null, old: null };
      throw new RuleRefusal(was.status === "APPROVED" ? "activityPoints.refuseApproved" : "activityPoints.refuseWaits", 409, undefined, "title");
    }
    const file = input.fileId ? await takeOwnUpload({ schoolId: c.schoolId, userId: c.userId, membershipId: c.membershipId }, input.fileId, null, tx) : null;
    const saved = was
      ? await tx.activityPoint.update({ where: { id: was.id }, data: { ...data, programmeId: plan.programmeId, status: "CLAIMED", given: null, decidedByUserId: null, decidedAt: null, decisionNote: null, ...(file ? { fileId: file } : {}) }, select: { id: true } })
      : await tx.activityPoint.create({ data: { ...own, ...data, programmeId: plan.programmeId, fileId: file }, select: { id: true } });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "activityPoints.claim", targetType: "ActivityPoint", targetId: saved.id, meta: { kind: input.kind, onDay: input.onDay, asked: input.asked, ...(was ? { before: was.status, givenBefore: was.given } : {}) } }, tx);
    return { id: saved.id, changed: true, tell: teacher ? [teacher.userId] : await officeOf(tx, c.schoolId), old: file && was?.fileId ? was.fileId : null };
  });
  // The proof that was replaced is nobody's now.
  if (done.old) await deleteStoredFile(done.old);
  for (const userId of done.tell ?? []) await notify({ userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: "activityPoints.notifyClaimTitle", bodyKey: "activityPoints.notifyClaimBody", bodyVars: { name: ctx.user.preferredName ?? ctx.user.name, title }, url: input.teacherMembershipId ? TEACHER_PAGE : OFFICE_PAGE });
  return { id: done.id, changed: done.changed };
}
const officeOf = async (tx: Tx, schoolId: string) => [...new Set((await tx.membership.findMany({ where: { schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null }, select: { userId: true } })).map((m) => m.userId))];

/** A claim that still waits, taken back by its student. */
export async function withdrawPoints(ctx: ActiveContext, input: { id: string }): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["STUDENT"]);
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await hold(tx, c, input.id);
    const was = await tx.activityPoint.findFirst({ where: { id: input.id, schoolId: c.schoolId, studentMembershipId: c.membershipId }, select: { status: true } });
    if (!was) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    if (was.status === "WITHDRAWN") return { changed: false };
    if (was.status !== "CLAIMED") throw new RuleRefusal("activityPoints.refuseDecided", 409);
    await tx.activityPoint.update({ where: { id: input.id }, data: { status: "WITHDRAWN" } });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "activityPoints.withdraw", targetType: "ActivityPoint", targetId: input.id }, tx);
    return { changed: true };
  });
}

/** Whose a claim is to decide: the teacher it was sent to, or the office where it was sent to nobody. The office may also take back what anybody decided. */
const mayDecide = (c: Caller, r: { teacherMembershipId: string | null; status: string }) => (c.role === "ADMIN" ? r.teacherMembershipId === null || r.status === "APPROVED" || r.status === "REFUSED" : c.role !== "PRINCIPAL" && r.teacherMembershipId === c.membershipId);

/**
 * Claims to read: a teacher's and a head's own, those of the whole college at the office and the principal. Those that wait
 * come first asked, first; those decided the newest first. The office's waiting list is what waits for the office: a claim
 * with a teacher is the teacher's. One of a student who has moved to a programme that asks no points waits for nobody, as
 * their own page shows none.
 */
export async function pointClaims(ctx: ActiveContext, query: { status?: "WAITING" | "DECIDED"; page?: number } = {}): Promise<ActivityPoints> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD", "ADMIN", "PRINCIPAL"]);
  const waiting = query.status !== "DECIDED";
  const office = c.role === "ADMIN" || c.role === "PRINCIPAL";
  const where: Prisma.ActivityPointWhereInput = { schoolId: c.schoolId, ...(waiting ? { status: "CLAIMED", student: { academicSeat: { programmeId: { in: (await programmesAsked(c.schoolId)).map((p) => p.id) } } } } : { status: { in: ["APPROVED", "REFUSED"] } }), ...(office ? (waiting ? { teacherMembershipId: null } : {}) : { teacherMembershipId: c.membershipId }) };
  const total = await db.activityPoint.count({ where });
  const page = Math.min(query.page ?? 1, Math.max(1, Math.ceil(total / ACTIVITY_POINTS_PAGE)));
  const rows = await db.activityPoint.findMany({ where, orderBy: waiting ? [{ createdAt: "asc" }, { id: "asc" }] : [{ decidedAt: "desc" }, { id: "asc" }], skip: (page - 1) * ACTIVITY_POINTS_PAGE, take: ACTIVITY_POINTS_PAGE, select: ROW });
  return { items: rows.map((r): ActivityPointRow => ({ ...viewOf(r), studentMembershipId: r.studentMembershipId, studentName: nameOf(r.student.user), studentCode: r.student.studentCode, programmeCode: (r.student.academicSeat?.programme ?? r.programme).code, mayDecide: mayDecide(c, r), version: r.updatedAt.toISOString() })), total, page, pageSize: ACTIVITY_POINTS_PAGE };
}

/** A claim approved for all it asks or fewer, refused, or a decision taken back. */
export async function decidePoints(ctx: ActiveContext, input: ActivityPointDecision): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD", "ADMIN"]);
  const note = input.note?.trim() || null;
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await hold(tx, c, input.id);
    const was = await tx.activityPoint.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: ROW });
    if (!was || !mayDecide(c, was)) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    // Taken back and sent again meanwhile, it is the same row with another activity, other points or another proof.
    const asRead = () => {
      if (input.version && input.version !== was.updatedAt.toISOString()) throw new RuleRefusal("academics.refuseTrackChanged", 409);
    };
    if (input.status === "CLAIMED") {
      if (was.status === "CLAIMED") return null;
      if (was.status !== "APPROVED" && was.status !== "REFUSED") throw new RuleRefusal("activityPoints.refuseGone", 409);
      asRead();
      // Taken back at the office, it waits for the office: the teacher it was sent to may be gone.
      await tx.activityPoint.update({ where: { id: was.id }, data: { status: "CLAIMED", given: null, decidedByUserId: null, decidedAt: null, decisionNote: null, ...(c.role === "ADMIN" ? { teacherMembershipId: null } : {}) } });
      await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "activityPoints.reopen", targetType: "ActivityPoint", targetId: was.id, meta: { before: was.status, givenBefore: was.given } }, tx);
      return was;
    }
    const given = input.status === "APPROVED" ? input.given : undefined;
    if (was.status === input.status && was.given === (given ?? null) && was.decisionNote === note) return null;
    if (was.status !== "CLAIMED") throw new RuleRefusal(was.status === "WITHDRAWN" ? "activityPoints.refuseGone" : "activityPoints.refuseDecided", 409);
    asRead();
    if (input.status === "APPROVED" && given === undefined) throw new RuleRefusal("activityPoints.refuseGivenUnsaid", 422, undefined, "given");
    if (given !== undefined && given > was.asked) throw new RuleRefusal("activityPoints.refuseOverAsked", 422, { asked: was.asked }, "given");
    if (!note && (input.status === "REFUSED" || given! < was.asked)) throw new RuleRefusal("activityPoints.refuseNoteUnsaid", 422, undefined, "note");
    await tx.activityPoint.update({ where: { id: was.id }, data: { status: input.status, given: given ?? null, decisionNote: note, decidedByUserId: c.userId, decidedAt: new Date() } });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: input.status === "APPROVED" ? "activityPoints.approve" : "activityPoints.refuse", targetType: "ActivityPoint", targetId: was.id, meta: { asked: was.asked, ...(given === undefined ? {} : { given }) } }, tx);
    return was;
  });
  if (!done) return { changed: false };
  if (!done.student.leftAt) await notify({ userId: done.student.userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: "activityPoints.notifyDecidedTitle", bodyKey: input.status === "APPROVED" ? (input.given === 1 ? "activityPoints.notifyApprovedOne" : "activityPoints.notifyApproved") : input.status === "REFUSED" ? "activityPoints.notifyRefused" : "activityPoints.notifyReopened", bodyVars: { title: done.title, ...(input.given ? { given: input.given } : {}) }, url: STUDENT_PAGE });
  return { changed: true };
}

export type PointTotal = { studentMembershipId: string; name: string; studentCode: string | null; programmeCode: string; semester: number; total: number; target: number | null; entrySaid: boolean };
/** The students the policy is for, by programme and name, with their total beside what is asked: for the office and the principal, a page at a time, the highest semester first. */
export async function pointTotals(ctx: ActiveContext, query: { programmeId?: string; page?: number } = {}): Promise<{ programmes: { id: string; code: string }[]; items: PointTotal[]; total: number; page: number; pageSize: number }> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  const programmes = await programmesAsked(c.schoolId);
  const chosen = programmes.filter((p) => !query.programmeId || p.id === query.programmeId);
  const where: Prisma.StudentProgrammeWhereInput = { schoolId: c.schoolId, programmeId: { in: chosen.map((p) => p.id) }, ...SEATED_NOW };
  const total = await db.studentProgramme.count({ where });
  const page = Math.min(query.page ?? 1, Math.max(1, Math.ceil(total / ACTIVITY_POINTS_PAGE)));
  const seats = await db.studentProgramme.findMany({ where, orderBy: [{ programme: { code: "asc" } }, { semester: "desc" }, { student: { user: { name: "asc" } } }, { id: "asc" }], skip: (page - 1) * ACTIVITY_POINTS_PAGE, take: ACTIVITY_POINTS_PAGE, select: { studentMembershipId: true, programmeId: true, semester: true, entryKind: true, entryYearOfStudy: true, programme: { select: { code: true, level: true } }, student: { select: { studentCode: true, user: NAME } } } });
  const sums = await db.activityPoint.groupBy({ by: ["studentMembershipId"], where: { schoolId: c.schoolId, status: "APPROVED", studentMembershipId: { in: seats.map((s) => s.studentMembershipId) } }, _sum: { given: true } });
  const got = new Map(sums.map((s) => [s.studentMembershipId, s._sum.given ?? 0]));
  return { programmes: programmes.map((p) => ({ id: p.id, code: p.code })), items: seats.map((s) => ({ studentMembershipId: s.studentMembershipId, name: nameOf(s.student.user), studentCode: s.student.studentCode, programmeCode: s.programme.code, semester: s.semester, total: got.get(s.studentMembershipId) ?? 0, target: activityPointsAsked(s.programme.level, enteredIn(s)), entrySaid: enteredIn(s) !== null })), total, page, pageSize: ACTIVITY_POINTS_PAGE };
}

/** What a transcript says: the points approved and those asked. Nothing until a first one is approved, so that a college that keeps none here prints no nought. */
export async function pointsForPaper(schoolId: string, studentMembershipId: string): Promise<{ total: number; target: number | null } | null> {
  const plan = await planOf(schoolId, studentMembershipId);
  const total = plan ? await totalOf(schoolId, studentMembershipId) : 0;
  return plan && total > 0 ? { total, target: plan.target } : null;
}

/** The claims that wait for a teacher who leaves wait for the office from then on, in the leaving's own transaction (staff-leaving.ts). How many there were. */
export const claimsOfLeaver = async (tx: Pick<Tx, "activityPoint">, schoolId: string, membershipId: string): Promise<number> =>
  (await tx.activityPoint.updateMany({ where: { schoolId, teacherMembershipId: membershipId, status: "CLAIMED" }, data: { teacherMembershipId: null } })).count;
