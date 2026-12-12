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
