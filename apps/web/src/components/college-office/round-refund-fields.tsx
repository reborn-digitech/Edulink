"use client";

import { useState, type ReactNode } from "react";
import { councilRefundRule } from "@edulink/contracts";
import { SelectField } from "@/components/ui/field";
import { useT } from "@/lib/i18n";
import { BY_COUNCIL, RefundDayFields, RefundRuleOptions, refundSuggestionWords } from "./refund-rule";

/**
 * The programme of a new round and the refund rule its cancellations will follow: the rule starts on what the
 * programme's council points to and follows the programme chosen. Saving with a rule chosen confirms it, which the
 * sentence above the boxes says; `children` are the boxes that stand between the two.
 */
export function RoundProgrammeRefundFields({ programmes, children }: { programmes: readonly { id: string; code: string; name: string; regulator: string }[]; children: ReactNode }) {
  const t = useT();
  const suggested = (id: string) => {
    const p = programmes.find((x) => x.id === id);
    return p ? councilRefundRule(p.regulator) : BY_COUNCIL;
  };
  const [programmeId, setProgrammeId] = useState("");
  const [rule, setRule] = useState<string>(suggested(""));
  const chosen = programmes.find((p) => p.id === programmeId);
  return (
    <>
      <SelectField
        name="programmeId"
        label={t("collegeOffice.colProgramme")}
        value={programmeId}
        onChange={(e) => {
          setProgrammeId(e.target.value);
          setRule(suggested(e.target.value));
        }}
      >
        <option value="">{t("collegeOffice.everyProgramme")}</option>
        {programmes.map((p) => (
          <option key={p.id} value={p.id}>
            {p.code} · {p.name}
          </option>
        ))}
      </SelectField>
      {children}
      <fieldset className="grid gap-3 sm:col-span-3 sm:grid-cols-3" data-testid="new-round-refund">
        <legend className="mb-1 text-sm font-medium">{t("collegeOffice.roundRefundTitle")}</legend>
        <p className="text-sm text-fg-muted sm:col-span-3">{t("collegeOffice.newRoundRefundHint")}</p>
        <SelectField name="rule" className="sm:col-span-3" value={rule} onChange={(e) => setRule(e.target.value)} label={t("collegeOffice.refundRule")} hint={refundSuggestionWords(t, chosen ?? null, programmes)}>
          <option value="">{t("collegeOffice.refundRuleLater")}</option>
          <RefundRuleOptions t={t} byCouncil={!chosen} />
        </SelectField>
        <RefundDayFields t={t} now={null} />
      </fieldset>
    </>
  );
}
