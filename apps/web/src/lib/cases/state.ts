import "server-only";
import { CASE_COMMITTEE, caseDays, complaintState, FINDINGS_WITHOUT_ORDER, isRelief, type CaseDay, type CaseDayCode, type CaseFinding, type CaseForDays, type CaseHold, type CaseKind, type CaseStepCode, type OrderForState, type StepForDays } from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import { audit } from "../audit";
import { randomCode } from "../codes";
import type { db } from "../db";
import { CONFIDENTIAL_COMPLAINTS } from "../iqac-confidential";
import { readJsonArray } from "../json";
import { RuleRefusal } from "../rule-refusal";
import { AccessError } from "../tenancy";

/**
 * THE ONE WRITER OF A CASE'S STEPS and of its complaint's state (24 Dec 2026). Each is called inside `forCaseDesk` and
 * the caller's own `$tenantTransaction`, whose `tx` it is given, so that a step and what follows from it stand or fall
 * together; outside the case desk the case is not found. Who may write a step is the caller's question, asked of
 * `caseAccess` before the transaction opens.
 */
type Tx = typeof db;
/** What an appeal's step says beside its words: whether it went to the college's own authority or to a court or tribunal, and of its result whether the decision stands. Kept where a hearing keeps who sat. */
const STEP_MARKS = { APPEAL: ["COLLEGE", "TRIBUNAL"], APPEAL_RESULT: ["STANDS", "FALLS"] } as const;
export type StepMark = (typeof STEP_MARKS)[keyof typeof STEP_MARKS][number];
export const markOf = (s: { code: string; membersJson: string }): StepMark | null =>
  s.code === "APPEAL" || s.code === "APPEAL_RESULT" ? ((STEP_MARKS[s.code] as readonly StepMark[]).find((m) => m === readJsonArray<string>(s.membersJson)[0]) ?? null) : null;
/** The steps as caseDays asks for them: an appeal says to whom it went, where somebody did. */
export const forDays = <S extends { code: string; membersJson: string }>(steps: readonly S[]): (S & { tribunal?: boolean })[] => steps.map((s) => (s.code === "APPEAL" && markOf(s) ? { ...s, tribunal: markOf(s) === "TRIBUNAL" } : s));
export type NewStep = { code: CaseStepCode; at: Date; partyId?: string | null; note?: string; /** Taken by takeOwnUpload (fresh-file.ts) in the same transaction. */ fileId?: string | null; /** The CommitteeMember rows of those who sat; for MEMBER_LET_IN, of whoever is let in. */ memberIds?: readonly string[]; /** Of HOLD_PUT and HOLD_LIFTED: whose request it is (holdsOn in purge.ts reads it). */ hold?: CaseHold; /** Of APPEAL and APPEAL_RESULT (markOf reads it). */ mark?: StepMark; byUserId: string | null };

const noCase = () => new AccessError("access.entryNotFound", "NOT_FOUND");

/**
 * What a decided case no longer asks for, by the one rule of complaintState: a finding that wants no order, or a penalty
 * approved, may stand with no step of its own. The report, the police report and the days of an appeal still count.
 */
const OVER_ONCE_DECIDED: readonly CaseDayCode[] = ["COPY", "INQUIRY", "COLLEGE"];
/** The legal days of a case as a person is told of them, on a page and by a reminder: caseDays, less what a decided case can miss no more. */
export function daysTold(c: CaseForDays & { findingCode: string | null }, steps: readonly StepForDays[], orders: readonly OrderForState[], timeZone: string): CaseDay[] {
  const decided = complaintState(steps, orders, c.findingCode) === "RESOLVED";
  return caseDays(c, steps, timeZone).filter((d) => d.doneOn !== null || !(decided && OVER_ONCE_DECIDED.includes(d.code)));
}

/** Held until the caller's transaction ends: of two people writing to one case at once, the second reads what the first wrote before it works out the state. A caller that judges a step by the ones already there takes it first, and reads them after. */
export async function lockCase(tx: Tx, of: { schoolId: string; caseId: string }) {
  await tx.$queryRaw`SELECT "id" FROM "CaseFile" WHERE "id" = ${of.caseId} AND "schoolId" = ${of.schoolId} FOR UPDATE`;
  const f = await tx.caseFile.findFirst({ where: { id: of.caseId, schoolId: of.schoolId }, select: { id: true, kind: true, grievanceId: true, findingCode: true, closedAt: true } });
  if (!f) throw noCase();
  return f;
}

