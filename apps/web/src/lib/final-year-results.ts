import "server-only";
import { dateKeyInZone } from "./dates";
import { db } from "./db";
import { formCourses, papersToSit } from "./exam-cell";
import { publishedRows } from "./exam-cell-marks";
import { runsFirstPublishedBetween } from "./exam-first-published";
import { missedIn } from "./exam-missed-papers";
import { trackCoursesOf, type TrackCourses } from "./track-credits";

import { BATCH_SEAT, divisionsOf, finishedBefore, passingYear, yearJoined } from "./placement-record";

export { batchStudents, divisionsOf, finalResults, passingYear } from "./placement-record";

/**
 * THE RESULTS OF THE FINAL YEAR (NAAC-05, 23 December 2026). NAAC asks how many final-year students passed, "excluding
 * backlog students" (metric 2.6.3 for affiliated colleges, 2.6.2 for autonomous ones). So a year's figure is of the
 * students who sat, in a regular session, their own papers of the last semester of their own programme. An earlier
 * semester, a supplementary session and an old paper on the same form neither add a student nor fail one, nor does a paper
 * of a minor or honours, without which the degree is given (track-credits.ts).
 *
 * THE YEAR IS THE TERM'S: May's examination belongs to the year that ended with it, though its result comes out in July.
 */
export type YearResults = {
  /** The academic year, by the calendar year it begins in. */
  year: number;
  /** The final-year students who sat, each once, and those of them who passed every paper. Nobody appeared: no such result is on record. */
  appeared: number;
  passed: number;
  /** The final-year students in neither number, since the college holds their result back; they come in with the corrected run. */
  heldBack: number;
  /** Those students, for a return that asks for them by programme, category and sex. */
  finalists: { student: string; passed: boolean; programmeId: string }[];
  /** The runs those were read from. */
  runs: { id: string; number: number }[];
  /** The students who sat any paper of the year's examinations, repeat ones too, each once. */
  examined: number;
  /** Every session of the year whose result is out. */
  sessionIds: string[];
  /** The examination that closed the year: the regular sessions of its last term with even-semester papers. Empty while the result of any of them is not out. */
  yearEnd: { sessionId: string; firstPublishedAt: Date }[];
};

