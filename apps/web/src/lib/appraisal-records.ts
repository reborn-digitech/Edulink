import "server-only";
import type { AppraisalForm } from "@edulink/contracts";
import { divisionNames, lecturesDueBetween } from "./academics";
import type { Feedback, Hours } from "./appraisal-score";
import { addDaysToKey, dateKeyRange, isTeachingDay, parseTeachingDays, todayKey } from "./dates";
import { db } from "./db";
import { closedDayKeys, listHolidays } from "./holidays";
import { surveyResults } from "./iqac";
import { taughtBy } from "./lecture-teacher";
import { isModuleOn } from "./modules";
import { sessionsOf } from "./on-the-rolls";
import { onEntry } from "./research-items";
import type { ActiveContext } from "./session";

/**
 * WHAT THE RECORDS SAY OF SOMEBODY'S YEAR (26 December 2026), for their appraisal: the classes they were to take and took,
 * the days of approved leave, their papers, the students' average, and for a librarian the days they came. Taken once,
 * when the sheet is sent, and up to the day before: today's classes are not over. `ids` are all the places of the one who
 * asks, who may have taught in one and head a department in another.
 */
type Taught = { offeringId: string; name: string; due: number; held: number };
export type YearRecords = { countedTo: string; teaching: Taught[]; leaveHalfDays: number; papers: { researchItemId: string; title: string; year: number }[]; attendance: Hours; feedback: Feedback | null };

export async function yearRecords(ctx: ActiveContext, who: { schoolId: string; ids: string[]; form: AppraisalForm; year: number; zone: string }): Promise<YearRecords> {
  const { schoolId, ids, form, year } = who;
  const session = (await sessionsOf(schoolId, [year])).get(year)!.session;
  const yesterday = addDaysToKey(todayKey(who.zone), -1);
  const span = { from: session.from, to: session.to < yesterday ? session.to : yesterday };
  const teacher = form !== "LIBRARIAN";
  const none = { countedTo: span.to, teaching: [], leaveHalfDays: 0, attendance: { due: 0, held: 0 } };
  const papers = teacher ? db.researchItem.findMany({ where: { schoolId, kind: "PUBLICATION", retractedOn: null, year, OR: onEntry(ids) }, orderBy: [{ title: "asc" }, { id: "asc" }], select: { id: true, title: true, year: true } }) : Promise.resolve([]);
  const items = (await papers).map((p) => ({ researchItemId: p.id, title: p.title, year: p.year }));
  if (span.from > span.to) return { ...none, papers: items, feedback: null };
  const [school, holidays, requests] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { teachingDays: true } }),
    listHolidays(schoolId, { fromKey: span.from, toKey: span.to }),
    db.leaveRequest.findMany({ where: { schoolId, teacherMembershipId: { in: ids }, status: "APPROVED", fromDateKey: { lte: span.to }, toDateKey: { gte: span.from } }, select: { fromDateKey: true, toDateKey: true, halfDay: true } }),
  ]);
  const [week, closed] = [parseTeachingDays(school.teachingDays), closedDayKeys(holidays)];
  const open = (day: string) => isTeachingDay(day, week) && !closed.has(day);
  // A number of days, never which kind of leave it was.
  const away = new Map<string, number>();
  for (const r of requests) for (const day of dateKeyRange(r.fromDateKey > span.from ? r.fromDateKey : span.from, r.toDateKey < span.to ? r.toDateKey : span.to, 400)) if (open(day)) away.set(day, Math.min(2, (away.get(day) ?? 0) + (r.halfDay ? 1 : 2)));
  const leaveHalfDays = [...away.values()].reduce((n, h) => n + h, 0);
  if (!teacher) return { ...none, leaveHalfDays, papers: items, attendance: await daysThere(schoolId, ids, span), feedback: null };
  return { ...none, leaveHalfDays, papers: items, teaching: await classesOf(schoolId, ids, span, open, form === "UGC_TEACHER" ? new Set(away.keys()) : new Set()), feedback: await courseFeedback(ctx, schoolId, ids, span) };
}

/**
 * The classes that were theirs to take, and those they took. Due: every class of theirs on the day's list or the timetable,
 * one that was cancelled or taken by a colleague too. Taken: its register was marked, and by nobody in their place. A class
 * taken for a colleague is the colleague's. `leave`: the days of approved leave, on which a class they did not take is not
 * asked of them (the note under Table 1 of the Commission's Regulations of 2018). Each row names its division, as one
 * teacher may take the same course in two.
 */
