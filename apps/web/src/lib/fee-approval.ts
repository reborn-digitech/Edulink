import "server-only";
import { createHash } from "node:crypto";
import { formatPaise } from "@edulink/i18n";
import { db } from "./db";
import { AccessError, RuleRefusal } from "./access-error";
import { audit } from "./audit";
import { notify } from "./notify";
import { isDateKey, todayKey } from "./dates";
import { collegeDesk, MONEY_WRITE, officeUserIds } from "./college-office";
import type { TranslationKey } from "./i18n/dictionary";
import type { ActiveContext } from "./session";

/**
 * A COLLEGE'S FEE HELD TO THE AMOUNT ITS AUTHORITY APPROVED (MONEY-16, 24 December 2026).
 *
 * The order allows an amount for a year of tuition and development. Hostel, mess, transport, deposits, the university's
 * own fees and every other head stand outside the comparison (COMPARED below is the one place that says so). A structure
 * above the order is saved and not published: no student is put on it until the principal has written a reason, the
 * office has lowered it, or the order's amount has been corrected. An order with no amount typed only warns.
 *
 * A published structure is frozen, so an excess found afterwards (the order typed or corrected later) leaves it
 * published and is shown to the principal.
 */
const COMPARED: readonly string[] = ["TUITION", "DEVELOPMENT"];

export const APPROVAL_SELECT = {
  id: true,
  name: true,
  programmeId: true,
  approvalRef: true,
  approvedPaise: true,
  approvedOn: true,
  approvedToSession: true,
  excessReason: true,
  publishedAt: true,
  archivedAt: true,
  year: { select: { startDate: true } },
  instalments: { select: { lines: { select: { amountPaise: true, head: { select: { kind: true } } } } } },
} as const;

type Row = {
  approvalRef: string | null;
  approvedPaise: number | null;
  approvedOn: string | null;
  approvedToSession: number | null;
  excessReason: string | null;
  publishedAt: Date | null;
  year: { startDate: Date };
  instalments: { lines: { amountPaise: number; head: { kind: string } }[] }[];
};

export type FeeApproval = {
  approvedPaise: number | null;
  approvedOn: string | null;
  /** The calendar year in which the last session the order covers begins. */
  toSession: number | null;
  /** The structure's tuition and development for the year. */
  comparedPaise: number;
  abovePaise: number;
  /** The structure's session begins after the last one the order covers. */
  ended: boolean;
  reason: string | null;
  /** Above the order with no reason of the principal's. */
  waits: boolean;
  /** What a form was drawn with, so that an older page does not write over a newer one. */
  version: string;
};

export function approvalOf(s: Row): FeeApproval {
  const comparedPaise = s.instalments.reduce((a, i) => a + i.lines.reduce((b, l) => b + (COMPARED.includes(l.head.kind) ? l.amountPaise : 0), 0), 0);
  const abovePaise = s.approvedPaise === null ? 0 : Math.max(0, comparedPaise - s.approvedPaise);
  const version = createHash("sha256").update(JSON.stringify([s.approvalRef, s.approvedPaise, s.approvedOn, s.approvedToSession, s.excessReason, Boolean(s.publishedAt), comparedPaise])).digest("hex").slice(0, 24);
  return { approvedPaise: s.approvedPaise, approvedOn: s.approvedOn, toSession: s.approvedToSession, comparedPaise, abovePaise, ended: s.approvedToSession !== null && s.year.startDate.getUTCFullYear() > s.approvedToSession, reason: s.excessReason, waits: abovePaise > 0 && s.excessReason === null, version };
}

