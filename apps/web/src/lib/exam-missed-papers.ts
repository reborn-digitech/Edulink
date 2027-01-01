import "server-only";
import type { Prisma } from "@prisma/client";
import { examMissedPaperBackSchema, type ExamActionResult, type ExamMissedPapers, type MissedPaper, type MissedReason } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { notify } from "./notify";
import { dateKeyInZone } from "./dates";
import { readJson, writeJson } from "./json";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { readMissed } from "./attendance-bars";
import { barredCourses, cellOf, debarredFrom, formCourses, papersToSit, sessionOf, takePassedPapersOff } from "./exam-cell";
import { coursesOf, courseStandings, eligibilityOf, passedIn, registrationsOf } from "./exam-cell-academics";
import { heldNow, stillToCome } from "./exam-withheld";
import { sessionsFirstPublished } from "./exam-first-published";
import { sittingKey, type Sitting } from "./marks-plan";

/**
 * A PAPER THE STUDENT WAS NOT ENTERED FOR. Only a result used to open an old paper, so whoever was kept off one regular
 * examination's form, or never sent it, had no way to earn those credits again. Now a regular session's first
 * publication opens every paper of the term that a student is registered for and has no result in, as an old paper with
 * no attempt used. One missed for short attendance waits for its classes to be attended again (the owner, 23 December
 * 2026: "Classes again"), which attendance-bars.ts reads from the entry written here. For a session published before
 * this, the controller presses a button.
 */

type Tx = typeof db;
type OfSession = { id: string; schoolId: string; termId: string; kind: string; createdAt: Date };
type Missed = Sitting & { reason: MissedReason; percent: number | null; threshold: number | null };
/** `stood`: the paper was an old one already, for another reason. */
type Opened = Missed & { stood: boolean };

type Papers = {
  /** To be opened, or opened with the first result. */
  waiting: Sitting[];
  /** Taken back by the controller, the registration standing still. */
  back: Sitting[];
  /** Registered this term, no result yet, and no paper of this session: another examination's. None while this one has neither a date sheet nor an approved form, as nothing says yet whose it is. */
  elsewhere: Sitting[];
};

/**
 * The papers of the session's term with no result, by who is registered. Left out: somebody no longer at the college, or
 * done with the programme; a paper that is on an approved form, here or in another regular session of the term; one
 * passed at any time, by its code in another scheme too (generateForms leaves it off the form), or sat in a later examination; one entered already; a student whose result is held back, whose
 * papers wait with it.
 *
 * A PAPER IS THIS SESSION'S only where it stands on its date sheet or on somebody's approved form of it, however many
 * sessions the term has now: the examination of another year may be made after this one's result is out. An old paper
 * that a senior sits here is not thereby the paper of the whole junior year: it counts for a student entered here.
 */
