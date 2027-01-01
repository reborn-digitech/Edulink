import "server-only";
import { createHash } from "node:crypto";
import { partsGivenBy, proceeded, type CourseFigures, type ExamActionResult, type ExamAnalytics, type ExamMarksSheet, type ExamResults, type MarksPart, type MarksPlan, type PartMarks, type PartRate, type PassRateRow, type TermResultView } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { assertModuleOn } from "./modules";
import { audit } from "./audit";
import { notify, notifyGuardians } from "./notify";
import { noticeWord } from "./notice-dates";
import { getT } from "./i18n/server";
import { readJson, writeJson } from "./json";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import type { Translate } from "./i18n/dictionary";
import { fromAnEarlierSemester, withoutEarlierClass } from "./attendance-bars";
import { barredCourses, cellOf, formCourses, papersToSit, runPassRates, runView, sessionOf, statusAtLeast, takePassedPapersOff, tellPapersOff, type Cell } from "./exam-cell";
import { sessionsFirstPublished, sessionsFirstWorkedOut } from "./exam-first-published";
import { byDegreePapers } from "./degree-standing";
import { trackCoursesOf } from "./track-credits";
import { comingOut, missedIn, notEnteredIn, openedSince, openMissed, papersMissed, tellMissed } from "./exam-missed-papers";
import { analysisReader, LEAST_IN_GROUP } from "./exam-analysis-access";
import { keepUniversity, NO_UNIVERSITY, type UniversityMarks, universityOf } from "./exam-university-marks";
import { heldInRun, heldNow, heldSince, heldStamp, reasonsTold, stillToCome } from "./exam-withheld";
import { hallMarksOf } from "./exam-hall";
import { coursesOf, lockedInternalsFor, offeringsOfTerm, studentIdsOf, termsOf, type CourseFacts } from "./exam-cell-academics";
import { classFor, csvFileName, csvLine, entriesAgree, failGradeOf, examRulesSaved, gradedBy, gradingTableOf, milliText, parseResultFile, passMarkMilli, rulesOf, sgpaHundredths, sgpaNumber, tenths, termStatusOf, toMilli, type ResultFileRow } from "./exam-cell-rules";
import { totalsBeforeCorrection } from "./corrected-internals";
import { carriedParts, failedBefore, waitsForCollegeMarks, type Carry } from "./marks-carry";
import { examParts, partNames, partsCounted, rowOf, typedParts, typePart } from "./marks-entry";
import { classByMarks, courseVerdict, marksByPart, MARKS_PLAN_OPEN, partsWithoutMark, readMarksPlan, readPartMarks, readResultParts, sittingKey, type CarriedMark, type LockedMarks, type MarkRow, type MarkSources, type Sitting, type SittingKey } from "./marks-plan";
import { performanceIndex } from "./nba-rules";
import { SURVEY_MIN_RESPONSES } from "./iqac-rules";
import { internshipCreditsForTerm } from "./placement-internships";

/**
 * THE EXAM CELL'S MARKS AND RESULTS (module EXAMS, 4 October 2026).
 *
 * EXTERNAL MARKS ARE ENTERED TWICE, by two different people (the controller
 * and the office, or two controllers): the first entry is one, a second
 * person's is two, and the mark stands only when they agree. Disagreements
 * are listed until one of the two corrects theirs. An affiliated college
 * may instead import the university's result file, reconciled student by
 * student (PRN, the hall ticket's number or the roll). Internal marks are
 * never entered here: they come from the academics module's InternalLock.
 *
 * NOTHING PUBLISHED IS EDITED. A grace the principal approves, a
 * revaluation that changes a mark and a correction after publication each
 * write a NEW ExamMark row (version + 1) with its reason; the run reads the
 * highest version. A result is a ResultRun; publishing one supersedes the
 * one before, which is kept with its rows.
 */

type Tx = typeof db;
const ENTRY_ROLES = ["EXAM_CONTROLLER", "ADMIN"] as const;

/** Whether the session has ever published a result. */
async function everPublished(sessionId: string): Promise<boolean> {
  return (await db.resultRun.count({ where: { sessionId, status: { in: ["PUBLISHED", "SUPERSEDED"] } } })) > 0;
}

/**
 * THE CORRECTIONS ONE CONTROLLER MADE ALONE (correctMark). A corrected internal mark writes a CORRECTION version too
 * (internalCorrected), with the examination's own marks as they were: two people stand behind that one, whoever asked and
 * whoever agreed, so it needs no third and is not among these.
 */
async function correctionsMadeAlone(sessionId: string): Promise<{ enteredByUserId: string; createdAt: Date }[]> {
  const found = await db.examMark.findMany({ where: { sessionId, source: "CORRECTION" }, select: { studentMembershipId: true, courseId: true } });
  if (!found.length) return [];
  const versions = await db.examMark.findMany({ where: { sessionId, studentMembershipId: { in: found.map((m) => m.studentMembershipId) }, courseId: { in: found.map((m) => m.courseId) } }, select: { studentMembershipId: true, courseId: true, version: true, source: true, externalMilli: true, absent: true, partsJson: true, enteredByUserId: true, createdAt: true } });
  const at = new Map(versions.map((m) => [`${sittingKey(m)}|${m.version}`, m]));
  const byPart = (m: { partsJson: string | null }) => Object.entries(readPartMarks(m.partsJson) ?? {}).map(([key, p]) => `${key}:${p.absent ? "AB" : p.milli}`).sort().join();
  return versions.filter((m) => {
    if (m.source !== "CORRECTION") return false;
    const before = at.get(`${sittingKey(m)}|${m.version - 1}`);
    return !before || before.externalMilli !== m.externalMilli || before.absent !== m.absent || (before.partsJson !== null && byPart(before) !== byPart(m));
  });
}

/**
 * Whether a draft run of the session is the principal's to publish, as publishRun decides it: after a publication, or
 * before the first one once a controller's own correction stands (TA-560). The results page draws Publish for the one who may press it.
 */
export async function publishNeedsPrincipal(ctx: ActiveContext, sessionId: string): Promise<boolean> {
  const s = await sessionOf(await cellOf(ctx, "read"), sessionId);
  return (await everPublished(s.id)) || (await correctionsMadeAlone(s.id)).length > 0;
}

/**
 * The students of a sheet whose mark the correction form may take, as correctMark allows it (TA-560): every one after
 * a publication; before it, while marks are taken, only those a later version (an approved grace) stands over, whose
 * double entry is closed to them; none otherwise.
 */
export function correctableRows<R extends { version: number }>(sheet: { published: boolean; rows: readonly R[] }, status: string): R[] {
  if (sheet.published) return [...sheet.rows];
  return status === "CONDUCT" || status === "ASSESSMENT" ? sheet.rows.filter((r) => r.version > 1) : [];
}

/** The latest version of each (course, student) mark in a session, with its marks by part where the course has a table of its own. */
async function latestMarks(sessionId: string, courseId?: string) {
  const found = await db.examMark.findMany({ where: { sessionId, ...(courseId ? { courseId } : {}) }, orderBy: { version: "asc" } });
  const rows = found.map((r) => ({ ...r, parts: readPartMarks(r.partsJson) }));
  const latest = new Map<string, (typeof rows)[number]>();
  const first = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const k = `${r.courseId}|${r.studentMembershipId}`;
    latest.set(k, r);
    if (r.version === 1) first.set(k, r);
  }
  return { latest, first };
}

/**
 * What a session's marks and unfair-means decisions are at this moment, as one comparable string (TA-063): how many
 * mark rows and when the last was written, how many decisions and when the last was taken, and whose results are held
 * back, and which corrections of the college's marks were agreed to. Read before a run reads
 * the marks and again under the session's lock, so a change in between refuses the run instead of being missed.
 */
async function marksStamp(client: Tx, sessionId: string): Promise<string> {
  const m = await client.examMark.aggregate({ where: { sessionId }, _count: { _all: true }, _max: { updatedAt: true } });
  const d = await client.malpractice.aggregate({ where: { sessionId }, _count: { decision: true }, _max: { decidedAt: true } });
  return `${m._count._all}|${m._max.updatedAt?.getTime() ?? 0}|${d._count.decision}|${d._max.decidedAt?.getTime() ?? 0}|${await heldStamp(client, sessionId)}|${await correctedStamp(client, sessionId)}`;
}

/** The corrections of internal marks agreed to for the students of a session (internal-corrections.ts), as a part of that string: a run reads the college's totals they change. */
async function correctedStamp(client: Tx, sessionId: string): Promise<string> {
  const c = await client.internalCorrection.aggregate({ where: { status: "AGREED", student: { examForms: { some: { sessionId } } } }, _count: { _all: true }, _max: { decidedAt: true } });
  return `${c._count._all}|${c._max.decidedAt?.getTime() ?? 0}`;
}

/**
 * THE DRAFTS THAT THE MARKS HAVE OVERTAKEN, by their session. A DRAFT stands for the marks as the run read them (TA-063): a
 * grace approved, an entry changed, a correction or a revaluation written, an unfair-means case decided, somebody held back
 * or released, or an internal mark of the run corrected after it was computed is left out of it, so it cannot be published
 * and is computed again. Both stamps of a mark are compared, the database's and the client's.
 * Asked by the publication, and by the lines that tell whether a correction waits for a run or only for its publication.
 */
export async function draftsOvertaken(client: Tx, drafts: readonly { id: string; schoolId: string; sessionId: string; computedAt: Date }[]): Promise<Set<string>> {
  const overtaken = new Set<string>();
  for (const { id, schoolId, sessionId, computedAt } of drafts) {
    const after = { gt: computedAt };
    const written = (await client.examMark.count({ where: { sessionId, OR: [{ createdAt: after }, { updatedAt: after }] } })) + (await client.malpractice.count({ where: { sessionId, decidedAt: after } }));
    const corrected = await client.internalCorrection.findMany({ where: { schoolId, status: "AGREED", decidedAt: after }, select: { studentMembershipId: true, offering: { select: { courseId: true } } } });
    const inRun = corrected.length ? await client.courseResult.count({ where: { runId: id, OR: corrected.map((c) => ({ studentMembershipId: c.studentMembershipId, courseId: c.offering.courseId })) } }) : 0;
    if (written + inRun > 0 || (await heldSince(client, sessionId, computedAt))) overtaken.add(sessionId);
  }
  return overtaken;
}

type SchemeFacts = Pick<CourseFacts, "schemeId" | "schemeName" | "rules" | "table" | "rulesSaved">;
/**
 * EACH STUDENT'S OWN SCHEME, the one of their programme and year. How many failed papers go up (ATKT) and what makes a
 * class are its limits, whichever course stands first on the form: an old paper may be another scheme's.
 */
export async function ownSchemesOf(schoolId: string, studentIds: readonly string[], client: Tx = db): Promise<Map<string, SchemeFacts>> {
  if (studentIds.length === 0) return new Map();
  const seats = await client.studentProgramme.findMany({ where: { schoolId, studentMembershipId: { in: [...new Set(studentIds)] } }, select: { studentMembershipId: true, schemeId: true, scheme: { select: { name: true, passingRules: true, gradingTable: true } } } });
  const facts = new Map<string, SchemeFacts>();
  for (const s of seats) if (!facts.has(s.schemeId)) facts.set(s.schemeId, { schemeId: s.schemeId, schemeName: s.scheme.name, rules: rulesOf(s.scheme.passingRules), table: gradingTableOf(s.scheme.gradingTable), rulesSaved: examRulesSaved(s.scheme.passingRules) });
  return new Map(seats.map((s) => [s.studentMembershipId, facts.get(s.schemeId)!]));
}

/** What a run grades by, beside the marks: the courses with their tables, the students' own schemes, what each student carries from an earlier result into a course with a table, and, where a class goes by the percentage of marks, who failed what before. */
type Ground = { courses: ReadonlyMap<string, CourseFacts>; own: ReadonlyMap<string, SchemeFacts>; carry: ReadonlyMap<string, Carry>; failed: ReadonlySet<SittingKey> };
type Sat = Sitting & { kind: string };
async function groundOf(client: Tx, schoolId: string, sessionId: string, sat: readonly Sat[], studentIds: readonly string[]): Promise<Ground> {
  const courses = await coursesOf(schoolId, sat.map((x) => x.courseId), client);
  const own = await ownSchemesOf(schoolId, studentIds, client);
  const byTable = [...courses.values()].some((k) => k.plan);
  const byPercent = [...courses.values(), ...own.values()].some((k) => k.rules.classBy === "PERCENT");
  return {
    courses,
    own,
    carry: byTable ? await carriedParts(schoolId, sessionId, sat, client) : new Map(),
    failed: byPercent ? await failedBefore(schoolId, sessionId, sat.filter((x) => x.kind === "REGULAR"), client) : new Set(),
  };
}

/**
 * The ground of these results as a short stamp a run keeps, since each of it can change until a result is published:
 * the figures of the schemes (EXAM-02), the table of each course that has one, and the earlier results that marks were
 * carried from or a class was refused for. Where there is none of the last three the stamp is of the schemes alone,
 * letter for letter as before them, so that a draft made before them still publishes.
 */
function groundStamp(g: Ground, sat: readonly Sat[], studentIds: readonly string[]): string {
  const byKey = (a: readonly [string, ...unknown[]], b: readonly [string, ...unknown[]]) => (a[0] < b[0] ? -1 : 1);
  const courses = [...new Set(sat.map((x) => x.courseId))].flatMap((id) => g.courses.get(id) ?? []);
  // The scheme's own figures, not a course's: one with its own table reads its own maximums in `rules`.
  const graded = [...courses.map((k) => ({ ...k, rules: k.schemeRules })), ...studentIds.flatMap((id) => g.own.get(id) ?? [])];
  const schemes = [...new Map(graded.map((k) => [k.schemeId, gradedBy(k.rules, k.table)]))].sort(byKey);
  const tables = courses.flatMap((k) => (k.plan ? [[k.id, k.plan] as const] : [])).sort(byKey);
  const carried = sat.flatMap((x) => {
    const c = g.carry.get(sittingKey(x));
    return c?.last ? [[sittingKey(x), c.last.runId, Object.entries(c.carried).map(([part, m]) => [part, m.from.runId] as const).sort(byKey)] as const] : [];
  }).sort(byKey);
  const failed = graded.some((k) => k.rules.classBy === "PERCENT") ? sat.filter((x) => x.kind === "REGULAR").map(sittingKey).filter((k) => g.failed.has(k)).sort() : [];
  const more = [tables, carried, failed];
  return createHash("sha256").update(JSON.stringify(more.some((x) => x.length > 0) ? [schemes, ...more] : schemes)).digest("hex").slice(0, 16);
}

/**
 * The papers these students had already PASSED, by `${studentMembershipId}|${courseId}`, in a session whose result came
 * out before this one's. A paper passed on revaluation after the repeat session's forms were locked is one: the
 * student need not sit it again, and staying away must not fail it.
 */
async function passedBefore(schoolId: string, sessionId: string, studentIds: string[], courseIds: string[]): Promise<Set<string>> {
  if (studentIds.length === 0 || courseIds.length === 0) return new Set();
  const rows = await db.courseResult.findMany({ where: { schoolId, status: "PASS", studentMembershipId: { in: studentIds }, courseId: { in: courseIds }, run: { status: "PUBLISHED", sessionId: { not: sessionId } } }, select: { studentMembershipId: true, courseId: true, run: { select: { sessionId: true } } } });
  const first = await sessionsFirstPublished([sessionId, ...rows.map((r) => r.run.sessionId)]);
  const own = first.get(sessionId) ?? Infinity;
  return new Set(rows.filter((r) => (first.get(r.run.sessionId) ?? 0) < own).map((r) => `${r.studentMembershipId}|${r.courseId}`));
}

/** The approved forms of a session that carry a course, by student. */
async function sittingFor(sessionId: string, courseId: string, client: Tx = db) {
  const forms = await client.examForm.findMany({ where: { sessionId, status: "APPROVED" }, select: { id: true, studentMembershipId: true, coursesJson: true, student: { select: { studentCode: true, user: { select: { name: true } } } }, ticket: { select: { number: true, universitySeatNo: true } } } });
  return forms.filter((f) => papersToSit(f.coursesJson).some((c) => c.courseId === courseId)).sort((a, b) => (a.student.studentCode ?? a.student.user.name).localeCompare(b.student.studentCode ?? b.student.user.name));
}

async function courseIn(cell: Pick<Cell, "schoolId">, courseId: string): Promise<CourseFacts> {
  const c = (await coursesOf(cell.schoolId, [courseId])).get(courseId);
  if (!c) throw new RuleRefusal("examCell.refuseCourse", 422, undefined, "courseId");
  return c;
}

/* -------------------------------------------------------------------------- */
/* The sheet and the double entry                                               */
/* -------------------------------------------------------------------------- */

