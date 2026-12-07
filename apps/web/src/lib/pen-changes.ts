import "server-only";
import type { PenChangeRequestView, PenChangeStatus } from "@edulink/contracts";
import { db } from "./db";
import { pastItsTimeLimit } from "./db-transaction-options";
import { AccessError } from "./tenancy";
import { RuleRefusal } from "./rule-refusal";
import { audit, type AuditTx } from "./audit";
import { EVERY_GUARDIAN, notify, notifyGuardians } from "./notify";
import { assignPen, normalisePen } from "./pen";
import { forSchool } from "./tenant-context";
import { notCheckedRefusal } from "./unchecked-school";
import type { ActiveContext } from "./session";

/**
 * Correcting a PEN once it is on the account.
 *
 * The first entry is the admin's alone. After that the number is the child's
 * identity on every transfer certificate, so a change is a decision three
 * people make: the admin proposes the new number with a reason, the head
 * approves or rejects, a guardian approves or rejects, and only when both
 * have approved does the number change — the record mirrors it, the audit
 * log carries the action and never the numbers, and everyone is told. Either
 * refusal settles it. One pending proposal per pupil; the same proposal
 * again is the same ask. A pupil with no active guardian has the head's word
 * alone, and the request says so.
 *
 * A decision and the change it makes are one transaction, and a correction is
 * applied only where the account still holds the number it corrects. Where the
 * account's PEN has changed since the ask was made, a yes closes the ask
 * instead (WITHDRAWN, logged as `pen.stale`), and the office and the family
 * are told, as when an ask is settled.
 */

const INCLUDE = { student: { select: { userId: true, leftAt: true, user: { select: { name: true, preferredName: true } }, enrollments: { where: { status: "ACTIVE" }, select: { class: { select: { name: true } } }, take: 1 } } } } as const;
type Row = { id: string; schoolId: string; studentMembershipId: string; fromPen: string | null; toPen: string | null; reason: string; status: string; requestedByUserId: string; principalDecidedAt: Date | null; principalUserId: string | null; principalApproved: boolean | null; guardianDecidedAt: Date | null; guardianUserId: string | null; guardianApproved: boolean | null; guardianWaived: boolean; decisionReason: string | null; createdAt: Date; appliedAt: Date | null; student: { userId: string; leftAt: Date | null; user: { name: string; preferredName: string | null }; enrollments: { class: { name: string } }[] } };

async function names(ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (wanted.length === 0) return new Map();
  const users = await db.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, preferredName: true } });
  return new Map(users.map((u) => [u.id, u.preferredName ?? u.name]));
}

async function isGuardianOf(userId: string, studentMembershipId: string): Promise<boolean> {
  return Boolean(await db.guardianship.findFirst({ where: { parentUserId: userId, studentMembershipId, status: "ACTIVE" }, select: { id: true } }));
}

async function view(ctx: ActiveContext, rows: Row[]): Promise<PenChangeRequestView[]> {
  const who = await names(rows.flatMap((r) => [r.requestedByUserId, r.principalUserId, r.guardianUserId]));
  const out: PenChangeRequestView[] = [];
  for (const r of rows) {
    const pending = r.status === "PENDING";
    const head = ctx.role === "PRINCIPAL" && ctx.schoolId === r.schoolId;
    const guardian = ctx.role === "PARENT" && (await isGuardianOf(ctx.user.id, r.studentMembershipId));
    const admin = ctx.role === "ADMIN" && ctx.schoolId === r.schoolId;
    out.push({
      id: r.id,
      studentMembershipId: r.studentMembershipId,
      studentName: r.student.user.preferredName ?? r.student.user.name,
      className: r.student.enrollments[0]?.class.name ?? null,
      fromPen: r.fromPen,
      toPen: r.toPen,
      reason: r.reason,
      status: r.status as PenChangeStatus,
      requestedByName: who.get(r.requestedByUserId) ?? "",
      principal: { decided: r.principalDecidedAt !== null, approved: r.principalApproved, by: r.principalUserId ? (who.get(r.principalUserId) ?? null) : null },
      guardian: { decided: r.guardianDecidedAt !== null, approved: r.guardianApproved, by: r.guardianUserId ? (who.get(r.guardianUserId) ?? null) : null, waived: r.guardianWaived },
      decisionReason: r.decisionReason,
      can: { decide: pending && r.requestedByUserId !== ctx.user.id && ((head && r.principalDecidedAt === null) || (guardian && !r.guardianWaived && r.guardianDecidedAt === null)), withdraw: pending && admin },
      createdAt: r.createdAt.toISOString(),
      appliedAt: r.appliedAt?.toISOString() ?? null,
    });
  }
  return out;
}

