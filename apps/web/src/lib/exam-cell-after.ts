import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { besideDegree, REVALUATION_WINDOW_DAYS, type BacklogRow, type ConvocationBuilt, type CreditPushRow, type ExamActionResult, type ExamAfter, type ExamConduct, type ExamDocumentCheck, type ExamDocumentRow, type ExamDuties, type MyExams, type StudentCreditHeads, papersToRevalue, partsGivenBy, type CourseResultView, type MarksPlan, type ResultPart, type RevaluationRow } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { assertGuardianAccess } from "./tenancy";
import { parentMaySee } from "./student-consent";
import { assertModuleOn, isAutonomous } from "./modules";
import { audit } from "./audit";
import { notify } from "./notify";
import { addDaysToKey, dateKeyInZone, isDateKey, isoToDisplayDate, todayKey } from "./dates";
import { currentAcademicYear } from "./academic-year";
import { raiseOnceOn } from "./college-fees";
import { translator } from "./i18n/dictionary";
import { LOCALES, normaliseLocale } from "./i18n/locales";
import { readJson, readJsonArray, writeJson } from "./json";
import { getT } from "./i18n/server";
import { RuleRefusal } from "./rule-refusal";
import { open as openSealed, seal, sealingAvailable } from "./secret-box";
import { pngFrom, SIGNATURE_LIMIT } from "./signatures";
import { forSchool } from "./tenant-context";
import { schoolZone } from "./school-zone";
import { currentTerm, readPassingRules } from "./academics";
import { creditsUnderHeads, headsShort, headsShortWords, type HeadShort } from "./academics-credits";
import { pointsForPaper } from "./activity-points";
import { earnedByTrack, trackCoursesOf, tracksOf, trackView } from "./track-credits";
import { internshipCredits } from "./placement-internships";
import { EXAM_CODE_SHAPE, examDocumentByCode, noDegreeOn } from "./exam-document-check";
import type { ActiveContext } from "./session";
import { assertAutonomous, barredCourses, cellOf, chargeLess, chargesOf, chargesView, formCourses, paperMarksOf, papersToSit, sessionOf, standingCharges, statusAtLeast, type FormCourse } from "./exam-cell";
import { assertHallReader, MARKED_SEAT } from "./exam-hall";
import { correctionsToCome } from "./internal-corrections";
import { draftsOvertaken, examPart, graceCarry, namedCourses, newVersion, oldPaperCreditsTenths, ownSchemesOf, resultsByMarks, sgpaCourses, termResultView, type ResultByMarks } from "./exam-cell-marks";
import { sessionsFirstPublished } from "./exam-first-published";
import { courseStandings, coursesOf, passedIn, seatsOf, studentIdsOf, termNames, type CourseFacts } from "./exam-cell-academics";
import { myAttendAgain, oldPapersOf, type OldPaper } from "./exam-old-papers";
import { readMissed } from "./attendance-bars";
import { missedIn } from "./exam-missed-papers";
import { myHeldResults } from "./exam-withheld";
import { carriedParts, sittingKey } from "./marks-carry";
import { finishedByCourses, MARKS_PLAN_OPEN, marksByPart, percentOfMarks, readPartMarks, readResultParts, type CarriedMark, type MarksByPart, type SittingKey } from "./marks-plan";
import { cgpaHundredths, checkCode, classFor, countingRows, formFee, NOT_SENT, sgpaHundredths, sgpaNumber, tenths, termStatusOf, toMilli } from "./exam-cell-rules";

/**
 * THE EXAM CELL AFTER A RESULT, THE AUTONOMOUS COLLEGE'S CONDUCT, AND THE
 * STUDENT'S OWN (module EXAMS, 4 October 2026): revaluation and photocopy
 * with their fees; backlogs registered into a session within the limit;
 * grade cards, transcripts and (autonomous) degree certificates numbered
 * under a lock with the controller's signature and a public check; credits
 * for the Academic Bank; the convocation; question papers in a sealed store;
 * printing lists; central assessment; a faculty member's duties; and what a
 * student — or a consented guardian — reads of it all.
 */

type Tx = typeof db;
const DOC_PREFIX = { GRADE_CARD: "GC", TRANSCRIPT: "TR", DEGREE: "DC" } as const;
const SETTER_ROLES = ["FACULTY", "HOD"] as const;

/* -------------------------------------------------------------------------- */
/* Shared reads                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Where a CHANGED revaluation stands on its way to the result (A3-journeys-11): the new mark reaches
 * the result only through a run, so RUN_DUE until a run of its session is computed after the decision, and again
 * once a later mark has overtaken that draft; PUBLISH_DUE until one is published after it, and null once one is (or for any other outcome).
 * Derived on read from the session's runs; nothing is stored.
 */
async function correctionOf(rows: readonly { sessionId: string; outcome: string | null; decidedAt: Date | null }[]): Promise<(r: { sessionId: string; outcome: string | null; decidedAt: Date | null }) => "RUN_DUE" | "PUBLISH_DUE" | null> {
  const changed = rows.filter((r) => r.outcome === "CHANGED" && r.decidedAt);
  const runs = changed.length ? await db.resultRun.findMany({ where: { sessionId: { in: [...new Set(changed.map((r) => r.sessionId))] } }, select: { id: true, schoolId: true, sessionId: true, status: true, computedAt: true, publishedAt: true } }) : [];
  const drafts = runs.filter((x) => x.status === "DRAFT");
  const overtaken = await draftsOvertaken(db, drafts);
  return (r) => {
    if (r.outcome !== "CHANGED" || !r.decidedAt) return null;
    const after = (d: Date | null) => d !== null && d.getTime() > r.decidedAt!.getTime();
    const mine = runs.filter((x) => x.sessionId === r.sessionId);
    if (mine.some((x) => after(x.publishedAt))) return null;
    return drafts.some((x) => x.sessionId === r.sessionId && after(x.computedAt) && !overtaken.has(x.sessionId)) ? "PUBLISH_DUE" : "RUN_DUE";
  };
}

type StoredMark = { internalMilli: number | null; externalMilli: number | null; absent: boolean; matched: boolean; graceMilli: number; partsJson: string | null };
/** A version's marks by the parts of the course's table. */
const marksOfVersion = (plan: MarksPlan, m: StoredMark | undefined, carried?: Readonly<Record<string, CarriedMark>>): MarksByPart => marksByPart(plan, { row: m ? { ...m, parts: readPartMarks(m.partsJson) } : null, lock: null, carried });
const writtenOf = (plan: MarksPlan) => partsGivenBy(plan, "EXAMINATION").filter((p) => p.kind === "WRITTEN");

/**
 * THE PAPERS OF EACH REVALUATION at a course with its own table, by the revaluation's id: while it is asked, the written
 * papers sat in the session with the mark that stands; once it changed marks, the papers it changed, before and after.
 * Read from the mark's versions, where both marks are; the row itself keeps only the two sums.
 */
async function revaluedPapers(schoolId: string, rows: readonly { id: string; sessionId: string; courseId: string; studentMembershipId: string; kind: string; status: string; outcome: string | null }[], courses: ReadonlyMap<string, CourseFacts>): Promise<Map<string, NonNullable<RevaluationRow["papers"]>>> {
  const mine = rows.filter((r) => r.kind === "REVAL" && (r.status === "ASKED" || r.outcome === "CHANGED") && courses.get(r.courseId)?.plan);
  if (mine.length === 0) return new Map();
  const ids = (of: (r: (typeof mine)[number]) => string) => [...new Set(mine.map(of))];
  const versions = await db.examMark.findMany({
    where: { schoolId, sessionId: { in: ids((r) => r.sessionId) }, courseId: { in: ids((r) => r.courseId) }, studentMembershipId: { in: ids((r) => r.studentMembershipId) } },
    orderBy: { version: "asc" },
    select: { sessionId: true, courseId: true, studentMembershipId: true, version: true, source: true, internalMilli: true, externalMilli: true, absent: true, matched: true, graceMilli: true, partsJson: true },
  });
  const byMark = new Map<string, typeof versions>();
  const at = (m: { sessionId: string; courseId: string; studentMembershipId: string }) => `${m.sessionId}|${sittingKey(m)}`;
  for (const v of versions) byMark.set(at(v), [...(byMark.get(at(v)) ?? []), v]);
  const open = mine.filter((r) => r.status === "ASKED");
  const carried = new Map(await Promise.all([...new Set(open.map((r) => r.sessionId))].map(async (id) => [id, await carriedParts(schoolId, id, open.filter((r) => r.sessionId === id))] as const)));
  return new Map(
    mine.map((r) => {
      const plan = courses.get(r.courseId)!.plan!;
      const all = byMark.get(at(r)) ?? [];
      const paper = (p: ReturnType<typeof writtenOf>[number], milli: number | null, newMilli: number | null) => ({ partKey: p.key, name: p.name, maxMilli: p.max * 1000, milli, newMilli });
      if (r.status === "ASKED") {
        const now = marksOfVersion(plan, all.at(-1), carried.get(r.sessionId)?.get(sittingKey(r))?.carried);
        return [r.id, writtenOf(plan).flatMap((p) => (now[p.key]!.milli === null || now[p.key]!.carriedFrom ? [] : [paper(p, now[p.key]!.milli, null)]))];
      }
      const made = all.findIndex((v) => v.source === "REVALUATION");
      if (made < 1) return [r.id, []];
      const [before, after] = [marksOfVersion(plan, all[made - 1]), marksOfVersion(plan, all[made])];
      return [r.id, writtenOf(plan).flatMap((p) => (before[p.key]!.milli === after[p.key]!.milli ? [] : [paper(p, before[p.key]!.milli, after[p.key]!.milli)]))];
    }),
  );
}

async function revaluationRows(where: { schoolId: string; studentMembershipId?: string; sessionId?: string; status?: string | { not: string } }, take: number | null = 300, byPaper = false): Promise<RevaluationRow[]> {
  const rows = await db.revaluation.findMany({ where, orderBy: { createdAt: "desc" }, take: take ?? undefined, include: { session: { select: { name: true, schoolId: true } }, student: { select: { user: { select: { name: true } } } } } });
  if (rows.length === 0) return [];
  const courses = await coursesOf(rows[0]!.session.schoolId, rows.map((r) => r.courseId));
  const demands = rows.map((r) => r.feeDemandId).filter((x): x is string => Boolean(x));
  const [status, correction, papers] = await Promise.all([
    demands.length ? db.feeDemand.findMany({ where: { id: { in: demands } }, select: { id: true, status: true } }).then((ds) => new Map(ds.map((d) => [d.id, d.status]))) : Promise.resolve(new Map<string, string>()),
    correctionOf(rows),
    byPaper ? revaluedPapers(rows[0]!.schoolId, rows, courses) : new Map<string, never>(),
  ]);
  return rows.map((r) => ({
    id: r.id,
    sessionId: r.sessionId,
    sessionName: r.session.name,
    courseId: r.courseId,
    courseCode: courses.get(r.courseId)?.code ?? "—",
    studentMembershipId: r.studentMembershipId,
    studentName: r.student.user.name,
    kind: r.kind as RevaluationRow["kind"],
    feePaise: r.feePaise,
    demandStatus: r.feeDemandId ? (status.get(r.feeDemandId) ?? null) : null,
    status: r.status as RevaluationRow["status"],
    outcome: (r.outcome as RevaluationRow["outcome"]) ?? null,
    oldExternalMilli: r.oldExternalMilli,
    newExternalMilli: r.newExternalMilli,
    askedAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
    correction: correction(r),
    ...(papers.has(r.id) ? { papers: papers.get(r.id)! } : {}),
  }));
}

/**
 * The results page's notice (A3-journeys-11): how many CHANGED revaluations of one session wait for a
 * corrected run to be computed, and how many for the computed one to be published.
 */
export async function correctionsDue(ctx: ActiveContext, sessionId: string): Promise<{ runDue: number; publishDue: number }> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  // Every changed mark of the session, read for this count alone: the lists stop at their newest 300.
  const rows = await db.revaluation.findMany({ where: { schoolId: cell.schoolId, sessionId: s.id, outcome: "CHANGED" }, select: { sessionId: true, outcome: true, decidedAt: true } });
  const correction = await correctionOf(rows);
  const states = rows.map(correction);
  return { runDue: states.filter((x) => x === "RUN_DUE").length, publishDue: states.filter((x) => x === "PUBLISH_DUE").length };
}

/** `why`: with the reason a paper was missed, which is the student's and the exam cell's to read, whichever it is. */
async function backlogRows(schoolId: string, where: { studentMembershipId?: string }, today: string, why = true): Promise<BacklogRow[]> {
  const rows = await db.backlog.findMany({ where: { schoolId, ...where }, orderBy: [{ status: "desc" }, { firstFailedAt: "asc" }], ...(where.studentMembershipId ? {} : { take: 300 }), include: { student: { select: { user: { select: { name: true } } } } } });
  const [courses, old] = await Promise.all([coursesOf(schoolId, rows.map((r) => r.courseId)), oldPapersOf(schoolId, rows, today)]);
  // A student registered on the course again has it on the form as one of the term's own papers, and is not told that there is none to sit.
  const waiting = rows.filter((r) => r.status === "OPEN" && old.get(sittingKey(r))!.waits);
  const forms = waiting.length ? await db.examForm.findMany({ where: { schoolId, studentMembershipId: { in: [...new Set(waiting.map((r) => r.studentMembershipId))] }, session: { status: { notIn: ["PUBLISHED", "CLOSED"] } } }, select: { studentMembershipId: true, coursesJson: true } }) : [];
  const again = new Set(forms.flatMap((f) => papersToSit(f.coursesJson).filter((c) => c.kind === "REGULAR").map((c) => sittingKey({ studentMembershipId: f.studentMembershipId, courseId: c.courseId }))));
  // The examination the student was last not entered for it in.
  const missed = new Map(rows.flatMap((r) => (r.status === "OPEN" ? readMissed(r.missedJson).slice(-1) : []).map((m) => [r.id, m] as const)));
  const sessions = missed.size > 0 ? new Map((await db.examSession.findMany({ where: { schoolId, id: { in: [...new Set([...missed.values()].map((m) => m.sessionId))] } }, select: { id: true, name: true } })).map((s) => [s.id, s.name])) : new Map<string, string>();
  return rows.map((r) => ({ r, at: old.get(sittingKey(r))!, m: missed.get(r.id) })).map(({ r, at, m }) => ({
    id: r.id,
    studentMembershipId: r.studentMembershipId,
    studentName: r.student.user.name,
    courseId: r.courseId,
    courseCode: courses.get(r.courseId)?.code ?? "—",
    courseName: courses.get(r.courseId)?.name ?? "—",
    // Past the limit reads as LAPSED; the row itself is written only by a publication.
    status: r.status === "OPEN" && at.lapsed ? "LAPSED" : (r.status as BacklogRow["status"]),
    attempts: r.attempts,
    firstFailedAt: r.firstFailedAt.toISOString(),
    lastDay: at.lastDay,
    clearedAt: r.clearedAt?.toISOString() ?? null,
    ...(r.status === "OPEN" && at.waits && !again.has(sittingKey(r)) ? { waitsForMarks: true } : {}),
    ...(m && sessions.has(m.sessionId) ? { missed: { sessionName: sessions.get(m.sessionId)!, ...(why ? { reason: m.reason } : {}) } } : {}),
  }));
}

async function creditRows(schoolId: string, where: { studentMembershipId?: string }): Promise<CreditPushRow[]> {
  const rows = await db.creditPush.findMany({ where: { schoolId, ...where }, orderBy: { createdAt: "desc" }, take: 300, include: { student: { select: { user: { select: { name: true } } } } } });
  const terms = await termNames(schoolId, rows.map((r) => r.termId));
  return rows.map((r) => ({ id: r.id, studentMembershipId: r.studentMembershipId, studentName: r.student.user.name, termId: r.termId, termName: terms.get(r.termId) ?? "—", credits: tenths(r.creditsTenths), apaarId: r.apaarId, abcRef: r.abcRef, status: r.status as CreditPushRow["status"], pushedAt: r.pushedAt?.toISOString() ?? null }));
}

const docRow = (d: { id: string; kind: string; serial: string; code: string; studentMembershipId: string; studentName: string; issuedAt: Date; revokedAt: Date | null; dataJson: string }): ExamDocumentRow => ({ id: d.id, kind: d.kind as ExamDocumentRow["kind"], serial: d.serial, code: d.code, studentMembershipId: d.studentMembershipId, studentName: d.studentName, issuedAt: d.issuedAt.toISOString(), revokedAt: d.revokedAt?.toISOString() ?? null, ...(noDegreeOn(d) ? { noDegree: true as const } : {}) });

/**
 * Every published result of one student: the PUBLISHED run of each session, its term row and course rows, in the order
 * the sessions' results first came out. `ownAt`: the day the student's own first did, later where it was held back.
 * `missed`: by session, the papers of it the student was not entered for. A term with one is not passed and has no
 * class, also where its result came out before they were opened and its stored row says otherwise.
 */