export async function marksSheet(ctx: ActiveContext, sessionId: string, courseId: string): Promise<ExamMarksSheet> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  const course = await courseIn(cell, courseId);
  const [sitting, marks, locks, published, halls] = await Promise.all([sittingFor(s.id, course.id), latestMarks(s.id, course.id), lockedInternalsFor(cell.schoolId, [course.id]).then((all) => withoutEarlierClass(cell.schoolId, s.termId, all)), everPublished(s.id), hallMarksOf(s.id, course.id)]);
  const mayType = (ENTRY_ROLES as readonly string[]).includes(ctx.role ?? "") && (!course.plan || examParts(course.plan).length > 0);
  const toCome = published && mayType ? await stillToCome(db, s.id) : new Set<string>();
  const internals = new Map([...locks].map(([k, v]) => [k, v.milli]));
  const users = [...new Set([...marks.first.values()].flatMap((m) => [m.entry1ByUserId, m.entry2ByUserId, ...Object.values(m.parts ?? {}).flatMap((p) => [p.entry1?.byUserId, p.entry2?.byUserId])]).filter((x): x is string => Boolean(x)))];
  const names = new Map((users.length ? await db.user.findMany({ where: { id: { in: users } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  const { plan } = course;
  const carries = plan ? await carriedParts(cell.schoolId, s.id, sitting.map((f) => ({ studentMembershipId: f.studentMembershipId, courseId: course.id }))) : null;
  let mismatches = 0;
  const rows = sitting.map((f) => {
    const k = `${course.id}|${f.studentMembershipId}`;
    const latest = marks.latest.get(k);
    const first = marks.first.get(k);
    const both = Boolean(first?.entry1ByUserId && first?.entry2ByUserId);
    const hall = halls.get(f.studentMembershipId);
    if (latest && !latest.matched && both) mismatches += 1;
    // ⚠ THE LOCK'S OWN KEY (QA-09, 24 Oct 2026): `lockedInternalsFor` keys a lock `<student>|<course>`, the reverse of the
    // marks' key above. Looked up under `k`, every locked internal read null and unlocked, so the sheet disagreed with
    // the run and the controller could not see which courses had no internals (how QA-05 went unseen).
    const locked = internals.get(`${f.studentMembershipId}|${course.id}`);
    if (plan) {
      const byPart = partsOfRow(plan, carries!.get(sittingKey({ studentMembershipId: f.studentMembershipId, courseId: course.id }))!, { first, latest }, ctx.user.id, names);
      mismatches += byPart.mismatched;
      return { studentMembershipId: f.studentMembershipId, name: f.student.user.name, code: f.student.studentCode, ticket: f.ticket?.universitySeatNo ?? f.ticket?.number ?? null, internalMilli: latest?.internalMilli ?? locked ?? null, internalLocked: locked !== undefined, ...byPart.row, version: latest?.version ?? 0, source: (latest?.source as ExamMarksSheet["rows"][number]["source"]) ?? null, ...(toCome.has(f.studentMembershipId) ? { open: true } : {}), ...(hall ? { hall } : {}) };
    }
    return {
      studentMembershipId: f.studentMembershipId,
      name: f.student.user.name,
      code: f.student.studentCode,
      ticket: f.ticket?.universitySeatNo ?? f.ticket?.number ?? null,
      internalMilli: latest?.internalMilli ?? locked ?? null,
      internalLocked: locked !== undefined,
      // BLIND until both have entered (campaign S-23): an entry's value is shown to its own author
      // alone while the other entry is missing, so the second entrant cannot copy the first. Once
      // both stand, both are shown, which is what settling a mismatch needs.
      entry1: first?.entry1ByUserId ? (both || first.entry1ByUserId === ctx.user.id ? { milli: first.entry1Milli, absent: first.entry1Absent, by: names.get(first.entry1ByUserId) ?? "—" } : { milli: null, absent: false, by: names.get(first.entry1ByUserId) ?? "—" }) : null,
      entry2: first?.entry2ByUserId ? (both || first.entry2ByUserId === ctx.user.id ? { milli: first.entry2Milli, absent: first.entry2Absent, by: names.get(first.entry2ByUserId) ?? "—" } : { milli: null, absent: false, by: names.get(first.entry2ByUserId) ?? "—" }) : null,
      externalMilli: latest?.matched ? latest.externalMilli : null,
      absent: Boolean(latest?.matched && latest.absent),
      matched: Boolean(latest?.matched),
      graceMilli: latest?.graceMilli ?? 0,
      version: latest?.version ?? 0,
      source: (latest?.source as ExamMarksSheet["rows"][number]["source"]) ?? null,
      ...(toCome.has(f.studentMembershipId) ? { open: true } : {}), ...(hall ? { hall } : {}),
    };
  });
  const canEnter = mayType && !published && (s.status === "CONDUCT" || s.status === "ASSESSMENT");
  return { ...(plan ? { parts: examParts(plan).map((p) => ({ key: p.key, name: p.name, short: p.short, kind: p.kind, head: p.head, maxMilli: p.max * 1000, minPercent: p.minPercent })) } : {}), courseId: course.id, code: course.code, name: course.name, externalMaxMilli: course.rules.externalMax * 1000, internalMaxMilli: course.rules.internalMax * 1000, published, canEnter, rows, mismatches };
}

type SheetRow = ExamMarksSheet["rows"][number];
type StoredMark = Awaited<ReturnType<typeof latestMarks>>["latest"] extends Map<string, infer M> ? M : never;
/**
 * A student's row on the sheet of a course with its own table: each examination part with its two entries, or the mark
 * carried from an earlier session. The external is every part's, the carried ones with it, and is shown once all stand.
 * The row's own two entries are filled only where there is one part, for a phone that knows no parts.
 */
function partsOfRow(plan: MarksPlan, carry: Carry, m: { first: StoredMark | undefined; latest: StoredMark | undefined }, me: string, names: ReadonlyMap<string, string>): { mismatched: number; row: Pick<SheetRow, "entry1" | "entry2" | "externalMilli" | "absent" | "matched" | "graceMilli" | "parts"> } {
  const [typed, now] = [typedParts(plan, m.first), typedParts(plan, m.latest)];
  const parts = examParts(plan).map((p): NonNullable<SheetRow["parts"]>[number] => {
    const won = carry.carried[p.key];
    if (won) return { key: p.key, entry1: null, entry2: null, milli: won.milli, absent: false, matched: true, graceMilli: won.graceMilli, carried: { milli: won.milli, sessionName: won.from.sessionName } };
    const { entry1 = null, entry2 = null } = typed[p.key] ?? {};
    // Blind part by part, as the whole sheet is (campaign S-23): until both have typed it, a figure is its own author's.
    const shown = (e: typeof entry1) => e && { ...((entry1 && entry2) || e.byUserId === me ? { milli: e.milli, absent: e.absent } : { milli: null, absent: false }), by: names.get(e.byUserId) ?? "—" };
    const mark = now[p.key];
    return { key: p.key, entry1: shown(entry1), entry2: shown(entry2), milli: mark?.matched ? mark.milli : null, absent: Boolean(mark?.matched && mark.absent), matched: Boolean(mark?.matched), graceMilli: mark?.graceMilli ?? 0, carried: null };
  });
  const row = rowOf(now, carry.sit);
  const won = Object.values(carry.carried).reduce((a, w) => a + w.milli, 0);
  const matched = parts.length > 0 && row.matched;
  const one = parts.length === 1 ? parts[0]! : null;
  return {
    mismatched: partsCounted(now, carry.sit).mismatched,
    row: { entry1: one?.entry1 ?? null, entry2: one?.entry2 ?? null, externalMilli: matched && !row.absent ? (row.externalMilli ?? 0) + won : null, absent: matched && row.absent, matched, graceMilli: parts.reduce((a, p) => a + p.graceMilli, 0), parts },
  };
}

/**
 * One person's entry of a course's external marks. The first person to
 * enter a student's mark writes entry one; anyone else, entry two; either
 * may correct their own; a third person is refused while both stand. The
 * mark stands (matched) only when the two agree. Before publication only
 * (after it, a change is a correction with a reason), but for a student whose
 * result was held back and is still to come. A course with its own
 * table of marks is typed part by part (`enterParts`).
 */
export async function enterMarks(ctx: ActiveContext, sessionId: string, input: { courseId: string; entries: MarkEntry[] }): Promise<{ matched: number; mismatched: number; pending: number }> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !(ENTRY_ROLES as readonly string[]).includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  const cell = { schoolId: ctx.schoolId };
  const s = await sessionOf(cell, sessionId);
  const asked = input.entries.map((e) => e.studentMembershipId);
  await refuseEntryNow(db, s, asked);
  const course = await courseIn(cell, input.courseId);
  const sat = await sittingFor(s.id, course.id);
  const sitting = new Set(sat.map((f) => f.studentMembershipId));
  const names = new Map(sat.map((f) => [f.studentMembershipId, f.student.user.name]));
  const me = ctx.user.id;
  if (course.plan) return enterParts(s, course, course.plan, names, me, input.entries);
  const parsed = input.entries.map((e, i) => {
    if (!sitting.has(e.studentMembershipId)) throw new RuleRefusal("examCell.refuseNotSitting", 422, undefined, "entries");
    if (e.partKey) throw new RuleRefusal("examCell.refusePartUnknown", 422, { part: e.partKey }, "entries");
    if (e.absent) return { studentMembershipId: e.studentMembershipId, milli: null as number | null, absent: true };
    const milli = e.marks === null ? null : toMilli(e.marks, course.rules.externalMax);
    if (milli === null) throw new RuleRefusal("examCell.refuseMarksRangeOf", 422, { name: names.get(e.studentMembershipId) ?? "—", max: course.rules.externalMax }, `entries.${i}.marks`);
    return { studentMembershipId: e.studentMembershipId, milli, absent: false };
  });
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // Two people keying the same sheet at once is the double-entry design's normal case (QA-10): the
    // session row is taken first, as runResults and publishRun take it, so the second waits, reads the
    // first's version-1 rows and becomes entry two instead of colliding on the version-1 unique key.
    // The status and the publication are read again under the lock (a run or a publish may have landed).
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    await refuseEntryNow(tx, await tx.examSession.findUniqueOrThrow({ where: { id: s.id }, select: { id: true, status: true } }), asked);
    await holdTables(tx, s.schoolId, [course]);
    await refuseTakenOff(tx, s.id, course.id, parsed.map((e) => e.studentMembershipId));
    for (const e of parsed) {
      const rows = await tx.examMark.findMany({ where: { sessionId: s.id, courseId: course.id, studentMembershipId: e.studentMembershipId }, orderBy: { version: "asc" } });
      const v1 = rows[0];
      if (!v1) {
        await tx.examMark.create({ data: { schoolId: s.schoolId, sessionId: s.id, courseId: course.id, studentMembershipId: e.studentMembershipId, source: "DOUBLE_ENTRY", entry1Milli: e.milli, entry1Absent: e.absent, entry1ByUserId: me, entry1At: new Date(), enteredByUserId: me } });
        continue;
      }
      if (v1.source === "IMPORT") throw new RuleRefusal("examCell.refuseImported", 409);
      if (rows.length > 1) throw new RuleRefusal("examCell.refuseLaterVersion", 409);
      let data: Record<string, unknown>;
      let one = { milli: v1.entry1Milli, absent: v1.entry1Absent };
      let two = { milli: v1.entry2Milli, absent: v1.entry2Absent };
      if (v1.entry1ByUserId === me) {
        data = { entry1Milli: e.milli, entry1Absent: e.absent, entry1At: new Date() };
        one = { milli: e.milli, absent: e.absent };
      } else if (!v1.entry2ByUserId || v1.entry2ByUserId === me) {
        data = { entry2Milli: e.milli, entry2Absent: e.absent, entry2ByUserId: me, entry2At: new Date() };
        two = { milli: e.milli, absent: e.absent };
      } else throw new RuleRefusal("examCell.refuseThirdEntrant", 409);
      const second = Boolean(data.entry2ByUserId ?? v1.entry2ByUserId);
      const agree = second && entriesAgree(one, two);
      await tx.examMark.update({ where: { id: v1.id }, data: { ...data, matched: agree, externalMilli: agree ? (one.absent ? null : one.milli) : null, absent: agree ? one.absent : false } });
    }
  });
  await audit({ schoolId: s.schoolId, actorUserId: me, action: "exam.marks.enter", targetType: "ExamSession", targetId: s.id, meta: { courseId: course.id, entries: parsed.length } });
  const sheetRows = await latestMarks(s.id, course.id);
  let matched = 0;
  let mismatched = 0;
  for (const [k, m] of sheetRows.latest) {
    if (!sitting.has(k.split("|")[1]!)) continue;
    if (m.matched) matched += 1;
    else if (sheetRows.first.get(k)?.entry2ByUserId) mismatched += 1;
  }
  return { matched, mismatched, pending: Math.max(0, sitting.size - matched - mismatched) };
}

type MarkEntry = { studentMembershipId: string; marks: number | null; absent: boolean; partKey?: string | null };

/** Whether these students' marks are typed now: while the marks are taken and nothing is out, and after a publication for those alone whose results it left to come. */
async function refuseEntryNow(client: Tx, s: { id: string; status: string }, students: readonly string[]): Promise<void> {
  const published = (await client.resultRun.count({ where: { sessionId: s.id, status: { in: ["PUBLISHED", "SUPERSEDED"] } } })) > 0;
  if (!published && s.status !== "CONDUCT" && s.status !== "ASSESSMENT") throw new RuleRefusal("examCell.refuseMarksNow", 409);
  if (!published) return;
  const toCome = await stillToCome(client, s.id);
  if (students.length === 0 || students.some((id) => !toCome.has(id))) throw new RuleRefusal("examCell.refusePublishedUseCorrection", 409);
}

/** Read again under the session's lock: a paper taken off its form a moment ago (takeLatePaperBack) gets no mark, which would stand for a paper nobody sits. */
async function refuseTakenOff(tx: Tx, sessionId: string, courseId: string, students: Iterable<string>): Promise<void> {
  const sitting = new Set((await sittingFor(sessionId, courseId, tx)).map((f) => f.studentMembershipId));
  for (const id of students) if (!sitting.has(id)) throw new RuleRefusal("examCell.refuseNotSitting", 422, undefined, "entries");
}

/**
 * The courses' rows, taken after the session's as a publication takes them, and their tables read again: one the office
 * saved since they were read is not filled with marks of the old. From here the save waits, and then sees the marks.
 */
async function holdTables(tx: Tx, schoolId: string, courses: readonly CourseFacts[]): Promise<void> {
  if (courses.length === 0) return;
  const rows = await tx.$queryRaw<{ id: string; marksPlan: string | null }[]>`SELECT "id", "marksPlan" FROM "Course" WHERE "schoolId" = ${schoolId} AND "id" = ANY(${courses.map((k) => k.id)}) ORDER BY "id" FOR SHARE`;
  const now = new Map(rows.map((r) => [r.id, readMarksPlan(r.marksPlan)]));
  const changed = courses.find((k) => JSON.stringify(now.get(k.id) ?? null) !== JSON.stringify(k.plan));
  if (changed) throw new RuleRefusal("examCell.refuseTableChanged", 409, { course: changed.code });
}

/**
 * The same entry for a course with its own table: each mark is one examination part's, typed by two people on their
 * own days, and a slip in one part leaves the others standing. The row stands, with its sum, once every part sat now
 * does. A part carried from an earlier session is refused by name. The answer counts parts.
 */
async function enterParts(s: { id: string; schoolId: string }, course: CourseFacts, plan: MarksPlan, names: ReadonlyMap<string, string>, me: string, entries: readonly MarkEntry[]): Promise<{ matched: number; mismatched: number; pending: number }> {
  const exam = examParts(plan);
  if (exam.length === 0) throw new RuleRefusal("examCell.refuseNoExamPart", 409);
  const keyed = [...names.keys()].map((studentMembershipId) => ({ studentMembershipId, courseId: course.id }));
  const carries = await carriedParts(s.schoolId, s.id, keyed);
  const carryOf = (studentMembershipId: string): Carry => carries.get(sittingKey({ studentMembershipId, courseId: course.id }))!;
  const typed = new Map<string, { key: string; milli: number | null; absent: boolean }[]>();
  for (const [i, e] of entries.entries()) {
    if (!names.has(e.studentMembershipId)) throw new RuleRefusal("examCell.refuseNotSitting", 422, undefined, "entries");
    // An older phone names no part: that is the one part, and with several nobody can say which.
    if (!e.partKey && exam.length > 1) throw new RuleRefusal("examCell.refusePartNeeded", 422, { parts: partNames(exam) }, "entries");
    const part = e.partKey ? exam.find((p) => p.key === e.partKey) : exam[0];
    if (!part) throw new RuleRefusal("examCell.refusePartUnknown", 422, { part: plan.parts.find((p) => p.key === e.partKey)?.name ?? e.partKey! }, "entries");
    const won = carryOf(e.studentMembershipId).carried[part.key];
    if (won) throw new RuleRefusal("examCell.refusePartCarried", 409, { part: part.name, session: won.from.sessionName }, "entries");
    const milli = e.absent || e.marks === null ? null : toMilli(e.marks, part.max);
    if (!e.absent && milli === null) throw new RuleRefusal("examCell.refusePartRange", 422, { name: names.get(e.studentMembershipId)!, part: part.name, max: part.max }, `entries.${i}.marks`);
    typed.set(e.studentMembershipId, [...(typed.get(e.studentMembershipId) ?? []), { key: part.key, milli, absent: e.absent }]);
  }
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // The session first, as enterMarks takes it, then the marks' own rows: partsJson is read, changed and written
    // whole, so two people on two parts of one student take turns and neither loses the other's entry.
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    await refuseEntryNow(tx, await tx.examSession.findUniqueOrThrow({ where: { id: s.id }, select: { id: true, status: true } }), [...typed.keys()]);
    await holdTables(tx, s.schoolId, [course]);
    await refuseTakenOff(tx, s.id, course.id, typed.keys());
    await tx.$queryRaw`SELECT "id" FROM "ExamMark" WHERE "sessionId" = ${s.id} AND "courseId" = ${course.id} ORDER BY "id" FOR UPDATE`;
    const at = new Date();
    for (const [studentMembershipId, marks] of typed) {
      const rows = await tx.examMark.findMany({ where: { sessionId: s.id, courseId: course.id, studentMembershipId }, orderBy: { version: "asc" } });
      const v1 = rows[0];
      if (v1?.source === "IMPORT") throw new RuleRefusal("examCell.refuseImported", 409);
      if (rows.length > 1) throw new RuleRefusal("examCell.refuseLaterVersion", 409);
      const parts: PartMarks = { ...typedParts(plan, v1 && { ...v1, parts: readPartMarks(v1.partsJson) }) };
      for (const m of marks) {
        const part = typePart(parts[m.key], m, me, at);
        if (!part) throw new RuleRefusal("examCell.refuseThirdEntrant", 409);
        parts[m.key] = part;
      }
      const data = { partsJson: JSON.stringify(parts), ...rowOf(parts, carryOf(studentMembershipId).sit) };
      if (v1) await tx.examMark.update({ where: { id: v1.id }, data });
      else await tx.examMark.create({ data: { schoolId: s.schoolId, sessionId: s.id, courseId: course.id, studentMembershipId, source: "DOUBLE_ENTRY", enteredByUserId: me, ...data } });
    }
  });
  await audit({ schoolId: s.schoolId, actorUserId: me, action: "exam.marks.enter", targetType: "ExamSession", targetId: s.id, meta: { courseId: course.id, entries: entries.length } });
  const { latest } = await latestMarks(s.id, course.id);
  let [expected, matched, mismatched] = [0, 0, 0];
  for (const studentMembershipId of names.keys()) {
    const { sit } = carryOf(studentMembershipId);
    const counted = partsCounted(typedParts(plan, latest.get(`${course.id}|${studentMembershipId}`)), sit);
    expected += sit.length;
    matched += counted.matched;
    mismatched += counted.mismatched;
  }
  return { matched, mismatched, pending: expected - matched - mismatched };
}

/**
 * THE UNIVERSITY'S RESULT FILE (exam-cell-rules.ts `parseResultFile`),
 * reconciled student by student — the PRN, else the hall ticket's number,
 * else the roll — and course by code among the session's papers. Before
 * publication an imported row is written or rewritten in place; after it, a
 * differing row is a new version. Rows that match nobody are listed. The
 * file's own total and grade are kept beside the marks to be compared
 * (exam-university-marks.ts), and change nothing. The
 * lines of a course with its own table are put together student by student
 * (`gatherParts`, `importParts`).
 *
 * An internal mark in the file that was the college's own total before an agreed correction is the wrong total copied:
 * the corrected one is written in its place, and the answer names the line (`internalsKept`).
 */
