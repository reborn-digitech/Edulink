import "server-only";
import type { Prisma } from "@prisma/client";
import type { InternalCorrection, InternalCorrections, LockTotals } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { getT } from "./i18n/server";
import { readJsonArray, writeJson } from "./json";
import { notify } from "./notify";
import { noticeWord } from "./notice-dates";
import { academicsCaller, hodDepartments, nameOf, type Caller } from "./academics";
import { lockTotals, offeringOf, registeredOn, testKey } from "./academics-assessment";
import { coursesOf } from "./exam-cell-academics";
import { draftsOvertaken, graceCarry, internalCorrected } from "./exam-cell-marks";
import { sittingKey } from "./marks-plan";
import type { ActiveContext } from "./session";

/**
 * A CLOSED INTERNAL MARK PUT RIGHT (24 December 2026). A released test and a locked course take no more marks, so a 21
 * typed as 12 stood for good. The course's teacher or the head asks for one student's mark in one test, with a reason;
 * somebody else agrees or refuses. The request keeps the old mark and the new one. Agreeing writes the mark and works the
 * student's locked total out again; the day of the lock stays, as a run chooses between two locks by it.
 *
 * A student who joined the class after its marks were closed gets a mark the same way: there is no old one, and the total
 * goes into the lock once every test has a mark, never on half of them.
 *
 * A result that is out does not move by this. The request says which examinations were worked out before it, and the
 * examination cell computes a corrected run there, which the principal publishes, as after a revaluation.
 */

type Tx = typeof db;
type Approver = "HOD" | "EXAM_CONTROLLER" | "PRINCIPAL";

/**
 * WHO AGREES, the one place that says it. The head of the department while no result with the mark is out, the
 * controller of examinations from then on; and the controller too where the head is the one who asks or there is no head,
 * as nobody agrees to their own request. Where the college has no other controller, the principal. The owner's words of
 * 29 December 2026: "Head, then controller" (decision 0018, rule 15).
 */
export const agreesTo = (at: { resultOut: boolean; anotherHead: boolean; anotherController: boolean }): Approver => (!at.resultOut && at.anotherHead ? "HOD" : at.anotherController ? "EXAM_CONTROLLER" : "PRINCIPAL");

const ROW = {
  id: true,
  offeringId: true,
  componentId: true,
  studentMembershipId: true,
  fromTenths: true,
  toTenths: true,
  reason: true,
  status: true,
  askedByUserId: true,
  createdAt: true,
  decidedByUserId: true,
  decidedAt: true,
  decisionNote: true,
  component: { select: { name: true, maxMarks: true, releasedAt: true } },
  student: { select: { userId: true, user: { select: { name: true, preferredName: true } } } },
  offering: { select: { courseId: true, divisionId: true, facultyMembershipId: true, term: { select: { startsOn: true } }, course: { select: { code: true, name: true, scheme: { select: { programme: { select: { departmentId: true, department: { select: { hodMembershipId: true } } } } } } } } } },
} as const satisfies Prisma.InternalCorrectionSelect;
const rowsOf = (client: Tx, where: Prisma.InternalCorrectionWhereInput) => client.internalCorrection.findMany({ where, orderBy: { createdAt: "desc" }, select: ROW });
type Row = Awaited<ReturnType<typeof rowsOf>>[number];

const marks = (tenths: number | null) => (tenths === null ? null : tenths / 10);
const totalsOf = (lock: { totalsJson: string } | null): LockTotals => (lock ? readJsonArray<LockTotals[number]>(lock.totalsJson) : []);

/** The account each of these is today: two accounts of one person that were joined are one person here. */
export async function accountsNow(client: Tx, ids: readonly string[]): Promise<(id: string) => string> {
  const into = new Map<string, string>();
  let ask = [...new Set(ids)];
  while (ask.length) {
    const joined = await client.user.findMany({ where: { id: { in: ask }, mergedIntoUserId: { not: null } }, select: { id: true, mergedIntoUserId: true } });
    for (const u of joined) into.set(u.id, u.mergedIntoUserId!);
    ask = joined.map((u) => u.mergedIntoUserId!).filter((id) => !into.has(id));
  }
  return (id) => {
    let now = id;
    while (into.has(now)) now = into.get(now)!;
    return now;
  };
}

/** An account and every one that was joined into it: under which of them its person may have asked. */
async function accountsOf(userId: string): Promise<string[]> {
  const all = [userId];
  for (let of = all; of.length; ) {
    of = (await db.user.findMany({ where: { mergedIntoUserId: { in: of } }, select: { id: true } })).map((u) => u.id).filter((id) => !all.includes(id));
    all.push(...of);
  }
  return all;
}