/** The results of these academic years, one entry for each year asked. `programmeIds` narrows the final-year students alone. */
export async function resultsOfYears(schoolId: string, years: readonly number[], programmeIds?: readonly string[]): Promise<YearResults[]> {
  const out = new Map(years.map((year): [number, YearResults] => [year, { year, appeared: 0, passed: 0, heldBack: 0, finalists: [], runs: [], examined: 0, sessionIds: [], yearEnd: [] }]));
  // From the first result ever: the term, not the day of publication, says which year a result is of.
  const latest = new Map((await runsFirstPublishedBetween(schoolId, new Date(0), new Date())).map((r) => [r.id, r]));
  const sessions = latest.size ? await db.examSession.findMany({ where: { schoolId, id: { in: [...latest.values()].map((r) => r.sessionId) } }, select: { termId: true } }) : [];
  const terms = sessions.length ? await db.academicTerm.findMany({ where: { schoolId, id: { in: [...new Set(sessions.map((s) => s.termId))] } }, orderBy: [{ startsOn: "asc" }, { id: "asc" }], select: { id: true, academicYear: true } }) : [];
  const finals = new Map<number, Map<string, boolean>>();
  const programmeOf = new Map<string, string>();
  const sat = new Map<number, Set<string>>();
  // One term at a time: a college's rows of five years are never held together.
  for (const term of terms) {
    const year = out.get(Number(term.academicYear.slice(0, 4)));
    if (!year) continue;
    const { runs, courseRows, firstRows, satRows } = await publishedRows(schoolId, term.id);
    const present = runs.filter((r) => latest.has(r.id));
    const presentIds = new Set(present.map((r) => r.id));
    year.sessionIds.push(...present.map((r) => r.session.id));
    const satHere = sat.get(year.year) ?? new Set<string>();
    for (const r of courseRows) if (presentIds.has(r.runId) && r.status !== "ABSENT") satHere.add(r.studentMembershipId);
    sat.set(year.year, satHere);

    const last = await lastPapers(schoolId, satRows.map((r) => r.courseId));
    const evenRuns = new Set(satRows.filter((r) => (last.get(r.courseId)?.semester ?? 1) % 2 === 0).map((r) => r.runId));
    const closing = present.filter((r) => evenRuns.has(r.id)).map((r) => ({ sessionId: r.session.id, firstPublishedAt: latest.get(r.id)!.firstPublishedAt }));
    // The terms come in their order, so a later one that closes the year takes the place of an earlier one.
    if (closing.length) year.yearEnd = (await moreToCome(schoolId, term.id, present.map((r) => r.session.id))) ? [] : closing;

    const lastRows = satRows.filter((r) => presentIds.has(r.runId) && last.get(r.courseId)?.isLast && (!programmeIds || programmeIds.includes(last.get(r.courseId)!.programmeId)));
    const tracks = await trackCoursesOf(schoolId, [...new Set(lastRows.map((r) => r.studentMembershipId))]);
    const finalRows = lastRows.filter((r) => ofDegree(tracks, r));
    const mine = await ownProgrammes(schoolId, finalRows.map((r) => r.studentMembershipId));
    // Whoever sat this programme's papers alone in the term was its student, though the one seat has since moved on (a graduate now in the master's).
    const satIn = new Map<string, Set<string>>();
    for (const r of satRows) satIn.set(r.studentMembershipId, (satIn.get(r.studentMembershipId) ?? new Set<string>()).add(last.get(r.courseId)?.programmeId ?? ""));
    const ownRows = finalRows.filter((r) => mine.has(`${r.studentMembershipId}|${last.get(r.courseId)!.programmeId}`) || satIn.get(r.studentMembershipId)!.size === 1);
    const sitting = new Set(ownRows.map((r) => `${r.runId}|${r.studentMembershipId}`));
    for (const r of ownRows) programmeOf.set(`${year.year}|${r.studentMembershipId}`, last.get(r.courseId)!.programmeId);
    if (!sitting.size) continue;
    // A paper the college barred the student from, or nobody entered the student for, is not passed, also where it was
    // sat and passed since: the figure is of the first sitting. The first stands on the form alone, the second on the old paper.
    const failing = new Set([...firstRows.filter((r) => r.status !== "PASS" && ofDegree(tracks, r)).map((r) => `${r.runId}|${r.studentMembershipId}`), ...(await barredFromPapers(present, sitting, tracks)), ...(await notEnteredFor(schoolId, present, sitting, satRows, tracks))]);
    const students = finals.get(year.year) ?? new Map<string, boolean>();
    for (const key of sitting) {
      const student = key.slice(key.indexOf("|") + 1);
      students.set(student, (students.get(student) ?? true) && !failing.has(key));
    }
    finals.set(year.year, students);
    const read = new Set([...sitting].map((k) => k.slice(0, k.indexOf("|"))));
    year.runs.push(...present.filter((r) => read.has(r.id)).map((r) => ({ id: r.id, number: latest.get(r.id)!.number })));
  }
  const held = latest.size ? await heldFinalists(schoolId) : [];
  for (const year of out.values()) {
    const counted = finals.get(year.year);
    year.heldBack = new Set(held.filter((h) => h.year === year.year && (!programmeIds || programmeIds.includes(h.programmeId)) && !counted?.has(h.student)).map((h) => h.student)).size;
    year.finalists = [...(finals.get(year.year) ?? [])].map(([student, passed]) => ({ student, passed, programmeId: programmeOf.get(`${year.year}|${student}`)! }));
    year.appeared = year.finalists.length;
    year.passed = year.finalists.filter((s) => s.passed).length;
    year.examined = sat.get(year.year)?.size ?? 0;
  }
  return [...out.values()];
}

/**
 * The final-year students whose result stands out of a published one, held back when it was worked out: entered in a
 * regular session for a paper of the last semester of their own programme, and not marked absent from every such paper.
 * One released since is among them until the corrected run is published, as the figures are without them till then.
 */
