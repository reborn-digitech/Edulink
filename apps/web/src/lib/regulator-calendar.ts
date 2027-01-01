import "server-only";
import { deadlineApplies, deadlineWindows, REGULATOR_DEADLINES, windowSession, withNotices, type CouncilWindow, type RegulatorNoticeDates } from "@edulink/contracts";
import { applicationFor, yearlyApplications } from "./approval-reminders";
import { addDaysToKey } from "./dates";
import { db } from "./db";
import type { Translate } from "./i18n/dictionary";
import { councilsOfColleges, streamsOf } from "./streams";

/**
 * THE ONE READER OF THE COUNCILS' NOTICES (COUNCIL-02, 23 December 2026). The operator enters a council's moved dates
 * once (operator-college.ts, saveRegulatorNotice); the operator's calendar, each college's calendar, the home tile and
 * the reminders all take them from here, through `withNotices` of the contracts, so that no two of them can disagree.
 * The table belongs to no school: a council's dates are the same for every college.
 */
export async function enteredNotices(): Promise<RegulatorNoticeDates[]> {
  return db.regulatorNotice.findMany({ select: { code: true, year: true, opensOn: true, closesOn: true, lateUntil: true, note: true } });
}

/**
 * The windows of this college's other councils (COUNCIL-09, 29 December 2026), which keep no usual days and so stand only
 * once their notice is entered: for each, the nearest one still running or to come that the college has not applied for,
 * else the nearest. `waiting` names the councils with no such date yet, so that nobody takes the silence for "nothing due".
 */
export async function councilWindows(schoolId: string, today: string, t: Translate): Promise<{ councils: CouncilWindow[]; waiting: { code: string; label: string; source: string }[] }> {
  const [school, streams, councils, notices, letters] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { kind: true, aicteApprovalRef: true, naacGrade: true } }),
    streamsOf(schoolId),
    councilsOfColleges([schoolId]),
    enteredNotices(),
    yearlyApplications(schoolId),
  ]);
  const rows = REGULATOR_DEADLINES.filter((r) => r.noticeOnly && deadlineApplies(r, { ...school, streams, councils: councils.get(schoolId) ?? [] }));
  const out: CouncilWindow[] = [];
  const waiting: { code: string; label: string; source: string }[] = [];
  for (const row of rows) {
    const label = t(`operatorCollege.deadline.${row.code}`);
    const windows = deadlineWindows(withNotices(row, notices), today, addDaysToKey(today, 1100)).map((w) => ({ ...w, ...applicationFor(row.code, w, letters, today) }));
    const w = windows.find((x) => !x.done) ?? windows[0];
    if (!w) waiting.push({ code: row.code, label, source: row.source });
    else out.push({ code: row.code, council: row.council!, label, source: row.source, from: w.from, to: w.to, lateUntil: w.lateUntil ?? null, session: windowSession(w), note: w.note, appliedOn: w.appliedOn });
  }
  return { councils: out.sort((a, b) => a.to.localeCompare(b.to) || a.code.localeCompare(b.code)), waiting };
}