async function publishedResultsOf(schoolId: string, studentMembershipId: string) {
  const found = await db.termResult.findMany({ where: { schoolId, studentMembershipId, run: { status: "PUBLISHED" } }, include: { run: { select: { id: true, publishedAt: true, session: { select: { id: true, name: true, termId: true, kind: true } } } } }, orderBy: { run: { publishedAt: "asc" } } });
  const first = await sessionsFirstPublished(found.map((t) => t.run.session.id));
  const firstAt = (t: (typeof found)[number]) => first.get(t.run.session.id) ?? t.run.publishedAt?.getTime() ?? 0;
  const inOrder = [...found].sort((a, b) => firstAt(a) - firstAt(b));
  const sessionIds = inOrder.map((t) => t.run.session.id);
  const [papers, own] = await Promise.all([
    missedIn(schoolId, sessionIds, [studentMembershipId]),
    sessionIds.length ? db.resultRun.groupBy({ by: ["sessionId"], where: { sessionId: { in: sessionIds }, publishedAt: { not: null }, terms: { some: { studentMembershipId } } }, _min: { publishedAt: true } }) : [],
  ]);
  const ownFirst = new Map(own.map((r) => [r.sessionId, r._min.publishedAt?.getTime()]));
  const ownAt = (t: (typeof found)[number]) => ownFirst.get(t.run.session.id) ?? firstAt(t);
  const missed = new Map(sessionIds.map((id) => [id, papers.filter((p) => p.sessionId === id).map((p) => p.courseId)]));
  const said = inOrder.some((t) => t.status === "PASS" && missed.get(t.run.session.id)!.length > 0);
  const atktLimit = said ? ((await ownSchemesOf(schoolId, [studentMembershipId])).get(studentMembershipId)?.rules.atktLimit ?? 0) : 0;
  const terms = inOrder.map((t) => (t.status === "PASS" && missed.get(t.run.session.id)!.length > 0 ? { ...t, status: termStatusOf(missed.get(t.run.session.id)!.length, atktLimit), cls: null } : t));
  const rows = terms.length ? await db.courseResult.findMany({ where: { studentMembershipId, runId: { in: terms.map((t) => t.runId) } } }) : [];
  return { terms, rows, firstAt, ownAt, missed };
}

/**
 * The CGPA and credits of one student from every published result: each course at its latest result that counts (`latest`, countingRows),
 * sessions in the order their results first came out. The average and the credits are of every course; `tracks` are those taken for a
 * minor, honours or research year (track-credits.ts), of which the degree's own check leaves out: `lastAt`, when the last result of the
 * ordinary degree came out for this student, and `openBacklogs`, its papers still to pass, are without them.
 */
async function cgpaOf(schoolId: string, studentMembershipId: string) {
  const [{ terms, rows, firstAt, ownAt, missed }, backlogs, byStudent] = await Promise.all([publishedResultsOf(schoolId, studentMembershipId), db.backlog.findMany({ where: { schoolId, studentMembershipId, status: { not: "CLEARED" } }, select: { courseId: true, status: true } }), trackCoursesOf(schoolId, [studentMembershipId])]);
  const tracks = byStudent.get(studentMembershipId)!;
  const at = new Map(terms.map((t) => [t.runId, firstAt(t)]));
  const withAt = countingRows(rows.map((r) => ({ courseId: r.courseId, creditsTenths: r.creditsTenths, pointsTenths: r.pointsTenths, at: at.get(r.runId) ?? 0, passed: r.status === "PASS", row: r })), new Set(backlogs.map((b) => b.courseId)));
  const latest = new Map<string, (typeof withAt)[number]>();
  for (const r of withAt) if (!latest.has(r.courseId) || latest.get(r.courseId)!.at <= r.at) latest.set(r.courseId, r);
  const came = new Map(terms.map((t) => [t.runId, ownAt(t)]));
  const lastOf = (list: (typeof withAt)[number][]) => (list.length ? Math.max(...list.map((r) => came.get(r.row.runId) ?? r.at)) : null);
  return { cgpa: cgpaHundredths(withAt), creditsEarnedTenths: [...latest.values()].filter((r) => r.passed).reduce((a, r) => a + r.creditsTenths, 0), terms, rows, latest: new Map([...latest].map(([id, r]) => [id, r.row])), at, ownAt, missed, tracks, openBacklogs: backlogs.filter((b) => b.status === "OPEN" && !tracks.beside.has(b.courseId)).length, lastAt: lastOf([...latest.values()].filter((r) => !tracks.beside.has(r.courseId))) ?? lastOf([...latest.values()]) };
}

/**
 * WHETHER A STUDENT HAS FINISHED THE PROGRAMME (TA-068): the credits earned in published results (cgpaOf's, each
 * course once) and every CREDITED internship's credits (the ones publishRun's credit push carries to the Academic
 * Bank, which a B.Tech's total under the AICTE scheme counts) reach the total their scheme sets. A degree certificate
 * and the convocation list read it beside "no open backlog", which a first-year student with one clean term also
 * met. No seat, no scheme to read: not finished. A scheme that finishes by its courses counts them and no credit
 * (`courses`, else null): every core course of it and every other course the student is registered for, passed.
 * Where the scheme asks least credits by head (ACAD-03), each is reached too: `heads` are those that are not.
 * A course taken for a minor or honours counts to neither, passed or not; `held` has its credits too.
 */
async function programmeFinished(schoolId: string, studentMembershipId: string, standing: Awaited<ReturnType<typeof cgpaOf>>): Promise<{ done: boolean; earned: number; needed: number | null; internships: number; courses: { passed: number; needed: number } | null; heads: HeadShort[]; held: number }> {
  const [seat, internships] = await Promise.all([db.studentProgramme.findFirst({ where: { schoolId, studentMembershipId }, select: { schemeId: true, scheme: { select: { passingRules: true } } } }), internshipCredits(studentMembershipId)]);
  const rules = seat ? readPassingRules(seat.scheme.passingRules) : null;
  const needed = rules?.totalCredits ?? null;
  const internshipTenths = internships.reduce((a, r) => a + r.credits * 10, 0);
  const besideTenths = passedCredits(standing).filter((r) => standing.tracks.beside.has(r.courseId)).reduce((a, r) => a + r.tenths, 0);
  const totalTenths = standing.creditsEarnedTenths - besideTenths + internshipTenths;
  const credits = { earned: tenths(totalTenths), needed, internships: tenths(internshipTenths), held: tenths(totalTenths + besideTenths) };
  if (!seat || rules?.finishBy !== "COURSES") {
    const heads = seat && rules?.headMinimums ? headsShort(await creditsUnderHeads(schoolId, studentMembershipId, { id: seat.schemeId, least: rules.headMinimums.heads }, degreeCredits(standing), internshipTenths)) : [];
    return { done: needed !== null && totalTenths >= needed * 10 && heads.length === 0, ...credits, courses: null, heads };
  }
  const [core, chosen, standings] = await Promise.all([
    db.course.findMany({ where: { schoolId, schemeId: seat.schemeId, kind: "CORE" }, select: { id: true, code: true } }),
    db.courseRegistration.findMany({ where: { schoolId, studentMembershipId, status: "REGISTERED", kind: { not: "CORE" } }, select: { offering: { select: { courseId: true } } } }),
    courseStandings(schoolId, [studentMembershipId]),
  ]);
  // A core course passed under its code in the scheme the student came from is not asked again at registration, so it is passed here too.
  const byCode = core.filter((k) => passedIn(standings.get(studentMembershipId), k) !== null).map((k) => k.id);
  const { done, ...courses } = finishedByCourses({ core: core.map((c) => c.id), electives: chosen.map((r) => r.offering.courseId).filter((id) => !standing.tracks.beside.has(id)), passed: new Set([...byCode, ...[...standing.latest.values()].filter((r) => r.status === "PASS").map((r) => r.courseId)]), openBacklogs: standing.openBacklogs });
  return { done, ...credits, courses, heads: [] };
}
/** The courses passed, each once at the result that counts, with its credits. */
const passedCredits = (standing: Awaited<ReturnType<typeof cgpaOf>>) => [...standing.latest.values()].filter((r) => r.status === "PASS").map((r) => ({ courseId: r.courseId, tenths: r.creditsTenths }));
/** Those of them that count to the ordinary degree. */
const degreeCredits = (standing: Awaited<ReturnType<typeof cgpaOf>>) => passedCredits(standing).filter((r) => !standing.tracks.beside.has(r.courseId));

/** What a student has earned for each of their tracks, in tenths. */
export async function trackCredits(schoolId: string, studentMembershipId: string): Promise<Map<string, number>> {
  const standing = await cgpaOf(schoolId, studentMembershipId);
  return earnedByTrack(passedCredits(standing), standing.tracks.of);
}

/** How a student did over the first `last` semesters by the results kept here: how many of them have a course of the student's own programme with a result, and the average in per cent, of the marks where the scheme classes by them and else ten times the grade average, as the research year's 7.5 is its 75. */
export async function averageOfSemesters(schoolId: string, studentMembershipId: string, last: number): Promise<{ semesters: number; percent: number | null }> {
  const standing = await cgpaOf(schoolId, studentMembershipId);
  const [seat, courses] = await Promise.all([
    db.studentProgramme.findFirst({ where: { schoolId, studentMembershipId }, select: { programmeId: true } }),
    db.course.findMany({ where: { schoolId, id: { in: [...standing.latest.keys()] } }, select: { id: true, semester: true, scheme: { select: { programmeId: true } } } }),
  ]);
  const semesterOf = new Map(courses.map((k) => [k.id, k.semester]));
  // An elective of another programme stands in that one's semester, which is none of this student's.
  const own = new Set(courses.filter((k) => k.scheme.programmeId === seat?.programmeId).map((k) => k.id));
  const rows = [...standing.latest.values()].filter((r) => (semesterOf.get(r.courseId) ?? Infinity) <= last);
  const byMarks = (await rulesFor(schoolId, studentMembershipId, standing))?.classBy === "PERCENT";
  const milli = byMarks ? percentOfMarks(rows) : null;
  const cgpa = byMarks ? null : cgpaHundredths(rows.map((r) => ({ courseId: r.courseId, creditsTenths: r.creditsTenths, pointsTenths: r.pointsTenths, at: 0 })));
  return { semesters: new Set(rows.filter((r) => own.has(r.courseId)).map((r) => semesterOf.get(r.courseId))).size, percent: milli !== null ? milli / 1000 : cgpa !== null ? cgpa / 10 : null };
}

/** The courses a student has passed by the published results kept here, and the credits earned with them: registration asks both. */
export async function passedSoFar(schoolId: string, studentMembershipId: string): Promise<{ courseIds: Set<string>; earnedTenths: number }> {
  const [standing, internships] = await Promise.all([cgpaOf(schoolId, studentMembershipId), internshipCredits(studentMembershipId)]);
  return { courseIds: new Set(passedCredits(standing).map((r) => r.courseId)), earnedTenths: standing.creditsEarnedTenths + internships.reduce((a, r) => a + r.credits * 10, 0) };
}

/** What a student has earned under each credit head of their scheme, for their own page; null where the scheme uses none. */
export async function studentCreditHeads(schoolId: string, studentMembershipId: string): Promise<StudentCreditHeads | null> {
  const seat = await db.studentProgramme.findFirst({ where: { schoolId, studentMembershipId }, select: { schemeId: true, scheme: { select: { passingRules: true } } } });
  if (!seat) return null;
  const rules = readPassingRules(seat.scheme.passingRules);
  const [standing, internships] = await Promise.all([cgpaOf(schoolId, studentMembershipId), internshipCredits(studentMembershipId)]);
  // A scheme that finishes by its courses asks no credits.
  const under = await creditsUnderHeads(schoolId, studentMembershipId, { id: seat.schemeId, least: rules.finishBy === "COURSES" ? {} : (rules.headMinimums?.heads ?? {}) }, degreeCredits(standing), internships.reduce((a, r) => a + r.credits * 10, 0));
  return under && { hasResult: standing.terms.length > 0 || internships.length > 0, rows: under.rows, noHeadTenths: under.noHeadTenths };
}

/**
 * THE YEAR A STUDENT PASSED IN: the year the last of the results that count FIRST came out, in the college's zone. Never the
 * present run's day, which one classmate's correction moves for the whole session.
 */
function yearPassed(standing: Awaited<ReturnType<typeof cgpaOf>>, timeZone: string): number | null {
  return standing.lastAt === null ? null : Number(dateKeyInZone(new Date(standing.lastAt), timeZone).slice(0, 4));
}

/** The limits a student is judged by: their own scheme's (`ownSchemesOf`), or a course of theirs where they hold no seat. */
async function rulesFor(schoolId: string, studentMembershipId: string, standing: Awaited<ReturnType<typeof cgpaOf>>) {
  const own = (await ownSchemesOf(schoolId, [studentMembershipId])).get(studentMembershipId);
  const one = own ? undefined : (standing.rows.find((r) => r.kind === "REGULAR") ?? standing.rows[0]);
  return (own ?? (one ? (await coursesOf(schoolId, [one.courseId])).get(one.courseId) : undefined))?.rules ?? null;
}

/**
 * The class of the programme: the CGPA under the bands of the student's scheme. None where the scheme gives its classes
 * by the percentage of marks: the average is not what the college classes by, and its rule for the whole programme is
 * not known here.
 */
const classOfProgramme = (cgpa: number | null, rules: Awaited<ReturnType<typeof rulesFor>>) => (rules?.classBy === "PERCENT" ? null : classFor(cgpa, rules?.classBands ?? []));
async function programmeClass(schoolId: string, studentMembershipId: string, standing: Awaited<ReturnType<typeof cgpaOf>>) {
  return classOfProgramme(standing.cgpa, await rulesFor(schoolId, studentMembershipId, standing));
}

/** What each published term shows by marks, by its run: nothing where the student's scheme goes by the average. */
async function termsByMarks(schoolId: string, studentMembershipId: string, standing: Awaited<ReturnType<typeof cgpaOf>>): Promise<Map<string, ResultByMarks>> {
  const found = await Promise.all(standing.terms.map(async (term) => [term.runId, (await resultsByMarks(schoolId, term.run.session, [{ studentMembershipId, status: term.status }], standing.rows.filter((r) => r.runId === term.runId))).get(studentMembershipId)] as const));
  return new Map(found.flatMap(([runId, by]) => (by ? [[runId, by] as const] : [])));
}

/**
 * WHAT A PAPER SAYING THE PROGRAMME WAS PASSED RESTS ON, by the degree's own two checks: no open backlog, and the
 * programme's credits earned, or its courses passed. The provisional, completion and migration certificates (college-records.ts) print the
 * year and the final result only once `finished`. Bound to the college by the caller.
 */
export async function programmeCompletion(schoolId: string, studentMembershipId: string): Promise<{ finished: boolean; openBacklogs: number; earned: number; needed: number | null; courses: { passed: number; needed: number } | null; heads: HeadShort[]; yearOfPassing: number | null; cls: ReturnType<typeof classFor> }> {
  const [standing, timeZone] = await Promise.all([cgpaOf(schoolId, studentMembershipId), zoneOf(schoolId)]);
  const { openBacklogs } = standing;
  const programme = await programmeFinished(schoolId, studentMembershipId, standing);
  const finished = standing.terms.length > 0 && openBacklogs === 0 && programme.done;
  return { finished, openBacklogs, earned: programme.earned, needed: programme.needed, courses: programme.courses, heads: programme.heads, yearOfPassing: finished ? yearPassed(standing, timeZone) : null, cls: finished ? await programmeClass(schoolId, studentMembershipId, standing) : null };
}

/**
 * THE GRADE CARD OF ONE TERM. A main examination's card holds every paper of it, each at the student's latest result:
 * one failed there and passed in a repeat examination prints the later grade and names that session, and the term's
 * average, credits and standing are worked out again over all of them. The class stays with a term passed outright, as
 * termClass has it for a repeat examination, and so does a distinction in a subject; the percentage is worked out again. A result with no papers of its own (the student sat only old ones) is
 * printed as it stands. A subject `barred` for attendance, or one the student was not entered for, is one of the term's
 * papers: it is on the card once it has been sat, and until then the term is not passed.
 */
