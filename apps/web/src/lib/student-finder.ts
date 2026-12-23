import "server-only";
import type { AccountsLookup } from "@edulink/contracts";
import { db } from "./db";
import { lookupStudents } from "./accounts-lookup";
import type { ActiveContext } from "./session";

export type StudentFind = {
  q: string;
  /** The students the typed text matches, at most twenty; null while nothing (or one letter) is typed. */
  found: AccountsLookup["items"] | null;
  chosen: { id: string; name: string; studentCode: string | null } | null;
};

/**
 * The student a form of the accounts desk is about: searched for by name, PRN or college code (the phone's own search,
 * accounts-lookup.ts) and then chosen. The pages listed the first 1,000 names instead, so a college's other students
 * could be given no claim and no concession.
 */
export async function studentFinder(ctx: ActiveContext, sp: { find?: string; student?: string }): Promise<StudentFind> {
  const q = (typeof sp.find === "string" ? sp.find : "").trim().slice(0, 60);
  const [found, chosen] = await Promise.all([
    q.length >= 2 ? lookupStudents(ctx, q).then((r) => r.items) : null,
    typeof sp.student === "string" && sp.student && ctx.schoolId
      ? db.membership.findFirst({ where: { id: sp.student, schoolId: ctx.schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null }, select: { id: true, studentCode: true, user: { select: { name: true } } } })
      : null,
  ]);
  return { q, found, chosen: chosen ? { id: chosen.id, name: chosen.user.name, studentCode: chosen.studentCode } : null };
}