/** The published results each request's mark went into: the student's in that course, in the term of the class or a later one. */
async function resultsOut(client: Tx, schoolId: string, rows: readonly { id: string; studentMembershipId: string; offering: { courseId: string; term: { startsOn: string } } }[]): Promise<Map<string, { sessionId: string; sessionName: string; computedAt: Date }[]>> {
  if (!rows.length) return new Map();
  const found = await client.courseResult.findMany({
    where: { schoolId, studentMembershipId: { in: [...new Set(rows.map((r) => r.studentMembershipId))] }, courseId: { in: [...new Set(rows.map((r) => r.offering.courseId))] }, run: { status: "PUBLISHED" } },
    select: { studentMembershipId: true, courseId: true, run: { select: { computedAt: true, sessionId: true, session: { select: { name: true, termId: true } } } } },
  });
  const terms = new Map((await client.academicTerm.findMany({ where: { schoolId, id: { in: found.map((f) => f.run.session.termId) } }, select: { id: true, startsOn: true } })).map((x) => [x.id, x.startsOn]));
  return new Map(rows.map((r) => [r.id, found.filter((f) => f.studentMembershipId === r.studentMembershipId && f.courseId === r.offering.courseId && (terms.get(f.run.session.termId) ?? "") >= r.offering.term.startsOn).map((f) => ({ sessionId: f.run.sessionId, sessionName: f.run.session.name, computedAt: f.run.computedAt }))]));
}

/**
 * MARKS THAT ARE FIXED IN A CLASS STILL OPEN, by student and test (`fixedKey`), with the mark as it is held: one agreed to by
 * a request, in this class or in the one the student came from, and one of the class they came from that is locked while a
 * result with it is out. The new class's sheet does not type over them: they change by a request there too, or a change of
 * class would put a published mark right with nobody's yes.
 */
export async function fixedMarks(client: Tx, at: { schoolId: string; offeringId: string; termId: string; courseId: string }, studentIds: readonly string[]): Promise<Map<string, number | null>> {
  const fixed = new Map<string, number | null>();
  const who = { in: [...studentIds] };
  const component = { select: { name: true, kind: true, maxMarks: true } } as const;
  const [agreed, locks] = await Promise.all([
    client.internalCorrection.findMany({ where: { schoolId: at.schoolId, status: "AGREED", studentMembershipId: who, offering: { termId: at.termId, courseId: at.courseId } }, orderBy: [{ decidedAt: "asc" }, { id: "asc" }], select: { studentMembershipId: true, toTenths: true, component } }),
    client.internalLock.findMany({ where: { schoolId: at.schoolId, offeringId: { not: at.offeringId }, offering: { termId: at.termId, courseId: at.courseId } }, select: { offeringId: true, totalsJson: true } }),
  ]);
  const closed = locks.flatMap((l) => totalsOf(l).filter((x) => studentIds.includes(x.studentMembershipId)).map((x) => ({ offeringId: l.offeringId, studentMembershipId: x.studentMembershipId })));
  if (closed.length > 0) {
    const term = await client.academicTerm.findUniqueOrThrow({ where: { id: at.termId }, select: { startsOn: true } });
    const out = await resultsOut(client, at.schoolId, closed.map((x) => ({ id: x.studentMembershipId, studentMembershipId: x.studentMembershipId, offering: { courseId: at.courseId, term } })));
    const held = closed.filter((x) => out.get(x.studentMembershipId)!.length > 0);
    const marks = held.length ? await client.internalMark.findMany({ where: { OR: held.map((x) => ({ studentMembershipId: x.studentMembershipId, component: { offeringId: x.offeringId } })) }, orderBy: { enteredAt: "asc" }, select: { studentMembershipId: true, marksTenths: true, component } }) : [];
    for (const m of marks) fixed.set(fixedKey(m.studentMembershipId, m.component), m.marksTenths);
  }
  for (const r of agreed) fixed.set(fixedKey(r.studentMembershipId, r.component), r.toTenths);
  return fixed;
}
export const fixedKey = (studentMembershipId: string, test: { name: string; kind: string; maxMarks: number }) => `${studentMembershipId}|${testKey(test)}`;

