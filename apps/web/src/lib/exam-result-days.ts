import "server-only";
import { COLLEGE_KINDS, RESULT_DUE_DAYS, RESULT_LIMIT_DAYS, RESULT_NOTICE_DAYS, type ExamActionResult, type ExamSessionRow } from "@edulink/contracts";
import { db } from "./db";
import { eachCollege } from "./each-college";
import { audit } from "./audit";
import { notify } from "./notify";
import { addDaysToKey, dateKeyInZone, safeTimeZone, todayKey } from "./dates";
import { noticeDate } from "./notice-dates";
import { isModuleOn } from "./modules";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { cellOf, sessionOf } from "./exam-cell";
import { sessionsFirstPublished } from "./exam-first-published";

/**
 * THE DAYS A RESULT TAKES. Maharashtra's universities act (2016, sections 88 and 89) expects a result within 30 days of
 * the examination, at most 45, with the reason for any delay. They are counted here from the last paper on the date
 * sheet, by the college's own day, to the day the result FIRST came out, or to today.
 */

type Days = NonNullable<ExamSessionRow["resultDays"]>;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** By session; none for one with no date sheet, nor before its last paper. */
export async function resultDaysOf(sessions: readonly { id: string; lateResultReason: string | null }[], timeZone: string, today: string): Promise<Map<string, Days>> {
  if (sessions.length === 0) return new Map();
  const ids = sessions.map((s) => s.id);
  const [last, out] = await Promise.all([db.examSchedule.groupBy({ by: ["sessionId"], where: { sessionId: { in: ids } }, _max: { at: true } }), sessionsFirstPublished(ids)]);
  const lastAt = new Map(last.flatMap((l) => (l._max.at ? [[l.sessionId, dateKeyInZone(l._max.at, timeZone)] as const] : [])));
  return new Map(
    sessions.flatMap((s): [string, Days][] => {
      const lastPaperOn = lastAt.get(s.id);
      const outOn = out.has(s.id) ? dateKeyInZone(new Date(out.get(s.id)!), timeZone) : null;
      const days = lastPaperOn ? daysBetween(lastPaperOn, outOn ?? today) : -1;
      return lastPaperOn && days >= 0 ? [[s.id, { lastPaperOn, days, outOn, reason: s.lateResultReason }]] : [];
    }),
  );
}

/** One session's, for its results page. */
export async function sessionResultDays(ctx: ActiveContext, sessionId: string): Promise<Days | null> {
  const cell = await cellOf(ctx, "read");
  const s = await sessionOf(cell, sessionId);
  return (await resultDaysOf([s], cell.timeZone, todayKey(cell.timeZone))).get(s.id) ?? null;
}

/** Why the result came late, or is late, in the controller's words; an empty reason takes them back. Asked only of a result that took more than the days it is due in. */
export async function saveResultDelay(ctx: ActiveContext, sessionId: string, reasonIn: string): Promise<ExamActionResult> {
  const cell = await cellOf(ctx);
  const s = await sessionOf(cell, sessionId);
  const reason = reasonIn.trim();
  const at = (await resultDaysOf([s], cell.timeZone, todayKey(cell.timeZone))).get(s.id);
  // Words written before a date on the sheet was put right may still be taken back.
  if (reason && (!at || at.days <= RESULT_DUE_DAYS)) throw new RuleRefusal("examCell.refuseDelayNotLate", 409, undefined, "reason");
  if ((s.lateResultReason ?? "") !== reason) {
    await db.examSession.updateMany({ where: { id: s.id, schoolId: cell.schoolId }, data: { lateResultReason: reason || null } });
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.result.delay", targetType: "ExamSession", targetId: s.id, meta: { reasonGiven: reason !== "", days: at?.days ?? null } });
  }
  return { ok: true, id: s.id, count: null };
}

/** A session forgotten long ago is not told of: colleges type their examinations of earlier years in. */
const SILENT_AFTER_DAYS = RESULT_LIMIT_DAYS + 30;
export type ResultDaysOutcome = { colleges: number; sessions: number; people: number; perSchool: Record<string, Record<string, number>>; failed?: number };