type Tx = typeof db;
/** The structure as it stands, its row locked: the comparison is made on what the write then changes. */
async function locked(tx: Tx, schoolId: string, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "FeeStructure" WHERE "id" = ${id} AND "schoolId" = ${schoolId} FOR UPDATE`;
  const s = await tx.feeStructure.findFirst({ where: { id, schoolId, programmeId: { not: null } }, select: APPROVAL_SELECT });
  if (!s) throw new AccessError("fees.notFound", "NOT_FOUND");
  if (s.archivedAt) throw new AccessError("fees.refuseArchived");
  return s;
}

export type FeeOrder = { approvalRef: string; approvedPaise?: number | null; approvedOn?: string | null; approvedToSession?: number | null };

/** The order's own facts, checked: the day is not to come, and a day or a last session says nothing without the amount. */
export async function checkedOrder(schoolId: string, o: FeeOrder) {
  const data = { approvalRef: o.approvalRef.trim(), approvedPaise: o.approvedPaise ?? null, approvedOn: o.approvedOn || null, approvedToSession: o.approvedToSession ?? null };
  if (data.approvedPaise === null && (data.approvedOn || data.approvedToSession !== null)) throw new RuleRefusal("collegeOffice.refuseApprovedNeedsAmount", 422, undefined, "approvedPaise");
  if (data.approvedOn) {
    const { timezone } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
    if (!isDateKey(data.approvedOn) || data.approvedOn > todayKey(timezone)) throw new RuleRefusal("collegeOffice.refuseApprovedOn", 422, undefined, "approvedOn");
  }
  return data;
}

async function tell(schoolId: string, titleKey: TranslationKey, titleVars: Record<string, string | number>, but: string) {
  const principals = (await officeUserIds(schoolId, ["PRINCIPAL"])).filter((id) => id !== but);
  await Promise.all(principals.map((userId) => notify({ userId, schoolId, kind: "SYSTEM", titleKey, titleVars, url: "/accounts/structures" }).catch(() => undefined)));
}
export const tellPrincipals = (schoolId: string, structure: string, but: string) => tell(schoolId, "collegeOffice.notifAboveApproved", { name: structure }, but);

/** Structures that have just come above their order: one is named, several are counted. */
export async function tellAbove(schoolId: string, structures: readonly string[], but: string) {
  if (structures.length === 1) return tellPrincipals(schoolId, structures[0]!, but);
  await tell(schoolId, "collegeOffice.notifAboveSeveral", { n: structures.length }, but);
}

/** A head's kind was changed, and with that these structures need the principal's reason no longer: one notice, however many. */
export async function tellHoldLifted(schoolId: string, head: string, structures: readonly string[], but: string) {
  await tell(schoolId, "collegeOffice.notifHoldLifted", { head, names: `${structures.slice(0, 3).join(", ")}${structures.length > 3 ? ` (+${structures.length - 3})` : ""}` }, but);
}

/** The college's structures with a line under this head, their rows locked, and whether each waits for the principal's reason. */
export async function structuresOnHead(tx: Tx, schoolId: string, headId: string): Promise<{ id: string; name: string; waits: boolean }[]> {
  const where = { schoolId, programmeId: { not: null }, archivedAt: null, instalments: { some: { lines: { some: { headId } } } } };
  const ids = (await tx.feeStructure.findMany({ where, orderBy: { id: "asc" }, select: { id: true } })).map((s) => s.id);
  if (!ids.length) return [];
  await tx.$queryRaw`SELECT "id" FROM "FeeStructure" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
  return (await tx.feeStructure.findMany({ where: { ...where, id: { in: ids } }, orderBy: [{ name: "asc" }, { id: "asc" }], select: APPROVAL_SELECT })).map((s) => ({ id: s.id, name: s.name, waits: approvalOf(s).waits }));
}

/**
 * A new structure's programme, year, group and order are written, and it is published unless it is above the order. The
 * four are looked for again under a lock, so that the form pressed twice makes one structure; the second draft goes.
 */