export async function heldFinalists(schoolId: string): Promise<{ student: string; programmeId: string; year: number }[]> {
  const held = await db.examWithheld.findMany({ where: { schoolId }, select: { sessionId: true, studentMembershipId: true, createdAt: true, releasedAt: true } });
  const runs = held.length ? await db.resultRun.findMany({ where: { schoolId, status: "PUBLISHED", sessionId: { in: [...new Set(held.map((h) => h.sessionId))] }, session: { kind: { not: "SUPPLEMENTARY" } } }, select: { sessionId: true, computedAt: true, session: { select: { termId: true } } } }) : [];
  const runOf = new Map(runs.map((r) => [r.sessionId, r]));
  const out = held.filter((h) => {
    const run = runOf.get(h.sessionId);
    return run && h.createdAt <= run.computedAt && (!h.releasedAt || h.releasedAt > run.computedAt);
  });
  if (!out.length) return [];
  const [who, sessionIds] = [[...new Set(out.map((h) => h.studentMembershipId))], [...new Set(out.map((h) => h.sessionId))]];
  const [forms, terms, marks] = await Promise.all([
    db.examForm.findMany({ where: { schoolId, sessionId: { in: sessionIds }, studentMembershipId: { in: who } }, select: { sessionId: true, studentMembershipId: true, coursesJson: true } }),
    db.academicTerm.findMany({ where: { schoolId, id: { in: runs.map((r) => r.session.termId) } }, select: { id: true, academicYear: true } }),
    db.examMark.findMany({ where: { schoolId, sessionId: { in: sessionIds }, studentMembershipId: { in: who } }, orderBy: { version: "asc" }, select: { sessionId: true, studentMembershipId: true, courseId: true, absent: true } }),
  ]);
  const yearOf = new Map(terms.map((t) => [t.id, Number(t.academicYear.slice(0, 4))]));
  const absent = new Map(marks.map((m) => [`${m.sessionId}|${m.studentMembershipId}|${m.courseId}`, m.absent]));
  const papers = new Map(forms.map((f) => [`${f.sessionId}|${f.studentMembershipId}`, papersToSit(f.coursesJson).filter((c) => c.kind === "REGULAR").map((c) => c.courseId)]));
  const [last, own, tracks] = await Promise.all([lastPapers(schoolId, [...papers.values()].flat()), ownProgrammes(schoolId, who), trackCoursesOf(schoolId, who)]);
  return out.flatMap((h) => {
    const key = `${h.sessionId}|${h.studentMembershipId}`;
    const paper = (papers.get(key) ?? []).find((id) => last.get(id)?.isLast && ofDegree(tracks, { ...h, courseId: id }) && own.has(`${h.studentMembershipId}|${last.get(id)!.programmeId}`) && !absent.get(`${key}|${id}`));
    const year = yearOf.get(runOf.get(h.sessionId)!.session.termId);
    return paper && year !== undefined ? [{ student: h.studentMembershipId, programmeId: last.get(paper)!.programmeId, year }] : [];
  });
}

/** Whether another regular session of the term with even-semester papers is being held or marked: the year's last result is then not out. */
async function moreToCome(schoolId: string, termId: string, out: readonly string[]): Promise<boolean> {
  const held = await db.examSchedule.findMany({ where: { schoolId, session: { termId, kind: "REGULAR", status: { in: ["CONDUCT", "ASSESSMENT"] }, id: { notIn: [...out] } } }, select: { courseId: true }, distinct: ["courseId"] });
  const courses = held.length ? await db.course.findMany({ where: { schoolId, id: { in: held.map((h) => h.courseId) } }, select: { semester: true } }) : [];
  return courses.some((c) => c.semester % 2 === 0);
}

/** Whether a paper is of the ordinary degree: not of a minor or honours. Of a student nobody asked of, it is. */
const ofDegree = (tracks: ReadonlyMap<string, TrackCourses>, p: { studentMembershipId: string; courseId: string }) => !tracks.get(p.studentMembershipId)?.beside.has(p.courseId);

/** Of each course: its semester, its programme, and whether it is a paper of the scheme's last semester. */
async function lastPapers(schoolId: string, courseIds: readonly string[]) {
  const ids = [...new Set(courseIds)];
  const courses = ids.length ? await db.course.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, semester: true, schemeId: true, scheme: { select: { programmeId: true, programme: { select: { durationYears: true } } } } } }) : [];
  const ends = courses.length ? await db.course.groupBy({ by: ["schemeId"], where: { schoolId, schemeId: { in: [...new Set(courses.map((c) => c.schemeId))] } }, _max: { semester: true } }) : [];
  const end = new Map(ends.map((e) => [e.schemeId, e._max.semester ?? 0]));
  // A scheme whose courses are entered only for the early years has no last semester here yet (as finalResults reads it).
  return new Map(courses.map((c) => [c.id, { semester: c.semester, programmeId: c.scheme.programmeId, isLast: c.semester >= end.get(c.schemeId)! && c.semester >= c.scheme.programme.durationYears * 2 - 1 }]));
}