/**
 * A write that waits on the ask's row, which a decision on the ask holds while it works. One that ran past its
 * transaction's time limit wrote nothing, and is answered with the sentence to try again: a refusal, not a fault.
 */
async function orTryAgain<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (pastItsTimeLimit(error)) throw new RuleRefusal("common.tryAgain", 409);
    throw error;
  }
}

/** The pending proposal on a pupil, for the record view. */
export async function pendingPenChange(ctx: ActiveContext, studentMembershipId: string): Promise<PenChangeRequestView | null> {
  const row = await db.penChangeRequest.findFirst({ where: { studentMembershipId, status: "PENDING" }, include: INCLUDE });
  return row ? (await view(ctx, [row]))[0]! : null;
}

/** The admin proposes. The same number proposed while one is pending is the same ask; a different one replaces it. */
export async function proposePenChange(ctx: ActiveContext, studentMembershipId: string, input: { toPen: string | null; reason: string }): Promise<PenChangeRequestView> {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) throw new AccessError("pupilRecord.penOnlyAdmin");
  // leftAt null (TA-204): the number is on the shared account, and a pupil who has left is the new school's to correct.
  const pupil = await db.membership.findFirst({ where: { id: studentMembershipId, schoolId: ctx.schoolId, role: "STUDENT", leftAt: null }, select: { id: true, userId: true, user: { select: { penNumber: true } } } });
  if (!pupil) throw new AccessError("access.notYourPupil", "NOT_FOUND");
  // A refused value is a 422 naming `toPen`, a state in the way a 409 (TA-602); the role above stays a 403.
  const toPen = normalisePen(input.toPen, "toPen");
  // What is judged of the number the account holds: that there is one, that the ask is for another, and that no other
  // account holds the one asked for. Answered with the number judged.
  const judged = async (onAccount: string | null): Promise<string> => {
    if (!onAccount) throw new RuleRefusal("pupilRecord.penChangeNotNeeded", 409, undefined, "toPen");
    if (toPen === onAccount) throw new RuleRefusal("pupilRecord.penChangeSame", 422, undefined, "toPen");
    if (toPen) {
      const other = await db.user.findUnique({ where: { penNumber: toPen }, select: { id: true } });
      if (other && other.id !== pupil.userId) throw new RuleRefusal("pupilRecord.penTaken", 409, undefined, "toPen");
    }
    return onAccount;
  };
  // A school the operator has not checked does not ask for a PEN already on a pupil's account to be changed or removed,
  // for any pupil, until the check (decision 0013, rule 1): refused in that sentence before the number asked for is read
  // against the accounts, before an open ask is read and before anything is written; an ask already open is left as it
  // stands, and waits for the check.
  if (pupil.user.penNumber && toPen !== pupil.user.penNumber) {
    const unchecked = await notCheckedRefusal(ctx.schoolId);
    if (unchecked) throw new RuleRefusal(unchecked, 409, undefined, "toPen");
  }
  let fromPen = await judged(pupil.user.penNumber);
  const open = await db.penChangeRequest.findFirst({ where: { studentMembershipId, status: "PENDING" }, include: INCLUDE });
  // The same ask is the same number from the number the account holds now: an open ask whose account's PEN has changed
  // since it was made is replaced, as an ask for a different number is.
  if (open && open.toPen === toPen && open.fromPen === fromPen) return (await view(ctx, [open]))[0]!;
  // Replaced only while it is still pending: an ask applied or settled meanwhile keeps its standing.
  const replaced = open ? (await orTryAgain(() => db.penChangeRequest.updateMany({ where: { id: open.id, status: "PENDING" }, data: { status: "WITHDRAWN", decisionReason: null } }))).count === 1 : false;
  // Where the open ask was applied or settled while its replacement waited, the account's number is read again and
  // judged again, so that the new ask starts from the number the account holds now.
  if (open && !replaced) fromPen = await judged((await db.user.findUniqueOrThrow({ where: { id: pupil.userId }, select: { penNumber: true } })).penNumber);
  const hasGuardian = Boolean(await db.guardianship.findFirst({ where: { studentMembershipId, status: "ACTIVE" }, select: { id: true } }));
  const created = await db.penChangeRequest.create({ data: { schoolId: ctx.schoolId, studentMembershipId, fromPen, toPen, reason: input.reason.trim(), requestedByUserId: ctx.user.id, guardianWaived: !hasGuardian }, include: INCLUDE });
  await audit({ schoolId: ctx.schoolId, actorUserId: ctx.user.id, action: "pen.propose", targetType: "Membership", targetId: studentMembershipId, meta: { requestId: created.id, removes: toPen === null, guardianWaived: !hasGuardian, replaced: replaced ? open!.id : null } });
  const heads = await db.membership.findMany({ where: { schoolId: ctx.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null }, select: { userId: true } });
  const name = created.student.user.preferredName ?? created.student.user.name;
  await Promise.all(heads.map((h) => notify({ userId: h.userId, schoolId: ctx.schoolId!, kind: "SYSTEM", titleKey: "pupilRecord.notifPenProposed", titleVars: { name }, body: input.reason.trim(), url: `/admin/records/${studentMembershipId}` })));
  if (hasGuardian) await notifyGuardians(studentMembershipId, () => ({ schoolId: ctx.schoolId, kind: "SYSTEM", titleKey: "pupilRecord.notifPenProposed", titleVars: { name }, body: input.reason.trim(), url: `/parent/record?child=${studentMembershipId}` }), EVERY_GUARDIAN); // the guardian's approval is asked for, whoever the pupil is (TA-262)
  return (await view(ctx, [created]))[0]!;
}

