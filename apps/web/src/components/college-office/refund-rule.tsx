import { REFUND_RULES, REFUND_RULE_DAYS, REFUND_SLAB_SOURCE, councilRefundRule, type RefundRules } from "@edulink/contracts";
import { formatDateKey } from "@/lib/dates";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { DateField } from "@/components/ui/field";

/** The pieces a round's refund rule is chosen and read with: on the round's own form, on a new round and beside a cancellation. */

/** The choice "each programme by its own council" in the rule's list (RefundRules.byCouncil). */
export const BY_COUNCIL = "BY_COUNCIL";

const DAY_LABEL = { lastDateKey: "collegeOffice.lastDate", wholeUntilKey: "collegeOffice.refundWholeUntil", flatUntilKey: "collegeOffice.refundFlatUntil", classesStartKey: "collegeOffice.refundClassesStart" } as const satisfies Record<string, TranslationKey>;
type RefundDay = keyof typeof DAY_LABEL;

export function RefundRuleOptions({ t, byCouncil }: { t: Translate; byCouncil: boolean }) {
  return (
    <>
      {byCouncil ? <option value={BY_COUNCIL}>{t("collegeOffice.refundRuleBY_COUNCIL")}</option> : null}
      {REFUND_RULES.map((r) => (
        <option key={r} value={r}>
          {t(`collegeOffice.refundRule${r}` as TranslationKey)}
        </option>
      ))}
    </>
  );
}

export function RefundDayFields({ t, now }: { t: Translate; now: RefundRules | null }) {
  return (
    <>
      <DateField name="lastDateKey" defaultValue={now?.lastDateKey ?? ""} label={t("collegeOffice.lastDate")} hint={t("collegeOffice.slabSource", { title: REFUND_SLAB_SOURCE.title, dated: formatDateKey(REFUND_SLAB_SOURCE.dated, { day: "2-digit", month: "2-digit", year: "numeric" }) })} />
      <DateField name="wholeUntilKey" defaultValue={now?.wholeUntilKey ?? ""} label={t("collegeOffice.refundWholeUntil")} hint={t("collegeOffice.refundUgcDaysHint")} />
      <DateField name="flatUntilKey" defaultValue={now?.flatUntilKey ?? ""} label={t("collegeOffice.refundFlatUntil")} hint={t("collegeOffice.refundUgcDaysHint")} />
      <DateField name="classesStartKey" defaultValue={now?.classesStartKey ?? ""} label={t("collegeOffice.refundClassesStart")} hint={t("collegeOffice.refundAicteHint")} />
    </>
  );
}

/** Where the suggestion comes from: the programme's council, or, for a round of every programme, which of them the technical council's rule is for. */
export function refundSuggestionWords(t: Translate, programme: { regulator: string } | null, programmes: readonly { code: string; regulator: string }[]): string {
  if (programme) return programme.regulator === "OTHER" ? t("collegeOffice.refundSuggestedOther") : t("collegeOffice.refundSuggested", { council: programme.regulator });
  const technical = programmes.filter((p) => councilRefundRule(p.regulator) === "AICTE").map((p) => p.code);
  return technical.length ? t("collegeOffice.refundSuggestedEach", { codes: technical.join(", ") }) : t("collegeOffice.refundSuggestedEachNone");
}

/** The days the round's rule is read by, for the councils of the programmes it can hold. */
export function refundDaysOf(rules: RefundRules, regulators: readonly string[]): RefundDay[] {
  const read = new Set<RefundDay>((rules.rule ? [rules.rule] : regulators.map(councilRefundRule)).flatMap((r) => [...REFUND_RULE_DAYS[r]]));
  return (Object.keys(DAY_LABEL) as RefundDay[]).filter((d) => read.has(d));
}
export const refundDaysMissing = (t: Translate, rules: RefundRules, regulators: readonly string[]): string =>
  refundDaysOf(rules, regulators).filter((d) => !rules[d]).map((d) => t(DAY_LABEL[d])).join(", ");

/** A round's rule and its days to read, a day not entered yet said as such. */
export function RefundRuleLines({ t, rules, regulators }: { t: Translate; rules: RefundRules; regulators: readonly string[] }) {
  return (
    <dl className="grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[auto_1fr]" data-testid="refund-rule-lines">
      <dt className="text-fg-muted">{t("collegeOffice.refundRule")}</dt>
      <dd>{t(`collegeOffice.refundRule${rules.rule ?? BY_COUNCIL}` as TranslationKey)}</dd>
      {refundDaysOf(rules, regulators).map((d) => (
        <div key={d} className="contents">
          <dt className="text-fg-muted">{t(DAY_LABEL[d])}</dt>
          <dd className="tabular-nums">{rules[d] ? formatDateKey(rules[d], { day: "2-digit", month: "2-digit", year: "numeric" }) : t("collegeOffice.refundDayMissing")}</dd>
        </div>
      ))}
    </dl>
  );
}
