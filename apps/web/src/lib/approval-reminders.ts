import "server-only";
import {
  APPROVAL_REMINDERS,
  approvalStanding,
  COLLEGE_KINDS,
  NAAC_GRADE_REMINDERS,
  NAAC_NOTICE,
  newestLetterFirst,
  outlasts,
  POINT_OFFICE_FROM_DAYS,
  POINT_REMINDER_DAYS,
  type ApprovalBody,
  type ApprovalKind,
  type ApprovalLetter,
  type DeadlineWindow,
  type PointKind,
} from "@edulink/contracts";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { db } from "./db";
import { audit } from "./audit";
import { notify } from "./notify";
import { closedRoles } from "./approval-points";
import { noticeDate } from "./notice-dates";
import { addDaysToKey, safeTimeZone, todayKey } from "./dates";

/**
 * WHAT IS CHASED IN THE APPROVALS REGISTER (24 December 2026, approvals-register.md): a paper that runs out, a point whose
 * last day comes near, and whether the college has applied for the yearly approval its regulators' calendar asks for.
 * Nothing here writes to the register. The memory of what was told is the college's own log.
 */

/* ------------------------------------------------------ the yearly application */

/**
 * The calendar's rows that ask for an application, and the letter each is an application for. The university takes a new
 * course, a new division or a closure by a paper of its own months before, so only the yearly one answers its row; AICTE
 * takes them all in the one application.
 */
const APPLICATION_ROWS: Readonly<Partial<Record<string, { kind: ApprovalKind; body: ApprovalBody | null; yearlyOnly: boolean }>>> = {
  AICTE_EOA: { kind: "COUNCIL_YEARLY", body: "AICTE", yearlyOnly: false },
  AFFILIATION: { kind: "AFFILIATION_YEARLY", body: null, yearlyOnly: true },
};
export const asksForApplication = (code: string): boolean => APPLICATION_ROWS[code] !== undefined;

type YearlyLetter = ApprovalLetter & { purpose: string };

/** The college's letters and applications for the calendar's rows. */
export function yearlyApplications(schoolId: string): Promise<YearlyLetter[]> {
  return db.collegeApproval.findMany({
    where: { schoolId, kind: { in: Object.values(APPLICATION_ROWS).map((r) => r!.kind) }, state: { in: ["APPLIED", "GRANTED", "REFUSED"] } },
    select: { id: true, kind: true, body: true, purpose: true, state: true, letterDate: true, fromSession: true, toSession: true, validUntil: true, appliedOn: true },
  });
}

/**
 * Whether the college has done what a window asks, and the day it applied. The window of November 2026 is for the session
 * 2027-28, and so is that of March 2027: two years after the one their return covers. An approval for several years does
 * not answer the years after its first (approvalStanding). A record with no session would answer every year to come, so
 * it speaks only for the window it was applied in or shortly before.
 */
export function applicationFor(code: string, window: Pick<DeadlineWindow, "from" | "returnYear">, letters: readonly YearlyLetter[], today: string): { appliedOn: string | null; done: boolean } {
  const row = APPLICATION_ROWS[code];
  if (!row) return { appliedOn: null, done: false };
  const session = window.returnYear + 2;
  const here = letters.filter((l) => (!row.yearlyOnly || l.purpose === "YEARLY") && (l.fromSession !== null || (l.appliedOn !== null && l.appliedOn >= addDaysToKey(window.from, -183))));
  const { appliedOn } = approvalStanding(here, row.kind, row.body, session, today);
  const given = here.some((l) => l.kind === row.kind && (row.body === null || l.body === row.body) && l.state === "GRANTED" && l.fromSession === session);
  return { appliedOn, done: appliedOn !== null || given };
}

/* --------------------------------------------------------------- the stages */

