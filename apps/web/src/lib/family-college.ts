import "server-only";
import type { z } from "zod";
import type { CollegeDay, CourseAttendance, StudentConsentGrant, academicsTimetableSchema } from "@edulink/contracts";
import { db } from "./db";
import { academicsCaller, currentTerm, namesOf, studentHours, termOn, timetableFor } from "./academics";
import { attendanceRows } from "./academics-attendance";
import { courseOnly, familyAcademics } from "./academics-homes";
import { papersToSit } from "./exam-cell";
import { assertModuleOn, isModuleOn } from "./modules";
import { dateKeyInZone, todayKey, weekdayOfKey } from "./dates";
import { schoolDayOn } from "./holidays";
import { minuteOfDayIn } from "./staff-attendance";
import { weekForStudent, type SlotView, type WeekGrid } from "./timetable";
import { AccessError } from "./access-error";
import { assertGuardianAccess } from "./tenancy";
import type { ActiveContext } from "./session";

/**
 * THE WEEK OF LECTURES, FOR A STUDENT AND FOR A GUARDIAN (DS-3 of the stream
 * demos' walk, 10 Oct 2026). /timetable and /parent/timetable read the
 * school's TimetableSlot grid, which a college never fills, so a college
 * student's week said "Nothing timetabled yet" while the registrar's
 * timetable at /admin/academics held every lecture. The college's week is
 * the OfferingSlot rows of the offerings the student is registered on this
 * term — exactly what `timetableFor` builds for a STUDENT caller — so these
 * two call it: the student as themselves, the guardian through the
 * guardianship (an adult's under ATTENDANCE, the grant the lecture register
 * already opens on). The term's grid is a template, not a dated week, so a
 * college page draws no week arrows.
 */

export type CollegeWeek = z.infer<typeof academicsTimetableSchema>;

/**
 * A college child's lecture attendance for the guardian (DS-2): what
 * /parent/academics draws, under ATTENDANCE for an adult. A child with no
 * academic seat yet is not on that page's list at all (it answers 404 for
 * the id), and has no lectures: an empty list here, not a refusal.
 */
export async function familyLectureAttendance(ctx: ActiveContext, childId: string): Promise<CourseAttendance[]> {
  try {
    return (await familyAcademics(ctx, childId)).attendance;
  } catch (error) {
    if (error instanceof AccessError && error.code === "NOT_FOUND") return [];
    throw error;
  }
}

/** A college student's own week: the lectures of the offerings they are registered on this term. */
export async function myCollegeWeek(ctx: ActiveContext): Promise<CollegeWeek> {
  const c = await academicsCaller(ctx, ["STUDENT"]);
  return timetableFor(c, {});
}

/** A guardian's read of a college child's week; the child's college must have ACADEMICS on (every college has). */
export async function familyCollegeWeek(ctx: ActiveContext, childId: string): Promise<CollegeWeek> {
  const link = await assertGuardianAccess(ctx.user.id, childId, "ATTENDANCE");
  await assertModuleOn(link.student.schoolId, "ACADEMICS");
  return timetableFor({ schoolId: link.student.schoolId, userId: link.student.user.id, membershipId: childId, role: "STUDENT", timeZone: link.student.school.timezone }, {});
}

/** The student a college read below is about; whoever calls has already proved the reader may see them. */
export type CollegeStudent = { schoolId: string; userId: string; membershipId: string; timeZone: string };

/** The division a college student sits in, as their own home names it; a college has no grades to say instead. */
export async function divisionNameOf(s: { schoolId: string; membershipId: string }): Promise<string | null> {
  const row = await db.enrollment.findFirst({ where: { schoolId: s.schoolId, studentMembershipId: s.membershipId, status: "ACTIVE" }, select: { class: { select: { name: true } } } });
  return row?.class.name ?? null;
}