async function papersOf(s: OfSession, only?: ReadonlySet<string>): Promise<Papers> {
  const none: Papers = { waiting: [], back: [], elsewhere: [] };
  if (s.kind !== "REGULAR") return none;
  const regs = await registrationsOf(s.schoolId, s.termId, only && [...only]);
  if (regs.size === 0) return none;
  const students = [...regs.keys()];
  const courseIds = [...new Set([...regs.values()].flat())];
  const [ended, others, results, old, held, sheet, takenBack] = await Promise.all([
    db.studentProgramme.findMany({ where: { schoolId: s.schoolId, studentMembershipId: { in: students }, status: { not: "ACTIVE" } }, select: { studentMembershipId: true } }),
    db.examSession.findMany({ where: { schoolId: s.schoolId, termId: s.termId, kind: "REGULAR", id: { not: s.id } }, select: { id: true } }),
    db.courseResult.findMany({ where: { schoolId: s.schoolId, studentMembershipId: { in: students }, courseId: { in: courseIds }, run: { status: "PUBLISHED" } }, select: { studentMembershipId: true, courseId: true, status: true, run: { select: { session: { select: { id: true, termId: true, kind: true } } } } } }),
    db.backlog.findMany({ where: { schoolId: s.schoolId, studentMembershipId: { in: students }, courseId: { in: courseIds } }, select: { studentMembershipId: true, courseId: true, status: true, missedJson: true } }),
    heldNow(db, s.id),
    db.examSchedule.findMany({ where: { sessionId: s.id }, select: { courseId: true } }),
    takenBackOf(s),
  ]);
  const [forms, terms, firstOut] = await Promise.all([
    db.examForm.findMany({ where: { sessionId: { in: [s.id, ...others.map((o) => o.id)] }, OR: [{ status: "APPROVED" }, { sessionId: s.id, coursesJson: { contains: "BARRED" } }] }, select: { sessionId: true, status: true, studentMembershipId: true, coursesJson: true } }),
    db.academicTerm.findMany({ where: { schoolId: s.schoolId, id: { in: [s.termId, ...results.map((r) => r.run.session.termId)] } }, select: { id: true, startsOn: true } }),
    sessionsFirstPublished([s.id, ...results.map((r) => r.run.session.id)]),
  ]);
  const approved = forms.filter((f) => f.status === "APPROVED");
  // A subject barred on a form is opened by publishRun itself, from the form.
  const onForms = forms.filter((f) => f.sessionId === s.id && (f.status === "APPROVED" || papersToSit(f.coursesJson).length === 0));
  const barred = onForms.flatMap((f) => barredCourses(f.coursesJson).map((courseId) => sittingKey({ studentMembershipId: f.studentMembershipId, courseId })));
  const papers = onForms.flatMap((f) => formCourses(f.coursesJson).map((c) => ({ ...c, studentMembershipId: f.studentMembershipId })));
  const [ofTerm, asOld] = (["REGULAR", "BACKLOG"] as const).map((kind) => new Set(papers.filter((c) => c.kind === kind).map((c) => c.courseId))) as [Set<string>, Set<string>];
  const enteredHere = new Set(papers.filter((c) => c.kind === "REGULAR").map((c) => c.studentMembershipId));
  const onSheet = new Set(sheet.map((x) => x.courseId));
  const isHere = (p: Sitting) => ofTerm.has(p.courseId) || (asOld.has(p.courseId) ? enteredHere.has(p.studentMembershipId) : onSheet.has(p.courseId));
  // The next examination by the day its results came out, or by its term where a year's results were typed in late.
  const began = new Map(terms.map((x) => [x.id, x.startsOn]));
  const isLater = (x: { id: string; termId: string }) => x.id !== s.id && ((firstOut.get(x.id) ?? 0) > (firstOut.get(s.id) ?? Infinity) || (began.get(x.termId) ?? "") > (began.get(s.termId) ?? ""));
  const settled = new Set([
    ...results.filter((r) => r.status === "PASS" || (r.run.session.termId === s.termId && r.run.session.kind === "REGULAR") || isLater(r.run.session)).map(sittingKey),
    ...old.filter((b) => b.status !== "OPEN").map(sittingKey),
  ]);
  const done = new Set([
    ...approved.flatMap((f) => papersToSit(f.coursesJson).map((c) => sittingKey({ studentMembershipId: f.studentMembershipId, courseId: c.courseId }))),
    ...barred,
    ...old.filter((b) => readMissed(b.missedJson).some((m) => m.sessionId === s.id)).map(sittingKey),
  ]);
  const gone = new Set([...ended.map((e) => e.studentMembershipId), ...held]);
  const unsettled = [...regs].flatMap(([studentMembershipId, courses]) => (gone.has(studentMembershipId) ? [] : courses.map((courseId) => ({ studentMembershipId, courseId })))).filter((p) => !settled.has(sittingKey(p)));
  const [standings, facts] = await Promise.all([courseStandings(s.schoolId, [...new Set(unsettled.map((p) => p.studentMembershipId))]), coursesOf(s.schoolId, [...new Set(unsettled.map((p) => p.courseId))])]);
  const all = unsettled.filter((p) => passedIn(standings.get(p.studentMembershipId), { id: p.courseId, code: facts.get(p.courseId)?.code ?? "" }) === null);
  const missed = all.filter((p) => isHere(p) && !done.has(sittingKey(p)));
  return { waiting: missed.filter((p) => !takenBack.has(sittingKey(p))), back: missed.filter((p) => takenBack.has(sittingKey(p))), elsewhere: onSheet.size + papers.length > 0 ? all.filter((p) => !isHere(p)) : [] };
}

