import "server-only";
import { LIBRARY_PURCHASE_HEADS, type PurchaseHead } from "@edulink/contracts";
import { db } from "./db";
import { toCsv } from "./csv";
import { dateToDay } from "./fees";
import { currentAcademicYear } from "./academic-year";
import { claimReceivable } from "./college-fees";
import { cautionOn } from "./college-admissions";
import { readJsonArray } from "./json";
import { awaitedByDemand } from "./scholarship-awaited";
import { ageingBucket } from "./scholarships";
import { depositBooks, depositsList, type DepositBooks } from "./deposits";
import { collegeDesk, MONEY_READ, nameOf, rupeesCell, yearKeyOf } from "./college-office";
import { addDaysToKey, todayKey, zonedStartOfDay } from "./dates";
import { universityBooks, type UniversityBooks } from "./university-dues";
import type { ActiveContext } from "./session";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import { safePaise } from "./safe-paise";

/**
 * THE ACCOUNTS DESK'S READS (4 October 2026; role ACCOUNTS, the office and
 * the principal): collection against demand by programme and term, the
 * defaulters, the scholarship receivable by age, income and expense by head,
 * the auditor's schedules as sheets, and the three-year finance table the
 * AICTE disclosure, NAAC criterion 4 and NIRF ask for.
 *
 * EVERYTHING HERE IS WORKED OUT ON READ from the ledger (FeeDemand,
 * FeePayment), the scholarship claims, the payroll runs and the purchase
 * records; nothing is stored, so there is nothing for data:audit to check.
 * The money itself is the college's, in its own bank (decision 0003): these
 * are the books, not the till.
 *
 * `financeTable(schoolId, years)` is read by the desk and the principal's page; the accreditation's expenditure is typed
 * from the audited accounts (iqac-facts/campus.ts), never read from here. The audited amounts themselves are typed by head for
 * each April to March (year-accounts.ts), which shows `ledgerBetween` beside them.
 */

type Year = { id: string; name: string; startDate: Date; endDate: Date };

const outstanding = (d: { status: string; netPaise: number; paidPaise: number }) => (d.status === "OPEN" || d.status === "PART" ? Math.max(0, d.netPaise - d.paidPaise) : 0);

/** How many overdue students the overview names, the largest first; `defaultersTotal` counts them all and the download names them all. */
const OVERVIEW_DEFAULTERS = 200;

export async function accountsOverview(ctx: ActiveContext) {
  const o = await overviewOf(ctx);
  return { ...o, defaulters: o.defaulters.slice(0, OVERVIEW_DEFAULTERS), defaultersTotal: o.defaulters.length };
}