function gradeCardTerm(standing: Awaited<ReturnType<typeof cgpaOf>>, term: Awaited<ReturnType<typeof cgpaOf>>["terms"][number], atktLimit: number, barred: readonly string[], byMarks?: ResultByMarks) {
  const sat = standing.rows.filter((r) => r.runId === term.runId);
  const since = barred.flatMap((id) => satSince(standing, term, id) ?? []);
  const now = [...sat.map((r) => (r.kind === "REGULAR" ? { ...(standing.latest.get(r.courseId) ?? r), kind: r.kind } : r)), ...since.map((r) => ({ ...r, kind: "REGULAR" }))];
  if (now.every((r) => r.runId === term.runId)) return { rows: now, sgpaHundredths: term.sgpaHundredths, creditsEarnedTenths: term.creditsEarnedTenths, status: term.status, cls: term.cls, byMarks };
  const over = sgpaCourses(now);
  return { rows: now, sgpaHundredths: sgpaHundredths(over), creditsEarnedTenths: over.filter((r) => r.status === "PASS").reduce((a, r) => a + r.creditsTenths, 0), status: termStatusOf(now.filter((r) => r.status !== "PASS").length + barred.length - since.length, atktLimit), cls: null, byMarks: byMarks && { percentMilli: percentOfMarks(now.filter((r) => r.kind === "REGULAR")), distinctions: [] } };
}

/** The subjects a student was barred from in one session for a shortage of attendance. */
async function barredIn(sessionId: string, studentMembershipId: string): Promise<string[]> {
  const form = await db.examForm.findUnique({ where: { sessionId_studentMembershipId: { sessionId, studentMembershipId } }, select: { coursesJson: true } });
  return barredCourses(form?.coursesJson ?? "[]");
}

/** A term's papers with no result of it: barred on the form for attendance, and those the student was not entered for. */
type Unsat = { barred: string[]; notEntered: string[] };
/** A student's latest result in a paper not sat in this term, where it came out after the term's own: one failed in an earlier examination says nothing of it. */
function satSince(standing: Awaited<ReturnType<typeof cgpaOf>>, term: { runId: string }, courseId: string) {
  const r = standing.latest.get(courseId);
  return r && (standing.at.get(r.runId) ?? 0) > (standing.at.get(term.runId) ?? 0) ? r : undefined;
}
async function unsatIn(standing: Awaited<ReturnType<typeof cgpaOf>>, term: Awaited<ReturnType<typeof cgpaOf>>["terms"][number]): Promise<Unsat> {
  const barred = await barredIn(term.run.session.id, term.studentMembershipId);
  const sat = new Set([...barred, ...standing.rows.filter((r) => r.runId === term.runId).map((r) => r.courseId)]);
  return { barred, notEntered: (standing.missed.get(term.run.session.id) ?? []).filter((id) => !sat.has(id)) };
}

/** The first day a student's result of a session was out, as a date key in the college's zone: one held back comes later than the others', and its days for a revaluation count from then. */
async function firstPublishedKey(sessionId: string, studentMembershipId: string, timeZone: string): Promise<string | null> {
  const first = await db.resultRun.findFirst({ where: { sessionId, publishedAt: { not: null }, terms: { some: { studentMembershipId } } }, orderBy: { publishedAt: "asc" }, select: { publishedAt: true } });
  return first?.publishedAt ? dateKeyInZone(first.publishedAt, timeZone) : null;
}

/**
 * A fee as a demand on the student's ledger: none for a free request (no fee),
 * and a refusal (never a silent null) when there is a fee and it cannot be
 * raised — the session's head gone, or no current academic year — so the student is never told "the fee is on your ledger" for nothing
 * (A3-journeys-10). The year is read ON the transaction: the app's `db` inside
 * a tenant transaction runs on another connection with no tenant set, where
 * row-level security answers nothing, which is how every demand was skipped.
 * `key` is what makes it one demand (raiseOnceOn): asked twice, the paper is charged once.
 */
async function raiseDemand(tx: Tx, schoolId: string, studentMembershipId: string, feeHeadId: string | null, paise: number, charge: { key: string; label: string }, today: string): Promise<string | null> {
  // A session with no fee head raises nothing, by its own setting (schema: "none raises nothing").
  if (paise <= 0 || !feeHeadId) return null;
  const [head, year] = await Promise.all([
    tx.feeHead.findFirst({ where: { id: feeHeadId, schoolId }, select: { id: true, code: true, name: true } }),
    tx.academicYear.findFirst({ where: { schoolId, isCurrent: true }, orderBy: { startDate: "desc" }, select: { id: true } }),
  ]);
  if (!head || !year) throw new RuleRefusal("examCell.refuseFeeNotRaised", 409);
  await raiseOnceOn(tx, schoolId, year.id, studentMembershipId, { ...charge, legacyLabels: [] }, today, head, paise);
  return (await tx.feeDemand.findUniqueOrThrow({ where: { studentMembershipId_raisedKey: { studentMembershipId, raisedKey: charge.key } }, select: { id: true } })).id;
}

async function zoneOf(schoolId: string): Promise<string> {
  return (await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
}

/* -------------------------------------------------------------------------- */
/* The student's own                                                            */
/* -------------------------------------------------------------------------- */

/** Whose exams the reader may see: their own as a STUDENT, or a guardian's child under the RESULTS grant. */
async function whoseExams(ctx: ActiveContext, childId?: string): Promise<{ studentMembershipId: string; schoolId: string; name: string; canAct: boolean; seesAttendance: boolean; seesMoney: boolean }> {
  if (ctx.role === "PARENT") {
    // The first child when none is named, as every family door reads it.
    const child = childId ?? (await db.guardianship.findFirst({ where: { parentUserId: ctx.user.id, status: "ACTIVE", student: { status: "ACTIVE" } }, orderBy: { createdAt: "asc" }, select: { studentMembershipId: true } }))?.studentMembershipId;
    if (!child) throw new AccessError("access.notYourChild", "NOT_FOUND");
    const link = await assertGuardianAccess(ctx.user.id, child, "RESULTS");
    await assertModuleOn(link.student.schoolId, "EXAMS");
    // RESULTS opens the forms; an adult's attendance and what each desk is owed are grants of their own (TA-067).
    const [seesAttendance, seesMoney] = await Promise.all([parentMaySee(child, "ATTENDANCE", ctx.user.id), parentMaySee(child, "MONEY", ctx.user.id)]);
    return { studentMembershipId: child, schoolId: link.student.schoolId, name: link.student.user.preferredName ?? link.student.user.name, canAct: false, seesAttendance, seesMoney };
  }
  if (ctx.role !== "STUDENT" || !ctx.schoolId || !ctx.membershipId) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  return { studentMembershipId: ctx.membershipId, schoolId: ctx.schoolId, name: ctx.user.name, canAct: true, seesAttendance: true, seesMoney: true };
}

/**
 * A student's exams in one read — the web's /student/exams, the phone's
 * screen, and a guardian's /parent/results: the forms (with the fee, the
 * no-dues lines and the backlogs that may still be added), hall tickets and
 * seats, each published result with the window for revaluation, the CGPA,
 * the papers issued, revaluations, backlogs and credits.
 */
export async function myExams(ctx: ActiveContext, childId?: string): Promise<MyExams> {
  const who = await whoseExams(ctx, childId);
  const sid = who.studentMembershipId;
  const timeZone = await zoneOf(who.schoolId);
  const today = todayKey(timeZone);
  const t = await getT();
  const [forms, tickets, seats, docs, openBacklogs, revaluations, backlogs, credits, standing, internships, heldBack, corrected] = await Promise.all([
    db.examForm.findMany({ where: { schoolId: who.schoolId, studentMembershipId: sid }, include: { session: true }, orderBy: { createdAt: "desc" } }),
    db.hallTicket.findMany({ where: { schoolId: who.schoolId, studentMembershipId: sid }, include: { session: { select: { name: true } } }, orderBy: { issuedAt: "desc" } }),
    db.seating.findMany({ where: { schoolId: who.schoolId, studentMembershipId: sid, schedule: { session: { status: { notIn: ["CLOSED"] } } } }, include: { schedule: { select: { courseCode: true, courseName: true, at: true } }, room: { select: { name: true } } }, orderBy: { schedule: { at: "asc" } } }),
    db.examDocument.findMany({ where: { schoolId: who.schoolId, studentMembershipId: sid, revokedAt: null }, orderBy: { issuedAt: "desc" } }),
    db.backlog.findMany({ where: { schoolId: who.schoolId, studentMembershipId: sid, status: "OPEN" }, select: { studentMembershipId: true, courseId: true, firstFailedAt: true } }),
    revaluationRows({ schoolId: who.schoolId, studentMembershipId: sid }),
    backlogRows(who.schoolId, { studentMembershipId: sid }, today, who.canAct),
    creditRows(who.schoolId, { studentMembershipId: sid }),
    cgpaOf(who.schoolId, sid),
    internshipCredits(sid),
    myHeldResults(who.schoolId, sid, who.canAct),
    correctionsToCome(who.schoolId, sid),
  ]);
  const courseIds = [...forms.flatMap((f) => formCourses(f.coursesJson).map((c) => c.courseId)), ...openBacklogs.map((b) => b.courseId), ...standing.rows.map((r) => r.courseId), ...[...standing.missed.values()].flat()];
  // The fee line says open, paid or waived (QA-42), read from the forms' demands as the cell's session page reads them.
  const [courses, charges, owed] = await Promise.all([coursesOf(who.schoolId, courseIds), chargesOf(db, who.schoolId, forms), oldPapersOf(who.schoolId, openBacklogs, today)]);
  const byMarks = await termsByMarks(who.schoolId, sid, standing);
  const name = (await db.membership.findUnique({ where: { id: sid }, select: { studentCode: true, user: { select: { name: true } } } })) ?? { studentCode: null, user: { name: who.name } };
  // That attendance was short is a guardian's to read only under that grant (TA-067).
  const attendAgain = who.seesAttendance && [...owed.values()].some((p) => p.again) ? await myAttendAgain(who.schoolId, today, await currentTerm(who.schoolId, today), sid) : [];
  const results = await Promise.all(
    standing.terms.map(async (term) => {
      const first = await firstPublishedKey(term.run.session.id, sid, timeZone);
      const until = first ? addDaysToKey(first, REVALUATION_WINDOW_DAYS) : null;
      return {
        sessionId: term.run.session.id,
        sessionName: term.run.session.name,
        publishedAt: term.run.publishedAt?.toISOString() ?? null,
        revaluationOpenUntil: until && today <= until ? until : null,
        // That attendance barred a subject is a guardian's to read only under that grant (TA-067).
        result: termResultView(term, standing.rows.filter((r) => r.runId === term.runId), courses, { name: name.user.name, code: name.studentCode }, byMarks.get(term.runId), who.seesAttendance ? barredCourses(forms.find((f) => f.sessionId === term.run.session.id)?.coursesJson ?? "[]") : [], (await unsatIn(standing, term)).notEntered),
        // Read as "under correction", not as the old result beside "Marks changed", until the corrected run is published: after a revaluation, and after a closed internal mark was put right.
        underCorrection: [...new Set([...revaluations.filter((r) => r.correction), ...corrected].filter((r) => r.sessionId === term.run.session.id).map((r) => r.courseId))],
      };
    }),
  );
  return {
    name: who.name,
    timeZone,
    canAct: who.canAct,
    forms: forms.map((f) => {
      const cs = papersToSit(f.coursesJson);
      // A course taken again this term is one of the term's papers here, not an old one to add or leave.
      const ofTerm = new Set(formCourses(f.coursesJson).filter((c) => c.kind === "REGULAR").map((c) => c.courseId));
      const mayChange = NOT_SENT.includes(f.status) && f.session.status === "FORMS";
      // What addBacklog would refuse is not offered: a paper past its last day, or one with nothing to sit.
      const old = mayChange ? openBacklogs.map((b) => ({ ...b, at: owed.get(sittingKey(b))! })).filter((b) => !ofTerm.has(b.courseId) && !b.at.lapsed && !b.at.waits && !b.at.again) : [];
      const snap = readJson<{ courses?: { courseId: string; percent: number | null; threshold: number; condoned: boolean }[]; noDues?: { desk: string; cleared: boolean; owedPaise: number; itemsOut: number }[] }>(f.eligibilityJson, {});
      const short = (snap.courses ?? []).filter((c) => !c.condoned && c.percent !== null && c.percent < c.threshold);
      const open = f.session.status === "FORMS" && (!f.session.formOpensAt || f.session.formOpensAt <= new Date()) && (!f.session.formClosesAt || new Date() <= f.session.formClosesAt);
      return {
        id: f.id,
        sessionId: f.sessionId,
        sessionName: f.session.name,
        status: f.status as MyExams["forms"][number]["status"],
        courses: cs.map((c) => ({ courseId: c.courseId, code: courses.get(c.courseId)?.code ?? "—", name: courses.get(c.courseId)?.name ?? "—", kind: c.kind, ...(c.order ? { order: c.order } : {}) })),
        eligible: f.status === "DRAFT" && short.length === 0 ? true : f.eligible || f.status !== "DRAFT",
        eligibilityNote: short.length && who.seesAttendance ? t("examCell.shortNote", { courses: short.map((c) => `${courses.get(c.courseId)?.code ?? "—"} ${c.percent}%`).join(", ") }) : null,
        // Without MONEY a guardian is told neither the desks' dues nor the form's fee, late fee or whether it is paid (TA-067).
        noDues: (who.seesMoney && f.noDues) || f.status !== "DRAFT",
        noDuesLines: who.seesMoney ? (snap.noDues ?? []) : [],
        feePaise: who.seesMoney ? f.feePaise : 0,
        lateFeePaise: who.seesMoney ? f.lateFeePaise : 0,
        ...chargesView(who.seesMoney ? charges.get(f.id) : []),
        ...(who.seesMoney ? {} : { moneyWithheld: true }),
        opensAt: f.session.formOpensAt?.toISOString() ?? null,
        closesAt: f.session.formClosesAt?.toISOString() ?? null,
        windowOpen: open,
        refusalReason: f.refusalReason,
        backlogsToAdd: old.filter((b) => !cs.some((c) => c.courseId === b.courseId)).map((b) => ({ courseId: b.courseId, code: courses.get(b.courseId)?.code ?? "—", name: courses.get(b.courseId)?.name ?? "—" })),
        // A subject barred says that attendance is short, which a guardian reads only under that grant (TA-067).
        paperMarks: paperMarksOf(f.coursesJson, courses).filter((p) => p.mark !== "BARRED" || who.seesAttendance),
        // The last day of each old paper that may be left or added: a student leaving one must know what is lost by it.
        oldPapers: old.map((b) => ({ courseId: b.courseId, onForm: cs.some((c) => c.courseId === b.courseId), lastDay: b.at.lastDay, mayLapse: b.at.mayLapse })),
      };
    }),
    tickets: tickets.map((x) => ({ id: x.id, number: x.number, sessionName: x.session.name, ...(x.universitySeatNo ? { universitySeatNo: x.universitySeatNo } : {}) })),
    seating: seats.map((x) => ({ courseCode: x.schedule.courseCode, courseName: x.schedule.courseName, at: x.schedule.at.toISOString(), roomName: x.room.name, seatNo: x.seatNo })),
    results: results.reverse(),
    cgpa: sgpaNumber(standing.cgpa),
    // As the grade card's foot prints them: a credited internship's among them.
    creditsEarned: tenths(standing.creditsEarnedTenths) + internships.reduce((a, r) => a + r.credits, 0),
    documents: docs.map(docRow),
    revaluations,
    backlogs,
    credits,
    ...(attendAgain.length > 0 ? { attendAgain } : {}),
    ...(heldBack.length > 0 ? { heldBack } : {}),
  };
}

/**
 * A student asks for a photocopy or a revaluation of a published course, within the window; the fee becomes a demand.
 * Only written papers are revalued: a course whose own table has none sat in this session is refused.
 */
export async function askRevaluation(ctx: ActiveContext, input: { sessionId: string; courseId: string; kind: "PHOTOCOPY" | "REVAL" }): Promise<ExamActionResult> {
  if (ctx.role !== "STUDENT" || !ctx.schoolId || !ctx.membershipId) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  const schoolId = ctx.schoolId;
  const sid = ctx.membershipId;
  const s = await sessionOf({ schoolId }, input.sessionId);
  const result = await db.courseResult.findFirst({ where: { studentMembershipId: sid, courseId: input.courseId, run: { sessionId: s.id, status: "PUBLISHED" } }, select: { id: true, partsJson: true } });
  if (!result) throw new RuleRefusal("examCell.refuseNoResult", 409);
  const timeZone = await zoneOf(schoolId);
  const today = todayKey(timeZone);
  const first = await firstPublishedKey(s.id, sid, timeZone);
  if (!first || today > addDaysToKey(first, REVALUATION_WINDOW_DAYS)) throw new RuleRefusal("examCell.refuseRevalWindow", 409, { days: REVALUATION_WINDOW_DAYS });
  if (await db.revaluation.findUnique({ where: { sessionId_courseId_studentMembershipId_kind: { sessionId: s.id, courseId: input.courseId, studentMembershipId: sid, kind: input.kind } }, select: { id: true } })) throw new RuleRefusal("examCell.refuseRevalAsked", 409);
  const fee = input.kind === "PHOTOCOPY" ? s.photocopyFeePaise : s.revalFeePaise;
  const course = (await coursesOf(schoolId, [input.courseId])).get(input.courseId);
  const own = readResultParts(result.partsJson);
  if (input.kind === "REVAL" && own && papersToRevalue(own.parts).length === 0) throw new RuleRefusal("examCell.refuseRevalNoPaper", 409, { course: course?.code ?? "—" });
  // The demand's name is in the college's language, whoever presses, as every charge raised once has it.
  const t = translator(normaliseLocale((await db.school.findUnique({ where: { id: schoolId }, select: { locale: true } }))?.locale));
  const charge = { key: `${input.kind}:${s.id}:${input.courseId}`, label: t(input.kind === "PHOTOCOPY" ? "examCell.photocopyFeeLabel" : "examCell.revalFeeLabel", { course: course?.code ?? "—", session: s.name }) };
  const { id, demandId } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const demandId = await raiseDemand(tx, schoolId, sid, s.feeHeadId, fee, charge, today);
    return { id: (await tx.revaluation.create({ data: { schoolId, sessionId: s.id, courseId: input.courseId, studentMembershipId: sid, kind: input.kind, feePaise: fee, feeDemandId: demandId }, select: { id: true } })).id, demandId };
  }).catch((error: unknown) => {
    // Two presses at once: the other one asked a moment ago, and its demand is the only one.
    if ((error as { code?: string }).code === "P2002") throw new RuleRefusal("examCell.refuseRevalAsked", 409);
    throw error;
  });
  await audit({ schoolId, actorUserId: ctx.user.id, action: "exam.revaluation.ask", targetType: "Revaluation", targetId: id, meta: { kind: input.kind, courseId: input.courseId } });
  const controllers = await db.membership.findMany({ where: { schoolId, role: "EXAM_CONTROLLER", status: "ACTIVE", leftAt: null }, select: { userId: true } });
  await Promise.all(controllers.map((c) => notify({ userId: c.userId, schoolId, kind: "SYSTEM", titleKey: "examCell.notifyRevalAsked", bodyKey: "examCell.notifyRevalAskedBody", bodyVars: { course: course?.code ?? "—" }, url: "/exam-cell/after" })));
  // `count` is the demands raised (0 or 1), so the page says "the fee is on your ledger" only when it is.
  return { ok: true, id, count: demandId ? 1 : 0 };
}

