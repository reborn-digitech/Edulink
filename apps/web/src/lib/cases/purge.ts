import "server-only";
import { CASE_HOLDS, COLLEGE_KINDS, isRelief, type CaseHold } from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import { dateKeyInZone, todayKey } from "../dates";
import { db } from "../db";
import { readRetentionConfig } from "../env";
import { readJsonArray } from "../json";
import { deleteStoredFile } from "../storage";
import { forCaseDesk, forSchool } from "../tenant-context";
import { lockCase } from "./state";

/**
 * HOW LONG A CASE IS KEPT (24 Dec 2026): so many years after its last closing (RETENTION_CASES_YEARS, five by default),
 * and then only what the yearly figures are worked out from. Its words, names, papers, steps and openings go; its kind,
 * the days it was received, ended and closed, its finding and the actions ordered stay, with no person. The complaint's
 * row is emptied and never deleted, as every old count of complaints reads it.
 *
 * The nightly sweep (retention.ts) alone calls this, on the owner's connection: the application can neither change nor
 * delete an opening. What it answers is numbers, and no case, kind or college beside them.
 */
type Tx = typeof db;

/* ------------------------------------------------------------- the holds */

type HoldStep = { code: string; membersJson: string; createdAt: Date; struckAt?: Date | null };
/** Whose request a hold's step speaks of: state.ts writes its code where a hearing's step has who sat. Null for any other step. */
export const holdOfStep = (s: Pick<HoldStep, "code" | "membersJson">): CaseHold | null =>
  s.code === "HOLD_PUT" || s.code === "HOLD_LIFTED" ? (CASE_HOLDS.find((h) => readJsonArray<string>(s.membersJson)[0] === h) ?? null) : null;
/**
 * Everybody who asks for this case to be kept now, the longest standing first. The case has room for one code, and a court
 * and the police may both ask: each request stands in its own step until a step lifts that one. They are taken in the
 * order they were written, as the day typed for one may lie before another's. The case's own code counts in any event.
 */
export function holdsOn(c: { holdCode: string | null }, steps: readonly HoldStep[]): CaseHold[] {
  const on: CaseHold[] = [];
  for (const s of steps.filter((x) => !x.struckAt).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const who = holdOfStep(s);
    if (!who) continue;
    const i = on.indexOf(who);
    if (s.code === "HOLD_PUT" && i < 0) on.push(who);
    if (s.code === "HOLD_LIFTED" && i >= 0) on.splice(i, 1);
  }
  const own = CASE_HOLDS.find((h) => h === c.holdCode);
  return own && !on.includes(own) ? [own, ...on] : on;
}

/* ------------------------------------------------------- what is due */

/** The same day so many years on; 29 February has the month's last. */
function yearsOn(key: string, years: number): string {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y + years, m - 1, Math.min(d, new Date(Date.UTC(y + years, m, 0)).getUTCDate())));
  return day.toISOString().slice(0, 10);
}
/** Closed on 24 October 2026 it is still whole on 24 October 2031, by the college's own calendar, and goes in the night after. */
export const keptUntil = (closedAt: Date, years: number, timeZone: string): string => yearsOn(dateKeyInZone(closedAt, timeZone), years);
/** Whether the time of a closed case is over and nobody asks for it: what the readers of a case ask, who have the settings to read and not the sweep's. */
export const pastItsYears = (f: { closedAt: Date | null; holdCode: string | null; school: { timezone: string } }, now: Date): boolean =>
  !!f.closedAt && !f.holdCode && keptUntil(f.closedAt, readRetentionConfig().config.caseYears, f.school.timezone) < todayKey(f.school.timezone, now);

/** Which of these complaints have been emptied. The database is asked, so that no word of one that is whole is read for it. */
export const emptiedOf = async (where: Prisma.GrievanceWhereInput): Promise<Set<string>> =>
  new Set((await forCaseDesk(() => db.grievance.findMany({ where: { ...where, text: "", byMembershipId: null }, select: { id: true } }))).map((g) => g.id));

