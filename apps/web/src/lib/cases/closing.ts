import "server-only";
import { appealsRunning, caseDays, complaintState, isRelief, type CaseDayCode, type OrderForState, type StepForDays } from "@edulink/contracts";
import { addDaysToKey, dateKeyInZone, todayKey, zonedStartOfDay } from "../dates";
import { db } from "../db";
import { SCHOOL_STAFF_ROLES } from "../staff-records";
import { forCaseDesk, forSchool } from "../tenant-context";
import { settleComplaint } from "./state";

/**
 * THE DAY A CASE CLOSES (CaseFile.closedAt; 24 Dec 2026). From it run the five years after which words and names are
 * deleted, and until it whoever is named in the case reads no minutes of its committee's later meetings. `closingDay` is
 * the whole rule and the first answer to a question still with the owner: another answer changes this function alone.
 */

/** Whom a punishment, or a day to appeal, is for. Null where only a name was typed or the account is neither: nobody can say. */
export function partyKind(p: { member: { role: string } | null }): "STUDENT" | "EMPLOYEE" | null {
  if (!p.member) return null;
  if (p.member.role === "STUDENT" || p.member.role === "ALUMNUS") return "STUDENT";
  return (SCHOOL_STAFF_ROLES as readonly string[]).includes(p.member.role) ? "EMPLOYEE" : null;
}
type PartyOf = { part: string; member: { role: string } | null };
export const aboutEmployee = (parties: readonly PartyOf[]): boolean => parties.some((p) => p.part === "COMPLAINED_OF" && partyKind(p) === "EMPLOYEE");

/** The last day to appeal in a harassment case: 30 days from the date the report bears, 90 for an employee under the Act. Null without a report, and for ragging and discipline, whose rules name none. */
export function lastAppealDay(c: { kind: string; receivedAt: Date }, steps: readonly StepForDays[], employee: boolean, timeZone: string): string | null {
  const code: CaseDayCode = employee ? "EMPLOYEE_APPEAL" : "APPEAL";
  // The dates alone: of a case that has closed caseDays leaves out what nobody can miss any more, and an appeal of the last day may be typed in after it.
  return caseDays({ kind: c.kind, receivedAt: c.receivedAt }, steps, timeZone).find((d) => d.code === code)?.dueOn ?? null;
}

/** Where the rules name no last day to appeal, the case waits these days after its last decision and closes on the day after them. */
const WAIT_DAYS = 30;

export type CaseToClose = { kind: string; receivedAt: Date; findingCode: string | null; parties: readonly PartyOf[]; /** The day its complaint was resolved, where no step says it. */ resolvedAt: Date | null };
type OrderToClose = OrderForState & { decidedAt: Date | null; proposedByUserId?: string | null; decidedByUserId?: string | null };
/** A punishment, or the recommendation of one, that an appeal set aside; one taken back carries its own proposer as whoever decided. */
export const setAsideOnAppeal = (o: Pick<OrderToClose, "actionCode" | "state" | "proposedByUserId" | "decidedByUserId">): boolean => o.state === "SET_ASIDE" && !isRelief(o.actionCode) && o.decidedByUserId !== o.proposedByUserId;

/**
 * The day this case closes, or null while it does not: it is not resolved, an appeal runs, a proposed punishment still
 * waits for its decision, or what was proved has none yet, as an appeal in a harassment case can end before the college acts.
 *   - An appeal was decided: on the day of its result.
 *   - Harassment: on the day after the last day to appeal, or on the day of the final order where that came later. One
 *     that ended without a report (settled, no substance) has no such day and waits as the other two do.
 *   - Ragging and discipline: on the 31st day after the final order, or after the finding that asks for none.
 */
export function closingDay(c: CaseToClose, steps: readonly StepForDays[], orders: readonly OrderToClose[], timeZone: string): string | null {
  if (complaintState(steps, orders, c.findingCode) !== "RESOLVED" || appealsRunning(steps).length > 0) return null;
  if (orders.some((o) => o.state === "PROPOSED" && !isRelief(o.actionCode))) return null;
  const day = (at: Date | string) => dateKeyInZone(new Date(at), timeZone);
  const last = (days: string[]) => days.sort().at(-1) ?? null;
  const standing = steps.filter((s) => !s.struckAt);
  const daysOf = (...codes: string[]) => standing.filter((s) => codes.includes(s.code)).map((s) => day(s.at));

  const ordered = last([...daysOf("ORDER"), ...orders.flatMap((o) => (o.state === "APPROVED" && !isRelief(o.actionCode) && o.decidedAt ? [day(o.decidedAt)] : []))]);
  if (c.findingCode === "PROVED" && !ordered && !orders.some(setAsideOnAppeal)) return null;
  const result = last(daysOf("APPEAL_RESULT"));
  // An order made after the result can be appealed in its turn, and its days run.
  if (result && !(ordered && ordered > result)) return result;
  const decided = ordered ?? last(daysOf("INQUIRY_ENDED")) ?? last(daysOf("REPORT", "CONCILIATION_SETTLED")) ?? (c.resolvedAt ? day(c.resolvedAt) : last(standing.map((s) => day(s.at))));
  if (!decided) return null;
  const appealUntil = c.kind === "HARASSMENT" ? lastAppealDay(c, steps, aboutEmployee(c.parties), timeZone) : null;
  if (!appealUntil) return addDaysToKey(decided, WAIT_DAYS + 1);
  return last([addDaysToKey(appealUntil, 1), decided]);
}

/**
 * Writes the day into every case of the college whose day has come, and says how many. A day once written stays, a hold
 * does not move it, and a second run writes nothing; settleComplaint empties it when the case is open again. For the
 * morning job; it needs no session.
 */
export async function closeCasesDue(schoolId: string, now: Date = new Date()): Promise<number> {
  return forSchool(schoolId, () =>
    forCaseDesk(async () => {
      const open = await db.caseFile.findMany({ where: { schoolId, closedAt: null }, orderBy: { receivedAt: "asc" }, select: { id: true } });
      let closed = 0;
      let failed: unknown = null;
      // Each case by itself: one that cannot be closed today keeps no other open.
      for (const { id } of open) {
        try {
          closed += await db.$tenantTransaction((tx) => closeCase(tx as typeof db, { schoolId, caseId: id }, now));
        } catch (error) {
          failed ??= error;
        }
      }
      if (failed) throw failed;
      return closed;
    }),
  );
}

async function closeCase(tx: typeof db, of: { schoolId: string; caseId: string }, now: Date): Promise<number> {
  // It takes the case first, so that an appeal typed in at this moment is seen below or empties the day after.
  await settleComplaint(tx, of);
  const f = await tx.caseFile.findFirst({
    where: { id: of.caseId, schoolId: of.schoolId, closedAt: null },
    select: {
      kind: true, receivedAt: true, findingCode: true, school: { select: { timezone: true } }, grievance: { select: { resolvedAt: true } },
      parties: { select: { part: true, member: { select: { role: true } } } },
      steps: { orderBy: [{ at: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { code: true, at: true, struckAt: true, partyId: true } },
      orders: { select: { actionCode: true, state: true, decidedAt: true, proposedByUserId: true, decidedByUserId: true } },
    },
  });
  if (!f) return 0;
  const zone = f.school.timezone;
  const day = closingDay({ ...f, resolvedAt: f.grievance?.resolvedAt ?? null }, f.steps, f.orders, zone);
  if (!day || day > todayKey(zone, now)) return 0;
  await tx.caseFile.update({ where: { id: of.caseId }, data: { closedAt: zonedStartOfDay(day, zone) }, select: { id: true } });
  return 1;
}
