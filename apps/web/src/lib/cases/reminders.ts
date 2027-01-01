import "server-only";
import { createHash } from "node:crypto";
import { CASE_COMMITTEE, COLLEGE_KINDS, COMPLAINT_CASE_KINDS, type CaseDayCode, type CaseForDays, type CaseKind, type OrderForState, type StepForDays } from "@edulink/contracts";
import { audit } from "../audit";
import { seatIsConfirmed, sittingMembers } from "../committee-members";
import type { Role } from "../constants";
import { addDaysToKey, todayKey } from "../dates";
import { db } from "../db";
import { CONFIDENTIAL_COMMITTEES } from "../iqac-confidential";
import { isModuleOn } from "../modules";
import { notify, type NotifyInput } from "../notify";
import { forCaseDesk, forSchool } from "../tenant-context";
import { caseAccess, type CasePerson } from "./access";
import { closeCasesDue } from "./closing";
import { daysTold } from "./state";

/**
 * THE MORNING'S REMINDERS OF THE CASE DESK (24 Dec 2026), a job of its own (cases:remind in jobs.ts). A case with a legal
 * day is told to everybody whom `caseAccess` lets in on that very morning, asked afresh each time: the job runs on the
 * owner's connection, where no row rule stands behind it. The notice says that a case needs them and nothing more, in the
 * app and by push, since a notice passes through outside services and lies on a lock screen; the case is in its link, by
 * its random id, which opens nothing to whoever may not see it.
 */

/**
 * The mornings on which a day is told, as days before its last one. The police report has 24 hours, so it is told on the
 * morning on which they end and on the next, when it is missing; ragging's inquiry, due on the eighth of a complaint of
 * the first, on the fifth and the seventh. The other side's reply is theirs to give, and the ninety days for an employee's
 * appeal under the Act stand in every case, a student's too: neither is told.
 */
const MORNINGS: Record<string, Partial<Record<CaseDayCode, readonly number[]>>> = {
  HARASSMENT: { COPY: [0], INQUIRY: [10, 0], REPORT: [0], COLLEGE: [0], APPEAL: [0], ANSWER: [0] },
  RAGGING: { POLICE: [0, -1], INQUIRY: [3, 1] },
};
/** A member's term is told so many days before its last. */
const TERM_AHEAD_DAYS = 30;
const PAGE = 200;

type CaseToRemind = CaseForDays & { id: string; findingCode: string | null; steps: StepForDays[]; orders: OrderForState[] };

/** What of this case is to be told this morning. A step dated later than now has not happened yet, as in access.ts. */
export function dueThisMorning(c: Omit<CaseToRemind, "id">, timeZone: string, now: Date): CaseDayCode[] {
  const today = todayKey(timeZone, now);
  const happened = c.steps.filter((s) => new Date(s.at) <= now);
  return daysTold(c, happened, c.orders, timeZone)
    .filter((d) => d.doneOn === null && (MORNINGS[c.kind]?.[d.code] ?? []).some((before) => addDaysToKey(d.dueOn, -before) === today))
    .map((d) => d.code);
}

type Tx = typeof db;
type Told = { action: "case.remind"; targetType: "CaseFile" } | { action: "committee.termRemind"; targetType: "CommitteeMember" };
/** What is remembered of a reminder: a digest, as the name of a legal day would say of which kind the complaint is. */
const keyOf = (...parts: string[]) => createHash("sha256").update(parts.join(":")).digest("hex").slice(0, 32);

/**
 * The memory of what was told, a row of the college's log each, taken before anything is sent: of two runs at once the
 * second finds the first's rows. Not the notices themselves, which their reader may clear. True where one of them is new.
 */
