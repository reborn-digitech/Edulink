import type { Prisma } from "@prisma/client";
import { foldCredits, type DemandLine } from "./fees";
import { readJson } from "./json";
import { readReceiptSnapshot, type ReceiptSnapshot } from "./receipt-snapshot";

/**
 * EACH RUPEE PAID HAS ONE SPLIT BETWEEN THE HEADS OF ITS TERM, THE ONE ITS RECEIPT PRINTS (29 December 2026). A
 * concession given afterwards changes what the term asks and nothing that was paid before it. The next receipt
 * (fees-payments.ts issueReceipt) and the university's money (university-dues.ts) both read what the heads hold from here.
 */

/** What these functions read of a payment; `SPLIT_PAYMENT` selects it. */
export const SPLIT_PAYMENT = {
  id: true,
  status: true,
  amountPaise: true,
  method: true,
  reference: true,
  paidAt: true,
  clientId: true,
  receipt: { select: { snapshotJson: true, issuedAt: true } },
  allocations: { select: { id: true, amountPaise: true, demand: { select: { label: true } } }, orderBy: { id: "asc" } },
  refunds: { where: { status: { not: "FAILED" } }, select: { id: true, amountPaise: true, reason: true, cutsJson: true, createdAt: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.FeePaymentSelect;
export type SplitPayment = {
  id: string;
  status: string;
  amountPaise: number;
  method: string;
  reference: string | null;
  paidAt: Date | null;
  clientId: string | null;
  receipt: { snapshotJson: string; issuedAt: Date } | null;
  allocations: { id: string; amountPaise: number; demand: { label: string } }[];
  refunds: { id: string; amountPaise: number; reason: string; cutsJson: string | null; createdAt: Date }[];
};
export type SplitAllocation = { id: string; amountPaise: number; payment: SplitPayment };

/** The line of a demand as a receipt froze it: a head's code may be used again after a rename, so its name counts too. */
export const receiptLineKey = (l: { code: string; name: string }) => `${l.code}|${l.name}`;

const total = (xs: readonly number[]) => xs.reduce((a, x) => a + x, 0);
const cutsOf = (r: { cutsJson: string | null }) => readJson<{ allocationId: string; amountPaise: number }[]>(r.cutsJson, []);

/** `paise` over the weights in proportion: whole paise that add up, the last that weighs anything taking the rounding. */
export function shareOut(weights: readonly number[], paise: number): number[] {
  const all = total(weights);
  const last = weights.reduce((at, w, i) => (w > 0 ? i : at), -1);
  if (all <= 0 || paise <= 0) return weights.map(() => 0);
  let left = paise;
  return weights.map((w, i) => {
    if (w <= 0) return 0;
    const share = i === last ? left : Math.min(left, Math.round((paise * w) / all));
    left -= share;
    return share;
  });
}

/**
 * One payment's share for each line of a term, as its receipt prints it (fees-payments.ts issueReceipt): in proportion to
 * `parts`, what the lines ask or still lack, the line at `last` taking the rounding.
 */
export function receiptShares(parts: readonly number[], paise: number, last = parts.length - 1): number[] {
  const net = total(parts);
  let left = paise;
  return parts.map((part, i) => {
    const share = i === last ? left : net > 0 ? Math.min(left, Math.round((paise * part) / net)) : 0;
    left -= share;
    return share;
  });
}

/** The lines a payment's receipt printed for each of its allocations; none for one with no receipt, or a receipt of the older shape that names no head. */
function printedFor(p: SplitPayment): Map<string, ReceiptSnapshot["lines"]> {
  const out = new Map<string, ReceiptSnapshot["lines"]>();
  if (!p.receipt) return out;
  const snap = readReceiptSnapshot(p.receipt.snapshotJson, p, p.receipt.issuedAt);
  const cut = new Map<string, number>();
  for (const c of p.refunds.flatMap(cutsOf)) cut.set(c.allocationId, (cut.get(c.allocationId) ?? 0) + c.amountPaise);
  // The receipt names a term by its label, and two terms of two years can share one: what it took tells them apart.
  const free = p.allocations.map((a) => ({ id: a.id, label: a.demand.label, whole: a.amountPaise + (cut.get(a.id) ?? 0) }));
  let at = 0;
  for (const part of snap.allocations) {
    const mine: ReceiptSnapshot["lines"] = [];
    let sofar = 0;
    while (at < snap.lines.length && (snap.allocations.length === 1 || (snap.lines[at]!.demandLabel === part.demandLabel && sofar < part.amountPaise))) {
      mine.push(snap.lines[at]!);
      sofar += snap.lines[at]!.amountPaise;
      at += 1;
    }
    const same = free.findIndex((a) => a.label === part.demandLabel && a.whole === part.amountPaise);
    const i = same >= 0 ? same : free.length === 1 ? 0 : free.findIndex((a) => a.label === part.demandLabel);
    if (i < 0) continue;
    const [row] = free.splice(i, 1);
    if (mine.some((l) => l.head)) out.set(row!.id, mine);
  }
  return out;
}

const netOf = (l: DemandLine) => l.grossPaise - l.concessionPaise;

export type DemandHold = {
  /** What each slot holds now, after the refunds that are not a given-up seat's. */
  hold: number[];
  /** What each payment that stands brought to each slot, by its allocation. */
  brought: Map<string, number[]>;
  /** What each refund took out of each slot, by the refund's id. */
  took: Map<string, number[]>;
  /** Cuts of the refunds named in `aside`, left to the caller. */
  aside: { refundId: string; paise: number }[];
  /** Whether any money was given back out of these payments. */
  cut: boolean;
};

/**
 * What the heads of one demand hold out of the payments that stand (PAID, or REFUNDED in part or whole), by their
 * receipts. A payment with no such receipt is shared over the present lines, as every payment was before.
 *
 * A REFUND takes first what the term no longer asks (a concession given after the payment: that money goes back from the
 * head it was given on), then what its own payment had brought, in proportion. The term is read as it stood on the day
 * of the refund, so that a concession of a later month does not change what an earlier month's refund took.
 *
 * `slots` says which line each slot belongs to and `toSlots` shares a line's money over its slots; by default a slot is a line.
 */
export function holdOn(d: { linesJson: string; allocations: readonly SplitAllocation[] }, dayOf: (at: Date) => string, opts: { slots?: readonly number[]; toSlots?: (line: number, paise: number) => [number, number][]; aside?: ReadonlySet<string> } = {}): DemandHold {
  const raw = readJson<DemandLine[]>(d.linesJson, []);
  const lines = foldCredits(raw);
  const slots = opts.slots ?? lines.map((_, i) => i);
  const toSlots = opts.toSlots ?? ((line: number, paise: number): [number, number][] => [[line, paise]]);
  const none = () => slots.map(() => 0);
  const lineAt = new Map<string, number>();
  lines.forEach((l, i) => lineAt.has(receiptLineKey(l)) || lineAt.set(receiptLineKey(l), i));
  const nets = lines.map(netOf);
  const net = total(nets);
  const hold = none();
  const brought = new Map<string, number[]>();
  const took = new Map<string, number[]>();
  const aside: DemandHold["aside"] = [];
  const mine = d.allocations.filter((a) => a.payment.status === "PAID" || a.payment.status === "REFUNDED");
  const cuts = mine.flatMap((a) => a.payment.refunds.flatMap((r) => cutsOf(r).filter((c) => c.allocationId === a.id && c.amountPaise > 0).map((c) => ({ refund: r, allocationId: a.id, paise: c.amountPaise }))));
  const came = (a: SplitAllocation) => (a.payment.receipt?.issuedAt ?? a.payment.paidAt ?? new Date(0)).getTime();
  const events = [
    ...mine.map((a) => ({ at: came(a), order: 0, id: a.id, pay: a, cut: null })),
    ...cuts.map((c) => ({ at: c.refund.createdAt.getTime(), order: 1, id: c.refund.id, pay: null, cut: c })),
  ].sort((a, b) => a.at - b.at || a.order - b.order || a.id.localeCompare(b.id));
  let unprinted = 0;
  const take = (refundId: string, from: number[]) => {
    const gone = took.get(refundId) ?? none();
    from.forEach((x, i) => {
      const y = Math.min(x, hold[i]!);
      hold[i]! -= y;
      gone[i]! += y;
    });
    took.set(refundId, gone);
  };
  for (const e of events) {
    if (e.pay) {
      const got = none();
      const add = (line: number, paise: number) => toSlots(line, paise).forEach(([slot, x]) => (got[slot]! += x));
      const printed = printedFor(e.pay.payment).get(e.pay.id);
      if (printed) for (const l of printed) if (lineAt.has(receiptLineKey({ code: l.code, name: l.head }))) add(lineAt.get(receiptLineKey({ code: l.code, name: l.head }))!, l.amountPaise);
      if (!printed && net > 0) {
        const whole = e.pay.amountPaise + total(cuts.filter((c) => c.allocationId === e.pay.id).map((c) => c.paise));
        const upTo = (paid: number, n: number) => Math.min(n, Math.round((n * Math.min(paid, net)) / net));
        nets.forEach((n, i) => add(i, upTo(unprinted + whole, n) - upTo(unprinted, n)));
        unprinted += whole;
      }
      got.forEach((x, i) => (hold[i]! += x));
      brought.set(e.pay.id, got);
      continue;
    }
    const c = e.cut!;
    if (opts.aside?.has(c.refund.id)) {
      aside.push({ refundId: c.refund.id, paise: c.paise });
      continue;
    }
    const day = dayOf(c.refund.createdAt);
    const asked = foldCredits(raw.filter((l) => !l.creditOn || l.creditOn <= day)).map(netOf);
    const onLine = asked.map((_, i) => total(hold.filter((_, s) => slots[s] === i)));
    const over = hold.map((h, s) => (onLine[slots[s]!]! > 0 ? Math.round((h * Math.max(0, onLine[slots[s]!]! - asked[slots[s]!]!)) / onLine[slots[s]!]!) : 0));
    let left = c.paise;
    for (const [weights, most] of [[over, Math.max(0, total(hold) - total(asked))], [brought.get(c.allocationId) ?? none(), left], [hold, left]] as const) {
      const now = weights.map((w, s) => Math.min(w, hold[s]!));
      const part = Math.min(left, most, total(now));
      take(c.refund.id, shareOut(now, part));
      left -= part;
    }
  }
  return { hold, brought, took, aside, cut: cuts.length > 0 };
}

/**
 * The same of a term whose asking never changed and out of which nothing was given back: each receipt shared its payment
 * over these very lines, so the receipts need not be read. A college has tens of thousands of such terms.
 */
export function holdPlain(d: { linesJson: string; allocations: readonly { id: string; amountPaise: number; payment: { status: string } }[] }, slots: number, toSlots: (line: number, paise: number) => [number, number][]): DemandHold {
  const nets = foldCredits(readJson<DemandLine[]>(d.linesJson, [])).map(netOf);
  const hold = Array.from({ length: slots }, () => 0);
  const brought = new Map<string, number[]>();
  for (const a of d.allocations) {
    if (a.payment.status !== "PAID" && a.payment.status !== "REFUNDED") continue;
    const got = hold.map(() => 0);
    receiptShares(nets, a.amountPaise).forEach((paise, line) => paise > 0 && toSlots(line, paise).forEach(([slot, x]) => (got[slot]! += x)));
    got.forEach((x, i) => (hold[i]! += x));
    brought.set(a.id, got);
  }
  return { hold, brought, took: new Map(), aside: [], cut: false };
}

/**
 * What each head still lacks on a term that asks something else than when it was first paid on, for the next payment to
 * be shared by; null where nothing was paid yet or the term asks what it asked. Then the payment is shared over the term
 * as every first payment is.
 */
export function stillLacking(d: { linesJson: string; allocations: readonly SplitAllocation[] }, dayOf: (at: Date) => string): number[] | null {
  const raw = readJson<DemandLine[]>(d.linesJson, []);
  const { hold, brought, took } = holdOn(d, dayOf);
  const held = total(hold);
  if (held <= 0) return null;
  const nets = foldCredits(raw).map(netOf);
  const net = total(nets);
  // A credit line says so. Where the concession was taken back again its line is gone, and the receipts alone show it.
  const off = nets.some((n, i) => Math.abs(hold[i]! - (net > 0 ? (held * n) / net : 0)) > (brought.size + took.size) * nets.length + 1);
  if (!off && !raw.some((l) => l.creditOn)) return null;
  const lacks = nets.map((n, i) => Math.max(0, n - hold[i]!));
  return total(lacks) > 0 ? lacks : null;
}