/** The steps of which the day stays, as every count of what was late or settled in time reads them (totals.ts, caseDays): an inquiry is over by either. */
const ENDED = ["INQUIRY_ENDED", "CONCILIATION_SETTLED"];
/** A case with something left to take. One that is emptied has none of it and is not read again. */
const NOT_EMPTIED = {
  OR: [
    { parties: { some: {} } },
    { reads: { some: {} } },
    { steps: { some: { code: { notIn: ENDED } } } },
    { charge: { not: "" } },
    { grievance: { is: { OR: [{ byMembershipId: { not: null } }, { text: { not: "" } }] } } },
  ],
};
/** The colleges a scope narrows the work to; the nightly sweep names none. */
export type CasesOf = { schoolIds?: string[] };
type Due = { id: string; schoolId: string };
const PAGE = 200;

async function* casesDue(now: Date, years: number, of: CasesOf): AsyncGenerator<Due> {
  for (let after: string | null = null; ; ) {
    const rows: { id: string; schoolId: string; closedAt: Date | null; school: { timezone: string } }[] = await forCaseDesk(() =>
      db.caseFile.findMany({
        // Two days short of the shortest such time: the calendar of each college decides below.
        where: { ...(of.schoolIds ? { schoolId: { in: of.schoolIds } } : {}), ...(after ? { id: { gt: after } } : {}), closedAt: { lt: new Date(now.getTime() - (years * 365 - 2) * 86_400_000) }, ...NOT_EMPTIED },
        orderBy: { id: "asc" },
        take: PAGE,
        select: { id: true, schoolId: true, closedAt: true, school: { select: { timezone: true } } },
      }),
    );
    for (const r of rows) if (r.closedAt && keptUntil(r.closedAt, years, r.school.timezone) < todayKey(r.school.timezone, now)) yield { id: r.id, schoolId: r.schoolId };
    if (rows.length < PAGE) return;
    after = rows[rows.length - 1]!.id;
  }
}

/* ------------------------------------------------------ the emptying */

const CASE = {
  id: true, kind: true, reference: true, receivedAt: true, closedAt: true, holdCode: true,
  school: { select: { timezone: true } },
  grievance: { select: { id: true, text: true, fileId: true, byMembershipId: true } },
  parties: { select: { id: true, part: true, member: { select: { role: true, status: true, leftAt: true } } } },
  steps: { select: { id: true, code: true, fileId: true, membersJson: true, createdAt: true, struckAt: true } },
  orders: { select: { id: true, actionCode: true, state: true, partyId: true } },
} as const;
const load = (tx: Pick<Tx, "caseFile">, of: Due) => tx.caseFile.findFirst({ where: { id: of.id, schoolId: of.schoolId }, select: CASE });
type File = NonNullable<Awaited<ReturnType<typeof load>>>;

/**
 * A punishment for ragging, with whose it is, stays until its student has left the college: the leaving certificate says
 * whether there was one. Of a name typed without an account nobody can say when they leave, and it goes with the rest.
 */
function ordersThatWait(f: File, now: Date): Set<string> {
  const here = new Set(f.parties.flatMap((p) => (p.part === "COMPLAINED_OF" && p.member?.role === "STUDENT" && ["ACTIVE", "SUSPENDED"].includes(p.member.status) && !(p.member.leftAt && p.member.leftAt <= now) ? [p.id] : [])));
  return new Set(f.kind === "RAGGING" ? f.orders.flatMap((o) => (o.state === "APPROVED" && !isRelief(o.actionCode) && o.partyId && here.has(o.partyId) ? [o.id] : [])) : []);
}

/** What becomes of a case tonight: not due (any more), kept by whoever asks for it, or emptied, down to the orders that wait for their student. */
function judge(f: File | null, years: number, now: Date): { goes: boolean; holds: CaseHold[]; wait: Set<string> } {
  const no = { goes: false, holds: [], wait: new Set<string>() };
  if (!f?.closedAt || keptUntil(f.closedAt, years, f.school.timezone) >= todayKey(f.school.timezone, now)) return no;
  const holds = holdsOn(f, f.steps);
  if (holds.length > 0) return { ...no, holds };
  const wait = ordersThatWait(f, now);
  const g = f.grievance;
  // With an order that waits, its words have gone already, and whoever opened it since is still written down beside it.
  const again = wait.size > 0 && f.parties.length === peopleOf(f, wait).size && f.steps.every((s) => ENDED.includes(s.code)) && !(g && (g.text || g.byMembershipId));
  return { goes: !again, holds, wait };
}
const peopleOf = (f: File, orders: ReadonlySet<string>) => new Set(f.orders.flatMap((o) => (orders.has(o.id) ? [o.partyId!] : [])));