/** A last day passed longer ago than this is not told of: colleges type in their letters since the start. */
export const LATE_DAYS = 30;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The one stage a last day is in today, as the days before it, or "ended"; null where there is nothing to tell. A paper typed in late has only the stage it is in, and not those it missed. */
export function reminderStage(daysBefore: readonly number[], lastDay: string, today: string): number | "ended" | null {
  const left = daysBetween(today, lastDay);
  if (left < 0) return -left <= LATE_DAYS ? "ended" : null;
  const reached = daysBefore.filter((d) => left <= d);
  return reached.length > 0 ? Math.min(...reached) : null;
}

export type DatedLetter = ApprovalLetter & { title: string; courses: readonly string[] };

/** The kinds a college may hold several of at once, told apart by their titles: two leases, a certificate for each building. */
export const TITLED_KINDS: readonly string[] = ["FIRE_SAFETY", "FIRE_MAINTENANCE", "OCCUPANCY", "STRUCTURAL", "LEASE", "OTHER"];
export const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether `later` takes the place of `old`, a paper with a last day: it runs longer, or, with no last day of its own, was given later and runs on beyond it. */
function follows(later: DatedLetter, old: DatedLetter): boolean {
  if (later.id === old.id || later.kind !== old.kind) return false;
  if ((old.kind === "COUNCIL_FIRST" || old.kind === "COUNCIL_YEARLY") && later.body !== old.body) return false;
  if (TITLED_KINDS.includes(old.kind) && !sameTitle(later.title, old.title)) return false;
  if (later.validUntil === null) return (later.letterDate ?? "") > (old.letterDate ?? "") && outlasts(later, old);
  if (later.validUntil === old.validUntil) return newestLetterFirst(later, old) < 0;
  return later.validUntil > old.validUntil!;
}

/** The granted letters with a last day that no newer one of their kind has replaced: what the page lists as running out, and what is chased. A letter that names courses, as an NBA award does, is replaced only once each of them is named by a newer one. */
export function lettersToChase<L extends DatedLetter>(granted: readonly L[]): L[] {
  return granted.filter((old) => {
    if (old.validUntil === null) return false;
    const later = granted.filter((l) => follows(l, old));
    if (later.length === 0) return true;
    if (old.courses.length === 0 || later.some((l) => l.courses.length === 0)) return false;
    const named = new Set(later.flatMap((l) => l.courses));
    return old.courses.some((c) => !named.has(c));
  });
}

/* ---------------------------------------------------------------- the job */

type Told = { userId: string; url: string };
type Notice = { key: string; /** Told under this key, it is not told again under its own. */ orKey?: string; targetType: string; what: string; stage: number | "ended"; lastDay: string; to: Told[]; titleKey: TranslationKey; titleVars: Record<string, string>; bodyKey: TranslationKey; bodyVars?: Record<string, string> };

const REGISTER = "/admin/approvals";
const POINTS = "/admin/approvals/points";
const MY_POINTS = "/staff/points";

export type ApprovalRemindOutcome = { colleges: number; papers: number; points: number; people: number; perSchool: Record<string, Record<string, number>> };

/**
 * The approvals:remind job, each morning: for each real college, by its own day, every paper that has reached a stage of
 * its kind (APPROVAL_REMINDERS), NAAC's grade by its last day in the college profile, and every point that is neither
 * marked sent nor closed: the person named from seven days before, the office too from three, and the principal for a
 * condition of the university. Each stage is told once: the memory is an `approval.remind` row in the college's log, whose
 * target holds the last day as well, so that a corrected day is told afresh. The words never carry the text of a point.
 * Where there is nobody to tell, nothing is remembered. A scope narrows to a test's colleges, fixtures included.
 */
