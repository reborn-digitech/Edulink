import "server-only";
import { DEPOSIT_UNCLAIMED_DAYS, type DepositState } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { cautionLineOn, cautionOn, depositsStillDue, sharedOver, withCarriedDeposits } from "./college-admissions";
import { collegeDesk, MONEY_READ, MONEY_WRITE, nameOf, yearKeyOf } from "./college-office";
import { addDaysToKey, dateKeyInZone, isDateKey, todayKey } from "./dates";
import { readJson, writeJson } from "./json";
import { awaitedByDemand } from "./scholarship-awaited";
import type { ActiveContext } from "./session";

/**
 * REFUNDABLE DEPOSITS (EXTRA-M15, 23 December 2026). A caution deposit is the
 * student's money: the college holds it and gives it back at the leaving. So
 * it stands apart from the fees on the income sheet and the three-year table,
 * and this file is the list of what is held, due, given back and not claimed.
 *
 * WHERE A RETURN IS KEPT. The leaving clearance (NoDuesClearance, LEAVING)
 * already holds the amount due and the reference typed at the leaving. A
 * return recorded afterwards is `depositReturn` in that row's own JSON
 * (clearsJson), beside the desks' hand clearances, which leave it alone:
 * the day, the bank's reference, the amount and who recorded it.
 *
 * Money is recorded here and never moved (decision 0003).
 */

export type DepositReturn = { paidOn: string; reference: string; amountPaise: number; recordedByUserId: string; recordedAt: string };

export type DepositRow = {
  studentMembershipId: string;
  /** As the office calls them; the sheet prints the legal name. */
  name: string;
  legalName: string;
  studentCode: string | null;
  /** The academic year the (first) deposit was charged in, "2026-27". */
  year: string;
  /** What was paid as a deposit. */
  paidPaise: number;
  state: DepositState;
  /** What the state is about: held, still to give back, or given back. */
  amountPaise: number;
  /** Of what was paid, the part kept for what the student still owed at the leaving. */
  keptPaise: number;
  leftOnKey: string | null;
  returnedOnKey: string | null;
  reference: string | null;
};

const CLEARANCE = { cautionReturnPaise: true, cautionReturnRef: true, clearsJson: true } as const;
const DEMAND = { id: true, studentMembershipId: true, academicYearId: true, status: true, netPaise: true, paidPaise: true, linesJson: true } as const;

async function depositHeads(schoolId: string): Promise<Set<string>> {
  return new Set((await db.feeHead.findMany({ where: { schoolId, kind: "CAUTION_DEPOSIT" }, select: { id: true } })).map((h) => h.id));
}

/** The demands with a deposit line on them, and the balances carried from an earlier year, which may hold one (withCarriedDeposits says how much); a cancelled one holds nothing. */
const withDeposit = (schoolId: string, heads: Set<string>) => ({ schoolId, status: { not: "CANCELLED" }, OR: [...heads, '"code":"OB"'].map((text) => ({ linesJson: { contains: text } })) });

/** The students whose seat was cancelled: their deposit goes back inside the seat's own refund (college-admissions.ts). */
async function cancelledSeats(schoolId: string, statuses: string[]): Promise<Set<string>> {
  const rows = await db.collegeApplication.findMany({ where: { schoolId, status: { in: statuses }, admittedMembershipId: { not: null } }, select: { admittedMembershipId: true } });
  return new Set(rows.map((r) => r.admittedMembershipId!));
}

export type DepositBooks = {
  /** Deposit lines inside each year's fee demands. */
  demandedPaise: (academicYearId: string) => number;
  /** Deposits paid and given back between two moments, by the day the money came or went. */
  receivedPaise: (from: Date, to: Date) => number;
  returnedPaise: (fromKey: string, toKey: string) => number;
};

/**
 * The deposits inside the ledger, for the income sheet and the finance table.
 * A demand's deposit is the share `cautionPaidOn` gives it, so these books and
 * the leaving agree. It is taken out of the FAMILY'S payments on that demand,
 * never out of a scholarship: the State does not pay a deposit.
 */