/** What the days' own lectures say over the term's grid, by slot and day: who stands in, who taught it where the course has changed hands since, what is cancelled, the student's mark. Read only: a lecture nobody has opened yet is as the grid has it. */
async function lecturesOver(s: CollegeStudent, slotIds: string[], dateKeys: string[]) {
  const rows = slotIds.length
    ? await db.lecture.findMany({
        where: { schoolId: s.schoolId, dateKey: { in: dateKeys }, slotId: { in: slotIds } },
        select: { slotId: true, dateKey: true, cancelledAt: true, substituteMembershipId: true, facultyMembershipId: true, attendance: { where: { studentMembershipId: s.membershipId }, select: { status: true } } },
      })
    : [];
  const names = await namesOf(rows.flatMap((r) => [r.substituteMembershipId, r.facultyMembershipId]));
  return new Map(
    rows.map((r) => [
      `${r.slotId}|${r.dateKey}`,
      { cancelled: r.cancelledAt !== null, substituteId: r.substituteMembershipId, substitute: r.substituteMembershipId ? (names.get(r.substituteMembershipId) ?? null) : null, teacher: r.facultyMembershipId ? (names.get(r.facultyMembershipId) ?? null) : null, mark: (r.attendance[0]?.status ?? null) as CollegeDay["lectures"][number]["mark"] },
    ]),
  );
}

/** The student's next paper, once they may read the timetable: a hall ticket or a seat, or the session has begun. Before that the cell is still moving dates. */
async function nextExamOf(s: CollegeStudent): Promise<CollegeDay["nextExam"]> {
  if (!(await isModuleOn(s.schoolId, "EXAMS"))) return null;
  const forms = await db.examForm.findMany({
    where: { schoolId: s.schoolId, studentMembershipId: s.membershipId, status: "APPROVED", session: { status: { in: ["FORMS", "CONDUCT"] } } },
    select: { sessionId: true, coursesJson: true, ticket: { select: { id: true } }, session: { select: { name: true, status: true } } },
  });
  if (forms.length === 0) return null;
  const now = Date.now();
  const [papers, seats] = await Promise.all([
    db.examSchedule.findMany({ where: { schoolId: s.schoolId, sessionId: { in: forms.map((f) => f.sessionId) }, at: { gte: new Date(now - 86_400_000) } }, orderBy: { at: "asc" }, select: { id: true, sessionId: true, courseId: true, courseCode: true, courseName: true, at: true, durationMin: true } }),
    db.seating.findMany({ where: { schoolId: s.schoolId, studentMembershipId: s.membershipId, schedule: { sessionId: { in: forms.map((f) => f.sessionId) } } }, select: { scheduleId: true, schedule: { select: { sessionId: true } }, room: { select: { name: true } } } }),
  ]);
  for (const p of papers) {
    if (p.at.getTime() + p.durationMin * 60_000 <= now) continue;
    const form = forms.find((f) => f.sessionId === p.sessionId)!;
    if (!papersToSit(form.coursesJson).some((c) => c.courseId === p.courseId)) continue;
    if (form.session.status !== "CONDUCT" && !form.ticket && !seats.some((x) => x.schedule.sessionId === p.sessionId)) continue;
    return { courseCode: p.courseCode, courseName: p.courseName, sessionName: form.session.name, dateKey: dateKeyInZone(p.at, s.timeZone), startMinute: minuteOfDayIn(s.timeZone, p.at), roomName: seats.find((x) => x.scheduleId === p.id)?.room.name ?? null };
  }
  return null;
}

/** The day's lectures out of the week's grid: without the cancelled ones, with who stands in and the student's mark. */
async function heldToday(s: CollegeStudent, week: CollegeWeek | null, today: string): Promise<CollegeDay["lectures"]> {
  const cells = (week?.cells ?? []).filter((c) => c.weekday === weekdayOfKey(today));
  const over = await lecturesOver(s, cells.map((c) => c.slotId), [today]);
  return cells.flatMap((c) => {
    const l = over.get(`${c.slotId}|${today}`);
    return l?.cancelled ? [] : [{ ...c, facultyName: l?.substitute ?? l?.teacher ?? c.facultyName, mark: l?.mark ?? null }];
  });
}

/** A student's lectures of today for My academics, the same as their home shows: none on a day the college is closed or between terms. */
export async function lecturesToday(s: CollegeStudent): Promise<CollegeDay["lectures"]> {
  const today = todayKey(s.timeZone);
  const [open, term] = await Promise.all([schoolDayOn(s.schoolId, today), termOn(s.schoolId, today)]);
  return term && open.open ? heldToday(s, await timetableFor({ ...s, role: "STUDENT" }, { termId: term.id }), today) : [];
}

