import "server-only";
import type { EntryKind, PlacementRecord } from "@edulink/contracts";
import { db } from "./db";
import { cgpaHundredths, countingRows } from "./exam-cell-rules";
import { attendedOf, percentOf } from "./academics-rules";
import { recordedCategory } from "./category-seat";
import { trackCoursesOf } from "./track-credits";

type DivisionYear = { yearOfStudy: number; academicYear: string };
/** The divisions the seats sit in, each a dated word on which year of the programme they study. */
export async function divisionsOf(schoolId: string, seats: readonly { divisionId: string | null }[]): Promise<Map<string, DivisionYear>> {
  const ids = [...new Set(seats.map((s) => s.divisionId).filter((id): id is string => Boolean(id)))];
  const rows = ids.length ? await db.division.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, yearOfStudy: true, academicYear: true } }) : [];
  return new Map(rows.map((d) => [d.id, d]));
}

/** What a student's batch is read from. The way of entry is asked of every caller: one who left it out would put the student in another batch. */
export type BatchSeat = { entryYear: number; divisionId: string | null; entryKind: string | null; entryYearOfStudy: number | null; programme: { durationYears: number } };
/** The columns of a seat that BatchSeat reads. */
export const BATCH_SEAT = { entryYear: true, divisionId: true, entryKind: true, entryYearOfStudy: true } as const;

/** The ways in that say the year of study by themselves. Multiple entry and a transfer can be into any year. */
const YEAR_JOINED: Partial<Record<EntryKind, number>> = { FIRST_YEAR: 1, LATERAL: 2, SECOND_YEAR_VACANT: 2 };

/**
 * The year of study a student joined: as the office recorded it (24 Dec 2026), else as the class shows it. The seat's
 * division says the year of study AND the academic year it was true in; the seat's own yearOfStudy carries no date, so
 * read in a later year it would move a student nobody has moved up. A repeater, behind the count, joined the first year.
 */
export function yearJoined(seat: Omit<BatchSeat, "programme">, divisions: Map<string, DivisionYear>): number {
  const recorded = seat.entryYearOfStudy ?? YEAR_JOINED[seat.entryKind as EntryKind];
  if (recorded) return recorded;
  const division = seat.divisionId ? divisions.get(seat.divisionId) : undefined;
  const year = division ? Number(division.academicYear.slice(0, 4)) : NaN;
  return division && year >= seat.entryYear ? Math.max(1, division.yearOfStudy - (year - seat.entryYear)) : 1;
}

/** The year a seat's student passes: the year of entry plus the programme's duration, less the years they did not study here (a diploma holder who joined the second year). */
export function passingYear(seat: BatchSeat, divisions: Map<string, DivisionYear>): number {
  return seat.entryYear + seat.programme.durationYears - (yearJoined(seat, divisions) - 1);
}

/**
 * A STUDENT HAS ONE SEAT, TODAY'S. A graduate of this college who went on to its master's holds the master's seat, and the
 * first course stands in the enrolment alone. This reads it back from there: the year of passing and the year of study
 * joined; null where the enrolment was left behind by a change of course, which is no course finished. Whoever is in the
 * next course a year before the first would have ended had joined it in its second year.
 */
export function finishedBefore(enrolment: { yearOfEntry: number }, durationYears: number, seat: { entryYear: number }): { batchYear: number; joinedYear: number } | null {
  const ends = enrolment.yearOfEntry + durationYears;
  if (seat.entryYear < Math.max(enrolment.yearOfEntry + 1, ends - 1)) return null;
  const batchYear = Math.min(ends, seat.entryYear);
  return { batchYear, joinedYear: 1 + ends - batchYear };
}

/**
 * WHAT THE PLACEMENT CELL READS OF A STUDENT'S RECORD (4 October 2026), and
 * from where — never typed by the cell, never stored by it:
 *
 *   cgpa          the exam cell's CourseResult rows of PUBLISHED result runs,
 *                 each course at its latest result (`cgpaHundredths`, the
 *                 exams module's own rule), on ten
 *   liveBacklogs  the exam cell's Backlog rows still OPEN, without those of a minor or honours (track-credits.ts); null (unknown) for
 *                 a student with no published result and no backlog row
 *   attendancePct the academics module's lecture register over the term in
 *                 progress (or the last one), every course together
 *   programme     the academics module's seat (StudentProgramme), and the
 *   batchYear     year of passing it implies (`passingYear`). A student who has already left and
 *                 holds an ALUMNUS row at the college without a seat is of
 *                 the batch of the year they left, as the alumni module
 *                 reckons a batch
 *   gender        the office's PupilRecord (M | F | T)
 *   category      the student's own, from the office's PupilRecord
 *                 (category-seat.ts); the admission's word is the fee group
 *
 * Plain reads with the caller's binding: the cell's own college, or a
 * recruiter's count computed under the drive's college (`forSchool`) of
 * which only the number leaves.
 */