export async function depositBooks(schoolId: string): Promise<DepositBooks> {
  const heads = await depositHeads(schoolId);
  if (!heads.size) return { demandedPaise: () => 0, receivedPaise: () => 0, returnedPaise: () => 0 };
  const [found, refunded, clearances, school] = await Promise.all([
    db.feeDemand.findMany({ where: withDeposit(schoolId, heads), select: { ...DEMAND, allocations: { where: { amountPaise: { gt: 0 }, payment: { status: "PAID", paidAt: { not: null } } }, select: { id: true, amountPaise: true, payment: { select: { paidAt: true, clientId: true } } } } } }),
    cancelledSeats(schoolId, ["REFUNDED"]),
    db.noDuesClearance.findMany({ where: { schoolId, event: "LEAVING", cautionReturnPaise: { gt: 0 } }, select: { ...CLEARANCE, student: { select: { leftAt: true } } } }),
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } }),
  ]);
  const demands = await withCarriedDeposits(schoolId, found, heads);
  const received: { at: Date; paise: number }[] = [];
  const demanded = new Map<string, number>();
  for (const d of demands) {
    if (refunded.has(d.studentMembershipId)) continue;
    if (d.status !== "CARRIED") demanded.set(d.academicYearId, (demanded.get(d.academicYearId) ?? 0) + cautionLineOn(d, heads));
    const families = d.allocations.filter((a) => !a.payment.clientId?.startsWith("scholarship-")).sort((a, b) => a.payment.paidAt!.getTime() - b.payment.paidAt!.getTime() || a.id.localeCompare(b.id));
    const paid = families.reduce((s, a) => s + a.amountPaise, 0);
    const share = Math.min(cautionOn(d, heads), paid);
    let sofar = 0;
    let given = 0;
    for (const a of families) {
      sofar += a.amountPaise;
      const upTo = Math.round((share * sofar) / paid);
      if (upTo > given) received.push({ at: a.payment.paidAt!, paise: upTo - given });
      given = upTo;
    }
  }
  const returned = clearances.flatMap((c) => {
    const r = returnOf(c);
    // A reference typed with the leaving and no day given since: the money had gone back by the day of the leaving.
    const day = r.paidOn ?? (c.student.leftAt ? dateKeyInZone(c.student.leftAt, school.timezone) : null);
    return r.amountPaise > 0 && day ? [{ day, paise: r.amountPaise }] : [];
  });
  return {
    demandedPaise: (yearId) => demanded.get(yearId) ?? 0,
    receivedPaise: (from, to) => received.filter((r) => r.at >= from && r.at <= to).reduce((s, r) => s + r.paise, 0),
    returnedPaise: (from, to) => returned.filter((r) => r.day >= from && r.day <= to).reduce((s, r) => s + r.paise, 0),
  };
}

type Clearance = { cautionReturnPaise: number | null; cautionReturnRef: string | null; clearsJson: string };

/** What has been given back on a clearance: the return recorded, else the whole amount when a reference was typed with the leaving. */
export function returnOf(c: Clearance | null | undefined): { amountPaise: number; paidOn: string | null; reference: string | null; recordedAt: string | null } {
  const kept = readJson<{ depositReturn?: DepositReturn }>(c?.clearsJson, {}).depositReturn;
  if (kept) return { amountPaise: kept.amountPaise, paidOn: kept.paidOn, reference: kept.reference, recordedAt: kept.recordedAt };
  if (c?.cautionReturnRef && (c.cautionReturnPaise ?? 0) > 0) return { amountPaise: c.cautionReturnPaise!, paidOn: null, reference: c.cautionReturnRef, recordedAt: null };
  return { amountPaise: 0, paidOn: null, reference: null, recordedAt: null };
}