async function classesOf(schoolId: string, ids: string[], span: { from: string; to: string }, open: (day: string) => boolean, leave: ReadonlySet<string>): Promise<Taught[]> {
  const [made, due] = await Promise.all([
    db.lecture.findMany({
      where: { schoolId, dateKey: { gte: span.from, lte: span.to }, OR: ids.map(taughtBy) },
      select: { offeringId: true, dateKey: true, substituteMembershipId: true, cancelledAt: true, _count: { select: { attendance: true } }, offering: { select: { divisionId: true, course: { select: { code: true, name: true } } } } },
    }),
    Promise.all(ids.map((id) => lecturesDueBetween(schoolId, span.from, span.to, id))),
  ]);
  const divisions = await divisionNames([...made.map((l) => l.offering.divisionId), ...due.flat().map((l) => l.divisionId)]);
  const courses = new Map<string, Taught>();
  const add = (offeringId: string, course: { code: string; name: string }, divisionId: string | null, day: string, taken: boolean) => {
    if (!taken && (!open(day) || leave.has(day))) return;
    const row = courses.get(offeringId) ?? { offeringId, name: [`${course.code} ${course.name}`, divisions.get(divisionId ?? "")].filter(Boolean).join(" · "), due: 0, held: 0 };
    courses.set(offeringId, { ...row, due: row.due + 1, held: row.held + (taken ? 1 : 0) });
  };
  for (const l of made) add(l.offeringId, l.offering.course, l.offering.divisionId, l.dateKey, !l.cancelledAt && l._count.attendance > 0 && (l.substituteMembershipId === null || ids.includes(l.substituteMembershipId)));
  // A day whose list nobody opened has its classes on the timetable alone.
  for (const l of due.flat()) if (!l.made) add(l.offeringId, { code: l.courseCode, name: l.courseName }, l.divisionId, l.dateKey, false);
  return [...courses.values()].sort((a, b) => a.name.localeCompare(b.name, "en") || a.offeringId.localeCompare(b.offeringId));
}

/** The days the staff register has for them, without those of leave, and the days they came; a half day is a half. */
async function daysThere(schoolId: string, ids: string[], span: { from: string; to: string }): Promise<Hours> {
  const rows = await db.staffAttendance.findMany({ where: { schoolId, membershipId: { in: ids }, dateKey: { gte: span.from, lte: span.to }, status: { not: "ON_LEAVE" } }, select: { dateKey: true, status: true } });
  const worth: Record<string, number> = { PRESENT: 1, LATE: 1, HALF_DAY: 0.5 };
  const days = new Map<string, number>();
  for (const r of rows) days.set(r.dateKey, Math.max(days.get(r.dateKey) ?? 0, worth[r.status] ?? 0));
  return { due: days.size, held: [...days.values()].reduce((n, d) => n + d, 0) };
}

/**
 * The students' average of each course they teach, and the average of those. Only a closed survey that five or more
 * answered has one (surveyResults), so no answer can be told from it.
 */
async function courseFeedback(ctx: ActiveContext, schoolId: string, ids: string[], span: { from: string; to: string }): Promise<Feedback | null> {
  if (!ctx.membershipId || !ids.includes(ctx.membershipId) || !(await isModuleOn(schoolId, "IQAC"))) return null;
  const offerings = await db.courseOffering.findMany({ where: { schoolId, facultyMembershipId: { in: ids }, term: { startsOn: { gte: span.from, lte: span.to } } }, select: { id: true, facultyMembershipId: true } });
  const surveys = await db.survey.findMany({ where: { schoolId, kind: "COURSE_FEEDBACK", offeringId: { in: offerings.map((o) => o.id) } }, orderBy: [{ closesOn: "asc" }, { id: "asc" }], select: { id: true, offeringId: true } });
  const courses = new Map<string, number[]>();
  let answers = 0;
  for (const s of surveys) {
    // Read as the teacher of that course, which is the place it was given to.
    const { overall, survey } = await surveyResults({ ...ctx, membershipId: offerings.find((o) => o.id === s.offeringId)!.facultyMembershipId }, s.id);
    if (overall === null) continue;
    answers += survey.responses;
    courses.set(s.offeringId!, [...(courses.get(s.offeringId!) ?? []), overall]);
  }
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  return courses.size ? { averageHundredths: Math.round(mean([...courses.values()].map(mean)) * 100), answers } : null;
}