/** What was removed, by kind of record; `held` and `waiting` are cases past their time that something still keeps. */
export type CasePurge = { cases: number; people: number; steps: number; orders: number; openings: number; papers: number; logRows: number; waiting: number; failed: number; held: Partial<Record<CaseHold, number>> };
type Taken = Pick<CasePurge, "people" | "steps" | "orders" | "openings" | "papers" | "logRows">;

/** One case, held from its first read to its last write: an appeal that opens it again, or a hold put on it, comes before all of it or finds nothing left. */
async function emptyCase(tx: Tx, of: Due, years: number, now: Date): Promise<{ taken: Taken | null; holds: CaseHold[]; waits: boolean }> {
  await lockCase(tx, { schoolId: of.schoolId, caseId: of.id });
  const f = await load(tx, of);
  const { goes, holds, wait } = judge(f, years, now);
  if (!f || !goes) return { taken: null, holds, waits: wait.size > 0 };
  const g = f.grievance;
  const people = peopleOf(f, wait);
  const caseId = f.id;

  const stepFiles = [...new Set(f.steps.map((s) => s.fileId).filter((x): x is string => !!x))];
  const ended = f.steps.filter((s) => ENDED.includes(s.code) && !s.struckAt).map((s) => s.id);
  const stays = f.orders.filter((o) => o.state === "APPROVED" && !wait.has(o.id)).map((o) => o.id);

  const openings = await tx.caseRead.deleteMany({ where: { caseId } });
  if ((await tx.caseRead.count({ where: { caseId } })) > 0) throw new Error("the openings stayed: this is not the owner's connection");
  const steps = await tx.caseStep.deleteMany({ where: { caseId, id: { notIn: ended } } });
  await tx.caseStep.updateMany({ where: { caseId }, data: { partyId: null, note: "", fileId: null, membersJson: "[]", byUserId: null } });
  const orders = await tx.caseOrder.deleteMany({ where: { caseId, id: { notIn: [...stays, ...wait] } } });
  // Its action and that it was approved: enough for the figures.
  await tx.caseOrder.updateMany({ where: { caseId, id: { in: stays } }, data: { partyId: null, fromOn: null, toOn: null, reasons: "", note: "", proposedByUserId: null, proposedAt: f.receivedAt, decidedByUserId: null, decidedAt: null, inNameOf: null } });
  const parties = await tx.caseParty.deleteMany({ where: { caseId, id: { notIn: [...people] } } });
  await tx.caseFile.update({ where: { id: caseId }, data: { charge: "", lateReason: "", incidentOn: null, incidentId: null, createdByUserId: null }, select: { id: true } });
  if (g) await tx.grievance.update({ where: { id: g.id }, data: { text: "", response: "", ombudspersonNote: "", fileId: null, byMembershipId: null, decidedByUserId: null }, select: { id: true } });
  const log = await tx.auditLog.deleteMany({ where: { schoolId: of.schoolId, OR: [{ targetType: "CaseFile", targetId: f.reference }, ...(g ? [{ targetType: "Grievance", targetId: g.id }] : [])] } });

  // The papers last, and inside the transaction: should the store fail, the case stays whole and the next night tries again.
  const still = new Set((await tx.caseStep.findMany({ where: { fileId: { in: stepFiles } }, select: { fileId: true } })).map((s) => s.fileId));
  const papers = stepFiles.filter((id) => !still.has(id));
  if (g?.fileId && (await attachmentGoes(tx, of.schoolId, g.fileId))) papers.push(g.fileId);
  await tx.uploadTicket.deleteMany({ where: { fileId: { in: papers } } });
  for (const id of papers) await deleteStoredFile(id);
  return { taken: { people: parties.count, steps: steps.count, orders: orders.count, openings: openings.count, papers: papers.length, logRows: log.count }, holds, waits: wait.size > 0 };
}
/** A complaint could name a paper that the college held already: that one is the college's and stays; so does one that another complaint still names. */
async function attachmentGoes(tx: Tx, schoolId: string, fileId: string): Promise<boolean> {
  if (await tx.grievance.findFirst({ where: { fileId }, select: { id: true } })) return false;
  const stored = await tx.iqacFile.findFirst({ where: { fileId }, select: { purpose: true } });
  if (stored?.purpose !== "GRIEVANCE") return false;
  await tx.iqacFile.deleteMany({ where: { schoolId, fileId } });
  return true;
}