/**
 * The exams:result-days job, each morning: at every college with the exam cell on, a session whose result is not out on
 * the 25th, the 30th or the 45th day after its last paper is told to the controllers, and on the 45th to the principal
 * too. A morning missed is made up by the next, with the one stage reached. The memory is a line in the college's log for
 * the session, its last paper and the stage, so a date sheet put right is told afresh.
 */
export async function remindResultDays(now: Date = new Date(), scope: { schoolIds?: string[] } = {}): Promise<ResultDaysOutcome> {
  const colleges = await db.school.findMany({
    where: { kind: { in: [...COLLEGE_KINDS] }, removedAt: null, ...(scope.schoolIds ? { id: { in: scope.schoolIds } } : { isTestFixture: false }) },
    orderBy: { id: "asc" },
    select: { id: true, timezone: true },
  });
  const out: ResultDaysOutcome = { colleges: colleges.length, sessions: 0, people: 0, perSchool: {} };
  const failed = await eachCollege("exams:result-days", colleges, async (college) => {
    if (!(await isModuleOn(college.id, "EXAMS"))) return;
    const zone = safeTimeZone(college.timezone);
    const today = todayKey(zone, now);
    const waiting = await db.examSession.findMany({ where: { schoolId: college.id, status: { in: ["DRAFT", "FORMS", "CONDUCT", "ASSESSMENT"] }, schedules: { some: { at: { gte: new Date(`${addDaysToKey(today, -SILENT_AFTER_DAYS - 1)}T00:00:00Z`) } } }, runs: { none: { publishedAt: { not: null } } } }, select: { id: true, name: true, lateResultReason: true } });
    const days = await resultDaysOf(waiting, zone, today);
    const due = waiting.flatMap((s) => {
      const at = days.get(s.id);
      const stage = at && at.days <= SILENT_AFTER_DAYS ? RESULT_NOTICE_DAYS.filter((d) => at.days >= d).at(-1) : undefined;
      return at && stage ? [{ s, at, stage, key: `${s.id}:${at.lastPaperOn}:${stage}` }] : [];
    });
    if (due.length === 0) return;
    const [told, desks] = await Promise.all([
      db.auditLog.findMany({ where: { schoolId: college.id, action: "exam.result.remind", targetId: { in: due.map((d) => d.key) } }, select: { targetId: true } }),
      db.membership.findMany({ where: { schoolId: college.id, role: { in: ["EXAM_CONTROLLER", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null }, select: { userId: true, role: true } }),
    ]);
    const before = new Set(told.map((x) => x.targetId));
    const counts = { sessions: 0, people: 0 };
    for (const { s, at, stage, key } of due) {
      const people = new Set(desks.filter((d) => d.role === "EXAM_CONTROLLER" || stage === RESULT_LIMIT_DAYS).map((d) => d.userId));
      if (before.has(key) || people.size === 0) continue;
      // The controller alone writes why it is late, and is asked for it only while nothing is written.
      const writes = new Set(desks.filter((d) => d.role === "EXAM_CONTROLLER").map((d) => d.userId));
      const over = (userId: string) => (s.lateResultReason ? "examCell.notifyResultDaysGiven" : writes.has(userId) ? "examCell.notifyResultDaysOver" : "examCell.notifyResultDaysHead");
      for (const userId of people) {
        await notify({ userId, schoolId: college.id, kind: "SYSTEM", titleKey: "examCell.notifyResultDays", titleVars: { session: s.name, days: at.days }, bodyKey: stage === RESULT_LIMIT_DAYS ? over(userId) : "examCell.notifyResultDaysBody", bodyVars: { date: noticeDate(at.lastPaperOn, "plain") }, url: `/exam-cell/sessions/${s.id}/results`, meta: { event: "exam.result.remind", stage } }).catch((error) => console.error("[exams:result-days] notify", error instanceof Error ? error.name : "unknown"));
      }
      await audit({ schoolId: college.id, actorUserId: null, action: "exam.result.remind", targetType: "ExamSession", targetId: key, meta: { stage, days: at.days, people: people.size } });
      counts.sessions += 1;
      counts.people += people.size;
    }
    if (counts.sessions === 0) return;
    out.perSchool[college.id] = counts;
    out.sessions += counts.sessions;
    out.people += counts.people;
  });
  return failed ? { ...out, failed } : out;
}
