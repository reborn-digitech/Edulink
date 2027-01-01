import "server-only";
import type { z } from "zod";
import { LECTURE_KINDS, type CourseHours, type courseHoursQuerySchema, type CourseHoursRow } from "@edulink/contracts";
import { db } from "./db";
import { academicsCaller, currentTerm, divisionNames, hodDepartments, nameOf } from "./academics";
import { readPrescribedHours } from "./academics-rules";
import { dateKeyRange, isTeachingDay, parseTeachingDays, todayKey, weekdayOfKey } from "./dates";
import { closedDayKeys, listHolidays } from "./holidays";
import type { ActiveContext } from "./session";

/**
 * THE HOURS HELD IN A COURSE AGAINST THE HOURS PRESCRIBED FOR IT (ACAD-05, 24 December 2026), for its teacher, the head
 * of its department, the office and the principal. Counted on every read and kept nowhere.
 *
 *   - Held: the classes on the course's register that are marked and not cancelled. A class nobody marked is not held.
 *   - Still to come: what the timetable has from today to the term's end on days the college teaches, and the classes
 *     already made for those days. A class marked today is held and not to come.
 *   - Short: what is missing with all of those held, so a course is not on the list only because the term is young.
 *
 * Where a practical is held batch by batch a student has the hours of their own batch alone, so the course has those of
 * the batch furthest behind.
 */

type Kind = (typeof LECTURE_KINDS)[number];
/** Every kind of its own, a moot court as a seminar, counts with the tutorials, as an installed phone reads it. */
const kindOf = (kind: string): Kind => ((LECTURE_KINDS as readonly string[]).includes(kind) ? (kind as Kind) : "TUTORIAL");
/** What one class counts, in minutes: its length by the clock, so fifty minutes are not an hour. The one place that says so. */
const minutesOf = (x: { startMinute: number; endMinute: number }) => Math.max(0, x.endMinute - x.startMinute);
// To one decimal, never more held than was held and never less short than is short.
const down = (minutes: number) => Math.floor(minutes / 6) / 10;
const up = (minutes: number) => Math.ceil(minutes / 6) / 10;

const shortOf = (r: CourseHoursRow) => r.parts.reduce((n, p) => n + p.short, 0);
/** The courses that will fall short, the furthest first. */
export const shortCourses = (rows: readonly CourseHoursRow[]): CourseHoursRow[] => rows.filter((r) => shortOf(r) > 0).sort((a, b) => shortOf(b) - shortOf(a) || a.courseCode.localeCompare(b.courseCode) || a.offeringId.localeCompare(b.offeringId));

type Tally = { held: number; toCome: number };
const WHOLE = "";

