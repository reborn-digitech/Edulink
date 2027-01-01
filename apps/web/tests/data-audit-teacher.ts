import type { PrismaClient } from "@prisma/client";
import { joiningDay } from "@/lib/joining-day";
import { recordFrom } from "@/lib/teacher-history-record";

/**
 * THE AUDIT'S CHECK OF THE FACULTY RECORD (24 December 2026), used by data-audit.test.ts and held on planted faults by
 * gap-teacher.test.ts: the highest degree and its subject, the rank and the teaching years before joining are copies of a
 * teacher's confirmed degrees and posts, where there are any, and are worked out again here from those rows.
 */
export async function auditTeacherRecords(db: PrismaClient, schoolId: string): Promise<{ records: number; found: string[] }> {
  const rows = await db.facultyRecord.findMany({ where: { schoolId, membership: { OR: [{ teacherDegrees: { some: {} } }, { teacherPosts: { some: {} } }] } }, select: { membershipId: true, designation: true, highestQualification: true, degreeSubject: true, experienceBeforeYears: true, joinedOn: true, membership: { select: { staffRecord: { select: { joinedOn: true } }, teacherDegrees: true, teacherPosts: true } } } });
  const found = rows.flatMap((r) => Object.entries(recordFrom(r.membership.teacherDegrees, r.membership.teacherPosts, joiningDay(r.joinedOn, r.membership.staffRecord?.joinedOn), r)).filter(([k, v]) => r[k as keyof typeof r] !== v).map(([k, v]) => `faculty record of ${r.membershipId}: ${k} is ${String(r[k as keyof typeof r])}, the confirmed entries give ${String(v)}`));
  return { records: rows.length, found };
}
