import "server-only";
import { missedPapersSchema, type MissedPaper } from "@edulink/contracts";
import { db } from "./db";
import { attendanceRows } from "./academics-attendance";
import { formCourses, papersToSit } from "./exam-cell";
import { sessionsFirstPublished } from "./exam-first-published";
import { todayKey } from "./dates";
import { readJson } from "./json";
import { sittingKey, type Sitting, type SittingKey } from "./marks-plan";

/**
 * A SUBJECT BARRED FOR ATTENDANCE IS ATTENDED AGAIN (the owner, 23 December 2026: "Classes again"). The student attends
 * its classes with the next batch, reaches the limit, and then sits its examination. Nothing of this is stored: what
 * counts is the LAST thing that happened to the student in the subject, read from the forms, the results and the
 * condonations. A student whose whole form was kept back has no mark on a form, so the shortage is read from the paper
 * missed (exam-missed-papers.ts). A bar with no sitting after it means classes again; once the student has been entered for its
 * examination it is an ordinary old paper, and so it is where the shortage was condoned afterwards, or where the
 * classes were attended again up to the limit and that term's form was never sent.
 */

/** A bar and the class it came from. `lifted`: condoned since, or its classes attended again up to the limit; never looked at on a caller's transaction (`client`). */
export type Bar = { sessionId: string; termId: string; termName: string; percent: number | null; threshold: number | null; lifted: boolean };

/** The sessions in which a student was not entered for an old paper (Backlog.missedJson), the newest last. */
export const readMissed = (raw: string | null): MissedPaper[] => missedPapersSchema.safeParse(readJson<unknown>(raw, [])).data ?? [];
/** Of students: those attendance ever kept from a paper, whether the subject alone was left off a form or no form was sent. Cheap at a college where nobody was. */
export const EVER_SHORT = { OR: [{ examForms: { some: { coursesJson: { contains: "BARRED" } } } }, { examBacklogs: { some: { missedJson: { contains: "SHORT" } } } }] };

/** From the day a session's forms are locked, what is on them has happened. */
const LOCKED = ["CONDUCT", "ASSESSMENT", "PUBLISHED", "CLOSED"];
const SESSION = { select: { id: true, termId: true, createdAt: true } } as const;
type Session = { id: string; termId: string; createdAt: Date };
type Event = Sitting & { session: Session; bar?: { percent: number | null; threshold: number | null } };

/** The papers missed for a shortage with no form that says so, each as a bar of the session it was missed in. */
async function shortEvents(schoolId: string, papers: readonly Sitting[], client: typeof db): Promise<Event[]> {
  const rows = await client.backlog.findMany({ where: { schoolId, studentMembershipId: { in: [...new Set(papers.map((p) => p.studentMembershipId))] }, missedJson: { contains: "SHORT" } }, select: { studentMembershipId: true, courseId: true, missedJson: true } });
  const short = rows.flatMap((b) => readMissed(b.missedJson).filter((m) => m.reason === "SHORT").map((m) => ({ ...b, ...m })));
  if (short.length === 0) return [];
  const sessions = new Map((await client.examSession.findMany({ where: { schoolId, id: { in: [...new Set(short.map((m) => m.sessionId))] } }, ...SESSION })).map((x) => [x.id, x]));
  return short.flatMap((m) => {
    const session = sessions.get(m.sessionId);
    return session ? [{ studentMembershipId: m.studentMembershipId, courseId: m.courseId, session, bar: { percent: m.percent, threshold: m.threshold } }] : [];
  });
}

/**
 * The bar each of these papers stands under, by `sittingKey`; one with none is not in the answer. With `beforeTerm`,
 * as things stood when that term began: only the sessions of earlier terms are read, so that a class attended again
 * stays one after that term's own examination.
 */
