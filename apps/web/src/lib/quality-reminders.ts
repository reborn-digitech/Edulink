import "server-only";
import { ANNUAL_PART_REMINDER_DAYS, ANNUAL_REPORT_KIND, COMMITTEE_ACT, COMMITTEE_REPORT_KIND, COMMITTEE_REPORT_REMINDER_DAYS, parseStreams, QUALITY_ACTION_DESK_FROM_DAYS, QUALITY_ACTION_REMINDER_DAYS, underCommitteeAct } from "@edulink/contracts";
import { openReports, unsentParts } from "./annual-report";
import { LATE_DAYS, reminderStage, type Notice } from "./approval-reminders";
import { addDaysToKey } from "./dates";
import { db } from "./db";
import { committeeMeetings, committeeYear, committeeYearOn, reportOf } from "./development-committee";
import { yearLabel } from "./iqac-filings";

/**
 * WHAT COMES NEAR OF THE PLAN AND THE TWO YEARLY REPORTS (29 December 2026), for the approvals:remind job, which tells each
 * stage once: a goal or a finding to the person named and then the desk, a department's part of the annual report to its
 * head, and in Maharashtra the Development Committee's report as its year ends.
 */
const PLAN = "/iqac/plan";
type With = { desk: (roles: readonly string[], url: string) => Notice["to"]; closed: readonly string[] };

export async function planNotices(schoolId: string, today: string, { desk, closed }: With): Promise<Notice[]> {
  return (await Promise.all([actionNotices(schoolId, today, { desk, closed }), partNotices(schoolId, today, desk), committeeNotices(schoolId, today, desk)])).flat();
}

async function actionNotices(schoolId: string, today: string, { desk, closed }: With): Promise<Notice[]> {
  const rows = await db.qualityAction.findMany({
    where: { schoolId, closedOn: null, dueOn: { gte: addDaysToKey(today, -LATE_DAYS), lte: addDaysToKey(today, Math.max(...QUALITY_ACTION_REMINDER_DAYS)) } },
    orderBy: [{ dueOn: "asc" }, { id: "asc" }],
    select: { id: true, source: true, title: true, dueOn: true, action: true, owner: { select: { userId: true, status: true, leftAt: true, role: true } } },
  });
  return rows.flatMap((r): Notice[] => {
    const stage = reminderStage(QUALITY_ACTION_REMINDER_DAYS, r.dueOn!, today);
    if (stage === null) return [];
    const owner = r.owner && r.owner.status === "ACTIVE" && r.owner.leftAt === null && !closed.includes(r.owner.role) ? r.owner.userId : null;
    const near = stage === "ended" || stage <= QUALITY_ACTION_DESK_FROM_DAYS;
    const key = `${r.id}:${r.dueOn}:${stage}`;
    // Whoever has written what was done waits for the desk to close it, and is not chased for it.
    const to = [...(near || owner === null ? desk(["ADMIN", "IQAC"], PLAN) : []), ...(owner && !r.action ? [{ userId: owner, url: "/staff/points" }] : [])];
    return [{
      ...(owner === null ? { key: `${key}:nobody` } : { key, orKey: `${key}:nobody` }),
      targetType: "QualityAction",
      what: r.source,
      stage,
      lastDay: r.dueOn!,
      to,
      titleKey: "qualityPlan.remindTitle",
      titleVars: { title: r.title },
      bodyKey: r.action ? "qualityPlan.remindToClose" : stage === "ended" ? "qualityPlan.remindEnded" : owner === null ? "qualityPlan.remindNobody" : "qualityPlan.remindSoon",
    }];
  });
}

async function partNotices(schoolId: string, today: string, desk: With["desk"]): Promise<Notice[]> {
  const out: Notice[] = [];
  for (const { year, partsDueOn } of await openReports(schoolId)) {
    const stage = reminderStage(ANNUAL_PART_REMINDER_DAYS, partsDueOn, today);
    if (stage === null) continue;
    const unsent = await unsentParts(schoolId, year);
    const common = { targetType: "FilingWorksheet", what: ANNUAL_REPORT_KIND, stage, lastDay: partsDueOn } as const;
    for (const d of unsent) {
      if (!d.head) continue;
      out.push({ ...common, key: `annual:${year}:${d.id}:${partsDueOn}:${stage}`, to: [{ userId: d.head.userId, url: `/hod/annual-report?year=${year}` }], titleKey: "qualityPlan.remindPart", titleVars: { department: d.name, year: yearLabel(year) }, bodyKey: stage === "ended" ? "qualityPlan.remindPartEnded" : "qualityPlan.remindPartSoon" });
    }
    // The desk hears once the day is past, how many are missing; and before it of a department with no head, whose part is the desk's to write.
    const noHead = unsent.filter((d) => !d.head).length;
    const n = stage === "ended" ? unsent.length : noHead;
    if (n) out.push({ ...common, key: `annual:${year}:desk:${partsDueOn}:${stage}`, to: desk(["ADMIN", "IQAC"], `${PLAN}/annual?year=${year}`), titleKey: "qualityPlan.remindParts", titleVars: { year: yearLabel(year) }, bodyKey: stage === "ended" ? "qualityPlan.remindPartsEnded" : "qualityPlan.remindPartsNoHead", bodyVars: { count: String(n) } });
  }
  return out;
}

async function committeeNotices(schoolId: string, today: string, desk: With["desk"]): Promise<Notice[]> {
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { region: true, streamsJson: true } });
  if (!underCommitteeAct(school.region, parseStreams(school.streamsJson))) return [];
  const running = committeeYearOn(today);
  const out: Notice[] = [];
  for (const year of [running - 1, running]) {
    const { to: lastDay } = committeeYear(year);
    const stage = reminderStage(COMMITTEE_REPORT_REMINDER_DAYS, lastDay, today);
    if (stage === null || (await reportOf(schoolId, year)).sentOn) continue;
    const held = (await committeeMeetings(schoolId, year, today)).length;
    // Three months ahead there is still time to meet: a college that has met four times has nothing to do yet.
    if (stage === Math.max(...COMMITTEE_REPORT_REMINDER_DAYS) && held >= COMMITTEE_ACT.leastMeetings) continue;
    out.push({
      key: `committee:${schoolId}:${year}:${stage}`,
      targetType: "FilingWorksheet",
      what: COMMITTEE_REPORT_KIND,
      stage,
      lastDay,
      to: desk(["ADMIN", "IQAC", "PRINCIPAL"], `${PLAN}/committee?year=${year}`),
      titleKey: stage === "ended" ? "qualityPlan.remindCommitteeReport" : "qualityPlan.remindCommittee",
      titleVars: {},
      bodyKey: stage === "ended" ? "qualityPlan.remindCommitteeEnded" : "qualityPlan.remindCommitteeSoon",
      bodyVars: { held: String(held), least: String(COMMITTEE_ACT.leastMeetings) },
    });
  }
  return out;
}