type Waits = { role: Approver; /** Whose answer it was while no result was out. */ before: Approver; people: string[] };
/** Whose answer each request waits for, and the accounts that may give it: never whoever asked, under any account of theirs. */
async function approversOf(client: Tx, schoolId: string, rows: readonly Row[], out: ReadonlyMap<string, unknown[]>): Promise<Map<string, Waits>> {
  if (!rows.length) return new Map();
  const standing = await client.membership.findMany({ where: { schoolId, role: { in: ["HOD", "EXAM_CONTROLLER", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null }, select: { id: true, userId: true, role: true } });
  const accountNow = await accountsNow(client, [...standing.map((m) => m.userId), ...rows.map((r) => r.askedByUserId)]);
  return new Map(
    rows.map((r): [string, Waits] => {
      const head = r.offering.course.scheme.programme.department.hodMembershipId;
      const others = (role: Approver) => standing.filter((m) => m.role === role && (role !== "HOD" || m.id === head) && accountNow(m.userId) !== accountNow(r.askedByUserId)).map((m) => m.userId);
      const by = (resultOut: boolean) => agreesTo({ resultOut, anotherHead: others("HOD").length > 0, anotherController: others("EXAM_CONTROLLER").length > 0 });
      const role = by((out.get(r.id)?.length ?? 0) > 0);
      return [r.id, { role, before: by(false), people: others(role) }];
    }),
  );
}

/**
 * THE CLASS WHOSE TOTAL COUNTS. A student who changed class can stand in two classes' locked totals and a run reads the
 * later lock, so a correction in the other class would change no result: it is refused, and the class is named. Where the
 * course has its own table of marks a result keeps to the locks of its own time, so only the term's classes are compared.
 * A lock of an earlier term is no bar: whoever repeats the course is marked in the new class.
 */
async function refuseOtherClass(tx: Tx, at: { schoolId: string; offeringId: string; termId: string; courseId: string; courseCode: string; planned: boolean }, studentMembershipId: string, answering = false): Promise<void> {
  const locks = await tx.internalLock.findMany({ where: { schoolId: at.schoolId, offering: { courseId: at.courseId }, ...(at.planned ? { termId: at.termId } : {}) }, orderBy: { lockedAt: "desc" }, select: { offeringId: true, totalsJson: true, offering: { select: { divisionId: true, term: { select: { name: true, startsOn: true } } } } } });
  const counts = locks.find((l) => totalsOf(l).some((t) => t.studentMembershipId === studentMembershipId));
  if (!counts || counts.offeringId === at.offeringId) return;
  const mine = await tx.academicTerm.findUniqueOrThrow({ where: { id: at.termId }, select: { startsOn: true } });
  if (counts.offering.term.startsOn < mine.startsOn) return;
  const named = await classNamed(tx, counts.offering.divisionId, at.courseCode);
  // Whoever answers cannot ask: they are told to refuse it. A class of a later term may bear the same name, so its term is said too.
  if (named === null) {
    const [vars, of] = [{ course: at.courseCode, term: counts.offering.term.name }, answering ? "academics.refuseCorrectionLeftAnswerShared" : "academics.refuseCorrectionClassShared"] as const;
    throw new RuleRefusal(of, 409, vars, answering ? undefined : "studentMembershipId");
  }
  if (answering) throw new RuleRefusal("academics.refuseCorrectionLeftAnswer", 409, { class: counts.offering.term.startsOn === mine.startsOn ? named : `${named} (${counts.offering.term.name})` });
  throw new RuleRefusal("academics.refuseCorrectionClass", 409, { class: named, term: counts.offering.term.name }, "studentMembershipId");
}

/** The classes of one course in one term, held in the order of their ids: a student may be moved from one to another while a mark is asked for or agreed to, and whoever moves them holds the new class. */
const lockClasses = (tx: Tx, at: { schoolId: string; termId: string; courseId: string }) => tx.$queryRaw`SELECT 1 FROM "CourseOffering" WHERE "schoolId" = ${at.schoolId} AND "termId" = ${at.termId} AND "courseId" = ${at.courseId} ORDER BY "id" FOR UPDATE`;

/**
 * THE STUDENT HAS CHANGED CLASS, and the total that will count is made in the new one, where their marks were taken along
 * (carryMarks): a mark written in the old class would change no result. Refused, and the new class is named: its teacher
 * types over the mark while the test is open, and asks for a correction once it is closed or the mark is fixed (fixedMarks). Only where the new class was
 * locked without the student does the old class's locked total still count.
 */
async function refuseLeftClass(tx: Tx, at: { schoolId: string; offeringId: string; termId: string; courseId: string; courseCode: string }, studentMembershipId: string, inTotal: boolean, answering = false): Promise<void> {
  const now = await tx.courseRegistration.findMany({ where: { schoolId: at.schoolId, termId: at.termId, studentMembershipId, status: "REGISTERED", offering: { courseId: at.courseId } }, orderBy: { registeredAt: "desc" }, select: { offeringId: true, offering: { select: { divisionId: true, term: { select: { name: true } }, lock: { select: { id: true } } } } } });
  const [there] = now;
  if (!there || now.some((r) => r.offeringId === at.offeringId) || (there.offering.lock && inTotal)) return;
  const named = await classNamed(tx, there.offering.divisionId, at.courseCode);
  if (named === null) throw new RuleRefusal(answering ? "academics.refuseCorrectionLeftAnswerShared" : "academics.refuseCorrectionLeftShared", 409, { course: at.courseCode, term: there.offering.term.name }, answering ? undefined : "studentMembershipId");
  const vars = { class: named };
  throw answering ? new RuleRefusal("academics.refuseCorrectionLeftAnswer", 409, vars) : new RuleRefusal("academics.refuseCorrectionLeft", 409, vars, "studentMembershipId");
}
/** Null for a class that all divisions share, which has no name of its own: the refusal then says so. */
const classNamed = async (tx: Tx, divisionId: string | null, courseCode: string): Promise<string | null> => (divisionId ? ((await tx.division.findUnique({ where: { id: divisionId }, select: { class: { select: { name: true } } } }))?.class.name ?? courseCode) : null);

/** The course's teacher or the head asks for one student's mark in one test to be put right. The same request sent again is the same one. */
export async function askInternalCorrection(ctx: ActiveContext, input: { componentId: string; studentMembershipId: string; marks: number | null; reason: string }): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const k = await db.internalComponent.findFirst({ where: { id: input.componentId, schoolId: c.schoolId }, select: { id: true, maxMarks: true, offeringId: true } });
  if (!k) throw new RuleRefusal("academics.refuseUnknownComponent", 422, undefined, "componentId");
  const { o, isFaculty, isHod, plan } = await offeringOf(c, k.offeringId);
  if (!isFaculty && !isHod) throw new AccessError("academics.refuseNotYours");
  const toTenths = input.marks === null ? null : Math.round(input.marks * 10);
  if (toTenths !== null && toTenths > k.maxMarks * 10) throw new RuleRefusal("academics.refuseOverMax", 422, { max: k.maxMarks }, "marks");
  const reason = input.reason.trim();
  const registered = await registeredOn(k.offeringId);
  const { id, isNew } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const mine = { schoolId: c.schoolId, offeringId: k.offeringId, termId: o.termId, courseId: o.courseId, courseCode: o.course.code, planned: plan !== null };
    await lockClasses(tx, mine);
    const [lock, test, mark, waiting] = [
      await tx.internalLock.findUnique({ where: { offeringId: k.offeringId }, select: { totalsJson: true } }),
      await tx.internalComponent.findUniqueOrThrow({ where: { id: k.id }, select: { name: true, kind: true, maxMarks: true, releasedAt: true } }),
      await tx.internalMark.findUnique({ where: { componentId_studentMembershipId: { componentId: k.id, studentMembershipId: input.studentMembershipId } }, select: { marksTenths: true } }),
      await tx.internalCorrection.findFirst({ where: { componentId: k.id, studentMembershipId: input.studentMembershipId, status: "PENDING" }, select: { id: true, toTenths: true, reason: true, askedByUserId: true } }),
    ];
    if (!lock && !test.releasedAt && !(await fixedMarks(tx, mine, [input.studentMembershipId])).has(fixedKey(input.studentMembershipId, test))) throw new RuleRefusal("academics.refuseCorrectionOpen", 409);
    // One who has left the class is still in its locked total.
    const inTotal = totalsOf(lock).some((x) => x.studentMembershipId === input.studentMembershipId);
    if (lock) await refuseOtherClass(tx, mine, input.studentMembershipId);
    await refuseLeftClass(tx, mine, input.studentMembershipId, inTotal);
    if (!registered.some((s) => s.studentMembershipId === input.studentMembershipId) && !inTotal) throw new RuleRefusal("academics.refuseNotRegistered", 422, undefined, "studentMembershipId");
    if (waiting) {
      if ((await accountsNow(tx, [waiting.askedByUserId]))(waiting.askedByUserId) === c.userId && waiting.toTenths === toTenths && waiting.reason === reason) return { id: waiting.id, isNew: false };
      throw new RuleRefusal("academics.refuseCorrectionWaiting", 409, undefined, "studentMembershipId");
    }
    if (mark && mark.marksTenths === toTenths) throw new RuleRefusal("academics.refuseCorrectionSame", 422, undefined, "marks");
    const made = await tx.internalCorrection.create({ data: { schoolId: c.schoolId, offeringId: k.offeringId, componentId: k.id, studentMembershipId: input.studentMembershipId, fromTenths: mark?.marksTenths ?? null, toTenths, reason, askedByUserId: c.userId, createdAt: new Date() }, select: { id: true } });
    const rows = await rowsOf(tx, { id: made.id });
    if (!(await approversOf(tx, c.schoolId, rows, await resultsOut(tx, c.schoolId, rows))).get(made.id)!.people.length) throw new RuleRefusal("academics.refuseCorrectionNobody", 409);
    return { id: made.id, isNew: true };
  });
  if (!isNew) return { id };
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.internal.correctAsk", targetType: "InternalCorrection", targetId: id, meta: { offeringId: k.offeringId, componentId: k.id } });
  const asked = await rowsOf(db, { id, schoolId: c.schoolId });
  await tellApprovers(c.schoolId, asked, await approversOf(db, c.schoolId, asked, await resultsOut(db, c.schoolId, asked)));
  return { id };
}

