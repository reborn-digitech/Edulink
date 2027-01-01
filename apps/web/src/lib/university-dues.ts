import "server-only";
import { db } from "./db";
import { AccessError, RuleRefusal } from "./access-error";
import { audit } from "./audit";
import { cautionOn, withCarriedDeposits } from "./college-admissions";
import { collegeDesk, MONEY_READ, MONEY_WRITE, officeUserIds, type Desk } from "./college-office";
import { currentAcademicYear } from "./academic-year";
import { dateKeyInZone, isDateKey, todayKey } from "./dates";
import { dateToDay, foldCredits, type DemandLine } from "./fees";
import { holdOn, holdPlain, receiptLineKey, shareOut, SPLIT_PAYMENT, type DemandHold, type SplitAllocation } from "./fee-splits";
import { readJson } from "./json";
import { safePaise } from "./safe-paise";
import type { ActiveContext } from "./session";

/**
 * MONEY COLLECTED FOR THE UNIVERSITY (EXTRA-M16, 24 December 2026). A student of an affiliated college pays the
 * university through the college: its yearly share, its enrolment, eligibility or examination fee. Under a head of the
 * kind UNIVERSITY that money is not the college's income, and this file says, for each year and head, what was asked,
 * what came in, what was paid on and what is still to be paid on.
 *
 * What came in is what the receipts gave these heads (fee-splits.ts), so the page, the income sheet and the file for
 * Tally say one thing and a concession given later moves nothing that was paid before it. A balance carried into the
 * next year keeps its university part, which is counted for the year it was first asked in. A demand cancelled or let go
 * asks no more than was paid on it. A seat given up keeps the university's share of the fee that was not given back.
 *
 * The payments to the university are notes (UniversityRemittance): a day, a reference and an amount. Nothing is paid
 * here (decision 0003). A wrong note is taken back with the reason and noted again, never edited.
 */

/** The university's part of one line of a demand: what is asked under a head of its own, or what it still lacked on a balance carried here. */
type Part = { yearId: string; headId: string; paise: number; /** Asked on this demand first, not carried into it. */ own: boolean };
type Slot = { line: number; part: Part | null; deposit: boolean };
const DEMAND = { id: true, studentMembershipId: true, academicYearId: true, status: true, netPaise: true, paidPaise: true, linesJson: true } as const;
const total = (xs: readonly number[]) => xs.reduce((a, x) => a + x, 0);

/** How many terms' receipts are read at once: a longer read of them does not end within the database's time for one. */
const RECEIPTS_AT_ONCE = 500;

const headsOf = async (schoolId: string) => new Map((await db.feeHead.findMany({ where: { schoolId, kind: "UNIVERSITY" }, select: { id: true, name: true } })).map((h) => [h.id, h.name]));

/** A demand that nobody is asked to pay any more: only what was paid on it counts. */
const letGo = (status: string) => status === "WAIVED" || status === "CANCELLED";

/**
 * Every demand the university's part can be on, with what its heads hold. A seat's whose refund was recorded is read
 * whole, its other terms too: that refund gives the deposit back first, whichever term it was cut from
 * (college-admissions.ts recordRefund cuts the newest payment), and only the rest of it out of the fees.
 */