type RevaluationDecision = { outcome: "PROVIDED" | "UNCHANGED" | "CHANGED"; marks?: number | null; note?: string; papers?: readonly { partKey: string; marks: number }[] };

/**
 * The new mark of each written paper that was looked at again, in a course with its own table, by the paper's key. A
 * course with one examination part needs no key, as an older phone sends none. Refused for a practical, a viva or term
 * work, for a mark the college gives and for one won in an earlier session.
 */
function newPaperMarks(course: CourseFacts, input: RevaluationDecision, carried: Readonly<Record<string, CarriedMark>> = {}): Record<string, number> {
  if (input.papers?.length === 0 && (input.marks === null || input.marks === undefined)) throw new RuleRefusal("examCell.refuseRevalPaperNeeded", 422);
  const asked: readonly { partKey?: string; marks?: number | null }[] = input.papers?.length ? input.papers : [{ marks: input.marks }];
  return Object.fromEntries(
    asked.map((a) => {
      const field = a.partKey ? `paper.${a.partKey}` : "marks";
      const part = examPart(course, a.partKey, carried)!;
      if (part.kind !== "WRITTEN") throw new RuleRefusal("examCell.refuseRevalWritten", 422, { part: part.name }, field);
      const milli = a.marks === null || a.marks === undefined ? null : toMilli(a.marks, part.max);
      if (milli === null) throw new RuleRefusal("examCell.refuseMarksRange", 422, { max: part.max }, field);
      return [part.key, milli];
    }),
  );
}

/** A new mark typed beside an outcome that changes none would be dropped without a word: refused at its box. The mark that stands, typed again, says nothing new. */
async function refuseMarkTyped(r: { sessionId: string; courseId: string; studentMembershipId: string }, plan: MarksPlan | null | undefined, input: RevaluationDecision): Promise<void> {
  const typed = input.papers?.length ? input.papers : input.marks === null || input.marks === undefined ? [] : [{ partKey: (plan && writtenOf(plan)[0]?.key) ?? "", marks: input.marks }];
  if (typed.length === 0) return;
  const latest = await db.examMark.findFirst({ where: { sessionId: r.sessionId, courseId: r.courseId, studentMembershipId: r.studentMembershipId }, orderBy: { version: "desc" } });
  const now = plan ? marksOfVersion(plan, latest ?? undefined) : null;
  const other = typed.find((p) => Math.round(p.marks * 1000) !== (now ? now[p.partKey]?.milli : latest?.externalMilli));
  if (other) throw new RuleRefusal("examCell.refuseRevalOutcome", 422, undefined, input.papers?.length ? `paper.${other.partKey}` : "marks");
}

/** Whether a decided revaluation is asked again with the marks it was decided with. */
async function sameRevaluedMarks(r: { schoolId: string; sessionId: string; courseId: string; studentMembershipId: string; newExternalMilli: number | null }, course: CourseFacts | undefined, input: RevaluationDecision): Promise<boolean> {
  if (!course) return false;
  if (!course.plan) return !input.papers?.length && input.marks !== null && input.marks !== undefined && toMilli(input.marks, course.rules.externalMax) === r.newExternalMilli;
  const asked = newPaperMarks(course, input);
  const versions = await db.examMark.findMany({ where: { schoolId: r.schoolId, sessionId: r.sessionId, courseId: r.courseId, studentMembershipId: r.studentMembershipId }, orderBy: { version: "asc" } });
  const made = versions.findIndex((v) => v.source === "REVALUATION");
  if (made < 1) return false;
  const [before, after] = [marksOfVersion(course.plan, versions[made - 1]), marksOfVersion(course.plan, versions[made])];
  return writtenOf(course.plan).every((p) => (p.key in asked ? asked[p.key] === after[p.key]!.milli : before[p.key]!.milli === after[p.key]!.milli));
}

/**
 * The controller decides: a photocopy PROVIDED; a revaluation UNCHANGED or
 * CHANGED with the new external marks — which is a new version of the mark
 * (never an edit), so the change reaches the result through the next run. In a
 * course with its own table the new mark is a written paper's (`papers`), and
 * every other part goes over as it stands; the row keeps the two external sums.
 */
export async function decideRevaluation(ctx: ActiveContext, revaluationId: string, input: RevaluationDecision): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const r = await db.revaluation.findFirst({ where: { id: revaluationId, schoolId: cell.schoolId } });
  if (!r) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  const course = (await coursesOf(cell.schoolId, [r.courseId])).get(r.courseId);
  if (r.status !== "ASKED") {
    // The same decision again is answered as it stands; CHANGED with other marks is not that (TA-570): it was answered
    // 200 and changed nothing, so the controller believed a typo fixed. A decided mark changes through a correction.
    if (r.outcome === input.outcome && (input.outcome !== "CHANGED" || (await sameRevaluedMarks(r, course, input)))) return { ok: true, id: r.id, count: null };
    throw new RuleRefusal(r.outcome === input.outcome ? "examCell.refuseRevalRedecide" : "examCell.refuseDecided", 409);
  }
  if ((r.kind === "PHOTOCOPY") !== (input.outcome === "PROVIDED")) throw new RuleRefusal("examCell.refuseOutcome", 422, undefined, "outcome");
  const changes = input.outcome === "CHANGED";
  if (!changes) await refuseMarkTyped(r, course?.plan, input);
  const carry = changes && course ? await graceCarry(cell.schoolId, course, r.studentMembershipId, r.sessionId) : undefined;
  const papers = changes && course?.plan ? newPaperMarks(course, input, carry?.carried) : null;
  let whole: number | null = null;
  if (changes && !papers) {
    // A paper named where the course has none is refused by name.
    if (course && input.papers?.length) examPart(course, input.papers[0]!.partKey);
    whole = input.marks === null || input.marks === undefined || !course ? null : toMilli(input.marks, course.rules.externalMax);
    if (whole === null) throw new RuleRefusal("examCell.refuseMarksRange", 422, { max: course?.rules.externalMax ?? 0 }, "marks");
  }
  const t = await getT();
  const decided = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // The lock a correction takes: a mark corrected at this moment is read here, and not written over.
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${r.sessionId} FOR UPDATE`;
    if ((await tx.revaluation.count({ where: { id: r.id, status: "ASKED" } })) === 0) return null;
    const latest = await tx.examMark.findFirst({ where: { sessionId: r.sessionId, courseId: r.courseId, studentMembershipId: r.studentMembershipId }, orderBy: { version: "desc" } });
    const old = latest?.externalMilli ?? null;
    let sum = whole;
    let moved: [string, number][] = [];
    if (papers && latest) {
      const now = marksOfVersion(course!.plan!, latest);
      for (const p of writtenOf(course!.plan!)) if (p.key in papers && now[p.key]!.absent) throw new RuleRefusal("examCell.refuseRevalAbsent", 409, { part: p.name }, input.papers?.length ? `paper.${p.key}` : "marks");
      moved = Object.entries(papers).filter(([key, milli]) => now[key]!.milli !== milli);
      sum = moved.reduce((a, [key, milli]) => a + milli - (now[key]!.milli ?? 0), old ?? 0);
    }
    if (changes && latest && (papers ? moved.length === 0 : old === whole)) throw new RuleRefusal("examCell.refuseRevalSame", 422, undefined, input.papers?.length ? `paper.${input.papers[0]!.partKey}` : "marks");
    const flipped = await tx.revaluation.updateMany({ where: { id: r.id, status: "ASKED" }, data: { status: "DECIDED", outcome: input.outcome, oldExternalMilli: old, newExternalMilli: sum, note: input.note?.trim() || null, decidedByUserId: cell.userId, decidedAt: new Date() } });
    if (flipped.count !== 1) return null;
    if (changes) await newVersion(cell.schoolId, r.sessionId, r.courseId, r.studentMembershipId, cell.userId, { source: "REVALUATION", reason: t("examCell.revalReason"), ...(papers ? { parts: Object.fromEntries(moved.map(([key, milli]) => [key, { milli }])) } : { externalMilli: whole, absent: false }), carry }, tx);
    return { newMilli: sum };
  });
  // Somebody else decided it a moment ago: this decision is answered beside theirs, as a second press is.
  if (!decided) return decideRevaluation(ctx, revaluationId, input);
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.revaluation.decide", targetType: "Revaluation", targetId: r.id, meta: { outcome: input.outcome, newExternalMilli: decided.newMilli, ...(papers ? { papers: Object.keys(papers) } : {}) } });
  const student = await db.membership.findUnique({ where: { id: r.studentMembershipId }, select: { userId: true } });
  if (student) await notify({ userId: student.userId, schoolId: cell.schoolId, kind: "GRADE", titleKey: "examCell.notifyRevalDecided", bodyKey: input.outcome === "CHANGED" ? "examCell.notifyRevalChangedBody" : "examCell.notifyRevalSameBody", bodyVars: { course: course?.code ?? "—" }, url: "/student/exams" });
  return { ok: true, id: r.id, count: null };
}

/** The student's form for the session, begun empty where there is none: two presses at once find the same one. */
async function formAt(schoolId: string, sessionId: string, studentMembershipId: string): Promise<{ id: string }> {
  await db.examForm.createMany({ data: { schoolId, sessionId, studentMembershipId, coursesJson: "[]" }, skipDuplicates: true });
  return db.examForm.findUniqueOrThrow({ where: { sessionId_studentMembershipId: { sessionId, studentMembershipId } }, select: { id: true } });
}

/**
 * A student puts an open backlog on their form for a session taking forms — refused once the limit has passed — or,
 * with `leave`, leaves one for a later examination: it stays on the form marked LEFT, so preparing the forms again
 * does not put it back, and it is neither charged nor sat. One whose last day may pass before another examination is
 * left only once the student has `confirm`ed it, having been told that day. One with nothing to sit, only the
 * college's own marks having been failed, is neither put on nor left; nor is one whose classes are attended again first.
 */
export async function addBacklog(ctx: ActiveContext, input: { sessionId: string; courseId: string; leave?: boolean; confirm?: boolean }): Promise<ExamActionResult> {
  if (ctx.role !== "STUDENT" || !ctx.schoolId || !ctx.membershipId) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  const schoolId = ctx.schoolId;
  const sid = ctx.membershipId;
  const s = await sessionOf({ schoolId }, input.sessionId);
  if (s.status !== "FORMS") throw new RuleRefusal("examCell.refuseFormsClosed", 409);
  const b = await db.backlog.findUnique({ where: { studentMembershipId_courseId: { studentMembershipId: sid, courseId: input.courseId } } });
  if (!b || b.status !== "OPEN") throw new RuleRefusal("examCell.refuseNoBacklog", 409);
  const today = todayKey(await zoneOf(schoolId));
  const at = (await oldPapersOf(schoolId, [b], today)).get(sittingKey(b))!;
  if (at.lapsed) throw new RuleRefusal("examCell.refuseBacklogLapsed", 409, { day: at.lastDay });
  const code = async () => (await coursesOf(schoolId, [input.courseId])).get(input.courseId)?.code ?? "—";
  if (at.again) throw new RuleRefusal("examCell.refuseAttendAgain", 409, { course: await code() });
  if (at.waits) throw new RuleRefusal("examCell.refuseWaitsForMarks", 409, { course: await code() });
  if (input.leave && !input.confirm && at.mayLapse) throw new RuleRefusal("examCell.refuseLeaveUnconfirmed", 409, { course: await code(), day: isoToDisplayDate(at.lastDay) }, "confirm");
  const form = await formAt(schoolId, s.id, sid);
  // Under the form's lock, so two papers changed at once are both kept.
  const changed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamForm" WHERE "id" = ${form.id} AND "schoolId" = ${schoolId} FOR UPDATE`;
    const now = await tx.examForm.findUniqueOrThrow({ where: { id: form.id }, select: { status: true, coursesJson: true } });
    if (!NOT_SENT.includes(now.status)) throw new RuleRefusal("examCell.refuseFormNotDraft", 409);
    const courses = formCourses(now.coursesJson);
    const had = courses.find((c) => c.courseId === input.courseId);
    // One of the term's own papers is not an old one: it cannot be left, nor put back where attendance barred it.
    if (had?.kind === "REGULAR" && (input.leave || had.mark)) throw new RuleRefusal("examCell.refuseNoBacklog", 409);
    if (had && (had.kind !== "BACKLOG" || Boolean(had.mark) === Boolean(input.leave))) return false;
    const next: FormCourse = { ...(had ?? { courseId: input.courseId, kind: "BACKLOG" }) };
    if (input.leave) next.mark = "LEFT";
    else delete next.mark;
    await tx.examForm.update({ where: { id: form.id }, data: { coursesJson: writeJson(had ? courses.map((c) => (c === had ? next : c)) : [...courses, next]) } });
    return true;
  });
  if (changed) await audit({ schoolId, actorUserId: ctx.user.id, action: input.leave ? "exam.backlog.leave" : "exam.backlog.register", targetType: "ExamForm", targetId: form.id, meta: { courseId: input.courseId } });
  return { ok: true, id: form.id, count: null };
}

/** The most papers past their last day that the session's page lists. */
const LATE_PAPERS_SHOWN = 200;
const mayTakeOrder = (at: OldPaper) => at.lapsed && !at.waits && !at.again;

/** Whether the college uses any of it: a course with its own table of marks, or a programme with its own most years. */
const ownTablesOrYears = async (schoolId: string): Promise<boolean> => {
  const [course, programme] = await Promise.all([db.course.findFirst({ where: { schoolId, marksPlan: { not: null } }, select: { id: true } }), db.programme.findFirst({ where: { schoolId, maxYears: { not: null } }, select: { id: true } })]);
  return Boolean(course ?? programme);
};

/**
 * THE OLD PAPERS PAST THEIR LAST DAY that a university's order could still put on a form of this session: those of
 * students here, with a paper to sit, that neither the term's own papers nor a form sent before that day holds. One put
 * on by an order stays listed with it, so that a number typed wrongly can be typed again. Null while the order is not
 * offered: the session is past its forms, the reader may not write, tables of marks are shut, or the college has neither
 * a programme with its own most years nor a course with its own table, and its pages stay as they were.
 */