export async function remindApprovals(now: Date = new Date(), scope: { schoolIds?: string[] } = {}): Promise<ApprovalRemindOutcome> {
  const colleges = await db.school.findMany({
    where: { kind: { in: [...COLLEGE_KINDS] }, removedAt: null, ...(scope.schoolIds ? { id: { in: scope.schoolIds } } : { isTestFixture: false }) },
    orderBy: { id: "asc" },
    select: { id: true, name: true, timezone: true, naacGrade: true, naacValidUntil: true },
  });
  const out: ApprovalRemindOutcome = { colleges: colleges.length, papers: 0, points: 0, people: 0, perSchool: {} };
  for (const college of colleges) {
    const today = todayKey(safeTimeZone(college.timezone), now);
    const due = await dueAt(college, today);
    if (due.length === 0) continue;
    const told = new Set((await db.auditLog.findMany({ where: { schoolId: college.id, action: "approval.remind", targetId: { in: due.flatMap((n) => (n.orKey ? [n.key, n.orKey] : [n.key])) } }, select: { targetId: true } })).map((r) => r.targetId));
    const counts = { papers: 0, points: 0, people: 0 };
    for (const n of due) {
      if (told.has(n.key) || (n.orKey && told.has(n.orKey))) continue;
      const people = new Map(n.to.map((p) => [p.userId, p.url]));
      if (people.size === 0) continue;
      for (const [userId, url] of people) {
        await notify({
          userId,
          schoolId: college.id,
          kind: "SYSTEM",
          titleKey: n.titleKey,
          titleVars: n.titleVars,
          bodyKey: n.bodyKey,
          bodyVars: { college: college.name, date: noticeDate(n.lastDay, "plain"), ...n.bodyVars },
          url,
          meta: { event: "approval.remind", what: n.what, stage: n.stage },
        }).catch((error) => console.error("[approvals:remind] notify", error instanceof Error ? error.message : error));
      }
      await audit({ schoolId: college.id, actorUserId: null, action: "approval.remind", targetType: n.targetType, targetId: n.key, meta: { what: n.what, lastDay: n.lastDay, stage: n.stage, people: people.size } });
      counts[n.targetType === "CollegeApprovalPoint" ? "points" : "papers"]++;
      counts.people += people.size;
    }
    if (counts.papers + counts.points === 0) continue;
    out.perSchool[college.id] = counts;
    out.papers += counts.papers;
    out.points += counts.points;
    out.people += counts.people;
  }
  return out;
}