/** "student|programme" for each programme the students sit or sat in: an elective out of another programme's last semester makes nobody its final-year student. */
async function ownProgrammes(schoolId: string, studentIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(studentIds)];
  if (!ids.length) return new Set();
  const where = { schoolId, studentMembershipId: { in: ids } };
  const select = { studentMembershipId: true, programmeId: true } as const;
  const [seats, enrolments] = await Promise.all([db.studentProgramme.findMany({ where, select }), db.programmeEnrolment.findMany({ where, select })]);
  return new Set([...seats, ...enrolments].map((s) => `${s.studentMembershipId}|${s.programmeId}`));
}

/** "run|student" for each of these sitters whom attendance barred from one of the term's own papers. */
async function barredFromPapers(runs: readonly { id: string; session: { id: string } }[], sitting: ReadonlySet<string>, tracks: ReadonlyMap<string, TrackCourses>): Promise<string[]> {
  const runOf = new Map(runs.map((r) => [r.session.id, r.id]));
  const forms = await db.examForm.findMany({ where: { sessionId: { in: [...runOf.keys()] }, coursesJson: { contains: "BARRED" } }, select: { sessionId: true, studentMembershipId: true, coursesJson: true } });
  return forms.filter((f) => formCourses(f.coursesJson).some((c) => c.kind === "REGULAR" && c.mark === "BARRED" && ofDegree(tracks, { ...f, courseId: c.courseId }))).map((f) => `${runOf.get(f.sessionId)}|${f.studentMembershipId}`).filter((k) => sitting.has(k));
}

/** The same for a paper of the term nobody entered them for, once the exam cell has opened it as an old one. */
async function notEnteredFor(schoolId: string, runs: readonly { id: string; session: { id: string } }[], sitting: ReadonlySet<string>, satRows: readonly { runId: string; studentMembershipId: string; courseId: string }[], tracks: ReadonlyMap<string, TrackCourses>): Promise<string[]> {
  const runOf = new Map(runs.map((r) => [r.session.id, r.id]));
  const sat = new Set(satRows.map((r) => `${r.runId}|${r.studentMembershipId}|${r.courseId}`));
  const missed = await missedIn(schoolId, [...runOf.keys()], [...sitting].map((k) => k.slice(k.indexOf("|") + 1)));
  return missed.filter((m) => ofDegree(tracks, m) && !sat.has(`${runOf.get(m.sessionId)}|${m.studentMembershipId}|${m.courseId}`)).map((m) => `${runOf.get(m.sessionId)}|${m.studentMembershipId}`).filter((k) => sitting.has(k));
}

/** The students a college admitted for one year of passing, and how many of them passed out in it. */
export type FinishedBatch = {
  batchYear: number;
  admitted: number;
  finished: number;
  /** Of those not finished: nothing on record says how their course ended. */
  notKnown: number;
  /** Of those not finished: the result of their last semester is held back by the college. */
  heldBack: number;
  /** Programmes of the batch with no final result and no graduate on record. Their students are in none of the counts above. */
  noFinals: { code: string; students: number }[];
};

/**
 * WHO FINISHED IN THE STATED TIME (RANK-08, 23 December 2026). The ranking asks what share of the students admitted
 * passed the university's examinations in the years the course is meant to take, so whoever left on the way or still
 * owes a paper counts among the admitted, as in the engineering board's success rate (council-filings.ts).
 *
 * A student finished in time when the results of the last semester are on record and, by the examinations of the final
 * academic year with their repeats, no paper was left to pass. Where the university's results are not kept here, the
 * office's own record of the graduation speaks, if the leaving day is not after the November that follows: the office
 * writes that day when the results come in. A cancelled admission was never one.
 */
