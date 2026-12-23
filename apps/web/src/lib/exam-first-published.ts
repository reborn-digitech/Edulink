import "server-only";
import { db } from "./db";

/**
 * THE DAY A SESSION'S RESULT FIRST CAME OUT. Every corrected run moves the session's `publishedAt` to the day of the
 * correction, so a result's place in time — its order among others, its year, whether it is the newest — is read
 * from here and never from the present run's day.
 */

/** By session, the earliest publication of any of its runs (TA-065), as a time. */
export async function sessionsFirstPublished(sessionIds: readonly string[], client: typeof db = db): Promise<Map<string, number>> {
  const ids = [...new Set(sessionIds)];
  if (ids.length === 0) return new Map();
  const rows = await client.resultRun.groupBy({ by: ["sessionId"], where: { sessionId: { in: ids }, publishedAt: { not: null } }, _min: { publishedAt: true } });
  return new Map(rows.map((r) => [r.sessionId, r._min.publishedAt?.getTime() ?? 0]));
}

/** By session, when the first of its runs to be published was worked out. College marks locked later are of a later teaching: no result of the session was made of them. */
export async function sessionsFirstWorkedOut(sessionIds: readonly string[], client: typeof db = db): Promise<Map<string, Date>> {
  const ids = [...new Set(sessionIds)];
  if (ids.length === 0) return new Map();
  const rows = await client.resultRun.groupBy({ by: ["sessionId"], where: { sessionId: { in: ids }, publishedAt: { not: null } }, _min: { computedAt: true } });
  return new Map(rows.flatMap((r) => (r._min.computedAt ? [[r.sessionId, r._min.computedAt] as const] : [])));
}

/** The present published run of every session whose result FIRST came out between the two moments, both included. */
export async function runsFirstPublishedBetween(schoolId: string, from: Date, to: Date): Promise<{ id: string; sessionId: string; number: number; firstPublishedAt: Date }[]> {
  // A session first published in the window has some run published in it, which narrows the sessions asked about.
  const inWindow = await db.resultRun.findMany({ where: { schoolId, publishedAt: { gte: from, lte: to } }, select: { sessionId: true }, distinct: ["sessionId"] });
  const first = await sessionsFirstPublished(inWindow.map((r) => r.sessionId));
  const sessions = [...first].filter(([, at]) => at >= from.getTime() && at <= to.getTime()).map(([id]) => id);
  if (sessions.length === 0) return [];
  const runs = await db.resultRun.findMany({ where: { schoolId, status: "PUBLISHED", sessionId: { in: sessions } }, orderBy: [{ sessionId: "asc" }, { number: "desc" }], select: { id: true, sessionId: true, number: true } });
  const latest = new Map<string, (typeof runs)[number]>();
  for (const r of runs) if (!latest.has(r.sessionId)) latest.set(r.sessionId, r);
  return [...latest.values()].map((r) => ({ ...r, firstPublishedAt: new Date(first.get(r.sessionId)!) }));
}

/**
 * THE COLLEGE'S LATEST RESULT: the newest MAIN examination by the day its result first came out, as it stands now.
 * A repeat session, where a few sit again, and a correction of an old result are both published later and are not it.
 * Null while no main examination has a result.
 */
export async function latestMainResult(schoolId: string): Promise<{ sessionId: string; termId: string; summaryJson: string } | null> {
  const runs = await db.resultRun.findMany({ where: { schoolId, status: "PUBLISHED", session: { kind: { not: "SUPPLEMENTARY" } } }, select: { sessionId: true, summaryJson: true, session: { select: { termId: true } } } });
  const first = await sessionsFirstPublished(runs.map((r) => r.sessionId));
  const newest = runs.sort((a, b) => (first.get(b.sessionId) ?? 0) - (first.get(a.sessionId) ?? 0))[0];
  return newest ? { sessionId: newest.sessionId, termId: newest.session.termId, summaryJson: newest.summaryJson } : null;
}
