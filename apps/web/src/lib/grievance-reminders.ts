import "server-only";
import { COLLEGE_KINDS } from "@edulink/contracts";
import { LATE_DAYS, reminderStage } from "./approval-reminders";
import { audit } from "./audit";
import { addDaysToKey, safeTimeZone, todayKey } from "./dates";
import { db } from "./db";
import { eachCollege } from "./each-college";
import { benchesOf } from "./grievance-bench";
import { COMMITTEE_PAGE, commentsOf, HEAD, officeOf, STEPS_READ, type Tx } from "./grievance-steps";
import type { TranslationKey } from "./i18n/dictionary";
import { CONFIDENTIAL_COMPLAINTS } from "./iqac-confidential";
import { readJson } from "./json";
import { isModuleOn } from "./modules";
import { noticeDate } from "./notice-dates";
import { notify } from "./notify";
import { forSchool } from "./tenant-context";

/**
 * THE TWO DAYS OF AN ORDINARY COMPLAINT, REMINDED (29 December 2026), on the morning of the approvals:remind job: the day
 * the college's comments must reach the committee, to the office and the principal, and the day of the decision, to whoever
 * decides it: the committee's free members, or the office and the principal while too few of them can sit. Once three days
 * before and once when late; nobody named in the complaint hears of it, and the notice does not say what it is about.
 * Harassment and ragging have the days of their own laws (cases/reminders.ts).
 */
const DAYS_BEFORE = [3] as const;
const ACTION = "iqac.grievance.remind";
type What = "COMMENTS" | "DECISION";
type Due = { id: string; what: What; lastDay: string; stage: number | "ended"; to: string[]; url: string };
const WORDS: Record<What, { titleKey: TranslationKey; soon: TranslationKey; late: TranslationKey }> = {
  COMMENTS: { titleKey: "iqac.remindCommentsTitle", soon: "iqac.remindCommentsSoon", late: "iqac.remindCommentsLate" },
  DECISION: { titleKey: "iqac.remindDecisionTitle", soon: "iqac.remindDecisionSoon", late: "iqac.remindDecisionLate" },
};
const keyOf = (id: string, d: { what?: unknown; lastDay?: unknown; stage?: unknown }) => [id, d.what, d.lastDay, d.stage].join(":");

async function dueAt(schoolId: string, zone: string, now: Date): Promise<Due[]> {
  const today = todayKey(zone, now);
  const rows = await db.grievance.findMany({ where: { schoolId, committeeKind: "GRIEVANCE", kind: { notIn: [...CONFIDENTIAL_COMPLAINTS] }, status: { in: ["OPEN", "ACKNOWLEDGED"] }, filedAt: { lte: now }, dueOn: { gte: addDaysToKey(today, -LATE_DAYS) } }, orderBy: [{ filedAt: "asc" }, { id: "asc" }], select: { ...HEAD, steps: STEPS_READ } });
  if (rows.length === 0) return [];
  const [benches, desk] = [await benchesOf(schoolId, rows, now), await officeOf(schoolId)];
  return rows.flatMap((g) => {
    const bench = benches.get(g.id)!;
    const office = desk.filter((u) => !bench.named.has(u));
    const { comments } = commentsOf(g, g.steps, bench, zone, now);
    const days = [
      ...(comments && !comments.sentOn ? [{ what: "COMMENTS" as const, lastDay: comments.dueOn, to: office, url: "/iqac/grievances" }] : []),
      bench.decides ? { what: "DECISION" as const, lastDay: g.dueOn, to: bench.free.map((m) => m.userId), url: COMMITTEE_PAGE } : { what: "DECISION" as const, lastDay: g.dueOn, to: office, url: "/iqac/grievances" },
    ];
    return days.flatMap((d) => {
      const stage = reminderStage(DAYS_BEFORE, d.lastDay, today);
      return stage === null || d.to.length === 0 ? [] : [{ id: g.id, stage, ...d, to: [...new Set(d.to)] }];
    });
  });
}

/** The memory of what was told: a row of the college's log under the complaint's own id, so that the log's page keeps it from whoever the complaint names. Taken before anything is sent: of two runs at once the second finds the first's. */
async function claim(schoolId: string, due: readonly Due[]): Promise<Due[]> {
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`grievance-reminders:${schoolId}`}))`;
    const lines = await tx.auditLog.findMany({ where: { schoolId, action: ACTION, targetId: { in: due.map((d) => d.id) } }, select: { targetId: true, meta: true } });
    const told = new Set(lines.map((l) => keyOf(l.targetId!, readJson<Record<string, unknown>>(l.meta, {}))));
    const fresh = due.filter((d) => !told.has(keyOf(d.id, d)));
    for (const { id, what, lastDay, stage } of fresh) await audit({ schoolId, actorUserId: null, action: "iqac.grievance.remind", targetType: "Grievance", targetId: id, meta: { what, lastDay, stage }, withoutAddress: true }, tx);
    return fresh;
  });
}

/** Each college by its own day; none whose quality module is off, as the pages of the complaints are shut then. A scope narrows to a test's colleges, fixtures included. */
export async function remindGrievances(now: Date = new Date(), scope: { schoolIds?: string[] } = {}): Promise<{ reminders: number; people: number; failed?: number }> {
  const colleges = await db.school.findMany({ where: { kind: { in: [...COLLEGE_KINDS] }, removedAt: null, ...(scope.schoolIds ? { id: { in: scope.schoolIds } } : { isTestFixture: false }) }, orderBy: { id: "asc" }, select: { id: true, timezone: true } });
  const out = { reminders: 0, people: 0 };
  const failed = await eachCollege("approvals:remind", colleges, ({ id: schoolId, timezone }) =>
    forSchool(schoolId, async () => {
      if (!(await isModuleOn(schoolId, "IQAC"))) return;
      const due = await dueAt(schoolId, safeTimeZone(timezone), now);
      if (due.length === 0) return;
      for (const d of await claim(schoolId, due)) {
        const words = WORDS[d.what];
        out.reminders += 1;
        for (const userId of d.to)
          await notify({ userId, schoolId, kind: "SYSTEM", titleKey: words.titleKey, bodyKey: d.stage === "ended" ? words.late : words.soon, bodyVars: { date: noticeDate(d.lastDay, "plain") }, url: d.url })
            .then(() => (out.people += 1))
            .catch((error) => console.error("[approvals:remind] complaint", error instanceof Error ? error.name : "unknown"));
      }
    }),
  );
  return { ...out, ...(failed ? { failed } : {}) };
}