export async function placementRecords(schoolId: string, studentMembershipIds: readonly string[], today?: string): Promise<Map<string, PlacementRecord>> {
  const ids = [...new Set(studentMembershipIds)];
  const out = new Map<string, PlacementRecord>();
  if (ids.length === 0) return out;
  const term = today
    ? ((await db.academicTerm.findFirst({ where: { schoolId, startsOn: { lte: today }, endsOn: { gte: today } }, select: { id: true } })) ??
      (await db.academicTerm.findFirst({ where: { schoolId, startsOn: { lte: today } }, orderBy: { startsOn: "desc" }, select: { id: true } })))
    : null;
  const [results, backlogs, seats, records, enrolments, marks, members, tracks] = await Promise.all([
    db.courseResult.findMany({
      where: { schoolId, studentMembershipId: { in: ids }, run: { status: "PUBLISHED" } },
      select: { studentMembershipId: true, courseId: true, creditsTenths: true, pointsTenths: true, status: true, run: { select: { sessionId: true, publishedAt: true, computedAt: true } } },
    }),
    db.backlog.findMany({ where: { schoolId, studentMembershipId: { in: ids }, status: { not: "CLEARED" } }, select: { studentMembershipId: true, courseId: true, status: true } }),
    db.studentProgramme.findMany({ where: { schoolId, studentMembershipId: { in: ids } }, select: { studentMembershipId: true, programmeId: true, ...BATCH_SEAT, programme: { select: { name: true, durationYears: true } } } }),
    db.pupilRecord.findMany({ where: { schoolId, studentMembershipId: { in: ids } }, select: { studentMembershipId: true, gender: true, category: true } }),
    db.programmeEnrolment.findMany({ where: { schoolId, studentMembershipId: { in: ids } }, orderBy: { createdAt: "desc" }, select: { studentMembershipId: true, programmeId: true } }),
    term
      ? db.lectureAttendance.findMany({ where: { schoolId, studentMembershipId: { in: ids }, lecture: { cancelledAt: null, offering: { termId: term.id } } }, select: { studentMembershipId: true, status: true } })
      : Promise.resolve([] as { studentMembershipId: string; status: string }[]),
    db.membership.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, leftAt: true } }),
    trackCoursesOf(schoolId, ids),
  ]);
  // A student who has left without a seat: the year of the ALUMNUS row at this college.
  const leftUsers = members.filter((m) => m.leftAt).map((m) => m.userId);
  const alumni = leftUsers.length
    ? await db.membership.findMany({ where: { schoolId, role: "ALUMNUS", userId: { in: leftUsers } }, select: { userId: true, joinedAt: true } })
    : [];
  const leftYear = new Map(alumni.map((a) => [a.userId, a.joinedAt.getUTCFullYear()]));

  // A session's results count from when they first came out, not from its latest corrected run (TA-065, as the exam
  // cell's own CGPA reads them): a corrected earlier session must not outrank the later session that cleared a course.
  const sessionIds = [...new Set(results.map((r) => r.run.sessionId))];
  const firstOut = new Map(
    (sessionIds.length ? await db.resultRun.groupBy({ by: ["sessionId"], where: { sessionId: { in: sessionIds }, publishedAt: { not: null } }, _min: { publishedAt: true } }) : []).map((r) => [r.sessionId, r._min.publishedAt?.getTime() ?? null]),
  );
  const byStudent = new Map<string, { courseId: string; creditsTenths: number; pointsTenths: number; at: number; passed: boolean }[]>();
  for (const r of results) {
    const list = byStudent.get(r.studentMembershipId) ?? [];
    list.push({ courseId: r.courseId, creditsTenths: r.creditsTenths, pointsTenths: r.pointsTenths, at: firstOut.get(r.run.sessionId) ?? (r.run.publishedAt ?? r.run.computedAt).getTime(), passed: r.status === "PASS" });
    byStudent.set(r.studentMembershipId, list);
  }
  const backlogCount = new Map<string, number>();
  const owedBy = new Map<string, Set<string>>();
  for (const b of backlogs) {
    if (b.status === "OPEN" && !tracks.get(b.studentMembershipId)!.beside.has(b.courseId)) backlogCount.set(b.studentMembershipId, (backlogCount.get(b.studentMembershipId) ?? 0) + 1);
    owedBy.set(b.studentMembershipId, (owedBy.get(b.studentMembershipId) ?? new Set<string>()).add(b.courseId));
  }
  const seatOf = new Map(seats.map((s) => [s.studentMembershipId, s]));
  const recordOf = new Map(records.map((r) => [r.studentMembershipId, r]));
  const enrolmentOf = new Map<string, (typeof enrolments)[number]>();
  for (const e of enrolments) if (!enrolmentOf.has(e.studentMembershipId)) enrolmentOf.set(e.studentMembershipId, e);
  const marksOf = new Map<string, string[]>();
  for (const m of marks) marksOf.set(m.studentMembershipId, [...(marksOf.get(m.studentMembershipId) ?? []), m.status]);
  const memberOf = new Map(members.map((m) => [m.id, m]));

  const divisions = await divisionsOf(schoolId, seats);
  for (const id of ids) {
    const rows = byStudent.get(id) ?? [];
    const cgpa = rows.length ? cgpaHundredths(countingRows(rows, owedBy.get(id) ?? new Set())) : null;
    const seat = seatOf.get(id);
    const rec = recordOf.get(id);
    const enrol = enrolmentOf.get(id);
    const held = marksOf.get(id);
    const att = held && held.length ? attendedOf(held) : null;
    const member = memberOf.get(id);
    const gender = rec?.gender && ["M", "F", "T"].includes(rec.gender) ? (rec.gender as "M" | "F" | "T") : null;
    out.set(id, {
      cgpa: cgpa === null ? null : cgpa / 100,
      // No published result and no backlog row is no exam record, not "none open" (TA-087): unknown, which no rule passes.
      liveBacklogs: rows.length === 0 && !backlogCount.has(id) ? null : (backlogCount.get(id) ?? 0),
      attendancePct: att ? percentOf(att.attended, att.held) : null,
      programmeId: seat?.programmeId ?? enrol?.programmeId ?? null,
      programmeName: seat?.programme.name ?? null,
      batchYear: seat ? passingYear(seat, divisions) : member ? (leftYear.get(member.userId) ?? null) : null,
      gender,
      category: recordedCategory(rec?.category),
    });
  }
  return out;
}