export async function finishedInTime(schoolId: string, batchYears: readonly number[], zone: string): Promise<FinishedBatch[]> {
  const { admissions: every } = await everyAdmission(schoolId);
  const [judged, held] = await Promise.all([judgedInTime(schoolId, every, every.filter((a) => batchYears.includes(a.batchYear) && a.status !== "CANCELLED"), zone), heldFinalists(schoolId)]);
  return batchYears.map((batchYear) => {
    const out: FinishedBatch = { batchYear, admitted: 0, finished: 0, notKnown: 0, heldBack: 0, noFinals: [] };
    const mine = judged.filter((j) => j.batchYear === batchYear);
    for (const programmeId of new Set(mine.map((j) => j.programmeId))) {
      const batch = mine.filter((j) => j.programmeId === programmeId);
      if (!batch.some((j) => j.satLast || j.graduate)) {
        out.noFinals.push({ code: batch[0]!.code, students: batch.length });
        continue;
      }
      out.admitted += batch.length;
      out.finished += batch.filter((j) => j.finished).length;
      out.notKnown += batch.filter((j) => !j.known).length;
      out.heldBack += batch.filter((j) => !j.finished && held.some((h) => h.student === j.student && h.programmeId === j.programmeId && h.year < batchYear)).length;
    }
    out.noFinals.sort((a, b) => a.code.localeCompare(b.code, "en"));
    return out;
  });
}

/** One student's admission to one programme. A cancelled one is in the list, as `status` says, and counts nowhere. */
export type Admission = {
  student: string;
  programmeId: string;
  /** The programme's code; empty for one no longer kept. */
  code: string;
  entryYear: number;
  /** The year of passing, and the year of study joined (placement-record.ts). */
  batchYear: number;
  joinedYear: number;
  /** ENTRY_KINDS, or null: the way in is not on record. */
  entryKind: string | null;
  seatKind: string | null;
  status: string | null;
};
/**
 * Every admission of the college, one for each student and programme. `movedOn`: the enrolments left behind by students who
 * have since moved to another course here; they are no second admissions and stand in no count.
 */
export async function everyAdmission(schoolId: string): Promise<{ admissions: Admission[]; movedOn: { student: string; programmeId: string; entryYear: number }[] }> {
  const [seats, enrolments] = await Promise.all([
    db.studentProgramme.findMany({ where: { schoolId }, select: { studentMembershipId: true, programmeId: true, ...BATCH_SEAT, programme: { select: { durationYears: true } } } }),
    db.programmeEnrolment.findMany({ where: { schoolId }, select: { studentMembershipId: true, programmeId: true, yearOfEntry: true, status: true, seatKind: true } }),
  ]);
  const [divisions, programmes] = await Promise.all([divisionsOf(schoolId, seats), db.programme.findMany({ where: { schoolId }, select: { id: true, code: true, durationYears: true } })]);
  const programmeOf = new Map(programmes.map((p) => [p.id, p]));
  const enrolmentOf = new Map(enrolments.map((e) => [`${e.studentMembershipId}|${e.programmeId}`, e]));
  const seatOf = new Map(seats.map((s) => [s.studentMembershipId, s]));
  // A seat moved to another programme leaves the old enrolment as it was, and the leaving closes it with the rest. That is a
  // change of programme and no second admission, unless the seat begins when the old course ends (a graduate now in the
  // master's), or the student left the old one and was enrolled afresh in the new.
  const finished = (e: (typeof enrolments)[number]) => (seatOf.has(e.studentMembershipId) ? finishedBefore(e, programmeOf.get(e.programmeId)!.durationYears, seatOf.get(e.studentMembershipId)!) : null);
  const admittedTwice = (e: (typeof enrolments)[number], seat: (typeof seats)[number]) => finished(e) !== null || (e.status === "LEFT" && enrolmentOf.has(`${e.studentMembershipId}|${seat.programmeId}`));
  const code = (programmeId: string) => programmeOf.get(programmeId)?.code ?? "";
  const elsewhere = enrolments.filter((e) => programmeOf.has(e.programmeId) && seatOf.get(e.studentMembershipId)?.programmeId !== e.programmeId);
  const again = (e: (typeof enrolments)[number]) => !seatOf.has(e.studentMembershipId) || admittedTwice(e, seatOf.get(e.studentMembershipId)!);
  return {
    admissions: [
      ...seats.map((s) => {
        const e = enrolmentOf.get(`${s.studentMembershipId}|${s.programmeId}`);
        return { student: s.studentMembershipId, programmeId: s.programmeId, code: code(s.programmeId), entryYear: s.entryYear, batchYear: passingYear(s, divisions), joinedYear: yearJoined(s, divisions), entryKind: s.entryKind, seatKind: e?.seatKind ?? null, status: e?.status ?? null };
      }),
      // A student has one seat, today's: a graduate of the college who went on to its master's stands in the enrolment alone.
      ...elsewhere.filter(again).map((e) => ({ student: e.studentMembershipId, programmeId: e.programmeId, code: code(e.programmeId), entryYear: e.yearOfEntry, ...(finished(e) ?? { batchYear: e.yearOfEntry + programmeOf.get(e.programmeId)!.durationYears, joinedYear: 1 }), entryKind: null, seatKind: e.seatKind, status: e.status })),
    ],
    movedOn: elsewhere.filter((e) => e.status !== "CANCELLED" && !again(e)).map((e) => ({ student: e.studentMembershipId, programmeId: e.programmeId, entryYear: e.yearOfEntry })),
  };
}