export async function importMarks(ctx: ActiveContext, sessionId: string, textIn: string): Promise<{ created: number; updated: number; unchanged: number; unmatched: { line: number; key: string; reason: string }[]; universityKept?: number; totalsUnread?: number[]; internalsKept?: number[] }> {
  const cell = await cellOf(ctx);
  // The university's file is an affiliated college's: at an autonomous college one controller's
  // paste would stand as matched marks with no second entrant, over the HOD's internal lock (campaign S-10).
  if (cell.autonomous) throw new AccessError("examCell.refuseImportAutonomous");
  const s = await sessionOf(cell, sessionId);
  if (!statusAtLeast(s.status, "CONDUCT")) throw new RuleRefusal("examCell.refuseMarksNow", 409);
  const t = await getT();
  const file = parseResultFile(textIn);
  const forms = await db.examForm.findMany({ where: { sessionId: s.id, status: "APPROVED" }, select: { studentMembershipId: true, coursesJson: true, student: { select: { studentCode: true } }, ticket: { select: { number: true, universitySeatNo: true } } } });
  const ids = await studentIdsOf(cell.schoolId, forms.map((f) => f.studentMembershipId));
  const byKey = new Map<string, (typeof forms)[number]>();
  // Two forms whose PRNs fold to one key (zzv2026001 and ZZV2026001, or one PRN entered twice) name nobody (TA-531):
  // their rows are left unmatched rather than all landing on the later form.
  const twice = new Set<string>();
  for (const f of forms) {
    const prn = ids.get(f.studentMembershipId)?.prn;
    const pKey = prn ? `P:${prn.toUpperCase()}` : null;
    if (pKey && byKey.has(pKey) && byKey.get(pKey)!.studentMembershipId !== f.studentMembershipId) twice.add(pKey);
    if (pKey) byKey.set(pKey, f);
    if (f.ticket) byKey.set(`S:${f.ticket.number.toUpperCase()}`, f);
    if (f.student.studentCode) byKey.set(`S:${f.student.studentCode.toUpperCase()}`, f);
  }
  for (const k of twice) byKey.delete(k);
  // Last, so that in the university's own file its number names its student even where it is another student's roll here.
  for (const f of forms) if (f.ticket?.universitySeatNo) byKey.set(`S:${f.ticket.universitySeatNo.toUpperCase()}`, f);
  const courses = await coursesOf(cell.schoolId, forms.flatMap((f) => papersToSit(f.coursesJson).map((c) => c.courseId)));
  const byCode = new Map([...courses.values()].map((c) => [c.code.toUpperCase(), c]));
  const published = await everPublished(s.id);
  const unmatched: { line: number; key: string; reason: string }[] = file.bad.map((b) => ({ line: b.line, key: b.key, reason: t(b.reason === "columns" ? "examCell.importBadColumns" : "examCell.importBadMarks") }));
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let kept = 0;
  const inParts = forms.flatMap((f) => papersToSit(f.coursesJson).filter((c) => courses.get(c.courseId)?.plan).map((c) => ({ studentMembershipId: f.studentMembershipId, courseId: c.courseId })));
  const carries = inParts.length ? await carriedParts(cell.schoolId, s.id, inParts) : new Map<string, Carry>();
  // Whether grace still makes a pass is asked of the whole course, so the college's own marks are read with the file's.
  const locks = await locksForRun(cell.schoolId, s.id, [...courses.values()]);
  const internalsKept: number[] = [];
  const byStudent = new Map<string, PartLine[]>();
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // The same session lock as enterMarks (QA-10), so an import and a first entry never both write version 1.
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    await holdTables(tx, s.schoolId, [...courses.values()]);
    const formerly = await totalsBeforeCorrection(tx, { schoolId: s.schoolId, sessionId: s.id }, locks, forms.map((f) => f.studentMembershipId), [...courses.keys()]);
    /** The corrected total, where the file's internal mark is the college's own from before the correction. */
    const correctedOf = (sitting: Sitting, milli: number | null) => (milli === null ? undefined : formerly.get(sittingKey(sitting))?.get(milli));
    // The papers as they stand now: one taken off its form since they were read is listed as unmatched.
    const papersNow = new Map((await tx.examForm.findMany({ where: { sessionId: s.id }, select: { studentMembershipId: true, coursesJson: true } })).map((f) => [f.studentMembershipId, f.coursesJson]));
    for (const f of forms) f.coursesJson = papersNow.get(f.studentMembershipId) ?? f.coursesJson;
    for (const r of file.rows) {
      const key = [r.prn || r.seatNo, r.courseCode, ...(r.part ? [r.part.name] : [])].join("/");
      const form = (r.prn ? byKey.get(`P:${r.prn.toUpperCase()}`) : undefined) ?? (r.seatNo ? byKey.get(`S:${r.seatNo.toUpperCase()}`) : undefined);
      if (!form) {
        unmatched.push({ line: r.line, key, reason: t("examCell.importNoStudent") });
        continue;
      }
      const course = byCode.get(r.courseCode.toUpperCase());
      if (!course || !papersToSit(form.coursesJson).some((c) => c.courseId === course.id)) {
        unmatched.push({ line: r.line, key, reason: t("examCell.importNoCourse") });
        continue;
      }
      if (course.plan) {
        const k = sittingKey({ studentMembershipId: form.studentMembershipId, courseId: course.id });
        byStudent.set(k, [...(byStudent.get(k) ?? []), { ...r, key }]);
        continue;
      }
      if (r.part && r.external === null && !r.absent) {
        unmatched.push({ line: r.line, key, reason: t("examCell.importNotInParts") });
        continue;
      }
      const internal = r.internal === null ? null : toMilli(r.internal, course.rules.internalMax);
      const external = r.absent || r.external === null ? null : toMilli(r.external, course.rules.externalMax);
      if ((r.internal !== null && internal === null) || (!r.absent && external === null)) {
        // Over the course's maximum says so, with the maximum (A3-journeys-17); anything else is not a mark.
        const over =
          r.internal !== null && internal === null && r.internal > course.rules.internalMax
            ? t("examCell.importOverInternal", { max: course.rules.internalMax })
            : !r.absent && external === null && r.external !== null && r.external > course.rules.externalMax
              ? t("examCell.importOverExternal", { max: course.rules.externalMax })
              : null;
        unmatched.push({ line: r.line, key, reason: over ?? t("examCell.importBadMarks") });
        continue;
      }
      const rows = await tx.examMark.findMany({ where: { sessionId: s.id, courseId: course.id, studentMembershipId: form.studentMembershipId }, orderBy: { version: "desc" }, take: 1 });
      const latest = rows[0];
      const corrected = correctedOf({ studentMembershipId: form.studentMembershipId, courseId: course.id }, internal);
      if (corrected !== undefined) internalsKept.push(r.line);
      const values = { internalMilli: corrected ?? internal, externalMilli: external, absent: r.absent };
      const theirs = universityOf([r]);
      if (!latest) {
        if (theirs) kept += 1;
        await tx.examMark.create({ data: { schoolId: s.schoolId, sessionId: s.id, courseId: course.id, studentMembershipId: form.studentMembershipId, ...values, ...theirs, matched: true, source: "IMPORT", enteredByUserId: cell.userId } });
        created += 1;
        continue;
      }
      const same = latest.internalMilli === values.internalMilli && latest.externalMilli === values.externalMilli && latest.absent === values.absent;
      if (same) {
        unchanged += 1;
        if (await keepUniversity(tx, latest, theirs)) kept += 1;
        continue;
      }
      if (latest.source === "DOUBLE_ENTRY" && latest.version === 1 && !published) {
        // The marks typed by hand stand; the university's total is kept beside them all the same, so that a difference shows.
        if (await keepUniversity(tx, latest, theirs)) kept += 1;
        unmatched.push({ line: r.line, key, reason: t("examCell.importAlreadyEntered") });
        continue;
      }
      if (!published && latest.version === 1 && latest.source === "IMPORT") {
        await tx.examMark.update({ where: { id: latest.id }, data: { ...values, ...(theirs ?? NO_UNIVERSITY) } });
        updated += 1;
      } else {
        // A re-import changes the mark, so an approved grace to pass comes off where it no longer makes the pass (TA-069).
        const grace = await carriedGrace(tx, { ...latest, internalMilli: values.internalMilli ?? latest.internalMilli }, values, { course, lockMilli: null, note: t("examCell.graceDroppedNote") });
        await tx.examMark.create({ data: { schoolId: s.schoolId, sessionId: s.id, courseId: course.id, studentMembershipId: form.studentMembershipId, ...values, ...theirs, graceMilli: grace.graceMilli, matched: true, source: "IMPORT", version: latest.version + 1, reason: grace.dropped ? `${t("examCell.importReason")} ${t("examCell.graceDroppedNote")}` : t("examCell.importReason"), enteredByUserId: cell.userId } });
        created += 1;
      }
      if (theirs) kept += 1;
    }
    for (const [k, lines] of byStudent) {
      const [studentMembershipId, courseId] = k.split("|") as [string, string];
      const course = courses.get(courseId)!;
      const carry = carries.get(k)!;
      const { refused, got } = gatherParts(t, course.plan!, carry, lines);
      unmatched.push(...refused);
      if (!got) continue;
      const corrected = correctedOf({ studentMembershipId, courseId }, got.internalMilli);
      if (corrected !== undefined) got.internalMilli = corrected;
      const theirs = universityOf(lines);
      const done = await importParts(tx, t, { schoolId: s.schoolId, sessionId: s.id, studentMembershipId, userId: cell.userId, published }, course, course.plan!, carry, locks.get(k) ?? null, got, theirs);
      if (theirs) kept += 1;
      if (done && corrected !== undefined && got.internalLine !== null) internalsKept.push(got.internalLine);
      if (done === "created") created += 1;
      else if (done === "updated") updated += 1;
      else if (done === "unchanged") unchanged += 1;
      else unmatched.push({ line: lines[0]!.line, key: lines[0]!.key, reason: t("examCell.importAlreadyEntered") });
    }
  });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.marks.import", targetType: "ExamSession", targetId: s.id, meta: { created, updated, unchanged, unmatched: unmatched.length } });
  const refused = new Set(unmatched.map((u) => u.line));
  const totalsUnread = file.unread.filter((line) => !refused.has(line));
  const keptLines = internalsKept.filter((line) => !refused.has(line)).sort((a, b) => a - b);
  return { created, updated, unchanged, unmatched, ...(kept > 0 ? { universityKept: kept } : {}), ...(totalsUnread.length > 0 ? { totalsUnread } : {}), ...(keptLines.length > 0 ? { internalsKept: keptLines } : {}) };
}

type PartLine = ResultFileRow & { key: string };
type FromFile = { internalMilli: number | null; /** The line that gave it. */ internalLine: number | null; marks: Map<string, { milli: number | null; absent: boolean }> };
/**
 * One student's lines of a course with its own table, put together. A line is the part it names or, in a file without
 * the columns PART and MARKS, the one internal and the one examination part. Each line that cannot be used is refused
 * with its reason, a carried part by name. With a part sat now missing, or a college figure refused, nothing is stored:
 * half a course would otherwise look like all of it.
 */
function gatherParts(t: Translate, plan: MarksPlan, carry: Carry, lines: readonly PartLine[]): { refused: { line: number; key: string; reason: string }[]; got: FromFile | null } {
  const [exam, college] = [examParts(plan), partsGivenBy(plan, "COLLEGE")];
  const refused: { line: number; key: string; reason: string }[] = [];
  const marks: FromFile["marks"] = new Map();
  const out = new Set<string>();
  const used: PartLine[] = [];
  let internalLine: number | null = null;
  // By what the office wrote, never by the part's own key, which no page shows and which another part may be called.
  const named = (name: string) => plan.parts.filter((p) => [p.short, p.name].some((x) => x.toUpperCase() === name.toUpperCase()));
  /** The reason a mark is not taken, or null where it is. */
  const take = (part: MarksPart, mark: number | null, absent: boolean): string | null => {
    const won = carry.carried[part.key];
    if (won) return t("examCell.refusePartCarried", { part: part.name, session: won.from.sessionName });
    if (part.givenBy === "COLLEGE" && college.length > 1) return t("examCell.importPartCollege", { part: part.name });
    const away = absent && part.givenBy === "EXAMINATION";
    const milli = mark === null ? null : toMilli(mark, part.max);
    if (!away && milli === null) return mark !== null && mark > part.max ? t("examCell.importPartOver", { part: part.name, max: part.max }) : t("examCell.importBadMarks");
    const before = marks.get(part.key);
    if (before && (before.absent !== away || before.milli !== milli)) return t("examCell.importPartTwice", { part: part.name });
    marks.set(part.key, { milli, absent: away });
    return null;
  };
  for (const r of lines) {
    const refuse = (reason: string, ...of: MarksPart[]) => {
      refused.push({ line: r.line, key: r.key, reason });
      for (const p of of) out.add(p.key);
    };
    if (r.part) {
      const called = named(r.part.name);
      const part = called[0];
      if (called.length > 1) refuse(t("examCell.importPartSame", { part: r.part.name }), ...called);
      else if (!part) refuse(t("examCell.importNoPart", { part: r.part.name, parts: partNames(plan.parts) }));
      else if (r.internal !== null || r.external !== null || r.absent) refuse(t("examCell.importPartAlone"), part);
      else {
        const no = take(part, r.part.marks, r.part.absent);
        if (no) refuse(no, part);
        else {
          used.push(r);
          if (part === college[0]) internalLine ??= r.line;
        }
      }
    } else if (exam.length === 0) refuse(t("examCell.refuseNoExamPart"));
    else if (exam.length > 1 || college.length > 1) refuse(t("examCell.importPartsNeeded", { parts: partNames(exam) }));
    else {
      const no = (r.internal === null ? null : college[0] ? take(college[0], r.internal, false) : t("examCell.importOverInternal", { max: 0 })) ?? take(exam[0]!, r.external, r.absent);
      if (no) refuse(no, exam[0]!);
      else {
        used.push(r);
        if (r.internal !== null) internalLine ??= r.line;
      }
    }
  }
  // A carried part's line is refused and nothing is lost by it; any other refused part is a part without its mark.
  const missing = plan.parts.filter((p) => !carry.carried[p.key] && (out.has(p.key) || (carry.sit.includes(p.key) && !marks.has(p.key))));
  if (missing.length > 0 || used.length === 0) {
    if (used[0]) refused.push({ line: used[0].line, key: used[0].key, reason: t("examCell.importPartMissing", { parts: partNames(missing) }) });
    return { refused, got: null };
  }
  return { refused, got: { internalMilli: college[0] ? (marks.get(college[0].key)?.milli ?? null) : null, internalLine, marks: new Map(carry.sit.map((k) => [k, marks.get(k)!])) } };
}

/** One student's marks of the file, by part, written as importMarks writes a whole mark: new, rewritten before publication, or a new version. Null where the marks were typed by hand. */
async function importParts(tx: Tx, t: Translate, at: { schoolId: string; sessionId: string; studentMembershipId: string; userId: string; published: boolean }, course: CourseFacts, plan: MarksPlan, carry: Carry, lock: LockedMarks | null, got: FromFile, theirs: UniversityMarks | null): Promise<"created" | "updated" | "unchanged" | null> {
  const mark = { sessionId: at.sessionId, courseId: course.id, studentMembershipId: at.studentMembershipId };
  await tx.$queryRaw`SELECT "id" FROM "ExamMark" WHERE "sessionId" = ${mark.sessionId} AND "courseId" = ${mark.courseId} AND "studentMembershipId" = ${mark.studentMembershipId} ORDER BY "id" FOR UPDATE`;
  const latest = (await tx.examMark.findMany({ where: mark, orderBy: { version: "desc" }, take: 1 }))[0];
  const before = typedParts(plan, latest && { ...latest, parts: readPartMarks(latest.partsJson) });
  const partsWith = (grace: (key: string) => number): PartMarks => Object.fromEntries([...got.marks].map(([key, m]) => [key, { entry1: null, entry2: null, ...m, matched: true, graceMilli: grace(key) }]));
  const row = rowOf(partsWith(() => 0), carry.sit);
  const values = { internalMilli: got.internalMilli, externalMilli: row.externalMilli, absent: row.absent };
  const base = { schoolId: at.schoolId, ...mark, ...values, matched: true, source: "IMPORT", enteredByUserId: at.userId };
  if (!latest) {
    await tx.examMark.create({ data: { ...base, ...theirs, partsJson: JSON.stringify(partsWith(() => 0)) } });
    return "created";
  }
  if (latest.matched && latest.internalMilli === values.internalMilli && carry.sit.every((k) => before[k]?.matched && before[k].absent === got.marks.get(k)!.absent && before[k].milli === got.marks.get(k)!.milli)) {
    await keepUniversity(tx, latest, theirs);
    return "unchanged";
  }
  if (latest.source === "DOUBLE_ENTRY" && latest.version === 1 && !at.published) {
    await keepUniversity(tx, latest, theirs);
    return null;
  }
  if (!at.published && latest.version === 1 && latest.source === "IMPORT") {
    await tx.examMark.update({ where: { id: latest.id }, data: { ...values, ...(theirs ?? NO_UNIVERSITY), partsJson: JSON.stringify(partsWith(() => 0)) } });
    return "updated";
  }
  // The grace is one part's: whether it still makes the pass is asked of the course by its table, the carried marks with it, and it comes off that part alone.
  const marks = partsWith((k) => before[k]?.graceMilli ?? 0);
  const kept = await carriedGrace(tx, { ...latest, internalMilli: values.internalMilli ?? latest.internalMilli }, { ...values, parts: marks }, { course, lockMilli: lock?.milli ?? null, lockParts: lock?.parts, note: t("examCell.graceDroppedNote"), carried: carry.carried });
  if (kept.dropped && kept.key && marks[kept.key]) marks[kept.key] = { ...marks[kept.key]!, graceMilli: kept.graceMilli };
  await tx.examMark.create({ data: { ...base, ...theirs, graceMilli: Object.values(marks).reduce((sum, m) => sum + m.graceMilli, 0), partsJson: JSON.stringify(marks), version: latest.version + 1, reason: kept.dropped ? `${t("examCell.importReason")} ${t("examCell.graceDroppedNote")}` : t("examCell.importReason") } });
  return "created";
}

/**
 * The sentence the page shows after an import (A3-journeys-17): the counts, then each row not written
 * with its line, its PRN or seat and course, and the reason — the first twenty, and how many more.
 */
export function importReport(t: Translate, r: { created: number; updated: number; unchanged: number; unmatched: { line: number; key: string; reason: string }[]; universityKept?: number; totalsUnread?: number[]; internalsKept?: number[] }): string {
  const head = t("examCell.importDone", { created: r.created, updated: r.updated, unchanged: r.unchanged, unmatched: r.unmatched.length });
  const lines = r.unmatched.slice(0, 20).map((u) => t("examCell.importUnmatchedLine", { line: u.line, key: u.key, reason: u.reason }));
  if (r.unmatched.length > 20) lines.push(t("examCell.importUnmatchedMore", { count: r.unmatched.length - 20 }));
  if (r.universityKept) lines.push(t("examCell.importUniversityKept", { count: r.universityKept }));
  const named = (of: readonly number[]) => ({ count: of.length, lines: `${of.slice(0, 20).join(", ")}${of.length > 20 ? " …" : ""}` });
  if (r.totalsUnread?.length) lines.push(t("examCell.importTotalsUnread", named(r.totalsUnread)));
  if (r.internalsKept?.length) lines.push(t("examCell.importInternalsKept", named(r.internalsKept)));
  return [head, ...lines].join("\n");
}

/**
 * A mark changed after publication: a new version with its reason (then a new run), never an edit. Before
 * publication a mark is changed by entering it again, except where a later version (an approved grace) stands over
 * the double entry, which then refuses re-entry (TA-560): there the correction is the way too, under the session's
 * lock, and the run carrying it is the principal's to publish (publishRun).
 * A course with its own table is corrected one examination part at a time.
 */
export async function correctMark(ctx: ActiveContext, sessionId: string, input: { courseId: string; studentMembershipId: string; marks: number | null; absent: boolean; reason: string; partKey?: string | null }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  const published = await everPublished(s.id);
  if (!published) {
    if (s.status !== "CONDUCT" && s.status !== "ASSESSMENT") throw new RuleRefusal("examCell.refuseMarksNow", 409);
    if ((await db.examMark.count({ where: { sessionId: s.id, courseId: input.courseId, studentMembershipId: input.studentMembershipId } })) < 2) throw new RuleRefusal("examCell.refuseCorrectBeforePublish", 409);
  }
  const course = await courseIn(cell, input.courseId);
  const carry = await graceCarry(cell.schoolId, course, input.studentMembershipId, s.id);
  const part = examPart(course, input.partKey, carry.carried);
  const max = part?.max ?? course.rules.externalMax;
  const external = input.absent ? null : input.marks === null ? null : toMilli(input.marks, max);
  if (!input.absent && external === null) throw new RuleRefusal("examCell.refuseMarksRange", 422, { max }, "marks");
  const id = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    // Before a result is out the office may still change the table: a correction by the old one is not written.
    await holdTables(tx, s.schoolId, [course]);
    return newVersion(s.schoolId, s.id, course.id, input.studentMembershipId, cell.userId, { source: "CORRECTION", reason: input.reason, ...(part ? { parts: { [part.key]: { milli: external } } } : { externalMilli: external, absent: input.absent }), carry }, tx);
  });
  // The reason is on the mark's row; the log says only that one was given (TA-409, decision 0002).
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.marks.correct", targetType: "ExamMark", targetId: id, meta: { courseId: course.id, studentMembershipId: input.studentMembershipId, ...(part ? { partKey: part.key } : {}), reasonGiven: true, beforePublication: !published } });
  return { ok: true, id, count: null };
}

/**
 * The examination part a correction, a grace or a revaluation is for: the one named, or the only one the course has.
 * Refused where the college gives the marks, and where the mark was carried from an earlier session: it is corrected
 * where it was won. Null for a course without its own table, whose external mark is one figure.
 */
export function examPart(course: Pick<CourseFacts, "code" | "plan">, partKey: string | null | undefined, carried: Readonly<Record<string, CarriedMark>> = {}): MarksPart | null {
  if (!course.plan && !partKey) return null;
  const exam = course.plan ? partsGivenBy(course.plan, "EXAMINATION") : [];
  if (!partKey && exam.length > 1) throw new RuleRefusal("examCell.refuseFixPartNeeded", 422, { parts: exam.map((p) => p.name).join(", ") }, "partKey");
  const part = partKey ? course.plan?.parts.find((p) => p.key === partKey) : (exam[0] ?? course.plan!.parts[0]);
  if (!part) throw new RuleRefusal("examCell.refuseFixPartUnknown", 422, { course: course.code }, "partKey");
  if (part.givenBy === "COLLEGE") throw new RuleRefusal("examCell.refusePartCollege", 422, { part: part.name }, "partKey");
  const from = carried[part.key]?.from;
  if (from) throw new RuleRefusal("examCell.refuseFixPartCarried", 409, { part: part.name, session: from.sessionName }, "partKey");
  return part;
}

/** What a new version needs to judge whether an approved grace to pass still applies (TA-069). The last two are for a course with its own table. */
export type GraceCarry = { course: Pick<CourseFacts, "plan" | "rules" | "table">; lockMilli: number | null; note: string; lockParts?: Record<string, number> | null; carried?: Record<string, CarriedMark> };

/**
 * The college's locked marks as this session's next run reads them. A course with its own table may have been taught and
 * locked again since the session's first result: a corrected run keeps to the marks of that result, and so does a grace.
 */
