import "server-only";
import { db } from "./db";
import { addDaysToKey } from "./dates";
import { noDuesFor, type NoDuesDesk } from "./no-dues";

/**
 * WHAT A CANCELLED ADMISSION HELD BESIDES ITS SEAT. Whoever gave the seat up is on no class list, course, mentoring group
 * or bus from the day of the cancellation, as a leaving ends them (school-record.ts recordDeparture). What another desk
 * takes back with its own hands (a book, a bed, an instrument, an examination form) is not touched here: it is named to
 * the office beside the application, until that desk has closed it.
 */

type Tx = typeof db;

export type StudiesEnded = { classes: number; courses: number; mentoring: number; busSeats: number };

/** Inside the cancellation's own transaction. `dayKey` is the college's day of the cancellation, `at` its moment. */
export async function endStudies(tx: Tx, schoolId: string, studentMembershipId: string, dayKey: string, at: Date): Promise<StudiesEnded> {
  const who = { schoolId, studentMembershipId };
  const classes = (await tx.enrollment.updateMany({ where: { ...who, status: "ACTIVE" }, data: { status: "REMOVED", removedAt: at } })).count;
  const open = await tx.courseRegistration.findMany({ where: { ...who, status: "REGISTERED", term: { endsOn: { gte: dayKey } } }, select: { id: true } });
  if (open.length) await tx.courseRegistration.updateMany({ where: { id: { in: open.map((r) => r.id) }, ...who, status: "REGISTERED" }, data: { status: "DROPPED" } });
  const groups = await tx.mentoringMember.findMany({ where: { ...who, group: { term: { endsOn: { gte: dayKey } } } }, select: { id: true } });
  if (groups.length) await tx.mentoringMember.deleteMany({ where: { id: { in: groups.map((g) => g.id) }, ...who } });
  const seats = await tx.transportAllotment.findMany({ where: { ...who, OR: [{ toDateKey: null }, { toDateKey: { gt: dayKey } }] }, select: { id: true, fromDateKey: true } });
  // A seat booked to begin later never begins.
  for (const s of seats) await tx.transportAllotment.update({ where: { id: s.id }, data: { toDateKey: s.fromDateKey > dayKey ? addDaysToKey(s.fromDateKey, -1) : dayKey }, select: { id: true } });
  await tx.guardianship.updateMany({ where: { studentMembershipId, relation: "SCHOOL", status: "ACTIVE" }, data: { status: "REVOKED" } });
  return { classes, courses: open.length, mentoring: groups.length, busSeats: seats.length };
}

/** `classes`: the classes an admission cancelled before 29 December 2026 left the student in. */
export type LeftForDesks = { items: { desk: NoDuesDesk; count: number }[]; examForms: number; classes: { id: string; name: string }[] };

/** What still stands with another desk for a student whose admission was cancelled: things out, and forms of examinations whose results are not out. */
export async function leftForDesks(schoolId: string, studentMembershipId: string): Promise<LeftForDesks> {
  const [clearance, examForms, enrolled] = await Promise.all([
    noDuesFor(studentMembershipId, "LEAVING"),
    db.examForm.count({ where: { schoolId, studentMembershipId, status: { in: ["SUBMITTED", "APPROVED"] }, session: { status: { notIn: ["PUBLISHED", "CLOSED"] } } } }),
    db.enrollment.findMany({ where: { schoolId, studentMembershipId, status: "ACTIVE" }, orderBy: { id: "asc" }, select: { class: { select: { id: true, name: true } } } }),
  ]);
  return { items: clearance.lines.filter((l) => l.itemsOut > 0 && !l.cleared).map((l) => ({ desk: l.desk, count: l.itemsOut })), examForms, classes: enrolled.map((e) => e.class) };
}
