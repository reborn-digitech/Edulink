import "server-only";
import { dateKeyInZone, zonedStartOfDay } from "../dates";
import { db } from "../db";
import { settledInTime } from "../cases/totals";
import { factGroup, latestMoment, stepsReason } from "./context";
import { ticked } from "./entered";

/** The committees the rules ask of every college. */
const STATUTORY = ["GRIEVANCE", "ANTI_RAGGING", "ICC"] as const;

/**
 * NAAC's four options on students' grievances (5.1.4), each from what was done in the period and never from a
 * committee's name alone: the three committees have all met; the awareness of the rules (the coordinator's tick); a way
 * to hand a grievance in; and nine in ten settled in time. Complaints are read here as numbers
 * alone, whole and of every kind together (cases/totals.ts).
 */
export const committees = factGroup("committees", ["grievanceOptions"], async (c, { set, because }) => {
  // A grievance belongs to the college's own day, so its year starts and ends at the college's midnight.
  const filedInWindow = { gte: zonedStartOfDay(`${c.years[0]!}-06-01`, c.zone), lt: zonedStartOfDay(`${c.years[c.years.length - 1]! + 1}-06-01`, c.zone) };
  const now = latestMoment(c);
  const today = dateKeyInZone(now, c.zone);
  const [held, complaints] = await Promise.all([
    db.committee.findMany({ where: { schoolId: c.schoolId, kind: { in: [...STATUTORY] } }, select: { kind: true, name: true, meetings: { where: { state: null, at: { gte: c.windowFrom, lte: today < c.windowTo ? today : c.windowTo } }, orderBy: { at: "desc" }, select: { id: true, at: true, minutesFileId: true } } } }),
    // Decided counts although the student has appealed since. One still inside its days is neither in time nor late yet.
    settledInTime({ schoolId: c.schoolId, zone: c.zone, now }, filedInWindow),
  ]);
  const meetings = (kind: string) => held.filter((x) => x.kind === kind).flatMap((x) => x.meetings);
  const options = {
    COMMITTEES_MET: STATUTORY.every((kind) => meetings(kind).length > 0),
    AWARENESS: ticked(c.entered, "RULES", "AWARENESS"),
    WAY_TO_SUBMIT: complaints.filed > 0 || ticked(c.entered, "RULES", "WAY_TO_SUBMIT"),
    // With nothing to settle, the committee's minutes are the proof NAAC asks for.
    SETTLED_IN_TIME: complaints.judged > 0 ? complaints.inTime / complaints.judged >= 0.9 : meetings("GRIEVANCE").some((m) => m.minutesFileId),
  };
  const codes = Object.keys(options) as (keyof typeof options)[];
  const met = codes.filter((k) => options[k]);
  set("grievanceOptions", met.length, { evidence: held.flatMap((x) => x.meetings.map((m) => ({ type: "CommitteeMeeting", id: m.id, label: x.name + " (" + m.at + ")" }))) });
  because("grievanceOptions", stepsReason(met, codes.filter((k) => !options[k])));
});