const word = (tenths: number | null, none: "academics.absentShort" | "academics.correctionNone") => (tenths === null ? noticeWord(none) : String(tenths / 10));
const failed = (error: unknown) => console.error("[internal-corrections] notice failed", error instanceof Error ? error.name : "unknown");

async function tellApprovers(schoolId: string, rows: readonly Row[], waits: ReadonlyMap<string, Waits>): Promise<void> {
  for (const r of rows) {
    const to = waits.get(r.id)!;
    const vars = { student: nameOf(r.student.user), course: r.offering.course.code, test: r.component.name, from: word(r.fromTenths, "academics.correctionNone"), to: word(r.toTenths, "academics.absentShort") };
    for (const userId of new Set(to.people)) await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "academics.notifyCorrectionAsked", bodyKey: "academics.notifyCorrectionAskedBody", bodyVars: vars, url: to.role === "HOD" ? `/faculty/offerings/${r.offeringId}?tab=marks` : "/exam-cell" }).catch(failed);
  }
}

/**
 * A result out for the first time takes the requests that waited for a head to the controller or the principal, who is
 * told of each now: nobody told them when it was asked. `studentIds`: whose first result of the session has just come out,
 * also one held back at first and out with a corrected run.
 */
export async function tellPassedOn(schoolId: string, sessionId: string, studentIds: readonly string[]): Promise<void> {
  const rows = await rowsOf(db, { schoolId, status: "PENDING", studentMembershipId: { in: [...studentIds] } });
  const out = await resultsOut(db, schoolId, rows);
  const waits = await approversOf(db, schoolId, rows, out);
  await tellApprovers(schoolId, rows.filter((r) => out.get(r.id)!.length > 0 && out.get(r.id)!.every((x) => x.sessionId === sessionId) && waits.get(r.id)!.before === "HOD"), waits);
}

