import "server-only";
import { db } from "./db";
import { forUser, isInTenantTransaction } from "./tenant-context";

/**
 * A STUDENT ANYWHERE (decision 0012's amendment to point 32, clause (b): "a person who is a student anywhere"): true
 * where the account holds a place of role STUDENT that has not been left, on the roll or paused, at any school or
 * college, as the telling of other schools reads a student's place (src/lib/birthdate.ts).
 *
 * Read under the account's own binding (forUser), which the Membership policy answers with the account's own rows at
 * every school. It takes no transaction client and refuses to be asked from inside a $tenantTransaction's work: a read
 * through the app's client there does not join the transaction; it throws in development and test, and in production
 * runs with nothing bound, so that the account's places at other schools would come back empty. Asked before a writer's
 * first write and before any transaction it opens.
 */
export async function isStudentAnywhere(userId: string): Promise<boolean> {
  if (isInTenantTransaction()) throw new Error("isStudentAnywhere: asked from inside a tenant transaction's work, where its read would run with nothing bound");
  const place = await forUser(userId, () =>
    db.membership.findFirst({ where: { userId, role: "STUDENT", leftAt: null, status: { in: ["ACTIVE", "SUSPENDED"] } }, select: { id: true } }),
  );
  return place !== null;
}

/**
 * A STUDENT AT ANOTHER SCHOOL OR COLLEGE NOW (decision 0012's amendment to point 32, clause (h): "while they are a
 * student at another school, the office of a school they left does not add or change it"): true where the account holds
 * a place of role STUDENT that has not been left, on the roll or paused, at a school or college other than `schoolId`.
 *
 * Read under the account's own binding (forUser), as isStudentAnywhere above reads, and for the same reason it refuses
 * to be asked from inside a $tenantTransaction's work. Its two ids are taken by name: onAnotherRoll (pen.ts) takes a
 * school's id and an account's as two strings, the school's first.
 */
export async function studiesAtAnotherSchool({ userId, schoolId }: { userId: string; schoolId: string }): Promise<boolean> {
  if (isInTenantTransaction()) throw new Error("studiesAtAnotherSchool: asked from inside a tenant transaction's work, where its read would run with nothing bound");
  const place = await forUser(userId, () =>
    db.membership.findFirst({ where: { userId, role: "STUDENT", leftAt: null, status: { in: ["ACTIVE", "SUSPENDED"] }, schoolId: { not: schoolId } }, select: { id: true } }),
  );
  return place !== null;
}

/**
 * THE SCHOOL OR COLLEGE WHERE THE ACCOUNT STUDIES NOW: the school of its place of role STUDENT that has not been left,
 * on the roll or paused, as isStudentAnywhere above reads a student's place; of two, the one joined last; null where
 * there is none.
 *
 * Read under the account's own binding (forUser), as isStudentAnywhere above reads, and for the same reason it refuses
 * to be asked from inside a $tenantTransaction's work.
 */
export async function schoolOfStudy(userId: string): Promise<string | null> {
  if (isInTenantTransaction()) throw new Error("schoolOfStudy: asked from inside a tenant transaction's work, where its read would run with nothing bound");
  const place = await forUser(userId, () =>
    db.membership.findFirst({ where: { userId, role: "STUDENT", leftAt: null, status: { in: ["ACTIVE", "SUSPENDED"] } }, orderBy: [{ joinedAt: "desc" }, { id: "desc" }], select: { schoolId: true } }),
  );
  return place?.schoolId ?? null;
}

/**
 * THE ROWS OF A PAGE OF A SCHOOL'S PEOPLE LIST ON WHICH ITS OFFICE DOES NOT ADD, CHANGE OR CLEAR A DATE OF BIRTH (clause
 * (h)): the ids of the former pupils' rows, not left and not removed, whose person is a student at another school or
 * college now. One read for each former pupil's row, not left and not removed, one after another, each under that
 * person's own binding; a row of any other role costs no read. Asked after the list's own reads and outside any
 * transaction. Where a row's read fails, a line is logged, the row is not among the ids, and the list answers its other
 * rows.
 */
export async function birthdateElsewhereRows(schoolId: string, rows: readonly { id: string; userId: string; role: string; status: string; leftAt: Date | null }[]): Promise<Set<string>> {
  const marked = new Set<string>();
  for (const row of rows) {
    if (row.role !== "ALUMNUS" || row.leftAt !== null || row.status === "REMOVED") continue;
    try {
      if (await studiesAtAnotherSchool({ userId: row.userId, schoolId })) marked.add(row.id);
    } catch (error) {
      console.error("[student-place] the read of a former pupil's places failed for the People list", { membershipId: row.id, error: error instanceof Error ? error.name : "error" });
    }
  }
  return marked;
}
