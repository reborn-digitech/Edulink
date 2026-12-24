import "server-only";
import {
  FIRST_DEGREE_LEVELS,
  academicYearWindow,
  bciMinimumWeeks,
  CORPS,
  LAW_INTERNSHIP_KINDS,
  NCTE_MIN_PRACTICE_WEEKS,
  TEACHER_COURSE_PRACTICE,
  teacherCourseOf,
  NSS_HOURS_PER_YEAR,
  parseStreams,
  weeksBetween,
  type CorpsCode,
  type CorpsSummary,
  type LawInternshipSummary,
  type NssSummary,
  type PracticalRecordSummary,
  type TeachingPracticeCourse,
  type TeachingPracticeSummary,
} from "@edulink/contracts";
import { db } from "./db";
import { readJsonArray } from "./json";
import { addDaysToKey, dateKeyInZone, todayKey } from "./dates";
import { batchStudents } from "./placement-record";
import { ranIn } from "./programme-facts";

/**
 * THE STREAM RECORDS' SUMMARIES (5 October 2026), what the council filings
 * (S1's PCI inspection, BCI return, NCTE return, the NAAC's criterion 3) and
 * the registrar's home read: each a pure read of the rows for one college and
 * one academic year — the window `${year}-06-01` … `${year + 1}-05-31`, the
 * filings' own (academicYearWindow) — computed on every call and never stored.
 * No session here: the caller has already decided who may read. A college
 * with none of the rows gets zeros; nothing here throws for a stream the
 * college does not have.
 */

const round1 = (n: number) => Math.round(n * 10) / 10;
const nameOf = (u: { name: string; preferredName: string | null }) => u.preferredName ?? u.name;

async function namesOf(ids: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await db.membership.findMany({ where: { id: { in: unique } }, select: { id: true, user: { select: { name: true, preferredName: true } } } });
  return new Map(rows.map((r) => [r.id, nameOf(r.user)]));
}

/** "2026–27" and "2026-27": how a division names the year it is for. */
function yearLabels(year: number): string[] {
  const yy = String((year + 1) % 100).padStart(2, "0");
  return [`${year}–${yy}`, `${year}-${yy}`];
}

/* ------------------------------------------------------ practical record */

/** With `programmeIds` (a council's return, TA-273): only the records of offerings of those programmes' courses. */
export async function practicalRecordSummary(schoolId: string, year: number, programmeIds?: readonly string[]): Promise<PracticalRecordSummary> {
  const w = academicYearWindow(year);
  const [records, batches, batchMembers] = await Promise.all([
    db.practicalRecord.findMany({ where: { schoolId, performedOn: { gte: w.from, lte: w.to }, ...(programmeIds ? { offering: { course: { scheme: { programmeId: { in: [...programmeIds] } } } } } : {}) }, select: { offeringId: true, studentMembershipId: true, signedAt: true, offering: { select: { course: { select: { code: true, name: true } } } } } }),
    db.labBatch.count({ where: { schoolId, division: { academicYear: { in: yearLabels(year) } }, members: { some: { untilKey: null } } } }),
    db.labBatchMember.count({ where: { schoolId, untilKey: null, batch: { division: { academicYear: { in: yearLabels(year) } } } } }),
  ]);
  const byCourse = new Map<string, { courseCode: string; courseName: string; records: number; signed: number; students: Set<string> }>();
  for (const r of records) {
    const k = r.offering.course.code;
    const v = byCourse.get(k) ?? { courseCode: k, courseName: r.offering.course.name, records: 0, signed: 0, students: new Set<string>() };
    v.records += 1;
    if (r.signedAt) v.signed += 1;
    v.students.add(r.studentMembershipId);
    byCourse.set(k, v);
  }
  const signed = records.filter((r) => r.signedAt).length;
  return {
    year,
    records: records.length,
    signed,
    unsigned: records.length - signed,
    students: new Set(records.map((r) => r.studentMembershipId)).size,
    offerings: new Set(records.map((r) => r.offeringId)).size,
    batches,
    batchMembers,
    byCourse: [...byCourse.values()].sort((a, b) => a.courseCode.localeCompare(b.courseCode)).map((v) => ({ courseCode: v.courseCode, courseName: v.courseName, records: v.records, signed: v.signed, students: v.students.size })),
  };
}

/* ------------------------------------------------------ law internships */