/**
 * How many cases tonight's sweep would empty; one that a hold or an order keeps is none of them. The operator's page asks
 * it on the application's connection, which reads a case only as its college: asked of all at once it would answer none.
 */
export async function oldCases(now: Date, years: number, of: CasesOf = {}): Promise<number> {
  const colleges = of.schoolIds ?? (await db.school.findMany({ where: { kind: { in: [...COLLEGE_KINDS] } }, select: { id: true } })).map((s) => s.id);
  let n = 0;
  for (const schoolId of colleges)
    await forSchool(schoolId, async () => {
      for await (const c of casesDue(now, years, { schoolIds: [schoolId] })) if (judge(await forCaseDesk(() => load(db, c)), years, now).goes) n += 1;
    });
  return n;
}

/** Empties every case whose time has passed, each by itself: one that cannot be keeps no other. A second run finds nothing. */
export async function emptyOldCases(now: Date, years: number, of: CasesOf = {}): Promise<CasePurge> {
  const out: CasePurge = { cases: 0, people: 0, steps: 0, orders: 0, openings: 0, papers: 0, logRows: 0, waiting: 0, failed: 0, held: {} };
  for await (const c of casesDue(now, years, of)) {
    try {
      const { taken, holds, waits } = await forSchool(c.schoolId, () => forCaseDesk(() => db.$tenantTransaction((tx) => emptyCase(tx as Tx, c, years, now), { timeout: 60_000 })));
      for (const h of holds) out.held[h] = (out.held[h] ?? 0) + 1;
      if (waits) out.waiting += 1;
      if (!taken) continue;
      out.cases += 1;
      for (const k of Object.keys(taken) as (keyof Taken)[]) out[k] += taken[k];
    } catch (error) {
      out.failed += 1;
      console.error("[retention:sweep] a case was not emptied", { error: error instanceof Error ? error.name : "unknown" });
    }
  }
  return out;
}

/* ------------------------------------------- a case of unfair means */

/**
 * The words of an unfair-means case (lib/exam-unfair.ts) go so many years after its last decision, by the same setting:
 * the report, the steps with their papers, and its lines in the college's log. Its number, its offence and its decision
 * stay, as the results stand on them; an empty report says that it was emptied. One that somebody asks to be kept, or
 * whose appeal has no answer yet, stays whole, and so does one never decided.
 */
const UNFAIR = { id: true, sessionId: true, note: true, decidedAt: true, holdCode: true, squadVisitId: true, steps: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { kind: true, fileId: true, struckAt: true } } } as const satisfies Prisma.MalpracticeSelect;
type UnfairRow = Prisma.MalpracticeGetPayload<{ select: typeof UNFAIR }>;
const unfairGoes = (m: UnfairRow, years: number, timeZone: string, now: Date): boolean =>
  !!m.decidedAt && m.note !== "" && !m.holdCode && keptUntil(m.decidedAt, years, timeZone) < todayKey(timeZone, now) && m.steps.filter((s) => !s.struckAt && ["APPEAL", "APPEAL_DECISION"].includes(s.kind)).at(-1)?.kind !== "APPEAL";

