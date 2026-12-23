import "server-only";
import { isRelief } from "@edulink/contracts";
import { db } from "../db";
import { isCollegeKind } from "../institution";
import { institutionKindOf } from "../modules";
import { forCaseDesk } from "../tenant-context";

/**
 * WHETHER AN ORDER FOR RAGGING STANDS AGAINST A STUDENT (24 Dec 2026), for the certificate desk alone: a leaving paper says yes
 * or no, and the desk would otherwise answer without knowing. Yes or no is all that leaves here, not which case, what was
 * ordered or when; no opening is written, as nothing of a case is shown; and the answer on the paper stays the office's own.
 * One set aside on appeal does not count, and an order against a typed name can be tied to nobody.
 */
export async function raggingOrderStands(schoolId: string, studentMembershipId: string): Promise<boolean> {
  if (!isCollegeKind(await institutionKindOf(schoolId))) return false;
  const student = await db.membership.findFirst({ where: { id: studentMembershipId, schoolId, role: "STUDENT" }, select: { userId: true } });
  if (!student) return false;
  const orders = await forCaseDesk(() => db.caseOrder.findMany({ where: { schoolId, state: "APPROVED", caseFile: { kind: "RAGGING" }, party: { part: "COMPLAINED_OF", member: { userId: student.userId } } }, select: { actionCode: true } }));
  return orders.some((o) => !isRelief(o.actionCode));
}