/** What has reached a stage at one college today, told before or not, with the people each is for: one line a person, the last one's page winning. */
async function dueAt(college: { id: string; naacGrade: string | null; naacValidUntil: Date | null }, today: string): Promise<Notice[]> {
  const schoolId = college.id;
  const [letters, points, desks, closed] = await Promise.all([
    db.collegeApproval.findMany({
      where: { schoolId, state: "GRANTED" },
      select: { id: true, kind: true, body: true, state: true, title: true, letterDate: true, fromSession: true, toSession: true, validUntil: true, appliedOn: true, seats: { select: { programmeId: true } } },
    }),
    db.collegeApprovalPoint.findMany({
      where: { schoolId, sentOn: null, closedOn: null, dueOn: { gte: addDaysToKey(today, -LATE_DAYS), lte: addDaysToKey(today, Math.max(...POINT_REMINDER_DAYS)) } },
      orderBy: [{ dueOn: "asc" }, { id: "asc" }],
      select: { id: true, kind: true, dueOn: true, approval: { select: { body: true } }, filing: { select: { kind: true } }, owner: { select: { userId: true, status: true, leftAt: true, role: true } } },
    }),
    db.membership.findMany({ where: { schoolId, role: { in: ["ADMIN", "IQAC", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null }, select: { userId: true, role: true } }),
    closedRoles(db, schoolId),
  ]);
  const desk = (roles: readonly string[], url: string): Told[] => desks.filter((d) => roles.includes(d.role)).map((d) => ({ userId: d.userId, url }));
  const out: Notice[] = [];

  for (const l of lettersToChase(letters.map(({ seats, ...l }) => ({ ...l, courses: seats.map((s) => s.programmeId) })))) {
    const kind = l.kind as ApprovalKind;
    const plan = APPROVAL_REMINDERS[kind];
    const stage = plan ? reminderStage(plan.daysBefore, l.validUntil!, today) : null;
    if (stage === null) continue;
    // Two councils' letters, or two leases, are told apart by the council's name or the title.
    const which = (kind === "COUNCIL_FIRST" || kind === "COUNCIL_YEARLY") && l.body !== "OTHER" ? l.body : l.title.trim();
    out.push({
      key: `${l.id}:${l.validUntil}:${stage}`,
      targetType: "CollegeApproval",
      what: kind,
      stage,
      lastDay: l.validUntil!,
      to: desk(plan.to, REGISTER),
      titleKey: `approvalReminders.paper.${kind}` as const,
      titleVars: kind === "OTHER" ? { title: which } : { which: which ? ` (${which})` : "" },
      bodyKey: stage === "ended" ? "approvalReminders.paperEnded" : "approvalReminders.paperSoon",
    });
  }

  const gradeEnds = college.naacGrade ? (college.naacValidUntil?.toISOString().slice(0, 10) ?? null) : null;
  const gradeStage = gradeEnds === null ? null : reminderStage(NAAC_GRADE_REMINDERS.daysBefore, gradeEnds, today);
  if (gradeEnds !== null && gradeStage !== null) {
    out.push({
      key: `${schoolId}:naac:${gradeEnds}:${gradeStage}`,
      targetType: "School",
      what: "NAAC_GRADE",
      stage: gradeStage,
      lastDay: gradeEnds,
      // The office puts the new day in the college profile; the others read it in the register.
      to: [...desk(NAAC_GRADE_REMINDERS.to.filter((r) => r !== "ADMIN"), REGISTER), ...desk(["ADMIN"], "/admin/settings/college")],
      titleKey: "approvalReminders.naacGrade",
      titleVars: {},
      // A grade that ends while NAAC takes no applications stands by its notice: said with the notice's own day.
      bodyKey: gradeEnds > NAAC_NOTICE.extendsAfter ? (gradeStage === "ended" ? "approvalReminders.naacEndedStands" : "approvalReminders.naacSoonStands") : gradeStage === "ended" ? "approvalReminders.naacEnded" : "approvalReminders.naacSoon",
      bodyVars: { notice: noticeDate(NAAC_NOTICE.on, "plain") },
    });
  }

  for (const p of points) {
    const stage = reminderStage(POINT_REMINDER_DAYS, p.dueOn!, today);
    if (stage === null) continue;
    const owner = p.owner && p.owner.status === "ACTIVE" && p.owner.leftAt === null && !closed.includes(p.owner.role) ? p.owner.userId : null;
    // The affiliation return goes to the university too, so a condition under it is the university's.
    const condition = p.kind === "CONDITION" && (p.approval?.body === "UNIVERSITY" || p.filing?.kind === "AFFILIATION_RETURN");
    const near = stage === "ended" || stage <= POINT_OFFICE_FROM_DAYS;
    // Where the person leaves after a stage was told, the office hears the next morning, and not only at the next stage. One
    // named afterwards has the notice of being named, and this stage is not told a second time.
    const key = `${p.id}:${p.dueOn}:${stage}`;
    out.push({
      ...(owner === null ? { key: `${key}:nobody` } : { key, orKey: `${key}:nobody` }),
      targetType: "CollegeApprovalPoint",
      what: p.kind,
      stage,
      lastDay: p.dueOn!,
      // With nobody named, or the person gone or their desk's module off, the office hears from the first stage: nobody else would.
      to: [...(near && condition ? desk(["PRINCIPAL"], POINTS) : []), ...(near || owner === null ? desk(["ADMIN"], POINTS) : []), ...(owner ? [{ userId: owner, url: MY_POINTS }] : [])],
      titleKey: owner === null ? "approvalReminders.point.NOBODY" : (`approvalReminders.point.${p.kind as PointKind}` as const),
      titleVars: {},
      bodyKey: condition ? (stage === "ended" ? "approvalReminders.conditionEnded" : "approvalReminders.conditionSoon") : stage === "ended" ? "approvalReminders.pointEnded" : "approvalReminders.pointSoon",
    });
  }
  return out;
}
