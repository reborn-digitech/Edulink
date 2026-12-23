import Link from "next/link";
import type { ReactNode } from "react";
import { BuildingsIcon } from "@phosphor-icons/react/ssr";
import { formatPaise, type Locale } from "@edulink/i18n";
import { EmptyState } from "@/components/ui/states";
import { Button } from "@/components/ui/button";
import { formatDateKey } from "@/lib/dates";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { TableScroll } from "@/components/ui/table-scroll";

/**
 * The college office's shared pieces (4 Oct 2026): money and days as the
 * reader reads them, a plain table, the state a school sees on a college-only
 * page, and the words for the coded lists. Every form on these pages posts to
 * app/(app)/accounts/actions.ts with `back`.
 */

export { Flash } from "@/components/library/parts";

export const money = (paise: number, locale: string) => formatPaise(paise, locale as Locale);
export const day = (key: string, locale: string) => formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, locale);

export const CATEGORY_KEY = (c: string) => `collegeOffice.cat${c}` as TranslationKey;
export const QUOTA_KEY = (q: string) => `collegeOffice.quota${q}` as TranslationKey;
export const SCHEME_KEY = (s: string) => `collegeOffice.scheme${s}` as TranslationKey;
export const CLAIM_STATUS_KEY = (s: string) => `collegeOffice.claim${s}` as TranslationKey;
/** What a scheme gives: the share, and the fees it is paid on where they are fewer than every fee a scheme covers. */
export const coversWords = (t: Translate, x: { coversPercent: number; heads?: readonly string[] }): string =>
  x.coversPercent <= 0 ? "—" : x.heads?.length === 1 ? t("collegeOffice.coversTuition", { percent: x.coversPercent }) : x.heads?.length === 2 ? t("collegeOffice.coversTuitionExam", { percent: x.coversPercent }) : `${x.coversPercent} %`;
/** The facts a scheme asks that are not on record, as a list. */
const missingFacts = (t: Translate, facts: readonly string[]): string => facts.map((f) => t(`collegeOffice.schemeFact_${f}` as TranslationKey)).join(", ");
/** What is not on record for a scheme: the fee group stands in for a blank category, and only the other facts lower the share. */
export const missingWords = (t: Translate, facts: readonly string[]): string => {
  const others = facts.filter((f) => f !== "category");
  return [facts.includes("category") ? t("collegeOffice.schemeMissingCategory") : null, others.length ? t("collegeOffice.schemeMissing", { facts: missingFacts(t, others) }) : null].filter(Boolean).join(" ");
};
export const APP_STATUS_KEY = (s: string) => `collegeOffice.app${s}` as TranslationKey;
export const DOC_KEY = (d: string) => `collegeOffice.doc_${d}` as TranslationKey;
export const DESK_KEY = (d: string) => `collegeOffice.desk${d}` as TranslationKey;
export const EVENT_KEY = (e: string) => `collegeOffice.event${e}` as TranslationKey;
export const ROUND_KIND_KEY = (k: string) => `collegeOffice.round${k}` as TranslationKey;

/** The name of the refund rule a slab belongs to, for the sentences that say what the rule gives. */
export const REFUND_RULE_NAME_KEY = (slab: string | null | undefined): TranslationKey =>
  slab?.startsWith("AICTE") ? "collegeOffice.refundByAICTE" : slab?.startsWith("UGC") ? "collegeOffice.refundByUGC_2024" : "collegeOffice.refundByUGC_2018";

/** A page of a college's office opened at a school: there is nothing here for it. */
export function NotCollege({ t }: { t: Translate }) {
  return (
    <EmptyState
      icon={<BuildingsIcon weight="duotone" className="size-8" />}
      title={t("collegeOffice.notCollegeTitle")}
      description={t("collegeOffice.notCollegeBody")}
      action={
        <Button asChild variant="secondary">
          <Link href="/">{t("collegeOffice.goHome")}</Link>
        </Button>
      }
    />
  );
}

/** A plain, scrollable table; the header row is the column names. */
/** A column's heading: its words, or words for a screen reader alone over a column of buttons (QA-68: an empty <th>). */
export type TableHead = string | { srOnly: string };

export function Table({ head, children, testId }: { head: TableHead[]; children: ReactNode; testId?: string }) {
  return (
    <TableScroll data-testid={testId}>
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
            {head.map((h, i) => (
              <th key={i} scope="col" className="py-2 pr-3 font-medium">
                {typeof h === "string" ? h : <span className="sr-only">{h.srOnly}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </TableScroll>
  );
}

export function Hidden({ fields }: { fields: Record<string, string | undefined> }) {
  return (
    <>
      {Object.entries(fields).map(([name, value]) => (value === undefined ? null : <input key={name} type="hidden" name={name} value={value} />))}
    </>
  );
}