async function claim(schoolId: string, as: Told, keys: string[]): Promise<boolean> {
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`case-reminders:${schoolId}`}))`;
    const told = new Set((await tx.auditLog.findMany({ where: { schoolId, action: as.action, targetId: { in: keys } }, select: { targetId: true } })).map((r) => r.targetId));
    const fresh = keys.filter((k) => !told.has(k));
    for (const targetId of fresh) await audit({ schoolId, actorUserId: null, ...as, targetId, withoutAddress: true }, tx);
    return fresh.length > 0;
  });
}

const SEAT = { id: true, committeeId: true, membershipId: true, name: true, seat: true, joinedOn: true, termEndsOn: true } as const;
type EndingSeat = { id: string; committeeId: string; membershipId: string | null; name: string; seat: string; joinedOn: string | null; termEndsOn: string | null };
const staffWhere = (schoolId: string) => ({ schoolId, status: "ACTIVE", leftAt: null });
const HEAD_AND_OFFICE = ["PRINCIPAL", "ADMIN"];

/** Everybody who may hear of this case now, each person once: `caseAccess` decides, and those it need not be asked about are left out. */
async function whoHears(schoolId: string, c: { id: string; kind: string }, now: Date): Promise<Set<string>> {
  const committee = CASE_COMMITTEE[c.kind as CaseKind];
  const sitting = committee ? await sittingMembers(schoolId, committee, now) : [];
  const posts = await db.membership.findMany({ where: { ...staffWhere(schoolId), OR: [{ id: { in: sitting.map((m) => m.membershipId) } }, { role: { in: HEAD_AND_OFFICE } }] }, select: { id: true, userId: true, role: true } });
  const out = new Set<string>();
  for (const p of posts) {
    const person: CasePerson = { schoolId, userId: p.userId, membershipId: p.id, role: p.role as Role };
    if (!out.has(p.userId) && (await caseAccess(person, c.id, now))) out.add(p.userId);
  }
  return out;
}

export type CaseReminders = { colleges: number; cases: number; terms: number; people: number; failed: number };

/** Each college in its turn, by its own calendar. A scope narrows it to a test's colleges, fixtures included; without one no fixture is reminded. */
export async function remindCases(now: Date = new Date(), scope: { schoolIds?: string[] } = {}): Promise<CaseReminders> {
  const colleges = await db.school.findMany({
    where: { kind: { in: [...COLLEGE_KINDS] }, removedAt: null, ...(scope.schoolIds ? { id: { in: scope.schoolIds } } : { isTestFixture: false }) },
    orderBy: { id: "asc" },
    select: { id: true, timezone: true },
  });
  const out: CaseReminders = { colleges: colleges.length, cases: 0, terms: 0, people: 0, failed: 0 };
  /** One case or college that fails keeps nobody else from their reminder; the line names the error's kind and the college, and no case. */
  const attempt = async (schoolId: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      out.failed += 1;
      console.error("[cases:remind] not told", { schoolId, error: error instanceof Error ? error.name : "unknown" });
    }
  };
  const tell = async (schoolId: string, people: Iterable<string>, notice: Pick<NotifyInput, "url"> & { titleKey: NonNullable<NotifyInput["titleKey"]>; bodyKey: NonNullable<NotifyInput["bodyKey"]> }) => {
    for (const userId of people)
      await attempt(schoolId, async () => {
        await notify({ ...notice, userId, schoolId, kind: "SYSTEM" });
        out.people += 1;
      });
  };

  const remindCase = async (college: (typeof colleges)[number], c: CaseToRemind) => {
    const due = dueThisMorning(c, college.timezone, now);
    if (due.length === 0) return;
    const people = await whoHears(college.id, c, now);
    const today = todayKey(college.timezone, now);
    if (people.size === 0 || !(await claim(college.id, { action: "case.remind", targetType: "CaseFile" }, due.map((code) => keyOf(c.id, code, today))))) return;
    out.cases += 1;
    await tell(college.id, people, { titleKey: "iqac.notifyCaseTitle", bodyKey: "iqac.notifyCaseBody", url: `/cases/${c.id}` });
  };

  /**
   * Those of the ending seats whose next holder is not on the list yet: the same member's next term, or somebody who takes over the seat, one for each.
   * Where the principal lets a member in, whoever still waits for that does not count: the seat would fall empty all the same.
   */
  const withoutNext = async (schoolId: string, ending: readonly EndingSeat[]): Promise<EndingSeat[]> => {
    const entered = await db.committeeMember.findMany({
      where: { schoolId, committeeId: { in: [...new Set(ending.map((m) => m.committeeId))] }, joinedOn: { not: null }, AND: [{ OR: [{ leftAt: null }, { leftAt: { gt: now } }] }, { OR: [{ membershipId: null }, { member: staffWhere(schoolId) }] }] },
      orderBy: [{ joinedOn: "asc" }, { id: "asc" }],
      select: { ...SEAT, confirmedAt: true, committee: { select: { kind: true } } },
    });
    const next = entered.filter((n) => n.membershipId === null || n.confirmedAt !== null || !seatIsConfirmed(n.committee.kind));
    const taken = new Set<string>();
    // Entered to begin in the last thirty days of the ending term or later, and to run on after it.
    const takes = (m: EndingSeat, is: (n: EndingSeat) => boolean) => {
      const found = next.find((n) => n.id !== m.id && !taken.has(n.id) && n.committeeId === m.committeeId && n.joinedOn! > addDaysToKey(m.termEndsOn!, -TERM_AHEAD_DAYS) && (n.termEndsOn === null || n.termEndsOn > m.termEndsOn!) && is(n));
      if (found) taken.add(found.id);
      return found !== undefined;
    };
    const plain = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
    // First everybody's own next term, so that nobody is taken for another's successor who only stays on.
    const others = ending.filter((m) => !takes(m, (n) => (m.membershipId ? n.membershipId === m.membershipId : plain(n.name) === plain(m.name))));
    return others.filter((m) => !takes(m, (n) => n.seat === m.seat));
  };

  const remindTerms = async (college: (typeof colleges)[number]) => {
    const today = todayKey(college.timezone, now);
    // The members without an account too: the outside member's place must be filled again as much as a teacher's.
    const ending = await withoutNext(college.id, await db.committeeMember.findMany({
      where: {
        schoolId: college.id,
        // Every committee's, but the student council's, which has its own page; those that work no cases are the quality module's.
        committee: { kind: (await isModuleOn(college.id, "IQAC")) ? { not: "STUDENT_COUNCIL" } : { in: [...CONFIDENTIAL_COMMITTEES] } },
        termEndsOn: { gte: today, lte: addDaysToKey(today, TERM_AHEAD_DAYS) },
        AND: [{ OR: [{ leftAt: null }, { leftAt: { gt: now } }] }, { OR: [{ membershipId: null }, { member: staffWhere(college.id) }] }],
      },
      orderBy: [{ termEndsOn: "asc" }, { id: "asc" }],
      select: SEAT,
    }));
    if (ending.length === 0) return;
    const people = new Set((await db.membership.findMany({ where: { ...staffWhere(college.id), role: { in: HEAD_AND_OFFICE } }, select: { userId: true } })).map((m) => m.userId));
    if (people.size === 0 || !(await claim(college.id, { action: "committee.termRemind", targetType: "CommitteeMember" }, ending.map((m) => keyOf(m.id, m.termEndsOn!))))) return;
    out.terms += 1;
    await tell(college.id, people, { titleKey: "iqac.notifyTermTitle", bodyKey: "iqac.notifyTermBody", url: "/admin/committees" });
  };

  for (const college of colleges) {
    await forSchool(college.id, async () => {
      // Before any case is read, so that one closed this morning is told to nobody.
      await attempt(college.id, async () => { await closeCasesDue(college.id, now); });
      await attempt(college.id, async () => {
        for (let after: string | null = null; ; ) {
          const cases: CaseToRemind[] = await forCaseDesk(() =>
            db.caseFile.findMany({
              where: { schoolId: college.id, kind: { in: [...COMPLAINT_CASE_KINDS] }, closedAt: null, receivedAt: { lte: now } },
              orderBy: { id: "asc" },
              take: PAGE,
              ...(after ? { cursor: { id: after }, skip: 1 } : {}),
              select: { id: true, kind: true, receivedAt: true, findingCode: true, steps: { where: { struckAt: null }, select: { code: true, at: true } }, orders: { select: { actionCode: true, state: true } } },
            }),
          );
          for (const c of cases) await attempt(college.id, () => remindCase(college, c));
          if (cases.length < PAGE) break;
          after = cases[cases.length - 1]!.id;
        }
      });
      await attempt(college.id, () => remindTerms(college));
    });
  }
  return out;
}