export type JudgedAdmission = Admission & {
  /** The results of the last semester are on record; the office recorded a graduation; and what the two come to. */
  satLast: boolean;
  graduate: boolean;
  finished: boolean;
  /** Something on record says how the course ended. */
  known: boolean;
};
/** Of `admitted`, who finished in the stated time (above). `every`: all the college's admissions, for the course a student began afterwards. */
export async function judgedInTime(schoolId: string, every: readonly Admission[], admitted: readonly Admission[], zone: string): Promise<JudgedAdmission[]> {
  if (!admitted.length) return [];
  const ids = [...new Set(admitted.map((a) => a.student))];
  const [papers, office] = await Promise.all([papersOf(schoolId, ids, [...new Set(admitted.map((a) => a.programmeId))]), leavingsOf(schoolId, ids, zone)]);
  return admitted.map((a) => {
    const { satLast, satLater, owes } = papers(a.student, a.programmeId, a.batchYear - 1);
    const left = office.get(a.student);
    // Whoever began another programme here had finished this one by then, and the leaving day is that of the later one.
    const next = every.filter((x) => x.student === a.student && x.programmeId !== a.programmeId && x.entryYear > a.entryYear).map((x) => `${x.entryYear}-06-01`).sort()[0];
    const graduate = a.status === "COMPLETED" || (!next && left?.reason === "GRADUATED");
    const day = next ?? left?.on ?? null;
    const inTime = graduate && day !== null && day <= `${a.batchYear}-11-30`;
    const finished = satLast ? !owes : inTime;
    return { ...a, satLast, graduate, finished, known: finished || satLast || satLater || owes || (graduate && day !== null) || a.status === "LEFT" || (!!left && (left.reason !== null || left.on < `${a.batchYear}-06-01`)) };
  });
}

/** When each of these students left and, where the office recorded it, why (GRADUATED, TRANSFERRED, LEFT). */
async function leavingsOf(schoolId: string, ids: readonly string[], zone: string): Promise<Map<string, { on: string; reason: string | null }>> {
  const [members, records] = await Promise.all([
    db.membership.findMany({ where: { schoolId, id: { in: [...ids] }, leftAt: { not: null } }, select: { id: true, leftAt: true } }),
    db.schoolRecord.findMany({ where: { schoolId, studentMembershipId: { in: [...ids] } }, select: { studentMembershipId: true, reason: true } }),
  ]);
  const why = new Map(records.map((r) => [r.studentMembershipId, r.reason]));
  return new Map(members.map((m) => [m.id, { on: dateKeyInZone(m.leftAt!, zone), reason: why.get(m.id) ?? null }]));
}