export async function courseHours(ctx: ActiveContext, query: z.infer<typeof courseHoursQuerySchema>): Promise<CourseHours> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD", "ADMIN", "PRINCIPAL"]);
  const today = todayKey(c.timeZone);
  const asked = query.offeringId ? await db.courseOffering.findFirst({ where: { id: query.offeringId, schoolId: c.schoolId }, select: { termId: true } }) : null;
  const termId = asked?.termId ?? query.termId;
  const term = termId ? await db.academicTerm.findFirst({ where: { id: termId, schoolId: c.schoolId } }) : await currentTerm(c.schoolId, today);
  if (!term) return { termId: null, rows: [], notPrescribed: 0 };
  const ofDepartments = (ids: string[]) => ({ course: { scheme: { programme: { departmentId: { in: ids } } } } });
  const taught = { facultyMembershipId: c.membershipId };
  // A head reads their departments; one course they teach themselves in another department they read as its teacher.
  const headed = c.role === "HOD" ? ofDepartments((await hodDepartments(c)).map((d) => d.id)) : {};
  const mine = c.role === "FACULTY" ? taught : c.role === "HOD" && query.offeringId ? { OR: [headed, taught] } : headed;
  const offerings = await db.courseOffering.findMany({
    where: { schoolId: c.schoolId, termId: term.id, ...(query.offeringId ? { id: query.offeringId } : {}), AND: [mine, query.departmentId ? ofDepartments([query.departmentId]) : {}] },
    select: { id: true, divisionId: true, facultyMembershipId: true, course: { select: { code: true, name: true, hoursJson: true } } },
    orderBy: [{ course: { code: "asc" } }, { id: "asc" }],
  });
  const asking = offerings.flatMap((o) => {
    const hours = readPrescribedHours(o.course.hoursJson);
    return hours ? [{ ...o, hours }] : [];
  });
  const notPrescribed = offerings.length - asking.length;
  if (!asking.length) return { termId: term.id, rows: [], notPrescribed };

  const ids = asking.map((o) => o.id);
  const from = today > term.startsOn ? today : term.startsOn;
  const [school, holidays, slots, lectures, names, divisions] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { teachingDays: true } }),
    listHolidays(c.schoolId, { fromKey: from, toKey: term.endsOn }),
    db.offeringSlot.findMany({ where: { schoolId: c.schoolId, offeringId: { in: ids } }, select: { id: true, offeringId: true, weekday: true, periodId: true, kind: true, labBatchId: true } }),
    db.lecture.findMany({ where: { schoolId: c.schoolId, offeringId: { in: ids }, OR: [{ attendance: { some: {} } }, { dateKey: { gte: from } }] }, select: { offeringId: true, slotId: true, dateKey: true, startMinute: true, endMinute: true, kind: true, labBatchId: true, cancelledAt: true, _count: { select: { attendance: true } } } }),
    db.membership.findMany({ where: { schoolId: c.schoolId, id: { in: asking.flatMap((o) => o.facultyMembershipId ?? []) } }, select: { id: true, user: { select: { name: true, preferredName: true } } } }),
    divisionNames(asking.map((o) => o.divisionId)),
  ]);
  const [periods, batches] = await Promise.all([
    db.timetablePeriod.findMany({ where: { schoolId: c.schoolId, id: { in: slots.map((s) => s.periodId) } }, select: { id: true, startMinute: true, endMinute: true } }),
    db.labBatch.findMany({ where: { schoolId: c.schoolId, id: { in: [...slots, ...lectures].flatMap((x) => x.labBatchId ?? []) } }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, _count: { select: { members: { where: { untilKey: null } } } } } }),
  ]);
  const week = parseTeachingDays(school.teachingDays);
  const closed = closedDayKeys(holidays);
  const open = from <= term.endsOn ? dateKeyRange(from, term.endsOn, 400).filter((d) => isTeachingDay(d, week) && !closed.has(d)) : [];
  const openDays = new Set(open);
  const lengthOf = new Map(periods.map((p) => [p.id, minutesOf(p)]));
  const teacher = new Map(names.map((m) => [m.id, nameOf(m.user)]));

  // offering | kind | batch ("" for the whole division)
  const tallies = new Map<string, Tally>();
  const tally = (offeringId: string, kind: string, batchId: string | null) => {
    const key = `${offeringId}|${kindOf(kind)}|${batchId ?? WHOLE}`;
    return tallies.get(key) ?? tallies.set(key, { held: 0, toCome: 0 }).get(key)!;
  };
  const made = new Set<string>();
  for (const l of lectures) {
    if (l.slotId) made.add(`${l.slotId}|${l.dateKey}`);
    if (l.cancelledAt) continue;
    if (l._count.attendance) tally(l.offeringId, l.kind, l.labBatchId).held += minutesOf(l);
    // A class added by hand may stand on a day the college is closed; one of the timetable then is not held.
    else if (l.dateKey <= term.endsOn && (l.slotId === null || openDays.has(l.dateKey))) tally(l.offeringId, l.kind, l.labBatchId).toCome += minutesOf(l);
  }
  for (const s of slots) tally(s.offeringId, s.kind, s.labBatchId).toCome += open.filter((d) => weekdayOfKey(d) === s.weekday && !made.has(`${s.id}|${d}`)).length * (lengthOf.get(s.periodId) ?? 0);

  /** The batches a course's practical is held for: those on its timetable now, else those on its register; one without students only where no other has any. */
  const batchesOf = (offeringId: string, kind: Kind) => {
    const on = (rows: { offeringId: string; kind: string; labBatchId: string | null }[]) => new Set(rows.filter((x) => x.offeringId === offeringId && kindOf(x.kind) === kind).flatMap((x) => x.labBatchId ?? []));
    const there = on(slots);
    const wanted = there.size ? there : on(lectures);
    const all = batches.filter((b) => wanted.has(b.id));
    const manned = all.filter((b) => b._count.members > 0);
    return manned.length ? manned : all;
  };
  const rows: CourseHoursRow[] = asking.map((o) => ({
    offeringId: o.id,
    courseCode: o.course.code,
    courseName: o.course.name,
    divisionName: o.divisionId ? (divisions.get(o.divisionId) ?? null) : null,
    facultyName: o.facultyMembershipId ? (teacher.get(o.facultyMembershipId) ?? null) : null,
    parts: LECTURE_KINDS.flatMap((kind) => {
      const prescribed = o.hours[kind];
      if (!prescribed) return [];
      const of = (batchId: string) => tallies.get(`${o.id}|${kind}|${batchId}`) ?? { held: 0, toCome: 0 };
      const whole = of(WHOLE);
      const last = batchesOf(o.id, kind).map((b) => ({ name: b.name, ...of(b.id) })).reduce<({ name: string } & Tally) | null>((a, b) => (a && a.held + a.toCome <= b.held + b.toCome ? a : b), null);
      const held = whole.held + (last?.held ?? 0);
      const toCome = whole.toCome + (last?.toCome ?? 0);
      return [{ kind, prescribed, held: down(held), toCome: down(toCome), short: up(Math.max(0, prescribed * 60 - held - toCome)), ...(last ? { batchName: last.name } : {}) }];
    }),
  }));
  return { termId: term.id, rows: query.shortOnly === "1" ? shortCourses(rows) : rows, notPrescribed };
}