/**
 * A new case with its random reference, and the one line the college's log has of it: the reference and no person, not
 * even whoever opened it, nor their address. Who did what stands in the steps, and the Safety Centre leaves the line out.
 */
export async function newCase(tx: Tx, data: Omit<Prisma.CaseFileUncheckedCreateInput, "id" | "reference">): Promise<{ id: string; reference: string; kind: string }> {
  let reference = randomCode(8);
  while (await tx.caseFile.findFirst({ where: { schoolId: data.schoolId, reference }, select: { id: true } })) reference = randomCode(8);
  const made = await tx.caseFile.create({ data: { ...data, reference }, select: { id: true, reference: true, kind: true } });
  await audit({ schoolId: data.schoolId, actorUserId: null, action: "case.open", targetType: "CaseFile", targetId: reference, withoutAddress: true }, tx);
  return made;
}

/**
 * The case of a harassment or ragging complaint: the one it has, or a new one with a random reference. A new one is what
 * the update of 24 December 2026 made of every complaint that stood then: one already decided is closed, its finding not
 * recorded, and nobody has yet said whom it is about.
 */
export async function caseOf(tx: Tx, of: { schoolId: string; grievanceId: string }): Promise<{ id: string; reference: string; kind: string }> {
  // The case it has is answered without a lock: whoever writes a step holds the case and then the complaint, and a caller who held them the other way round would stop them both.
  const existing = await tx.caseFile.findFirst({ where: { grievanceId: of.grievanceId, schoolId: of.schoolId }, select: { id: true, reference: true, kind: true } });
  if (existing) return existing;
  await tx.$queryRaw`SELECT "id" FROM "Grievance" WHERE "id" = ${of.grievanceId} AND "schoolId" = ${of.schoolId} FOR UPDATE`;
  const g = await tx.grievance.findFirst({ where: { id: of.grievanceId, schoolId: of.schoolId }, select: { id: true, kind: true, filedAt: true, status: true, resolvedAt: true, updatedAt: true, byMembershipId: true, caseFile: { select: { id: true, reference: true, kind: true } } } });
  if (!g || !CONFIDENTIAL_COMPLAINTS.has(g.kind)) throw noCase();
  if (g.caseFile) return g.caseFile;
  const decided = g.status === "RESOLVED" || (g.status === "ESCALATED" && g.resolvedAt !== null);
  return newCase(tx, {
    schoolId: of.schoolId,
    kind: g.kind,
    grievanceId: g.id,
    receivedAt: g.filedAt,
    receivedHow: g.byMembershipId ? "APP" : "PAPER",
    ...(decided ? { findingCode: "NOT_RECORDED", closedAt: g.resolvedAt ?? g.updatedAt } : {}),
    ...(g.byMembershipId ? { parties: { create: { schoolId: of.schoolId, part: "COMPLAINANT", membershipId: g.byMembershipId } } } : {}),
  });
}

/** A step, written once and never changed; the complaint's state follows from it (settleComplaint). */
export async function writeStep(tx: Tx, of: { schoolId: string; caseId: string }, step: NewStep): Promise<{ id: string }> {
  const f = await lockCase(tx, of);
  const memberIds = [...new Set(step.memberIds ?? [])];
  // A person or a member of another case or committee is refused here, whatever the caller checked: a step that named one would open this case by another's papers.
  if (step.partyId && !(await tx.caseParty.findFirst({ where: { id: step.partyId, caseId: f.id }, select: { id: true } }))) throw noCase();
  if (memberIds.length > 0 && (await tx.committeeMember.count({ where: { id: { in: memberIds }, schoolId: of.schoolId, committee: { kind: CASE_COMMITTEE[f.kind as CaseKind] ?? "" } } })) !== memberIds.length) throw noCase();
  const made = await tx.caseStep.create({
    data: { schoolId: of.schoolId, caseId: f.id, code: step.code, at: step.at, partyId: step.partyId ?? null, note: step.note ?? "", fileId: step.fileId ?? null, membersJson: JSON.stringify(step.hold ? [step.hold] : step.mark ? [step.mark] : memberIds), byUserId: step.byUserId },
    select: { id: true },
  });
  await settleComplaint(tx, of);
  return made;
}