/** The head or a guardian decides. Both approvals apply the change; either refusal settles it, where it is not refused. The same decision again changes nothing. */
export async function decidePenChange(ctx: ActiveContext, requestId: string, input: { approve: boolean; reason?: string }): Promise<PenChangeRequestView> {
  const row = await db.penChangeRequest.findFirst({ where: { id: requestId }, include: INCLUDE });
  if (!row) throw new AccessError("pupilRecord.penChangeNotFound", "NOT_FOUND");
  const head = ctx.role === "PRINCIPAL" && ctx.schoolId === row.schoolId;
  // A guardian decides by an ACTIVE link to the pupil, whatever else the person is at the school. A link whose relation is
  // SCHOOL is the school's own stand-in, the class teacher or an admin, and its decision is the school's.
  const link = ctx.role === "PARENT" ? await db.guardianship.findFirst({ where: { parentUserId: ctx.user.id, studentMembershipId: row.studentMembershipId, status: "ACTIVE" }, select: { relation: true } }) : null;
  const guardian = link !== null;
  const standIn = link?.relation === "SCHOOL";
  if (!head && !guardian) throw new AccessError("pupilRecord.penChangeNotFound", "NOT_FOUND");
  // R-7's four eyes (TA-237): an account holding ADMIN and PRINCIPAL (or the admin who is a pupil's stand-in guardian)
  // does not approve the change it proposed; the other approver decides.
  if (row.requestedByUserId === ctx.user.id) throw new AccessError("collegeDesks.refuseOwnAsk");
  if (row.status !== "PENDING") return (await view(ctx, [row]))[0]!;
  const already = head ? row.principalDecidedAt : row.guardianDecidedAt;
  if (already) return (await view(ctx, [row]))[0]!;
  // At the ask's own school, where the operator has not checked it, no change of PEN is decided or applied, for any
  // pupil, until the check (decision 0013, rule 1): the head's yes and no, the school's own stand-in's no, and any yes,
  // a guardian's included, are refused before anything is written; the ask stays pending and waits for the check, and
  // a guardian's no settles it. The mark is read under the ask's school's own binding. Asked before the answer for a
  // pupil who has left, so that such a school is answered in this sentence for any pupil.
  if (head || standIn || input.approve) {
    const unchecked = await notCheckedRefusal(row.schoolId);
    if (unchecked) throw new RuleRefusal(unchecked, 409);
  }
  // A proposal made before the pupil left is not approved after (TA-204): the approval would write the shared
  // account's PEN for the school the pupil has left. A refusal still settles it; an undone leaving opens it again.
  if (input.approve && row.student.leftAt) throw new RuleRefusal("pupilRecord.penChangePupilLeft", 409);
  // The decision and the change in one transaction, bound to the ask's own school. Ten seconds where Prisma's default is
  // five: the account's row may be held by a joining of two accounts, whose own transaction runs for up to Prisma's
  // default five seconds (account-merge.ts), and a decision waiting behind it is not cut off on its way.
  let outcome: Decided;
  try {
    outcome = await forSchool(row.schoolId, () => db.$tenantTransaction((raw) => decideUnderLock(raw as typeof db, ctx, requestId, input, head, standIn), { timeout: 10_000 }));
  } catch (error) {
    // At the decision a number another account holds names no field: the decision's body carries none. Where another
    // account comes to hold the number while this yes is applied, the unique index refuses the write (P2002) and the
    // transaction is rolled back: the same refusal, and this yes is not saved.
    if ((error instanceof RuleRefusal && error.key === "pupilRecord.penTaken") || isPenNumberClash(error)) throw new RuleRefusal("pupilRecord.penTaken", 409);
    throw error;
  }
  if (outcome.kind === "asItStands") return (await view(ctx, [outcome.row]))[0]!;
  // Closed by another decision while this one waited: this decider is told so too. The office and the family were told
  // by the decision that closed it, and are not told again.
  if (outcome.kind === "closed") throw new RuleRefusal("pupilRecord.penChangeStale", 409);
  const name = row.student.user.preferredName ?? row.student.user.name;
  if (outcome.kind === "stale") {
    // Committed: the ask is closed and logged. The office and the family are told, never with the ask's reason, which
    // may carry a number; a notice that fails is logged with the ask's id and the error's name alone, and does not turn
    // the refusal into a fault.
    try {
      const titleKey = "pupilRecord.notifPenStale";
      const bodyKey = "pupilRecord.notifPenStaleBody";
      await notify({ userId: row.requestedByUserId, schoolId: row.schoolId, kind: "SYSTEM", titleKey, titleVars: { name }, bodyKey, bodyVars: { name }, url: `/admin/records/${row.studentMembershipId}` });
      await notifyGuardians(row.studentMembershipId, () => ({ schoolId: row.schoolId, kind: "SYSTEM", titleKey, titleVars: { name }, bodyKey, bodyVars: { name }, url: `/parent/record?child=${row.studentMembershipId}` }), EVERY_GUARDIAN);
    } catch (error) {
      console.error("[pen-changes] a closed correction's notices were not all sent", { requestId, error: error instanceof Error ? error.name : "unknown" });
    }
    throw new RuleRefusal("pupilRecord.penChangeStale", 409);
  }
  const { updated, settled, applied } = outcome;
  if (settled || applied) {
    const titleKey = settled ? "pupilRecord.notifPenRejected" : "pupilRecord.notifPenApplied";
    await notify({ userId: row.requestedByUserId, schoolId: row.schoolId, kind: "SYSTEM", titleKey, titleVars: { name }, body: input.reason?.trim() || row.reason, url: `/admin/records/${row.studentMembershipId}` });
    await notifyGuardians(row.studentMembershipId, () => ({ schoolId: row.schoolId, kind: "SYSTEM", titleKey, titleVars: { name }, url: `/parent/record?child=${row.studentMembershipId}` }), EVERY_GUARDIAN);
  }
  return (await view(ctx, [updated]))[0]!;
}