/**
 * A COLLEGE STUDENT'S OWN DAY (22 Dec 2026), for their home and their guardian's, on the web and the phone. Both homes
 * read the school's day register and grid, which a college never fills, so every working day said that attendance was
 * not taken and that there were no lessons. `grants` is what the reader may see (an adult's guardian: what is shared).
 */
export async function collegeDay(s: CollegeStudent, grants: readonly StudentConsentGrant[] = ["ATTENDANCE", "RESULTS"]): Promise<{ closedToday: boolean; closedName: string | null; college: CollegeDay }> {
  const today = todayKey(s.timeZone);
  const sees = grants.includes("ATTENDANCE") && (await isModuleOn(s.schoolId, "ACADEMICS"));
  const [open, term, shown, nextExam] = await Promise.all([
    schoolDayOn(s.schoolId, today),
    sees ? termOn(s.schoolId, today) : null,
    // Between terms the figures stay those of the term My academics shows.
    sees ? currentTerm(s.schoolId, today) : null,
    grants.includes("RESULTS") ? nextExamOf(s) : null,
  ]);
  const [week, attendance] = await Promise.all([
    term && open.open ? timetableFor({ ...s, role: "STUDENT" }, { termId: term.id }) : null,
    shown ? attendanceRows(s.schoolId, shown.id, { studentMembershipId: s.membershipId }) : [],
  ]);
  const lectures = await heldToday(s, week, today);
  return { closedToday: !open.open, closedName: open.holidayName, college: { termName: term?.name ?? null, lectures, attendance: attendance.map(courseOnly), nextExam } };
}

/**
 * A college student's week in the shape the phone's timetable draws (22 Dec 2026), dated: the lectures of the term each
 * day falls in, none on a day outside every term or on which the college is closed, and who stands in for whom.
 */
export async function collegeWeekGrid(s: CollegeStudent, opts: { weekOf: string; todayKey: string }): Promise<{ termName: string | null; grid: WeekGrid }> {
  const frame = await weekForStudent(s.schoolId, s.membershipId, opts);
  const days = frame.days.filter((d): d is typeof d & { dateKey: string } => d.dateKey !== null);
  const terms = await Promise.all(days.map((d) => termOn(s.schoolId, d.dateKey)));
  const names = new Map(terms.flatMap((t) => (t ? [[t.id, t.name] as const] : [])));
  const cellsOf = new Map(await Promise.all([...names.keys()].map(async (id) => [id, (await timetableFor({ ...s, role: "STUDENT" }, { termId: id, everyBatch: true })).cells] as const)));
  // A batch's hour by the batch of its own day, as a batch can change in the middle of a week.
  const has = await studentHours(s.membershipId, [...cellsOf.values()].flat().map((c) => c.slotId));
  const held = days.flatMap((d, i) => (d.closed || !terms[i] ? [] : (cellsOf.get(terms[i].id) ?? []).filter((c) => c.weekday === d.weekday && has(c.slotId, d.dateKey)).map((c) => ({ c, dateKey: d.dateKey }))));
  const over = await lecturesOver(s, held.map((h) => h.c.slotId), days.map((d) => d.dateKey));
  const slots = held.flatMap(({ c, dateKey }): (SlotView & { lectureKind: string; batchName: string | null })[] => {
    const l = over.get(`${c.slotId}|${dateKey}`);
    if (l?.cancelled) return [];
    return [{ id: c.slotId, classId: c.offeringId, className: c.divisionName ?? "", periodId: c.periodId, weekday: c.weekday, subject: lectureTitle(c), room: c.roomName, teacherMembershipId: null, teacherName: l?.teacher ?? c.facultyName, coveringMembershipId: l?.substituteId ?? null, coveringName: l?.substitute ?? null, uncovered: false, borrowed: false, lectureKind: c.kind, batchName: c.labBatchName ?? null }];
  });
  return { termName: [...names.values()][0] ?? null, grid: { ...frame, slots } };
}

/** A lecture named in one line, for the phones that read a lesson's subject and nothing else. */
export const lectureTitle = (c: { courseCode: string; courseName: string }) => `${c.courseCode} · ${c.courseName}`;