/** A wrong step struck out, with the reason: it stays readable and counts for nothing. Struck twice, the first time and its reason stand. */
export async function strikeStep(tx: Tx, of: { schoolId: string; caseId: string; stepId: string }, by: { userId: string; reason: string }): Promise<void> {
  const reason = by.reason.trim();
  if (!reason) throw new RuleRefusal("refusal.required", 422, undefined, "reason");
  const f = await lockCase(tx, of);
  const struck = await tx.caseStep.updateMany({ where: { id: of.stepId, caseId: f.id, struckAt: null }, data: { struckAt: new Date(), struckByUserId: by.userId, struckReason: reason } });
  if (struck.count === 0) {
    if (await tx.caseStep.findFirst({ where: { id: of.stepId, caseId: f.id }, select: { id: true } })) return;
    throw noCase();
  }
  await settleComplaint(tx, of);
}

/**
 * The complaint's state as complaintState (contracts) reads it off the case. It alone writes Grievance.status of the two
 * kinds; a case with no step yet keeps the state its complaint had before the case desk. The days of the state are
 * written with it, from the steps and orders themselves: `resolvedAt` is the day of the first decision and an appeal does
 * not move it, as the counts of what was settled in time read it. A case that is no longer resolved is open again; nobody
 * closes one here, because its appeal is still running on the day it is resolved (closing.ts does). Of a matter of
 * discipline, which has no complaint, only that last line holds.
 */
export async function settleComplaint(tx: Tx, of: { schoolId: string; caseId: string }): Promise<void> {
  const f = await lockCase(tx, of);
  const [steps, orders] = await Promise.all([
    tx.caseStep.findMany({ where: { caseId: f.id }, orderBy: [{ at: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { code: true, at: true, struckAt: true, partyId: true } }),
    tx.caseOrder.findMany({ where: { caseId: f.id }, select: { actionCode: true, state: true, decidedAt: true } }),
  ]);
  const found = f.findingCode && f.findingCode !== "NOT_RECORDED" ? f.findingCode : null;
  if (steps.length === 0 && orders.length === 0 && !found) return;

  const status = complaintState(steps, orders, f.findingCode);
  if (status !== "RESOLVED" && f.closedAt) await tx.caseFile.update({ where: { id: f.id }, data: { closedAt: null } });
  if (!f.grievanceId) return;
  const before = await tx.grievance.findFirst({ where: { id: f.grievanceId, schoolId: of.schoolId }, select: { acknowledgedAt: true, resolvedAt: true, escalatedAt: true } });
  if (!before) return;

  const standing = steps.filter((s) => !s.struckAt);
  const first = (...codes: CaseStepCode[]) => standing.find((s) => (codes as string[]).includes(s.code))?.at ?? null;
  const begun = standing.find((s) => complaintState([s], []) === "ACKNOWLEDGED")?.at ?? null;
  const appealed = first("APPEAL");
  const decidedBeforeAppeal = complaintState(steps.filter((s) => s.code !== "APPEAL" && s.code !== "APPEAL_RESULT"), orders, f.findingCode) === "RESOLVED";
  // The last of the orders made before any appeal; a finding that asks for none decides on the day the inquiry ended.
  const orderDays = [...standing.filter((s) => s.code === "ORDER").map((s) => s.at), ...orders.flatMap((o) => (o.state === "APPROVED" && !isRelief(o.actionCode) && o.decidedAt ? [o.decidedAt] : []))].sort((a, b) => a.getTime() - b.getTime());
  const byOrder = orderDays.filter((d) => !appealed || d <= appealed).at(-1) ?? orderDays[0] ?? null;
  const byFinding = found && FINDINGS_WITHOUT_ORDER.includes(found as CaseFinding) ? (first("INQUIRY_ENDED") ?? first("REPORT")) : null;
  const now = new Date();
  await tx.grievance.update({
    where: { id: f.grievanceId },
    data: {
      status,
      acknowledgedAt: status === "OPEN" ? null : (begun ?? before.acknowledgedAt),
      resolvedAt: decidedBeforeAppeal || status === "RESOLVED" ? (byOrder ?? byFinding ?? before.resolvedAt ?? first("APPEAL_RESULT") ?? now) : null,
      // An appeal of before the case desk has no step, and keeps its day.
      escalatedAt: steps.some((s) => s.code === "APPEAL") ? appealed : before.escalatedAt,
    },
  });
}