/** Every deposit paid at the college, one row a student; with `studentMembershipId`, that student's alone. */
async function depositRows(schoolId: string, studentMembershipId?: string): Promise<DepositRow[]> {
  const heads = await depositHeads(schoolId);
  if (!heads.size) return [];
  const one = studentMembershipId ? { studentMembershipId } : {};
  const [found, cancelled, clearances, years, school] = await Promise.all([
    db.feeDemand.findMany({ where: { ...withDeposit(schoolId, heads), ...one }, select: { ...DEMAND, student: { select: { leftAt: true, studentCode: true, user: { select: { name: true, preferredName: true } } } } } }),
    cancelledSeats(schoolId, ["CANCELLED", "REFUNDED"]),
    db.noDuesClearance.findMany({ where: { schoolId, event: "LEAVING", ...one }, select: { studentMembershipId: true, ...CLEARANCE } }),
    db.academicYear.findMany({ where: { schoolId }, select: { id: true, startDate: true } }),
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } }),
  ]);
  const demands = await withCarriedDeposits(schoolId, found, heads);
  const today = todayKey(school.timezone);
  const yearKey = new Map(years.map((y) => [y.id, yearKeyOf(y.startDate)]));
  const clearanceOf = new Map(clearances.map((c) => [c.studentMembershipId, c]));
  const by = new Map<string, { student: (typeof demands)[number]["student"]; paid: number; year: string }>();
  for (const d of demands) {
    const paid = cautionOn(d, heads);
    if (paid <= 0 || cancelled.has(d.studentMembershipId)) continue;
    const year = yearKey.get(d.academicYearId) ?? "";
    const had = by.get(d.studentMembershipId);
    by.set(d.studentMembershipId, { student: d.student, paid: (had?.paid ?? 0) + paid, year: had && had.year < year ? had.year : year });
  }
  // A student who left by a road that worked out no amount: the same sum the leaving makes, the deposit less what is owed.
  const unsettled = [...by].filter(([id, x]) => x.student.leftAt && clearanceOf.get(id)?.cautionReturnPaise == null).map(([id]) => id);
  const owed = new Map<string, number>();
  if (unsettled.length) {
    const [open, awaited] = await Promise.all([db.feeDemand.findMany({ where: { schoolId, studentMembershipId: { in: unsettled }, status: { in: ["OPEN", "PART"] } }, select: DEMAND }), awaitedByDemand(schoolId, unsettled)]);
    for (const d of open) owed.set(d.studentMembershipId, (owed.get(d.studentMembershipId) ?? 0) + Math.max(0, d.netPaise - d.paidPaise) - (awaited.get(d.id) ?? 0));
  }
  const rows: DepositRow[] = [];
  for (const [id, x] of by) {
    const c = clearanceOf.get(id);
    const back = returnOf(c);
    const leftOnKey = x.student.leftAt ? dateKeyInZone(x.student.leftAt, school.timezone) : null;
    const toReturn = leftOnKey === null ? x.paid : Math.min(x.paid, c?.cautionReturnPaise ?? Math.max(0, x.paid - (owed.get(id) ?? 0)));
    const still = Math.max(0, toReturn - back.amountPaise);
    const state: DepositState = still > 0 ? (leftOnKey === null ? "HELD" : addDaysToKey(leftOnKey, DEPOSIT_UNCLAIMED_DAYS) < today ? "UNCLAIMED" : "DUE") : back.amountPaise > 0 ? "RETURNED" : "KEPT";
    rows.push({ studentMembershipId: id, name: nameOf(x.student.user), legalName: x.student.user.name, studentCode: x.student.studentCode, year: x.year, paidPaise: x.paid, state, amountPaise: state === "RETURNED" ? back.amountPaise : still, keptPaise: x.paid - toReturn, leftOnKey, returnedOnKey: back.paidOn, reference: back.reference });
  }
  return rows.sort((a, b) => b.year.localeCompare(a.year) || a.name.localeCompare(b.name) || a.studentMembershipId.localeCompare(b.studentMembershipId));
}

export type DepositYear = { year: string; paidPaise: number; HELD: number; DUE: number; UNCLAIMED: number; RETURNED: number; KEPT: number };

/** The list, newest year first, and each year's sums. */
export async function depositsList(ctx: ActiveContext): Promise<{ items: DepositRow[]; years: DepositYear[] }> {
  const d = await collegeDesk(ctx, MONEY_READ);
  const items = await depositRows(d.schoolId);
  const years = new Map<string, DepositYear>();
  for (const r of items) {
    const y = years.get(r.year) ?? { year: r.year, paidPaise: 0, HELD: 0, DUE: 0, UNCLAIMED: 0, RETURNED: 0, KEPT: 0 };
    y.paidPaise += r.paidPaise;
    y.KEPT += r.keptPaise;
    if (r.state !== "KEPT") y[r.state] += r.amountPaise;
    years.set(r.year, y);
  }
  return { items, years: [...years.values()] };
}