export async function barsStanding(schoolId: string, papers: readonly Sitting[], opts: { beforeTerm?: string; client?: typeof db } = {}): Promise<Map<SittingKey, Bar>> {
  const client = opts.client ?? db;
  const out = new Map<SittingKey, Bar>();
  if (papers.length === 0) return out;
  const asked = new Set(papers.map(sittingKey));
  const forms = await client.examForm.findMany({
    where: { schoolId, studentMembershipId: { in: [...new Set(papers.map((p) => p.studentMembershipId))] }, coursesJson: { contains: "BARRED" }, session: { status: { in: LOCKED } } },
    select: { status: true, studentMembershipId: true, coursesJson: true, eligibilityJson: true, session: SESSION },
  });
  // As publishRun takes them: an approved form, or one with nothing left to sit, which was never sent.
  const bars = forms
    .filter((f) => f.status === "APPROVED" || papersToSit(f.coursesJson).length === 0)
    .flatMap((f): Event[] => {
      const read = readJson<{ courses?: { courseId: string; percent: number | null; threshold: number }[] }>(f.eligibilityJson, {}).courses ?? [];
      return formCourses(f.coursesJson).filter((c) => c.mark === "BARRED").map((c) => {
        const figure = read.find((r) => r.courseId === c.courseId);
        return { studentMembershipId: f.studentMembershipId, courseId: c.courseId, session: f.session, bar: { percent: figure?.percent ?? null, threshold: figure?.threshold ?? null } };
      });
    })
    .concat(await shortEvents(schoolId, papers, client))
    .filter((e) => asked.has(sittingKey(e)));
  if (bars.length === 0) return out;
  const barred = new Set(bars.map(sittingKey));
  const students = [...new Set(bars.map((b) => b.studentMembershipId))];
  const [results, entered] = await Promise.all([
    client.courseResult.findMany({ where: { schoolId, studentMembershipId: { in: students }, courseId: { in: [...new Set(bars.map((b) => b.courseId))] }, run: { status: "PUBLISHED" } }, select: { studentMembershipId: true, courseId: true, run: { select: { session: SESSION } } } }),
    // Entered, the result not out yet.
    client.examForm.findMany({ where: { schoolId, studentMembershipId: { in: students }, status: "APPROVED", session: { status: { in: ["CONDUCT", "ASSESSMENT"] } } }, select: { studentMembershipId: true, coursesJson: true, session: SESSION } }),
  ]);
  const sat: Event[] = [
    ...results.map((r) => ({ studentMembershipId: r.studentMembershipId, courseId: r.courseId, session: r.run.session })),
    ...entered.flatMap((f) => papersToSit(f.coursesJson).map((c) => ({ studentMembershipId: f.studentMembershipId, courseId: c.courseId, session: f.session }))),
  ].filter((e) => barred.has(sittingKey(e)));
  const events = [...bars, ...sat];
  const [terms, published] = await Promise.all([
    client.academicTerm.findMany({ where: { schoolId, id: { in: [...new Set([...events.map((e) => e.session.termId), ...(opts.beforeTerm ? [opts.beforeTerm] : [])])] } }, select: { id: true, name: true, startsOn: true } }),
    sessionsFirstPublished(events.map((e) => e.session.id), client),
  ]);
  const term = new Map(terms.map((x) => [x.id, x]));
  const before = opts.beforeTerm ? (term.get(opts.beforeTerm)?.startsOn ?? "") : null;
  // In the order the results came out, one still to come after them all.
  const at = (s: Session) => published.get(s.id) ?? Infinity;
  const later = (a: Session, b: Session) => at(a) > at(b) || (at(a) === at(b) && a.createdAt > b.createdAt);
  const last = new Map<SittingKey, Event>();
  for (const e of events) {
    if (before !== null && (term.get(e.session.termId)?.startsOn ?? "") >= before) continue;
    const had = last.get(sittingKey(e));
    if (!had || later(e.session, had.session)) last.set(sittingKey(e), e);
  }
  const standing = [...last.values()].flatMap((e) => (e.bar ? [{ ...e, bar: e.bar }] : []));
  const read = opts.client ? [] : standing.map((e) => ({ studentMembershipId: e.studentMembershipId, courseId: e.courseId, termId: e.session.termId, startsOn: term.get(e.session.termId)?.startsOn ?? "" }));
  const [condoned, attended] = await Promise.all([condonedSince(schoolId, read), attendedSince(schoolId, read, before)]);
  for (const e of standing) out.set(sittingKey(e), { sessionId: e.session.id, termId: e.session.termId, termName: term.get(e.session.termId)?.name ?? "—", ...e.bar, lifted: condoned.has(`${sittingKey(e)}|${e.session.termId}`) || attended.has(sittingKey(e)) });
  return out;
}

