import "server-only";
import type { db } from "./db";

/**
 * A COLLEGE'S ADMISSION NUMBERS: which two students' numbers are one number given twice, and which number comes next.
 *
 * A number that says its year (2026/0001) is one student's in the whole college. A number that does not (1, 2, 3 …) is
 * one student's in its YEAR OF ADMISSION: some colleges begin again at 1 each year.
 */
type Reader = Pick<typeof db, "membership">;

/** The number says a year of its own: four digits of a year, beside digits of its own. "2026" alone is a plain number. */
export function carriesYear(number: string): boolean {
  const year = /(^|\D)(?:19|20)\d{2}(?=\D|$)/;
  return year.test(number) && /\d/.test(number.replace(year, "$1"));
}

/** Each student's year of admission: the record's, else the enrolment's or the academic seat's, else that of the day of admission; null where nothing says it. */
export async function yearsOfAdmission(client: Reader, schoolId: string, studentMembershipIds: string[]): Promise<Map<string, number | null>> {
  const rows = await client.membership.findMany({
    where: { schoolId, id: { in: studentMembershipIds } },
    select: { id: true, pupilRecord: { select: { yearOfEntry: true, admissionDate: true } }, programmeEnrolments: { orderBy: { createdAt: "asc" }, take: 1, select: { yearOfEntry: true } }, academicSeat: { select: { entryYear: true } } },
  });
  return new Map(rows.map((m) => [m.id, m.pupilRecord?.yearOfEntry ?? m.programmeEnrolments[0]?.yearOfEntry ?? m.academicSeat?.entryYear ?? m.pupilRecord?.admissionDate?.getUTCFullYear() ?? null]));
}

/**
 * The next number of an intake's own series, 2026/0001 and on, read under the college's seat lock.
 *
 * A NUMBER ONCE GIVEN IS NEVER GIVEN AGAIN, though the office retypes it on the record: a receipt or a certificate may
 * already carry it. The college's log holds each number an admission gave (college.admissions.admit), and the series goes
 * on past the highest of those and of the records. It also holds each number the office replaced (pupilRecord.update):
 * those are passed over one by one, so that a slip of the pen, 2026/9999, does not carry the series away with it.
 */
export async function nextAdmissionNumber(tx: Pick<typeof db, "$queryRaw">, schoolId: string, intakeYear: number): Promise<string> {
  const [row] = await tx.$queryRaw<{ last: number | null; replaced: number[] | null }[]>`
    SELECT GREATEST(
      (SELECT MAX(split_part("admissionNumber", '/', 2)::int) FROM "PupilRecord" WHERE "schoolId" = ${schoolId} AND "admissionNumber" ~ ${`^${intakeYear}/[0-9]{1,9}$`}),
      (SELECT MAX(substring("meta" from ${`"admissionNumber":"${intakeYear}/([0-9]{1,9})"`}::text)::int) FROM "AuditLog" WHERE "schoolId" = ${schoolId} AND "action" = 'college.admissions.admit')
    )::int AS "last",
    (SELECT array_agg(substring("meta" from ${`"admissionNumberWas":"${intakeYear}/([0-9]{1,9})"`}::text)::int) FROM "AuditLog" WHERE "schoolId" = ${schoolId} AND "action" = 'pupilRecord.update' AND "meta" LIKE ${`%"admissionNumberWas":"${intakeYear}/%`}) AS "replaced"`;
  let next = (row?.last ?? 0) + 1;
  while (row?.replaced?.includes(next)) next += 1;
  return `${intakeYear}/${String(next).padStart(4, "0")}`;
}