/** Each college's cases that go tonight, read as that college. */
async function unfairDue(now: Date, years: number, of: CasesOf): Promise<{ schoolId: string; timeZone: string; ids: string[] }[]> {
  const colleges = await db.school.findMany({ where: of.schoolIds ? { id: { in: of.schoolIds } } : { kind: { in: [...COLLEGE_KINDS] } }, select: { id: true, timezone: true } });
  const out: { schoolId: string; timeZone: string; ids: string[] }[] = [];
  for (const c of colleges) {
    const rows = await forSchool(c.id, () => db.malpractice.findMany({ where: { schoolId: c.id, note: { not: "" }, holdCode: null, decidedAt: { lt: new Date(now.getTime() - (years * 365 - 2) * 86_400_000) } }, select: UNFAIR }));
    const ids = rows.filter((m) => unfairGoes(m, years, c.timezone, now)).map((m) => m.id);
    if (ids.length > 0) out.push({ schoolId: c.id, timeZone: c.timezone, ids });
  }
  return out;
}
export const oldUnfairCases = async (now: Date, years: number, of: CasesOf = {}): Promise<number> => (await unfairDue(now, years, of)).reduce((n, c) => n + c.ids.length, 0);

async function emptyUnfair(tx: Tx, c: { schoolId: string; timeZone: string; id: string }, years: number, now: Date): Promise<Omit<UnfairPurge, "cases" | "failed"> | null> {
  const at = await tx.malpractice.findFirst({ where: { id: c.id, schoolId: c.schoolId }, select: { sessionId: true } });
  if (!at) return null;
  // As every write of a case holds it: a hold or an appeal comes before all of this, or finds nothing left.
  await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${at.sessionId} FOR UPDATE`;
  const m = await tx.malpractice.findFirst({ where: { id: c.id, schoolId: c.schoolId }, select: UNFAIR });
  if (!m || !unfairGoes(m, years, c.timeZone, now)) return null;
  const papers = [...new Set(m.steps.flatMap((s) => (s.fileId ? [s.fileId] : [])))];
  const steps = await tx.malpracticeStep.deleteMany({ where: { schoolId: c.schoolId, malpracticeId: m.id } });
  await tx.malpractice.update({ where: { id: m.id }, data: { note: "", decisionNote: null }, select: { id: true } });
  // The squad's own note is the same report: it goes with the last case that was opened from the visit.
  if (m.squadVisitId && (await tx.malpractice.count({ where: { squadVisitId: m.squadVisitId, note: { not: "" } } })) === 0) await tx.examSquadVisit.updateMany({ where: { id: m.squadVisitId, schoolId: c.schoolId }, data: { note: "" } });
  const log = await tx.auditLog.deleteMany({ where: { schoolId: c.schoolId, targetType: "Malpractice", targetId: m.id } });
  // The papers last, and inside the transaction: should the store fail, the case stays whole and the next night tries again.
  await tx.uploadTicket.deleteMany({ where: { fileId: { in: papers } } });
  for (const id of papers) await deleteStoredFile(id);
  return { steps: steps.count, papers: papers.length, logRows: log.count };
}

export type UnfairPurge = { cases: number; steps: number; papers: number; logRows: number; failed: number };
/** Empties every unfair-means case whose time has passed, each by itself. A second run finds nothing. */
export async function emptyOldUnfairCases(now: Date, years: number, of: CasesOf = {}): Promise<UnfairPurge> {
  const out: UnfairPurge = { cases: 0, steps: 0, papers: 0, logRows: 0, failed: 0 };
  for (const c of await unfairDue(now, years, of))
    for (const id of c.ids) {
      try {
        const taken = await forSchool(c.schoolId, () => db.$tenantTransaction((tx) => emptyUnfair(tx as Tx, { ...c, id }, years, now), { timeout: 60_000 }));
        if (!taken) continue;
        out.cases += 1;
        for (const k of ["steps", "papers", "logRows"] as const) out[k] += taken[k];
      } catch (error) {
        out.failed += 1;
        console.error("[retention:sweep] an unfair-means case was not emptied", { error: error instanceof Error ? error.name : "unknown" });
      }
    }
  return out;
}