/**
 * The accounts desk records that a leaver's deposit went back: the day and
 * the bank's reference. Recorded once; the same again is answered as it
 * stands, and other words are taken only as a correction (`correct`), so that
 * a second clerk is told the money has already gone.
 */
export async function recordDepositReturn(ctx: ActiveContext, studentMembershipId: string, input: { paidOn: string; reference: string; correct?: boolean }): Promise<{ studentMembershipId: string; amountPaise: number; paidOn: string; reference: string }> {
  const d = await collegeDesk(ctx, MONEY_WRITE);
  const m = await db.membership.findFirst({ where: { id: studentMembershipId, schoolId: d.schoolId, role: "STUDENT" }, select: { id: true, school: { select: { timezone: true } } } });
  if (!m) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  const reference = input.reference.trim().slice(0, 80);
  if (!reference || !isDateKey(input.paidOn)) throw new AccessError("collegeOffice.refuseDates");
  if (input.paidOn > todayKey(m.school.timezone)) throw new AccessError("collegeOffice.refuseDepositFuture");
  const row = (await depositRows(d.schoolId, m.id))[0];
  if (row?.state === "HELD") throw new AccessError("collegeOffice.refuseDepositHeld");
  if (!row || row.state === "KEPT") throw new AccessError("collegeOffice.refuseDepositNothing");
  const total = row.paidPaise - row.keptPaise;
  const key = { studentMembershipId: m.id, event: "LEAVING", cycleKey: "" };
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // Two clerks at once take turns, and the second reads what the first recorded.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`deposit-return:${m.id}`}))`;
    const c = await tx.noDuesClearance.findUnique({ where: { studentMembershipId_event_cycleKey: key }, select: CLEARANCE });
    const back = returnOf(c);
    const done = back.amountPaise >= total;
    if (done && back.paidOn === input.paidOn && back.reference === reference) return;
    // A reference typed with the leaving has no day yet, and the day may be added to that same reference.
    if (done && !input.correct && !(back.paidOn === null && back.reference === reference)) throw new AccessError("collegeOffice.refuseDepositReturned");
    const depositReturn: DepositReturn = { paidOn: input.paidOn, reference, amountPaise: total, recordedByUserId: d.userId, recordedAt: new Date().toISOString() };
    const clearsJson = writeJson({ ...readJson<Record<string, unknown>>(c?.clearsJson, {}), depositReturn });
    await tx.noDuesClearance.upsert({ where: { studentMembershipId_event_cycleKey: key }, create: { schoolId: d.schoolId, ...key, clearsJson, cautionReturnPaise: total, cautionReturnRef: reference }, update: { clearsJson, cautionReturnPaise: total, cautionReturnRef: reference } });
    // The clearance keeps the return as it stands now; what it said before is here alone, and depositVouchers reads it, so
    // the row is written with the return or not at all.
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "deposit.return", targetType: "Membership", targetId: m.id, meta: { amountPaise: total, paidOn: input.paidOn, reference, corrected: Boolean(input.correct), ...(back.amountPaise > 0 ? { was: { amountPaise: back.amountPaise, paidOn: back.paidOn, reference: back.reference, recordedAt: back.recordedAt } } : {}) } }, tx);
  });
  return { studentMembershipId: m.id, amountPaise: total, paidOn: input.paidOn, reference };
}

type Given = { amountPaise: number; paidOn: string | null; reference: string | null; recordedAt?: string | null };
export type DepositVoucher = { studentCode: string; legalName: string; nth: number; dayKey: string; back: boolean; reference: string | null; heads: { name: string; paise: number }[] };

/**
 * The deposits given back, for the file for Tally: each return in the span it was RECORDED in, dated the day the bank
 * paid. A return whose day or amount was corrected later stays where it was, and the correction's own span has the
 * first entry taken back and the right one, so that a file already given to the accountant does not change. A
 * correction of the reference alone moved nothing and is no entry. A deposit kept for dues moves no money: not here.
 */