async function overviewOf(ctx: ActiveContext) {
  const d = await collegeDesk(ctx, MONEY_READ);
  const year = await currentAcademicYear(d.schoolId);
  const today = todayKey((await db.school.findUniqueOrThrow({ where: { id: d.schoolId }, select: { timezone: true } })).timezone);
  const now = new Date();
  const empty = { year: null, collection: [], defaulters: [], receivableAgeing: [], incomeExpense: { feesCollectedPaise: 0, scholarshipsDisbursedPaise: 0, purchasesPaise: 0, payrollGrossPaise: 0, depositsReceivedPaise: 0, depositsReturnedPaise: 0, universityCollectedPaise: 0, universityPaidOnPaise: 0 }, depositsInFees: { demandedPaise: 0, collectedPaise: 0 }, universityInFees: { demandedPaise: 0, collectedPaise: 0 }, pendingConcessions: 0 };
  if (!year) return empty;
  const [demands, enrolments, claims, pending, awaited] = await Promise.all([
    db.feeDemand.findMany({ where: { schoolId: d.schoolId, academicYearId: year.id, status: { notIn: ["CANCELLED", "CARRIED"] } }, select: { id: true, studentMembershipId: true, label: true, dueDate: true, status: true, netPaise: true, paidPaise: true, linesJson: true, student: { select: { user: { select: { name: true, preferredName: true } } } } } }),
    db.programmeEnrolment.findMany({ where: { schoolId: d.schoolId, status: "ACTIVE" }, select: { studentMembershipId: true, programmeId: true } }),
    db.scholarshipClaim.findMany({ where: { schoolId: d.schoolId, status: { in: ["APPLIED", "SANCTIONED"] } }, select: { status: true, expectedPaise: true, sanctionedPaise: true, disbursedPaise: true, appliedAt: true, sanctionedAt: true, createdAt: true } }),
    db.feeConcession.count({ where: { schoolId: d.schoolId, approvalStatus: "PENDING", revokedAt: null } }),
    awaitedByDemand(d.schoolId),
  ]);
  const programmeOf = new Map(enrolments.map((e) => [e.studentMembershipId, e.programmeId]));
  const collection = new Map<string, { programmeId: string | null; term: string; demandPaise: number; collectedPaise: number; outstandingPaise: number }>();
  const overdue = new Map<string, { studentMembershipId: string; name: string; legalName: string; overduePaise: number; oldestDueKey: string }>();
  for (const x of demands) {
    const programmeId = programmeOf.get(x.studentMembershipId) ?? null;
    const key = `${programmeId ?? ""}|${x.label}`;
    const row = collection.get(key) ?? { programmeId, term: x.label, demandPaise: 0, collectedPaise: 0, outstandingPaise: 0 };
    row.demandPaise += x.netPaise;
    row.collectedPaise += x.paidPaise;
    row.outstandingPaise += outstanding(x);
    collection.set(key, row);
    const dueKey = dateToDay(x.dueDate);
    // What the student is late with: the State's share still to come is on the scholarship card, not in anybody's name.
    const late = outstanding(x) - (awaited.get(x.id) ?? 0);
    if (late > 0 && dueKey < today) {
      const o = overdue.get(x.studentMembershipId) ?? { studentMembershipId: x.studentMembershipId, name: nameOf(x.student.user), legalName: x.student.user.name, overduePaise: 0, oldestDueKey: dueKey };
      o.overduePaise += late;
      if (dueKey < o.oldestDueKey) o.oldestDueKey = dueKey;
      overdue.set(x.studentMembershipId, o);
    }
  }
  const buckets = new Map<string, { claims: number; receivablePaise: number }>();
  for (const c of claims) {
    const from = c.status === "SANCTIONED" ? (c.sanctionedAt ?? c.createdAt) : (c.appliedAt ?? c.createdAt);
    const b = ageingBucket(Math.max(0, Math.floor((now.getTime() - from.getTime()) / 86_400_000)));
    const row = buckets.get(b) ?? { claims: 0, receivablePaise: 0 };
    row.claims += 1;
    row.receivablePaise += claimReceivable(c);
    buckets.set(b, row);
  }
  const [deposits, university] = await Promise.all([depositBooks(d.schoolId), universityBooks(d.schoolId)]);
  const ie = await incomeExpense(d.schoolId, spanOf(year), deposits, university);
  const { demandedPaise, collectedPaise } = university.inFees(year.id);
  return {
    year: { id: year.id, name: year.name },
    collection: [...collection.values()].sort((a, b) => (a.programmeId ?? "").localeCompare(b.programmeId ?? "") || a.term.localeCompare(b.term)),
    defaulters: [...overdue.values()].sort((a, b) => b.overduePaise - a.overduePaise || a.name.localeCompare(b.name)),
    receivableAgeing: (["0_30", "31_90", "91_180", "OVER_180"] as const).map((bucket) => ({ bucket, ...(buckets.get(bucket) ?? { claims: 0, receivablePaise: 0 }) })),
    incomeExpense: { feesCollectedPaise: ie.feesCollectedPaise, scholarshipsDisbursedPaise: ie.scholarshipsDisbursedPaise, purchasesPaise: ie.purchasesPaise, payrollGrossPaise: ie.salariesPaise, depositsReceivedPaise: ie.depositsReceivedPaise, depositsReturnedPaise: ie.depositsReturnedPaise, universityCollectedPaise: ie.universityCollectedPaise, universityPaidOnPaise: ie.universityPaidOnPaise },
    // The collection counts every fee demand whole, so the deposits in it are said beside it: the finance table leaves them out.
    depositsInFees: { demandedPaise: deposits.demandedPaise(year.id), collectedPaise: await depositsPaidOn(d.schoolId, demands) },
    // The university's money in it, said beside it for the same reason.
    universityInFees: { demandedPaise, collectedPaise },
    pendingConcessions: pending,
  };
}

/**
 * A scholarship credit on the ledger: scholarships.ts posts each disbursement as the bank payment it is, under the claim's id.
 */