async function universityLedger(schoolId: string, heads: ReadonlyMap<string, string>) {
  const seats = new Map((await db.collegeApplication.findMany({ where: { schoolId, status: "REFUNDED", admittedMembershipId: { not: null } }, select: { admittedMembershipId: true, refundReference: true, refundPaise: true } })).map((r) => [r.admittedMembershipId!, r]));
  const [rows, cautionHeads, school, refunds, changed] = await Promise.all([
    db.feeDemand.findMany({
      where: { schoolId, OR: [...[...heads.keys(), '"code":"OB"'].map((text) => ({ linesJson: { contains: text } })), { studentMembershipId: { in: [...seats.keys()] } }] },
      select: { ...DEMAND, allocations: { select: { id: true, amountPaise: true, payment: { select: { id: true, status: true, paidAt: true, clientId: true } } } } },
    }),
    db.feeHead.findMany({ where: { schoolId, kind: "CAUTION_DEPOSIT" }, select: { id: true } }),
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } }),
    db.feeRefund.findMany({ where: { schoolId, status: { not: "FAILED" } }, select: { paymentId: true } }),
    // A concession taken back, refused or sent back to the principal takes its credit line with it: the receipts alone show it was there.
    db.feeConcession.findMany({ where: { schoolId, OR: [{ revokedAt: { not: null } }, { approvalStatus: { not: "APPROVED" } }] }, select: { studentMembershipId: true } }),
  ]);
  const caution = new Set(cautionHeads.map((h) => h.id));
  // The receipts are read only where they can say something else than the term's own lines (holdPlain).
  const [refunded, unsteady] = [new Set(refunds.map((r) => r.paymentId)), new Set(changed.map((c) => c.studentMembershipId))];
  const byReceipts = rows.filter((d) => seats.has(d.studentMembershipId) || unsteady.has(d.studentMembershipId) || d.linesJson.includes('"creditOn"') || d.linesJson.includes('"code":"OB"') || d.allocations.some((a) => refunded.has(a.payment.id))).map((d) => d.id);
  const receipts = new Map(byReceipts.map((id) => [id, [] as SplitAllocation[]]));
  for (let i = 0; i < byReceipts.length; i += RECEIPTS_AT_ONCE)
    for (const { demandId, ...a } of await db.feeAllocation.findMany({ where: { schoolId, demandId: { in: byReceipts.slice(i, i + RECEIPTS_AT_ONCE) } }, select: { id: true, demandId: true, amountPaise: true, payment: { select: SPLIT_PAYMENT } } })) receipts.get(demandId)!.push(a);
  const demands = await withCarriedDeposits(schoolId, rows, caution);
  type Demand = (typeof demands)[number];
  const byId = new Map(demands.map((d) => [d.id, d]));
  const ofSeat = (r: { reason: string }, student: string) => seats.get(student)?.refundReference === r.reason;

  type Read = { lines: DemandLine[]; slots: Slot[]; toSlots: (line: number, paise: number) => [number, number][] };
  const read = new Map<string, Read>();
  const held = new Map<string, DemandHold>();
  /** The university's parts of a demand, a carried balance's read back to the demand it came from. */
  const readOf = (d: Demand): Read => {
    const had = read.get(d.id);
    if (had) return had;
    const lines = foldCredits(readJson<DemandLine[]>(d.linesJson, []));
    const slots: Slot[] = [];
    const on = new Map<number, { whole: number; parts: number[]; rest: number }>();
    lines.forEach((l, line) => {
      const whole = l.grossPaise - l.concessionPaise;
      if (heads.has(l.headId)) {
        slots.push({ line, deposit: false, part: { yearId: d.academicYearId, headId: l.headId, paise: whole, own: true } });
        return void on.set(line, { whole: 0, parts: [], rest: slots.length - 1 });
      }
      // A carried balance's line holds the id of the demand it came from in place of a head's (fees-reports.ts).
      const from = l.code === "OB" && l.headId !== d.id ? byId.get(l.headId) : undefined;
      const parts: number[] = [];
      if (from && whole > 0) {
        const old = readOf(from).slots;
        const hold = holdOf(from).hold;
        const lacks = old.map((s, i) => (s.part ? Math.max(0, s.part.paise - hold[i]!) : 0));
        const carried = total(lacks) > whole ? shareOut(lacks, whole) : lacks;
        old.forEach((s, i) => {
          if (carried[i]! > 0) parts.push(slots.push({ line, deposit: false, part: { ...s.part!, own: false, paise: carried[i]! } }) - 1);
        });
      }
      slots.push({ line, deposit: caution.has(l.headId), part: null });
      on.set(line, { whole, parts, rest: slots.length - 1 });
    });
    const made: Read = {
      lines,
      slots,
      toSlots: (line, paise) => {
        const at = on.get(line)!;
        let left = paise;
        const shares = at.parts.map((slot): [number, number] => {
          const share = Math.min(left, Math.round((paise * slots[slot]!.part!.paise) / at.whole));
          left -= share;
          return [slot, share];
        });
        return [...shares, [at.rest, left]];
      },
    };
    read.set(d.id, made);
    return made;
  };
  const holdOf = (d: Demand): DemandHold => {
    const had = held.get(d.id);
    if (had) return had;
    const { slots, toSlots } = readOf(d);
    // A demand with a paid total and no payment behind it (a sample's) is shared over its lines, as an old payment is.
    const sample = d.allocations.length === 0 && d.paidPaise > 0;
    const byReceipt = receipts.get(d.id);
    if (!byReceipt && !sample) {
      const plain = holdPlain(d, slots.length, toSlots);
      held.set(d.id, plain);
      return plain;
    }
    const seatRefunds = new Set((byReceipt ?? []).flatMap((a) => a.payment.refunds.filter((r) => ofSeat(r, d.studentMembershipId)).map((r) => r.id)));
    const alone: SplitAllocation[] = sample ? [{ id: d.id, amountPaise: d.paidPaise, payment: { id: d.id, status: "PAID", amountPaise: d.paidPaise, method: "", reference: null, paidAt: null, clientId: null, receipt: null, allocations: [], refunds: [] } }] : (byReceipt ?? []);
    const now = holdOn({ linesJson: d.linesJson, allocations: alone }, (at) => dateKeyInZone(at, school.timezone), { slots: slots.map((s) => s.line), toSlots, aside: seatRefunds });
    held.set(d.id, now);
    return now;
  };

  // The refund of a seat given up, over all its terms at once.
  const bySeat = new Map<string, Demand[]>();
  for (const d of demands) if (seats.has(d.studentMembershipId)) bySeat.set(d.studentMembershipId, [...(bySeat.get(d.studentMembershipId) ?? []), d]);
  for (const [student, own] of bySeat) {
    const holds = own.map((d) => ({ h: holdOf(d), slots: readOf(d).slots }));
    const cut = holds.map(({ h }) => total(h.aside.map((c) => c.paise)));
    if (total(cut) === 0) {
      // A refund recorded before it was written on the ledger (TA-079): no term says what went back, so nothing is counted.
      if ((seats.get(student)!.refundPaise ?? 0) > 0) for (const { h } of holds) h.hold.fill(0);
      continue;
    }
    const deposits = holds.map(({ h, slots }) => total(h.hold.filter((_, i) => slots[i]!.deposit)));
    let back = Math.min(total(cut), total(deposits));
    const givenBack = cut.map((c, i) => {
      const x = Math.min(c, deposits[i]!, back);
      back -= x;
      return x;
    });
    holds.forEach(({ h, slots }, i) => {
      const elsewhere = Math.min(back, cut[i]! - givenBack[i]!);
      back -= elsewhere;
      const fees = h.hold.map((x, s) => (slots[s]!.deposit ? 0 : x));
      const gone = shareOut(fees, Math.min(total(fees), cut[i]! - givenBack[i]! - elsewhere));
      const left = [...gone];
      for (const c of h.aside) {
        let room = c.paise;
        const took = h.took.get(c.refundId) ?? h.hold.map(() => 0);
        left.forEach((x, s) => {
          const y = Math.min(x, room);
          left[s]! -= y;
          room -= y;
          took[s]! += y;
        });
        h.took.set(c.refundId, took);
      }
      gone.forEach((x, s) => (h.hold[s]! -= x));
      h.cut = true;
    });
  }
  return { demands, byId, seats, caution, readOf, holdOf, zone: school.timezone };
}