async function locksForRun(schoolId: string, sessionId: string, courses: readonly Pick<CourseFacts, "id" | "plan">[]): Promise<Map<string, LockedMarks>> {
  const { termId } = await db.examSession.findFirstOrThrow({ where: { id: sessionId, schoolId }, select: { termId: true } });
  // Without those of a class before a bar, for whoever attends the subject again in this term (attendance-bars.ts).
  const read = async (ids: string[], until?: Date) => withoutEarlierClass(schoolId, termId, await lockedInternalsFor(schoolId, ids, until));
  const locks = await read(courses.map((k) => k.id));
  const planned = courses.filter((k) => k.plan).map((k) => k.id);
  const first = planned.length > 0 && (await everPublished(sessionId)) ? (await sessionsFirstWorkedOut([sessionId])).get(sessionId) : undefined;
  return first ? new Map([...locks, ...(await read(planned, first))]) : locks;
}

/** The course's rules, the student's locked internal and what is carried into the session, read before a transaction that writes a changed mark. */
export async function graceCarry(schoolId: string, course: CourseFacts, studentMembershipId: string, sessionId: string): Promise<GraceCarry> {
  const t = await getT();
  const sitting = { studentMembershipId, courseId: course.id };
  const lock = (await locksForRun(schoolId, sessionId, [course])).get(sittingKey(sitting));
  const carried = course.plan ? (await carriedParts(schoolId, sessionId, [sitting])).get(sittingKey(sitting))?.carried : undefined;
  return { course, lockMilli: lock?.milli ?? null, note: t("examCell.graceDroppedNote"), lockParts: lock?.parts, carried };
}

const lockOf = (carry: GraceCarry): MarkSources["lock"] => (carry.lockMilli === null ? null : { milli: carry.lockMilli, parts: carry.lockParts ?? null });
/** Whether a mark the college gives is missing: whether grace makes the course pass cannot be judged then (QA-05). */
const collegeMarkMissing = (course: GraceCarry["course"], from: MarkSources): boolean =>
  course.plan ? partsWithoutMark(course.plan, marksByPart(course.plan, from)).some((p) => p.givenBy === "COLLEGE") : (from.row?.internalMilli ?? from.lock?.milli ?? null) === null && course.rules.internalMax > 0;
/** The row with this grace on the part, or on the whole mark where it has no parts. */
const graced = (row: MarkRow, key: string | null, graceMilli: number): MarkRow => (key && row.parts?.[key] ? { ...row, parts: { ...row.parts, [key]: { ...row.parts[key], graceMilli } } } : { ...row, graceMilli });

/**
 * GRACE TO PASS IS ONLY WHERE IT MAKES THE COURSE PASS (TA-069). A version that changes the external mark (a
 * revaluation, a correction, a re-import) carried the approved grace whatever the new mark was, so a mark raised
 * past the pass kept marks nobody earned. An APPROVED TO_PASS grace is carried only while the new mark still fails
 * without it and passes with it; otherwise it comes off. TO_CLASS grace, and a mark whose internal cannot be read,
 * keep what they had. In a course with its own table the grace is its part's (`key`), and whichever part changed, it is
 * the course by its table that passes or fails. `from` holds the marks as changed, with the grace as it was.
 */
export function graceAfterChange(from: MarkSources & { row: MarkRow }, key: string | null, grace: { graceMilli: number; rule: string; status: string } | null, course: GraceCarry["course"]): { graceMilli: number; dropped: boolean } {
  const m = key ? from.row.parts?.[key] : { ...from.row, milli: from.row.externalMilli };
  const keep = { graceMilli: m?.graceMilli ?? 0, dropped: false };
  if (!m || !grace || grace.status !== "APPROVED" || grace.rule !== "TO_PASS" || m.graceMilli < grace.graceMilli) return keep;
  const rest = m.graceMilli - grace.graceMilli;
  if (m.absent || m.milli === null) return { graceMilli: rest, dropped: true };
  if (collegeMarkMissing(course, from)) return keep;
  const passes = (graceMilli: number) => courseVerdict(course, { ...from, row: graced(from.row, key, graceMilli) }).passed;
  return passes(rest) || !passes(m.graceMilli) ? { graceMilli: rest, dropped: true } : keep;
}

/** The grace a changed mark carries, read on the transaction's client (TA-069): the whole mark's, or that of the part `key` names where `next` has parts. */
async function carriedGrace(client: Tx, latest: { sessionId: string; courseId: string; studentMembershipId: string; internalMilli: number | null; graceMilli: number }, next: { externalMilli: number | null; absent: boolean; parts?: PartMarks }, carry: GraceCarry): Promise<{ graceMilli: number; dropped: boolean; key: string | null }> {
  if (latest.graceMilli === 0) return { graceMilli: 0, dropped: false, key: null };
  const grace = await client.examGrace.findUnique({ where: { sessionId_courseId_studentMembershipId: { sessionId: latest.sessionId, courseId: latest.courseId, studentMembershipId: latest.studentMembershipId } }, select: { graceMilli: true, rule: true, status: true, partKey: true } });
  // A grace approved before the course had its table named no part: it stands on the only one there is.
  const key = next.parts ? (grace?.partKey ?? Object.keys(next.parts)[0] ?? null) : null;
  const row = { internalMilli: latest.internalMilli, externalMilli: next.externalMilli, absent: next.absent, matched: true, graceMilli: latest.graceMilli, parts: next.parts ?? null };
  return { ...graceAfterChange({ row, lock: lockOf(carry), carried: carry.carried }, key, grace, carry.course), key };
}

/** The marks by part of the version that stands. One typed before the course had its table holds a single figure, its one examination part's. */
function partsStanding(m: { partsJson: string | null; externalMilli: number | null; absent: boolean; graceMilli: number }, plan: MarksPlan | null): PartMarks {
  const parts = readPartMarks(m.partsJson);
  if (parts) return parts;
  const exam = plan ? partsGivenBy(plan, "EXAMINATION") : [];
  // Never written over from the sum: the other parts' marks would be lost without a word.
  if (m.partsJson || exam.length !== 1) throw new RuleRefusal("examCell.refuseNoMark", 409);
  return { [exam[0]!.key]: { entry1: null, entry2: null, milli: m.externalMilli, absent: m.absent, matched: true, graceMilli: m.graceMilli } };
}

/** What a new version changes of one examination part: its mark (null: absent), its grace, or both. What is left out stands. */
export type PartChange = { milli?: number | null; graceMilli?: number };

/**
 * A new version of a mark from the latest, with what changes; refused when there is no standing mark to change.
 * A course with its own table is changed through `parts`, by the key of each examination part, and needs `carry`
 * (graceCarry): every other part goes over whole, and the sums are worked out from all of them. A whole mark
 * (`externalMilli`) is taken for it only where the table has one examination part.
 */
export async function newVersion(schoolId: string, sessionId: string, courseId: string, studentMembershipId: string, userId: string, change: { source: string; reason: string; externalMilli?: number | null; absent?: boolean; graceMilli?: number; carry?: GraceCarry; parts?: Record<string, PartChange>; /** The college's mark in the university's file, where that was corrected. */ internalMilli?: number }, client: Tx = db): Promise<string> {
  const latest = (await client.examMark.findMany({ where: { sessionId, courseId, studentMembershipId }, orderBy: { version: "desc" }, take: 1 }))[0];
  if (!latest || !latest.matched) throw new RuleRefusal("examCell.refuseNoMark", 409);
  let externalMilli = change.externalMilli !== undefined ? change.externalMilli : latest.externalMilli;
  let absent = change.absent ?? latest.absent;
  let graceMilli = change.graceMilli ?? latest.graceMilli;
  const internalMilli = change.internalMilli ?? latest.internalMilli;
  let reason = change.reason;
  let parts: PartMarks | undefined;
  const plan = change.carry?.course.plan ?? null;
  if (plan || latest.partsJson || change.parts) {
    parts = { ...partsStanding(latest, plan) };
    const exam = plan ? partsGivenBy(plan, "EXAMINATION") : [];
    if (!change.parts && exam.length !== 1) throw new RuleRefusal("examCell.refuseFixPartNeeded", 422, { parts: exam.map((p) => p.name).join(", ") || Object.keys(parts).join(", ") });
    const changed: Record<string, PartChange> = change.parts ?? { [exam[0]!.key]: { milli: absent ? null : externalMilli, graceMilli: change.graceMilli } };
    for (const [key, c] of Object.entries(changed)) {
      const was = parts[key];
      if (!was) throw new RuleRefusal("examCell.refuseNoMark", 409);
      const milli = c.milli === undefined ? was.milli : c.milli;
      parts[key] = { ...was, milli, absent: milli === null, graceMilli: c.graceMilli ?? was.graceMilli };
    }
    const marks = Object.values(parts);
    absent = marks.every((p) => p.absent);
    externalMilli = absent ? null : marks.reduce((a, p) => a + (p.milli ?? 0), 0);
    graceMilli = marks.reduce((a, p) => a + p.graceMilli, 0);
  }
  if (change.graceMilli === undefined && change.carry && !Object.values(change.parts ?? {}).some((c) => c.graceMilli !== undefined)) {
    const kept = await carriedGrace(client, { ...latest, internalMilli }, { externalMilli, absent, parts }, change.carry);
    if (kept.dropped) {
      if (parts && kept.key) parts[kept.key] = { ...parts[kept.key]!, graceMilli: kept.graceMilli };
      graceMilli = parts ? Object.values(parts).reduce((a, p) => a + p.graceMilli, 0) : kept.graceMilli;
      reason = `${reason} ${change.carry.note}`;
    }
  }
  const row = await client.examMark.create({
    data: {
      schoolId,
      sessionId,
      courseId,
      studentMembershipId,
      internalMilli,
      externalMilli,
      absent,
      graceMilli,
      ...(parts ? { partsJson: JSON.stringify(parts) } : {}),
      matched: true,
      source: change.source,
      version: latest.version + 1,
      reason,
      enteredByUserId: userId,
    },
    select: { id: true },
  });
  return row.id;
}

/**
 * A CORRECTED INTERNAL MARK IN AN EXAMINATION (internal-corrections.ts). A run reads the college's total from the lock,
 * so the marks of a session change here only in two cases: the university's file gave the same wrong total, which then
 * stands before the lock's, and an approved grace to pass that the new total makes needless or useless. A figure of the
 * university's that was never the college's stays. `carry` holds the old total, and `now` is the new one; the caller
 * holds the session's row. Answers whether a new version was written.
 */
export async function internalCorrected(tx: Tx, at: { schoolId: string; sessionId: string; courseId: string; studentMembershipId: string; userId: string; reason: string }, carry: GraceCarry, now: { milli: number; parts: Record<string, number> | null }): Promise<boolean> {
  const latest = await tx.examMark.findFirst({ where: { sessionId: at.sessionId, courseId: at.courseId, studentMembershipId: at.studentMembershipId }, orderBy: { version: "desc" } });
  if (!latest?.matched) return false;
  const copied = latest.internalMilli !== null && latest.internalMilli === carry.lockMilli;
  if (latest.internalMilli !== null && !copied) return false;
  const next: GraceCarry = { ...carry, lockMilli: now.milli, lockParts: now.parts };
  if (!copied) {
    const parts = carry.course.plan || latest.partsJson ? partsStanding(latest, carry.course.plan) : undefined;
    if (!(await carriedGrace(tx, latest, { externalMilli: latest.externalMilli, absent: latest.absent, parts }, next)).dropped) return false;
  }
  await newVersion(at.schoolId, at.sessionId, at.courseId, at.studentMembershipId, at.userId, { source: "CORRECTION", reason: at.reason, carry: next, ...(copied ? { internalMilli: now.milli } : {}), ...(carry.course.plan ? { parts: {} } : {}) }, tx);
  return true;
}

/* -------------------------------------------------------------------------- */
/* Grace and moderation                                                         */
/* -------------------------------------------------------------------------- */

/**
 * GRACE TO PASS IS FOR A COURSE THAT FAILS WITHOUT IT AND PASSES WITH IT, asked when it is proposed and again when it is
 * approved: a correction in between may have raised the mark past the pass, or made it an absence. Grace goes to no
 * absent mark, whatever its rule. `part` is the examination part it is for, in a course with its own table.
 */
function assertGraceFits(course: CourseFacts, carry: GraceCarry, latest: Omit<MarkRow, "parts"> & { partsJson: string | null }, part: MarksPart | null, grace: { graceMilli: number; rule: string }): { heldMilli: number } {
  const mark: MarkRow = { ...latest, parts: part ? partsStanding(latest, course.plan) : null };
  const held = part ? mark.parts![part.key] : mark;
  if (!held || held.absent) throw new RuleRefusal("examCell.refuseNoMark", 409);
  if (grace.rule === "TO_PASS") {
    const from = { row: mark, lock: lockOf(carry), carried: carry.carried };
    // Whether grace makes a course pass cannot be judged on an internal taken as nought (QA-05).
    if (collegeMarkMissing(course, from)) throw new RuleRefusal("examCell.refuseInternalsMissing", 409, { count: 1, courses: course.code });
    const passes = (milli: number) => courseVerdict(course, { ...from, row: graced(mark, part?.key ?? null, milli) }).passed;
    if (passes(held.graceMilli) || !passes(held.graceMilli + grace.graceMilli)) throw new RuleRefusal("examCell.refuseGraceNotNeeded", 422, undefined, "marks");
  }
  return { heldMilli: held.graceMilli };
}

/**
 * A grace proposal under the scheme's rule (at most `graceMaxPerCourse` marks
 * a course and `graceMaxPerSession` a session for one student; TO_PASS only
 * where the grace is what makes the course pass). In a course with its own table
 * it goes to one examination part, and the limits count every part together.
 * Nothing changes until the principal approves it.
 */
