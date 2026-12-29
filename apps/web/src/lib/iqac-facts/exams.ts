import "server-only";
import { db } from "../db";
import { todayKey } from "../dates";
import { resultsOfYears, type YearResults } from "../final-year-results";
import { factGroup } from "./context";

const dayOf = (at: Date, zone: string) => Date.parse(`${todayKey(zone, at)}T00:00:00Z`) / 86_400_000;

/** The days from the last paper of the examination that closed the year to the last day its result came out; null while it is not out. */
async function resultDays(year: YearResults, zone: string): Promise<number | null> {
  if (!year.yearEnd.length) return null;
  const { _max } = await db.examSchedule.aggregate({ where: { sessionId: { in: year.yearEnd.map((s) => s.sessionId) } }, _max: { at: true } });
  if (!_max.at) return null;
  const declared = new Date(Math.max(...year.yearEnd.map((s) => s.firstPublishedAt.getTime())));
  return Math.max(0, dayOf(declared, zone) - dayOf(_max.at, zone));
}

/**
 * EXAMS: the final-year students who sat and who passed, how long the year's last result took, and the students who
 * complained of a mark. An affiliated college gives the pass percentage of every year begun, an autonomous one of the
 * latest year with a final-year result (NAAC 2.6.3 and 2.6.2). A figure with nothing behind it is not recorded, never 0.
 */
export const exams = factGroup("exams", ["appeared", "passed", "examAppeared", "resultDaysAvg", "evalGrievances"], async (c, { set, because }) => {
  const years = await resultsOfYears(c.schoolId, c.begun);
  const withFinals = years.filter((y) => y.appeared > 0);
  const finals = c.autonomous ? withFinals.slice(-1) : withFinals;
  const none = { module: years.some((y) => y.sessionIds.length) ? "FINAL_YEAR" : "EXAMS" };
  set("appeared", finals.reduce((a, y) => a + y.appeared, 0) || null, none);
  set("passed", finals.length ? finals.reduce((a, y) => a + y.passed, 0) : null, { ...none, evidence: finals.flatMap((y) => y.runs).map((r) => ({ type: "ResultRun", id: r.id, label: "#" + r.number })) });
  // Final-year students whose result the college holds back are in neither figure, and the papers say how many.
  const held = (c.autonomous && finals.length ? finals : years).reduce((a, y) => a + y.heldBack, 0);
  if (held) for (const key of ["appeared", "passed"] as const) because(key, `held:${held}`);
  set("examAppeared", years.reduce((a, y) => a + y.examined, 0) || null, { module: "EXAMS" });
  const days = (await Promise.all(years.map((y) => resultDays(y, c.zone)))).filter((d): d is number => d !== null);
  set("resultDaysAvg", days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null, { module: "EXAMS" });
  // A complaint about marks is a revaluation: a photocopy only lets the student read the paper. A student counts once a year.
  const yearOf = new Map(years.flatMap((y) => y.sessionIds.map((id) => [id, y.year] as const)));
  const asked = yearOf.size ? await db.revaluation.findMany({ where: { schoolId: c.schoolId, kind: "REVAL", sessionId: { in: [...yearOf.keys()] } }, select: { sessionId: true, studentMembershipId: true } }) : [];
  set("evalGrievances", new Set(asked.map((r) => `${yearOf.get(r.sessionId)}|${r.studentMembershipId}`)).size || null, { module: yearOf.size ? "REVALUATIONS" : "EXAMS" });
});