export type UniversityBooks = {
  /**
   * The university's part of a year's fee demands, and of what was paid on them: what stands inside "Demanded" and
   * "Collected". `letGoPaise` is its part of balances that were let go: "Demanded" holds them whole, nobody owes them.
   */
  inFees: (academicYearId: string) => { demandedPaise: number; collectedPaise: number; letGoPaise: number };
  /** What came in for the university between two moments: out of what families paid, and out of scholarships. */
  received: (from: Date, to: Date) => { familiesPaise: number; scholarshipsPaise: number };
  /** What was paid on to the university between two days, by the notes that stand. */
  paidOn: (fromKey: string, toKey: string) => number;
};

/**
 * The university's money inside the ledger, for the income sheet and the finance table: what each payment's receipt gave
 * its heads, on the day it came. Where a scholarship paid a part of the demand, the university's money is taken out of
 * what the family paid first, after the deposit, and only what that does not cover out of the scholarship.
 */
export async function universityBooks(schoolId: string): Promise<UniversityBooks> {
  const nothing = { demandedPaise: 0, collectedPaise: 0, letGoPaise: 0 };
  const heads = await headsOf(schoolId);
  if (!heads.size) return { inFees: () => nothing, received: () => ({ familiesPaise: 0, scholarshipsPaise: 0 }), paidOn: () => 0 };
  const [ledger, notes] = await Promise.all([universityLedger(schoolId, heads), db.universityRemittance.findMany({ where: { schoolId, voidedAt: null }, select: { paidOn: true, amountPaise: true } })]);
  const inFees = new Map<string, typeof nothing>();
  const received: { at: Date; paise: number; scholarship: boolean }[] = [];
  for (const d of ledger.demands) {
    const { slots } = ledger.readOf(d);
    if (!slots.some((s) => s.part)) continue;
    const h = ledger.holdOf(d);
    const ours = (xs: readonly number[]) => total(xs.filter((_, i) => slots[i]!.part));
    const share = ours(h.hold);
    if (d.status !== "CARRIED" && d.status !== "CANCELLED") {
      const year = inFees.get(d.academicYearId) ?? nothing;
      const asked = total(slots.map((s) => s.part?.paise ?? 0));
      const owed = letGo(d.status) ? Math.min(asked, share) : asked;
      inFees.set(d.academicYearId, { demandedPaise: year.demandedPaise + owed, collectedPaise: year.collectedPaise + share, letGoPaise: year.letGoPaise + asked - owed });
    }
    if (share <= 0) continue;
    // A payment wholly given back is REFUNDED: where it was a seat's deposit that went back out of it, what it had brought the university stays.
    const inOrder = d.allocations.filter((a) => (a.payment.status === "PAID" || (h.cut && a.payment.status === "REFUNDED")) && a.payment.paidAt && (a.amountPaise > 0 || h.cut)).sort((a, b) => a.payment.paidAt!.getTime() - b.payment.paidAt!.getTime() || a.id.localeCompare(b.id));
    const isScholarship = (a: (typeof inOrder)[number]) => a.payment.clientId?.startsWith("scholarship-") ?? false;
    const scholarships = inOrder.filter(isScholarship);
    const families = inOrder.filter((a) => !isScholarship(a));
    const amounts = (list: typeof inOrder) => list.map((a) => a.amountPaise);
    const put = (list: typeof inOrder, shares: readonly number[]) => list.forEach((a, i) => shares[i]! > 0 && received.push({ at: a.payment.paidAt!, paise: shares[i]!, scholarship: isScholarship(a) }));
    if (!inOrder.length) continue;
    if (!h.cut && !(families.length && scholarships.length)) {
      put(inOrder, inOrder.map((a) => ours(h.brought.get(a.id) ?? [])));
      continue;
    }
    const paid = total(amounts(families));
    // A given-up seat's deposit went back inside its refund, and the deposits' books leave it out.
    const deposit = ledger.seats.has(d.studentMembershipId) ? 0 : Math.min(cautionOn(d, ledger.caution), paid);
    const fromFamilies = scholarships.length ? Math.min(share, paid - deposit) : share;
    // By what is left of each payment; where the refund left nothing on this term, by the last of them.
    const weights = (list: typeof inOrder) => (total(amounts(list)) > 0 ? amounts(list) : list.map((_, i) => (i === list.length - 1 ? 1 : 0)));
    put(families, shareOut(weights(families), fromFamilies));
    put(scholarships, shareOut(weights(scholarships), share - fromFamilies));
  }
  const sum = (from: Date, to: Date, scholarship: boolean) => total(received.filter((r) => r.scholarship === scholarship && r.at >= from && r.at <= to).map((r) => r.paise));
  return {
    inFees: (yearId) => inFees.get(yearId) ?? nothing,
    received: (from, to) => ({ familiesPaise: sum(from, to, false), scholarshipsPaise: sum(from, to, true) }),
    paidOn: (from, to) => total(notes.filter((n) => n.paidOn >= from && n.paidOn <= to).map((n) => safePaise(n.amountPaise))),
  };
}