export async function proposeGrace(ctx: ActiveContext, sessionId: string, input: { courseId: string; studentMembershipId: string; marks: number; rule: "TO_PASS" | "TO_CLASS"; reason: string; partKey?: string | null }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  const course = await courseIn(cell, input.courseId);
  const carry = await graceCarry(cell.schoolId, course, input.studentMembershipId, s.id);
  const part = examPart(course, input.partKey, carry.carried);
  const key = part?.key ?? null;
  const graceMilli = Math.round(input.marks * 1000);
  // Grace that came with a mark carried from an earlier session is in this course's result too.
  const before = Object.values(carry.carried ?? {}).reduce((a, m) => a + m.graceMilli, 0);
  if (before + graceMilli > course.rules.graceMaxPerCourse * 1000) throw new RuleRefusal("examCell.refuseGraceCap", 422, { max: course.rules.graceMaxPerCourse }, "marks");
  const latest = (await db.examMark.findMany({ where: { sessionId: s.id, courseId: course.id, studentMembershipId: input.studentMembershipId }, orderBy: { version: "desc" }, take: 1 }))[0];
  if (!latest || !latest.matched || latest.absent) throw new RuleRefusal("examCell.refuseNoMark", 409);
  assertGraceFits(course, carry, latest, part, { graceMilli, rule: input.rule });
  // The session's cap is added up and the proposal written under the session's lock (TA-530), so two proposals for
  // one student in two courses at once cannot both pass it; an edit claims the row only while it is still PROPOSED,
  // so it never lands under the principal's approval.
  const row = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    const others = await tx.examGrace.findMany({ where: { sessionId: s.id, studentMembershipId: input.studentMembershipId, status: { in: ["PROPOSED", "APPROVED"] }, courseId: { not: course.id } }, select: { graceMilli: true } });
    if (others.reduce((a, g) => a + g.graceMilli, 0) + graceMilli > course.rules.graceMaxPerSession * 1000) throw new RuleRefusal("examCell.refuseGraceCap", 422, { max: course.rules.graceMaxPerSession }, "marks");
    const existing = await tx.examGrace.findUnique({ where: { sessionId_courseId_studentMembershipId: { sessionId: s.id, courseId: course.id, studentMembershipId: input.studentMembershipId } } });
    if (existing && existing.status !== "PROPOSED") throw new RuleRefusal("examCell.refuseDecided", 409);
    if (!existing) return tx.examGrace.create({ data: { schoolId: cell.schoolId, sessionId: s.id, courseId: course.id, studentMembershipId: input.studentMembershipId, partKey: key, graceMilli, rule: input.rule, reason: input.reason, proposedByUserId: cell.userId }, select: { id: true } });
    const edited = await tx.examGrace.updateMany({ where: { id: existing.id, status: "PROPOSED" }, data: { partKey: key, graceMilli, rule: input.rule, reason: input.reason, proposedByUserId: cell.userId } });
    if (edited.count !== 1) throw new RuleRefusal("examCell.refuseDecided", 409);
    return { id: existing.id };
  });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.grace.propose", targetType: "ExamGrace", targetId: row.id, meta: { courseId: course.id, studentMembershipId: input.studentMembershipId, ...(key ? { partKey: key } : {}), graceMilli, rule: input.rule } });
  const heads = await db.membership.findMany({ where: { schoolId: cell.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null }, select: { userId: true } });
  await Promise.all(heads.map((h) => notify({ userId: h.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyGrace", titleVars: { session: s.name }, bodyKey: "examCell.notifyGraceBody", bodyVars: { course: course.code }, url: "/exam-cell" })));
  return { ok: true, id: row.id, count: null };
}

/** The principal's decision on a grace proposal. Approved, it writes the mark's next version with the grace. */
export async function decideGrace(ctx: ActiveContext, graceId: string, input: { approve: boolean; note?: string }): Promise<ExamActionResult> {
  if (!ctx.schoolId || ctx.role !== "PRINCIPAL") throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  const schoolId = ctx.schoolId;
  const g = await db.examGrace.findFirst({ where: { id: graceId, schoolId } });
  if (!g) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  // R-7's four eyes (TA-237): an account holding EXAM_CONTROLLER and PRINCIPAL does not approve the grace it proposed.
  if (g.proposedByUserId === ctx.user.id) throw new AccessError("collegeDesks.refuseOwnAsk");
  if (g.status !== "PROPOSED") {
    if ((g.status === "APPROVED") === input.approve) return { ok: true, id: g.id, count: null };
    throw new RuleRefusal("examCell.refuseDecided", 409);
  }
  const t = await getT();
  const course = (await coursesOf(schoolId, [g.courseId])).get(g.courseId);
  const cap = course?.rules.graceMaxPerSession ?? null;
  const carry = input.approve && course ? await graceCarry(schoolId, course, g.studentMembershipId, g.sessionId) : undefined;
  let graceMilli = g.graceMilli;
  const decided = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // Under the session's lock, as proposeGrace writes (TA-530): the marks added to the mark are the row's as it
    // stands now, not as read before, so the approved row and the mark's version agree; and the session's cap is
    // added up again with the approval in it.
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${g.sessionId} FOR UPDATE`;
    const now = await tx.examGrace.findUnique({ where: { id: g.id }, select: { graceMilli: true, rule: true, status: true, proposedByUserId: true, partKey: true } });
    if (!now || now.status !== "PROPOSED") return now?.status ?? null;
    if (now.proposedByUserId === ctx.user.id) throw new AccessError("collegeDesks.refuseOwnAsk");
    graceMilli = now.graceMilli;
    if (input.approve && cap !== null) {
      const approved = await tx.examGrace.findMany({ where: { sessionId: g.sessionId, studentMembershipId: g.studentMembershipId, status: "APPROVED", id: { not: g.id } }, select: { graceMilli: true } });
      if (approved.reduce((a, x) => a + x.graceMilli, 0) + now.graceMilli > cap * 1000) throw new RuleRefusal("examCell.refuseGraceCap", 422, { max: cap });
    }
    const flipped = await tx.examGrace.updateMany({ where: { id: g.id, status: "PROPOSED" }, data: { status: input.approve ? "APPROVED" : "REFUSED", decidedByUserId: ctx.user.id, decidedAt: new Date(), decisionNote: input.note?.trim() || null } });
    if (flipped.count !== 1 || !input.approve) return "DECIDED";
    const latest = (await tx.examMark.findMany({ where: { sessionId: g.sessionId, courseId: g.courseId, studentMembershipId: g.studentMembershipId }, orderBy: { version: "desc" }, take: 1 }))[0];
    if (!course || !carry || !latest || !latest.matched) throw new RuleRefusal("examCell.refuseNoMark", 409);
    // The marks were made an absence since: said as what it is for the one deciding, that grace makes no pass here.
    if (latest.absent && now.rule === "TO_PASS") throw new RuleRefusal("examCell.refuseGraceNotNeeded", 422);
    const part = examPart(course, now.partKey, carry.carried);
    const to = assertGraceFits(course, carry, latest, part, now).heldMilli + now.graceMilli;
    await newVersion(schoolId, g.sessionId, g.courseId, g.studentMembershipId, ctx.user.id, { source: "GRACE", reason: t("examCell.graceReason", { reason: g.reason }), ...(part ? { parts: { [part.key]: { graceMilli: to } }, carry } : { graceMilli: to }) }, tx);
    return "DECIDED";
  });
  // Decided by someone else meanwhile: answered as the first check above answers it.
  if (decided !== "DECIDED") {
    if ((decided === "APPROVED") === input.approve) return { ok: true, id: g.id, count: null };
    throw new RuleRefusal("examCell.refuseDecided", 409);
  }
  // The note is on the grace's row; the log says only that one was given (TA-409, decision 0002).
  await audit({ schoolId, actorUserId: ctx.user.id, action: input.approve ? "exam.grace.approve" : "exam.grace.refuse", targetType: "ExamGrace", targetId: g.id, meta: { graceMilli, noteGiven: Boolean(input.note?.trim()) } });
  await notify({ userId: g.proposedByUserId, schoolId, kind: "SYSTEM", titleKey: input.approve ? "examCell.notifyGraceApproved" : "examCell.notifyGraceRefused", bodyKey: "examCell.notifyGraceDecidedBody", url: `/exam-cell/sessions/${g.sessionId}/marks` });
  if (input.approve) await tellGrace(schoolId, { ...g, graceMilli }).catch((error) => console.error("[exam-cell] grace notice failed", error));
  return { ok: true, id: g.id, count: null };
}

export async function addModerationNote(ctx: ActiveContext, sessionId: string, input: { courseId?: string | null; note: string }): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  if (input.courseId) await courseIn(cell, input.courseId);
  const row = await db.examModerationNote.create({ data: { schoolId: cell.schoolId, sessionId: s.id, courseId: input.courseId ?? null, note: input.note, writtenByUserId: cell.userId }, select: { id: true } });
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.moderation.note", targetType: "ExamModerationNote", targetId: row.id, meta: { courseId: input.courseId ?? null } });
  return { ok: true, id: row.id, count: null };
}

/* -------------------------------------------------------------------------- */
/* The run                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * A term result's class (distinction, first …): the whole term's, so only on a pass in a REGULAR session. A
 * supplementary session re-sits a course or two, and labelled a one-course pass "First class with distinction"
 * (A3-journeys-40).
 */
export function termClass(status: string, sessionKind: string, sgpa: number | null, bands: Parameters<typeof classFor>[1]): ReturnType<typeof classFor> | null {
  return status === "PASS" && sessionKind !== "SUPPLEMENTARY" ? classFor(sgpa, bands) : null;
}

/** The parts a refusal names, by course: "CS101 (Theory, Viva), CS102 (Practical)". */
const partsNamed = (by: ReadonlyMap<string, ReadonlySet<string>>): string => [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([code, names]) => `${code} (${[...names].join(", ")})`).join(", ");

type ComputedCourse = { studentMembershipId: string; courseId: string; kind: "REGULAR" | "BACKLOG"; creditsTenths: number; internalMilli: number | null; externalMilli: number | null; graceMilli: number; totalMilli: number; maxMilli: number; grade: string; pointsTenths: number; partsJson: string | null; status: "PASS" | "FAIL" | "ATKT" | "ABSENT" };
type ComputedTerm = { studentMembershipId: string; sgpaHundredths: number | null; creditsAttemptedTenths: number; creditsEarnedTenths: number; status: "PASS" | "ATKT" | "FAIL"; cls: string | null };

/** Which papers a run counted as not entered, of the students in it; empty where none, as on a run worked out before they were counted. */
const missedStamp = (missed: readonly Sitting[], terms: readonly { studentMembershipId: string }[]): string => {
  const inIt = new Set(terms.map((x) => x.studentMembershipId));
  const keys = missed.filter((m) => inIt.has(m.studentMembershipId)).map(sittingKey).sort();
  return keys.length === 0 ? "" : createHash("sha256").update(keys.join("\n")).digest("hex").slice(0, 16);
};

/** The courses a term's SGPA is over: the regular ones, or every one when the session examined only backlogs. */
export const sgpaCourses = <T extends { kind: string }>(rows: readonly T[]): T[] => {
  const regular = rows.filter((r) => r.kind === "REGULAR");
  return regular.length > 0 ? regular : [...rows];
};

/**
 * THE RUN: every approved form's courses graded under each course's scheme —
 * internal (locked, or the university's imported figure) + external + grace
 * — then the term's SGPA over its courses, ATKT by the limit and the class by
 * the bands of the student's own scheme. A subject barred for attendance was
 * not sat and has no mark, but it is not passed either: it counts towards ATKT
 * and leaves the term no class. So does a paper of the term the student was not
 * entered for (exam-missed-papers.ts). A paper cancelled for malpractice fails that course; a
 * session cancelled fails every course. Refused while any mark is still
 * unmatched. After a publication it needs a reason, and it is a new run.
 *
 * A COURSE WITH ITS OWN TABLE is judged by its parts (marks-plan.ts): those the student sat now, those carried from an
 * earlier result, and the college's by part. Its result keeps a copy of them, written here and nowhere else, beside the
 * sums every other reader goes on reading. A class by the percentage of marks takes the place of the one by average.
 */
export async function runResults(ctx: ActiveContext, sessionId: string, reason?: string): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  const published = await everPublished(s.id);
  // A CLOSED session's revaluations, corrections and grace go on from After results (the guide), so a closed session
  // that has published computes a corrected run, with a reason and for the principal, as a published one does (TA-064).
  if (!statusAtLeast(s.status, "CONDUCT") || (s.status === "CLOSED" && !published)) throw new RuleRefusal("examCell.refuseRunNow", 409);
  if (published && !reason?.trim()) throw new RuleRefusal("examCell.refuseRerunReason", 422, undefined, "reason");
  // What the marks were when they were read (TA-063): taken again under the session's lock below, and a run is refused
  // if a mark or a decision changed in between, rather than stored as a draft that misses it.
  const readStamp = await marksStamp(db, s.id);
  // A student whose result is held back is no part of the run: neither their missing mark nor their open case holds up the rest.
  const held = [...(await heldNow(db, s.id))];
  const approved = (await db.examForm.findMany({ where: { sessionId: s.id, status: "APPROVED", studentMembershipId: { notIn: held } }, select: { studentMembershipId: true, coursesJson: true } })).map((f) => ({ studentMembershipId: f.studentMembershipId, courses: papersToSit(f.coursesJson), barred: formCourses(f.coursesJson).filter((c) => c.mark === "BARRED").length }));
  if (approved.length === 0) throw new RuleRefusal(held.length > 0 ? "examCell.refuseAllHeld" : "examCell.refuseNoForms", 409);
  // An unfair-means case not yet decided holds the result (TA-303): a cancelled paper decided after publication would
  // need a corrected run and the principal, and the student's result would have gone out meanwhile.
  const undecided = await db.malpractice.count({ where: { sessionId: s.id, decision: null, studentMembershipId: { notIn: held } } });
  if (undecided > 0) throw new RuleRefusal("examCell.refuseMalpracticeUndecided", 409, { count: undecided });
  const asked = approved.flatMap((f) => f.courses.map((c) => ({ studentMembershipId: f.studentMembershipId, courseId: c.courseId, kind: c.kind })));
  const carried = approved.flatMap((f) => f.courses.filter((c) => c.kind === "BACKLOG").map((c) => ({ student: f.studentMembershipId, courseId: c.courseId })));
  const [missed, ground, marks, malpractice, passed] = await Promise.all([
    notEnteredIn(s),
    groundOf(db, cell.schoolId, s.id, asked, approved.map((f) => f.studentMembershipId)),
    latestMarks(s.id),
    db.malpractice.findMany({ where: { sessionId: s.id, decision: { in: ["CANCEL_PAPER", "CANCEL_SESSION"] } }, select: { studentMembershipId: true, decision: true, schedule: { select: { courseId: true } } } }),
    passedBefore(cell.schoolId, s.id, [...new Set(carried.map((c) => c.student))], [...new Set(carried.map((c) => c.courseId))]),
  ]);
  const { courses, own, carry } = ground;
  // A corrected run reads the college marks its first result was made of.
  const locks = await locksForRun(cell.schoolId, s.id, [...courses.values()]);
  /** Where the marks of a course with a table stand. */
  const sourcesOf = (student: string, courseId: string): MarkSources & { lock: LockedMarks | null } => {
    const k = sittingKey({ studentMembershipId: student, courseId });
    return { row: marks.latest.get(`${courseId}|${student}`) ?? null, lock: locks.get(k) ?? null, carried: carry.get(k)?.carried };
  };
  const collegeParts = (course: CourseFacts) => (course.plan ? partsGivenBy(course.plan, "COLLEGE") : []);
  /** The university's imported figure stands for the one college part. */
  const imported = (course: CourseFacts, from: MarkSources) => from.row !== null && from.row.internalMilli !== null && collegeParts(course).length === 1;
  /** Failed only inside and not taught again since: there is nothing to sit and nothing new to judge. */
  const waits = (student: string, courseId: string): boolean => {
    const course = courses.get(courseId);
    const from = sourcesOf(student, courseId);
    return Boolean(course?.plan) && !imported(course!, from) && waitsForCollegeMarks(carry.get(sittingKey({ studentMembershipId: student, courseId })), from.lock);
  };
  const satHere = (student: string, courseId: string): boolean => {
    const plan = courses.get(courseId)?.plan;
    const from = sourcesOf(student, courseId);
    if (!plan) return Boolean(from.row?.matched && !from.row.absent);
    const by = marksByPart(plan, from);
    const exam = partsGivenBy(plan, "EXAMINATION").map((p) => by[p.key]!);
    return exam.every((m) => m.absent || m.milli !== null) && exam.some((m) => m.milli !== null);
  };
  const cancelledFor = (student: string, courseId: string) => malpractice.some((x) => x.studentMembershipId === student && (x.decision === "CANCEL_SESSION" || x.schedule.courseId === courseId));
  // A paper passed since the form was locked and not sat here is no part of this result (passedBefore), nor is an old
  // paper that waits for new college marks.
  const forms = approved.map((f) => ({
    ...f,
    courses: f.courses.filter((c) => {
      if (c.kind !== "BACKLOG" || cancelledFor(f.studentMembershipId, c.courseId)) return true;
      if (waits(f.studentMembershipId, c.courseId)) return false;
      return !passed.has(`${f.studentMembershipId}|${c.courseId}`) || satHere(f.studentMembershipId, c.courseId);
    }),
  }));
  // NO RESULT ON GUESSED RULES (the owner's choice on TA-070, 14 November 2026): a course, or a student, whose scheme has no saved
  // pass rules would be graded on a fallback nobody chose, so the run is refused, naming the schemes, until the office
  // saves their rules.
  const unsaved = [...new Set([...courses.values(), ...own.values()].filter((k) => !k.rulesSaved).map((k) => k.schemeName))].sort();
  if (unsaved.length > 0) throw new RuleRefusal("academics.refuseRulesUnsaved", 409, { schemes: unsaved.join(", ") });
  const internals = new Map([...locks].map(([k, v]) => [k, v.milli]));
  let pending = 0;
  const openParts = new Map<string, Set<string>>();
  for (const f of forms) {
    for (const c of f.courses) {
      const course = courses.get(c.courseId);
      if (course?.plan) {
        const open = partsWithoutMark(course.plan, marksByPart(course.plan, sourcesOf(f.studentMembershipId, c.courseId))).filter((p) => p.givenBy === "EXAMINATION");
        pending += open.length;
        for (const p of open) openParts.set(course.code, (openParts.get(course.code) ?? new Set()).add(p.name));
      } else if (!marks.latest.get(`${c.courseId}|${f.studentMembershipId}`)?.matched) pending += 1;
    }
  }
  if (openParts.size > 0) throw new RuleRefusal("examCell.refusePartsPending", 409, { count: pending, parts: partsNamed(openParts) });
  if (pending > 0) throw new RuleRefusal("examCell.refuseMarksPending", 409, { count: pending });
  // A LOCK READ ON ITS OWN MAXIMUM (TA-070): the HOD's totals are out of the lock's `outOf`, the scheme's internal
  // maximum when it was locked. Where the scheme now reads another maximum (changed after the lock, or a scheme whose
  // rules fell back differently in the two modules), the totals would be added as marks on the wrong scale, so the
  // run is refused naming the courses, as a missing internal is.
  const offScale = new Set<string>();
  for (const f of forms) {
    for (const c of f.courses) {
      const course = courses.get(c.courseId);
      if (course?.plan) {
        const from = sourcesOf(f.studentMembershipId, c.courseId);
        if (collegeParts(course).length > 0 && !imported(course, from) && from.lock && from.lock.outOf !== course.rules.internalMax) offScale.add(course.code);
        continue;
      }
      const m = marks.latest.get(`${c.courseId}|${f.studentMembershipId}`)!;
      const lock = locks.get(`${f.studentMembershipId}|${c.courseId}`);
      if (course && m.internalMilli === null && lock && lock.outOf !== course.rules.internalMax) offScale.add(course.code);
    }
  }
  if (offScale.size > 0) throw new RuleRefusal("examCell.refuseInternalOutOf", 409, { courses: [...offScale].sort().join(", ") });
  // ⚠ NO RESULT WITH A MISSING INTERNAL (QA-05, QA campaign of 24 October 2026). A course whose scheme has an internal
  // part needs each sitting student's internal: the university's imported figure or the HOD's lock. A missing one was
  // taken as nought, so at sac five of five students went ATKT, a 53/60 external was graded F, and publishing opened
  // nine backlogs and told the families. Refused like an unmatched external, naming the courses; not needed where the
  // scheme has no internal part, or where the result is AB or cancelled for malpractice whatever the internal is.
  const missingIn = new Set<string>();
  const missingParts = new Map<string, Set<string>>();
  let missing = 0;
  for (const f of forms) {
    for (const c of f.courses) {
      const course = courses.get(c.courseId);
      if (!course || course.rules.internalMax === 0) continue;
      if (course.plan) {
        // The same of a course with a table, by part. A term's own course that was failed only inside needs new marks,
        // unless the term's own lock is there: a lock is final, so there is nothing further to wait for.
        const from = sourcesOf(f.studentMembershipId, c.courseId);
        const by = marksByPart(course.plan, from);
        const sat = partsGivenBy(course.plan, "EXAMINATION").filter((p) => !by[p.key]!.carriedFrom);
        if ((sat.length > 0 && sat.every((p) => by[p.key]!.absent)) || cancelledFor(f.studentMembershipId, c.courseId)) continue;
        const none = waits(f.studentMembershipId, c.courseId) && from.lock?.termId !== s.termId ? collegeParts(course) : partsWithoutMark(course.plan, by).filter((p) => p.givenBy === "COLLEGE");
        if (none.length > 0) missing += 1;
        for (const p of none) missingParts.set(course.code, (missingParts.get(course.code) ?? new Set()).add(p.name));
        continue;
      }
      const m = marks.latest.get(`${c.courseId}|${f.studentMembershipId}`)!;
      if (m.absent || m.externalMilli === null) continue;
      if (malpractice.some((x) => x.studentMembershipId === f.studentMembershipId && (x.decision === "CANCEL_SESSION" || x.schedule.courseId === c.courseId))) continue;
      if (m.internalMilli !== null || internals.has(`${f.studentMembershipId}|${c.courseId}`)) continue;
      missing += 1;
      missingIn.add(course.code);
    }
  }
  if (missing > 0) throw new RuleRefusal("examCell.refuseInternalsMissing", 409, { count: missing, courses: [...missingIn].sort().concat(missingParts.size > 0 ? [partsNamed(missingParts)] : []).join(", ") });
  const computedCourses: ComputedCourse[] = [];
  const computedTerms: ComputedTerm[] = [];
  for (const f of forms) {
    const mine: ComputedCourse[] = [];
    const cancelledAll = malpractice.some((m) => m.studentMembershipId === f.studentMembershipId && m.decision === "CANCEL_SESSION");
    // A student with no seat in a programme is judged by a course of the term's own, before an old paper's.
    const rules = (own.get(f.studentMembershipId) ?? courses.get((f.courses.find((c) => c.kind === "REGULAR") ?? f.courses[0])?.courseId ?? ""))?.rules;
    for (const c of f.courses) {
      const course = courses.get(c.courseId);
      if (!course) continue;
      const out = courseVerdict(course, sourcesOf(f.studentMembershipId, c.courseId));
      const cancelled = cancelledAll || malpractice.some((x) => x.studentMembershipId === f.studentMembershipId && x.decision === "CANCEL_PAPER" && x.schedule.courseId === c.courseId);
      const ok = out.passed && !cancelled;
      // Sat again though already passed: a failure here does not take the pass away.
      if (!ok && !cancelled && c.kind === "BACKLOG" && passed.has(`${f.studentMembershipId}|${c.courseId}`)) continue;
      mine.push({
        studentMembershipId: f.studentMembershipId,
        courseId: c.courseId,
        kind: c.kind,
        creditsTenths: course.creditsTenths,
        internalMilli: out.internalMilli,
        externalMilli: out.externalMilli,
        graceMilli: out.graceMilli,
        totalMilli: out.totalMilli,
        maxMilli: out.maxMilli,
        grade: ok ? out.grade : out.absent ? "AB" : failGradeOf(course.table),
        pointsTenths: ok ? out.pointsTenths : 0,
        partsJson: out.parts ? writeJson(cancelled ? { ...out.parts, cancelled: true } : out.parts) : null,
        status: ok ? "PASS" : out.absent ? "ABSENT" : "FAIL",
      });
    }
    if (mine.length === 0) continue;
    const failed = mine.filter((x) => x.status !== "PASS").length + f.barred + missed.filter((x) => x.studentMembershipId === f.studentMembershipId && !f.courses.some((c) => c.courseId === x.courseId)).length;
    const status = termStatusOf(failed, rules?.atktLimit ?? 0);
    for (const x of mine) if (x.status === "FAIL" && status === "ATKT") x.status = "ATKT";
    const over = sgpaCourses(mine);
    const sgpa = sgpaHundredths(over);
    computedCourses.push(...mine);
    computedTerms.push({
      studentMembershipId: f.studentMembershipId,
      sgpaHundredths: sgpa,
      creditsAttemptedTenths: over.reduce((a, x) => a + x.creditsTenths, 0),
      creditsEarnedTenths: over.filter((x) => x.status === "PASS").reduce((a, x) => a + x.creditsTenths, 0),
      status,
      cls: rules?.classBy === "PERCENT" ? classByMarks(mine, { sessionKind: s.kind, status, failedBefore: ground.failed }, rules).cls : termClass(status, s.kind, sgpa, rules?.classBands ?? []),
    });
  }
  const summary = { students: computedTerms.length, passed: computedTerms.filter((x) => x.status === "PASS").length, atkt: computedTerms.filter((x) => x.status === "ATKT").length, failed: computedTerms.filter((x) => x.status === "FAIL").length };
  const notEntered = missedStamp(missed, computedTerms);
  const runId = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    if (readStamp !== (await marksStamp(tx, s.id))) throw new RuleRefusal("examCell.refuseRunStale", 409);
    await tx.resultRun.deleteMany({ where: { sessionId: s.id, status: "DRAFT" } });
    const last = await tx.resultRun.findFirst({ where: { sessionId: s.id }, orderBy: { number: "desc" }, select: { number: true } });
    const run = await tx.resultRun.create({ data: { schoolId: s.schoolId, sessionId: s.id, number: (last?.number ?? 0) + 1, reason: reason?.trim() || null, computedByUserId: cell.userId, summaryJson: JSON.stringify({ ...summary, gradedBy: groundStamp(ground, computedCourses, computedTerms.map((x) => x.studentMembershipId)), ...(notEntered ? { notEntered } : {}) }) }, select: { id: true } });
    await tx.courseResult.createMany({ data: computedCourses.map((x) => ({ schoolId: s.schoolId, runId: run.id, ...x })) });
    await tx.termResult.createMany({ data: computedTerms.map((x) => ({ schoolId: s.schoolId, runId: run.id, termId: s.termId, ...x })) });
    if (s.status === "CONDUCT") await tx.examSession.update({ where: { id: s.id }, data: { status: "ASSESSMENT" } });
    return run.id;
  });
  // The reason stays on the run row; the log says only that one was given (TA-409, decision 0002: no sentences about a student).
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.result.run", targetType: "ResultRun", targetId: runId, meta: { ...summary, reasonGiven: Boolean(reason?.trim()) } });
  // A run that changes a published result waits for the principal (publishRun), who is told.
  if (published) {
    const principals = await db.membership.findMany({ where: { schoolId: cell.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null }, select: { userId: true } });
    await Promise.all(principals.map((p) => notify({ userId: p.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifyRepublishAsk", body: reason?.trim() ?? "", url: `/exam-cell/sessions/${s.id}/results` }).catch(() => undefined)));
  }
  return { ok: true, id: runId, count: summary.students };
}

/**
 * Publish a run: the one published before is SUPERSEDED (and kept), the
 * session is PUBLISHED, backlogs open for what failed and close for what
 * passed (a failure this same session reversed — by revaluation — is no
 * backlog at all), for each subject barred for attendance and for each paper of
 * the term a student was not entered for (exam-missed-papers.ts), each student's earned credits wait for the Academic Bank,
 * and the students are told.
 */
/**
 * THE STUDENT AND THE FAMILY HEAR OF GRACE AND OF RESULTS (G4-13, risks batch 5 Oct 2026; 08's recommended option:
 * the controller works on the web, the phone shows the status). An approved grace tells the student (a push and a
 * notification) and their guardians under the RESULTS grant (an adult college student's guardians only with it); a
 * published run tells the guardians as `publishRun` already told the students. The links open the student's exams
 * and the family's results; the phone maps them to its screens.
 */
async function tellGrace(schoolId: string, g: { sessionId: string; courseId: string; studentMembershipId: string; graceMilli: number; partKey?: string | null }): Promise<void> {
  const [session, courses, student] = await Promise.all([
    db.examSession.findUnique({ where: { id: g.sessionId }, select: { name: true } }),
    coursesOf(schoolId, [g.courseId]),
    db.membership.findUnique({ where: { id: g.studentMembershipId }, select: { userId: true } }),
  ]);
  const course = courses.get(g.courseId);
  // Where the course has a table of its own, the part the marks went to is named beside it.
  const part = g.partKey ? course?.plan?.parts.find((p) => p.key === g.partKey)?.name : undefined;
  const vars = { course: part ? `${course!.code} (${part})` : (course?.code ?? ""), session: session?.name ?? "", marks: milliText(g.graceMilli) };
  if (student) await notify({ userId: student.userId, schoolId, kind: "GRADE", titleKey: "riskDecisions.notifGraceStudent", titleVars: { course: vars.course }, bodyKey: "riskDecisions.notifGraceStudentBody", bodyVars: vars, url: "/student/exams" });
  await notifyGuardians(g.studentMembershipId, (name) => ({ schoolId, kind: "GRADE", titleKey: "riskDecisions.notifGraceFamily", titleVars: { name, course: vars.course }, bodyKey: "riskDecisions.notifGraceStudentBody", bodyVars: vars, url: "/parent/results" }), "RESULTS");
}

/** With the first results, whoever's is held back: the student with the reason, a code, where they may be told it; the family that it is held, and to ask the college. */
async function tellHeld(schoolId: string, session: { id: string; name: string }, students: ReadonlySet<string>): Promise<void> {
  if (students.size === 0) return;
  const rows = await db.examWithheld.findMany({ where: { schoolId, sessionId: session.id, releasedAt: null, studentMembershipId: { in: [...students] } }, select: { sessionId: true, studentMembershipId: true, reasonCode: true, student: { select: { userId: true, leftAt: true } } } });
  const said = (error: unknown) => console.error("[exam-cell] held result notice failed", error instanceof Error ? error.name : "unknown");
  // Somebody who has left since is told nothing, nor is their family.
  const told = await reasonsTold(schoolId, rows);
  for (const h of rows.filter((x) => x.student.leftAt === null)) {
    const reason = told(h);
    await notify({ userId: h.student.userId, schoolId, kind: "SYSTEM", titleKey: "examCell.notifyHeld", titleVars: { session: session.name }, ...(reason ? { bodyKey: "examCell.notifyHeldBody" as const, bodyVars: { reason: noticeWord(`examCell.held${reason}`) } } : { bodyKey: "examCell.notifyHeldFamilyBody" as const }), url: "/student/exams" }).catch(said);
    await notifyGuardians(h.studentMembershipId, (name) => ({ schoolId, kind: "SYSTEM", titleKey: "examCell.notifyHeldFamily", titleVars: { name, session: session.name }, bodyKey: "examCell.notifyHeldFamilyBody", url: "/parent/results" }), "RESULTS").catch(said);
  }
}

/** A whole college's result is hundreds of students in one transaction, which the five seconds a transaction has by default would cut off. */
const PUBLISH_TX_MS = 120_000;

export async function publishRun(ctx: ActiveContext, sessionId: string, runId: string): Promise<ExamActionResult> {
  // THE SECOND SIGNATORY (campaign S-10). The first publication is the controller's. After it, a
  // run carries corrections or revaluations one controller made alone, so it is published by the
  // principal — the run row's publishedByUserId is that approval — and not by the controller.
  const cell = await cellOf(ctx, "read");
  if (!cell.canWrite && cell.role !== "PRINCIPAL") throw new AccessError("access.wrongRoleForThisAction");
  const s = await sessionOf(cell, sessionId);
  const run = await db.resultRun.findFirst({ where: { id: runId, sessionId: s.id } });
  if (!run) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (run.status === "PUBLISHED") return { ok: true, id: run.id, count: null };
  const wasPublished = await everPublished(s.id);
  // A correction made before the first publication (TA-560) is one controller's alone as much as one after it, so a
  // run of a session holding one is the principal's to publish too.
  const alone = await correctionsMadeAlone(s.id);
  const corrected = !wasPublished && alone.length > 0;
  if (wasPublished || corrected) {
    if (cell.role !== "PRINCIPAL") throw new AccessError(wasPublished ? "examCell.refuseRepublishPrincipal" : "examCell.refuseCorrectedPublishPrincipal");
    // R-7's four eyes (TA-237): the second signatory is not the account that made a change the run carries — one
    // holding EXAM_CONTROLLER and PRINCIPAL corrects, revalues or re-imports as controller and is refused here.
    const since = wasPublished ? (await db.resultRun.findFirst({ where: { sessionId: s.id, status: "PUBLISHED" }, select: { publishedAt: true } }))?.publishedAt : null;
    const own = alone.filter((m) => m.enteredByUserId === cell.userId && (!since || m.createdAt > since)).length + (await db.examMark.count({ where: { sessionId: s.id, enteredByUserId: cell.userId, version: { gt: 1 }, source: { in: ["REVALUATION", "IMPORT"] }, ...(since ? { createdAt: { gt: since } } : {}) } }));
    // A held result released by the same account is such a change too.
    if (own > 0 || (since && (await db.examWithheld.count({ where: { sessionId: s.id, releasedByUserId: cell.userId, releasedAt: { gt: since } } })) > 0)) throw new AccessError("collegeDesks.refuseOwnAsk");
  } else if (!cell.canWrite) throw new AccessError("access.wrongRoleForThisAction");
  if (run.status !== "DRAFT") throw new RuleRefusal("examCell.refuseRunSuperseded", 409);
  const [courseRows, termRows] = await Promise.all([db.courseResult.findMany({ where: { runId: run.id } }), db.termResult.findMany({ where: { runId: run.id } })]);
  const { gradedBy: stamp, notEntered } = readJson<{ gradedBy?: string; notEntered?: string }>(run.summaryJson, {});
  const ids = await studentIdsOf(cell.schoolId, termRows.map((r) => r.studentMembershipId));
  // Internship credits CREDITED within the term's dates (a B.Tech's AICTE internship, a management summer
  // internship, a law student's court internship — placement-internships.ts, 5 Oct 2026) go to the Academic
  // Bank with the term's course credits: the credit push carries both.
  const internshipTenths = new Map(await Promise.all(termRows.map(async (r) => [`${r.studentMembershipId}|${r.termId}`, (await internshipCreditsForTerm(r.studentMembershipId, r.termId)) * 10] as const)));
  // The papers of the term nobody entered the student for: everybody's with the first result, and with a corrected one
  // those of whoever was held back till now.
  const [heldBack, newlyOut, counted] = await Promise.all([heldNow(db, s.id), comingOut(s.id), notEnteredIn(s)]);
  // The papers opened with this result are those it was worked out with: a registration dropped, a form or a date sheet changed since, and it is computed again.
  if ((notEntered ?? "") !== missedStamp(counted, termRows)) throw new RuleRefusal("examCell.refuseRunStale", 409);
  const missed = wasPublished && newlyOut.size === 0 ? [] : await papersMissed(s, wasPublished ? newlyOut : undefined);
  const now = new Date();
  const firstOut = new Date((await sessionsFirstPublished([s.id])).get(s.id) ?? now);
  let opened: Awaited<ReturnType<typeof openMissed>> = [];
  let papersOff: Awaited<ReturnType<typeof takePassedPapersOff>> = [];
  // A double press of Publish (QA-29): both presses read DRAFT above, the second waited on the session lock and then
  // re-ran the publication, so every student and guardian was told twice. The run's status is read again under the
  // lock: one already published is answered as it stands, with no notice and no audit row; one superseded meanwhile
  // is refused as before.
  const published = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    const current = await tx.resultRun.findUnique({ where: { id: run.id }, select: { status: true } });
    if (current?.status === "PUBLISHED") return false;
    if (current?.status !== "DRAFT") throw new RuleRefusal("examCell.refuseRunSuperseded", 409);
    // The courses' rows next, by id, as whoever saves a course's table and any other session's publication take them: a
    // table saved, or an earlier result corrected, at this very moment is either seen here or waits until this is out.
    await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "schoolId" = ${s.schoolId} AND "id" = ANY(${[...new Set(courseRows.map((r) => r.courseId))]}) ORDER BY "id" FOR UPDATE`;
    // A run computed before a scheme's figures, a course's table or an earlier result changed would go out by the old
    // ones, and the publication then holds them to the new. A run without the stamp is older than all three, so it
    // was worked out without any table.
    const students = termRows.map((r) => r.studentMembershipId);
    const ground = await groundOf(tx, s.schoolId, s.id, courseRows, students);
    if (stamp ? stamp !== groundStamp(ground, courseRows, students) : [...ground.courses.values()].some((k) => k.plan)) throw new RuleRefusal("examCell.refuseRunStale", 409);
    // A course's credits put right since the run was computed (2 to 1.5) are in no stamp: the average would go out by the old ones, and stay.
    if (courseRows.some((r) => (ground.courses.get(r.courseId)?.creditsTenths ?? r.creditsTenths) !== r.creditsTenths)) throw new RuleRefusal("examCell.refuseRunStale", 409);
    // A case opened since it was computed: that student's result would go out with nothing decided (TA-303).
    const undecided = await tx.malpractice.count({ where: { sessionId: s.id, decision: null, studentMembershipId: { in: students } } });
    if (undecided > 0) throw new RuleRefusal("examCell.refuseMalpracticeUndecided", 409, { count: undecided });
    // A paper this run fails that another session's result passed meanwhile: computed again, the run leaves it out.
    const failing = courseRows.filter((r) => r.kind === "BACKLOG" && r.status !== "PASS");
    const passedSince = failing.length ? await tx.courseResult.findMany({ where: { schoolId: s.schoolId, status: "PASS", studentMembershipId: { in: failing.map((r) => r.studentMembershipId) }, courseId: { in: failing.map((r) => r.courseId) }, run: { status: "PUBLISHED", sessionId: { not: s.id }, publishedAt: { gt: run.computedAt } } }, select: { studentMembershipId: true, courseId: true } }) : [];
    const overtaken = !wasPublished && passedSince.some((p) => failing.some((r) => r.studentMembershipId === p.studentMembershipId && r.courseId === p.courseId));
    if (overtaken || (await draftsOvertaken(tx, [run])).size > 0) throw new RuleRefusal("examCell.refuseRunStale", 409);
    await tx.resultRun.updateMany({ where: { sessionId: s.id, status: "PUBLISHED" }, data: { status: "SUPERSEDED" } });
    await tx.resultRun.update({ where: { id: run.id }, data: { status: "PUBLISHED", publishedAt: now, publishedByUserId: cell.userId } });
    // A corrected run of a CLOSED session (TA-064) publishes without opening the session again.
    await tx.examSession.updateMany({ where: { id: s.id, status: { not: "CLOSED" } }, data: { status: "PUBLISHED" } });
    const closedFor = new Set<string>();
    const stood = new Map((await tx.backlog.findMany({ where: { schoolId: s.schoolId, studentMembershipId: { in: students } } })).map((b) => [sittingKey(b), b]));
    for (const r of courseRows) {
      const b = stood.get(sittingKey(r));
      const counted = b && b.lastSessionId !== s.id ? 1 : 0;
      if (r.status === "PASS") {
        if (!b || b.status !== "OPEN") continue;
        closedFor.add(r.studentMembershipId);
        if (b.firstFailedSessionId === s.id) await tx.backlog.delete({ where: { id: b.id } });
        else await tx.backlog.update({ where: { id: b.id }, data: { status: "CLEARED", clearedSessionId: s.id, clearedAt: now, attempts: b.attempts + counted, lastSessionId: s.id } });
      } else if (!b) {
        await tx.backlog.create({ data: { schoolId: s.schoolId, studentMembershipId: r.studentMembershipId, courseId: r.courseId, firstFailedSessionId: s.id, firstFailedAt: now, attempts: 1, lastSessionId: s.id } });
      } else if (b.status === "OPEN") {
        await tx.backlog.update({ where: { id: b.id }, data: { attempts: b.attempts + counted, lastSessionId: s.id } });
      } else if (b.status === "CLEARED" && b.clearedSessionId === s.id) {
        await tx.backlog.update({ where: { id: b.id }, data: { status: "OPEN", clearedSessionId: null, clearedAt: null } });
      }
    }
    // A subject barred for attendance is an old paper from now on, no attempt used, and its first day of failing stays
    // where it was if it was one before. Its classes are attended again before it is sat (attendance-bars.ts). A form
    // with nothing left to sit was never sent, so it is read whatever its status.
    for (const f of await tx.examForm.findMany({ where: { sessionId: s.id, coursesJson: { contains: "BARRED" } }, select: { status: true, studentMembershipId: true, coursesJson: true } })) {
      if ((f.status !== "APPROVED" && papersToSit(f.coursesJson).length > 0) || heldBack.has(f.studentMembershipId)) continue;
      for (const c of formCourses(f.coursesJson).filter((x) => x.mark === "BARRED"))
        await tx.backlog.upsert({ where: { studentMembershipId_courseId: { studentMembershipId: f.studentMembershipId, courseId: c.courseId } }, create: { schoolId: s.schoolId, studentMembershipId: f.studentMembershipId, courseId: c.courseId, firstFailedSessionId: s.id, firstFailedAt: firstOut, attempts: 0, lastSessionId: null }, update: {} });
    }
    opened = await openMissed(tx, s, missed, firstOut, cell.timeZone);
    // A paper just closed comes off the forms it is still waiting on.
    if (closedFor.size > 0) papersOff = await takePassedPapersOff(tx, s.schoolId, { studentIds: [...closedFor] });
    // THE TERM'S CREDITS FOR THE ACADEMIC BANK (TA-066): the row is one per student and term, so it is the credits of
    // every course passed in a PUBLISHED run of ANY of the term's sessions (this one now among them), each course once
    // — not this run's alone, which a supplementary session of the same term overwrote with its re-sat course, and
    // not only its regular courses, which left a backlog passed beside them in no term's row.
    const passedRows = termRows.length
      ? await tx.courseResult.findMany({ where: { schoolId: s.schoolId, studentMembershipId: { in: termRows.map((r) => r.studentMembershipId) }, status: "PASS", run: { status: "PUBLISHED", session: { termId: s.termId } } }, select: { studentMembershipId: true, courseId: true, creditsTenths: true } })
      : [];
    const passedCredits = new Map<string, Map<string, number>>();
    for (const p of passedRows) passedCredits.set(p.studentMembershipId, (passedCredits.get(p.studentMembershipId) ?? new Map<string, number>()).set(p.courseId, p.creditsTenths));
    for (const r of termRows) {
      const had = await tx.creditPush.findUnique({ where: { studentMembershipId_termId: { studentMembershipId: r.studentMembershipId, termId: r.termId } } });
      const apaarId = ids.get(r.studentMembershipId)?.apaarId ?? null;
      const earnedTenths = [...(passedCredits.get(r.studentMembershipId)?.values() ?? [])].reduce((a, x) => a + x, 0);
      const creditsTenths = earnedTenths + (internshipTenths.get(`${r.studentMembershipId}|${r.termId}`) ?? 0);
      if (!had) await tx.creditPush.create({ data: { schoolId: s.schoolId, studentMembershipId: r.studentMembershipId, termId: r.termId, runId: run.id, creditsTenths, apaarId } });
      else if (had.creditsTenths !== creditsTenths || had.runId !== run.id) await tx.creditPush.update({ where: { id: had.id }, data: { runId: run.id, creditsTenths, apaarId, ...(had.creditsTenths !== creditsTenths ? { status: "PENDING", pushedAt: null, abcRef: null, error: null } : {}) } });
    }
    return true;
  }, { timeout: PUBLISH_TX_MS });
  if (!published) return { ok: true, id: run.id, count: null };
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.result.publish", targetType: "ResultRun", targetId: run.id, meta: { number: run.number, ...(opened.length > 0 ? { missedPapers: opened.length } : {}), ...(heldBack.size > 0 ? { heldBack: heldBack.size } : {}) } });
  const people = await db.membership.findMany({ where: { id: { in: termRows.map((r) => r.studentMembershipId) } }, select: { userId: true } });
  await Promise.all(people.map((p) => notify({ userId: p.userId, schoolId: cell.schoolId, kind: "GRADE", titleKey: "examCell.notifyResult", titleVars: { session: s.name }, bodyKey: "examCell.notifyResultBody", url: "/student/exams" })));
  await tellPapersOff(cell.schoolId, papersOff).catch((error) => console.error("[exam-cell] paper-off notice failed", error));
  // The families too (G4-13): once per student, under the RESULTS grant; a notice that fails does not undo the publication.
  for (const studentMembershipId of new Set(termRows.map((r) => r.studentMembershipId))) {
    await notifyGuardians(studentMembershipId, (name) => ({ schoolId: cell.schoolId, kind: "GRADE", titleKey: "riskDecisions.notifResultFamily", titleVars: { name, session: s.name }, bodyKey: "riskDecisions.notifResultFamilyBody", url: "/parent/results" }), "RESULTS").catch((error) => console.error("[exam-cell] result notice failed", error));
  }
  await tellMissed(cell.schoolId, s, opened);
  if (!wasPublished) await tellHeld(cell.schoolId, s, heldBack);
  // Whose first result of this session came with this run: everybody at the first publication, and whoever was held back till now with a corrected one.
  const earlier = await db.termResult.findMany({ where: { runId: { not: run.id }, run: { sessionId: s.id, status: "SUPERSEDED" } }, distinct: ["studentMembershipId"], select: { studentMembershipId: true } });
  const outBefore = new Set(earlier.map((r) => r.studentMembershipId));
  const firstResults = termRows.map((r) => r.studentMembershipId).filter((id) => !outBefore.has(id));
  if (firstResults.length > 0) {
    // It imports this file, so it is read here and not at the head.
    const { tellPassedOn } = await import("./internal-corrections");
    await tellPassedOn(cell.schoolId, s.id, firstResults).catch((error) => console.error("[exam-cell] correction notice failed", error instanceof Error ? error.name : "unknown"));
  }
  return { ok: true, id: run.id, count: termRows.length };
}

/* -------------------------------------------------------------------------- */
/* Reading results                                                              */
/* -------------------------------------------------------------------------- */

/** What a programme that gives its classes by the percentage of marks shows beside a term's result. */
export type ResultByMarks = { percentMilli: number | null; distinctions: readonly string[] };
/** That, for each student of a run whose own scheme goes by marks; nobody else is in the answer. Added up as it is shown, and kept nowhere. */
export async function resultsByMarks(schoolId: string, session: { id: string; kind: string }, terms: readonly { studentMembershipId: string; status: string }[], rows: readonly { studentMembershipId: string; courseId: string; kind: string; totalMilli: number; maxMilli: number }[]): Promise<Map<string, ResultByMarks>> {
  if (!MARKS_PLAN_OPEN) return new Map();
  const own = await ownSchemesOf(schoolId, terms.map((x) => x.studentMembershipId));
  const byMarks = terms.filter((x) => own.get(x.studentMembershipId)?.rules.classBy === "PERCENT");
  if (byMarks.length === 0) return new Map();
  const asked = new Set(byMarks.map((x) => x.studentMembershipId));
  const failed = await failedBefore(schoolId, session.id, rows.filter((r) => asked.has(r.studentMembershipId)));
  return new Map(
    byMarks.map((x) => {
      const mine = rows.filter((r) => r.studentMembershipId === x.studentMembershipId);
      return [x.studentMembershipId, classByMarks(mine, { sessionKind: session.kind, status: x.status, failedBefore: failed }, own.get(x.studentMembershipId)!.rules)];
    }),
  );
}

type CourseRow = { courseId: string; kind: string; creditsTenths: number; internalMilli: number | null; externalMilli: number | null; graceMilli: number; totalMilli: number; maxMilli: number; grade: string; pointsTenths: number; status: string; partsJson?: string | null };
/** The parts and heads of a course judged by its own table, as the run copied them; nothing for a course without one. Of a cancelled paper only that it was: its marks count for nothing, and are not shown as passed. */
function resultPartsOf(r: { partsJson?: string | null }): Pick<TermResultView["courses"][number], "parts" | "heads" | "total" | "cancelled"> {
  const own = readResultParts(r.partsJson);
  if (own?.cancelled) return { cancelled: true };
  return own ? { parts: own.parts, heads: own.heads, total: { minPercent: own.minPercent, met: own.met } } : {};
}
/** The credits of old papers passed beside a term's own courses, which its credits do not count (`sgpaCourses`); null where one kind alone was sat. */
export function oldPaperCreditsTenths(rows: readonly { kind: string; status: string; creditsTenths: number }[]): number | null {
  const old = rows.filter((r) => r.kind === "BACKLOG");
  return old.length > 0 && old.length < rows.length ? old.filter((r) => r.status === "PASS").reduce((a, r) => a + r.creditsTenths, 0) : null;
}
/** Courses by code and name, in the order of their codes. */
export const namedCourses = (ids: readonly string[], courses: ReadonlyMap<string, { code: string; name: string }>) => ids.map((id) => ({ code: courses.get(id)?.code ?? "—", name: courses.get(id)?.name ?? "—" })).sort((a, b) => a.code.localeCompare(b.code));
export function termResultView(term: { studentMembershipId: string; sgpaHundredths: number | null; creditsAttemptedTenths: number; creditsEarnedTenths: number; status: string; cls: string | null }, rows: readonly CourseRow[], courses: Map<string, CourseFacts>, who: { name: string; code: string | null }, byMarks?: ResultByMarks, barred: readonly string[] = [], notEntered: readonly string[] = []): TermResultView {
  const old = oldPaperCreditsTenths(rows);
  return {
    studentMembershipId: term.studentMembershipId,
    name: who.name,
    code: who.code,
    sgpa: sgpaNumber(term.sgpaHundredths),
    creditsAttempted: tenths(term.creditsAttemptedTenths),
    creditsEarned: tenths(term.creditsEarnedTenths),
    status: term.status as TermResultView["status"],
    cls: (term.cls as TermResultView["cls"]) ?? null,
    ...(byMarks && byMarks.percentMilli !== null ? { percentMilli: byMarks.percentMilli } : {}),
    ...(old === null ? {} : { oldPaperCredits: tenths(old) }),
    ...(barred.length ? { barred: namedCourses(barred, courses) } : {}),
    ...(notEntered.length ? { notEntered: namedCourses(notEntered, courses) } : {}),
    courses: rows
      .map((r) => ({ courseId: r.courseId, code: courses.get(r.courseId)?.code ?? "—", name: courses.get(r.courseId)?.name ?? "—", credits: tenths(r.creditsTenths), internalMilli: r.internalMilli, externalMilli: r.externalMilli, graceMilli: r.graceMilli, totalMilli: r.totalMilli, maxMilli: r.maxMilli, grade: r.grade, points: r.pointsTenths / 10, status: r.status as TermResultView["courses"][number]["status"], ...resultPartsOf(r), ...(byMarks?.distinctions.includes(r.courseId) ? { distinction: true } : {}) }))
      .sort((a, b) => a.code.localeCompare(b.code)),
  };
}

/**
 * THE FIGURES A FIRST PUBLICATION FIXES: every course of the draft with its maximum and its pass marks, read as the run
 * read them (one worked by other figures is refused as it is published). Null where there is nothing to confirm: the run
 * is no draft, the session has published before and its figures stand already, or none of its courses has a table of its
 * own: such a run is published as it always was.
 */
async function figuresToConfirm(schoolId: string, run: { id: string; sessionId: string; status: string }): Promise<CourseFigures[] | null> {
  if (!MARKS_PLAN_OPEN || run.status !== "DRAFT" || (await everPublished(run.sessionId))) return null;
  const sat = await db.courseResult.findMany({ where: { runId: run.id }, distinct: ["courseId"], select: { courseId: true } });
  const courses = [...(await coursesOf(schoolId, sat.map((r) => r.courseId))).values()];
  if (!courses.some((k) => k.plan)) return null;
  const figures = courses.map(({ id, code, name, plan, rules }): CourseFigures => {
    const course = { courseId: id, code, name, ownTable: plan !== null, max: rules.internalMax + rules.externalMax, minPercent: plan?.minPercent ?? rules.minTotalPercent };
    if (plan) return { ...course, parts: plan.parts.map((p) => ({ key: p.key, name: p.name, givenBy: p.givenBy, max: p.max, minPercent: p.minPercent })), heads: plan.heads.map((h) => ({ key: h.key, name: h.name, max: plan.parts.filter((p) => p.head === h.key).reduce((a, p) => a + p.max, 0), minPercent: h.minPercent })) };
    const half = (key: string, givenBy: string, max: number, min: number) => (max > 0 ? [{ key, name: null, givenBy, max, minPercent: min > 0 ? min : null }] : []);
    return { ...course, parts: [...half("INTERNAL", "COLLEGE", rules.internalMax, rules.minInternalPercent), ...half("EXTERNAL", "EXAMINATION", rules.externalMax, rules.minExternalPercent)], heads: [] };
  });
  return figures.sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * A publication sent without the tick that the figures are the ordinance's: asked, by the page and the door alike, of a
 * first publication with a course that has its own table. An installed phone sends no tick and goes on publishing the rest.
 */
export async function refuseUnconfirmed(ctx: ActiveContext, sessionId: string, runId: string): Promise<void> {
  if (!MARKS_PLAN_OPEN) return;
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  const run = await db.resultRun.findFirst({ where: { id: runId, sessionId: s.id }, select: { id: true, sessionId: true, status: true } });
  if (run && (await figuresToConfirm(cell.schoolId, run))) throw new RuleRefusal("examCell.refuseUnconfirmed", 409, undefined, "confirmed");
}

export async function resultsView(ctx: ActiveContext, sessionId: string, runId?: string): Promise<ExamResults> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  const run = runId ? await db.resultRun.findFirst({ where: { id: runId, sessionId: s.id } }) : await db.resultRun.findFirst({ where: { sessionId: s.id }, orderBy: { number: "desc" } });
  if (runId && !run) throw new AccessError("access.thatContentNoLongerExists", "NOT_FOUND");
  if (!run) return { run: null, rows: [] };
  const [heldBack, terms, rows, held] = await Promise.all([
    heldInRun(run),
    db.termResult.findMany({ where: { runId: run.id }, include: { student: { select: { studentCode: true, user: { select: { name: true } } } } } }),
    db.courseResult.findMany({ where: { runId: run.id } }),
    // A result keeps no row of a subject not sat, so what attendance barred is read from the forms, for every result there is.
    db.examForm.findMany({ where: { sessionId: s.id, coursesJson: { contains: '"BARRED"' } }, select: { studentMembershipId: true, coursesJson: true } }),
  ]);
  const barred = new Map(held.map((f) => [f.studentMembershipId, barredCourses(f.coursesJson)]));
  // A draft says beside whose result a paper of the term is missing, before the publication opens it.
  const missed = run.status === "DRAFT" ? await notEnteredIn(s) : await missedIn(cell.schoolId, [s.id]);
  const [courses, byMarks, toConfirm, rates] = await Promise.all([coursesOf(cell.schoolId, [...[...rows, ...missed].map((r) => r.courseId), ...[...barred.values()].flat()]), resultsByMarks(cell.schoolId, s, terms, rows), figuresToConfirm(cell.schoolId, run), runPassRates([{ id: run.id, kind: s.kind }])]);
  return {
    run: runView(run, rates.get(run.id)!),
    ...(toConfirm ? { toConfirm } : {}),
    ...(heldBack.length > 0 ? { heldBack } : {}),
    rows: terms
      .map((t) => termResultView(t, rows.filter((r) => r.studentMembershipId === t.studentMembershipId), courses, { name: t.student.user.name, code: t.student.studentCode }, byMarks.get(t.studentMembershipId), barred.get(t.studentMembershipId), missed.filter((m) => m.studentMembershipId === t.studentMembershipId && !rows.some((r) => r.studentMembershipId === m.studentMembershipId && r.courseId === m.courseId)).map((m) => m.courseId)))
      .sort((a, b) => (a.code ?? a.name).localeCompare(b.code ?? b.name)),
  };
}

/**
 * THE RESULT AS THE UNIVERSITY TAKES IT: one line per student and course,
 * PRN, seat number, name, course, the heads, total, grade, points, credits,
 * the course's result, then the term's SGPA and class. The seat number is
 * the university's where it was pasted, else the college's own. The column order
 * follows SPPU's result ledger as the owner described it; UNTESTED against
 * the university's upload. File headings stay in English.
 */
export const RESULT_EXPORT_COLUMNS = ["PRN", "SEAT_NO", "NAME", "COURSE_CODE", "INTERNAL", "EXTERNAL", "GRACE", "TOTAL", "MAX", "GRADE", "GRADE_POINTS", "CREDITS", "COURSE_RESULT", "SGPA", "TERM_RESULT", "CLASS"] as const;
export async function resultsCsv(ctx: ActiveContext, sessionId: string, runId?: string): Promise<{ name: string; csv: string }> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  const view = await resultsView(ctx, sessionId, runId);
  const ids = await studentIdsOf(cell.schoolId, [...view.rows, ...(view.heldBack ?? [])].map((r) => r.studentMembershipId));
  const tickets = new Map((await db.hallTicket.findMany({ where: { sessionId: s.id }, select: { studentMembershipId: true, number: true, universitySeatNo: true } })).map((t) => [t.studentMembershipId, t.universitySeatNo ?? t.number]));
  const lines = [csvLine([...RESULT_EXPORT_COLUMNS])];
  // A paper opened again after the run was worked out: the term's line says that it is being corrected, and no pass and no class.
  const waits = (r: TermResultView) => r.status === "PASS" && Boolean(r.notEntered?.length);
  for (const r of view.rows)
    for (const c of r.courses)
      lines.push(csvLine([ids.get(r.studentMembershipId)?.prn ?? "", tickets.get(r.studentMembershipId) ?? r.code ?? "", r.name, c.code, milliText(c.internalMilli), c.status === "ABSENT" ? "AB" : milliText(c.externalMilli), milliText(c.graceMilli), milliText(c.totalMilli), milliText(c.maxMilli), c.grade, c.points, c.credits, c.status, r.sgpa === null ? "" : r.sgpa.toFixed(2), waits(r) ? "UNDER_CORRECTION" : r.status, waits(r) ? "" : (r.cls ?? "")]));
  // A result held back is a line without marks or a course, so the student is not missing without a word.
  for (const h of view.heldBack ?? []) lines.push(csvLine([ids.get(h.studentMembershipId)?.prn ?? "", tickets.get(h.studentMembershipId) ?? h.code ?? "", h.name, ...RESULT_EXPORT_COLUMNS.slice(3).map((c) => (c === "TERM_RESULT" ? "WITHHELD" : ""))]));
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.result.export", targetType: "ExamSession", targetId: s.id, meta: { runId: view.run?.id ?? null, rows: view.rows.length } });
  return { name: csvFileName("results", s.name), csv: lines.join("\n") + "\n" };
}