/** The college's law programmes: those whose stream is LAW, or — at a college whose only stream is law — every programme. */
async function lawProgrammes(schoolId: string) {
  const [school, programmes] = await Promise.all([
    db.school.findUnique({ where: { id: schoolId }, select: { streamsJson: true } }),
    db.programme.findMany({ where: { schoolId }, select: { id: true, code: true, level: true, durationYears: true, stream: true } }),
  ]);
  const streams = parseStreams(school?.streamsJson);
  const law = programmes.filter((p) => p.stream === "LAW");
  if (law.length || !(streams.length === 1 && streams[0] === "LAW")) return law;
  return programmes;
}

/** Weeks of a student's internships by `upTo`, each day once: two entered over the same days are served once, not twice. */
function weeksServed(spans: { fromKey: string; toKey: string }[], upTo: string): number {
  let days = 0;
  let reached = "";
  for (const s of [...spans].sort((a, b) => a.fromKey.localeCompare(b.fromKey))) {
    const from = reached && s.fromKey <= reached ? addDaysToKey(reached, 1) : s.fromKey;
    const to = s.toKey < upTo ? s.toKey : upTo;
    if (to < from) continue;
    days += Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
    reached = to;
  }
  return round1(days / 7);
}

/**
 * The year's law internships and moots. The internships are the year's own, of every student holding a law seat then,
 * gone since or not. The minimum is over the whole course (Schedule III), so it is asked of the FINAL YEAR alone, found
 * as the teaching practice's is (batchStudents), and of a first-degree law course: the rule gives a master's or a
 * diploma no number. Weeks count up to the year's own 31 May, so an earlier year's figure does not move. The limit of
 * four continuous weeks is not applied: whether a longer internship counts in part or not at all is not decided.
 */
