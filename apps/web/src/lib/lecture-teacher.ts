import type { Prisma } from "@prisma/client";
import { hourTeachersBeforeSchema, teachersBeforeSchema, type HourTeacherBefore, type TeacherBefore } from "@edulink/contracts";
import { readJson } from "./json";

/**
 * WHO TOOK A LECTURE when a course changes hands in mid-term (ACAD-04): the teacher written on the lecture itself, else
 * the course's teacher of today. Who stood in for one lecture is a column of its own and is not said here.
 */
export const teacherOfLecture = (l: { facultyMembershipId: string | null; offering: { facultyMembershipId: string | null } }): string | null => l.facultyMembershipId ?? l.offering.facultyMembershipId;

/** The lectures that are this person's as the teacher. */
export const taughtBy = (membershipId: string): Prisma.LectureWhereInput => ({ OR: [{ facultyMembershipId: membershipId }, { facultyMembershipId: null, offering: { facultyMembershipId: membershipId } }] });

/** The courses this person teaches or has taught, or an hour of them: their past days may still have lectures to make. */
export const taughtEver = (membershipId: string): Prisma.CourseOfferingWhereInput => {
  const theirs = [{ facultyMembershipId: membershipId }, { teachersBeforeJson: { contains: `"${membershipId}"` } }];
  return { OR: [...theirs, { slots: { some: { OR: theirs } } }] };
};

/** The weekly hours this person takes: those given to them (ACAD-15), and those of their courses given to nobody else. */
export const hoursOf = (membershipId: string): Prisma.OfferingSlotWhereInput => ({ OR: [{ facultyMembershipId: membershipId }, { facultyMembershipId: null, offering: { facultyMembershipId: membershipId } }] });

export function readTeachersBefore(raw: string | null): TeacherBefore[] {
  const read = teachersBeforeSchema.safeParse(readJson<unknown>(raw, []));
  return read.success ? read.data : [];
}

/** Who taught a course before today's teacher, on a day; null where the day is today's teacher's. */
export const earlierTeacherOn = (raw: string | null, dateKey: string): string | null => readTeachersBefore(raw).find((x) => dateKey <= x.until)?.membershipId ?? null;

export function readHourTeachersBefore(raw: string | null): HourTeacherBefore[] {
  const read = hourTeachersBeforeSchema.safeParse(readJson<unknown>(raw, []));
  return read.success ? read.data : [];
}

/** Who takes a weekly hour on a day, as Lecture.facultyMembershipId holds it: null is the course's teacher of today. */
export function hourTeacherOn(slot: { facultyMembershipId: string | null; teachersBeforeJson: string | null; offering: { teachersBeforeJson: string | null } }, dateKey: string): string | null {
  const before = readHourTeachersBefore(slot.teachersBeforeJson).find((x) => dateKey <= x.until);
  return (before ? before.membershipId : slot.facultyMembershipId) ?? earlierTeacherOn(slot.offering.teachersBeforeJson, dateKey);
}