/** How many requests wait for the principal, for the list of what waits for their word. */
export async function correctionsForPrincipal(schoolId: string): Promise<number> {
  const rows = await rowsOf(db, { schoolId, status: "PENDING" });
  return [...(await approversOf(db, schoolId, rows, await resultsOut(db, schoolId, rows))).values()].filter((w) => w.role === "PRINCIPAL").length;
}

const REFUSE_BY = { HOD: "academics.refuseCorrectionHead", EXAM_CONTROLLER: "academics.refuseCorrectionCell", PRINCIPAL: "academics.refuseCorrectionPrincipal" } as const;

/** A second person agrees or refuses. A refusal says why: whoever asked has to know what to do next. */
export async function decideInternalCorrection(ctx: ActiveContext, id: string, input: { approve: boolean; note?: string }): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["HOD", "EXAM_CONTROLLER", "PRINCIPAL"]);
  const [r] = await rowsOf(db, { id, schoolId: c.schoolId });
  if (!r) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const { o, isHod, plan } = await offeringOf(c, r.offeringId);
  if (c.role === "HOD" && !isHod) throw new AccessError("academics.refuseOtherDepartment");
  const status = input.approve ? "AGREED" : "REFUSED";
  const accountNow = await accountsNow(db, [r.askedByUserId, r.decidedByUserId ?? "", c.userId]);
  if (r.status === status && accountNow(r.decidedByUserId ?? "") === c.userId) return { changed: false };
  if (r.status !== "PENDING") throw new RuleRefusal("academics.refuseCorrectionDone", 409);
  if (accountNow(r.askedByUserId) === accountNow(c.userId)) throw new RuleRefusal("academics.refuseCorrectionOwn", 409);
  const note = input.note?.trim() ?? "";
  if (!input.approve && !note) throw new RuleRefusal("academics.refuseCorrectionNote", 422, undefined, "note");
  const { courseId } = r.offering;
  const at = { studentMembershipId: r.studentMembershipId, courseId };
  const course = (await coursesOf(c.schoolId, [courseId])).get(courseId)!;
  // The examinations of this student in this course: a run reads the total under the session's lock, so theirs are taken first.
  const sessionIds = [...new Set((await db.examForm.findMany({ where: { schoolId: c.schoolId, studentMembershipId: r.studentMembershipId, coursesJson: { contains: courseId } }, select: { sessionId: true } })).map((f) => f.sessionId))];
  const marked = input.approve ? (await db.examMark.findMany({ where: { sessionId: { in: sessionIds }, ...at }, distinct: ["sessionId"], select: { sessionId: true } })).map((m) => m.sessionId) : [];
  const carries = new Map(await Promise.all(marked.map(async (s) => [s, await graceCarry(c.schoolId, course, r.studentMembershipId, s)] as const)));
  const totalBefore = totalsOf(await db.internalLock.findUnique({ where: { offeringId: r.offeringId }, select: { totalsJson: true } })).find((x) => x.studentMembershipId === r.studentMembershipId)?.totalHundredths ?? null;
  const reason = (await getT())("academics.correctionMarkReason", { test: r.component.name, reason: r.reason });
  const registered = await registeredOn(r.offeringId);
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    if (sessionIds.length) await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ANY(${sessionIds}) ORDER BY "id" FOR UPDATE`;
    const mine = { schoolId: c.schoolId, offeringId: r.offeringId, termId: o.termId, courseId, courseCode: o.course.code, planned: plan !== null };
    await lockClasses(tx, mine);
    if ((await tx.internalCorrection.findUniqueOrThrow({ where: { id }, select: { status: true } })).status !== "PENDING") throw new RuleRefusal("academics.refuseCorrectionDone", 409);
    // Asked again here: a result published a moment ago makes it the controller's to answer.
    const out = await resultsOut(tx, c.schoolId, [r]);
    const approver = (await approversOf(tx, c.schoolId, [r], out)).get(id)!.role;
    if (approver !== c.role) throw new RuleRefusal(REFUSE_BY[approver], 409);
    const now = new Date();
    const resultOut = out.get(id)!.length > 0;
    await tx.internalCorrection.update({ where: { id }, data: { status, decidedByUserId: c.userId, decidedAt: now, decisionNote: note || null } });
    if (!input.approve) return { resultOut, released: false, examMarks: 0 };
    const lock = await tx.internalLock.findUnique({ where: { offeringId: r.offeringId }, select: { id: true, totalsJson: true } });
    const totals = totalsOf(lock);
    const had = totals.find((x) => x.studentMembershipId === r.studentMembershipId);
    const key = { componentId_studentMembershipId: { componentId: r.componentId, studentMembershipId: r.studentMembershipId } };
    const mark = await tx.internalMark.findUnique({ where: key, select: { marksTenths: true } });
    if ((mark?.marksTenths ?? null) !== r.fromTenths || (had?.totalHundredths ?? null) !== totalBefore) throw new RuleRefusal("academics.refuseCorrectionMoved", 409);
    // Moved to another class since it was asked: a mark written here would count nowhere, and the student would be told it is put right.
    if (lock) await refuseOtherClass(tx, mine, r.studentMembershipId, true);
    await refuseLeftClass(tx, mine, r.studentMembershipId, had !== undefined, true);
    if (!had && !registered.some((x) => x.studentMembershipId === r.studentMembershipId)) throw new RuleRefusal("academics.refuseNotRegistered", 409);
    // Two people signed for it, as for every other mark of the test: who asked and who agreed.
    const signed = { marksTenths: r.toTenths, enteredByUserId: r.askedByUserId, enteredAt: now, moderatedByUserId: c.userId, moderatedAt: now };
    await tx.internalMark.upsert({ where: key, create: { schoolId: c.schoolId, componentId: r.componentId, studentMembershipId: r.studentMembershipId, ...signed }, update: signed });
    const components = await tx.internalComponent.findMany({ where: { offeringId: r.offeringId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, maxMarks: true, weight: true, partKey: true, releasedAt: true, marks: { where: { studentMembershipId: r.studentMembershipId }, select: { studentMembershipId: true, marksTenths: true } } } });
    const released = components.some((k) => k.id === r.componentId && k.releasedAt !== null);
    if (!lock || (!had && components.some((k) => k.marks.length === 0))) return { resultOut, released, examMarks: 0 };
    // By part where the lock was made by the course's own table; one made before the table has none.
    const total = lockTotals(components, [r.studentMembershipId], totals.length === 0 || totals.some((x) => x.parts) ? plan : null)[0]!;
    await tx.internalLock.update({ where: { id: lock.id }, data: { totalsJson: writeJson(had ? totals.map((x) => (x.studentMembershipId === r.studentMembershipId ? total : x)) : [...totals, total]) } });
    let examMarks = 0;
    for (const [sessionId, carry] of carries) {
      // An examination that reads another class's lock does not change with this one.
      if (carry.lockMilli !== (totalBefore === null ? null : totalBefore * 10)) continue;
      const parts = total.parts ? Object.fromEntries(Object.entries(total.parts).map(([part, v]) => [part, v * 10])) : null;
      if (await internalCorrected(tx, { schoolId: c.schoolId, sessionId, ...at, userId: c.userId, reason }, carry, { milli: total.totalHundredths * 10, parts })) examMarks += 1;
    }
    return { resultOut, released, examMarks };
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: input.approve ? "academics.internal.correctAgree" : "academics.internal.correctRefuse", targetType: "InternalCorrection", targetId: id, meta: { offeringId: r.offeringId, componentId: r.componentId, ...(done.examMarks ? { examMarks: done.examMarks } : {}) } });
  // No corrected run changes a result where the university's own figure stands.
  const results = input.approve && done.resultOut ? (await views(c, await rowsOf(db, { schoolId: c.schoolId, id }))).flatMap((v) => v.results) : [];
  await tellDecided(c, r, input.approve, note, { ...done, universityStands: results.length > 0 && results.every((x) => x.state === "UNIVERSITY") });
  return { changed: true };
}

/** Whoever asked and the course's teacher; and, where it was agreed to, the student, if the test or a result with it is out: a mark not released yet stays the college's own. */
async function tellDecided(c: Caller, r: Row, agreed: boolean, note: string, done: { resultOut: boolean; released: boolean; universityStands: boolean }): Promise<void> {
  const teacher = r.offering.facultyMembershipId ? await db.membership.findFirst({ where: { id: r.offering.facultyMembershipId, schoolId: c.schoolId, leftAt: null }, select: { userId: true } }) : null;
  const vars = { student: nameOf(r.student.user), course: r.offering.course.code, test: r.component.name, from: word(r.fromTenths, "academics.correctionNone"), to: word(r.toTenths, "academics.absentShort"), max: r.component.maxMarks };
  const askedBy = (await accountsNow(db, [r.askedByUserId]))(r.askedByUserId);
  const staff = new Set([askedBy, teacher?.userId].filter((x): x is string => Boolean(x) && x !== c.userId));
  for (const userId of staff) await notify({ userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: agreed ? "academics.notifyCorrectionAgreed" : "academics.notifyCorrectionRefused", bodyKey: agreed ? "academics.notifyCorrectionAgreedBody" : "academics.notifyCorrectionRefusedBody", bodyVars: { ...vars, note }, url: `/faculty/offerings/${r.offeringId}?tab=marks` }).catch(failed);
  // The answerer's note is the staff's: a notice keeps what it is given, so the student's is not given it.
  const studentKey = done.universityStands ? "academics.notifyMarkCorrectedUniversity" : done.resultOut ? "academics.notifyMarkCorrectedResult" : "academics.notifyMarkCorrectedBody";
  if (agreed && (done.released || done.resultOut)) await notify({ userId: r.student.userId, schoolId: c.schoolId, kind: "GRADE", titleKey: "academics.notifyMarkCorrected", titleVars: vars, bodyKey: studentKey, bodyVars: vars, url: "/student/academics" }).catch(failed);
}

/** Whoever asked takes the request back while nobody has answered it. */
export async function withdrawInternalCorrection(ctx: ActiveContext, id: string): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const r = await db.internalCorrection.findFirst({ where: { id, schoolId: c.schoolId }, select: { askedByUserId: true, offeringId: true, componentId: true, status: true } });
  if (!r) return { changed: false };
  const accountNow = await accountsNow(db, [r.askedByUserId, c.userId]);
  if (accountNow(r.askedByUserId) !== accountNow(c.userId)) throw new AccessError("academics.refuseNotYours");
  const { count } = r.status === "WITHDRAWN" ? { count: 0 } : await db.internalCorrection.updateMany({ where: { id, schoolId: c.schoolId, status: "PENDING" }, data: { status: "WITHDRAWN", decidedByUserId: c.userId, decidedAt: new Date() } });
  if (!count) {
    if ((await db.internalCorrection.findUniqueOrThrow({ where: { id }, select: { status: true } })).status === "WITHDRAWN") return { changed: false };
    throw new RuleRefusal("academics.refuseCorrectionDone", 409);
  }
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.internal.correctWithdraw", targetType: "InternalCorrection", targetId: id, meta: { offeringId: r.offeringId, componentId: r.componentId } });
  return { changed: true };
}

/**
 * With a course: every request of it, for its teacher, the head, the examination cell, the office and the principal; a
 * colleague of the department reads the marks and none of the requests. Without one, what waits: a head's departments', a
 * teacher's own; and for the examination cell, the office and the principal, what the controller or the principal has to
 * answer and what was agreed to after a result came out, until the corrected result is.
 */
export async function internalCorrections(ctx: ActiveContext, query: { offeringId?: string } = {}): Promise<InternalCorrections> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD", "EXAM_CONTROLLER", "ADMIN", "PRINCIPAL"]);
  const cell = c.role !== "FACULTY" && c.role !== "HOD";
  if (query.offeringId) {
    const { o, isFaculty, isHod } = await offeringOf(c, query.offeringId);
    if (!cell && !isFaculty && !isHod) return { items: [], ask: null };
    const [items, ask] = [await views(c, await rowsOf(db, { schoolId: c.schoolId, offeringId: query.offeringId })), isFaculty || isHod ? await askable({ schoolId: c.schoolId, offeringId: query.offeringId, termId: o.termId, courseId: o.courseId }) : null];
    return { items, ask };
  }
  if (cell) {
    const items = await views(c, await rowsOf(db, { schoolId: c.schoolId, status: { in: ["PENDING", "AGREED"] } }));
    return { items: items.filter((i) => (i.waitsFor !== null && i.waitsFor !== "HOD") || i.results.some((x) => x.state === "RERUN")), ask: null };
  }
  const headed = (await hodDepartments(c)).map((d) => d.id);
  return { items: await views(c, await rowsOf(db, { schoolId: c.schoolId, status: "PENDING", OR: [{ askedByUserId: { in: await accountsOf(c.userId) } }, { offering: { course: { scheme: { programme: { departmentId: { in: headed } } } } } }] })), ask: null };
}

/** The tests of a course whose marks are closed, and whose marks there may be asked about: whoever is registered, and whoever stands in the locked totals. In a class still open, the students whose marks are fixed all the same. */
async function askable(at: { schoolId: string; offeringId: string; termId: string; courseId: string }): Promise<InternalCorrections["ask"]> {
  const { offeringId } = at;
  const lock = await db.internalLock.findUnique({ where: { offeringId }, select: { totalsJson: true } });
  const all = await db.internalComponent.findMany({ where: { offeringId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, kind: true, maxMarks: true, releasedAt: true, marks: { select: { studentMembershipId: true, marksTenths: true } } } });
  if (!all.length) return null;
  const roll = await registeredOn(offeringId);
  const fixed = lock ? new Map<string, number | null>() : await fixedMarks(db, at, roll.map((s) => s.studentMembershipId));
  const isFixed = (s: { studentMembershipId: string }, k: (typeof all)[number]) => fixed.has(fixedKey(s.studentMembershipId, k));
  const tests = all.filter((k) => lock || k.releasedAt || roll.some((s) => isFixed(s, k)));
  if (!tests.length) return null;
  const registered = lock || tests.some((k) => k.releasedAt) ? roll : roll.filter((s) => tests.some((k) => isFixed(s, k)));
  const here = new Set(registered.map((s) => s.studentMembershipId));
  const gone = await db.membership.findMany({ where: { id: { in: totalsOf(lock).map((x) => x.studentMembershipId).filter((id) => !here.has(id)) } }, select: { id: true, user: { select: { name: true, preferredName: true } } } });
  const students = [...registered.map((s) => ({ studentMembershipId: s.studentMembershipId, name: s.name, rollNumber: s.rollNumber })), ...gone.map((m) => ({ studentMembershipId: m.id, name: nameOf(m.user), rollNumber: null }))];
  return {
    tests: tests.map((k) => ({ componentId: k.id, name: k.name, maxMarks: k.maxMarks })),
    students: students.map((s) => ({ ...s, marks: Object.fromEntries(tests.flatMap((k) => k.marks.filter((m) => m.studentMembershipId === s.studentMembershipId).map((m) => [k.id, marks(m.marksTenths)]))) })),
  };
}

type Due = { r: Row; sessionId: string; sessionName: string; computedAt: Date; state: "RERUN" | "UNIVERSITY" };
/** Of corrections agreed to: the results that are out and were worked out before it. RERUN waits for a corrected run; a figure in the university's file that is not the class's total is the university's own, and a corrected run keeps it. */
async function dueOf(rows: readonly Row[], out: Awaited<ReturnType<typeof resultsOut>>): Promise<Due[]> {
  const due = rows.filter((r) => r.status === "AGREED" && r.decidedAt).flatMap((r) => out.get(r.id)!.map((x) => ({ r, ...x })));
  if (due.length === 0) return [];
  const [standing, locks] = await Promise.all([
    db.examMark.findMany({ where: { sessionId: { in: due.map((d) => d.sessionId) }, studentMembershipId: { in: due.map((d) => d.r.studentMembershipId) } }, orderBy: { version: "asc" }, select: { sessionId: true, courseId: true, studentMembershipId: true, internalMilli: true } }),
    db.internalLock.findMany({ where: { offeringId: { in: due.map((d) => d.r.offeringId) } }, select: { offeringId: true, lockedAt: true, totalsJson: true } }),
  ]);
  const given = new Map(standing.map((m) => [`${m.sessionId}|${sittingKey(m)}`, m.internalMilli]));
  const totals = new Map(locks.map((l) => [l.offeringId, totalsOf(l)]));
  return due.flatMap((d) => {
    const file = given.get(`${d.sessionId}|${sittingKey({ studentMembershipId: d.r.studentMembershipId, courseId: d.r.offering.courseId })}`) ?? null;
    const total = totals.get(d.r.offeringId)?.find((x) => x.studentMembershipId === d.r.studentMembershipId);
    // Agreed to in a class still open, it reaches a run only once that class is locked: a run worked out before has the old total.
    const lockedAt = locks.find((l) => l.offeringId === d.r.offeringId)?.lockedAt;
    if (d.computedAt >= d.r.decidedAt! && (file !== null || (lockedAt && d.computedAt >= lockedAt))) return [];
    return { ...d, state: file !== null && file !== (total?.totalHundredths ?? -1) * 10 ? ("UNIVERSITY" as const) : ("RERUN" as const) };
  });
}

/** One student's published results that do not carry an agreed correction yet, by session and course: their page says "under correction" of them, as after a revaluation. */
export async function correctionsToCome(schoolId: string, studentMembershipId: string): Promise<{ sessionId: string; courseId: string }[]> {
  const rows = await rowsOf(db, { schoolId, studentMembershipId, status: "AGREED" });
  return (await dueOf(rows, await resultsOut(db, schoolId, rows))).filter((d) => d.state === "RERUN").map((d) => ({ sessionId: d.sessionId, courseId: d.r.offering.courseId }));
}

async function views(c: Caller, rows: Row[]): Promise<InternalCorrection[]> {
  if (!rows.length) return [];
  const headed = new Set((await hodDepartments(c)).map((d) => d.id));
  const out = await resultsOut(db, c.schoolId, rows);
  const accountNow = await accountsNow(db, [c.userId, ...rows.map((r) => r.askedByUserId)]);
  const due = await dueOf(rows, out);
  const [approvers, people, divisions, drafts] = await Promise.all([
    approversOf(db, c.schoolId, rows, out),
    db.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.askedByUserId, r.decidedByUserId ?? ""]))] } }, select: { id: true, name: true, preferredName: true } }),
    db.division.findMany({ where: { schoolId: c.schoolId, id: { in: rows.map((r) => r.offering.divisionId).filter((x): x is string => Boolean(x)) } }, select: { id: true, class: { select: { name: true } } } }),
    due.length ? db.resultRun.findMany({ where: { sessionId: { in: due.map((d) => d.sessionId) }, status: "DRAFT" }, select: { id: true, schoolId: true, sessionId: true, computedAt: true } }) : [],
  ]);
  // A draft that a later mark has overtaken cannot be published: the correction waits for another run, not for the principal.
  const overtaken = await draftsOvertaken(db, drafts);
  const nameBy = new Map(people.map((u) => [u.id, nameOf(u)]));
  const classBy = new Map(divisions.map((d) => [d.id, d.class.name]));
  return rows
    .map((r): InternalCorrection => {
      const pending = r.status === "PENDING";
      const waitsFor = pending ? approvers.get(r.id)!.role : null;
      const mine = accountNow(r.askedByUserId) === accountNow(c.userId);
      return {
        id: r.id,
        offeringId: r.offeringId,
        courseCode: r.offering.course.code,
        courseName: r.offering.course.name,
        divisionName: r.offering.divisionId ? (classBy.get(r.offering.divisionId) ?? null) : null,
        test: r.component.name,
        maxMarks: r.component.maxMarks,
        studentMembershipId: r.studentMembershipId,
        studentName: nameOf(r.student.user),
        from: marks(r.fromTenths),
        to: marks(r.toTenths),
        reason: r.reason,
        status: r.status as InternalCorrection["status"],
        askedAt: r.createdAt.toISOString(),
        askedByName: nameBy.get(r.askedByUserId) ?? null,
        waitsFor,
        canDecide: waitsFor === c.role && !mine && (c.role !== "HOD" || headed.has(r.offering.course.scheme.programme.departmentId)),
        canWithdraw: pending && mine && (c.role === "FACULTY" || c.role === "HOD"),
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decidedByName: r.decidedByUserId ? (nameBy.get(r.decidedByUserId) ?? null) : null,
        decisionNote: r.decisionNote,
        results: due.filter((d) => d.r.id === r.id).map((d) => ({ sessionId: d.sessionId, sessionName: d.sessionName, state: d.state, computed: drafts.some((x) => x.sessionId === d.sessionId && x.computedAt > r.decidedAt! && !overtaken.has(x.sessionId)) })),
      };
    })
    .sort((a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING"));
}