export async function lawInternshipSummary(schoolId: string, year: number): Promise<LawInternshipSummary> {
  const w = academicYearWindow(year);
  const programmes = await lawProgrammes(schoolId);
  const held = new Map(programmes.filter((p) => FIRST_DEGREE_LEVELS.includes(p.level)).map((p) => [p.id, p]));
  const [seats, batch] = programmes.length
    ? await Promise.all([
        db.studentProgramme.findMany({ where: { schoolId, programmeId: { in: programmes.map((p) => p.id) } }, select: { studentMembershipId: true, programmeId: true, entryYear: true, status: true, student: { select: { leftAt: true, user: { select: { name: true, preferredName: true } } } } } }),
        batchStudents(schoolId, year + 1),
      ])
    : [[], []];
  const [served, moots] = await Promise.all([
    // The return counts internships served (TA-270): evaluated or credited, by students holding law seats, as the
    // per-student minimum below does; a proposal, an approval or a report not yet evaluated is not one, nor is an
    // engineering student's at a college of both streams.
    seats.length ? db.internship.findMany({ where: { schoolId, kind: { in: [...LAW_INTERNSHIP_KINDS] }, status: { in: ["EVALUATED", "CREDITED"] }, studentMembershipId: { in: seats.map((s) => s.studentMembershipId) }, fromKey: { lte: w.to } }, select: { studentMembershipId: true, kind: true, fromKey: true, toKey: true } }) : Promise.resolve([]),
    db.mootCourt.findMany({ where: { schoolId, at: { gte: w.from, lte: w.to } }, select: { kind: true, teamsJson: true } }),
  ]);
  const inYear = served.filter((i) => i.fromKey >= w.from);
  const byStudent = (rows: typeof served) => {
    const out = new Map<string, typeof served>();
    for (const i of rows) out.set(i.studentMembershipId, [...(out.get(i.studentMembershipId) ?? []), i]);
    return out;
  };
  const servedBy = byStudent(served);
  const finalYear = new Set(batch.filter((s) => s.programmeId && held.has(s.programmeId)).map((s) => s.id));
  const perStudent = seats
    // Nobody who came after the year asked for is listed under it.
    .filter((s) => held.has(s.programmeId) && s.entryYear <= year && (finalYear.has(s.studentMembershipId) || (s.status === "ACTIVE" && !s.student.leftAt)))
    .map((s) => {
      const p = held.get(s.programmeId)!;
      const minimumWeeks = bciMinimumWeeks(p.durationYears);
      const weeks = weeksServed(servedBy.get(s.studentMembershipId) ?? [], w.to);
      return { studentMembershipId: s.studentMembershipId, name: nameOf(s.student.user), programmeCode: p.code, weeks, minimumWeeks, meets: weeks >= minimumWeeks, finalYear: finalYear.has(s.studentMembershipId) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const judged = perStudent.filter((s) => s.finalYear);
  const participants = new Set<string>();
  for (const m of moots) for (const team of readJsonArray<{ membershipIds?: string[] }>(m.teamsJson)) for (const id of team.membershipIds ?? []) participants.add(id);
  const count = (k: string) => inYear.filter((i) => i.kind === k).length;
  return {
    year,
    internships: inYear.length,
    byKind: { COURT: count("COURT"), FIRM: count("FIRM"), LEGAL_AID: count("LEGAL_AID") },
    // A whole internship belongs to the year it starts, so its weeks are not cut at 31 May here.
    weeks: round1([...byStudent(inYear).values()].reduce((a, rows) => a + weeksServed(rows, "9999-12-31"), 0)),
    students: judged.length,
    meetingMinimum: judged.filter((s) => s.meets).length,
    perStudent,
    mootCourts: { total: moots.length, INTRA: moots.filter((m) => m.kind === "INTRA").length, INTER: moots.filter((m) => m.kind === "INTER").length, NATIONAL: moots.filter((m) => m.kind === "NATIONAL").length, participants: participants.size },
  };
}

/* ---------------------------------------------------- teaching practice */

/**
 * The return's own education programmes (TA-475): those whose stream is EDUCATION that ran in the year, or — at a
 * college whose only stream is education — every programme that did; streamProgrammes' rule in
 * council-filings.ts, which the NCTE return reads, kept here because that file imports this one.
 */
async function educationProgrammes(schoolId: string, year: number): Promise<Map<string, { code: string; name: string; durationYears: number }>> {
  const [school, programmes] = await Promise.all([
    db.school.findUnique({ where: { id: schoolId }, select: { streamsJson: true } }),
    db.programme.findMany({ where: { schoolId, ...ranIn(year) }, select: { id: true, stream: true, code: true, name: true, durationYears: true } }),
  ]);
  const streams = parseStreams(school?.streamsJson);
  const own = programmes.filter((p) => p.stream === "EDUCATION");
  const kept = own.length ? own : streams.length === 1 && streams[0] === "EDUCATION" ? programmes : [];
  return new Map(kept.map((p) => [p.id, p]));
}

/**
 * The year's teaching practice, as the owner decided on TA-379 and TA-475 (14 November 2026): weeks SERVED, out
 * of FINAL-YEAR student teachers. A posting's days count once they have passed by the college's calendar (`now`
 * read in its zone; "served" means only that the days have passed, nobody confirms attendance), and a past year
 * stops counting at its own 31 May, so a return regenerated later does not move. A posting across 1 June splits
 * its weeks, and its watched lessons by their day, between the two years; the posting itself, with its lessons
 * planned, belongs to the year it starts. The "out of" number is every final-year student on the education
 * programmes, posted or not, found from the seat's entry year plus the programme's length by the placement
 * record's rule (batchStudents: those who left before the final year, or whose admission was closed, are not);
 * meeting means served weeks over the whole course, up to the same day, reaching the course's own figure.
 *
 * AMENDED by the owner on 22 December 2026 ("Change both"), two limits kept on 14 November: a posting can be
 * cancelled, and a cancelled one counts for nothing here (its weeks, its lessons, the posting itself); and each
 * student is held to the figure of the course they are in (TEACHER_COURSE_PRACTICE), no longer all to the B.Ed.'s
 * twenty weeks. A student whose course asks lessons and no weeks, or whose course cannot be told, is held to no
 * weeks: counted in `students`, not in `studentsJudged`, and never called short.
 *
 * "The whole course" is the course the student is in now (23 December 2026): a posting before the June of the year
 * they entered it was for a course before it (a graduate of the B.Ed. admitted to the M.Ed.), and does not meet this one's.
 */
export async function teachingPracticeSummary(schoolId: string, year: number, now: Date = new Date()): Promise<TeachingPracticeSummary> {
  const w = academicYearWindow(year);
  const [school, schools, postings, education, batch, seats, enrolments] = await Promise.all([
    db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }),
    db.practiceSchool.findMany({ where: { schoolId, archivedAt: null }, select: { id: true, name: true, udise: true } }),
    db.teachingPracticePosting.findMany({ where: { schoolId, cancelledAt: null }, select: { id: true, studentMembershipId: true, practiceSchoolId: true, fromKey: true, toKey: true, lessonsPlanned: true, observations: { select: { at: true } } } }),
    educationProgrammes(schoolId, year),
    batchStudents(schoolId, year + 1),
    db.studentProgramme.findMany({ where: { schoolId }, select: { studentMembershipId: true, programmeId: true, entryYear: true } }),
    db.programmeEnrolment.findMany({ where: { schoolId }, select: { studentMembershipId: true, programmeId: true, yearOfEntry: true } }),
  ]);
  // The later of the seat's year of entry and the admission's to the same programme: a seat moved to a new course can still carry the old one's year.
  const admitted = new Map(enrolments.map((e) => [`${e.studentMembershipId}|${e.programmeId}`, e.yearOfEntry]));
  const courseFrom = new Map(seats.map((s) => [s.studentMembershipId, academicYearWindow(Math.max(s.entryYear, admitted.get(`${s.studentMembershipId}|${s.programmeId}`) ?? 0)).from]));
  const today = todayKey(school?.timezone ?? "Asia/Kolkata", now);
  // The last day served that this year's figure can count: today, or the year's own 31 May once it is past.
  const upTo = today < w.to ? today : w.to;
  /** The weeks of a posting's days from `from` to `to` that have been served by `upTo`. */
  const served = (fromKey: string, toKey: string, from: string, to: string) => {
    const a = fromKey > from ? fromKey : from;
    const b = toKey < to ? toKey : to;
    return weeksBetween(a, b < upTo ? b : upTo);
  };
  const startsInYear = postings.filter((p) => p.fromKey >= w.from && p.fromKey <= w.to);
  const inYear = (at: string) => at >= w.from && at <= w.to;
  const programmeOf = new Map(batch.filter((s) => s.programmeId && education.has(s.programmeId)).map((s) => [s.id, s.programmeId!]));
  const finalYear = [...programmeOf.keys()];
  const names = await namesOf(finalYear);
  // A final-year student's year of entry is this year's end less their programme's length: batchStudents' own rule.
  const courseOf = (programmeId: string) => {
    const p = education.get(programmeId)!;
    return teacherCourseOf(p, year + 1 - p.durationYears);
  };
  const cumulative = new Map<string, number>();
  const lessonsEver = new Map<string, number>();
  const per = new Map<string, { weeks: number; lessonsPlanned: number; lessonsObserved: number }>();
  let weeks = 0;
  for (const p of postings) {
    if (p.fromKey >= (courseFrom.get(p.studentMembershipId) ?? "")) {
      cumulative.set(p.studentMembershipId, (cumulative.get(p.studentMembershipId) ?? 0) + served(p.fromKey, p.toKey, p.fromKey, p.toKey));
      lessonsEver.set(p.studentMembershipId, (lessonsEver.get(p.studentMembershipId) ?? 0) + p.observations.filter((o) => o.at <= upTo).length);
    }
    const v = per.get(p.studentMembershipId) ?? { weeks: 0, lessonsPlanned: 0, lessonsObserved: 0 };
    const mine = served(p.fromKey, p.toKey, w.from, w.to);
    v.weeks += mine;
    weeks += mine;
    if (p.fromKey >= w.from && p.fromKey <= w.to) v.lessonsPlanned += p.lessonsPlanned;
    v.lessonsObserved += p.observations.filter((o) => inYear(o.at)).length;
    per.set(p.studentMembershipId, v);
  }
  const perStudent = finalYear
    .map((id) => {
      const v = per.get(id) ?? { weeks: 0, lessonsPlanned: 0, lessonsObserved: 0 };
      const programmeId = programmeOf.get(id)!;
      const course = courseOf(programmeId);
      const minimumWeeks = course ? TEACHER_COURSE_PRACTICE[course].weeks : null;
      return { studentMembershipId: id, name: names.get(id) ?? "", weeks: round1(v.weeks), lessonsPlanned: v.lessonsPlanned, lessonsObserved: v.lessonsObserved, meets: minimumWeeks !== null && round1(cumulative.get(id) ?? 0) >= minimumWeeks, programmeId, minimumWeeks, lessonsOnRecord: lessonsEver.get(id) ?? 0 };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const courses = [...new Set(programmeOf.values())]
    .map((programmeId): TeachingPracticeCourse => {
      const p = education.get(programmeId)!;
      const course = courseOf(programmeId);
      const asked = course ? TEACHER_COURSE_PRACTICE[course] : null;
      const mine = perStudent.filter((s) => s.programmeId === programmeId);
      return {
        programmeId,
        programmeCode: p.code,
        programmeName: p.name,
        course,
        source: asked?.source ?? null,
        minimumWeeks: asked?.weeks ?? null,
        fieldWorkWeeks: asked?.fieldWorkWeeks ?? null,
        lessonsInSchools: asked?.lessons?.inSchools ?? null,
        lessonsInCoaching: asked?.lessons?.inCoaching ?? null,
        students: mine.length,
        meeting: asked?.weeks ? mine.filter((s) => s.meets).length : null,
        lessonsOnRecord: mine.reduce((a, s) => a + s.lessonsOnRecord, 0),
      };
    })
    .sort((a, b) => a.programmeCode.localeCompare(b.programmeCode));
  return {
    year,
    practiceSchools: schools.length,
    postings: startsInYear.length,
    students: perStudent.length,
    lessonsPlanned: startsInYear.reduce((a, p) => a + p.lessonsPlanned, 0),
    lessonsObserved: postings.reduce((a, p) => a + p.observations.filter((o) => inYear(o.at)).length, 0),
    weeks: round1(weeks),
    minimumWeeks: NCTE_MIN_PRACTICE_WEEKS,
    meetingMinimum: perStudent.filter((s) => s.meets).length,
    studentsJudged: perStudent.filter((s) => s.minimumWeeks !== null).length,
    courses,
    bySchool: schools
      .map((s) => {
        const mine = startsInYear.filter((p) => p.practiceSchoolId === s.id);
        return { practiceSchoolId: s.id, name: s.name, udise: s.udise, postings: mine.length, students: new Set(mine.map((p) => p.studentMembershipId)).size };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
    perStudent,
  };
}

/* ------------------------------------------------------------- NSS, NCC */

/**
 * The day a student's place in the unit ended: the day pressed on the officer's desk, or the day they left the college
 * when that came first; null while they are in it. Worked out on read and not written by the leaving, so those who
 * graduated before it was asked are off the roll too, and an undone leaving puts nobody out of the unit.
 */
export function corpsLeftOn(row: { leftOn: string | null; student: { leftAt: Date | null } }, timeZone: string): string | null {
  const college = row.student.leftAt ? dateKeyInZone(row.student.leftAt, timeZone) : null;
  if (row.leftOn === null || college === null) return row.leftOn ?? college;
  return row.leftOn < college ? row.leftOn : college;
}

/** One unit's year: its enrolled students, its activities (IQAC Activity rows of that kind) and the hours each student earned — students only; staff on an activity are the IQAC register's. */
export async function corpsSummary(schoolId: string, corps: CorpsCode, year: number): Promise<CorpsSummary> {
  const w = academicYearWindow(year);
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  const [enrolled, activities] = await Promise.all([
    db.corpsEnrolment
      .findMany({ where: { schoolId, corps, enrolledOn: { lte: w.to }, OR: [{ leftOn: null }, { leftOn: { gte: w.from } }] }, select: { leftOn: true, student: { select: { leftAt: true } } } })
      .then((rows) => rows.filter((r) => (corpsLeftOn(r, timezone) ?? w.to) >= w.from).length),
    db.activity.findMany({ where: { schoolId, kind: corps, at: { gte: w.from, lte: w.to } }, select: { participantIdsJson: true, hours: true, camp: true } }),
  ]);
  const ids = [...new Set(activities.flatMap((a) => readJsonArray<string>(a.participantIdsJson)))];
  const students = ids.length ? await db.membership.findMany({ where: { id: { in: ids }, role: "STUDENT" }, select: { id: true, user: { select: { name: true, preferredName: true } } } }) : [];
  const studentName = new Map(students.map((s) => [s.id, nameOf(s.user)]));
  const per = new Map<string, { hours: number; activities: number; camp: boolean }>();
  let participations = 0;
  let hours = 0;
  for (const a of activities) {
    for (const id of readJsonArray<string>(a.participantIdsJson)) {
      if (!studentName.has(id)) continue;
      participations += 1;
      hours += a.hours ?? 0;
      const v = per.get(id) ?? { hours: 0, activities: 0, camp: false };
      v.hours += a.hours ?? 0;
      v.activities += 1;
      v.camp = v.camp || a.camp;
      per.set(id, v);
    }
  }
  return {
    enrolled,
    activities: activities.length,
    camps: activities.filter((a) => a.camp).length,
    participations,
    students: per.size,
    hours: round1(hours),
    perStudent: [...per.entries()].map(([id, v]) => ({ studentMembershipId: id, name: studentName.get(id) ?? "", hours: round1(v.hours), activities: v.activities, camp: v.camp })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** NSS and NCC for NAAC's criterion 3 (3.6, extension activities). */
export async function nssSummary(schoolId: string, year: number): Promise<NssSummary> {
  const [nss, ncc] = await Promise.all(CORPS.map((c) => corpsSummary(schoolId, c, year)));
  return { year, nss: nss!, ncc: ncc!, hoursPerYear: NSS_HOURS_PER_YEAR };
}
