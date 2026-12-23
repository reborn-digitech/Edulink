import "server-only";
import { db } from "./db";
import { audit } from "./audit";
import { notify, notifyGuardians } from "./notify";
import { consentAppliesMany, guardiansToTell } from "./student-consent";
import { awaitedByDemand } from "./scholarship-awaited";
import { depositsStillDue, withCarriedDeposits } from "./college-admissions";
import { institutionKindOf } from "./modules";
import { isCollegeKind } from "./institution";
import { AccessError } from "./tenancy";
import { forSchool } from "./tenant-context";
import { currentAcademicYear } from "./academic-year";
import { addDaysToKey, dateKeyInZone, todayKey, zonedStartOfDay } from "./dates";
import { toCsv } from "./csv";
import { writeJson } from "./json";
import { officeOrHead, requireFeesOffice, dateToDay, dayToDate, DEMAND_ORDER, WHOLE_SCHOOL_TX_MS } from "./fees";
import { FEE_CLAIM_STALE_DAYS } from "./constants";
import type { ActiveContext } from "./session";
import type { Prisma } from "@prisma/client";
import { translator } from "./i18n/dictionary";
import { normaliseLocale } from "@edulink/i18n";

/**
 * Fees: reading the ledger — the office's overview and dues list, the two
 * CSV exports, the reminder job and the office's own "remind now", and the
 * year-end carry-forward. Nothing here takes money; the one write is the
 * carry-forward, which moves what is owed from one year's rows to the next.
 *
 * ONE DEFINITION OF OUTSTANDING, everywhere a figure is shown — here, the
 * ledger, the class roster, the family's view and the exports:
 *
 *   outstanding = Σ over the year's demands of max(0, net − paid), counted
 *   only while the demand is OPEN or PART; overdue is the same sum over the
 *   demands whose due day is before today in the school's zone.
 *
 * WHAT A STUDENT OR A FAMILY IS ASKED FOR is that less the scholarship the
 * State still owes on the demand (scholarship-awaited.ts; a college only):
 * the overview, the dues list, its file, the reminders, the student's ledger
 * and the family's own pages. Beside each such figure stands what is awaited,
 * so that the two add up to what the college has yet to receive.
 *
 * Never netted across a pupil's demands: an overpaid demand does not hide
 * another's balance. WHO COUNTS: every demand of the year, whoever it is
 * on — a pupil who has left the roll with an OPEN or PART demand stays in
 * the overview, the dues list and the defaulter CSV, flagged `left`, so the
 * office sees money owed by people who have gone. Only the texts differ:
 * the reminder job, the office's "remind now" and the OVERDUE_FEES audience
 * take the current year's demands of pupils still on the roll — leavers
 * are the office's to chase, not a text's. A CARRIED demand keeps the money
 * paid on it in its own year's collected total; its net and its balance
 * belong to the next year's opening balance.
 */

const rupees = (paise: number) => {
  const r = paise / 100;
  return `₹${new Intl.NumberFormat("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 }).format(r)}`;
};

/** The balance of ONE demand: what is still owed on it, never below zero, nothing once it is settled, waived, cancelled or carried. */
export function demandOutstanding(d: { netPaise: number; paidPaise: number; status: string }): number {
  return d.status === "OPEN" || d.status === "PART" ? Math.max(0, d.netPaise - d.paidPaise) : 0;
}

/* -------------------------------------------------------------------------- */
/* Overview                                                                    */
/* -------------------------------------------------------------------------- */

export type FeeOverview = {
  year: { id: string; name: string } | null;
  todayKey: string;
  totals: { demandedPaise: number; collectedPaise: number; outstandingPaise: number; overduePaise: number };
  pupils: { onPlan: number; withoutPlan: number };
  byGrade: { gradeLevel: string; pupils: number; demandedPaise: number; collectedPaise: number; outstandingPaise: number; overduePaise: number }[];
  ageing: { current: number; d30: number; d90: number; d90plus: number };
  methodsThisMonth: { method: string; count: number; amountPaise: number }[];
  recent: { paymentId: string; pupilName: string; amountPaise: number; method: string; status: string; when: Date; serial: string | null; receiptId: string | null }[];
  claims: { waiting: number; stale: number };
  initiatedOnline: number;
  structures: number;
  heads: number;
  options: { online: boolean; upi: boolean };
  /** The scholarship the State still owes, already off every outstanding, overdue and ageing figure above; absent where there is none. */
  awaitedPaise?: number;
};