const SCHOLARSHIP_CREDIT = { clientId: { startsWith: "scholarship-" } };

/**
 * The deposits paid on these demands, as the books give them (deposits.ts depositBooks): out of what the family paid and
 * never out of a scholarship, and none on a seat whose refund has given it back.
 */
async function depositsPaidOn(schoolId: string, demands: { id: string; studentMembershipId: string; paidPaise: number; netPaise: number; linesJson: string }[]): Promise<number> {
  const heads = new Set((await db.feeHead.findMany({ where: { schoolId, kind: "CAUTION_DEPOSIT" }, select: { id: true } })).map((h) => h.id));
  const paid = demands.filter((x) => cautionOn(x, heads) > 0);
  if (!paid.length) return 0;
  const [credits, refunded] = await Promise.all([
    db.feeAllocation.groupBy({ by: ["demandId"], where: { schoolId, demandId: { in: paid.map((x) => x.id) }, payment: { ...SCHOLARSHIP_CREDIT, status: "PAID" } }, _sum: { amountPaise: true } }),
    db.collegeApplication.findMany({ where: { schoolId, status: "REFUNDED", admittedMembershipId: { not: null } }, select: { admittedMembershipId: true } }),
  ]);
  const creditOn = new Map(credits.map((c) => [c.demandId, c._sum.amountPaise ?? 0]));
  const gone = new Set(refunded.map((r) => r.admittedMembershipId));
  return paid.filter((x) => !gone.has(x.studentMembershipId)).reduce((a, x) => a + Math.min(cautionOn(x, heads), Math.max(0, x.paidPaise - (creditOn.get(x.id) ?? 0))), 0);
}

/**
 * What the bills dated in a range add up to, and the library's part BY THE HEADS on their lines (MONEY-08): books,
 * journals and e-resources, whatever place the bill was delivered to. A place's name says nothing of the kind of
 * spending, so it is not read. Null where no line of the range carries a head: that is "not recorded", not nothing.
 */
export async function purchaseSpend(schoolId: string, fromKey: string, toKey: string): Promise<{ totalPaise: number; libraryPaise: number | null; unheadedPaise: number; byHead: Map<PurchaseHead, number> }> {
  const bills = await db.purchaseRecord.findMany({ where: { schoolId, dateKey: { gte: fromKey, lte: toKey } }, select: { totalPaise: true, linesJson: true } });
  const headed = bills.flatMap((b) => readJsonArray<{ totalPaise: number; head?: PurchaseHead | null }>(b.linesJson)).filter((l) => l.head);
  const sum = (lines: { totalPaise: number }[]) => lines.reduce((a, l) => a + l.totalPaise, 0);
  const byHead = new Map<PurchaseHead, number>();
  for (const l of headed) byHead.set(l.head!, (byHead.get(l.head!) ?? 0) + l.totalPaise);
  return { totalPaise: sum(bills), libraryPaise: headed.length ? sum(headed.filter((l) => LIBRARY_PURCHASE_HEADS.includes(l.head!))) : null, unheadedPaise: sum(bills) - sum(headed), byHead };
}

/** The days an income sheet covers: an academic year with its demands, or any other span with none (`yearId` null). */
type Span = { yearId: string | null; from: Date; until: Date; fromKey: string; toKey: string };
const spanOf = (year: Year): Span => {
  const toKey = dateToDay(year.endDate);
  return { yearId: year.id, from: year.startDate, until: new Date(`${toKey}T23:59:59Z`), fromKey: dateToDay(year.startDate), toKey };
};

/** The same figures for any two days of the college's own calendar, both included: an April to March, for the year's accounts by head. No fee demands, which belong to an academic year. */
export async function ledgerBetween(schoolId: string, fromKey: string, toKey: string, zone: string) {
  const [deposits, university] = await Promise.all([depositBooks(schoolId), universityBooks(schoolId)]);
  return incomeExpense(schoolId, { yearId: null, from: zonedStartOfDay(fromKey, zone), until: new Date(zonedStartOfDay(addDaysToKey(toKey, 1), zone).getTime() - 1), fromKey, toKey }, deposits, university);
}