/** An empty record, for a student whose college has none of these rows yet. */
export const EMPTY_RECORD: PlacementRecord = { cgpa: null, liveBacklogs: null, attendancePct: null, programmeId: null, programmeName: null, batchYear: null, gender: null, category: null };

/**
 * The year a seat's batch entered the first year: a student who joined the second year belongs with those admitted a year
 * before them. The accreditation report reads its batches and its years of study from this, so that it agrees with the
 * placement table.
 */
export const batchEntryYear = (seat: BatchSeat, divisions: Map<string, DivisionYear>): number => passingYear(seat, divisions) - seat.programme.durationYears;

/**
 * The students of one batch (the year of passing) at a college, as STUDENT
 * membership ids whether or not they are still on the roll: those whose
 * seat's year of passing (`passingYear`) is the batch and who
 * reached its final year without leaving (TA-089), and —
 * for a college that kept no seat for them — those who left in that year
 * and hold an ALUMNUS row. N in NBA's placement index. The category is the student's own, never the fee group.
 *
 * A graduate who went on to another course here is of both batches, each in its own year: `wentOnHere` in the first and
 * `cameFromHere` in the second hold the 1 September on which the second course began. What the cell wrote down before that
 * day is of the first course: nobody is placed out of a course in its first weeks.
 */