export type UniversityVoucher = { id: string; headName: string; year: string; paidOn: string; reference: string; paise: number; /** Set where the note was taken back after it stood in a file. */ takenBackOn: string | null };
type HeadShare = { headName: string; paise: number };

/**
 * The university's money for the file for Tally (tally-export.ts); null where no head is marked as the university's and no
 * payment to it was noted or taken back in the span (a head may lose its mark once its payments are taken back).
 * `onReceipt` gives, out of the paise one line of a receipt took, what each head of the university had: all of it on such
 * a head, its share on a balance carried from an earlier year; `onRefund` what went back out of each. A note taken back is
 * not in the span it was recorded in when it was taken back in that span too; taken back later, its file is with the
 * accountant already and stays as it was, and the span it was taken back in has the entry the other way.
 */
export async function universityForTally(schoolId: string, from: Date, to: Date): Promise<{ onReceipt: (demands: readonly { id: string; label: string }[], line: { demandLabel: string; code: string; name: string; paise: number }) => HeadShare[]; onRefund: (refundId: string) => HeadShare[]; vouchers: UniversityVoucher[] } | null> {
  const heads = await headsOf(schoolId);
  const notes = await db.universityRemittance.findMany({ where: { schoolId, OR: [{ createdAt: { gte: from, lt: to } }, { voidedAt: { gte: from, lt: to } }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { head: { select: { name: true } }, year: { select: { name: true } } } });
  if (!heads.size && !notes.length) return null;
  // A cancelled demand too: a receipt of it stays in its month's file.
  const ledger = await universityLedger(schoolId, heads);
  const back = new Map<string, HeadShare[]>();
  for (const d of ledger.demands) {
    const { slots } = ledger.readOf(d);
    for (const [refundId, took] of ledger.holdOf(d).took) {
      const shares = took.flatMap((paise, i) => (paise > 0 && slots[i]!.part ? [{ headName: heads.get(slots[i]!.part!.headId)!, paise }] : []));
      if (shares.length) back.set(refundId, [...(back.get(refundId) ?? []), ...shares]);
    }
  }
  const voucher = (n: (typeof notes)[number], takenBackOn: string | null): UniversityVoucher => ({ id: n.id, headName: n.head.name, year: n.year.name, paidOn: n.paidOn, reference: n.reference, paise: safePaise(n.amountPaise), takenBackOn });
  return {
    onReceipt: (on, line) => {
      const has = on.flatMap((x) => {
        const d = ledger.byId.get(x.id);
        const at = d ? ledger.readOf(d).lines.findIndex((l) => receiptLineKey(l) === receiptLineKey(line)) : -1;
        return at < 0 ? [] : [{ label: x.label, read: ledger.readOf(d!), at }];
      });
      const mine = has.find((x) => x.label === line.demandLabel) ?? has[0];
      if (!mine) return [];
      return mine.read.toSlots(mine.at, line.paise).flatMap(([slot, paise]) => {
        const part = mine.read.slots[slot]!.part;
        return part && paise > 0 ? [{ headName: heads.get(part.headId)!, paise }] : [];
      });
    },
    onRefund: (refundId) => back.get(refundId) ?? [],
    vouchers: notes.flatMap((n) => {
      const recordedHere = n.createdAt >= from && n.createdAt < to;
      const backHere = n.voidedAt !== null && n.voidedAt >= from && n.voidedAt < to;
      if (recordedHere === backHere) return [];
      return [voucher(n, backHere ? dateKeyInZone(n.voidedAt!, ledger.zone) : null)];
    }),
  };
}

/* -------------------------------------------------------------------------- */
/* The page: a year's dues by head, and the payments noted                     */
/* -------------------------------------------------------------------------- */

/** What the accounts office alone writes, these payments and the year's accounts by head; the college office does where nobody holds the accounts desk, or nobody could. */
export async function mayNote(d: Desk): Promise<boolean> {
  if (d.role === "ACCOUNTS") return true;
  return d.role === "ADMIN" && (await officeUserIds(d.schoolId, ["ACCOUNTS"])).length === 0;
}

export async function universityDues(ctx: ActiveContext, academicYearId?: string) {
  const d = await collegeDesk(ctx, MONEY_READ);
  const [years, heads, current, canNote] = await Promise.all([
    db.academicYear.findMany({ where: { schoolId: d.schoolId }, orderBy: [{ startDate: "desc" }, { id: "asc" }], select: { id: true, name: true } }),
    db.feeHead.findMany({ where: { schoolId: d.schoolId, kind: "UNIVERSITY" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }], select: { id: true, name: true, retiredAt: true } }),
    currentAcademicYear(d.schoolId),
    mayNote(d),
  ]);
  if (academicYearId && !years.some((y) => y.id === academicYearId)) throw new AccessError("fees.notFound", "NOT_FOUND");
  const year = years.find((y) => y.id === (academicYearId ?? current?.id)) ?? null;
  if (!year || !heads.length) return { year, years, heads: [], notes: [], canNote };
  const [ledger, rows] = await Promise.all([
    universityLedger(d.schoolId, new Map(heads.map((h) => [h.id, h.name]))),
    db.universityRemittance.findMany({ where: { schoolId: d.schoolId, academicYearId: year.id }, orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }, { id: "asc" }] }),
  ]);
  type Student = { asked: number; got: number; /** A term that asks it is still unpaid, or none is left that could be. */ open: boolean; closed: boolean };
  const asked = new Map<string, Map<string, Student>>();
  for (const x of ledger.demands) {
    const { slots } = ledger.readOf(x);
    const { hold } = ledger.holdOf(x);
    slots.forEach(({ part: p, line }, i) => {
      if (!p || p.yearId !== year.id) return;
      const got = hold[i]!;
      // Asked where it was asked first. What is let go is asked no more: of a carried balance that is taken off the year it came from.
      const from = p.own ? null : ledger.byId.get(ledger.readOf(x).lines[line]!.headId);
      const now = p.own ? (letGo(x.status) ? Math.min(p.paise, got) : p.paise) : letGo(x.status) && from?.status === "CARRIED" ? got - p.paise : 0;
      const students = asked.get(p.headId) ?? new Map<string, Student>();
      const s = students.get(x.studentMembershipId) ?? { asked: 0, got: 0, open: false, closed: false };
      const open = (x.status === "OPEN" || x.status === "PART") && p.paise > got;
      students.set(x.studentMembershipId, { asked: s.asked + now, got: s.got + got, open: s.open || open, closed: s.closed || (!open && x.status !== "CARRIED") });
      asked.set(p.headId, students);
    });
  }
  const notes = rows.map((n) => ({ id: n.id, headId: n.headId, headName: heads.find((h) => h.id === n.headId)?.name ?? "", amountPaise: safePaise(n.amountPaise), students: n.students, paidOn: n.paidOn, reference: n.reference, note: n.note, voided: n.voidedAt !== null, voidReason: n.voidReason }));
  return {
    year,
    years,
    heads: heads.flatMap((h) => {
      const students = [...(asked.get(h.id)?.values() ?? [])].filter((s) => s.asked > 0 || s.got > 0);
      const askedPaise = total(students.map((s) => s.asked));
      const collectedPaise = total(students.map((s) => s.got));
      const paidOnPaise = total(notes.filter((n) => n.headId === h.id && !n.voided).map((n) => n.amountPaise));
      if (h.retiredAt && !students.length && !paidOnPaise) return [];
      return [{ headId: h.id, name: h.name, askedPaise, students: students.length, studentsPaid: students.filter((s) => s.got >= s.asked || (s.closed && !s.open)).length, collectedPaise, paidOnPaise, leftPaise: Math.max(0, collectedPaise - paidOnPaise), aheadPaise: Math.max(0, paidOnPaise - collectedPaise) }];
    }),
    notes,
    canNote,
  };
}