/** The papers taken back from this session, read from the college's log, where each has a line: the old paper itself is gone, and nothing else remembers it. */
async function takenBackOf(s: Pick<OfSession, "id" | "schoolId">): Promise<Set<string>> {
  const lines = await db.auditLog.findMany({ where: { schoolId: s.schoolId, action: "exam.missed.back", targetId: s.id }, select: { meta: true } });
  return new Set(lines.flatMap((l) => { const p = examMissedPaperBackSchema.safeParse(readJson<unknown>(l.meta, null)); return p.success ? [sittingKey(p.data)] : []; }));
}

/** Of a session: each paper a student was not entered for, by student, whatever became of it since; one taken back is not among them. */
export async function missedIn(schoolId: string, sessionIds: readonly string[], students?: readonly string[], client: Tx = db): Promise<(Sitting & { sessionId: string })[]> {
  const ids = new Set(sessionIds);
  if (ids.size === 0 || students?.length === 0) return [];
  const rows = await client.backlog.findMany({ where: { schoolId, missedJson: { not: null }, ...(students ? { studentMembershipId: { in: [...new Set(students)] } } : {}) }, select: { studentMembershipId: true, courseId: true, missedJson: true } });
  return rows.flatMap((b) => readMissed(b.missedJson).filter((m) => ids.has(m.sessionId)).map((m) => ({ studentMembershipId: b.studentMembershipId, courseId: b.courseId, sessionId: m.sessionId })));
}

/**
 * WHOSE STORED RESULT IS OVERTAKEN: of these published runs, by "run|student", how many papers of the session stand opened
 * as old ones that the run has no result of. Its stored line may still say PASS, until the corrected run is published, so
 * whoever counts or prints that line asks here first.
 */
export async function openedSince(schoolId: string, runs: readonly { id: string; sessionId: string }[], students?: readonly string[]): Promise<Map<string, number>> {
  const missed = await missedIn(schoolId, runs.map((r) => r.sessionId), students);
  if (missed.length === 0) return new Map();
  const runOf = new Map(runs.map((r) => [r.sessionId, r.id]));
  const asked = missed.map((m) => ({ ...m, runId: runOf.get(m.sessionId)! }));
  const rows = await db.courseResult.findMany({ where: { runId: { in: asked.map((m) => m.runId) }, studentMembershipId: { in: asked.map((m) => m.studentMembershipId) } }, select: { runId: true, studentMembershipId: true, courseId: true } });
  const has = new Set(rows.map((r) => `${r.runId}|${sittingKey(r)}`));
  const by = new Map<string, number>();
  for (const m of asked) if (!has.has(`${m.runId}|${sittingKey(m)}`)) by.set(`${m.runId}|${m.studentMembershipId}`, (by.get(`${m.runId}|${m.studentMembershipId}`) ?? 0) + 1);
  return by;
}

/**
 * THE PAPERS A RUN COUNTS AS NOT PASSED THOUGH NOBODY SAT THEM: those opened from the session already, and those its
 * publication will open. A run is worked out, published and shown by the same list, or the result says that the term is
 * passed while an old paper of it stands open.
 */
export async function notEnteredIn(s: OfSession): Promise<Sitting[]> {
  if (s.kind !== "REGULAR") return [];
  const [stored, out] = await Promise.all([missedIn(s.schoolId, [s.id]), sessionsFirstPublished([s.id])]);
  const newlyOut = out.has(s.id) ? await comingOut(s.id) : undefined;
  return [...stored, ...(newlyOut?.size === 0 ? [] : (await papersOf(s, newlyOut)).waiting)];
}

/** Whoever was held back when the results came out and is not any more: a corrected run brings theirs. */
export async function comingOut(sessionId: string): Promise<Set<string>> {
  const [held, toCome] = await Promise.all([heldNow(db, sessionId), stillToCome(db, sessionId)]);
  return new Set([...toCome].filter((id) => !held.has(id)));
}

/**
 * The same, each with why. Short attendance comes first, by the register's own reading of the limit and of what was
 * excused, whatever became of the form: a student who was also debarred still has the classes to attend. A paper whose
 * own attendance was enough is not short, also where the college keeps the whole form back for another subject.
 */
export async function papersMissed(s: OfSession, only?: ReadonlySet<string>): Promise<Missed[]> {
  return withReasons(s, (await papersOf(s, only)).waiting);
}