type Decided = { kind: "asItStands"; row: Row } | { kind: "stale" } | { kind: "closed" } | { kind: "decided"; updated: Row; settled: boolean; applied: boolean };

/** A unique violation on User.penNumber (Prisma's P2002, which names the index's fields in `meta.target`). */
function isPenNumberClash(error: unknown): boolean {
  if (typeof error !== "object" || error === null || (error as { code?: string }).code !== "P2002") return false;
  const target = (error as { meta?: { target?: unknown } }).meta?.target;
  return Array.isArray(target) ? target.includes("penNumber") : typeof target === "string" && target.includes("penNumber");
}

/**
 * The work of one decision, through the transaction's client alone. The ask is locked, then the account's row, whose
 * lock alone puts in order two decisions on asks for one account; what was judged before the transaction is judged
 * again on what is read under the locks. At every yes, the first as well as the last: where the account no longer holds
 * the number the ask corrects (or the ask names none), the ask is closed and the caller is told so; where the account
 * has been joined into another, the yes is refused and nothing is closed; and only then, at the last yes, is the number
 * written, on the condition that the account still holds the number the ask corrects. A no that reaches this work settles
 * the ask as before.
 */
async function decideUnderLock(tx: typeof db, ctx: ActiveContext, requestId: string, input: { approve: boolean; reason?: string }, head: boolean, standIn: boolean): Promise<Decided> {
  await tx.$queryRaw`SELECT id FROM "PenChangeRequest" WHERE id = ${requestId} FOR UPDATE`;
  const row = await tx.penChangeRequest.findFirst({ where: { id: requestId }, include: INCLUDE });
  if (!row) throw new AccessError("pupilRecord.penChangeNotFound", "NOT_FOUND");
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${row.student.userId} FOR UPDATE`;
  const account = await tx.user.findUniqueOrThrow({ where: { id: row.student.userId }, select: { penNumber: true, mergedIntoUserId: true } });
  if (row.status !== "PENDING") {
    // An ask that another decision closed while this one waited, as one whose number the account no longer holds: the
    // closing's own log row says so, and this decider is told that it was closed. Any other ask no longer pending is
    // answered as it stands.
    const closed = row.status === "WITHDRAWN" && (await tx.auditLog.findFirst({ where: { action: "pen.stale", targetType: "PenChangeRequest", targetId: requestId }, select: { id: true } })) !== null;
    return closed ? { kind: "closed" } : { kind: "asItStands", row };
  }
  if (head ? row.principalDecidedAt : row.guardianDecidedAt) return { kind: "asItStands", row };
  if (input.approve && row.student.leftAt) throw new RuleRefusal("pupilRecord.penChangePupilLeft", 409);
  if (!head) {
    const link = await tx.guardianship.findFirst({ where: { parentUserId: ctx.user.id, studentMembershipId: row.studentMembershipId, status: "ACTIVE" }, select: { relation: true } });
    if (!link) throw new AccessError("pupilRecord.penChangeNotFound", "NOT_FOUND");
    // Whose decision this is was judged before the transaction, by the link's relation as it then stood: a family's, or
    // the school's own stand-in's. Read again under the locks, a link whose relation has moved from the one to the other
    // is not decided on: the decision is to be given again, and is judged as what it now is.
    if ((link.relation === "SCHOOL") !== standIn) throw new RuleRefusal("common.tryAgain", 409);
  }
  const as = head ? "principal" : "guardian";
  if (input.approve) {
    if (row.fromPen === null || account.penNumber !== row.fromPen) {
      await tx.penChangeRequest.update({ where: { id: requestId }, data: { status: "WITHDRAWN", decisionReason: null } });
      await audit({ schoolId: row.schoolId, actorUserId: ctx.user.id, action: "pen.stale", targetType: "PenChangeRequest", targetId: requestId, meta: { as, requestId } }, tx as AuditTx);
      return { kind: "stale" };
    }
    if (account.mergedIntoUserId) throw new RuleRefusal("common.tryAgain", 409);
  }
  const now = new Date();
  const data = head
    ? { principalDecidedAt: now, principalUserId: ctx.user.id, principalApproved: input.approve }
    : { guardianDecidedAt: now, guardianUserId: ctx.user.id, guardianApproved: input.approve };
  let updated = await tx.penChangeRequest.update({ where: { id: requestId }, data: { ...data, ...(input.approve ? {} : { status: "REJECTED", decisionReason: input.reason?.trim() || null }) }, include: INCLUDE });
  await audit({ schoolId: row.schoolId, actorUserId: ctx.user.id, action: "pen.decide", targetType: "PenChangeRequest", targetId: requestId, meta: { as, approved: input.approve } }, tx as AuditTx);
  const settled = updated.status === "REJECTED";
  const applied = !settled && updated.principalApproved === true && (updated.guardianWaived || updated.guardianApproved === true);
  if (applied) {
    await assignPen(row.student.userId, updated.toPen, { client: tx, holds: row.fromPen });
    await tx.pupilRecord.updateMany({ where: { studentMembershipId: row.studentMembershipId }, data: { penNumber: updated.toPen } });
    updated = await tx.penChangeRequest.update({ where: { id: requestId }, data: { status: "APPLIED", appliedAt: new Date() }, include: INCLUDE });
    await audit({ schoolId: row.schoolId, actorUserId: ctx.user.id, action: "pen.apply", targetType: "Membership", targetId: row.studentMembershipId, meta: { requestId, removes: updated.toPen === null } }, tx as AuditTx);
  }
  return { kind: "decided", updated, settled, applied };
}

/** The admin takes a pending proposal back. A settled one is answered as it stands. */
export async function withdrawPenChange(ctx: ActiveContext, requestId: string): Promise<PenChangeRequestView> {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) throw new AccessError("pupilRecord.penOnlyAdmin");
  const row = await db.penChangeRequest.findFirst({ where: { id: requestId, schoolId: ctx.schoolId }, include: INCLUDE });
  if (!row) throw new AccessError("pupilRecord.penChangeNotFound", "NOT_FOUND");
  if (row.status !== "PENDING") return (await view(ctx, [row]))[0]!;
  // Written only while the ask is still pending: a withdrawal that waited on a decision applying or settling it answers
  // the ask as it then stands, and writes no log row.
  const { count } = await orTryAgain(() => db.penChangeRequest.updateMany({ where: { id: requestId, status: "PENDING" }, data: { status: "WITHDRAWN" } }));
  const updated = await db.penChangeRequest.findFirstOrThrow({ where: { id: requestId }, include: INCLUDE });
  if (count === 1) await audit({ schoolId: ctx.schoolId, actorUserId: ctx.user.id, action: "pen.withdraw", targetType: "PenChangeRequest", targetId: requestId });
  return (await view(ctx, [updated]))[0]!;
}

/** The office's list, pending first. */
export async function officePenChanges(ctx: ActiveContext, status?: PenChangeStatus): Promise<{ items: PenChangeRequestView[]; pending: number }> {
  if (!ctx.schoolId || (ctx.role !== "ADMIN" && ctx.role !== "PRINCIPAL")) throw new AccessError("access.notAllowed");
  const [rows, pending] = await Promise.all([
    db.penChangeRequest.findMany({ where: { schoolId: ctx.schoolId, ...(status ? { status } : {}) }, orderBy: { createdAt: "desc" }, include: INCLUDE, take: 200 }),
    db.penChangeRequest.count({ where: { schoolId: ctx.schoolId, status: "PENDING" } }),
  ]);
  rows.sort((a, b) => (a.status === "PENDING" ? 0 : 1) - (b.status === "PENDING" ? 0 : 1) || b.createdAt.getTime() - a.createdAt.getTime());
  return { items: await view(ctx, rows), pending };
}

/** A guardian's: the proposals on their children, the ones awaiting their word first. */
export async function familyPenChanges(ctx: ActiveContext): Promise<{ items: PenChangeRequestView[]; pending: number }> {
  if (ctx.role !== "PARENT") throw new AccessError("access.wrongRoleForThisAction");
  const children = (await db.guardianship.findMany({ where: { parentUserId: ctx.user.id, status: "ACTIVE" }, select: { studentMembershipId: true } })).map((g) => g.studentMembershipId);
  if (children.length === 0) return { items: [], pending: 0 };
  const rows = await db.penChangeRequest.findMany({ where: { studentMembershipId: { in: children } }, orderBy: { createdAt: "desc" }, include: INCLUDE, take: 100 });
  rows.sort((a, b) => (a.status === "PENDING" ? 0 : 1) - (b.status === "PENDING" ? 0 : 1) || b.createdAt.getTime() - a.createdAt.getTime());
  return { items: await view(ctx, rows), pending: rows.filter((r) => r.status === "PENDING" && r.guardianDecidedAt === null && !r.guardianWaived).length };
}