/**
 * Income and expense for one year. THE TWO INCOME LINES ADD UP: a scholarship is on the ledger as a paid payment, so
 * the families' line leaves those credits out and the scholarships' line is those credits, both by the day the money
 * came and both net of what was refunded out of them. The scholarships' line also holds the part of a credit kept
 * for the student (UNALLOCATED: the fee was already paid), which the college has received, until it is given back.
 *
 * A REFUNDABLE DEPOSIT IS NOT INCOME (EXTRA-M15): it is the student's money, so it is taken out of the families' line
 * and of the fees demanded and stands on two lines of its own, received and given back (deposits.ts).
 *
 * MONEY COLLECTED FOR THE UNIVERSITY IS NOT INCOME, NOR IS PAYING IT ON SPENDING (EXTRA-M16): it stands on two lines of
 * its own too (university-dues.ts), by what the receipts gave it, out of the line the money came in by.
 *
 * Fees received from families, the scholarships paid to the college, purchases (and the library's), salaries with
 * the employer's share.
 */
async function incomeExpense(schoolId: string, span: Span, deposits: DepositBooks, university: UniversityBooks) {
  const { yearId, from, until, fromKey, toKey } = span;
  const came = { schoolId, paidAt: { gte: from, lte: until } };
  // A payment with no form id (clientId null) is a family's too, and "not like" alone would drop it.
  const paidIn = { ...came, status: "PAID", OR: [{ clientId: null }, { NOT: SCHOLARSHIP_CREDIT }] };
  const scholarshipIn = { ...came, status: { in: ["PAID", "UNALLOCATED"] }, ...SCHOLARSHIP_CREDIT };
  const [paid, refunded, scholarships, scholarshipsBack, purchases, runs, demanded] = await Promise.all([
    db.feePayment.aggregate({ where: paidIn, _sum: { amountPaise: true } }),
    // What went back out of a payment still PAID (part of it refunded; one refunded whole is REFUNDED and already out
    // of the sum): a cancelled seat's refund is such a row since TA-079, and that money is no longer collected.
    db.feeRefund.aggregate({ where: { schoolId, status: "DONE", payment: paidIn }, _sum: { amountPaise: true } }),
    db.feePayment.aggregate({ where: scholarshipIn, _sum: { amountPaise: true } }),
    db.feeRefund.aggregate({ where: { schoolId, status: "DONE", payment: scholarshipIn }, _sum: { amountPaise: true } }),
    purchaseSpend(schoolId, fromKey, toKey),
    db.payrollRun.findMany({ where: { schoolId, status: { in: ["LOCKED", "PAID"] }, month: { gte: fromKey.slice(0, 7), lte: toKey.slice(0, 7) } }, select: { grossPaise: true, employerPaise: true } }),
    yearId === null ? null : db.feeDemand.aggregate({ where: { schoolId, academicYearId: yearId, status: { notIn: ["CANCELLED", "CARRIED"] } }, _sum: { netPaise: true } }),
  ]);
  const depositsReceivedPaise = deposits.receivedPaise(from, until);
  const forUniversity = university.received(from, until);
  // The demands' sum holds a balance that was let go: the university's part of it is no fee of the college's either.
  const ofUniversity = yearId === null ? null : university.inFees(yearId);
  return {
    feesDemandedPaise: yearId === null ? 0 : (demanded?._sum.netPaise ?? 0) - deposits.demandedPaise(yearId) - ofUniversity!.demandedPaise - ofUniversity!.letGoPaise,
    feesCollectedPaise: (paid._sum.amountPaise ?? 0) - (refunded._sum.amountPaise ?? 0) - depositsReceivedPaise - forUniversity.familiesPaise,
    depositsReceivedPaise,
    depositsReturnedPaise: deposits.returnedPaise(fromKey, toKey),
    universityCollectedPaise: forUniversity.familiesPaise + forUniversity.scholarshipsPaise,
    universityPaidOnPaise: university.paidOn(fromKey, toKey),
    scholarshipsDisbursedPaise: (scholarships._sum.amountPaise ?? 0) - (scholarshipsBack._sum.amountPaise ?? 0) - forUniversity.scholarshipsPaise,
    purchasesPaise: purchases.totalPaise,
    libraryByHeadPaise: purchases.libraryPaise,
    unheadedPaise: purchases.unheadedPaise,
    purchasesByHead: purchases.byHead,
    // A run's totals are stored 64-bit and read as numbers (TA-114); a sum no number holds exactly is refused.
    salariesPaise: safePaise(runs.reduce((a, x) => a + safePaise(x.grossPaise) + safePaise(x.employerPaise), 0)),
  };
}