/**
 * THE SAME RESULTS BY PART, in a file of its own, as the university's columns stay as they are: one line for each part
 * of a course that has its own table. A course without one has no parts and is in the first file alone. PASS_MARK is in
 * marks; HEAD_RESULT says whether the part's head reached its own pass mark, where it has one. A paper cancelled for
 * unfair means has no line here: its marks count for nothing, and the first file gives its grade.
 */
export const PARTS_EXPORT_COLUMNS = ["PRN", "SEAT_NO", "NAME", "COURSE_CODE", "HEAD", "PART", "PART_NAME", "GIVEN_BY", "MARKS", "GRACE", "MAX", "PASS_MARK", "PART_RESULT", "HEAD_RESULT", "CARRIED_FROM", "COURSE_RESULT"] as const;
export async function resultPartsCsv(ctx: ActiveContext, sessionId: string, runId?: string): Promise<{ name: string; csv: string }> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  const view = await resultsView(ctx, sessionId, runId);
  const heldBack = view.heldBack ?? [];
  const ids = await studentIdsOf(cell.schoolId, [...view.rows, ...heldBack].map((r) => r.studentMembershipId));
  const tickets = new Map((await db.hallTicket.findMany({ where: { sessionId: s.id }, select: { studentMembershipId: true, number: true, universitySeatNo: true } })).map((t) => [t.studentMembershipId, t.universitySeatNo ?? t.number]));
  const said = (met: boolean | null | undefined) => (met === null || met === undefined ? "" : met ? "PASS" : "FAIL");
  const lines = [csvLine([...PARTS_EXPORT_COLUMNS])];
  for (const r of view.rows)
    for (const c of r.courses)
      for (const p of c.parts ?? []) {
        const head = c.heads?.find((h) => h.key === p.head);
        lines.push(csvLine([ids.get(r.studentMembershipId)?.prn ?? "", tickets.get(r.studentMembershipId) ?? r.code ?? "", r.name, c.code, head?.name ?? "", p.short, p.name, p.givenBy, p.absent ? "AB" : milliText(p.milli), milliText(p.graceMilli), milliText(p.maxMilli), p.minPercent === null ? "" : milliText(passMarkMilli(p.maxMilli, p.minPercent)), said(p.met), said(head?.met), p.carriedFrom?.sessionName ?? "", c.status]));
      }
  // As in the first file, a result held back is a line without a part or a mark.
  for (const h of heldBack) lines.push(csvLine([ids.get(h.studentMembershipId)?.prn ?? "", tickets.get(h.studentMembershipId) ?? h.code ?? "", h.name, ...PARTS_EXPORT_COLUMNS.slice(3).map((c) => (c === "COURSE_RESULT" ? "WITHHELD" : ""))]));
  await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.result.export", targetType: "ExamSession", targetId: s.id, meta: { runId: view.run?.id ?? null, rows: view.rows.length, file: "PARTS" } });
  return { name: csvFileName("results-by-part", s.name), csv: lines.join("\n") + "\n" };
}