export async function latePapers(ctx: ActiveContext, sessionId: string): Promise<{ rows: { studentMembershipId: string; studentName: string; courseId: string; courseCode: string; lastDay: string; order: string | null }[]; total: number } | null> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  if (!MARKS_PLAN_OPEN || !cell.canWrite || statusAtLeast(s.status, "CONDUCT") || !(await ownTablesOrYears(cell.schoolId))) return null;
  const [open, forms] = await Promise.all([
    db.backlog.findMany({ where: { schoolId: cell.schoolId, status: "OPEN", student: { status: "ACTIVE" } }, select: { studentMembershipId: true, courseId: true, firstFailedAt: true, student: { select: { user: { select: { name: true } } } } } }),
    db.examForm.findMany({ where: { sessionId: s.id }, select: { studentMembershipId: true, status: true, coursesJson: true } }),
  ]);
  const at = await oldPapersOf(cell.schoolId, open, todayKey(cell.timeZone));
  const onForm = new Map(forms.flatMap((f) => formCourses(f.coursesJson).map((c) => [sittingKey({ studentMembershipId: f.studentMembershipId, courseId: c.courseId }), { ...c, inTime: !NOT_SENT.includes(f.status) && !c.mark && !c.order }] as const)));
  const late = open.filter((b) => mayTakeOrder(at.get(sittingKey(b))!) && onForm.get(sittingKey(b))?.kind !== "REGULAR" && !onForm.get(sittingKey(b))?.inTime).sort((a, b) => a.student.user.name.localeCompare(b.student.user.name));
  const shown = late.slice(0, LATE_PAPERS_SHOWN);
  const courses = await coursesOf(cell.schoolId, shown.map((b) => b.courseId));
  return { total: late.length, rows: shown.map((b) => ({ studentMembershipId: b.studentMembershipId, studentName: b.student.user.name, courseId: b.courseId, courseCode: courses.get(b.courseId)?.code ?? "—", lastDay: at.get(sittingKey(b))!.lastDay, order: onForm.get(sittingKey(b))?.order?.number ?? null })) };
}

/**
 * AN OLD PAPER PAST ITS LAST DAY, put on one student's form by the university's written order. The order binds the
 * college, so nothing is chosen: its number and day are typed, and stand with the paper on the form, where preparing the
 * forms again keeps them. A form already sent without the paper goes back to be sent again with it, as a refused one
 * does, its unpaid charge cancelled and a paid one kept (submitForm).
 */
export async function addLatePaper(ctx: ActiveContext, sessionId: string, input: { studentMembershipId: string; courseId: string; order: { number: string; day: string } }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  if (!MARKS_PLAN_OPEN) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (statusAtLeast(s.status, "CONDUCT")) throw new RuleRefusal("examCell.refuseSessionLocked", 409);
  const today = todayKey(cell.timeZone);
  const b = await db.backlog.findFirst({ where: { schoolId: cell.schoolId, studentMembershipId: input.studentMembershipId, courseId: input.courseId, status: "OPEN", student: { status: "ACTIVE" } }, include: { student: { select: { userId: true } } } });
  if (!b) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (!isDateKey(input.order.day) || input.order.day > today) throw new RuleRefusal("examCell.refuseOrderDay", 422, undefined, "order.day");
  const [names, old] = await Promise.all([coursesOf(cell.schoolId, [b.courseId]), oldPapersOf(cell.schoolId, [b], today)]);
  const course = names.get(b.courseId)?.code ?? "—";
  const at = old.get(sittingKey(b))!;
  if (at.again) throw new RuleRefusal("examCell.refuseLateAttendAgain", 409, { course });
  if (at.waits) throw new RuleRefusal("examCell.refuseLateNothing", 409, { course });
  if (!mayTakeOrder(at)) throw new RuleRefusal("examCell.refuseNotLate", 409, { course, day: isoToDisplayDate(at.lastDay) });
  const order = { number: input.order.number.trim(), day: input.order.day };
  const vars = { course, number: order.number, day: isoToDisplayDate(order.day) };
  const t = await getT();
  const form = await formAt(cell.schoolId, s.id, b.studentMembershipId);
  const written = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamForm" WHERE "id" = ${form.id} AND "schoolId" = ${cell.schoolId} FOR UPDATE`;
    const now = await tx.examForm.findUniqueOrThrow({ where: { id: form.id }, select: { id: true, studentMembershipId: true, feeDemandId: true, status: true, lockedAt: true, coursesJson: true } });
    if (now.lockedAt) throw new RuleRefusal("examCell.refuseFormLocked", 409);
    const courses = formCourses(now.coursesJson);
    const had = courses.find((c) => c.courseId === b.courseId);
    if (had?.kind === "REGULAR") throw new RuleRefusal("examCell.refuseLateOwnPaper", 409, { course });
    if (had && !had.mark && had.order?.number === order.number && had.order.day === order.day) return null;
    const next: FormCourse = { courseId: b.courseId, kind: "BACKLOG", ...(had?.paise === undefined ? {} : { paise: had.paise }), order };
    const back = !NOT_SENT.includes(now.status) && (!had || Boolean(had.mark));
    if (back) {
      for (const d of standingCharges((await chargesOf(tx, cell.schoolId, [now])).get(now.id)).filter((x) => x.status === "OPEN" && x.paidPaise === 0)) {
        await tx.$queryRaw`SELECT "id" FROM "FeeDemand" WHERE "id" = ${d.id} AND "schoolId" = ${cell.schoolId} FOR UPDATE`;
        await tx.feeDemand.updateMany({ where: { id: d.id, schoolId: cell.schoolId, status: "OPEN", paidPaise: 0, allocations: { none: {} } }, data: { status: "CANCELLED" } });
      }
    }
    await tx.examForm.update({ where: { id: now.id }, data: { coursesJson: writeJson(had ? courses.map((c) => (c === had ? next : c)) : [...courses, next]), ...(back ? { status: "REFUSED", decidedAt: new Date(), decidedByUserId: cell.userId, waiverReason: null, refusalReason: t("examCell.lateSentBack", vars) } : {}) } });
    return { back, ordered: Boolean(had?.order) };
  });
  if (!written) return { ok: true, id: form.id, count: null };
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.backlog.order", targetType: "ExamForm", targetId: form.id, meta: { courseId: b.courseId, sentBack: written.back } });
  if (!written.ordered) await notify({ userId: b.student.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyLatePaper", titleVars: { course }, bodyKey: "examCell.notifyLatePaperBody", bodyVars: { number: order.number, day: vars.day, session: s.name }, url: "/student/exams" });
  // `count` is 1 where a form already sent went back, so the page can say so.
  return { ok: true, id: form.id, count: written.back ? 1 : null };
}

/** Of the papers on this session's forms by an order, those with nothing standing on them yet: the order may still be taken back. For whoever may write alone. */
export async function ordersToTakeBack(ctx: ActiveContext, sessionId: string): Promise<Set<SittingKey>> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  if (!cell.canWrite) return new Set();
  const forms = await db.examForm.findMany({ where: { sessionId: s.id, coursesJson: { contains: '"order"' } }, select: { studentMembershipId: true, coursesJson: true } });
  const ordered = forms.flatMap((f) => formCourses(f.coursesJson).filter((c) => c.order).map((c) => ({ studentMembershipId: f.studentMembershipId, courseId: c.courseId })));
  if (ordered.length === 0) return new Set();
  const of = { sessionId: s.id, studentMembershipId: { in: ordered.map((o) => o.studentMembershipId) } };
  const where = { studentMembershipId: of.studentMembershipId, schedule: { sessionId: s.id }, ...MARKED_SEAT };
  const [marks, cases, sat] = await Promise.all([db.examMark.findMany({ where: of, select: { studentMembershipId: true, courseId: true } }), db.malpractice.findMany({ where: of, select: { studentMembershipId: true, schedule: { select: { courseId: true } } } }), db.seating.findMany({ where, select: { studentMembershipId: true, schedule: { select: { courseId: true } } } })]);
  const stands = new Set([...marks, ...[...cases, ...sat].map((m) => ({ studentMembershipId: m.studentMembershipId, courseId: m.schedule.courseId }))].map(sittingKey));
  return new Set(ordered.map(sittingKey).filter((k) => !stands.has(k)));
}

/** The words a form goes back with when an order is put on it, in every language: they are written in the controller's own. */
const sentBackWords = (vars: { course: string; number: string; day: string }): string[] => LOCALES.map((l) => translator(l.code)("examCell.lateSentBack", vars));

/**
 * AN ORDER PUT ON THE WRONG FORM IS TAKEN BACK (23 December 2026): the paper comes off, with its share of a fee nobody has
 * paid and its seat, and the paper stays owed as it was. Not once anything stands on it: a mark, an absence, the hall's
 * own marking of the seat or an unfair-means case of this examination, or a fee paid or reduced for it. A form that had gone back to be sent with the
 * paper is told to be sent without it, and one left with no paper and no charge goes with it. A paper that is off already is answered as it stands.
 */
