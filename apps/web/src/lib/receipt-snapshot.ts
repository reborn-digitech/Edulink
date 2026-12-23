import { readJson } from "./json";

/** What a fee receipt freezes when it is numbered (fees-payments.ts issueReceipt, its one writer). */
export type ReceiptSnapshot = {
  school: { name: string; addressLine: string | null; city: string | null; contactPhone: string | null; bankNote: string | null };
  pupil: { name: string; studentCode: string | null; admissionNumber?: string | null; className: string | null; gradeLevel: string | null };
  payment: { amountPaise: number; method: string; reference: string | null; gatewayMethod: string | null; paidAt: string; collectedBy: string | null; note: string | null };
  year: string;
  lines: { demandLabel: string; head: string; code: string; amountPaise: number }[];
  allocations: { demandLabel: string; amountPaise: number }[];
};

type Paid = { amountPaise: number; method: string; reference: string | null; paidAt: Date | null };
/** The shape the sample colleges' scripts froze until 23 December 2026: the names alone, and one line a demand with no head. */
type OldShape = { school?: unknown; pupil?: unknown; lines?: { label?: string; demandLabel?: string; head?: string; code?: string; amountPaise: number }[] };

/** The receipt as it was frozen. One of the older shape is read into this one, its payment from the payment's own row, so that no part of it is missing on the page. */
export function readReceiptSnapshot(json: string, paid: Paid, issuedAt: Date): ReceiptSnapshot {
  const raw = readJson<Partial<ReceiptSnapshot> | OldShape>(json, {});
  if (raw.school && typeof raw.school === "object" && raw.pupil && typeof raw.pupil === "object") return raw as ReceiptSnapshot;
  const old = raw as OldShape;
  const name = (v: unknown) => (typeof v === "string" ? v : ((v as { name?: string } | undefined)?.name ?? ""));
  const lines = (old.lines ?? []).map((l) => ({ demandLabel: l.demandLabel ?? l.label ?? "", head: l.head ?? "", code: l.code ?? "", amountPaise: l.amountPaise }));
  return {
    school: { name: name(old.school), addressLine: null, city: null, contactPhone: null, bankNote: null },
    pupil: { name: name(old.pupil), studentCode: null, className: null, gradeLevel: null },
    payment: { amountPaise: paid.amountPaise, method: paid.method, reference: paid.reference, gatewayMethod: null, paidAt: (paid.paidAt ?? issuedAt).toISOString(), collectedBy: null, note: null },
    year: "",
    lines,
    allocations: lines.map(({ demandLabel, amountPaise }) => ({ demandLabel, amountPaise })),
  };
}
