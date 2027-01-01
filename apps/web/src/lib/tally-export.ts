import "server-only";
import { createHash } from "node:crypto";
import { isCollegeKind, PAYROLL_FROZEN_STATUSES, TALLY_LEDGERS, TALLY_MAX_DAYS, type PayslipLine, type TallyFormat, type TallyLine, type TallyVoucher } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { assertModuleOn, isModuleOn } from "./modules";
import { readJsonArray } from "./json";
import { readReceiptSnapshot } from "./receipt-snapshot";
import { toCsv } from "./csv";
import { addDaysToKey, dateKeyInZone, zonedStartOfDay } from "./dates";
import { depositVouchers } from "./deposits";
import { universityForTally } from "./university-dues";
import type { ActiveContext } from "./session";

/**
 * THE TALLY EXPORT (the risks batch, R-2, 5 October 2026): the fee receipts
 * and refunds of a span, and a locked month's payroll, as vouchers in Tally's
 * XML import shape (packages/contracts v1/tally.ts cites it) or as the same
 * ledger lines in a CSV day book. EXPORT ONLY, and money never touches the
 * platform (decision 0003): this reads what the school recorded and writes a
 * file; nothing is posted anywhere and nothing comes back.
 *
 * THE VOUCHERS.
 *   - A receipt is a Receipt voucher numbered as printed: Cash (cash at the
 *     counter) or Bank (UPI, online, cheque, bank) debited with the amount,
 *     each fee head's ledger ("Fees - Tuition") credited with its share as the
 *     receipt's frozen snapshot states it. At a school a receipt of a
 *     REVERSED payment is left out and counted.
 *   - A refund paid back (DONE) is a Payment voucher: "Fee refunds" debited,
 *     the instrument's ledger credited.
 *   - At a COLLEGE (EXTRA-M12, 23 December 2026) the file follows the bank.
 *     Money that came with nothing due (a payment UNALLOCATED: the surplus of
 *     a scholarship, an online payment for a fee already paid) is a Receipt
 *     voucher crediting "Money held for students", and its refund debits that
 *     ledger. A reversed receipt stays in the file of the day it was issued,
 *     and a Payment voucher the other way stands in the file of the day it was
 *     reversed. So a period's file is the same whenever it is downloaded:
 *     each voucher is picked by the moment it was recorded, which never moves.
 *     A refundable deposit given back to a leaver is a Payment voucher that
 *     debits the ledger its receipt credited, and a day or an amount corrected
 *     later is taken back and written again in the file of the correction.
 *     Money under a head marked as the university's credits "University dues
 *     - <head>", a liability; a refund debits it with the university's part of
 *     what went back, and each payment noted to the university is a Payment
 *     voucher that debits it (29 December 2026).
 *   - A locked payroll month is one Journal voucher: "Salaries and wages"
 *     debited with the gross, "Employer contributions" with the employer's
 *     share; each deduction's liability (PF, ESI, professional tax, TDS, the
 *     advance recovered, other) and the employer's PF and ESI credited, and
 *     "Salaries payable" credited with the net. Every voucher sums to zero or
 *     the export is refused.
 *   - A PAID month (owner-batch-item2b, 27 October 2026) adds a Payment voucher
 *     per payment mode and day the school recorded: "Salaries payable"
 *     debited, "Cash" (cash) or "Bank" (a bank transfer, a cheque, or UPI from
 *     the school's own account) credited, the narration naming the mode and
 *     how many slips. Only once PAID, so the file never shows half a month
 *     settled; a LOCKED month stays the journal alone.
 *
 * WHO: the office (ADMIN) and the college's ACCOUNTS desk; payroll needs the
 * PAYROLL module on. Every file cut is audited with its count, total and the
 * first characters of its SHA-256 — never a name or an amount per person.
 */

export type TallyFile = { filename: string; mime: string; content: string; vouchers: number; skipped: number; totalPaise: number };