async function withReasons(s: OfSession, papers: readonly Sitting[]): Promise<Missed[]> {
  if (papers.length === 0) return [];
  const students = [...new Set(papers.map((p) => p.studentMembershipId))];
  const [elig, refused, cases] = await Promise.all([
    eligibilityOf(s.schoolId, s.termId, students),
    db.examForm.findMany({ where: { sessionId: s.id, studentMembershipId: { in: students }, status: "REFUSED" }, select: { studentMembershipId: true } }),
    db.malpractice.findMany({ where: { schoolId: s.schoolId, studentMembershipId: { in: students }, decision: "DEBAR_NEXT", sessionId: { not: s.id } }, distinct: ["studentMembershipId"], select: { studentMembershipId: true } }),
  ]);
  const debarred = new Set<string>();
  for (const c of cases) if (await debarredFrom(s.schoolId, c.studentMembershipId, s)) debarred.add(c.studentMembershipId);
  const sentBack = new Set(refused.map((f) => f.studentMembershipId));
  return papers.map((p): Missed => {
    const at = elig.get(p.studentMembershipId)?.courses.find((c) => c.courseId === p.courseId);
    if (at && !at.condoned && at.percent !== null && at.percent < at.threshold) return { ...p, reason: "SHORT", percent: at.percent, threshold: at.threshold };
    return { ...p, reason: debarred.has(p.studentMembershipId) ? "DEBARRED" : sentBack.has(p.studentMembershipId) ? "REFUSED" : "NOT_SENT", percent: null, threshold: null };
  });
}

/**
 * Written on the publication's transaction, or the button's, under the session's lock. A new old paper has no attempt
 * and counts its years from the day the session's results first came out; one that stands keeps its attempts and its
 * first day and gains the entry, in the order of the examinations: the button may bring an older one after a later, and
 * the row then counts from the older. One entry a session, so a second press writes nothing. Answers what it wrote.
 */
export async function openMissed(tx: Tx, s: OfSession, missed: readonly Missed[], firstOut: Date, timeZone: string): Promise<Opened[]> {
  const wrote: Opened[] = [];
  if (missed.length === 0) return wrote;
  const stood = new Map((await tx.backlog.findMany({ where: { schoolId: s.schoolId, studentMembershipId: { in: [...new Set(missed.map((m) => m.studentMembershipId))] } }, select: { id: true, studentMembershipId: true, courseId: true, status: true, missedJson: true, firstFailedAt: true } })).map((b) => [sittingKey(b), b]));
  const fresh: Prisma.BacklogCreateManyInput[] = [];
  for (const m of missed) {
    const entry: MissedPaper = { sessionId: s.id, reason: m.reason, percent: m.percent, threshold: m.threshold, on: dateKeyInZone(firstOut, timeZone) };
    const b = stood.get(sittingKey(m));
    if (!b) fresh.push({ schoolId: s.schoolId, studentMembershipId: m.studentMembershipId, courseId: m.courseId, firstFailedSessionId: s.id, firstFailedAt: firstOut, attempts: 0, lastSessionId: null, missedJson: writeJson([entry]) });
    else {
      const had = readMissed(b.missedJson);
      if (b.status !== "OPEN" || had.some((x) => x.sessionId === s.id)) continue;
      await tx.backlog.update({ where: { id: b.id }, data: { missedJson: writeJson([...had, entry].sort((x, y) => x.on.localeCompare(y.on))), ...(firstOut < b.firstFailedAt ? { firstFailedSessionId: s.id, firstFailedAt: firstOut } : {}) } });
    }
    wrote.push({ ...m, stood: b !== undefined });
  }
  if (fresh.length > 0) await tx.backlog.createMany({ data: fresh });
  return wrote;
}