export async function settleNewStructure(d: { schoolId: string; userId: string }, id: string, academicYearId: string, input: FeeOrder & { programmeId: string; yearOfStudy: number; category: string; lateFeeSlabsJson: string }): Promise<FeeApproval> {
  const four = { academicYearId, programmeId: input.programmeId, yearOfStudy: input.yearOfStudy, category: input.category };
  const saved = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`college-structure:${d.schoolId}:${Object.values(four).join(":")}`}))`;
    if (await tx.feeStructure.findFirst({ where: { schoolId: d.schoolId, ...four, archivedAt: null, id: { not: id } }, select: { id: true } })) {
      await tx.feeStructure.deleteMany({ where: { id, schoolId: d.schoolId, publishedAt: null } });
      return null;
    }
    const order = { approvalRef: input.approvalRef.trim(), approvedPaise: input.approvedPaise ?? null, approvedOn: input.approvedOn || null, approvedToSession: input.approvedToSession ?? null };
    await tx.feeStructure.update({ where: { id }, data: { programmeId: input.programmeId, yearOfStudy: input.yearOfStudy, category: input.category, lateFeeSlabsJson: input.lateFeeSlabsJson, ...order } });
    const s = await locked(tx, d.schoolId, id);
    const a = approvalOf(s);
    if (!a.waits) await tx.feeStructure.update({ where: { id }, data: { publishedAt: new Date() } });
    return { a, name: s.name };
  });
  if (!saved) throw new AccessError("collegeOffice.refuseStructureExists");
  const { a } = saved;
  if (a.waits) await tellPrincipals(d.schoolId, saved.name, d.userId);
  else await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "fees.structurePublish", targetType: "FeeStructure", targetId: id });
  return a;
}

/** fees.ts's "Publish" on a college's structure: refused while it is above its order with no reason of the principal's. */
export async function publishWithinOrder(schoolId: string, id: string): Promise<boolean> {
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const s = await locked(tx, schoolId, id);
    if (s.publishedAt) return false;
    const a = approvalOf(s);
    if (a.waits) throw new AccessError("collegeOffice.refuseAboveApproved", "FORBIDDEN", { charged: formatPaise(a.comparedPaise), approved: formatPaise(a.approvedPaise!) });
    await tx.feeStructure.update({ where: { id }, data: { publishedAt: new Date() } });
    return true;
  });
}

/** The order written on a structure whose row is held: the reason goes with the amount it was given for, and one that is within the order is published. */
async function writeOrder(tx: Tx, d: { schoolId: string; userId: string }, id: string, s: Awaited<ReturnType<typeof locked>>, order: Awaited<ReturnType<typeof checkedOrder>>): Promise<{ now: FeeApproval; published: boolean }> {
  const sameAmount = order.approvedPaise === s.approvedPaise;
  const next = { ...s, ...order, excessReason: sameAmount ? s.excessReason : null };
  const now = approvalOf(next);
  const publishedAt = s.publishedAt ?? (now.waits ? null : new Date());
  await tx.feeStructure.update({ where: { id }, data: { ...order, ...(sameAmount ? {} : { excessReason: null, excessByUserId: null }), publishedAt } });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.order", targetType: "FeeStructure", targetId: id, meta: { ...order, was: { approvalRef: s.approvalRef, approvedPaise: s.approvedPaise, approvedOn: s.approvedOn, approvedToSession: s.approvedToSession }, comparedPaise: now.comparedPaise, published: Boolean(publishedAt) } }, tx);
  return { now: approvalOf({ ...next, publishedAt }), published: Boolean(publishedAt) };
}

/**
 * The final order of a session's fee proposal (fee-proposal.ts) written on one of its structures, inside that caller's
 * transaction. The last session typed on the structure stays, unless it is before the session this order is for.
 */
export async function orderFromProposal(tx: Tx, d: { schoolId: string; userId: string }, id: string, order: { approvalRef: string; approvedPaise: number; approvedOn: string; session: number }): Promise<{ changed: boolean; name: string; above: boolean; newlyWaits: boolean }> {
  const s = await locked(tx, d.schoolId, id);
  const was = approvalOf(s);
  const data = { approvalRef: order.approvalRef, approvedPaise: order.approvedPaise, approvedOn: order.approvedOn, approvedToSession: s.approvedToSession !== null && s.approvedToSession < order.session ? order.session : s.approvedToSession };
  if (Object.entries(data).every(([k, v]) => s[k as keyof typeof data] === v)) return { changed: false, name: s.name, above: was.waits, newlyWaits: false };
  const { now } = await writeOrder(tx, d, id, s, data);
  return { changed: true, name: s.name, above: now.waits, newlyWaits: now.waits && !(was.waits && was.approvedPaise === now.approvedPaise) };
}

/**
 * The order of a structure that stands, typed later or corrected. An amount once typed can be corrected and not emptied,
 * or a structure that waits for the principal could be published by leaving the box blank. A reason was given for the
 * amounts the principal saw, so a changed amount asks for it anew; a structure that is within the order again is published.
 */
export async function saveFeeOrder(ctx: ActiveContext, id: string, input: FeeOrder & { version: string }): Promise<FeeApproval & { published: boolean }> {
  const d = await collegeDesk(ctx, MONEY_WRITE);
  const order = await checkedOrder(d.schoolId, input);
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const s = await locked(tx, d.schoolId, id);
    const was = approvalOf(s);
    if (Object.entries(order).every(([k, v]) => s[k as keyof typeof order] === v)) return { was, now: was, name: s.name, published: Boolean(s.publishedAt), changed: false };
    if (was.version !== input.version) throw new RuleRefusal("collegeOffice.refuseStructureChanged", 409);
    if (s.approvedPaise !== null && order.approvedPaise === null) throw new RuleRefusal("collegeOffice.refuseApprovedEmptied", 422, undefined, "approvedPaise");
    const { now, published } = await writeOrder(tx, d, id, s, order);
    return { was, now, name: s.name, published, changed: true };
  });
  if (done.changed && done.now.waits && !done.was.waits) await tellPrincipals(d.schoolId, done.name, d.userId);
  return { ...done.now, published: done.published };
}

/** The principal's reason for a fee above the order: kept with the structure, which is then published. */
export async function allowAboveOrder(ctx: ActiveContext, id: string, input: { reason: string; version: string }): Promise<FeeApproval & { published: boolean }> {
  const d = await collegeDesk(ctx, ["PRINCIPAL"]);
  const reason = input.reason.trim();
  if (reason.length < 10) throw new RuleRefusal("collegeOffice.refuseExcessReason", 422, undefined, "reason");
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const s = await locked(tx, d.schoolId, id);
    const was = approvalOf(s);
    if (s.excessReason === reason) return { a: was, name: s.name, first: false };
    if (was.version !== input.version) throw new RuleRefusal("collegeOffice.refuseStructureChanged", 409);
    if (was.abovePaise === 0) throw new RuleRefusal("collegeOffice.refuseNotAbove", 409);
    const publishedAt = s.publishedAt ?? new Date();
    await tx.feeStructure.update({ where: { id }, data: { excessReason: reason, excessByUserId: d.userId, publishedAt } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.aboveOrder", targetType: "FeeStructure", targetId: id, meta: { reason, ...(s.excessReason ? { was: s.excessReason } : {}), approvedPaise: s.approvedPaise, comparedPaise: was.comparedPaise } }, tx);
    return { a: approvalOf({ ...s, excessReason: reason, publishedAt }), name: s.name, first: s.excessReason === null };
  });
  if (done.first) {
    const desk = (await officeUserIds(d.schoolId, ["ADMIN", "ACCOUNTS"])).filter((u) => u !== d.userId);
    await Promise.all(desk.map((userId) => notify({ userId, schoolId: d.schoolId, kind: "SYSTEM", titleKey: "collegeOffice.notifAboveAllowed", titleVars: { name: done.name }, url: "/accounts/structures" }).catch(() => undefined)));
  }
  return { ...done.a, published: true };
}

/** How many structures, of this year or another, are above their order and wait for the principal's reason. */
export async function feesAboveWaiting(schoolId: string): Promise<number> {
  const rows = await db.feeStructure.findMany({ where: { schoolId, programmeId: { not: null }, archivedAt: null, approvedPaise: { not: null }, excessReason: null }, select: APPROVAL_SELECT });
  return rows.filter((s) => approvalOf(s).waits).length;
}