/** Those whose shortage of that term a condonation covers now, by the register's own reading of it (attendanceRows): the department's floor and the council's rule hold here too. */
async function condonedSince(schoolId: string, bars: readonly (Sitting & { termId: string })[]): Promise<Set<string>> {
  if (bars.length === 0) return new Set();
  const granted = await db.attendanceCondonation.findMany({ where: { schoolId, termId: { in: [...new Set(bars.map((b) => b.termId))] }, studentMembershipId: { in: [...new Set(bars.map((b) => b.studentMembershipId))] }, status: { in: ["HOD_APPROVED", "PRINCIPAL_APPROVED"] } }, select: { termId: true, studentMembershipId: true } });
  const out = new Set<string>();
  for (const termId of new Set(granted.map((g) => g.termId))) {
    const rows = await attendanceRows(schoolId, termId, { studentMembershipIds: [...new Set(granted.filter((g) => g.termId === termId).map((g) => g.studentMembershipId))] });
    for (const r of rows) if (r.condoned) out.add(`${sittingKey(r)}|${termId}`);
  }
  return out;
}

/**
 * Those who attended the classes again in a later term and stood at the limit when it ended, whether or not they then
 * sent that examination's form: nobody is asked for the same classes a third time. Without one lecture marked, nothing
 * says that they did.
 */
async function attendedSince(schoolId: string, bars: readonly (Sitting & { startsOn: string })[], before: string | null): Promise<Set<SittingKey>> {
  const out = new Set<SittingKey>();
  if (bars.length === 0) return out;
  const since = new Map(bars.map((b) => [sittingKey(b), b.startsOn]));
  const [school, regs] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } }),
    db.courseRegistration.findMany({ where: { schoolId, status: "REGISTERED", studentMembershipId: { in: [...new Set(bars.map((b) => b.studentMembershipId))] }, offering: { courseId: { in: [...new Set(bars.map((b) => b.courseId))] } } }, select: { studentMembershipId: true, offeringId: true, termId: true, offering: { select: { courseId: true } }, term: { select: { startsOn: true, endsOn: true } } } }),
  ]);
  const today = todayKey(school.timezone);
  const later = regs.filter((r) => {
    const from = since.get(sittingKey({ studentMembershipId: r.studentMembershipId, courseId: r.offering.courseId }));
    return from !== undefined && r.term.startsOn > from && r.term.endsOn < today && (before === null || r.term.startsOn < before);
  });
  for (const termId of new Set(later.map((r) => r.termId))) {
    const mine = later.filter((r) => r.termId === termId);
    const rows = await attendanceRows(schoolId, termId, { studentMembershipIds: [...new Set(mine.map((r) => r.studentMembershipId))], offeringIds: [...new Set(mine.map((r) => r.offeringId))] });
    for (const r of rows) if (r.percent !== null && r.eligible && since.has(sittingKey(r))) out.add(sittingKey(r));
  }
  return out;
}

type Class = { studentMembershipId: string; courseId: string; termId: string; course: { schemeId: string; semester: number } };
/**
 * Which of these registrations are of a class attended again with another batch: barred in an earlier term, and not a
 * course of the student's own semester (one who repeats the semester attends it as any of that semester does).
 */