/** Of these students, by the examinations of an academic year: whether a paper of the programme's last semester was sat (`satLater`: in any year since, too), and whether any paper was still owed. A paper of a minor or honours is neither. */
async function papersOf(schoolId: string, ids: readonly string[], programmeIds: readonly string[]) {
  const [courses, failed, everyBacklog, tracks] = await Promise.all([
    db.course.findMany({ where: { schoolId, scheme: { programmeId: { in: [...programmeIds] } } }, select: { id: true } }),
    db.courseResult.findMany({ where: { schoolId, studentMembershipId: { in: [...ids] }, status: { not: "PASS" }, run: { status: "PUBLISHED" } }, select: { studentMembershipId: true }, distinct: ["studentMembershipId"] }),
    db.backlog.findMany({ where: { schoolId, studentMembershipId: { in: [...ids] } }, select: { studentMembershipId: true, courseId: true, firstFailedSessionId: true, clearedSessionId: true, status: true } }),
    trackCoursesOf(schoolId, ids),
  ]);
  const backlogs = everyBacklog.filter((b) => ofDegree(tracks, b));
  const last = new Map([...(await lastPapers(schoolId, courses.map((c) => c.id)))].filter(([, c]) => c.isLast).map(([id, c]) => [id, c.programmeId]));
  const select = { studentMembershipId: true, courseId: true, status: true, run: { select: { sessionId: true } } } as const;
  const mine = new Set(ids);
  // Every result of a student who ever failed one, and of the others their last semester's alone: a college's results of years are many.
  const [finals, all] = await Promise.all([
    last.size ? db.courseResult.findMany({ where: { schoolId, courseId: { in: [...last.keys()] }, run: { status: "PUBLISHED" } }, select }) : [],
    failed.length ? db.courseResult.findMany({ where: { schoolId, studentMembershipId: { in: failed.map((f) => f.studentMembershipId) }, run: { status: "PUBLISHED" } }, select }) : [],
  ]);
  const rows = [...finals.filter((r) => mine.has(r.studentMembershipId)), ...all].filter((r) => ofDegree(tracks, r));
  const sessionIds = [...new Set([...rows.map((r) => r.run.sessionId), ...backlogs.flatMap((b) => [b.firstFailedSessionId, ...(b.clearedSessionId ? [b.clearedSessionId] : [])])])];
  const [sessions, firstRuns] = await Promise.all([
    sessionIds.length ? db.examSession.findMany({ where: { schoolId, id: { in: sessionIds } }, select: { id: true, termId: true } }) : [],
    sessionIds.length ? db.resultRun.groupBy({ by: ["sessionId"], where: { sessionId: { in: sessionIds }, publishedAt: { not: null } }, _min: { publishedAt: true } }) : [],
  ]);
  const terms = sessions.length ? await db.academicTerm.findMany({ where: { schoolId, id: { in: [...new Set(sessions.map((s) => s.termId))] } }, select: { id: true, academicYear: true } }) : [];
  const yearOfTerm = new Map(terms.map((t) => [t.id, Number(t.academicYear.slice(0, 4))]));
  const yearOf = new Map(sessions.map((s) => [s.id, yearOfTerm.get(s.termId) ?? Infinity]));
  const outAt = new Map(firstRuns.map((r) => [r.sessionId, r._min.publishedAt?.getTime() ?? 0]));
  const by = <T extends { studentMembershipId: string }>(xs: readonly T[]) => {
    const map = new Map<string, T[]>();
    for (const x of xs) map.set(x.studentMembershipId, [...(map.get(x.studentMembershipId) ?? []), x]);
    return map;
  };
  const [resultsOf, backlogsOf] = [by(rows), by(backlogs)];
  return (student: string, programmeId: string, upTo: number): { satLast: boolean; satLater: boolean; owes: boolean } => {
    const mine = resultsOf.get(student) ?? [];
    const sat = (rs: typeof mine) => rs.some((r) => last.get(r.courseId) === programmeId && r.status !== "ABSENT");
    const then = mine.filter((r) => (yearOf.get(r.run.sessionId) ?? Infinity) <= upTo).sort((a, b) => (outAt.get(a.run.sessionId) ?? 0) - (outAt.get(b.run.sessionId) ?? 0));
    const latest = new Map(then.map((r) => [r.courseId, r.status]));
    // A paper barred for attendance has no result: it stands as an old paper alone.
    const open = (backlogsOf.get(student) ?? []).some((b) => (yearOf.get(b.firstFailedSessionId) ?? Infinity) <= upTo && (b.status !== "CLEARED" || (b.clearedSessionId !== null && (yearOf.get(b.clearedSessionId) ?? 0) > upTo)));
    return { satLast: sat(then), satLater: sat(mine), owes: open || [...latest.values()].some((x) => x !== "PASS") };
  };
}
