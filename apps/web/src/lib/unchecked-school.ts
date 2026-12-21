import "server-only";
import { isCollegeKind } from "@edulink/contracts";
import { db } from "./db";
import { forSchool, forUser, isInTenantTransaction } from "./tenant-context";

/**
 * IS OR WAS AT ANOTHER SCHOOL OR COLLEGE HERE, OR HAS A CHILD AT ONE (decision 0013, rule 1): the one test, which issuing
 * a first sign-in code applies (issueFirstSignIn) and rule 1's limit reads (uncheckedSchoolRefusal). True where the
 * account holds a place at any school other than `schoolId`, of any role and any status, left or not, whether or not that
 * other school is checked or removed; or where it is the guardian of a pupil at another school, by a link of any status
 * and any relation, the school's stand-in among them. A place or a link that has been deleted leaves no row and is not
 * counted.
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
 * THE SCHOOL'S MARK (decision 0013): whether the operator has checked the school at this moment (School.verifiedAt), and
 * whether it is a college, in one read under the school's own binding (forSchool), whatever binding the caller runs
 * under. Every reader of the mark that decides what a school may write asks this one function; none reads verifiedAt for
 * itself. A school whose row cannot be read is a fault, thrown, and is never taken as checked or as not checked. Asked
 * before a writer's first write and before any transaction it opens: it refuses to be asked from inside a tenant
 * transaction's work. The answer names the school it was read for.
 */
export async function schoolMark(schoolId: string): Promise<{ schoolId: string; checked: boolean; college: boolean }> {
  if (isInTenantTransaction()) throw new Error("schoolMark: asked from inside a tenant transaction's work, where its reads would run with nothing bound");
  const school = await forSchool(schoolId, () => db.school.findUnique({ where: { id: schoolId }, select: { verifiedAt: true, kind: true } }));
  if (!school) throw new Error(`schoolMark: the school ${schoolId} could not be read`);
  return { schoolId, checked: school.verifiedAt !== null, college: isCollegeKind(school.kind) };
}

/**
 * RULE 1'S LIMIT (decision 0013): true where the school holds no check from the operator at this moment
 * (School.verifiedAt) and the person has a life elsewhere (hasLifeElsewhere). Such a school does not set, change or
 * remove that person's date of birth, legal name or PEN, and the person does not enter or change their own date of birth
 * there. Rule 1's limit is answered by uncheckedSchoolRefusal, below, and this function is the yes or no of it.
 */
export async function uncheckedSchoolLimitHolds(schoolId: string, userId: string): Promise<boolean> {
  return (await uncheckedSchoolRefusal(schoolId, userId)) !== null;
}

/** The refusal where the limit holds, worded for the acting school's kind: a school, or a college. */
export type UncheckedSchoolRefusalKey = "refusal.schoolNotCheckedYet" | "refusal.collegeNotCheckedYet";

/**
 * The limit, answered as the refusal its writers give (decision 0013, rule 1): null where it does not hold, and where it
 * holds the sentence that Shalaghar has not checked this school, or this college, yet, and that this cannot be done here
 * until it has, which says nothing of the person. The office's writer of a date of birth answers it in a sentence of
 * its own, which does not say that the check opens it (setMemberBirthdate, birthdate.ts). The school's kind is read
 * with its mark, in the one read. A writer that has read the mark for the same write hands it in, and it is used in
 * place of a read of its own: a mark names the school
 * it was read for, and one handed in for another school is a fault, thrown.
 *
 * The school's mark is read first where none is handed in, under the school's own binding (forSchool), whatever binding
 * the caller runs under, and the read across schools is made only for a school that is not checked. A school whose row
 * cannot be read is a fault, thrown, and is never taken as checked or as not checked. Asked once, before the writer's
 * first write and before any transaction it opens.
 */
export async function uncheckedSchoolRefusal(schoolId: string, userId: string, given?: { schoolId: string; checked: boolean; college: boolean }): Promise<UncheckedSchoolRefusalKey | null> {
  if (isInTenantTransaction()) throw new Error("uncheckedSchoolRefusal: asked from inside a tenant transaction's work, where its reads would run with nothing bound");
  if (given && given.schoolId !== schoolId) throw new Error("uncheckedSchoolRefusal: handed the mark of another school");
  const mark = given ?? (await schoolMark(schoolId));
  if (mark.checked) return null;
  if (!(await hasLifeElsewhere(userId, schoolId))) return null;
  return mark.college ? "refusal.collegeNotCheckedYet" : "refusal.schoolNotCheckedYet";
}

/**
 * A PEN ALREADY ON AN ACCOUNT, AT A SCHOOL NOT CHECKED (decision 0013, rule 1): such a school neither asks for a PEN
 * already on a pupil's account to be changed or removed, nor decides such an ask, for any pupil, until the operator
 * checks it. Null at a checked school; at one not checked, the sentence that Shalaghar has not checked this school, or
 * this college, yet, and that this cannot be done here until it has. The mark is read under the school's own binding
 * (schoolMark), which refuses to be asked from inside a tenant transaction's work: asked before the writer's first write
 * and before any transaction it opens.
 */
export async function notCheckedRefusal(schoolId: string): Promise<UncheckedSchoolRefusalKey | null> {
  const mark = await schoolMark(schoolId);
  if (mark.checked) return null;
  return mark.college ? "refusal.collegeNotCheckedYet" : "refusal.schoolNotCheckedYet";
}