export async function noteRemittance(ctx: ActiveContext, input: { academicYearId: string; headId: string; amountPaise: number; students?: number | null; paidOn: string; reference: string; note?: string }): Promise<{ id: string }> {
  const d = await collegeDesk(ctx, MONEY_WRITE);
  if (!(await mayNote(d))) throw new AccessError("collegeOffice.refuseUniversityAccounts");
  const year = await db.academicYear.findFirst({ where: { id: input.academicYearId, schoolId: d.schoolId }, select: { id: true, name: true, startDate: true, school: { select: { timezone: true } } } });
  if (!year) throw new AccessError("fees.notFound", "NOT_FOUND");
  if (!isDateKey(input.paidOn) || input.paidOn > todayKey(year.school.timezone)) throw new RuleRefusal("collegeOffice.refuseUniversityPaidOn", 422, undefined, "paidOn");
  // A year typed wrongly would put the payment into another year's books: a fee may be paid on before its year begins, not by more than a year.
  const first = dateToDay(year.startDate);
  if (input.paidOn < `${Number(first.slice(0, 4)) - 1}${first.slice(4)}`) throw new RuleRefusal("collegeOffice.refuseUniversityPaidOnEarly", 422, { year: year.name }, "paidOn");
  const reference = input.reference.trim();
  if (!reference) throw new RuleRefusal("collegeOffice.refuseUniversityReference", 422, undefined, "reference");
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) throw new RuleRefusal("fees.refuseAmount", 422, undefined, "amount");
  const key = { schoolId: d.schoolId, academicYearId: year.id, headId: input.headId, paidOn: input.paidOn, reference };
  const said = { amountPaise: BigInt(input.amountPaise), students: input.students ?? null, note: (input.note ?? "").trim() };
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // The head keeps its kind while a payment stands on it (fees.ts saveHead), and two presses at once take turns here.
    await tx.$queryRaw`SELECT "id" FROM "FeeHead" WHERE "id" = ${input.headId} AND "schoolId" = ${d.schoolId} FOR UPDATE`;
    if (!(await tx.feeHead.findFirst({ where: { id: input.headId, schoolId: d.schoolId, kind: "UNIVERSITY" }, select: { id: true } }))) throw new RuleRefusal("collegeOffice.refuseUniversityHead", 422, undefined, "headId");
    const stands = await tx.universityRemittance.findFirst({ where: { ...key, voidedAt: null }, select: { id: true, amountPaise: true, students: true, note: true } });
    if (stands) {
      if (stands.amountPaise === said.amountPaise && stands.students === said.students && stands.note === said.note) return { id: stands.id };
      throw new RuleRefusal("collegeOffice.refuseUniversityNoted", 409, undefined, "reference");
    }
    const row = await tx.universityRemittance.create({ data: { ...key, ...said, createdByUserId: d.userId }, select: { id: true } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.universityPaid", targetType: "UniversityRemittance", targetId: row.id, meta: { academicYearId: year.id, headId: input.headId, amountPaise: input.amountPaise, paidOn: input.paidOn, reference } }, tx);
    return row;
  });
}

export async function voidRemittance(ctx: ActiveContext, id: string, input: { reason: string }): Promise<{ id: string }> {
  const d = await collegeDesk(ctx, MONEY_WRITE);
  if (!(await mayNote(d))) throw new AccessError("collegeOffice.refuseUniversityAccounts");
  const reason = input.reason.trim();
  if (reason.length < 3) throw new RuleRefusal("fees.refuseReason", 422, undefined, "reason");
  const row = await db.universityRemittance.findFirst({ where: { id, schoolId: d.schoolId }, select: { id: true, amountPaise: true, paidOn: true, reference: true } });
  if (!row) throw new AccessError("fees.notFound", "NOT_FOUND");
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const moved = await tx.universityRemittance.updateMany({ where: { id, schoolId: d.schoolId, voidedAt: null }, data: { voidedAt: new Date(), voidedByUserId: d.userId, voidReason: reason } });
    if (moved.count !== 1) throw new RuleRefusal("collegeOffice.refuseUniversityVoided", 409);
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.fees.universityVoid", targetType: "UniversityRemittance", targetId: id, meta: { amountPaise: safePaise(row.amountPaise), paidOn: row.paidOn, reference: row.reference, reason } }, tx);
  });
  return { id };
}