export async function batchStudents(schoolId: string, batchYear: number): Promise<{ id: string; programmeId: string | null; programmeName: string | null; level: string | null; durationYears: number | null; category: string | null; wentOnHere: Date | null; cameFromHere: Date | null }[]> {
  const seats = await db.studentProgramme.findMany({ where: { schoolId }, select: { studentMembershipId: true, programmeId: true, ...BATCH_SEAT, programme: { select: { name: true, level: true, durationYears: true } }, student: { select: { leftAt: true } } } });
  // N is the batch's FINAL-YEAR students (TA-089): a seat whose student left before the final academic year began
  // (1 June of the year before passing, NBA's window as council-filings.ts reads it), or whose admission was closed
  // as LEFT or CANCELLED (a transfer or a drop-out; a graduate's is COMPLETED), is no final-year student. The seat
  // itself stays ACTIVE when a student leaves, so the leaving is read where the office records it.
  const finalYearFrom = new Date(Date.UTC(batchYear - 1, 5, 1));
  const divisions = await divisionsOf(schoolId, seats);
  const ofBatch = seats.filter((s) => passingYear(s, divisions) === batchYear);
  const closed = ofBatch.length
    ? await db.programmeEnrolment.findMany({ where: { schoolId, studentMembershipId: { in: ofBatch.map((s) => s.studentMembershipId) }, status: { in: ["LEFT", "CANCELLED"] } }, select: { studentMembershipId: true, programmeId: true } })
    : [];
  const closedSeat = new Set(closed.map((e) => `${e.studentMembershipId}|${e.programmeId}`));
  const inBatch = ofBatch.filter((s) => !(s.student.leftAt && s.student.leftAt < finalYearFrom) && !closedSeat.has(`${s.studentMembershipId}|${s.programmeId}`));
  const seated = new Set(seats.map((s) => s.studentMembershipId));
  const from = new Date(Date.UTC(batchYear, 0, 1));
  const to = new Date(Date.UTC(batchYear + 1, 0, 1));
  const alumni = await db.membership.findMany({ where: { schoolId, role: "ALUMNUS", joinedAt: { gte: from, lt: to } }, select: { userId: true } });
  const leavers = alumni.length
    ? await db.membership.findMany({ where: { schoolId, role: "STUDENT", userId: { in: alumni.map((a) => a.userId) }, leftAt: { not: null } }, select: { id: true } })
    : [];
  const seatNow = new Map(seats.map((s) => [s.studentMembershipId, s]));
  // The courses finished here by students who now sit in another: closed as COMPLETED, or left as they were.
  const past = await db.programmeEnrolment.findMany({ where: { schoolId, status: { in: ["COMPLETED", "ACTIVE"] } }, select: { studentMembershipId: true, programmeId: true, yearOfEntry: true } });
  const moved = past.filter((e) => seated.has(e.studentMembershipId) && seatNow.get(e.studentMembershipId)!.programmeId !== e.programmeId);
  const courses = new Map((moved.length ? await db.programme.findMany({ where: { schoolId, id: { in: [...new Set(moved.map((e) => e.programmeId))] } }, select: { id: true, name: true, level: true, durationYears: true } }) : []).map((p) => [p.id, p]));
  const finished = moved.flatMap((e) => {
    const course = courses.get(e.programmeId);
    const seat = seatNow.get(e.studentMembershipId)!;
    const passed = course ? finishedBefore(e, course.durationYears, seat) : null;
    return course && passed ? [{ id: e.studentMembershipId, course, batchYear: passed.batchYear, secondFrom: new Date(Date.UTC(seat.entryYear, 8, 1)) }] : [];
  });
  const wentOn = finished.filter((f) => f.batchYear === batchYear);
  const cameFrom = new Map(finished.map((f) => [f.id, f.secondFrom]));
  const own = [...inBatch.map((s) => s.studentMembershipId), ...leavers.map((l) => l.id).filter((id) => !seated.has(id))];
  const ids = [...own, ...wentOn.map((f) => f.id)];
  const records = ids.length ? await db.pupilRecord.findMany({ where: { schoolId, studentMembershipId: { in: ids } }, select: { studentMembershipId: true, category: true } }) : [];
  const cat = new Map<string, string | null>(records.map((r) => [r.studentMembershipId, recordedCategory(r.category)]));
  const seatOf = new Map(inBatch.map((s) => [s.studentMembershipId, s]));
  return [
    ...own.map((id) => ({ id, programmeId: seatOf.get(id)?.programmeId ?? null, programmeName: seatOf.get(id)?.programme.name ?? null, level: seatOf.get(id)?.programme.level ?? null, durationYears: seatOf.get(id)?.programme.durationYears ?? null, category: cat.get(id) ?? null, wentOnHere: null, cameFromHere: cameFrom.get(id) ?? null })),
    ...wentOn.map((f) => ({ id: f.id, programmeId: f.course.id, programmeName: f.course.name, level: f.course.level, durationYears: f.course.durationYears, category: cat.get(f.id) ?? null, wentOnHere: f.secondFrom, cameFromHere: null })),
  ];
}

