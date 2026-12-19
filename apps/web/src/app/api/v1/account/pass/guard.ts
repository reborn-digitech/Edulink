import type { Role } from "@/lib/constants";
import { AccessError } from "@/lib/access-error";
import { requireApiSession } from "@/lib/api-reads/shared";
import type { ActiveContext } from "@/lib/session";

/** The roles a pass is bought on (src/lib/pass-orders.ts): oneself as a student, a teacher or an expert, or a guardian for a child. */
export const PASS_BUYER_ROLES: Role[] = ["STUDENT", "PARENT", "TEACHER", "EXPERT"];

/**
 * The role alone, for the doors that read it before their body (the ask's, the confirm's), so that a role the door
 * refuses is answered 403 and not what was wrong with its body. The checkout reads its body first, as a body may name a
 * school and a role the account holds a place in (decision 0012, point 17), and asks assertPassRole of one naming none.
 */
export async function requirePassRole(...roles: Role[]): Promise<ActiveContext> {
  const ctx = await requireApiSession();
  assertPassRole(ctx, ...roles);
  return ctx;
}

/** The same question of a session already read. */
export function assertPassRole(ctx: ActiveContext, ...roles: Role[]): void {
  if (!ctx.role || !roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
}
