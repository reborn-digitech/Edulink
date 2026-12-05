import "server-only";
import { db } from "./db";
import { forSchool, forUser, isInTenantTransaction } from "./tenant-context";

/**
 * IS OR WAS AT ANOTHER SCHOOL OR COLLEGE HERE, OR HAS A CHILD AT ONE (decision 0013, rule 1): the one test, which issuing
 * a first sign-in code applies (issueFirstSignIn) and on which uncheckedSchoolLimitHolds rests. True where the account
 * holds a place at any school other than `schoolId`, of any role and any status, left or not, whether or not that other
 * school is checked or removed; or where it is the guardian of a pupil at another school, by a link of any status and any
 * relation, the school's stand-in among them. A place or a link that has been deleted leaves no row and is not counted.
 *
 * Read under the account's own binding (forUser), which the Membership policy answers with the account's own rows at
 * every school. It takes no transaction client and refuses to be asked from inside a $tenantTransaction's work: a read
 * through the app's client there does not join the transaction; it throws in development and test, and in production
 * runs with nothing bound, so that the account's places at other schools would come back empty.
 */
export async function hasLifeElsewhere(userId: string, schoolId: string): Promise<boolean> {
  if (isInTenantTransaction()) throw new Error("hasLifeElsewhere: asked from inside a tenant transaction's work, where its reads would run with nothing bound");
  return forUser(userId, async () => {
    const membership = await db.membership.findFirst({ where: { userId, schoolId: { not: schoolId } }, select: { id: true } });
    if (membership) return true;
    const guards = await db.guardianship.findFirst({ where: { parentUserId: userId, studentSchoolId: { not: schoolId } }, select: { id: true } });
    return Boolean(guards);
  });
}

/**
 * RULE 1'S LIMIT (decision 0013): true where the school holds no check from the operator at this moment
 * (School.verifiedAt) and the person has a life elsewhere (hasLifeElsewhere). Such a school does not set, change or
 * remove that person's date of birth, legal name or PEN, and the person does not enter or change their own date of birth
 * there; rule 1's limit is worked out in this one function.
 *
 * The school's mark is read first, under the school's own binding (forSchool), whatever binding the caller runs under,
 * and the read across schools is made only for a school that is not checked. A school whose row cannot be read is a
 * fault, thrown, and is never taken as checked or as not checked. Asked once, before the writer's first write and before
 * any transaction it opens.
 */
export async function uncheckedSchoolLimitHolds(schoolId: string, userId: string): Promise<boolean> {
  if (isInTenantTransaction()) throw new Error("uncheckedSchoolLimitHolds: asked from inside a tenant transaction's work, where its reads would run with nothing bound");
  const school = await forSchool(schoolId, () => db.school.findUnique({ where: { id: schoolId }, select: { verifiedAt: true } }));
  if (!school) throw new Error(`uncheckedSchoolLimitHolds: the school ${schoolId} could not be read`);
  if (school.verifiedAt) return false;
  return hasLifeElsewhere(userId, schoolId);
}