/** Each student told once of the papers opened for them: what may be entered next time, and what is attended again first. A paper that stood open already is said again only where it now waits for its classes: it was on the student's next form until today. Nothing to somebody who has left. */
export async function tellMissed(schoolId: string, session: { name: string }, all: readonly Opened[]): Promise<void> {
  const opened = all.filter((m) => !m.stood || m.reason === "SHORT");
  if (opened.length === 0) return;
  const [courses, people] = await Promise.all([coursesOf(schoolId, opened.map((m) => m.courseId)), db.membership.findMany({ where: { schoolId, leftAt: null, id: { in: [...new Set(opened.map((m) => m.studentMembershipId))] } }, select: { id: true, userId: true } })]);
  for (const p of people) {
    const mine = opened.filter((m) => m.studentMembershipId === p.id);
    const codes = (of: readonly Missed[]) => of.map((m) => courses.get(m.courseId)?.code ?? "—").sort().join(", ");
    const [short, rest] = [mine.filter((m) => m.reason === "SHORT"), mine.filter((m) => m.reason !== "SHORT")];
    for (const [of, titleKey, bodyKey] of [[rest, rest.length === 1 ? "examCell.notifyMissedOne" : "examCell.notifyMissed", rest.length === 1 ? "examCell.notifyMissedOneBody" : "examCell.notifyMissedBody"], [short, "examCell.notifyMissedShort", "examCell.notifyMissedShortBody"]] as const)
      if (of.length > 0) await notify({ userId: p.userId, schoolId, kind: "SYSTEM", titleKey, titleVars: { courses: codes(of) }, bodyKey, bodyVars: { session: session.name }, url: "/student/exams" }).catch((error) => console.error("[exam-cell] missed-paper notice failed", error instanceof Error ? error.name : "unknown"));
  }
}

const firstOutOf = async (sessionId: string, client: Tx = db): Promise<Date | null> => {
  const at = (await sessionsFirstPublished([sessionId], client)).get(sessionId);
  return at === undefined ? null : new Date(at);
};

/** How many opened papers a page of the list shows. */
export const MISSED_PAGE = 50;
const studentsOf = (papers: readonly Sitting[]) => new Set(papers.map((p) => p.studentMembershipId)).size;
/** What the results page says of them: how many wait, those opened from this session, those taken back, and how many papers of the term are another examination's. */
export async function missedView(ctx: ActiveContext, sessionId: string, query: { page?: number } = {}): Promise<ExamMissedPapers> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  const [{ waiting, back, elsewhere }, rows, firstOut] = await Promise.all([
    papersOf(s),
    db.backlog.findMany({ where: { schoolId: cell.schoolId, status: "OPEN", missedJson: { contains: s.id } }, select: { studentMembershipId: true, courseId: true, missedJson: true, student: { select: { studentCode: true, user: { select: { name: true } } } } } }),
    firstOutOf(s.id),
  ]);
  // Whose papers the button would open is for the one who presses it, and the button is there once a result is out.
  const listed = firstOut !== null && cell.canWrite ? waiting : [];
  const [courses, people, run] = await Promise.all([
    coursesOf(cell.schoolId, [...rows, ...back, ...listed].map((r) => r.courseId)),
    back.length + listed.length > 0 ? db.membership.findMany({ where: { schoolId: cell.schoolId, id: { in: [...new Set([...back, ...listed].map((b) => b.studentMembershipId))] } }, select: { id: true, studentCode: true, user: { select: { name: true } } } }) : [],
    rows.length > 0 ? db.resultRun.findFirst({ where: { sessionId: s.id, status: "PUBLISHED" }, orderBy: { number: "desc" }, select: { id: true } }) : null,
  ]);
  const stillPassed = run ? await db.termResult.count({ where: { runId: run.id, termId: s.termId, status: "PASS", studentMembershipId: { in: [...new Set(rows.filter((r) => readMissed(r.missedJson).some((m) => m.sessionId === s.id)).map((r) => r.studentMembershipId))] } } }) : 0;
  const byCode = (a: { name: string; code: string | null; courseCode: string }, b: { name: string; code: string | null; courseCode: string }) => (a.code ?? a.name).localeCompare(b.code ?? b.name) || a.courseCode.localeCompare(b.courseCode);
  const personOf = new Map(people.map((p) => [p.id, p]));
  const named = <T extends Sitting>(b: T) => ({ ...b, name: personOf.get(b.studentMembershipId)?.user.name ?? "—", code: personOf.get(b.studentMembershipId)?.studentCode ?? null, courseCode: courses.get(b.courseId)?.code ?? "—" });
  const takenBack = back.map(named).sort(byCode);
  const waitingList = (await withReasons(s, listed.map(named).sort(byCode).slice(0, MISSED_PAGE))).map(named).map((w) => ({ name: w.name, code: w.code, courseCode: w.courseCode, reason: w.reason, percent: w.percent, threshold: w.threshold }));
  const all = rows
    .flatMap((r) => readMissed(r.missedJson).filter((m) => m.sessionId === s.id).map((m) => ({ studentMembershipId: r.studentMembershipId, name: r.student.user.name, code: r.student.studentCode, courseId: r.courseId, courseCode: courses.get(r.courseId)?.code ?? "—", reason: m.reason, percent: m.percent, threshold: m.threshold })))
    .sort(byCode);
  const page = Math.min(query.page ?? 1, Math.max(1, Math.ceil(all.length / MISSED_PAGE)));
  return { canWrite: cell.canWrite, published: firstOut !== null, waiting: { papers: waiting.length, students: studentsOf(waiting) }, ...(elsewhere.length > 0 ? { elsewhere: { papers: elsewhere.length, students: studentsOf(elsewhere) } } : {}), ...(takenBack.length > 0 ? { takenBack, mayDrop: mayDrop(cell) } : {}), ...(waitingList.length > 0 ? { waitingList } : {}), ...(stillPassed > 0 ? { stillPassed } : {}), opened: all.slice((page - 1) * MISSED_PAGE, page * MISSED_PAGE), total: all.length, page, pageSize: MISSED_PAGE };
}