/**
 * THE FINANCE TABLE (AICTE mandatory disclosure, NAAC criterion 4, NIRF's
 * financial resources): the last `years` academic years the college has, newest
 * first — fees demanded, what families paid, the scholarships paid to the college (two parts that add up),
 * salaries (gross with the employer's PF and ESI), purchases, the
 * library's share of them by the heads on the bills and what carries no head; the refundable deposits received and given back, and the university's money collected and paid on, stand apart. For the IQAC builder; plain reads.
 */
export async function financeTable(schoolId: string, years = 3) {
  const rows = await db.academicYear.findMany({ where: { schoolId }, orderBy: { startDate: "desc" }, take: Math.max(1, Math.min(5, years)), select: { id: true, name: true, startDate: true, endDate: true } });
  const out = [];
  const [deposits, university] = await Promise.all([depositBooks(schoolId), universityBooks(schoolId)]);
  for (const y of rows) {
    const ie = await incomeExpense(schoolId, spanOf(y), deposits, university);
    out.push({ academicYear: yearKeyOf(y.startDate), feesDemandedPaise: ie.feesDemandedPaise, feesCollectedPaise: ie.feesCollectedPaise, scholarshipsDisbursedPaise: ie.scholarshipsDisbursedPaise, salariesPaise: ie.salariesPaise, purchasesPaise: ie.purchasesPaise, /* A number for whoever reads it as one; libraryByHeadPaise says when it was not recorded. */ libraryPaise: ie.libraryByHeadPaise ?? 0, libraryByHeadPaise: ie.libraryByHeadPaise, unheadedPaise: ie.unheadedPaise, depositsReceivedPaise: ie.depositsReceivedPaise, depositsReturnedPaise: ie.depositsReturnedPaise, universityCollectedPaise: ie.universityCollectedPaise, universityPaidOnPaise: ie.universityPaidOnPaise });
  }
  return { years: out };
}

/** The same line of one academic year ("2025-26"), however old; null where the college has no such year (the annual report, 29 December 2026). */
export async function financeOfYear(schoolId: string, academicYear: string) {
  const year = (await db.academicYear.findMany({ where: { schoolId }, orderBy: { startDate: "desc" }, select: { id: true, name: true, startDate: true, endDate: true } })).find((y) => yearKeyOf(y.startDate) === academicYear);
  if (!year) return null;
  const [deposits, university] = await Promise.all([depositBooks(schoolId), universityBooks(schoolId)]);
  return incomeExpense(schoolId, spanOf(year), deposits, university);
}

/** The three-year finance table, for the desk and for the IQAC that files it (NAAC criterion 4, the AICTE disclosure; campaign W-8): totals only, no student. */
export async function financeTableFor(ctx: ActiveContext, years = 3) {
  const d = await collegeDesk(ctx, [...MONEY_READ, "IQAC"]);
  return financeTable(d.schoolId, years);
}

/**
 * THE AUDITOR'S SCHEDULES as sheets: collection against demand, the
 * defaulters, the scholarship receivable by age, income and expense, the
 * finance table, the refundable deposits. Headings in the college's own language.
 */