export async function takeLatePaperBack(ctx: ActiveContext, sessionId: string, input: { studentMembershipId: string; courseId: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  const form = await db.examForm.findFirst({ where: { schoolId: cell.schoolId, sessionId: s.id, studentMembershipId: input.studentMembershipId }, select: { id: true, coursesJson: true, student: { select: { userId: true } } } });
  if (!form) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  // One of the term's own papers, or an old one still in time, is on the form by no order: the student's to leave.
  if (formCourses(form.coursesJson).some((c) => c.courseId === input.courseId && !c.order)) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  const course = (await coursesOf(cell.schoolId, [input.courseId])).get(input.courseId)?.code ?? "—";
  const t = await getT();
  const taken = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // The session first, as whoever types a mark takes it, then the form: a mark typed at this moment is seen here, or waits until the paper is off.
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "ExamForm" WHERE "id" = ${form.id} AND "schoolId" = ${cell.schoolId} FOR UPDATE`;
    const now = await tx.examForm.findUnique({ where: { id: form.id }, select: { id: true, studentMembershipId: true, feeDemandId: true, feePaise: true, lateFeePaise: true, status: true, refusalReason: true, coursesJson: true, session: true, ticket: { select: { id: true } } } });
    // Two presses at one moment: the first took the paper off and the emptied form with it.
    if (!now) return null;
    const courses = formCourses(now.coursesJson);
    const had = courses.find((c) => c.courseId === input.courseId && c.order);
    if (!had) return null;
    const of = { sessionId: s.id, studentMembershipId: now.studentMembershipId };
    if ((await tx.examMark.count({ where: { ...of, courseId: had.courseId } })) + (await tx.malpractice.count({ where: { ...of, schedule: { courseId: had.courseId } } })) > 0) throw new RuleRefusal("examCell.refuseLateBackMarked", 409, { course });
    if ((await tx.seating.count({ where: { formId: now.id, schedule: { courseId: had.courseId }, ...MARKED_SEAT } })) > 0) throw new RuleRefusal("examCell.refuseLateBackSat", 409, { course });
    const left = courses.filter((c) => c !== had);
    const sat = papersToSit(left);
    const waived = standingCharges((await chargesOf(tx, cell.schoolId, [now])).get(now.id)).filter((d) => d.status === "WAIVED").reduce((a, d) => a + d.grossPaise, 0);
    const fee = formFee(sat, now.session);
    const late = sat.length > 0 ? now.lateFeePaise : 0;
    const { charged, held } = await chargeLess(tx, cell.schoolId, now, fee + late);
    // A fee written on the form with no charge raised for it (the session names no fee head) is worked out again, as takePassedPapersOff does.
    if (!now.feeDemandId && now.status !== "DRAFT") Object.assign(charged, { feePaise: fee, lateFeePaise: late });
    if (held > waived) throw new RuleRefusal("examCell.refuseLateBackPaid", 409, { course });
    const vars = { course, number: had.order!.number, day: isoToDisplayDate(had.order!.day) };
    const again = sat.length > 0 && now.status === "REFUSED" && sentBackWords(vars).includes(now.refusalReason ?? "");
    // A form that holds nothing now and owes nothing says nothing: it goes. One with a charge forgiven or a numbered ticket is a record, and stays.
    if (left.length === 0 && !now.ticket && standingCharges((await chargesOf(tx, cell.schoolId, [now])).get(now.id)).length === 0) {
      await tx.examForm.delete({ where: { id: now.id } });
      await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.form.remove", targetType: "ExamForm", targetId: now.id, meta: { sessionId: s.id, studentMembershipId: now.studentMembershipId } }, tx);
      return { again, vars };
    }
    await tx.examForm.update({ where: { id: now.id }, data: { coursesJson: writeJson(left), ...charged, ...(sat.length === 0 ? { status: "DRAFT", submittedAt: null, decidedAt: null, decidedByUserId: null, waiverReason: null, refusalReason: null } : again ? { refusalReason: t("examCell.lateBackSendAgain", vars) } : {}) } });
    await tx.seating.deleteMany({ where: { formId: now.id, schedule: { courseId: had.courseId } } });
    return { again, vars };
  });
  if (!taken) return { ok: true, id: form.id, count: null };
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.backlog.orderBack", targetType: "ExamForm", targetId: form.id, meta: { courseId: input.courseId, sendAgain: taken.again } });
  await notify({ userId: form.student.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyLateBack", titleVars: { course }, bodyKey: taken.again ? "examCell.notifyLateBackAgain" : "examCell.notifyLateBackBody", bodyVars: { number: taken.vars.number, day: taken.vars.day, session: s.name }, url: "/student/exams" });
  // `count` is 1 where the student must send the form again, so the page can say so.
  return { ok: true, id: form.id, count: taken.again ? 1 : null };
}

/* -------------------------------------------------------------------------- */
/* After results: the controller's desk                                         */
/* -------------------------------------------------------------------------- */

/**
 * The desk after results. `q` finds a student for a grade card, transcript or degree by name or roll number (TA-302:
 * the list stops at 500 in name order, and a college past that had no way to reach the rest from the page); every
 * revaluation still ASKED is listed, however old, before the 300 newest decided ones.
 */
export async function afterView(ctx: ActiveContext, opts: { q?: string } = {}): Promise<ExamAfter> {
  const cell = await cellOf(ctx, "read");
  const today = todayKey(cell.timeZone);
  const q = opts.q?.trim().slice(0, 100) ?? "";
  const [asked, decided, backlogs, docs, credits, students, convocations, decidedTotal, creditsTotal, backlogsTotal, mainSessions, divisions] = await Promise.all([
    revaluationRows({ schoolId: cell.schoolId, status: "ASKED" }, null, true),
    revaluationRows({ schoolId: cell.schoolId, status: { not: "ASKED" } }, 300, true),
    backlogRows(cell.schoolId, {}, today),
    db.examDocument.findMany({ where: { schoolId: cell.schoolId }, orderBy: { issuedAt: "desc" }, take: 200 }),
    creditRows(cell.schoolId, {}),
    db.membership.findMany({
      where: { schoolId: cell.schoolId, role: "STUDENT", termResults: { some: { run: { status: "PUBLISHED" } } }, ...(q ? { OR: [{ user: { name: { contains: q, mode: "insensitive" as const } } }, { studentCode: { contains: q, mode: "insensitive" as const } }] } : {}) },
      select: { id: true, studentCode: true, user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
      take: 500,
    }),
    cell.autonomous ? db.convocation.findMany({ where: { schoolId: cell.schoolId }, orderBy: { year: "desc" } }) : Promise.resolve([]),
    db.revaluation.count({ where: { schoolId: cell.schoolId, status: { not: "ASKED" } } }),
    db.creditPush.count({ where: { schoolId: cell.schoolId } }),
    db.backlog.count({ where: { schoolId: cell.schoolId } }),
    db.examSession.findMany({ where: { schoolId: cell.schoolId, kind: { not: "SUPPLEMENTARY" }, runs: { some: { status: "PUBLISHED" } } }, select: { id: true, name: true } }),
    db.division.findMany({ where: { schoolId: cell.schoolId, class: { archivedAt: null } }, select: { id: true, class: { select: { name: true } } } }),
  ]);
  const [firstOut, limited, levels] = await Promise.all([sessionsFirstPublished(mainSessions.map((s) => s.id)), db.programme.findFirst({ where: { schoolId: cell.schoolId, maxYears: { not: null } }, select: { id: true } }), db.programme.findMany({ where: { schoolId: cell.schoolId }, distinct: ["level"], select: { level: true } })]);
  // The word of the form is the word of the paper (issueDocument): a diploma's paper is no degree certificate.
  const finishedPapers = [...(levels.length === 0 || levels.some((p) => !NO_DEGREE.has(p.level)) ? ["DEGREE" as const] : []), ...(levels.some((p) => NO_DEGREE.has(p.level)) ? ["CERTIFICATE" as const] : [])];
  return {
    autonomous: cell.autonomous,
    canWrite: cell.canWrite,
    revaluations: [...asked, ...decided],
    decidedTotal,
    backlogs,
    backlogsTotal,
    ...(limited ? { backlogsByProgramme: true } : {}),
    documents: docs.map(docRow),
    finishedPapers,
    credits,
    creditsTotal,
    abcConnected: process.env.ABC_STUB_SEND === "1",
    students: students.map((m) => ({ membershipId: m.id, name: m.user.name, code: m.studentCode })),
    convocations: convocations.map((c) => ({ year: c.year, status: c.status as "DRAFT" | "FINAL", graduates: readJsonArray(c.listJson).length, finalizedAt: c.finalizedAt?.toISOString() ?? null, late: readJsonArray<Graduate>(c.listJson).flatMap((g) => (g.finishedYear ? [{ name: g.name, finishedYear: g.finishedYear }] : [])) })),
    resultSessions: mainSessions.sort((a, b) => (firstOut.get(b.id) ?? 0) - (firstOut.get(a.id) ?? 0)),
    classes: divisions.map((d) => ({ id: d.id, name: d.class.name })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

const NO_DEGREE: ReadonlySet<string> = new Set(["CERTIFICATE", "DIPLOMA", "PG_DIPLOMA"]);
export type ExamDocumentData = {
  kind: "GRADE_CARD" | "TRANSCRIPT" | "DEGREE";
  college: { name: string; university: string | null; autonomous: boolean };
  student: { name: string; code: string | null; prn: string | null; programme: string | null };
  terms: { sessionName: string; publishedOn: string | null; sgpa: number | null; credits: number; status: string; cls: string | null; courses: { code: string; name: string; credits: number; grade: string; points: number; status: string; /** The repeat session the grade is from, on a grade card. */ fromSession?: string; /** The marks by part of a course with its own table, as judged. */ marks?: CourseByParts; distinction?: true }[]; /** Marks got of marks possible, where the programme gives its classes by it. */ percentMilli?: number; /** The credits of old papers passed beside the term's own courses, which `credits` is of. */ oldPaperCredits?: number; /** Its subjects not sat for a shortage of attendance, nor since. */ barred?: { code: string; name: string }[]; /** Its other papers the student was not entered for, nor sat since. */ notEntered?: { code: string; name: string }[] }[];
  cgpa: number | null;
  /** Every credit the student holds, `internshipCredits` and `besideCredits` among them; a paper issued before they were counted names none. */
  creditsEarned: number;
  internshipCredits?: number;
  /** The minors, honours and research year finished beside the degree: on the certificate and the transcript. */
  tracks?: { kind: string; name: string; credits: number; finishedOn: string | null }[];
  /** On a transcript, the credits of courses taken for a minor or honours that this paper does not name as finished, which count to no degree; one of a programme the student was moved from too. */
  besideCredits?: number;
  /** On a transcript, the technical council's activity points approved and those it asks (null: not known): beside the credits, and in no average. */
  activityPoints?: { total: number; target: number | null };
  cls: string | null;
  /** PERCENT: the programme gives its classes by the percentage of marks, so none is said of the whole programme. */
  classBy?: "PERCENT";
  yearOfPassing: number | null;
  /** Of a certificate for the whole programme: a certificate, a diploma and a postgraduate diploma are no degree, and the paper does not call them one. */
  noDegree?: true;
};
/** Frozen with a paper: no id of a run in it, so that a corrected earlier session alone does not make a card read as changed. */
export type CourseByParts = Pick<CourseResultView, "heads" | "total" | "totalMilli" | "maxMilli"> & { parts: (Omit<ResultPart, "carriedFrom"> & { carriedFrom: { sessionName: string } | null })[] };
function courseByParts(r: { partsJson: string | null; totalMilli: number; maxMilli: number; status: string }): CourseByParts | null {
  const own = readResultParts(r.partsJson);
  // Cancelled for unfair means: its marks count for nothing, so no paper prints them.
  if (own?.cancelled) return null;
  return own && { parts: own.parts.map((p) => ({ ...p, carriedFrom: p.carriedFrom && { sessionName: p.carriedFrom.sessionName } })), heads: own.heads, total: { minPercent: own.minPercent, met: own.met }, totalMilli: r.totalMilli, maxMilli: r.maxMilli };
}

/**
 * Issue a grade card (the term of the main examination named by `sessionId`,
 * else the student's latest; see gradeCardTerm), a transcript (every
 * published term) or — an autonomous college's alone — a degree certificate
 * (no open backlog). Numbered per kind and year under the year's lock (the
 * current academic year's row, as certificates are; the college's own row
 * when it keeps no academic year), frozen as printed, with the issuing
 * controller's signature and the seal copied in, and a code for the check.
 */
export async function issueDocument(ctx: ActiveContext, input: { kind: "GRADE_CARD" | "TRANSCRIPT" | "DEGREE"; studentMembershipId: string; sessionId?: string; /** Issue nothing when the student's standing card of this result says the same. */ unlessStanding?: boolean }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  if (input.kind === "DEGREE") assertAutonomous(cell);
  const student = await db.membership.findFirst({ where: { id: input.studentMembershipId, schoolId: cell.schoolId, role: "STUDENT" }, select: { id: true, userId: true, studentCode: true, user: { select: { name: true } } } });
  if (!student) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  const standing = await cgpaOf(cell.schoolId, student.id);
  if (standing.terms.length === 0) throw new RuleRefusal("examCell.refuseNoResult", 409);
  if (input.kind === "DEGREE" && standing.openBacklogs > 0) throw new RuleRefusal("examCell.refuseDegreeBacklogs", 409);
  const finished = await programmeFinished(cell.schoolId, student.id, standing);
  if (input.kind === "DEGREE") {
    if (!finished.done && finished.courses) throw new RuleRefusal("examCell.refuseDegreeCourses", 409, { ...finished.courses });
    if (!finished.done && finished.heads.length && finished.earned >= (finished.needed ?? Infinity)) throw new RuleRefusal("examCell.refuseDegreeHeads", 409, { heads: headsShortWords(await getT(), finished.heads) });
    if (!finished.done) throw new RuleRefusal("examCell.refuseDegreeCredits", 409, { earned: finished.earned, needed: finished.needed ?? "—" });
  }
  const tracks = input.kind === "GRADE_CARD" ? null : await tracksForPaper(cell.schoolId, student.id, standing);
  const points = input.kind === "TRANSCRIPT" ? await pointsForPaper(cell.schoolId, student.id) : null;
  // A result put right since may have taken credits from one the office marked as finished: a degree names none that is not.
  if (input.kind === "DEGREE" && tracks?.fallenShort) throw new RuleRefusal("examCell.refuseDegreeTrack", 409, { name: tracks.fallenShort.name, earned: tenths(tracks.fallenShort.earnedTenths), asked: tenths(tracks.fallenShort.creditsTenths) });
  // The latest term with papers of its own: a repeat examination of old papers is not a term.
  const ownPapers = (runId: string) => standing.rows.some((r) => r.runId === runId && r.kind === "REGULAR");
  const newestFirst = [...standing.terms].reverse();
  const chosen = input.kind !== "GRADE_CARD" ? standing.terms[standing.terms.length - 1]! : input.sessionId ? newestFirst.find((x) => x.run.session.id === input.sessionId) : (newestFirst.find((x) => ownPapers(x.runId)) ?? newestFirst[0]!);
  if (!chosen) throw new RuleRefusal("examCell.refuseNoResult", 409, undefined, "sessionId");
  const printed = input.kind === "DEGREE" ? [] : input.kind === "GRADE_CARD" ? [chosen] : standing.terms;
  const unsatBy = new Map(await Promise.all(printed.map(async (term) => [term.runId, await unsatIn(standing, term)] as const)));
  const [school, seats, ids, courses, signature, sealImg, year] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: cell.schoolId }, select: { name: true, affiliatingUniversity: true } }),
    seatsOf(cell.schoolId, [student.id]),
    studentIdsOf(cell.schoolId, [student.id]),
    coursesOf(cell.schoolId, [...standing.rows.map((r) => r.courseId), ...[...unsatBy.values()].flatMap((u) => [...u.barred, ...u.notEntered])]),
    db.signatureImage.findFirst({ where: { schoolId: cell.schoolId, membershipId: cell.membershipId, kind: "PERSON" }, select: { png: true } }),
    db.signatureImage.findFirst({ where: { schoolId: cell.schoolId, kind: "SEAL" }, select: { png: true } }),
    currentAcademicYear(cell.schoolId),
  ]);
  const sessionNames = new Map(standing.terms.map((x) => [x.runId, x.run.session.name]));
  const rules = await rulesFor(cell.schoolId, student.id, standing);
  const byMarks = await termsByMarks(cell.schoolId, student.id, standing);
  const card = input.kind === "GRADE_CARD" ? gradeCardTerm(standing, chosen, rules?.atktLimit ?? 0, Object.values(unsatBy.get(chosen.runId)!).flat(), byMarks.get(chosen.runId)) : null;
  const terms = (card ? [{ ...chosen, ...card }] : standing.terms.map((term) => ({ ...term, rows: standing.rows.filter((r) => r.runId === term.runId), byMarks: byMarks.get(term.runId) }))).map((term) => ({ term, old: oldPaperCreditsTenths(term.rows), unsat: (of: keyof Unsat) => (unsatBy.get(term.runId)?.[of] ?? []).filter((id) => !satSince(standing, term, id)) })).map(({ term, old, unsat }) => ({
    sessionName: term.run.session.name,
    // The day this student's own first came out: a classmate's correction changes nothing on the paper, and one held back came later than the others'.
    publishedOn: dateKeyInZone(new Date(standing.ownAt(term)), cell.timeZone),
    sgpa: sgpaNumber(term.sgpaHundredths),
    credits: tenths(term.creditsEarnedTenths),
    status: term.status,
    cls: term.cls,
    ...(term.byMarks && term.byMarks.percentMilli !== null ? { percentMilli: term.byMarks.percentMilli } : {}),
    ...(old ? { oldPaperCredits: tenths(old) } : {}),
    ...(unsat("barred").length ? { barred: namedCourses(unsat("barred"), courses) } : {}),
    ...(unsat("notEntered").length ? { notEntered: namedCourses(unsat("notEntered"), courses) } : {}),
    courses: term.rows.map((r) => ({ code: courses.get(r.courseId)?.code ?? "—", name: courses.get(r.courseId)?.name ?? "—", credits: tenths(r.creditsTenths), grade: r.grade, points: r.pointsTenths / 10, status: r.status, ...(r.runId === term.runId ? {} : { fromSession: sessionNames.get(r.runId) ?? "—" }), ...(r.partsJson ? { marks: courseByParts(r) ?? undefined } : {}), ...(term.byMarks?.distinctions.includes(r.courseId) ? { distinction: true as const } : {}) })).sort((a, b) => a.code.localeCompare(b.code)),
  }));
  const data: ExamDocumentData = {
    kind: input.kind,
    college: { name: school.name, university: school.affiliatingUniversity, autonomous: cell.autonomous },
    student: { name: student.user.name, code: student.studentCode, prn: ids.get(student.id)?.prn ?? null, programme: seats.get(student.id)?.programmeName ?? null },
    terms,
    cgpa: sgpaNumber(standing.cgpa),
    creditsEarned: finished.held,
    ...(finished.internships > 0 ? { internshipCredits: finished.internships } : {}),
    ...(tracks?.finished.length ? { tracks: tracks.finished.map((x) => ({ kind: x.kind, name: x.name, credits: tenths(x.earnedTenths), finishedOn: x.finishedOn })) } : {}),
    ...(input.kind === "TRANSCRIPT" && tracks?.otherTenths ? { besideCredits: tenths(tracks.otherTenths) } : {}),
    ...(points ? { activityPoints: points } : {}),
    cls: classOfProgramme(standing.cgpa, rules),
    ...(rules?.classBy === "PERCENT" ? { classBy: "PERCENT" as const } : {}),
    yearOfPassing: input.kind === "DEGREE" ? yearPassed(standing, cell.timeZone) : null,
    ...(input.kind === "DEGREE" && NO_DEGREE.has(seats.get(student.id)?.level ?? "") ? { noDegree: true as const } : {}),
  };
  const yearLabel = year?.name ?? todayKey(cell.timeZone).slice(0, 4);
  const prefix = DOC_PREFIX[input.kind];
  const issued = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    if (input.kind === "DEGREE") {
      // The office may give a course to a minor or back to the degree (setTrackCourse, which takes the same row): not while the certificate is being made from what was read.
      await tx.$queryRaw`SELECT "id" FROM "StudentProgramme" WHERE "studentMembershipId" = ${student.id} AND "schoolId" = ${cell.schoolId} FOR UPDATE`;
      const [was, now] = [standing.tracks.beside, (await trackCoursesOf(cell.schoolId, [student.id], tx)).get(student.id)!.beside];
      const moved = [...was, ...now].find((id) => !was.has(id) || !now.has(id));
      if (moved) throw new RuleRefusal("examCell.refuseTrackMeanwhile", 409, { name: courses.get(moved)?.code ?? "—" });
    }
    if (year) await tx.$queryRaw`SELECT "id" FROM "AcademicYear" WHERE "id" = ${year.id} FOR UPDATE`;
    else await tx.$queryRaw`SELECT "id" FROM "School" WHERE "id" = ${cell.schoolId} FOR UPDATE`;
    // Asked under the lock, so two people pressing at once do not issue two.
    if (input.unlessStanding) {
      const had = await tx.examDocument.findFirst({ where: { schoolId: cell.schoolId, studentMembershipId: student.id, kind: input.kind, sessionId: chosen.run.session.id, revokedAt: null }, orderBy: { issuedAt: "desc" }, select: { id: true, serial: true, dataJson: true } });
      if (had?.dataJson === JSON.stringify(data)) return { id: had.id, serial: had.serial, already: true };
    }
    // The office may take a finish back (setTrackState): not while a certificate that names it is being made.
    for (const x of tracks?.finished ?? []) {
      const [now] = await tx.$queryRaw<{ status: string }[]>`SELECT "status" FROM "StudentTrack" WHERE "id" = ${x.id} FOR UPDATE`;
      if (now?.status !== "FINISHED") throw new RuleRefusal("examCell.refuseTrackMeanwhile", 409, { name: x.name });
    }
    const last = await tx.examDocument.findFirst({ where: { schoolId: cell.schoolId, kind: input.kind, yearLabel }, orderBy: { number: "desc" }, select: { number: true } });
    const number = (last?.number ?? 0) + 1;
    const made = await tx.examDocument.create({
      data: { schoolId: cell.schoolId, studentMembershipId: student.id, kind: input.kind, sessionId: chosen.run.session.id, runId: chosen.runId, yearLabel, number, serial: `${prefix}/${yearLabel}/${String(number).padStart(4, "0")}`, code: checkCode(randomBytes(10)), studentName: student.user.name, dataJson: JSON.stringify(data), signaturePng: signature?.png ?? null, sealPng: sealImg?.png ?? null, issuedByUserId: cell.userId },
      select: { id: true, serial: true },
    });
    return { ...made, already: false };
  });
  if (issued.already) return { ok: true, id: issued.id, count: 0 };
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.document.issue", targetType: "ExamDocument", targetId: issued.id, meta: { kind: input.kind, serial: issued.serial, studentMembershipId: student.id } });
  await notify({ userId: student.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyDocument", bodyKey: "examCell.notifyDocumentBody", bodyVars: { serial: issued.serial }, url: "/student/exams" });
  return { ok: true, id: issued.id, count: null };
}

/** What a degree certificate or a transcript says of a student's minors, honours and research year: those finished in the programme they are in, and the credits of the courses taken for any other, one of a former programme among them. `fallenShort`: one marked as finished that no longer has its credits. */
async function tracksForPaper(schoolId: string, studentMembershipId: string, standing: Awaited<ReturnType<typeof cgpaOf>>) {
  const seat = await db.studentProgramme.findFirst({ where: { schoolId, studentMembershipId }, select: { programmeId: true } });
  if (!seat) return null;
  const earned = earnedByTrack(passedCredits(standing), standing.tracks.of);
  const [every, here] = await Promise.all([tracksOf(schoolId, studentMembershipId), tracksOf(schoolId, studentMembershipId, seat.programmeId)]);
  const all = here.map((x) => trackView(x, earned));
  const finished = all.filter((x) => x.status === "FINISHED" && x.earnedTenths >= x.creditsTenths);
  const named = new Set(finished.map((x) => x.id));
  return { finished, fallenShort: all.find((x) => x.status === "FINISHED" && x.earnedTenths < x.creditsTenths), otherTenths: every.filter((x) => besideDegree(x.kind) && !named.has(x.id)).reduce((a, x) => a + (earned.get(x.id) ?? 0), 0) };
}

/** The students of one class with a result in one main examination, in roll order. */
async function classWithResult(schoolId: string, input: { sessionId: string; divisionId: string }) {
  const [session, division] = await Promise.all([
    db.examSession.findFirst({ where: { id: input.sessionId, schoolId }, select: { id: true, name: true } }),
    db.division.findFirst({ where: { id: input.divisionId, schoolId }, select: { id: true, class: { select: { name: true } } } }),
  ]);
  if (!session || !division) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  const seats = await db.studentProgramme.findMany({ where: { schoolId, divisionId: division.id }, select: { studentMembershipId: true } });
  const rows = await db.termResult.findMany({ where: { schoolId, studentMembershipId: { in: seats.map((s) => s.studentMembershipId) }, run: { sessionId: session.id, status: "PUBLISHED" } }, select: { studentMembershipId: true, student: { select: { studentCode: true, user: { select: { name: true } } } } } });
  if (rows.length === 0) throw new RuleRefusal("examCell.refuseNoResult", 409);
  return { session, className: division.class.name, students: rows.sort((a, b) => (a.student.studentCode ?? a.student.user.name).localeCompare(b.student.studentCode ?? b.student.user.name)).map((r) => r.studentMembershipId) };
}

/** A whole class's grade cards of one main examination. A student whose card already says the same keeps it, so pressing again issues nothing. */
export async function issueGradeCards(ctx: ActiveContext, input: { sessionId: string; divisionId: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const { students } = await classWithResult(cell.schoolId, input);
  let issued = 0;
  for (const studentMembershipId of students) if ((await issueDocument(ctx, { kind: "GRADE_CARD", studentMembershipId, sessionId: input.sessionId, unlessStanding: true })).count === null) issued += 1;
  return { ok: true, id: null, count: issued };
}

/** The class's standing grade cards of one main examination, each student's latest, in roll order: one file to print. */
export async function gradeCardsForPdf(ctx: ActiveContext, input: { sessionId: string; divisionId: string }) {
  const cell = await cellOf(ctx, "read");
  const { session, className, students } = await classWithResult(cell.schoolId, input);
  const rows = await db.examDocument.findMany({ where: { schoolId: cell.schoolId, kind: "GRADE_CARD", sessionId: session.id, studentMembershipId: { in: students }, revokedAt: null }, orderBy: { issuedAt: "asc" } });
  const latest = new Map(rows.map((r) => [r.studentMembershipId, r]));
  const zone = await schoolZone(cell.schoolId);
  const cards = students.flatMap((id) => latest.get(id) ?? []).map((row) => ({ row, data: JSON.parse(row.dataJson) as ExamDocumentData, zone }));
  if (cards.length === 0) throw new RuleRefusal("examCell.refuseNoCards", 409);
  return { sessionName: session.name, className, cards };
}

/**
 * A PAPER WITHDRAWN (TA-068): a grade card, transcript or degree issued by mistake, or one whose result was corrected
 * since, had no way to stop answering "valid" at the public check. The controller withdraws it with a reason: the row
 * keeps when and why (the words on the row only; the log, in the same transaction, says one was given), the public
 * check then answers that it was revoked, and the student's own list stops offering it. Withdrawn once and for good;
 * the same request again is answered as it stands.
 */
export async function revokeDocument(ctx: ActiveContext, documentId: string, input: { reason: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const d = await db.examDocument.findFirst({ where: { id: documentId, schoolId: cell.schoolId }, select: { id: true, kind: true, serial: true, revokedAt: true } });
  if (!d) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (d.revokedAt) return { ok: true, id: d.id, count: null };
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const claimed = await tx.examDocument.updateMany({ where: { id: d.id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: input.reason.trim() } });
    if (claimed.count === 1) await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.document.revoke", targetType: "ExamDocument", targetId: d.id, meta: { kind: d.kind, serial: d.serial, reasonGiven: true } }, tx);
  });
  return { ok: true, id: d.id, count: null };
}

/** Who may read an exam paper's PDF: its student, a guardian under RESULTS, and the cell's readers at its college. */
async function mayReadStudentPaper(ctx: ActiveContext, row: { schoolId: string; studentMembershipId: string }): Promise<void> {
  if (ctx.role === "STUDENT" && ctx.membershipId === row.studentMembershipId) return assertModuleOn(row.schoolId, "EXAMS");
  if (ctx.role === "PARENT") {
    await assertGuardianAccess(ctx.user.id, row.studentMembershipId, "RESULTS");
    return assertModuleOn(row.schoolId, "EXAMS");
  }
  if (ctx.schoolId === row.schoolId && (ctx.role === "EXAM_CONTROLLER" || ctx.role === "ADMIN" || ctx.role === "PRINCIPAL")) return assertModuleOn(row.schoolId, "EXAMS");
  throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
}

export async function documentForPdf(ctx: ActiveContext, documentId: string) {
  const row = await db.examDocument.findUnique({ where: { id: documentId } });
  if (!row) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  await mayReadStudentPaper(ctx, row);
  const issuer = await db.user.findUnique({ where: { id: row.issuedByUserId }, select: { name: true } });
  const data = JSON.parse(row.dataJson) as ExamDocumentData;
  // That attendance was short is a guardian's to read only under that grant, on the paper as on the page (TA-067).
  if (ctx.role === "PARENT" && data.terms.some((x) => x.barred) && !(await parentMaySee(row.studentMembershipId, "ATTENDANCE", ctx.user.id))) for (const x of data.terms) delete x.barred;
  return { row, data, zone: await schoolZone(row.schoolId), issuerName: issuer?.name ?? "—" };
}

/** A hall ticket's facts for its PDF: the student, the papers with hall and seat. */
export async function hallTicketForPdf(ctx: ActiveContext, ticketId: string) {
  const ticket = await db.hallTicket.findUnique({ where: { id: ticketId }, include: { session: { select: { name: true } }, form: { select: { coursesJson: true } }, student: { select: { studentCode: true, status: true, leftAt: true, user: { select: { name: true, avatarKey: true } } } } } });
  if (!ticket) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  await mayReadStudentPaper(ctx, ticket);
  // A ticket admits to the hall: none is printed for a student who has left (A3-S-15).
  if (ticket.student.status !== "ACTIVE" || ticket.student.leftAt !== null) throw new AccessError("examCell.refuseTicketLeft");
  const [school, schedules, seats, ids, programme] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: ticket.schoolId }, select: { name: true, timezone: true, affiliatingUniversity: true } }),
    db.examSchedule.findMany({ where: { sessionId: ticket.sessionId }, select: { id: true, courseId: true, courseCode: true, courseName: true, at: true } }),
    db.seating.findMany({ where: { formId: ticket.formId }, select: { scheduleId: true, seatNo: true, room: { select: { name: true } } } }),
    studentIdsOf(ticket.schoolId, [ticket.studentMembershipId]),
    seatsOf(ticket.schoolId, [ticket.studentMembershipId]),
  ]);
  const courseIds = papersToSit(ticket.form.coursesJson);
  const courses = await coursesOf(ticket.schoolId, courseIds.map((c) => c.courseId));
  const papers = courseIds
    .map((c) => {
      const sch = schedules.find((x) => x.courseId === c.courseId);
      const seat = sch ? seats.find((x) => x.scheduleId === sch.id) : undefined;
      return { code: sch?.courseCode ?? courses.get(c.courseId)?.code ?? "—", name: sch?.courseName ?? courses.get(c.courseId)?.name ?? "—", kind: c.kind, at: sch?.at ?? null, room: seat?.room.name ?? null, seatNo: seat?.seatNo ?? null };
    })
    .sort((a, b) => (a.at?.getTime() ?? Infinity) - (b.at?.getTime() ?? Infinity));
  // No photo from the avatar key: an `upload:` key read any stored blob, unchecked (A3-S-1; id-card.ts says why).
  const avatar: string | null = null;
  return { ticket, school, papers, prn: ids.get(ticket.studentMembershipId)?.prn ?? null, programme: programme.get(ticket.studentMembershipId)?.programmeName ?? null, photoFileId: avatar };
}

/** A hall's attendance sheet for one paper: the seats in order with names and seat numbers, what the hall has marked of them, and a column to sign. For the cell's readers and whoever watches the hall. */
export async function attendanceSheetData(ctx: ActiveContext, examRoomId: string) {
  const cell = await assertHallReader(ctx, examRoomId);
  const room = await db.examRoom.findFirst({ where: { id: examRoomId, schoolId: cell.schoolId }, include: { session: { select: { name: true } }, schedule: { select: { courseCode: true, courseName: true, at: true, durationMin: true } }, seats: { orderBy: { seatNo: "asc" }, include: { student: { select: { studentCode: true, user: { select: { name: true } } } }, form: { select: { ticket: { select: { number: true, universitySeatNo: true } } } } } }, invigilation: { include: { staff: { select: { user: { select: { name: true } } } } } } } });
  if (!room) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  const school = await db.school.findUniqueOrThrow({ where: { id: cell.schoolId }, select: { name: true, timezone: true } });
  return { room, school };
}

/** Credits waiting for the Academic Bank, sent. The transport is a stub (ABC_STUB_SEND=1 marks SENT with a made-up reference); a student with no APAAR id FAILS. */
export async function pushCredits(ctx: ActiveContext, termId?: string): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  // What was sent is checked before whether the bank is connected (W-12): a term that is not the college's is 404 either way.
  if (termId && !(await db.academicTerm.findFirst({ where: { id: termId, schoolId: cell.schoolId }, select: { id: true } }))) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (process.env.ABC_STUB_SEND !== "1") throw new RuleRefusal("examCell.refuseAbcNotConnected", 409);
  const rows = await db.creditPush.findMany({ where: { schoolId: cell.schoolId, status: { in: ["PENDING", "FAILED"] }, ...(termId ? { termId } : {}) }, select: { id: true, studentMembershipId: true, apaarId: true } });
  const ids = await studentIdsOf(cell.schoolId, rows.map((r) => r.studentMembershipId));
  let sent = 0;
  for (const r of rows) {
    const apaarId = r.apaarId ?? ids.get(r.studentMembershipId)?.apaarId ?? null;
    if (!apaarId) await db.creditPush.update({ where: { id: r.id }, data: { status: "FAILED", error: "NO_APAAR" } });
    else {
      await db.creditPush.update({ where: { id: r.id }, data: { status: "SENT", apaarId, abcRef: `ABC-STUB-${randomBytes(5).toString("hex").toUpperCase()}`, pushedAt: new Date(), error: null } });
      sent += 1;
    }
  }
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.credits.push", targetType: "School", targetId: cell.schoolId, meta: { rows: rows.length, sent, stub: true } });
  return { ok: true, id: null, count: sent };
}

/** One line of a convocation list. `finishedYear` is only on a student who finished in an earlier year (below). */
type Graduate = { studentMembershipId: string; name: string; programme: string | null; cgpa: number | null; cls: string | null; finishedYear?: number };

/**
 * An autonomous college's convocation list for a year: every student whose
 * latest result first came out that year (yearPassed, as their degree says), who
 * carries no open backlog and who has earned the programme's credits, or
 * passed its courses (programmeFinished, TA-068), with the CGPA and class. The last term itself need not be a pass: a paper
 * of a minor or honours failed in it holds back no degree. Drawn again while a draft; final once
 * finalised.
 *
 * WHO WAS MISSED BY AN EARLIER, FINAL LIST IS ON THE NEXT ONE: a result
 * corrected after that list was final can finish the programme in its year, so
 * the student is on no list. They are taken here once, with the year they
 * finished beside their name.
 *
 * `leftOut`: who would be on the list but for a minor, honours or research year marked as finished whose credits are no
 * longer all passed; issueDocument refuses their degree. Putting that right is no result, so whoever has a track is looked
 * at again for the next list whether or not a result came out since.
 */
export async function buildConvocation(ctx: ActiveContext, input: { year: number; finalize: boolean }): Promise<ConvocationBuilt> {
  const cell = await cellOf(ctx);
  assertAutonomous(cell);
  const existing = await db.convocation.findUnique({ where: { schoolId_year: { schoolId: cell.schoolId, year: input.year } } });
  if (existing?.status === "FINAL") throw new RuleRefusal("examCell.refuseConvocationFinal", 409);
  // A day wider than the year on each side: yearPassed below reads the year in the college's own zone.
  // Every session with a run published in it, a corrected one too: a result held back comes out with such a run, in the
  // year after the others' perhaps. Whose year it is, yearPassed says of each.
  const sessions = await db.resultRun.findMany({ where: { schoolId: cell.schoolId, publishedAt: { gte: new Date(Date.UTC(input.year - 1, 11, 31)), lte: new Date(Date.UTC(input.year + 1, 0, 2)) } }, distinct: ["sessionId"], select: { sessionId: true } });
  const runs = await db.resultRun.findMany({ where: { schoolId: cell.schoolId, status: "PUBLISHED", sessionId: { in: sessions.map((s) => s.sessionId) } }, select: { id: true } });
  const others = await db.convocation.findMany({ where: { schoolId: cell.schoolId, year: { not: input.year } }, select: { year: true, status: true, finalizedAt: true, listJson: true } });
  const finalAt = new Map(others.flatMap((c) => (c.status === "FINAL" && c.year < input.year && c.finalizedAt ? [[c.year, c.finalizedAt] as const] : [])));
  // The published results that came out after an earlier list was final: the first publications and the corrections.
  const lateRuns = finalAt.size ? await db.resultRun.findMany({ where: { schoolId: cell.schoolId, status: "PUBLISHED", publishedAt: { gt: new Date(Math.min(...[...finalAt.values()].map(Number))) } }, select: { id: true, publishedAt: true } }) : [];
  const lateAt = new Map(lateRuns.map((r) => [r.id, r.publishedAt!]));
  // Already on a final list, or on an earlier year's draft: nobody graduates twice.
  const listed = new Set(others.filter((c) => c.status === "FINAL" || c.year < input.year).flatMap((c) => readJsonArray<Graduate>(c.listJson).map((g) => g.studentMembershipId)));
  const terms = await db.termResult.findMany({ where: { schoolId: cell.schoolId, runId: { in: [...runs.map((r) => r.id), ...lateAt.keys()] } }, select: { studentMembershipId: true, runId: true } });
  const lateFor = new Map<string, Date>();
  for (const t of terms) {
    const at = lateAt.get(t.runId);
    if (at && at > (lateFor.get(t.studentMembershipId) ?? new Date(0))) lateFor.set(t.studentMembershipId, at);
  }
  const onTrack = new Set((finalAt.size ? await db.studentTrack.findMany({ where: { schoolId: cell.schoolId }, distinct: ["studentMembershipId"], select: { studentMembershipId: true } }) : []).map((x) => x.studentMembershipId).filter((id) => !listed.has(id)));
  const candidates = [...new Set([...terms.map((t) => t.studentMembershipId), ...onTrack])];
  const [open, beside, people, seats] = await Promise.all([
    db.backlog.findMany({ where: { schoolId: cell.schoolId, status: "OPEN", studentMembershipId: { in: candidates } }, select: { studentMembershipId: true, courseId: true } }),
    trackCoursesOf(cell.schoolId, candidates),
    db.membership.findMany({ where: { id: { in: candidates } }, select: { id: true, user: { select: { name: true } } } }),
    seatsOf(cell.schoolId, candidates),
  ]);
  const blocked = new Set(open.filter((b) => !beside.get(b.studentMembershipId)!.beside.has(b.courseId)).map((b) => b.studentMembershipId));
  const list: Graduate[] = [];
  const leftOut: NonNullable<ConvocationBuilt["leftOut"]> = [];
  for (const p of people.filter((x) => !blocked.has(x.id)).sort((a, b) => a.user.name.localeCompare(b.user.name))) {
    const standing = await cgpaOf(cell.schoolId, p.id);
    const finished = yearPassed(standing, cell.timeZone);
    if (finished !== input.year) {
      const closed = finished === null ? undefined : finalAt.get(finished);
      if (!closed || listed.has(p.id) || (!onTrack.has(p.id) && !((lateFor.get(p.id) ?? closed) > closed))) continue;
    }
    // The year's graduates are those who finished the programme (TA-068), not every student with a clean term.
    if (!(await programmeFinished(cell.schoolId, p.id, standing)).done) continue;
    const short = (await tracksForPaper(cell.schoolId, p.id, standing))?.fallenShort;
    if (short) {
      leftOut.push({ studentMembershipId: p.id, name: p.user.name, track: short.name, earned: tenths(short.earnedTenths), asked: tenths(short.creditsTenths) });
      continue;
    }
    list.push({ studentMembershipId: p.id, name: p.user.name, programme: seats.get(p.id)?.programmeName ?? null, cgpa: sgpaNumber(standing.cgpa), cls: await programmeClass(cell.schoolId, p.id, standing), ...(finished !== input.year ? { finishedYear: finished! } : {}) });
  }
  const row = await db.convocation.upsert({ where: { schoolId_year: { schoolId: cell.schoolId, year: input.year } }, create: { schoolId: cell.schoolId, year: input.year, listJson: JSON.stringify(list), status: input.finalize ? "FINAL" : "DRAFT", finalizedAt: input.finalize ? new Date() : null, createdByUserId: cell.userId }, update: { listJson: JSON.stringify(list), status: input.finalize ? "FINAL" : "DRAFT", finalizedAt: input.finalize ? new Date() : null }, select: { id: true } });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: input.finalize ? "exam.convocation.final" : "exam.convocation.build", targetType: "Convocation", targetId: row.id, meta: { year: input.year, graduates: list.length, ...(leftOut.length ? { leftOut: leftOut.length } : {}) } });
  return { ok: true, id: row.id, count: list.length, ...(leftOut.length ? { leftOut } : {}) };
}

/* -------------------------------------------------------------------------- */
/* Autonomous conduct                                                           */
/* -------------------------------------------------------------------------- */

export async function conductView(ctx: ActiveContext, sessionId: string): Promise<ExamConduct> {
  const cell = await cellOf(ctx, "read");
  assertAutonomous(cell);
  const s = await sessionOf(cell, sessionId);
  const [papers, printing, allocations] = await Promise.all([
    db.questionPaper.findMany({ where: { sessionId: s.id }, include: { schedule: { select: { courseCode: true } }, setter: { select: { user: { select: { name: true } } } } }, orderBy: { createdAt: "asc" } }),
    db.printingList.findMany({ where: { sessionId: s.id }, include: { room: { select: { name: true, schedule: { select: { courseCode: true } } } } } }),
    db.assessmentAllocation.findMany({ where: { sessionId: s.id }, include: { schedule: { select: { courseCode: true } }, assessor: { select: { user: { select: { name: true } } } } }, orderBy: { bundle: "asc" } }),
  ]);
  return {
    papers: papers.map((p) => ({ id: p.id, scheduleId: p.scheduleId, courseCode: p.schedule.courseCode, setterMembershipId: p.setterMembershipId, setterName: p.setter.user.name, status: p.status as ExamConduct["papers"][number]["status"], coMap: readJsonArray(p.coMapJson), fileName: p.fileName, sizeBytes: p.sizeBytes, submittedAt: p.submittedAt?.toISOString() ?? null, moderatedAt: p.moderatedAt?.toISOString() ?? null, moderationNote: p.moderationNote, opens: readJsonArray(p.accessLogJson).length })),
    printing: printing.map((p) => ({ id: p.id, scheduleId: p.scheduleId, courseCode: p.room.schedule.courseCode, roomName: p.room.name, seated: p.seated, spare: p.spare, count: p.count })).sort((a, b) => a.courseCode.localeCompare(b.courseCode) || a.roomName.localeCompare(b.roomName)),
    allocations: allocations.map((a) => ({ id: a.id, scheduleId: a.scheduleId, courseCode: a.schedule.courseCode, assessorMembershipId: a.assessorMembershipId, assessorName: a.assessor.user.name, bundle: a.bundle, count: a.count, status: a.status as "ALLOTTED" | "RETURNED" })),
  };
}

async function facultyAt(schoolId: string, membershipId: string) {
  const m = await db.membership.findFirst({ where: { id: membershipId, schoolId, status: "ACTIVE", leftAt: null, role: { in: [...SETTER_ROLES] } }, select: { id: true, userId: true } });
  if (!m) throw new RuleRefusal("examCell.refuseStaff", 422, undefined, "setterMembershipId");
  return m;
}

export async function assignPaper(ctx: ActiveContext, sessionId: string, input: { scheduleId: string; setterMembershipId: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  assertAutonomous(cell);
  const s = await sessionOf(cell, sessionId);
  const schedule = await db.examSchedule.findFirst({ where: { id: input.scheduleId, sessionId: s.id }, select: { id: true, courseCode: true } });
  if (!schedule) throw new RuleRefusal("examCell.refuseSchedule", 422, undefined, "scheduleId");
  const setter = await facultyAt(cell.schoolId, input.setterMembershipId);
  const row = await db.questionPaper.upsert({ where: { scheduleId_setterMembershipId: { scheduleId: schedule.id, setterMembershipId: setter.id } }, create: { schoolId: cell.schoolId, sessionId: s.id, scheduleId: schedule.id, setterMembershipId: setter.id, assignedByUserId: cell.userId }, update: {}, select: { id: true } });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.paper.assign", targetType: "QuestionPaper", targetId: row.id, meta: { courseCode: schedule.courseCode, setterMembershipId: setter.id } });
  await notify({ userId: setter.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyPaper", titleVars: { course: schedule.courseCode }, bodyKey: "examCell.notifyPaperBody", url: "/faculty/exams" });
  return { ok: true, id: row.id, count: null };
}

const paperBound = (schoolId: string, paperId: string) => `${schoolId}|QuestionPaper|${paperId}`;

/**
 * The setter's paper, sealed at once: a PDF (at most 2 MB) and its outcome
 * map. Kept only sealed (secret-box, bound to this row); the setter may
 * replace it until it is moderated.
 */
export async function submitPaper(ctx: ActiveContext, paperId: string, input: { fileName: string; mime: string; dataBase64: string; coMap: { question: string; co: string; marks: number }[] }): Promise<ExamActionResult> {
  if (!ctx.schoolId || !ctx.membershipId || !(SETTER_ROLES as readonly string[]).includes(ctx.role ?? "")) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  if (!(await isAutonomous(ctx.schoolId))) throw new AccessError("examCell.refuseNotAutonomous");
  const p = await db.questionPaper.findFirst({ where: { id: paperId, schoolId: ctx.schoolId, setterMembershipId: ctx.membershipId } });
  if (!p) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (p.status === "MODERATED") throw new RuleRefusal("examCell.refusePaperModerated", 409);
  if (!sealingAvailable()) throw new RuleRefusal("examCell.refuseSealing", 409);
  const bytes = Buffer.from(input.dataBase64, "base64");
  if (bytes.length === 0 || bytes.length > 2 * 1024 * 1024 || bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new RuleRefusal("examCell.refusePaperFile", 422, undefined, "dataBase64");
  // Written only while the paper is still not moderated (TA-529): an upload racing the exam cell's Moderate replaced
  // the sealed body and set it back to SUBMITTED under a moderation of a text no longer stored. A new body clears any
  // earlier moderation's fields with it.
  const stored = await db.questionPaper.updateMany({ where: { id: p.id, schoolId: p.schoolId, status: { not: "MODERATED" } }, data: { status: "SUBMITTED", sealedBody: seal(bytes.toString("base64"), paperBound(p.schoolId, p.id)), fileName: input.fileName, mime: "application/pdf", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), coMapJson: writeJson(input.coMap), submittedAt: new Date(), moderatedByUserId: null, moderatedAt: null, moderationNote: null } });
  if (stored.count === 0) throw new RuleRefusal("examCell.refusePaperModerated", 409);
  await audit({ schoolId: p.schoolId, actorUserId: ctx.user.id, action: "exam.paper.submit", targetType: "QuestionPaper", targetId: p.id, meta: { sizeBytes: bytes.length, questions: input.coMap.length } });
  return { ok: true, id: p.id, count: null };
}

export async function moderatePaper(ctx: ActiveContext, paperId: string, note: string): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  assertAutonomous(cell);
  const p = await db.questionPaper.findFirst({ where: { id: paperId, schoolId: cell.schoolId }, select: { id: true, status: true } });
  if (!p) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (p.status === "ASSIGNED") throw new RuleRefusal("examCell.refusePaperNotSubmitted", 409);
  if (p.status !== "MODERATED") {
    // On the submitted paper only (TA-529); one moderated meanwhile by another press is answered as it stands.
    const moved = await db.questionPaper.updateMany({ where: { id: p.id, schoolId: cell.schoolId, status: "SUBMITTED" }, data: { status: "MODERATED", moderatedByUserId: cell.userId, moderatedAt: new Date(), moderationNote: note } });
    if (moved.count === 0) return { ok: true, id: p.id, count: null };
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.paper.moderate", targetType: "QuestionPaper", targetId: p.id });
  }
  return { ok: true, id: p.id, count: null };
}

/**
 * THE SEALED STORE, OPENED: the controller's alone, at an autonomous college,
 * straight into the response that sends it. Every opening is appended to the
 * paper's access log and audited before the bytes leave.
 */
export async function openPaper(ctx: ActiveContext, paperId: string): Promise<{ bytes: Buffer; fileName: string }> {
  const cell = await cellOf(ctx);
  assertAutonomous(cell);
  const p = await db.questionPaper.findFirst({ where: { id: paperId, schoolId: cell.schoolId } });
  if (!p) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (!p.sealedBody) throw new RuleRefusal("examCell.refusePaperNotSubmitted", 409);
  const bytes = Buffer.from(openSealed(p.sealedBody, paperBound(p.schoolId, p.id)), "base64");
  // Appended under the paper's row lock (TA-498): two openings at once each read the log as the other left it, so
  // neither line is lost; the audit row goes in the same transaction.
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "QuestionPaper" WHERE "id" = ${p.id} FOR UPDATE`;
    const now = await tx.questionPaper.findUniqueOrThrow({ where: { id: p.id }, select: { accessLogJson: true } });
    const log = [...readJsonArray<{ userId: string; at: string }>(now.accessLogJson), { userId: cell.userId, at: new Date().toISOString() }];
    await tx.questionPaper.update({ where: { id: p.id }, data: { accessLogJson: writeJson(log) } });
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.paper.open", targetType: "QuestionPaper", targetId: p.id, meta: { opens: log.length } }, tx);
  });
  return { bytes, fileName: p.fileName ?? "paper.pdf" };
}

