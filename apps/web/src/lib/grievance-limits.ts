import { caseDays, grievanceInquiryDays } from "@edulink/contracts";
import { addDaysToKey, dateKeyInZone } from "./dates";

/**
 * WHEN A STUDENT'S COMPLAINT IS DUE. An ordinary grievance keeps the day stored when it was filed: fifteen of the
 * college's working days. A ragging or a harassment complaint has its own law's limit, in calendar days, and its day is
 * worked out from the day it was filed on every read, because complaints filed before 22 December 2026 were stored with
 * the ordinary one. Read a due day through this file, never `dueOn` by itself.
 */
export function grievanceDueOn(g: { kind: string; filedAt: Date; dueOn: string }, timezone: string): string {
  const days = grievanceInquiryDays(g.kind);
  return days === null ? g.dueOn : addDaysToKey(dateKeyInZone(g.filedAt, timezone), days);
}

export type ComplaintForTimes = { kind: string; status: string; filedAt: Date; dueOn: string; resolvedAt: Date | null; /** When the student withdrew it, where they have. */ withdrawnAt?: Date | null };
/** What a ragging or a harassment complaint's case says of its time: the steps that stand, and no word of them. */
export type CaseForTimes = { receivedAt: Date; closedAt: Date | null; steps: readonly { code: string; at: Date }[] };
export type ComplaintTimes = {
  dueOn: string;
  /** Not decided yet, and not under appeal. */
  waiting: boolean;
  /** Waiting past its day. An inquiry that has ended is late on no day after, though the complaint is still open. */
  late: boolean;
  /** For the share settled in time; null where it cannot be said yet. An inquiry that ended after its day never was, decided or not. */
  inTime: boolean | null;
};

/**
 * THE ONE RULE OF WHAT IS LATE and of what was settled in time, which every count of complaints reads through
 * cases/totals.ts. The days of the two laws are for the inquiry and not for the decision that follows it: they are judged
 * by the day the inquiry ended, or the day the two sides settled, and by the day of the decision where the case has
 * neither, or where the complaint has no case.
 */
export function complaintTimes(g: ComplaintForTimes, c: CaseForTimes | null, now: Date, timezone: string): ComplaintTimes {
  const today = dateKeyInZone(now, timezone);
  const waiting = g.status === "OPEN" || g.status === "ACKNOWLEDGED";
  const decidedOn = g.resolvedAt && g.resolvedAt <= now ? dateKeyInZone(g.resolvedAt, timezone) : null;
  // On paper or by the helpline the days run from the day it was received, which the case holds.
  const filedAt = c?.receivedAt ?? g.filedAt;
  const dueOn = grievanceDueOn({ ...g, filedAt }, timezone);
  let running = true;
  let endedOn: string | null = null;
  if (c && grievanceInquiryDays(g.kind) !== null) {
    const steps = c.steps.filter((s) => dateKeyInZone(s.at, timezone) <= today).sort((a, b) => a.at.getTime() - b.at.getTime());
    const inquiry = caseDays({ kind: g.kind, receivedAt: filedAt, closedAt: c.closedAt }, steps, timezone).find((d) => d.code === "INQUIRY");
    const settled = steps.find((s) => s.code === "CONCILIATION_SETTLED");
    running = inquiry !== undefined && inquiry.doneOn === null;
    endedOn = inquiry?.doneOn ?? (settled ? dateKeyInZone(settled.at, timezone) : null);
  }
  const overrun = running && dueOn < today;
  // Withdrawn inside its days, a complaint waits for nobody: it is neither in time nor late. Withdrawn after them, it had been late.
  if (g.withdrawnAt) return { dueOn, waiting: false, late: false, inTime: overrun && dateKeyInZone(g.withdrawnAt, timezone) > dueOn ? false : null };
  return { dueOn, waiting, late: waiting && overrun, inTime: decidedOn !== null ? (endedOn ?? decidedOn) <= dueOn : overrun || (endedOn !== null && endedOn > dueOn) ? false : null };
}