export async function depositVouchers(schoolId: string, from: Date, to: Date): Promise<DepositVoucher[]> {
  const heads = await depositHeads(schoolId);
  if (!heads.size) return [];
  const [clearances, school] = await Promise.all([
    db.noDuesClearance.findMany({ where: { schoolId, event: "LEAVING", cautionReturnPaise: { gt: 0 }, cautionReturnRef: { not: null } }, select: { studentMembershipId: true, completedAt: true, ...CLEARANCE, student: { select: { leftAt: true, studentCode: true, user: { select: { name: true } } } } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } }),
  ]);
  const people = clearances.map((c) => c.studentMembershipId);
  const [log, found] = await Promise.all([
    db.auditLog.findMany({ where: { schoolId, action: { in: ["deposit.return", "college.leaving"] }, targetId: { in: people } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { action: true, targetId: true, createdAt: true, meta: true } }),
    db.feeDemand.findMany({ where: { ...withDeposit(schoolId, heads), studentMembershipId: { in: people } }, orderBy: [{ dueDate: "asc" }, { id: "asc" }], select: DEMAND }),
  ]);
  const demands = await withCarriedDeposits(schoolId, found, heads);
  const out: { at: Date; voucher: DepositVoucher }[] = [];
  for (const c of clearances) {
    const mine = log.filter((l) => l.targetId === c.studentMembershipId);
    const left = mine.filter((l) => l.action === "college.leaving").at(-1)?.createdAt ?? c.completedAt ?? c.student.leftAt;
    const recorded = mine.filter((l) => l.action === "deposit.return").map((l) => ({ at: l.createdAt, ...readJson<Given & { was?: Given }>(l.meta, { amountPaise: 0, paidOn: null, reference: null }) }));
    const now = returnOf(c);
    // One typed with the leaving, or older than the log that is kept: the clearance itself says it.
    const first: Given | null = recorded.length ? (recorded[0]!.was ?? null) : now;
    const chain: { at: Date | null; given: Given }[] = [...(first && first.amountPaise > 0 ? [{ at: first.recordedAt ? new Date(first.recordedAt) : left, given: first }] : []), ...recorded.map((r) => ({ at: r.at, given: r }))];
    // The ledgers the receipts credited: the deposit's heads as this student's demands name them.
    const by = new Map<string, { headId: string; code: string; name: string; paise: number }>();
    for (const d of demands) if (d.studentMembershipId === c.studentMembershipId) for (const l of depositsStillDue({ paidPaise: 0, netPaise: d.netPaise, linesJson: d.linesJson }, heads)) by.set(l.name, { ...l, paise: (by.get(l.name)?.paise ?? 0) + l.paise });
    const ledgers = by.size ? [...by.values()] : [{ headId: "", code: "", name: "", paise: 1 }];
    let stands = null as { day: string; amountPaise: number; reference: string | null } | null;
    let nth = 0;
    for (const { at, given } of chain) {
      const day = given.paidOn ?? (c.student.leftAt ? dateKeyInZone(c.student.leftAt, school.timezone) : null);
      if (!at || !day || (stands?.day === day && stands.amountPaise === given.amountPaise)) continue;
      const who = { studentCode: c.student.studentCode ?? c.studentMembershipId, legalName: c.student.user.name };
      const shared = (paise: number) => sharedOver(ledgers, paise).map((l) => ({ name: l.name, paise: l.paise }));
      if (stands) out.push({ at, voucher: { ...who, nth, dayKey: dateKeyInZone(at, school.timezone), back: true, reference: stands.reference, heads: shared(stands.amountPaise) } });
      nth += 1;
      out.push({ at, voucher: { ...who, nth, dayKey: day, back: false, reference: given.reference ?? now.reference, heads: shared(given.amountPaise) } });
      stands = { day, amountPaise: given.amountPaise, reference: given.reference };
    }
  }
  return out.filter((v) => v.at >= from && v.at < to).sort((a, b) => a.at.getTime() - b.at.getTime()).map((v) => v.voucher);
}