/** The printing list of every hall: who sits there and a few spare. Its one writer (data:audit checks seated against the seats). */
export async function buildPrintingLists(ctx: ActiveContext, sessionId: string, spare: number): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  assertAutonomous(cell);
  const s = await sessionOf(cell, sessionId);
  const rooms = await db.examRoom.findMany({ where: { sessionId: s.id }, select: { id: true, scheduleId: true, _count: { select: { seats: true } } } });
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    for (const r of rooms) {
      const seated = r._count.seats;
      const count = seated > 0 ? seated + spare : 0;
      await tx.printingList.upsert({ where: { scheduleId_examRoomId: { scheduleId: r.scheduleId, examRoomId: r.id } }, create: { schoolId: cell.schoolId, sessionId: s.id, scheduleId: r.scheduleId, examRoomId: r.id, seated, spare, count }, update: { seated, spare, count } });
    }
  });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.printing.build", targetType: "ExamSession", targetId: s.id, meta: { rooms: rooms.length, spare } });
  return { ok: true, id: s.id, count: rooms.length };
}

export async function saveAllocation(ctx: ActiveContext, sessionId: string, input: { scheduleId: string; assessorMembershipId: string; bundle: string; count: number }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  assertAutonomous(cell);
  const s = await sessionOf(cell, sessionId);
  const schedule = await db.examSchedule.findFirst({ where: { id: input.scheduleId, sessionId: s.id }, select: { id: true, courseCode: true } });
  if (!schedule) throw new RuleRefusal("examCell.refuseSchedule", 422, undefined, "scheduleId");
  const assessor = await facultyAt(cell.schoolId, input.assessorMembershipId);
  const row = await db.assessmentAllocation.upsert({ where: { scheduleId_bundle: { scheduleId: schedule.id, bundle: input.bundle } }, create: { schoolId: cell.schoolId, sessionId: s.id, scheduleId: schedule.id, assessorMembershipId: assessor.id, bundle: input.bundle, count: input.count }, update: { assessorMembershipId: assessor.id, count: input.count }, select: { id: true } });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.assessment.allot", targetType: "AssessmentAllocation", targetId: row.id, meta: { bundle: input.bundle, count: input.count } });
  await notify({ userId: assessor.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyBundle", titleVars: { course: schedule.courseCode, bundle: input.bundle }, bodyKey: "examCell.notifyBundleBody", url: "/faculty/exams" });
  return { ok: true, id: row.id, count: null };
}

export async function returnAllocation(ctx: ActiveContext, allocationId: string): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  assertAutonomous(cell);
  const a = await db.assessmentAllocation.findFirst({ where: { id: allocationId, schoolId: cell.schoolId }, select: { id: true, status: true } });
  if (!a) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (a.status !== "RETURNED") {
    await db.assessmentAllocation.update({ where: { id: a.id }, data: { status: "RETURNED", returnedAt: new Date() } });
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.assessment.return", targetType: "AssessmentAllocation", targetId: a.id });
  }
  return { ok: true, id: a.id, count: null };
}

/* -------------------------------------------------------------------------- */
/* A faculty member's duties; the controller's signature; the public check      */
/* -------------------------------------------------------------------------- */

export async function myDuties(ctx: ActiveContext): Promise<ExamDuties> {
  if (!ctx.schoolId || !ctx.membershipId || (ctx.role !== "FACULTY" && ctx.role !== "HOD")) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  const me = ctx.membershipId;
  const [inv, papers, bundles, pay] = await Promise.all([
    db.invigilation.findMany({ where: { schoolId: ctx.schoolId, staffMembershipId: me }, include: { session: { select: { name: true } }, room: { select: { id: true, name: true, closedAt: true, schedule: { select: { courseCode: true, at: true } } } } }, orderBy: { room: { schedule: { at: "asc" } } } }),
    db.questionPaper.findMany({ where: { schoolId: ctx.schoolId, setterMembershipId: me }, include: { session: { select: { name: true } }, schedule: { select: { courseCode: true, at: true } } } }),
    db.assessmentAllocation.findMany({ where: { schoolId: ctx.schoolId, assessorMembershipId: me }, include: { session: { select: { name: true } }, schedule: { select: { courseCode: true } } } }),
    db.remuneration.findMany({ where: { schoolId: ctx.schoolId, staffMembershipId: me }, include: { session: { select: { name: true } } } }),
  ]);
  return {
    invigilation: inv.map((i) => ({ id: i.id, sessionName: i.session.name, courseCode: i.room.schedule.courseCode, at: i.room.schedule.at.toISOString(), roomName: i.room.name, status: i.status as "ASSIGNED" | "SWAPPED" | "DONE", examRoomId: i.room.id, hallClosed: i.room.closedAt !== null })),
    papers: papers.map((p) => ({ id: p.id, sessionName: p.session.name, courseCode: p.schedule.courseCode, at: p.schedule.at.toISOString(), status: p.status as "ASSIGNED" | "SUBMITTED" | "MODERATED" })),
    bundles: bundles.map((b) => ({ id: b.id, sessionName: b.session.name, courseCode: b.schedule.courseCode, bundle: b.bundle, count: b.count, status: b.status as "ALLOTTED" | "RETURNED" })),
    remuneration: pay.map((r) => ({ sessionName: r.session.name, kind: r.kind as "SETTER" | "MODERATOR" | "INVIGILATOR" | "ASSESSOR", count: r.count, amountPaise: r.count * r.ratePaise })),
  };
}

/** The controller's own signature, for the grade cards and transcripts they issue (the signatures module's picture rules). */
export async function saveControllerSignature(ctx: ActiveContext, image: string): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const png = pngFrom(image, SIGNATURE_LIMIT);
  await db.signatureImage.upsert({ where: { membershipId: cell.membershipId }, create: { schoolId: cell.schoolId, kind: "PERSON", membershipId: cell.membershipId, png }, update: { png, schoolId: cell.schoolId } });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "signature.set", targetType: "Membership", targetId: cell.membershipId });
  return { ok: true, id: null, count: null };
}

