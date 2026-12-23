import Link from "next/link";
import { formatPaise } from "@edulink/i18n";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { formatInZone } from "@/lib/dates";
import type { FeePaymentLine } from "@/lib/fees-payments";
import type { getLocale, getT } from "@/lib/i18n/server";
import { FEE_METHOD_KEY, FEE_PAYMENT_STATUS_KEY, paymentTone } from "./labels";

type Line = Omit<FeePaymentLine, "paidAt" | "createdAt"> & { paidAt: Date | string | null; createdAt: Date | string };

/** The payments so far, each with where it stands and its receipt: on a guardian's fees page and on an adult student's own. */
export function PaymentList({ payments, timezone, locale, t }: { payments: Line[]; timezone: string; locale: Awaited<ReturnType<typeof getLocale>>; t: Awaited<ReturnType<typeof getT>> }) {
  const money = (paise: number) => formatPaise(paise, locale);
  return payments.length === 0 ? (
    <div className="px-5 py-6">
      <EmptyState className="border-0 bg-transparent py-6" title={t("fees.parentNoHistory")} />
    </div>
  ) : (
    <ul className="divide-y divide-border" data-testid="fees-payments">
      {payments.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3" data-testid="fees-payment" data-payment-id={p.id} data-status={p.status}>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
              <span className="tabular-nums">{money(p.amountPaise)}</span>
              <Badge tone="outline" size="sm">
                {FEE_METHOD_KEY[p.method] ? t(FEE_METHOD_KEY[p.method]!) : p.method}
              </Badge>
              <Badge tone={paymentTone(p.status)} size="sm">
                {FEE_PAYMENT_STATUS_KEY[p.status] ? t(FEE_PAYMENT_STATUS_KEY[p.status]!) : p.status}
              </Badge>
            </p>
            <p className="mt-0.5 text-xs text-fg-muted">
              {formatInZone(new Date(p.paidAt ?? p.createdAt), timezone, { dateStyle: "medium", timeStyle: "short" }, locale)}
              {p.reference ? ` · ${p.reference}` : ""}
              {p.status === "CLAIMED" ? ` · ${t("fees.parentWaiting")}` : ""}
              {p.status === "FAILED" ? ` · ${t("fees.parentFailed")}${p.failedReason ? ` · ${p.failedReason}` : ""}` : ""}
            </p>
          </div>
          {p.receiptId && (
            <Link href={`/fees/receipts/${p.receiptId}`} className="text-sm font-semibold text-accent-strong underline underline-offset-2">
              {p.serial ? t("fees.parentReceipt", { serial: p.serial }) : t("fees.receiptOpen")}
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