/**
 * The final results of a batch's students, from the exam cell's PUBLISHED result runs. `failed`: a course whose latest
 * result is not a pass, or a backlog not cleared. `passed`: a result of the programme's last semester and nothing
 * failed. A course of a minor or honours is in neither, as the degree is given without it. `noResult`: neither, as where the university's results are not on the platform or are not out yet; whoever
 * counts the passed says how many these are.
 */
export async function finalResults(schoolId: string, studentMembershipIds: readonly string[]): Promise<{ passed: Set<string>; failed: Set<string>; noResult: Set<string> }> {
  const ids = [...new Set(studentMembershipIds)];
  const passed = new Set<string>();
  const failed = new Set<string>();
  const noResult = new Set<string>();
  if (ids.length === 0) return { passed, failed, noResult };
  const [everyResult, everyBacklog, seats, tracks] = await Promise.all([
    db.courseResult.findMany({ where: { schoolId, studentMembershipId: { in: ids }, run: { status: "PUBLISHED" } }, select: { studentMembershipId: true, courseId: true, status: true, run: { select: { sessionId: true, publishedAt: true, computedAt: true } } } }),
    db.backlog.findMany({ where: { schoolId, studentMembershipId: { in: ids }, status: { not: "CLEARED" } }, select: { studentMembershipId: true, courseId: true } }),
    db.studentProgramme.findMany({ where: { schoolId, studentMembershipId: { in: ids } }, select: { studentMembershipId: true, programmeId: true, schemeId: true, programme: { select: { durationYears: true } } } }),
    trackCoursesOf(schoolId, ids),
  ]);
  const ofDegree = (r: { studentMembershipId: string; courseId: string }) => !tracks.get(r.studentMembershipId)!.beside.has(r.courseId);
  const [results, backlogs] = [everyResult.filter(ofDegree), everyBacklog.filter(ofDegree)];
  const sessionIds = [...new Set(results.map((r) => r.run.sessionId))];
  const courseIds = [...new Set(results.map((r) => r.courseId))];
  const [firstRuns, courses, lastOfScheme] = await Promise.all([
    // As in placementRecords: a session counts from when its results first came out, not from a corrected run (TA-065).
    sessionIds.length ? db.resultRun.groupBy({ by: ["sessionId"], where: { sessionId: { in: sessionIds }, publishedAt: { not: null } }, _min: { publishedAt: true } }) : [],
    courseIds.length ? db.course.findMany({ where: { schoolId, id: { in: courseIds } }, select: { id: true, semester: true, scheme: { select: { programmeId: true } } } }) : [],
    seats.length ? db.course.groupBy({ by: ["schemeId"], where: { schoolId, schemeId: { in: [...new Set(seats.map((s) => s.schemeId))] } }, _max: { semester: true } }) : [],
  ]);
  const firstOut = new Map(firstRuns.map((r) => [r.sessionId, r._min.publishedAt?.getTime() ?? 0]));
  const courseOf = new Map(courses.map((c) => [c.id, c]));
  const lastSemester = new Map(lastOfScheme.map((s) => [s.schemeId, s._max.semester ?? 0]));
  const latest = new Map<string, Map<string, { status: string; at: number }>>();
  for (const r of results) {
    const at = firstOut.get(r.run.sessionId) ?? (r.run.publishedAt ?? r.run.computedAt).getTime();
    const mine = latest.get(r.studentMembershipId) ?? new Map<string, { status: string; at: number }>();
    if (!mine.has(r.courseId) || mine.get(r.courseId)!.at <= at) mine.set(r.courseId, { status: r.status, at });
    latest.set(r.studentMembershipId, mine);
  }
  const seatOf = new Map(seats.map((s) => [s.studentMembershipId, s]));
  const owing = new Set(backlogs.map((b) => b.studentMembershipId));
  for (const id of ids) {
    const mine = latest.get(id) ?? new Map<string, { status: string; at: number }>();
    const seat = seatOf.get(id);
    const last = seat ? (lastSemester.get(seat.schemeId) ?? 0) : 0;
    // A scheme whose courses are entered only for the early years has no last semester here yet.
    const complete = seat && last >= seat.programme.durationYears * 2 - 1;
    if (owing.has(id) || [...mine.values()].some((r) => r.status !== "PASS")) failed.add(id);
    else if (complete && [...mine.keys()].some((courseId) => courseOf.get(courseId)?.scheme.programmeId === seat.programmeId && courseOf.get(courseId)!.semester >= last)) passed.add(id);
    else noResult.add(id);
  }
  return { passed, failed, noResult };
}