/**
 * THE PUBLIC CHECK of a grade card, transcript, degree or hall ticket: that
 * the paper is real, from which college, of which kind and when — never
 * whose. A grade card, transcript or degree is found by its code alone
 * (A3-journeys-21: someone typing the code by hand has no college id; the
 * row is code-readable, exam-document-check.ts). A hall ticket's printed
 * address carries the college's id beside the code, so that lookup runs
 * inside the college's fence (a signed-out caller has no tenant of their
 * own); with no college id a hall ticket's code answers "not found".
 */
export async function checkExamDocument(schoolId: string | null | undefined, code: string): Promise<ExamDocumentCheck> {
  const none: ExamDocumentCheck = { valid: false, kind: null, serial: null, schoolName: null, issuedAt: null, revokedAt: null };
  const clean = code.trim().toUpperCase();
  if (!EXAM_CODE_SHAPE.test(clean)) return none;
  const byCode = await examDocumentByCode(clean);
  if (byCode) return byCode;
  if (!schoolId || !/^c[a-z0-9]{20,}$/.test(schoolId)) return none;
  return forSchool(schoolId, async () => {
    const ticket = await db.hallTicket.findFirst({ where: { schoolId, code: clean }, select: { number: true, issuedAt: true, session: { select: { status: true } }, student: { select: { status: true, leftAt: true } } } });
    if (!ticket) return none;
    const school = await db.school.findUnique({ where: { id: schoolId }, select: { name: true } });
    // A ticket admits to the hall: one of a student who has left is not valid (TA-569), as its PDF is no longer printed (A3-S-15).
    const stillHere = ticket.student.status === "ACTIVE" && ticket.student.leftAt === null;
    return { valid: ticket.session.status !== "CLOSED" && stillHere, kind: "HALL_TICKET", serial: ticket.number, schoolName: school?.name ?? null, issuedAt: ticket.issuedAt.toISOString(), revokedAt: null, timeZone: await schoolZone(schoolId) };
  });
}

export { statusAtLeast };