export async function attendedAgain<T extends Class>(schoolId: string, regs: readonly T[], client?: typeof db): Promise<T[]> {
  if (regs.length === 0) return [];
  const seats = new Map((await (client ?? db).studentProgramme.findMany({ where: { schoolId, studentMembershipId: { in: [...new Set(regs.map((r) => r.studentMembershipId))] } }, select: { studentMembershipId: true, schemeId: true, semester: true } })).map((s) => [s.studentMembershipId, s]));
  const others = regs.filter((r) => {
    const seat = seats.get(r.studentMembershipId);
    return !seat || seat.schemeId !== r.course.schemeId || seat.semester !== r.course.semester;
  });
  const out: T[] = [];
  for (const termId of new Set(others.map((r) => r.termId))) {
    const mine = others.filter((r) => r.termId === termId);
    const bars = await barsStanding(schoolId, mine, { beforeTerm: termId, client });
    out.push(...mine.filter((r) => bars.has(sittingKey(r))));
  }
  return out;
}

/**
 * Of a term's papers, those of a class attended again by somebody who had gone on to a later semester by then. Such a
 * paper is no paper of the student's own year, and no figure of a year of study takes them by it.
 */
export async function fromAnEarlierSemester(schoolId: string, termId: string, papers: readonly (Sitting & { semester: number })[]): Promise<Set<SittingKey>> {
  // The bar alone is asked for, so what may have lifted it since is not read.
  const bars = await barsStanding(schoolId, papers, { beforeTerm: termId, client: db });
  if (bars.size === 0) return new Set();
  const theirs = papers.filter((p) => bars.has(sittingKey(p)));
  const term = await db.academicTerm.findUniqueOrThrow({ where: { id: termId }, select: { startsOn: true } });
  const regs = await db.courseRegistration.findMany({ where: { schoolId, status: "REGISTERED", studentMembershipId: { in: [...new Set(theirs.map((p) => p.studentMembershipId))] }, term: { startsOn: { lte: term.startsOn } } }, select: { studentMembershipId: true, offering: { select: { course: { select: { semester: true } } } } } });
  const reached = new Map<string, number>();
  for (const r of regs) reached.set(r.studentMembershipId, Math.max(reached.get(r.studentMembershipId) ?? 0, r.offering.course.semester));
  return new Set(theirs.filter((p) => (reached.get(p.studentMembershipId) ?? 0) > p.semester).map(sittingKey));
}

/**
 * The college marks a session is worked out from, without those of a class before the bar: a student who attends a
 * subject again this term is judged by the marks of that class alone, and until it has locked them there are none.
 */
export async function withoutEarlierClass<L extends { termId: string }>(schoolId: string, termId: string, locks: Map<string, L>): Promise<Map<string, L>> {
  if (![...locks.values()].some((l) => l.termId !== termId)) return locks;
  const terms = await db.academicTerm.findMany({ where: { schoolId }, select: { id: true, startsOn: true } });
  const now = terms.find((x) => x.id === termId)?.startsOn ?? "";
  const before = new Set(terms.filter((x) => x.startsOn < now).map((x) => x.id));
  const earlier = new Set([...locks].filter(([, lock]) => before.has(lock.termId)).map(([key]) => key));
  if (earlier.size === 0) return locks;
  const regs = (await db.courseRegistration.findMany({ where: { schoolId, termId, status: "REGISTERED", student: EVER_SHORT }, select: { studentMembershipId: true, offering: { select: { courseId: true } } } }))
    .map((r) => ({ studentMembershipId: r.studentMembershipId, courseId: r.offering.courseId }))
    .filter((r) => earlier.has(sittingKey(r)));
  const bars = await barsStanding(schoolId, regs, { beforeTerm: termId });
  return bars.size === 0 ? locks : new Map([...locks].filter(([key]) => !bars.has(key as SittingKey)));
}
