import type { Prisma } from "@prisma/client";
import { teachersBeforeSchema, type TeacherBefore } from "@edulink/contracts";
import { readJson } from "./json";

/**
 * WHO TOOK A LECTURE when a course changes hands in mid-term (ACAD-04): the teacher written on the lecture itself, else
 * the course's teacher of today. Who stood in for one lecture is a column of its own and is not said here.
 */
export const teacherOfLecture = (l: { facultyMembershipId: string | null; offering: { facultyMembershipId: string | null } }): string | null => l.facultyMembershipId ?? l.offering.facultyMembershipId;

/** The lectures that are this person's as the teacher. */
export const taughtBy = (membershipId: string): Prisma.LectureWhereInput => ({ OR: [{ facultyMembershipId: membershipId }, { facultyMembershipId: null, offering: { facultyMembershipId: membershipId } }] });

/** The courses this person teaches or has taught: their past days may still have lectures to make. */
export const taughtEver = (membershipId: string): Prisma.CourseOfferingWhereInput => ({ OR: [{ facultyMembershipId: membershipId }, { teachersBeforeJson: { contains: `"${membershipId}"` } }] });

export function readTeachersBefore(raw: string | null): TeacherBefore[] {
  const read = teachersBeforeSchema.safeParse(readJson<unknown>(raw, []));
  return read.success ? read.data : [];
}

/** Who taught a course before today's teacher, on a day; null where the day is today's teacher's. */
export const earlierTeacherOn = (raw: string | null, dateKey: string): string | null => readTeachersBefore(raw).find((x) => dateKey <= x.until)?.membershipId ?? null;