/** An earlier session of a large college may leave hundreds of them. */
const OPEN_TX_MS = 60_000;

/**
 * The button for a session whose results came out before the papers were opened with them, or for a registration put right
 * since. Pressed twice it opens nothing more, and nothing taken back; `paper` opens that one again on purpose.
 */
export async function openMissedPapers(ctx: ActiveContext, sessionId: string, paper?: Sitting): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  if (s.kind !== "REGULAR") throw new RuleRefusal("examCell.refuseMissedKind", 409);
  if (!(await firstOutOf(s.id))) throw new RuleRefusal("examCell.refuseMissedUnpublished", 409);
  const missed = paper ? await withReasons(s, (await papersOf(s, new Set([paper.studentMembershipId]))).back.filter((b) => b.courseId === paper.courseId)) : await papersMissed(s);
  const opened = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    return openMissed(tx, s, missed, (await firstOutOf(s.id, tx))!, cell.timeZone);
  }, { timeout: OPEN_TX_MS });
  if (opened.length > 0) {
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.missed.open", targetType: "ExamSession", targetId: s.id, meta: { papers: opened.length, students: studentsOf(opened) } });
    await tellMissed(cell.schoolId, s, opened);
  }
  return { ok: true, id: s.id, count: opened.length };
}

/**
 * One paper opened by mistake, as when a registration should have been taken off, goes again. Refused once a form that
 * was sent carries it: the student has paid for it, or is about to sit it. An old paper that stands for another reason
 * loses this session's entry alone (`stands`). The line in the log is written with it, as the paper is not opened again
 * by the button while that line is there (takenBackOf).
 */