/* -------------------------------------------------------------------------- */
/* Analytics, and what the HOD's and the principal's pages read                 */
/* -------------------------------------------------------------------------- */

const rate = (key: string, label: string, appeared: number, passed: number): PassRateRow => ({ key, label, appeared, passed, passRatePercent: appeared > 0 ? Math.round((passed / appeared) * 1000) / 10 : 0 });

/** For a course judged by its own table: of the rows given, how many reached each pass mark set on a head or a part. Nothing where no such mark is set; the pass rate beside it counts the course once. */
function partRates(rows: readonly { partsJson: string | null }[]): { parts?: PartRate[] } {
  const by = new Map<string, PartRate>();
  for (const r of rows) {
    const own = readResultParts(r.partsJson);
    for (const x of own ? [...own.heads.map((h) => ({ ...h, key: `HEAD:${h.key}` })), ...own.parts] : []) {
      if (x.met === null) continue;
      const had = by.get(x.key);
      by.set(x.key, { key: x.key, name: x.name, appeared: (had?.appeared ?? 0) + 1, passed: (had?.passed ?? 0) + (x.met && !own?.cancelled ? 1 : 0) });
    }
  }
  return by.size > 0 ? { parts: [...by.values()] } : {};
}

const publishedRuns = (schoolId: string, termId?: string) => db.resultRun.findMany({ where: { schoolId, status: "PUBLISHED", ...(termId ? { session: { termId } } : {}) }, select: { id: true, publishedAt: true, session: { select: { id: true, name: true, termId: true, kind: true } } }, orderBy: { publishedAt: "asc" } });

/** The course rows of every PUBLISHED run of the term's sessions (or of every session), with the term of each. A term with a paper opened again since is not passed and has no class, whatever its stored line says, as on the student's own page. */
export async function publishedRows(schoolId: string, termId?: string) {
  const runs = await publishedRuns(schoolId, termId);
  const runIds = runs.map((r) => r.id);
  const [courseRows, stored, since] = runIds.length ? await Promise.all([db.courseResult.findMany({ where: { runId: { in: runIds } } }), db.termResult.findMany({ where: { runId: { in: runIds } } }), openedSince(schoolId, runs.map((r) => ({ id: r.id, sessionId: r.session.id })))]) : [[], [], new Map<string, number>()];
  const schemes = since.size ? await ownSchemesOf(schoolId, [...since.keys()].map((k) => k.slice(k.indexOf("|") + 1))) : null;
  const termRows = stored.map((t) => {
    const opened = t.status === "PASS" ? since.get(`${t.runId}|${t.studentMembershipId}`) : undefined;
    return opened ? { ...t, status: termStatusOf(opened, schemes?.get(t.studentMembershipId)?.rules.atktLimit ?? 0), cls: null } : t;
  });
  // A PASS RATE IS OF THE STUDENTS WHO SAT THE PAPER, AT THEIR FIRST ATTEMPT (NBA-09, 22 December 2026): an absent student has
  // not appeared, and an old paper, on a regular form or in a supplementary session, is not a first attempt.
  const regularRuns = new Set(runs.filter((r) => r.session.kind !== "SUPPLEMENTARY").map((r) => r.id));
  const firstRows = courseRows.filter((r) => regularRuns.has(r.runId) && r.kind === "REGULAR");
  const satRows = firstRows.filter((r) => r.status !== "ABSENT");
  // The students of a regular session who sat at least one of the term's own papers in it.
  const sat = new Set(satRows.map((r) => `${r.runId}|${r.studentMembershipId}`));
  const firstTerms = termRows.filter((t) => sat.has(`${t.runId}|${t.studentMembershipId}`));
  return { runs, courseRows, termRows, firstRows, satRows, firstTerms };
}

/** One year of study in one academic year. `wentOn` is null until its last semester has a published result, in every programme asked of, and `mean` where nobody who went on has a grade point. */
export type YearOfStudy = { appeared: number; wentOn: number | null; passedAll: number; mean: number | null };

/**
 * THE STUDENTS BY THE YEAR OF STUDY WHOSE OWN PAPERS THEY SAT in the main examinations of these terms, by
 * `${academic year}|${year of study}`: how many appeared, how many went on (`proceeded`, asked of the year's last
 * semester), how many of those passed everything, and the mean grade point of those who went on. The accreditation
 * report's figures and the first-year index of the exam cell are both read here, so that they are one number.
 *
 * The year is the TERM's, never the day of publication (May's result comes out in July), and the year of study is the
 * papers', so that a student who joined later or repeats the year stands where they sat. A subject of an earlier
 * semester whose classes a student attends again after a bar is sat as one of the term's own, and moves nobody. A paper of a
 * minor or honours holds nobody back (`byDegreePapers`).
 *
 * `programmeOf`, by course, where the figures are of several programmes: each of them whose students appeared has its
 * last semester's results out before anybody is said to have gone on, or those still waiting would count as left behind.
 */