function desk(ctx: ActiveContext): { schoolId: string; userId: string } {
  if (!ctx.schoolId || !ctx.role || !["ADMIN", "ACCOUNTS"].includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  return { schoolId: ctx.schoolId, userId: ctx.user.id };
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const rupees = (paise: number) => (paise / 100).toFixed(2);
const ledgerOfMethod = (method: string) => (method === "CASH" ? TALLY_LEDGERS.cash : TALLY_LEDGERS.bank);

/** Tally's XML, one TALLYMESSAGE per voucher; a debit is ISDEEMEDPOSITIVE Yes with a negative AMOUNT. */
export function tallyXml(vouchers: TallyVoucher[]): string {
  const body = vouchers
    .map((v) => {
      const lines = v.lines
        .map((l) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(l.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${l.paise > 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${rupees(-l.paise)}</AMOUNT></ALLLEDGERENTRIES.LIST>`)
        .join("");
      return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${v.type}" ACTION="Create"><DATE>${v.dateKey.replace(/-/g, "")}</DATE><VOUCHERTYPENAME>${v.type}</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(v.number)}</VOUCHERNUMBER><NARRATION>${xml(v.narration)}</NARRATION>${lines}</VOUCHER></TALLYMESSAGE>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC><REQUESTDATA>\n${body}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`;
}

/** The same lines as a day book: a row per ledger line, debit and credit in rupees. */
export function tallyCsv(vouchers: TallyVoucher[]): string {
  const rows = vouchers.flatMap((v) => v.lines.map((l) => ({ date: v.dateKey.split("-").reverse().join("-"), voucher_type: v.type, voucher_number: v.number, ledger: l.ledger, debit: l.paise > 0 ? rupees(l.paise) : "", credit: l.paise < 0 ? rupees(-l.paise) : "", narration: v.narration })));
  return toCsv(rows, ["date", "voucher_type", "voucher_number", "ledger", "debit", "credit", "narration"]);
}

/** Lines with the same ledger added together, the debits first; zero lines dropped. */
function merge(lines: TallyLine[]): TallyLine[] {
  const by = new Map<string, number>();
  for (const l of lines) by.set(l.ledger, (by.get(l.ledger) ?? 0) + l.paise);
  return [...by.entries()].filter(([, p]) => p !== 0).map(([ledger, paise]) => ({ ledger, paise })).sort((a, b) => b.paise - a.paise);
}

function assertBalanced(vouchers: TallyVoucher[]): void {
  for (const v of vouchers) if (v.lines.reduce((a, l) => a + l.paise, 0) !== 0) throw new RuleRefusal("tally.refuseUnbalanced", 409, { number: v.number });
}

async function finish(caller: { schoolId: string; userId: string }, kind: "RECEIPTS" | "PAYROLL", label: string, vouchers: TallyVoucher[], skipped: number, format: TallyFormat, meta: Record<string, unknown>): Promise<TallyFile> {
  assertBalanced(vouchers);
  const school = await db.school.findUniqueOrThrow({ where: { id: caller.schoolId }, select: { code: true } });
  const content = format === "XML" ? tallyXml(vouchers) : tallyCsv(vouchers);
  const totalPaise = vouchers.reduce((a, v) => a + v.lines.filter((l) => l.paise > 0).reduce((b, l) => b + l.paise, 0), 0);
  const sha256 = createHash("sha256").update(content).digest("hex");
  await audit({ schoolId: caller.schoolId, actorUserId: caller.userId, action: "tally.export", targetType: "School", targetId: caller.schoolId, meta: { kind, format, ...meta, vouchers: vouchers.length, skipped, totalPaise, sha256: sha256.slice(0, 12) } });
  return { filename: `${school.code}-tally-${kind.toLowerCase()}-${label}.${format === "XML" ? "xml" : "csv"}`, mime: format === "XML" ? "application/xml" : "text/csv", content, vouchers: vouchers.length, skipped, totalPaise };
}

const RECEIPT = { serial: true, issuedAt: true, snapshotJson: true, payment: { select: { amountPaise: true, method: true, status: true, paidAt: true, reference: true, reversedAt: true, reversalReason: true, allocations: { select: { demandId: true, demand: { select: { label: true } } }, orderBy: { id: "asc" } } } } } as const;

type University = Awaited<ReturnType<typeof universityForTally>>;

function receiptVoucher(r: { serial: string; issuedAt: Date; snapshotJson: string; payment: { amountPaise: number; method: string; paidAt: Date | null; reference: string | null; allocations: { demandId: string; demand: { label: string } }[] } }, zone: string, university: University): TallyVoucher {
  const snap = readReceiptSnapshot(r.snapshotJson, r.payment, r.issuedAt);
  const amount = r.payment.amountPaise;
  const demands = r.payment.allocations.map((a) => ({ id: a.demandId, label: a.demand.label }));
  const heads: TallyLine[] = snap.lines.filter((l) => l.head).flatMap((l) => {
    const theirs = university?.onReceipt(demands, { demandLabel: l.demandLabel, code: l.code, name: l.head, paise: l.amountPaise }) ?? [];
    return [{ ledger: `${TALLY_LEDGERS.feesPrefix}${l.head}`, paise: theirs.reduce((a, u) => a + u.paise, 0) - l.amountPaise }, ...theirs.map((u) => ({ ledger: `${TALLY_LEDGERS.universityPrefix}${u.headName}`, paise: -u.paise }))];
  });
  // A snapshot that does not add up to the amount (an old receipt, a rounding): the rest is "Fees - General".
  const covered = -heads.reduce((a, l) => a + l.paise, 0);
  if (covered !== amount) heads.push({ ledger: `${TALLY_LEDGERS.feesPrefix}General`, paise: -(amount - covered) });
  return { type: "Receipt", number: r.serial, dateKey: dateKeyInZone(r.payment.paidAt ?? r.issuedAt, zone), narration: [`Fee receipt ${r.serial}`, snap.pupil.name, r.payment.reference].filter(Boolean).join(" · "), lines: merge([{ ledger: ledgerOfMethod(r.payment.method), paise: amount }, ...heads]) };
}

/** The receipts issued and refunds paid back from `from` to `to` (the school's days), as vouchers. */
export async function tallyReceipts(ctx: ActiveContext, from: string, to: string, format: TallyFormat): Promise<TallyFile> {
  const caller = desk(ctx);
  if (to < from) throw new RuleRefusal("tally.refuseRange", 422, undefined, "to");
  if (addDaysToKey(from, TALLY_MAX_DAYS) <= to) throw new RuleRefusal("tally.refuseRangeTooLong", 422, { days: TALLY_MAX_DAYS }, "to");
  const { timezone: zone, kind } = await db.school.findUniqueOrThrow({ where: { id: caller.schoolId }, select: { timezone: true, kind: true } });
  const college = isCollegeKind(kind);
  const start = zonedStartOfDay(from, zone);
  const end = zonedStartOfDay(addDaysToKey(to, 1), zone);
  const [receipts, reversed, held, refunds, deposits, university] = await Promise.all([
    db.feeReceipt.findMany({ where: { schoolId: caller.schoolId, issuedAt: { gte: start, lt: end } }, orderBy: [{ issuedAt: "asc" }, { number: "asc" }], select: RECEIPT }),
    college ? db.feeReceipt.findMany({ where: { schoolId: caller.schoolId, payment: { status: "REVERSED", reversedAt: { gte: start, lt: end } } }, orderBy: [{ payment: { reversedAt: "asc" } }, { number: "asc" }], select: RECEIPT }) : [],
    // Recorded at the later of the two: a State's credit is entered after the day it came, an online payment comes after its order was made.
    college ? db.feePayment.findMany({ where: { schoolId: caller.schoolId, status: "UNALLOCATED", paidAt: { lt: end }, createdAt: { lt: end }, OR: [{ paidAt: { gte: start } }, { createdAt: { gte: start } }] }, orderBy: [{ paidAt: "asc" }, { id: "asc" }], select: { id: true, amountPaise: true, method: true, paidAt: true, reference: true, student: { select: { user: { select: { name: true } } } } } }) : [],
    db.feeRefund.findMany({ where: { schoolId: caller.schoolId, status: "DONE", settledAt: { gte: start, lt: end } }, orderBy: { settledAt: "asc" }, select: { id: true, amountPaise: true, settledAt: true, reason: true, payment: { select: { method: true, status: true, receipt: { select: { serial: true } } } } } }),
    college ? depositVouchers(caller.schoolId, start, end) : [],
    college ? universityForTally(caller.schoolId, start, end) : null,
  ]);
  const vouchers: TallyVoucher[] = [];
  let skipped = 0;
  for (const r of receipts) {
    // At a college the reversal is a voucher of its own; one with no day on record could never be given, so its receipt is left out.
    if (r.payment.status === "REVERSED" && !(college && r.payment.reversedAt)) {
      skipped += 1;
      continue;
    }
    vouchers.push(receiptVoucher(r, zone, university));
  }
  for (const p of held) {
    vouchers.push({ type: "Receipt", number: `HELD-${p.id}`, dateKey: dateKeyInZone(p.paidAt!, zone), narration: ["Held for the student, nothing was due", p.student.user.name, p.reference].filter(Boolean).join(" · "), lines: merge([{ ledger: ledgerOfMethod(p.method), paise: p.amountPaise }, { ledger: TALLY_LEDGERS.heldForStudents, paise: -p.amountPaise }]) });
  }
  for (const r of reversed) {
    const given = receiptVoucher(r, zone, university);
    vouchers.push({ type: "Payment", number: `REVERSAL-${r.serial}`, dateKey: dateKeyInZone(r.payment.reversedAt!, zone), narration: [`Fee receipt ${r.serial} reversed`, r.payment.reversalReason].filter(Boolean).join(": "), lines: merge(given.lines.map((l) => ({ ledger: l.ledger, paise: -l.paise }))) });
  }
  for (const f of refunds) {
    const against = college && f.payment.status === "UNALLOCATED" ? TALLY_LEDGERS.heldForStudents : TALLY_LEDGERS.feeRefunds;
    const theirs = university?.onRefund(f.id) ?? [];
    vouchers.push({ type: "Payment", number: `REFUND-${f.payment.receipt?.serial ?? f.id}`, dateKey: dateKeyInZone(f.settledAt!, zone), narration: `Fee refund${f.payment.receipt ? ` on ${f.payment.receipt.serial}` : ""}: ${f.reason}`, lines: merge([{ ledger: against, paise: f.amountPaise - theirs.reduce((a, u) => a + u.paise, 0) }, ...theirs.map((u) => ({ ledger: `${TALLY_LEDGERS.universityPrefix}${u.headName}`, paise: u.paise })), { ledger: ledgerOfMethod(f.payment.method), paise: -f.amountPaise }]) });
  }
  for (const v of deposits) {
    const number = `DEPOSIT-${v.studentCode}${v.nth > 1 ? `-${v.nth}` : ""}`;
    const sign = v.back ? -1 : 1;
    const lines = v.heads.map((h) => ({ ledger: h.name ? `${TALLY_LEDGERS.feesPrefix}${h.name}` : `${TALLY_LEDGERS.feesPrefix}General`, paise: sign * h.paise }));
    vouchers.push({ type: v.back ? "Receipt" : "Payment", number: v.back ? `REVERSAL-${number}` : number, dateKey: v.dayKey, narration: [v.back ? "Deposit given back, entry corrected" : "Deposit given back", v.legalName, v.reference].filter(Boolean).join(" · "), lines: merge([...lines, { ledger: TALLY_LEDGERS.bank, paise: -lines.reduce((a, l) => a + l.paise, 0) }]) });
  }
  for (const v of university?.vouchers ?? []) {
    const back = v.takenBackOn !== null;
    const paise = back ? -v.paise : v.paise;
    vouchers.push({ type: back ? "Receipt" : "Payment", number: `${back ? "REVERSAL-" : ""}UNIVERSITY-${v.id}`, dateKey: v.takenBackOn ?? v.paidOn, narration: [back ? "Payment to the university taken back" : "Paid to the university", v.year, v.reference].join(" · "), lines: merge([{ ledger: `${TALLY_LEDGERS.universityPrefix}${v.headName}`, paise }, { ledger: TALLY_LEDGERS.bank, paise: -paise }]) });
  }
  return finish(caller, "RECEIPTS", `${from}-to-${to}`, vouchers, skipped, format, { from, to, refunds: refunds.length, held: held.length, reversals: reversed.length, ...(college ? { deposits: deposits.length } : {}), ...(university ? { university: university.vouchers.length } : {}) });
}

const DEDUCTION_LEDGER: Record<string, string> = {
  PF_EMPLOYEE: TALLY_LEDGERS.pfPayable,
  PF_EMPLOYEE_ARREARS: TALLY_LEDGERS.pfPayable,
  ESI_EMPLOYEE: TALLY_LEDGERS.esiPayable,
  PT: TALLY_LEDGERS.ptPayable,
  TDS: TALLY_LEDGERS.tdsPayable,
  ADVANCE: TALLY_LEDGERS.staffAdvances,
  OTHER_DEDUCTION: TALLY_LEDGERS.otherDeductions,
  PF_EMPLOYER: TALLY_LEDGERS.pfPayable,
  PF_EMPLOYER_ARREARS: TALLY_LEDGERS.pfPayable,
  ESI_EMPLOYER: TALLY_LEDGERS.esiPayable,
};

/** How a salary payment voucher's narration names its mode. */
const PAID_BY: Record<string, string> = { BANK: "bank transfer", UPI: "UPI", CHEQUE: "cheque", CASH: "cash" };

/** A locked payroll month as one Journal voucher, and once PAID the payments as Payment vouchers. Refused for a run not locked (its figures may still move). */
export async function tallyPayroll(ctx: ActiveContext, month: string, format: TallyFormat): Promise<TallyFile> {
  const caller = desk(ctx);
  await assertModuleOn(caller.schoolId, "PAYROLL");
  const run = await db.payrollRun.findUnique({ where: { schoolId_month: { schoolId: caller.schoolId, month } }, select: { id: true, status: true, lockedAt: true, slips: { select: { linesJson: true, grossPaise: true, employerPaise: true, netPaise: true } } } });
  if (!run) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (!(PAYROLL_FROZEN_STATUSES as readonly string[]).includes(run.status)) throw new RuleRefusal("tally.refuseNotLocked", 409, { month });
  const lines: TallyLine[] = [];
  for (const s of run.slips) {
    lines.push({ ledger: TALLY_LEDGERS.salaries, paise: s.grossPaise });
    if (s.employerPaise) lines.push({ ledger: TALLY_LEDGERS.employerContributions, paise: s.employerPaise });
    for (const l of readJsonArray<PayslipLine>(s.linesJson)) {
      if (l.kind === "EARNING" || !l.paise) continue;
      lines.push({ ledger: DEDUCTION_LEDGER[l.code] ?? TALLY_LEDGERS.otherDeductions, paise: -l.paise });
    }
    lines.push({ ledger: TALLY_LEDGERS.salariesPayable, paise: -s.netPaise });
  }
  // The last day of the month: when the salary is booked.
  const last = addDaysToKey(`${addDaysToKey(`${month}-28`, 4).slice(0, 7)}-01`, -1);
  const vouchers: TallyVoucher[] = run.slips.length ? [{ type: "Journal", number: `PAYROLL-${month}`, dateKey: last, narration: `Salaries for ${month}, ${run.slips.length} payslips (locked run)`, lines: merge(lines) }] : [];
  let payments = 0;
  if (run.status === "PAID") {
    // The school's own record of how it paid (salary-payments.ts): one Payment voucher per mode and day.
    const paid = await db.salaryPayment.findMany({ where: { schoolId: caller.schoolId, runId: run.id, voidedAt: null }, orderBy: [{ paidOnKey: "asc" }, { mode: "asc" }], select: { mode: true, paidOnKey: true, amountPaise: true } });
    const groups = new Map<string, { mode: string; day: string; paise: number; count: number }>();
    for (const p of paid) {
      const k = `${p.paidOnKey}|${p.mode}`;
      const g = groups.get(k) ?? { mode: p.mode, day: p.paidOnKey, paise: 0, count: 0 };
      g.paise += p.amountPaise;
      g.count += 1;
      groups.set(k, g);
    }
    for (const g of groups.values()) {
      vouchers.push({ type: "Payment", number: `SALPAY-${month}-${g.day.replace(/-/g, "")}-${g.mode}`, dateKey: g.day, narration: `Salaries for ${month} paid by ${PAID_BY[g.mode] ?? g.mode}, ${g.count} payslip${g.count === 1 ? "" : "s"}`, lines: merge([{ ledger: TALLY_LEDGERS.salariesPayable, paise: g.paise }, { ledger: ledgerOfMethod(g.mode), paise: -g.paise }]) });
    }
    payments = paid.length;
  }
  return finish(caller, "PAYROLL", month, vouchers, 0, format, { month, payslips: run.slips.length, payments });
}

/** What the export page offers: the locked payroll months (when PAYROLL is on) and the school's today. */
export async function tallyChoices(ctx: ActiveContext): Promise<{ payrollOn: boolean; lockedMonths: string[]; today: string; college: boolean; universityHeads: string[] }> {
  const caller = desk(ctx);
  const [on, school] = await Promise.all([isModuleOn(caller.schoolId, "PAYROLL"), db.school.findUniqueOrThrow({ where: { id: caller.schoolId }, select: { timezone: true, kind: true } })]);
  const runs = on ? await db.payrollRun.findMany({ where: { schoolId: caller.schoolId, status: { in: [...PAYROLL_FROZEN_STATUSES] } }, orderBy: { month: "desc" }, take: 24, select: { month: true } }) : [];
  const college = isCollegeKind(school.kind);
  const universityHeads = college ? (await db.feeHead.findMany({ where: { schoolId: caller.schoolId, kind: "UNIVERSITY" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }], select: { name: true } })).map((h) => h.name) : [];
  return { payrollOn: on, lockedMonths: runs.map((r) => r.month), today: dateKeyInZone(new Date(), school.timezone), college, universityHeads };
}