export async function takeMissedBack(ctx: ActiveContext, sessionId: string, input: Sitting): Promise<ExamActionResult & { stands: boolean }> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  const taken = await db.$tenantTransaction(async (raw): Promise<"GONE" | "STANDS" | null> => {
    const tx = raw as Tx;
    const [b] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Backlog" WHERE "schoolId" = ${cell.schoolId} AND "studentMembershipId" = ${input.studentMembershipId} AND "courseId" = ${input.courseId} FOR UPDATE`;
    const old = b && (await tx.backlog.findUnique({ where: { id: b.id } }));
    const had = readMissed(old?.missedJson ?? null);
    if (!old || !had.some((m) => m.sessionId === s.id)) return null;
    const forms = await tx.examForm.findMany({ where: { schoolId: cell.schoolId, studentMembershipId: input.studentMembershipId, status: { in: ["SUBMITTED", "APPROVED"] } }, select: { sessionId: true, coursesJson: true } });
    if (old.status !== "OPEN" || forms.some((f) => f.sessionId !== s.id && papersToSit(f.coursesJson).some((c) => c.courseId === input.courseId && c.kind === "BACKLOG"))) throw new RuleRefusal("examCell.refuseMissedBack", 409);
    const left = had.filter((m) => m.sessionId !== s.id);
    // Nothing was sat for it and nothing barred on a form: the row stands on these entries alone.
    const barredOnForm = (await tx.examForm.findMany({ where: { schoolId: cell.schoolId, studentMembershipId: input.studentMembershipId, coursesJson: { contains: "BARRED" } }, select: { sessionId: true, coursesJson: true } })).filter((f) => barredCourses(f.coursesJson).includes(input.courseId)).map((f) => f.sessionId);
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.missed.back", targetType: "ExamSession", targetId: s.id, meta: { courseId: input.courseId, studentMembershipId: input.studentMembershipId } }, tx);
    if (left.length === 0 && old.attempts === 0 && barredOnForm.length === 0) {
      await tx.backlog.delete({ where: { id: old.id } });
      // It comes off a form being prepared, with what was charged for it.
      await takePassedPapersOff(tx, cell.schoolId, { studentIds: [input.studentMembershipId] });
      return "GONE";
    } else {
      // It counts from the first of the examinations that still keep it open.
      const keeps = old.attempts === 0 && old.firstFailedSessionId === s.id ? [...(await sessionsFirstPublished([...left.map((m) => m.sessionId), ...barredOnForm], tx))].sort((a, b) => a[1] - b[1])[0] : undefined;
      await tx.backlog.update({ where: { id: old.id }, data: { missedJson: left.length > 0 ? writeJson(left) : null, ...(keeps ? { firstFailedSessionId: keeps[0], firstFailedAt: new Date(keeps[1]) } : {}) } });
      return "STANDS";
    }
  });
  if (taken) await tellTakenBack(cell.schoolId, s, input, taken);
  return { ok: true, id: s.id, count: taken ? 1 : 0, stands: taken === "STANDS" };
}

/** Registrations are the office's to write, and the exam cell's page is where it reads that this one was a mistake. */
const mayDrop = (cell: { role: string }) => cell.role === "ADMIN";

/**
 * THE REGISTRATION BEHIND A PAPER TAKEN BACK IS DROPPED. After the term no late registration opens it, and that window
 * would let the whole term's courses be changed; this takes off the one course nobody was examined in, and no other.
 */
export async function dropTakenBack(ctx: ActiveContext, sessionId: string, input: Sitting): Promise<ExamActionResult> {
  const cell = await cellOf(ctx, "read");
  if (!mayDrop(cell)) throw new AccessError("access.wrongRoleForThisAction");
  const s = await sessionOf(cell, sessionId);
  const back = (await papersOf(s, new Set([input.studentMembershipId]))).back.some((b) => b.courseId === input.courseId);
  const dropped = back ? (await db.courseRegistration.updateMany({ where: { schoolId: cell.schoolId, termId: s.termId, studentMembershipId: input.studentMembershipId, status: "REGISTERED", offering: { courseId: input.courseId } }, data: { status: "DROPPED" } })).count : 0;
  if (dropped > 0) await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "academics.registration", targetType: "Membership", targetId: input.studentMembershipId, meta: { termId: s.termId, added: [], dropped, late: true, onBehalf: true } });
  return { ok: true, id: s.id, count: dropped };
}

/** Whoever was told that the paper was opened is told that it is not theirs any more, or that what this session added to it is gone. */
async function tellTakenBack(schoolId: string, session: { name: string }, of: Sitting, how: "GONE" | "STANDS"): Promise<void> {
  const [courses, person] = await Promise.all([coursesOf(schoolId, [of.courseId]), db.membership.findFirst({ where: { schoolId, id: of.studentMembershipId, leftAt: null }, select: { userId: true } })]);
  if (!person) return;
  await notify({ userId: person.userId, schoolId, kind: "SYSTEM", titleKey: how === "GONE" ? "examCell.notifyMissedBack" : "examCell.notifyMissedStands", titleVars: { courses: courses.get(of.courseId)?.code ?? "—" }, bodyKey: how === "GONE" ? "examCell.notifyMissedBackBody" : "examCell.notifyMissedBackStands", bodyVars: { session: session.name }, url: "/student/exams" }).catch((error) => console.error("[exam-cell] missed-paper notice failed", error instanceof Error ? error.name : "unknown"));
}