export async function accountsReport(ctx: ActiveContext, report: "collection" | "defaulters" | "receivable" | "income-expense" | "finance-table" | "deposits", t: Translate): Promise<{ filename: string; csv: string }> {
  const d = await collegeDesk(ctx, MONEY_READ);
  const H = (k: string) => t(`collegeOffice.sheet${k}` as TranslationKey);
  if (report === "finance-table") {
    const f = await financeTable(d.schoolId, 3);
    const headers = [H("Year"), H("Demanded"), H("FromFamilies"), H("Scholarships"), H("Salaries"), H("Purchases"), H("Library"), H("UniversityCollected"), H("UniversityPaidOn"), H("DepositsReceived"), H("DepositsReturned"), H("Unheaded")];
    return { filename: "finance-table.csv", csv: toCsv(f.years.map((y) => ({ [headers[0]!]: y.academicYear, [headers[1]!]: rupeesCell(y.feesDemandedPaise), [headers[2]!]: rupeesCell(y.feesCollectedPaise), [headers[3]!]: rupeesCell(y.scholarshipsDisbursedPaise), [headers[4]!]: rupeesCell(y.salariesPaise), [headers[5]!]: rupeesCell(y.purchasesPaise), [headers[6]!]: y.libraryByHeadPaise === null ? H("NotRecorded") : rupeesCell(y.libraryByHeadPaise), [headers[7]!]: rupeesCell(y.universityCollectedPaise), [headers[8]!]: rupeesCell(y.universityPaidOnPaise), [headers[9]!]: rupeesCell(y.depositsReceivedPaise), [headers[10]!]: rupeesCell(y.depositsReturnedPaise), [headers[11]!]: rupeesCell(y.unheadedPaise) })), headers) };
  }
  if (report === "deposits") {
    const { items } = await depositsList(ctx);
    const headers = [H("Year"), H("Name"), H("StudentCode"), H("DepositPaid"), H("DepositState"), H("DepositStateAmount"), H("DepositKept"), H("LeftOn"), H("ReturnedOn"), H("Reference")];
    const cells = (r: (typeof items)[number]) => [r.year, r.legalName, r.studentCode ?? "", rupeesCell(r.paidPaise), t(`collegeOffice.deposit${r.state}` as TranslationKey), rupeesCell(r.amountPaise), rupeesCell(r.keptPaise), r.leftOnKey ?? "", r.returnedOnKey ?? "", r.reference ?? ""];
    return { filename: "refundable-deposits.csv", csv: toCsv(items.map((r) => Object.fromEntries(cells(r).map((v, i) => [headers[i]!, v]))), headers) };
  }
  const o = await overviewOf(ctx);
  const programmes = new Map((await db.programme.findMany({ where: { schoolId: d.schoolId }, select: { id: true, code: true } })).map((p) => [p.id, p.code]));
  if (report === "collection") {
    const headers = [H("Programme"), H("Term"), H("Demand"), H("Collected"), H("Outstanding")];
    return { filename: "collection-against-demand.csv", csv: toCsv(o.collection.map((r) => ({ [headers[0]!]: r.programmeId ? (programmes.get(r.programmeId) ?? "") : "", [headers[1]!]: r.term, [headers[2]!]: rupeesCell(r.demandPaise), [headers[3]!]: rupeesCell(r.collectedPaise), [headers[4]!]: rupeesCell(r.outstandingPaise) })), headers) };
  }
  if (report === "defaulters") {
    const headers = [H("Name"), H("Overdue"), H("OldestDue")];
    return { filename: "defaulters.csv", csv: toCsv(o.defaulters.map((r) => ({ [headers[0]!]: r.legalName, [headers[1]!]: rupeesCell(r.overduePaise), [headers[2]!]: r.oldestDueKey })), headers) };
  }
  if (report === "receivable") {
    const headers = [H("Bucket"), H("Claims"), H("Receivable")];
    return { filename: "scholarship-receivable-ageing.csv", csv: toCsv(o.receivableAgeing.map((r) => ({ [headers[0]!]: t(`collegeOffice.ageing${r.bucket}` as TranslationKey), [headers[1]!]: r.claims, [headers[2]!]: rupeesCell(r.receivablePaise) })), headers) };
  }
  const headers = [H("Head"), H("Amount")];
  const ie = o.incomeExpense;
  return {
    filename: "income-expense.csv",
    csv: toCsv(
      [
        { [headers[0]!]: H("FromFamilies"), [headers[1]!]: rupeesCell(ie.feesCollectedPaise) },
        { [headers[0]!]: H("Scholarships"), [headers[1]!]: rupeesCell(ie.scholarshipsDisbursedPaise) },
        { [headers[0]!]: H("Purchases"), [headers[1]!]: rupeesCell(ie.purchasesPaise) },
        { [headers[0]!]: H("Salaries"), [headers[1]!]: rupeesCell(ie.payrollGrossPaise) },
        { [headers[0]!]: H("DepositsReceived"), [headers[1]!]: rupeesCell(ie.depositsReceivedPaise) },
        { [headers[0]!]: H("DepositsReturned"), [headers[1]!]: rupeesCell(ie.depositsReturnedPaise) },
        { [headers[0]!]: H("UniversityCollected"), [headers[1]!]: rupeesCell(ie.universityCollectedPaise) },
        { [headers[0]!]: H("UniversityPaidOn"), [headers[1]!]: rupeesCell(ie.universityPaidOnPaise) },
      ],
      headers,
    ),
  };
}