export async function yearsOfStudy(schoolId: string, terms: readonly { id: string; academicYear: string }[], semesterOf: ReadonlyMap<string, number>, among?: ReadonlySet<string>, programmeOf?: ReadonlyMap<string, string>): Promise<Map<string, YearOfStudy>> {
  type Sat = { points: Map<string, number[]>; last: Map<string, string>; behind: Set<string>; begun: Set<string>; out: Set<string> };
  const by = new Map<string, Sat>();
  // One term at a time: a college's rows of three years are never held together.
  for (const term of terms) {
    const { satRows, firstTerms: stored } = await publishedRows(schoolId, term.id);
    const firstTerms = await byDegreePapers(schoolId, among ? stored.filter((t) => among.has(t.studentMembershipId)) : stored);
    const papers = new Map<string, { semester: number; courseId: string }[]>();
    const asked = satRows.flatMap((r) => {
      const semester = semesterOf.get(r.courseId);
      return semester !== undefined && (!among || among.has(r.studentMembershipId)) ? [{ runId: r.runId, studentMembershipId: r.studentMembershipId, courseId: r.courseId, semester }] : [];
    });
    const earlier = await fromAnEarlierSemester(schoolId, term.id, asked);
    for (const { semester, ...r } of asked) {
      if (!earlier.has(sittingKey(r))) papers.set(`${r.runId}|${r.studentMembershipId}`, [...(papers.get(`${r.runId}|${r.studentMembershipId}`) ?? []), { semester, courseId: r.courseId }]);
    }
    for (const t of firstTerms) {
      const theirs = papers.get(`${t.runId}|${t.studentMembershipId}`);
      if (!theirs) continue;
      const semesters = theirs.map((x) => x.semester);
      // The semester most of the papers are of: one course taken ahead moves nobody a year up.
      const times = (n: number) => semesters.filter((x) => x === n).length;
      const semester = [...semesters].sort((a, b) => times(b) - times(a) || a - b)[0]!;
      const key = `${term.academicYear.slice(0, 4)}|${Math.ceil(semester / 2)}`;
      const sat = by.get(key) ?? { points: new Map(), last: new Map(), behind: new Set(), begun: new Set(), out: new Set() };
      sat.points.set(t.studentMembershipId, [...(sat.points.get(t.studentMembershipId) ?? []), ...(t.sgpaHundredths === null ? [] : [t.sgpaHundredths / 100])]);
      if (semester % 2 === 0) sat.last.set(t.studentMembershipId, t.status);
      if (t.status !== "PASS") sat.behind.add(t.studentMembershipId);
      const programme = programmeOf?.get(theirs.find((x) => x.semester === semester)!.courseId);
      if (programme) (semester % 2 === 0 ? sat.out : sat.begun).add(programme);
      by.set(key, sat);
    }
  }
  const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return new Map(
    [...by].map(([key, { points, last, behind, begun, out }]): [string, YearOfStudy] => {
      const wentOn = [...last].filter(([, status]) => proceeded(status)).map(([student]) => student);
      const means = wentOn.map((s) => points.get(s)!).filter((xs) => xs.length > 0).map(mean);
      return [key, { appeared: points.size, wentOn: last.size > 0 && [...begun].every((p) => out.has(p)) ? wentOn.length : null, passedAll: wentOn.filter((s) => !behind.has(s)).length, mean: means.length ? mean(means) : null }];
    }),
  );
}

/**
 * PASS RATES BY OFFERING for a term, from its published results: each
 * offering's registered students' course results. For the HOD's and the
 * principal's pages (the academics builder's), read with the plain client —
 * the caller has already bound the person and the college.
 */
export async function passRateByOffering(schoolId: string, termId: string): Promise<{ offeringId: string; courseId: string; code: string; facultyName: string | null; divisionName: string | null; appeared: number; passed: number; passRatePercent: number }[]> {
  const [{ satRows }, offerings] = await Promise.all([publishedRows(schoolId, termId), offeringsOfTerm(schoolId, termId)]);
  const courses = await coursesOf(schoolId, offerings.map((o) => o.courseId));
  return offerings.map((o) => {
    const rows = satRows.filter((r) => r.courseId === o.courseId && o.students.includes(r.studentMembershipId));
    const r = rate(o.offeringId, courses.get(o.courseId)?.code ?? "—", rows.length, rows.filter((x) => x.status === "PASS").length);
    return { offeringId: o.offeringId, courseId: o.courseId, code: r.label, facultyName: o.facultyName, divisionName: o.divisionName, appeared: r.appeared, passed: r.passed, passRatePercent: r.passRatePercent };
  });
}

/**
 * A DEPARTMENT'S RESULTS for a term (the HOD's "results and outcomes"):
 * pass rate overall and by course, the toppers by SGPA (of a regular session,
 * and only those who passed everything in it), and the backlogs its students
 * carry in their degree, a minor's or honours' left out. Plain client; the caller binds the HOD to the department.
 * The figures are the main examination's; the papers sat again in a repeat
 * session of the term are counted apart in `repeat` (null when none was sat).
 */
export async function resultsForDepartment(schoolId: string, departmentId: string, termId: string): Promise<{ appeared: number; passed: number; passRatePercent: number; byCourse: PassRateRow[]; toppers: { studentMembershipId: string; name: string; sgpa: number }[]; openBacklogs: number; repeat: { appeared: number; passed: number } | null }> {
  const [{ runs, courseRows, satRows, firstTerms }, offerings, deptCourses] = await Promise.all([
    publishedRows(schoolId, termId),
    offeringsOfTerm(schoolId, termId, departmentId),
    // The department's own courses (its programmes' schemes): an affiliated college's imported results name courses the
    // term may hold no offering of (the integration builder, 4 Oct 2026 — the hand-off from the result import read nothing).
    db.course.findMany({ where: { schoolId, scheme: { programme: { departmentId } } }, select: { id: true } }),
  ]);
  const ownCourses = new Set(deptCourses.map((c) => c.id));
  const students = new Set([...offerings.flatMap((o) => o.students), ...courseRows.filter((r) => ownCourses.has(r.courseId)).map((r) => r.studentMembershipId)]);
  const courseIds = new Set([...offerings.map((o) => o.courseId), ...satRows.filter((r) => ownCourses.has(r.courseId)).map((r) => r.courseId)]);
  const rows = satRows.filter((r) => courseIds.has(r.courseId) && students.has(r.studentMembershipId));
  const repeatRuns = new Set(runs.filter((r) => r.session.kind === "SUPPLEMENTARY").map((r) => r.id));
  const again = courseRows.filter((r) => repeatRuns.has(r.runId) && r.status !== "ABSENT" && students.has(r.studentMembershipId) && (courseIds.has(r.courseId) || ownCourses.has(r.courseId)));
  const courses = await coursesOf(schoolId, [...courseIds]);
  const byCourse = [...courseIds].map((id) => {
    const mine = rows.filter((r) => r.courseId === id);
    return { ...rate(id, courses.get(id)?.code ?? "—", mine.length, mine.filter((r) => r.status === "PASS").length), ...partRates(mine) };
  });
  const best = firstTerms.filter((t) => students.has(t.studentMembershipId) && t.status === "PASS" && t.sgpaHundredths !== null).sort((a, b) => (b.sgpaHundredths ?? 0) - (a.sgpaHundredths ?? 0));
  const terms = best.filter((t, i) => best.findIndex((x) => x.studentMembershipId === t.studentMembershipId) === i).slice(0, 5);
  const names = new Map((terms.length ? await db.membership.findMany({ where: { id: { in: terms.map((t) => t.studentMembershipId) } }, select: { id: true, user: { select: { name: true } } } }) : []).map((m) => [m.id, m.user.name]));
  const open = students.size ? await db.backlog.findMany({ where: { schoolId, status: "OPEN", studentMembershipId: { in: [...students] } }, select: { studentMembershipId: true, courseId: true } }) : [];
  const tracks = await trackCoursesOf(schoolId, [...new Set(open.map((b) => b.studentMembershipId))]);
  const openBacklogs = open.filter((b) => !tracks.get(b.studentMembershipId)!.beside.has(b.courseId)).length;
  const all = rate("all", "all", rows.length, rows.filter((r) => r.status === "PASS").length);
  return { appeared: all.appeared, passed: all.passed, passRatePercent: all.passRatePercent, byCourse, toppers: terms.map((t) => ({ studentMembershipId: t.studentMembershipId, name: names.get(t.studentMembershipId) ?? "—", sgpa: sgpaNumber(t.sgpaHundredths)! })), openBacklogs, repeat: again.length ? { appeared: again.length, passed: again.filter((r) => r.status === "PASS").length } : null };
}

/**
 * The main sessions whose point on the list over sessions tells the result of a course left out as too small: more
 * students there did not pass everything than the courses shown have papers not passed, so the others are the small one's.
 * And one where everybody passed, or nobody did, with a group of fewer than five among them: the page hides that group's result.
 */
async function sessionsThatTell(schoolId: string, runs: Awaited<ReturnType<typeof publishedRuns>>, rates: Awaited<ReturnType<typeof runPassRates>>): Promise<Set<string>> {
  const main = runs.filter((r) => r.session.kind !== "SUPPLEMENTARY");
  const rows = main.length ? await db.courseResult.groupBy({ by: ["runId", "courseId", "status"], where: { runId: { in: main.map((r) => r.id) }, kind: "REGULAR" }, _count: true }) : [];
  const termOfRun = new Map(main.map((r) => [r.id, r.session.termId]));
  const sat = new Map<string, number>();
  const at = (r: { runId: string; courseId: string }) => `${termOfRun.get(r.runId)}|${r.courseId}`;
  for (const r of rows) if (r.status !== "ABSENT") sat.set(at(r), (sat.get(at(r)) ?? 0) + r._count);
  const alike = main.filter((r) => [0, 100].includes(rates.get(r.id)!.passRatePercent) && rates.get(r.id)!.appeared >= LEAST_IN_GROUP);
  const there = alike.length ? await db.courseResult.groupBy({ by: ["runId", "studentMembershipId"], where: { runId: { in: alike.map((r) => r.id) }, kind: "REGULAR", status: { not: "ABSENT" } } }) : [];
  const { fewAmong } = await import("./exam-result-groups");
  const telling = new Set((await Promise.all(alike.map(async (r) => ((await fewAmong(schoolId, there.filter((x) => x.runId === r.id).map((x) => x.studentMembershipId))) ? [r.id] : [])))).flat());
  return new Set(main.filter((run) => {
    if (telling.has(run.id)) return true;
    const mine = rows.filter((r) => r.runId === run.id);
    const few = mine.some((r) => r.status !== "ABSENT" && sat.get(at(r))! < LEAST_IN_GROUP);
    const { appeared, passRatePercent } = rates.get(run.id)!;
    const notPassed = appeared - Math.round((passRatePercent * appeared) / 100);
    return few && appeared >= LEAST_IN_GROUP && notPassed > mine.filter((r) => r.status !== "PASS" && (sat.get(at(r)) ?? 0) >= LEAST_IN_GROUP).reduce((n, r) => n + r._count, 0);
  }).map((r) => r.id));
}

type Offerings = Awaited<ReturnType<typeof offeringsOfTerm>>;
/** One course's sitters by class, and those of no class: what a reader could subtract from the course's own line. */
async function classesOf(rows: readonly { courseId: string; studentMembershipId: string; status: string }[], offerings: Offerings, courseId: string) {
  const counted = (key: string, xs: readonly { status: string }[]) => ({ key, label: "", appeared: xs.length, passed: xs.filter((r) => r.status === "PASS").length });
  const all = rows.filter((r) => r.courseId === courseId);
  const mine = offerings.filter((o) => o.courseId === courseId).map((o) => ({ id: o.offeringId, rows: all.filter((r) => o.students.includes(r.studentMembershipId)) })).filter((p) => p.rows.length > 0);
  const rest = all.filter((r) => !mine.some((p) => p.rows.includes(r)));
  return [...mine.map((p) => counted(p.id, p.rows)), ...(rest.length ? [counted("REST", rest)] : [])];
}
/** The courses, of five sitters and more, whose own rate says how a class of fewer than five did, as everybody passed or nobody did. The quality cell's list leaves them out. */
export async function coursesThatTell(schoolId: string, termId: string, satRows: readonly { courseId: string; studentMembershipId: string; status: string }[], given?: Offerings): Promise<Set<string>> {
  const { totalTells } = await import("./exam-result-groups");
  const offerings = given ?? (await offeringsOfTerm(schoolId, termId));
  const out = new Set<string>();
  for (const id of new Set(satRows.map((r) => r.courseId))) if (satRows.filter((r) => r.courseId === id).length >= LEAST_IN_GROUP && totalTells(await classesOf(satRows, offerings, id))) out.add(id);
  return out;
}

/** GET /api/v1/exam-cell/analytics — pass rate by course, faculty and division, the trend over sessions, the first-year figures. */
export async function examAnalytics(ctx: ActiveContext, termId?: string): Promise<ExamAnalytics> {
  const cell = await analysisReader(ctx);
  const terms = await termsOf(cell.schoolId);
  const chosen = termId ?? terms[0]?.id ?? null;
  const [scoped, all] = await Promise.all([chosen ? publishedRows(cell.schoolId, chosen) : Promise.resolve(null), publishedRuns(cell.schoolId)]);
  const satRows = scoped?.satRows ?? [];
  const firstRows = scoped?.firstRows ?? [];
  const courses = await coursesOf(cell.schoolId, firstRows.map((r) => r.courseId));
  const byCourse = [...new Set(satRows.map((r) => r.courseId))].map((id) => {
    const rows = satRows.filter((r) => r.courseId === id);
    return { ...rate(id, courses.get(id)?.code ?? "—", rows.length, rows.filter((r) => r.status === "PASS").length), ...partRates(rows) };
  });
  const offerings = chosen ? await offeringsOfTerm(cell.schoolId, chosen) : [];
  const parts = offerings.map((o) => ({ o, rows: satRows.filter((r) => r.courseId === o.courseId && o.students.includes(r.studentMembershipId)) }));
  // THE QUALITY CELL IS GIVEN NO RESULT OF A FEW, NOR WHAT TELLS IT BY SUBTRACTION. A teacher's or a division's row counts the
  // papers of a course that is shown, and where a part of such a course is small, as much of the rest is left out with it.
  const untold = new Set<(typeof parts)[number]>();
  const unlisted = cell.small || !chosen ? new Set<string>() : await coursesThatTell(cell.schoolId, chosen, satRows, offerings);
  if (!cell.small) {
    const { fewAmong, hideSmall } = await import("./exam-result-groups");
    // Every paper of every course passed says that everybody did, a small group too: the course with the fewest sitters is left out.
    const listed = byCourse.filter((x) => x.appeared >= LEAST_IN_GROUP && !unlisted.has(x.key)).sort((a, b) => a.appeared - b.appeared || a.label.localeCompare(b.label));
    if (!unlisted.size && listed.length > 0 && byCourse.length === listed.length && firstRows.every((r) => r.status === "PASS") && (await fewAmong(cell.schoolId, satRows.map((r) => r.studentMembershipId)))) unlisted.add(listed[0]!.key);
    for (const course of byCourse) {
      const told = new Map(hideSmall(await classesOf(satRows, offerings, course.key)).map((x) => [x.key, x]));
      const small = [...told.values()].some((x) => x.appeared < LEAST_IN_GROUP);
      // Nor the rate of one part of the course which everybody there passed, or nobody.
      if (small && course.parts) {
        const parts = course.parts.filter((p) => p.passed > 0 && p.passed < p.appeared);
        if (parts.length) course.parts = parts;
        else delete course.parts;
      }
      for (const p of parts) if (p.o.courseId === course.key && p.rows.length > 0 && (course.appeared < LEAST_IN_GROUP || unlisted.has(course.key) || told.get(p.o.offeringId)!.passed === null)) untold.add(p);
    }
  }
  let smallLeftOut = 0;
  const papersNotCounted = [...untold].reduce((n, p) => n + p.rows.length, 0);
  const group = (keyOf: (o: (typeof offerings)[number]) => string | null, labelOf: (o: (typeof offerings)[number]) => string | null) => {
    const by = new Map<string, { label: string; appeared: number; passed: number }>();
    const without = new Set<string>();
    for (const p of parts) {
      const { o, rows } = p;
      const key = keyOf(o);
      if (!key) continue;
      const had = by.get(key) ?? { label: labelOf(o) ?? "—", appeared: 0, passed: 0 };
      if (untold.has(p)) {
        without.add(key);
        by.set(key, had);
        continue;
      }
      had.appeared += rows.length;
      had.passed += rows.filter((r) => r.status === "PASS").length;
      by.set(key, had);
    }
    // One all of whose papers are left out is not listed: "0 sat" would be untrue.
    const listed = [...by.entries()].filter(([k, v]) => v.appeared > 0 || !without.has(k));
    smallLeftOut += by.size - listed.length;
    return listed.map(([k, v]) => rate(k, v.label, v.appeared, v.passed));
  };
  // A supplementary session is a point of its own under its own name: those who sat it. A regular session's is its first-time students.
  const rates = await runPassRates(all.map((r) => ({ id: r.id, kind: r.session.kind })));
  const tells = cell.small ? new Set<string>() : await sessionsThatTell(cell.schoolId, all, rates);
  const trend = all.map((r) => ({ sessionId: r.session.id, sessionName: r.session.name, publishedAt: r.publishedAt?.toISOString() ?? null, ...rates.get(r.id)! })).filter((x, i) => !tells.has(all[i]!.id));
  smallLeftOut += tells.size;
  // NBA's first-year figures are the academic year's and not the term's: whether a student went on is said by the year's
  // last semester alone. Of the whole college, by the accreditation report's own sums.
  const year = terms.find((x) => x.id === chosen)?.academicYear.slice(0, 4);
  const inYear = terms.filter((x) => year !== undefined && x.academicYear.slice(0, 4) === year).reverse();
  const courseRows = inYear.length ? await db.course.findMany({ where: { schoolId: cell.schoolId }, select: { id: true, semester: true, scheme: { select: { programmeId: true, programme: { select: { durationYears: true } } } } } }) : [];
  // A course of study of one semester has no second one to go on to: its students are in no first-year figure, and the
  // page says so. A longer one whose second semester is not entered yet waits like any other.
  const twoSemesters = new Set(courseRows.filter((x) => x.semester >= 2 || x.scheme.programme.durationYears > 1).map((x) => x.scheme.programmeId));
  const [semesters, single] = [courseRows.filter((x) => twoSemesters.has(x.scheme.programmeId)), courseRows.filter((x) => !twoSemesters.has(x.scheme.programmeId))];
  const programmeOf = new Map(semesters.map((x) => [x.id, x.scheme.programmeId]));
  const first = (await yearsOfStudy(cell.schoolId, inYear, new Map(semesters.map((x) => [x.id, x.semester])), undefined, programmeOf)).get(`${year}|1`) ?? { appeared: 0, wentOn: null, passedAll: 0, mean: null };
  const oneSemester = single.length ? await db.courseResult.count({ where: { schoolId: cell.schoolId, courseId: { in: single.map((x) => x.id) }, kind: "REGULAR", status: { not: "ABSENT" }, run: { status: "PUBLISHED", session: { termId: { in: inYear.map((x) => x.id) }, kind: { not: "SUPPLEMENTARY" } } } }, take: 1 }) : 0;
  const { appeared, wentOn, mean } = first;
  // Nobody went on: the index is a real nought. One to four did: a mean of so few is their own.
  const shown = mean !== null && wentOn !== null && wentOn >= SURVEY_MIN_RESPONSES;
  const hundredths = (n: number) => Math.round((n + 1e-9) * 100) / 100;
  const firstYear = { appeared, wentOn, meanSgpa: shown ? hundredths(mean) : null, api: wentOn === 0 ? 0 : shown ? hundredths(performanceIndex({ APPEARED: appeared, WENT_ON: wentOn, MEAN_GRADE_POINT: mean })) : null, successRatePercent: wentOn === null ? null : Math.round((first.passedAll / appeared) * 1000) / 10, ...(oneSemester ? { oneSemesterLeftOut: true } : {}) };
  const readable = <T extends { appeared: number }>(rows: T[]) => {
    const kept = cell.small ? rows : rows.filter((r) => r.appeared === 0 || r.appeared >= LEAST_IN_GROUP);
    smallLeftOut += rows.length - kept.length;
    return kept;
  };
  smallLeftOut += unlisted.size;
  return {
    termId: chosen,
    terms: terms.map((t) => ({ id: t.id, name: t.name })),
    byCourse: readable(byCourse.filter((x) => !unlisted.has(x.key))).sort((a, b) => a.label.localeCompare(b.label)),
    byFaculty: readable(group((o) => o.facultyMembershipId, (o) => o.facultyName)),
    byDivision: readable(group((o) => o.divisionId, (o) => o.divisionName)),
    trend: readable(trend),
    firstYear,
    ...(smallLeftOut ? { smallLeftOut } : {}),
    ...(papersNotCounted ? { papersNotCounted } : {}),
  };
}