export async function feeOverview(ctx: ActiveContext): Promise<FeeOverview> {
  const caller = officeOrHead(ctx);
  const schoolId = caller.schoolId;
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true, feeUpiId: true } });
  const today = todayKey(school.timezone);
  const year = await currentAcademicYear(schoolId);
  const empty: FeeOverview = {
    year: year ? { id: year.id, name: year.name } : null,
    todayKey: today,
    totals: { demandedPaise: 0, collectedPaise: 0, outstandingPaise: 0, overduePaise: 0 },
    pupils: { onPlan: 0, withoutPlan: 0 },
    byGrade: [],
    ageing: { current: 0, d30: 0, d90: 0, d90plus: 0 },
    methodsThisMonth: [],
    recent: [],
    claims: { waiting: 0, stale: 0 },
    initiatedOnline: 0,
    structures: 0,
    heads: 0,
    options: { online: false, upi: Boolean(school.feeUpiId) },
  };
  const [heads, gateway, structures] = await Promise.all([
    db.feeHead.count({ where: { schoolId, retiredAt: null } }),
    db.feeGatewayAccount.findUnique({ where: { schoolId }, select: { id: true } }),
    year ? db.feeStructure.count({ where: { schoolId, academicYearId: year.id, archivedAt: null } }) : 0,
  ]);
  empty.heads = heads;
  empty.options.online = Boolean(gateway);
  empty.structures = structures;
  if (!year) return empty;

  const [demands, onPlan, pupilsTotal, monthPayments, recent, claims, initiatedOnline, awaited] = await Promise.all([
    db.feeDemand.findMany({ where: { schoolId, academicYearId: year.id, status: { in: ["OPEN", "PART", "PAID", "CARRIED"] } }, select: { id: true, studentMembershipId: true, netPaise: true, paidPaise: true, dueDate: true, status: true, student: { select: { gradeLevel: true } } } }),
    db.studentFeePlan.count({ where: { schoolId, academicYearId: year.id } }),
    db.membership.count({ where: { schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null } }),
    // "This month" starts at the school's local midnight on the 1st, not UTC's.
    db.feePayment.groupBy({ by: ["method"], where: { schoolId, status: { in: ["PAID", "REFUNDED"] }, paidAt: { gte: zonedStartOfDay(`${today.slice(0, 7)}-01`, school.timezone) } }, _count: { _all: true }, _sum: { amountPaise: true } }),
    db.feePayment.findMany({ where: { schoolId, status: { in: ["PAID", "CLAIMED", "REVERSED", "REFUNDED", "UNALLOCATED"] } }, orderBy: { updatedAt: "desc" }, take: 8, include: { student: { select: { user: { select: { name: true, preferredName: true } } } }, receipt: { select: { id: true, serial: true } } } }),
    db.feePayment.findMany({ where: { schoolId, method: "UPI", status: "CLAIMED" }, select: { claimedAt: true } }),
    db.feePayment.count({ where: { schoolId, method: "ONLINE", status: "INITIATED" } }),
    awaitedByDemand(schoolId),
  ]);

  const grades = new Map<string, FeeOverview["byGrade"][number] & { ids: Set<string> }>();
  const ageing = { current: 0, d30: 0, d90: 0, d90plus: 0 };
  let demanded = 0;
  let collected = 0;
  let outstanding = 0;
  let overdue = 0;
  let awaitedPaise = 0;
  const d30Key = addDaysToKey(today, -30);
  const d90Key = addDaysToKey(today, -90);
  for (const d of demands) {
    const grade = d.student.gradeLevel ?? "—";
    const row = grades.get(grade) ?? { gradeLevel: grade, pupils: 0, demandedPaise: 0, collectedPaise: 0, outstandingPaise: 0, overduePaise: 0, ids: new Set<string>() };
    // A CARRIED demand's net and balance moved to next year's opening
    // balance; the money paid on it before that stays collected this year.
    if (d.status === "CARRIED") {
      collected += d.paidPaise;
      row.collectedPaise += d.paidPaise;
      grades.set(grade, row);
      continue;
    }
    row.ids.add(d.studentMembershipId);
    const fromState = awaited.get(d.id) ?? 0;
    const left = demandOutstanding(d) - fromState;
    awaitedPaise += fromState;
    const dueKey = dateToDay(d.dueDate);
    const isOverdue = left > 0 && dueKey < today;
    demanded += d.netPaise;
    collected += d.paidPaise;
    outstanding += left;
    row.demandedPaise += d.netPaise;
    row.collectedPaise += d.paidPaise;
    row.outstandingPaise += left;
    if (isOverdue) {
      overdue += left;
      row.overduePaise += left;
      if (dueKey < d90Key) ageing.d90plus += left;
      else if (dueKey < d30Key) ageing.d90 += left;
      else ageing.d30 += left;
    } else if (left > 0) ageing.current += left;
    grades.set(grade, row);
  }
  const staleBefore = Date.now() - FEE_CLAIM_STALE_DAYS * 86_400_000;
  return {
    ...empty,
    totals: { demandedPaise: demanded, collectedPaise: collected, outstandingPaise: outstanding, overduePaise: overdue },
    pupils: { onPlan, withoutPlan: Math.max(0, pupilsTotal - onPlan) },
    byGrade: [...grades.values()].map(({ ids, ...row }) => ({ ...row, pupils: ids.size })).sort((a, b) => Number(a.gradeLevel) - Number(b.gradeLevel) || a.gradeLevel.localeCompare(b.gradeLevel)),
    ageing,
    methodsThisMonth: monthPayments.map((m) => ({ method: m.method, count: m._count._all, amountPaise: m._sum.amountPaise ?? 0 })),
    recent: recent.map((p) => ({ paymentId: p.id, pupilName: p.student.user.preferredName ?? p.student.user.name, amountPaise: p.amountPaise, method: p.method, status: p.status, when: p.paidAt ?? p.claimedAt ?? p.updatedAt, serial: p.receipt?.serial ?? null, receiptId: p.receipt?.id ?? null })),
    claims: { waiting: claims.length, stale: claims.filter((c) => (c.claimedAt?.getTime() ?? 0) < staleBefore).length },
    initiatedOnline,
    ...(awaitedPaise > 0 ? { awaitedPaise } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* Dues                                                                        */
/* -------------------------------------------------------------------------- */

export type DuesFilter = { status?: "all" | "open" | "overdue" | "paid"; classId?: string; q?: string; page?: number; pageSize?: number };

export type DuesRow = { studentMembershipId: string; name: string; studentCode: string | null; className: string | null; gradeLevel: string | null; netPaise: number; paidPaise: number; outstandingPaise: number; overduePaise: number; /** The scholarship the State still owes on them, already off `outstandingPaise` and `overduePaise`; absent where there is none. */ awaitedPaise?: number; nextDueKey: string | null; hasPlan: boolean; left: boolean };

export async function duesList(ctx: ActiveContext, filter: DuesFilter): Promise<{ rows: DuesRow[]; total: number; page: number; pageSize: number; year: { id: string; name: string } | null; todayKey: string; classes: { id: string; name: string }[] }> {
  const caller = officeOrHead(ctx);
  const schoolId = caller.schoolId;
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  const today = todayKey(school.timezone);
  const year = await currentAcademicYear(schoolId);
  const classes = await db.class.findMany({ where: { schoolId, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const pageSize = Math.min(Math.max(filter.pageSize ?? 50, 10), 200);
  const page = Math.max(filter.page ?? 1, 1);
  if (!year) return { rows: [], total: 0, page, pageSize, year: null, todayKey: today, classes };
  const q = filter.q?.trim();
  // Everyone on the roll, and everyone off it who still has an OPEN or PART
  // demand this year — a leaver's debt is the office's to see and chase.
  const pupils = await db.membership.findMany({
    where: {
      schoolId,
      role: "STUDENT",
      AND: [
        { OR: [{ status: "ACTIVE", leftAt: null }, { feeDemands: { some: { academicYearId: year.id, status: { in: ["OPEN", "PART"] } } } }] },
        ...(filter.classId ? [{ enrollments: { some: { classId: filter.classId, status: "ACTIVE" as const } } }] : []),
        ...(q ? [{ OR: [{ user: { name: { contains: q, mode: "insensitive" as const } } }, { studentCode: { contains: q, mode: "insensitive" as const } }] }] : []),
      ],
    },
    select: { id: true, studentCode: true, gradeLevel: true, status: true, leftAt: true, user: { select: { name: true, preferredName: true } }, enrollments: { where: { status: "ACTIVE" }, select: { class: { select: { name: true } } }, take: 1 } },
    orderBy: { user: { name: "asc" } },
  });
  const ids = pupils.map((p) => p.id);
  const [demands, plans, awaited] = await Promise.all([
    db.feeDemand.findMany({ where: { schoolId, academicYearId: year.id, studentMembershipId: { in: ids }, status: { in: ["OPEN", "PART", "PAID"] } }, select: { id: true, studentMembershipId: true, netPaise: true, paidPaise: true, dueDate: true, status: true } }),
    db.studentFeePlan.findMany({ where: { schoolId, academicYearId: year.id, studentMembershipId: { in: ids } }, select: { studentMembershipId: true } }),
    awaitedByDemand(schoolId, ids),
  ]);
  const ownBalance = (d: (typeof demands)[number]) => demandOutstanding(d) - (awaited.get(d.id) ?? 0);
  const planned = new Set(plans.map((p) => p.studentMembershipId));
  const byPupil = new Map<string, typeof demands>();
  for (const d of demands) {
    const list = byPupil.get(d.studentMembershipId) ?? [];
    list.push(d);
    byPupil.set(d.studentMembershipId, list);
  }
  let rows: DuesRow[] = pupils.map((p) => {
    const mine = byPupil.get(p.id) ?? [];
    const netPaise = mine.reduce((a, d) => a + d.netPaise, 0);
    const paidPaise = mine.reduce((a, d) => a + d.paidPaise, 0);
    // Per demand, never netted: an overpaid Term 1 does not pay Term 2.
    const open = mine.filter((d) => ownBalance(d) > 0);
    const outstandingPaise = open.reduce((a, d) => a + ownBalance(d), 0);
    const awaitedPaise = mine.reduce((a, d) => a + (awaited.get(d.id) ?? 0), 0);
    const overduePaise = open.filter((d) => dateToDay(d.dueDate) < today).reduce((a, d) => a + ownBalance(d), 0);
    const next = open.map((d) => dateToDay(d.dueDate)).sort()[0] ?? null;
    return { studentMembershipId: p.id, name: p.user.preferredName ?? p.user.name, studentCode: p.studentCode, className: p.enrollments[0]?.class.name ?? null, gradeLevel: p.gradeLevel, netPaise, paidPaise, outstandingPaise, overduePaise, ...(awaitedPaise > 0 ? { awaitedPaise } : {}), nextDueKey: next, hasPlan: planned.has(p.id), left: p.status !== "ACTIVE" || p.leftAt !== null };
  });
  const status = filter.status ?? "all";
  if (status === "open") rows = rows.filter((r) => r.outstandingPaise > 0);
  if (status === "overdue") rows = rows.filter((r) => r.overduePaise > 0);
  if (status === "paid") rows = rows.filter((r) => r.hasPlan && r.outstandingPaise === 0 && !r.awaitedPaise);
  const total = rows.length;
  return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize, year: { id: year.id, name: year.name }, todayKey: today, classes };
}

/* -------------------------------------------------------------------------- */
/* Exports                                                                     */
/* -------------------------------------------------------------------------- */

export type CsvExport = { filename: string; csv: string };

/** Every PAID/REVERSED/REFUNDED payment between two days, one row each — the day's collection register. */
export async function collectionsExport(ctx: ActiveContext, range: { fromKey: string; toKey: string }): Promise<CsvExport> {
  const caller = requireFeesOffice(ctx);
  // The range is [fromKey 00:00, toKey 24:00) in the SCHOOL'S zone, and the
  // date column is the payment's day in that zone: a payment at 01:00 IST
  // on the 2nd is the 2nd's, not the 1st's as its UTC instant would say.
  const school = await db.school.findUniqueOrThrow({ where: { id: caller.schoolId }, select: { timezone: true } });
  dayToDate(range.fromKey);
  dayToDate(range.toKey);
  const from = zonedStartOfDay(range.fromKey, school.timezone);
  const to = zonedStartOfDay(addDaysToKey(range.toKey, 1), school.timezone);
  if (to.getTime() - from.getTime() > 400 * 86_400_000) throw new AccessError("fees.refuseDate");
  const rows = await db.feePayment.findMany({
    where: { schoolId: caller.schoolId, status: { in: ["PAID", "REVERSED", "REFUNDED"] }, paidAt: { gte: from, lt: to } },
    orderBy: { paidAt: "asc" },
    include: { student: { select: { studentCode: true, gradeLevel: true, user: { select: { name: true } }, enrollments: { where: { status: "ACTIVE" }, select: { class: { select: { name: true } } }, take: 1 } } }, receipt: { select: { serial: true } }, collectedBy: { select: { name: true } }, refunds: { where: { status: "DONE" }, select: { amountPaise: true } } },
  });
  const csv = toCsv(
    rows.map((p) => ({
      date: p.paidAt ? dateKeyInZone(p.paidAt, school.timezone) : "",
      receipt: p.receipt?.serial ?? "",
      // A money paper, matched with receipts and the bank: the legal name.
      pupil: p.student.user.name,
      code: p.student.studentCode ?? "",
      class: p.student.enrollments[0]?.class.name ?? "",
      grade: p.student.gradeLevel ?? "",
      method: p.method,
      reference: p.reference ?? "",
      amount: (p.amountPaise / 100).toFixed(2),
      status: p.status,
      refunded: (p.refunds.reduce((a, r) => a + r.amountPaise, 0) / 100).toFixed(2),
      collectedBy: p.collectedBy?.name ?? "",
      note: p.note ?? "",
    })),
    ["date", "receipt", "pupil", "code", "class", "grade", "method", "reference", "amount", "status", "refunded", "collectedBy", "note"],
  );
  await audit({ schoolId: caller.schoolId, actorUserId: caller.userId, action: "fees.exportCollections", targetType: "School", targetId: caller.schoolId, meta: { fromKey: range.fromKey, toKey: range.toKey, rows: rows.length } });
  return { filename: `fees-collections-${range.fromKey}-to-${range.toKey}.csv`, csv };
}

/** Everyone with something outstanding this year, leavers flagged in the `left` column — the defaulter list. */
export async function outstandingExport(ctx: ActiveContext): Promise<CsvExport> {
  const caller = requireFeesOffice(ctx);
  const list = await duesList(ctx, { status: "open", pageSize: 200, page: 1 });
  // duesList pages; pull every page for the file.
  const all = [...list.rows];
  for (let page = 2; (page - 1) * list.pageSize < list.total; page++) all.push(...(await duesList(ctx, { status: "open", pageSize: 200, page })).rows);
  // Like the register: the legal name, as on the other papers of the same money.
  const legal = new Map((await db.membership.findMany({ where: { schoolId: caller.schoolId, id: { in: all.map((r) => r.studentMembershipId) } }, select: { id: true, user: { select: { name: true } } } })).map((m) => [m.id, m.user.name]));
  // The column is there only where a scholarship is awaited: a school's file is as it was.
  const awaiting = all.some((r) => r.awaitedPaise);
  const csv = toCsv(
    all.map((r) => ({ pupil: legal.get(r.studentMembershipId) ?? r.name, code: r.studentCode ?? "", class: r.className ?? "", grade: r.gradeLevel ?? "", due: (r.netPaise / 100).toFixed(2), paid: (r.paidPaise / 100).toFixed(2), outstanding: (r.outstandingPaise / 100).toFixed(2), overdue: (r.overduePaise / 100).toFixed(2), nextDue: r.nextDueKey ?? "", left: r.left ? "yes" : "", ...(awaiting ? { awaitedFromState: ((r.awaitedPaise ?? 0) / 100).toFixed(2) } : {}) })),
    ["pupil", "code", "class", "grade", "due", "paid", "outstanding", "overdue", "nextDue", "left", ...(awaiting ? ["awaitedFromState"] : [])],
  );
  await audit({ schoolId: caller.schoolId, actorUserId: caller.userId, action: "fees.exportOutstanding", targetType: "School", targetId: caller.schoolId, meta: { rows: all.length } });
  return { filename: `fees-outstanding-${list.todayKey}.csv`, csv };
}

/* -------------------------------------------------------------------------- */
/* Reminders                                                                   */
/* -------------------------------------------------------------------------- */

type Bucket = { key: "D-7" | "D0" | "D+7" | "D+30"; titleKey: "notifTitle.feeDueSoon" | "notifTitle.feeDueToday" | "notifTitle.feeOverdue"; ownTitleKey: "notifTitle.feeDueSoonOwn" | "notifTitle.feeDueTodayOwn" | "notifTitle.feeOverdueOwn"; bodyKey: "notifBody.feeDueSoon" | "notifBody.feeDueToday" | "notifBody.feeOverdue" };
const BUCKETS: { offsetDays: number; bucket: Bucket }[] = [
  { offsetDays: 7, bucket: { key: "D-7", titleKey: "notifTitle.feeDueSoon", ownTitleKey: "notifTitle.feeDueSoonOwn", bodyKey: "notifBody.feeDueSoon" } },
  { offsetDays: 0, bucket: { key: "D0", titleKey: "notifTitle.feeDueToday", ownTitleKey: "notifTitle.feeDueTodayOwn", bodyKey: "notifBody.feeDueToday" } },
  { offsetDays: -7, bucket: { key: "D+7", titleKey: "notifTitle.feeOverdue", ownTitleKey: "notifTitle.feeOverdueOwn", bodyKey: "notifBody.feeOverdue" } },
  { offsetDays: -30, bucket: { key: "D+30", titleKey: "notifTitle.feeOverdue", ownTitleKey: "notifTitle.feeOverdueOwn", bodyKey: "notifBody.feeOverdue" } },
];

/** Who is told of a student's fee: the guardians who may be (an adult at a college decides which), and the adult student themself. */
type Reach = { ownUserId: string | null; guardianUserIds: string[] };

/**
 * WHO THE REMINDERS REACH, AT A COLLEGE (null at a school, whose reminders go to the guardians as they always did). An
 * adult student's guardians hear nothing of money until the student allows it, so the fee was reminded to nobody and
 * counted as told: the adult student is told directly, and a student nobody can be told about is neither marked as
 * reminded nor counted.
 */
async function reachOf(schoolId: string, studentIds: string[]): Promise<Map<string, Reach> | null> {
  if (!isCollegeKind(await institutionKindOf(schoolId))) return null;
  const ids = [...new Set(studentIds)];
  const [adults, guardians] = await Promise.all([consentAppliesMany(ids), guardiansToTell(ids, "MONEY")]);
  const users = new Map((await db.membership.findMany({ where: { schoolId, id: { in: [...adults] }, user: { disabledAt: null } }, select: { id: true, userId: true } })).map((m) => [m.id, m.userId]));
  return new Map(ids.map((id) => [id, { ownUserId: users.get(id) ?? null, guardianUserIds: guardians.get(id) ?? [] }]));
}

/**
 * One notice to the pupil's guardians, and to an adult college student themself, about demand `d`, quoting `amountPaise` — its own balance from the daily job, the
 * pupil's whole overdue total from "remind now".
 *
 * ⚠ CLAIMED BEFORE IT IS TOLD (TA-412, TA-417, testing analysis of 13 November 2026). The demand used to be marked
 * after the notice and the text had gone, so two runners of the daily job, or two presses of "Remind overdue", each
 * read the demand unmarked and each texted the family. The mark is now a conditional write, `unclaimed` being the
 * condition under which this reminder is still due, and only the caller whose write lands tells the family; the
 * other is answered false. Returns whether this call told them.
 */
async function remindDemand(schoolId: string, d: { id: string; studentMembershipId: string; label: string; dueDate: Date }, amountPaise: number, bucket: Bucket, stamp: string, unclaimed: Prisma.FeeDemandWhereInput, reach: Reach | null): Promise<boolean> {
  if (reach && reach.ownUserId === null && reach.guardianUserIds.length === 0) return false;
  const claimed = await db.feeDemand.updateMany({ where: { AND: [{ id: d.id, schoolId }, unclaimed] }, data: { lastReminderKey: `${bucket.key}:${stamp}` } });
  if (claimed.count === 0) return false;
  const dueKey = dateToDay(d.dueDate);
  // Their money page, which is open to every adult: "My fees" is shut to one with no birth date on record (own-fees.ts).
  if (reach?.ownUserId) await notify({ userId: reach.ownUserId, schoolId, kind: "FEES", titleKey: bucket.ownTitleKey, bodyKey: bucket.bodyKey, bodyVars: { amount: rupees(amountPaise), date: dueKey, label: d.label }, url: "/student/money", meta: { demandId: d.id, bucket: bucket.key } });
  await notifyGuardians(d.studentMembershipId, (childName) => ({
    schoolId,
    kind: "FEES",
    titleKey: bucket.titleKey,
    titleVars: { name: childName },
    bodyKey: bucket.bodyKey,
    bodyVars: { amount: rupees(amountPaise), date: dueKey, label: d.label },
    url: "/parent/fees",
    meta: { demandId: d.id, bucket: bucket.key },
    text: { templateKey: bucket.key === "D-7" || bucket.key === "D0" ? "feeDueSoon" : "feeOverdue", vars: { child: childName, amount: rupees(amountPaise), date: dueKey }, purpose: bucket.key === "D-7" || bucket.key === "D0" ? "fees:dueSoon" : "fees:overdue" },
  }), "MONEY");
  return true;
}

/** The daily job's condition: this bucket has not been sent for the demand. `OR null` spelled out: `NOT LIKE` on a NULL column is NULL, not true. */
const bucketNotSent = (bucket: Bucket): Prisma.FeeDemandWhereInput => ({ OR: [{ lastReminderKey: null }, { NOT: { lastReminderKey: { startsWith: `${bucket.key}:` } } }] });
/** "Remind overdue"'s condition: no manual round reached the demand today (TA-412). */
const notRemindedToday = (today: string): Prisma.FeeDemandWhereInput => ({ OR: [{ lastReminderKey: null }, { NOT: { lastReminderKey: { endsWith: `:${today}:manual` } } }] });

/**
 * The daily job. In each school's own zone: a week before the due day, on
 * it, a week after and a month after — each bucket once per demand, which
 * `lastReminderKey` remembers, so a job run twice in a day sends nothing new.
 * Only the current year's demands, and only for pupils on the roll: a
 * leaver's family is not texted about dues the office chases by hand.
 */
export async function sendFeeReminders(now: Date = new Date()): Promise<{ sent: number; perSchool: Record<string, { reminders: number }> }> {
  const schools = await db.school.findMany({ where: { removedAt: null }, select: { id: true, timezone: true } });
  const perSchool: Record<string, { reminders: number }> = {};
  let sent = 0;
  for (const school of schools) {
    const today = todayKey(school.timezone, now);
    await forSchool(school.id, async () => {
      const year = await currentAcademicYear(school.id);
      if (!year) return;
      for (const { offsetDays, bucket } of BUCKETS) {
        const dueKey = addDaysToKey(today, offsetDays);
        const due = await db.feeDemand.findMany({
          // `OR null` spelled out: `NOT LIKE` on a NULL column is NULL, not
          // true, so a demand never reminded would otherwise be skipped.
          where: { schoolId: school.id, academicYearId: year.id, status: { in: ["OPEN", "PART"] }, dueDate: dayToDate(dueKey), student: { status: "ACTIVE", leftAt: null }, ...bucketNotSent(bucket) },
          // Every demand of the day, no cap (TA-508): past 2,000 the rest were never reminded for the bucket.
          select: { id: true, studentMembershipId: true, label: true, dueDate: true, netPaise: true, paidPaise: true, status: true },
        });
        if (due.length === 0) continue;
        const students = due.map((d) => d.studentMembershipId);
        const [awaited, reach] = await Promise.all([awaitedByDemand(school.id, students), reachOf(school.id, students)]);
        for (const d of due) {
          const owed = demandOutstanding(d) - (awaited.get(d.id) ?? 0);
          if (owed <= 0) continue;
          if (!(await remindDemand(school.id, d, owed, bucket, today, bucketNotSent(bucket), reach?.get(d.studentMembershipId) ?? null))) continue;
          sent += 1;
          (perSchool[school.id] ??= { reminders: 0 }).reminders += 1;
        }
      }
    });
  }
  return { sent, perSchool };
}

/**
 * The office's button: everyone on the roll overdue now (or the pupils named), whatever the buckets say — one notice per
 * pupil quoting their whole overdue total. `families` is the pupils whose reminder went out and `people`, at a college,
 * the persons it reached, students and guardians.
 */
export async function remindNow(ctx: ActiveContext, input: { studentMembershipIds?: string[] } = {}): Promise<{ families: number; demands: number; people?: number }> {
  const caller = requireFeesOffice(ctx);
  const school = await db.school.findUniqueOrThrow({ where: { id: caller.schoolId }, select: { timezone: true } });
  const today = todayKey(school.timezone);
  const year = await currentAcademicYear(caller.schoolId);
  if (!year) throw new AccessError("fees.refuseNoYear");
  const demands = await db.feeDemand.findMany({
    where: { schoolId: caller.schoolId, academicYearId: year.id, status: { in: ["OPEN", "PART"] }, dueDate: { lt: dayToDate(today) }, student: { status: "ACTIVE", leftAt: null }, ...(input.studentMembershipIds?.length ? { studentMembershipId: { in: input.studentMembershipIds } } : {}) },
    select: { id: true, studentMembershipId: true, label: true, dueDate: true, netPaise: true, paidPaise: true, status: true },
    // Every one, no cap: past 5,000 a family was told part of what it owes, or nothing.
    orderBy: DEMAND_ORDER,
  });
  const students = demands.map((d) => d.studentMembershipId);
  const [awaited, reach] = await Promise.all([awaitedByDemand(caller.schoolId, input.studentMembershipIds?.length ? students : undefined), reachOf(caller.schoolId, students)]);
  const ownBalance = (d: (typeof demands)[number]) => demandOutstanding(d) - (awaited.get(d.id) ?? 0);
  // One notice per pupil, dated and labelled by their oldest overdue
  // instalment but quoting everything overdue, so a family three terms
  // behind reads one line with the whole figure and not three.
  const oldest = new Map<string, (typeof demands)[number]>();
  const owed = new Map<string, number>();
  for (const d of demands) {
    const balance = ownBalance(d);
    if (balance <= 0) continue;
    owed.set(d.studentMembershipId, (owed.get(d.studentMembershipId) ?? 0) + balance);
    const cur = oldest.get(d.studentMembershipId);
    if (!cur || d.dueDate < cur.dueDate) oldest.set(d.studentMembershipId, d);
  }
  const bucket: Bucket = { key: "D+7", titleKey: "notifTitle.feeOverdue", ownTitleKey: "notifTitle.feeOverdueOwn", bodyKey: "notifBody.feeOverdue" };
  // A pupil a manual round already reached today is not reminded again (TA-412): a second press, by the same person
  // after a slow first one or by another office session, claims nothing and texts nobody.
  const told = new Set<string>();
  for (const d of oldest.values()) if (await remindDemand(caller.schoolId, d, owed.get(d.studentMembershipId) ?? 0, bucket, `${today}:manual`, notRemindedToday(today), reach?.get(d.studentMembershipId) ?? null)) told.add(d.studentMembershipId);
  const toldDemands = demands.filter((d) => told.has(d.studentMembershipId) && ownBalance(d) > 0).length;
  const people = reach ? new Set([...told].flatMap((id) => [reach.get(id)?.ownUserId, ...(reach.get(id)?.guardianUserIds ?? [])].filter(Boolean))).size : undefined;
  await audit({ schoolId: caller.schoolId, actorUserId: caller.userId, action: "fees.remindNow", targetType: "School", targetId: caller.schoolId, meta: { families: told.size, demands: toldDemands, ...(people !== undefined ? { people } : {}) } });
  return { families: told.size, demands: toldDemands, ...(people !== undefined ? { people } : {}) };
}

/* -------------------------------------------------------------------------- */
/* Year end                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * What is still owed from one year becomes an opening balance in the next,
 * due on the new year's first day; the old demands are marked CARRIED and
 * point at it, so the old year's outstanding drops to zero and nothing is
 * counted twice: the carried demand's net leaves the old year's totals with
 * its balance, while the money already paid on it stays in the old year's
 * collected and paid totals — it was received then, against that year's
 * receipts. Runs once per pupil per pair of years: a second run finds
 * nothing OPEN in the old year.
 */
export async function carryForward(ctx: ActiveContext, input: { fromYearId: string; toYearId: string }): Promise<{ pupils: number; carriedPaise: number }> {
  const caller = requireFeesOffice(ctx);
  if (input.fromYearId === input.toYearId) throw new AccessError("fees.refuseYearSame");
  // The label is stored text a family reads for a year, so it is written in
  // the school's own language at the moment it is made.
  const school = await db.school.findUniqueOrThrow({ where: { id: caller.schoolId }, select: { locale: true, kind: true } });
  const t = translator(normaliseLocale(school.locale), school.kind);
  const [from, to] = await Promise.all([
    db.academicYear.findFirst({ where: { id: input.fromYearId, schoolId: caller.schoolId }, select: { id: true, name: true, startDate: true } }),
    db.academicYear.findFirst({ where: { id: input.toYearId, schoolId: caller.schoolId }, select: { id: true, name: true, startDate: true } }),
  ]);
  if (!from || !to) throw new AccessError("fees.notFound", "NOT_FOUND");
  if (to.startDate <= from.startDate) throw new AccessError("fees.refuseYearOrder");
  let carriedPaise = 0;
  let pupils = 0;
  const dueDate = dayToDate(to.startDate.toISOString().slice(0, 10));
  // ⚠ READ UNDER THE LOCK, WRITE ON CONDITION (TA-130, testing analysis of 13 November 2026). The open demands were
  // read before the transaction and marked CARRIED by id alone, so two runs at once each wrote an opening balance for
  // every family (owed twice), and a payment settling between the read and the write was overwritten CARRIED while
  // its amount was still carried. Now one run per school and pair of years at a time (an advisory lock), the open
  // demands are read inside the transaction under their row locks (id order, as openDemands takes them), and each
  // pupil's demands are marked only while still OPEN or PART, the count checked. The transaction is given the
  // whole-school limit (TA-132): Prisma's five-second default rolled a large school's carry back whole.
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`fee-carry:${caller.schoolId}:${from.id}:${to.id}`}))`;
    await tx.$queryRaw`SELECT "id" FROM "FeeDemand" WHERE "schoolId" = ${caller.schoolId} AND "academicYearId" = ${from.id} AND "status" IN ('OPEN', 'PART') ORDER BY "id" FOR UPDATE`;
    const open = await tx.feeDemand.findMany({ where: { schoolId: caller.schoolId, academicYearId: from.id, status: { in: ["OPEN", "PART"] } }, select: { id: true, studentMembershipId: true, label: true, netPaise: true, paidPaise: true, linesJson: true } });
    // At a college a refundable deposit part paid is carried as one: its own head stays on the line, so that the rest of
    // it, paid next year, is held for the student and given back, and is not counted as fees.
    const depositHeads = new Set(isCollegeKind(school.kind) ? (await tx.feeHead.findMany({ where: { schoolId: caller.schoolId, kind: "CAUTION_DEPOSIT" }, select: { id: true } })).map((h) => h.id) : []);
    const deposits = new Map((depositHeads.size ? await withCarriedDeposits(caller.schoolId, open, depositHeads, tx) : []).map((d) => [d.id, depositsStillDue(d, depositHeads)]));
    const byPupil = new Map<string, typeof open>();
    for (const d of open) {
      if (d.netPaise - d.paidPaise <= 0) continue;
      const list = byPupil.get(d.studentMembershipId) ?? [];
      list.push(d);
      byPupil.set(d.studentMembershipId, list);
    }
    pupils = byPupil.size;
    for (const [studentMembershipId, list] of byPupil) {
      const amount = list.reduce((a, d) => a + d.netPaise - d.paidPaise, 0);
      const created = await tx.feeDemand.create({
        data: {
          schoolId: caller.schoolId,
          studentMembershipId,
          academicYearId: to.id,
          instalmentId: null,
          label: [t("fees.openingBalance"), from.name].join(" "),
          dueDate,
          grossPaise: amount,
          concessionPaise: 0,
          netPaise: amount,
          status: "OPEN",
          linesJson: writeJson(list.map((d) => ({ headId: d.id, code: "OB", name: [from.name, d.label].join(" · "), grossPaise: d.netPaise - d.paidPaise, concessionPaise: 0, ...(depositHeads.size ? { deposits: deposits.get(d.id) ?? [] } : {}) }))),
        },
        select: { id: true },
      });
      const marked = await tx.feeDemand.updateMany({ where: { id: { in: list.map((d) => d.id) }, schoolId: caller.schoolId, status: { in: ["OPEN", "PART"] } }, data: { status: "CARRIED", carriedToDemandId: created.id } });
      if (marked.count !== list.length) throw new AccessError("fees.refuseDemandsChanged");
      carriedPaise += amount;
    }
  }, { timeout: WHOLE_SCHOOL_TX_MS });
  await audit({ schoolId: caller.schoolId, actorUserId: caller.userId, action: "fees.carryForward", targetType: "AcademicYear", targetId: to.id, meta: { fromYearId: from.id, pupils, carriedPaise } });
  return { pupils, carriedPaise };
}
