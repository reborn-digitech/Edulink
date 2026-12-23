"use client";

import { useState, type ReactNode } from "react";
import { suggestedLastDay, type ApprovalBody, type PointKind } from "@edulink/contracts";
import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { DateField, SelectField } from "@/components/ui/field";

type Asker = ApprovalBody | "NAAC" | null;
export type UnderGroup = { label: string; options: { value: string; label: string; asker: Asker }[] };

/** The day received and the last day, which follows the usual time for this kind until the reader types their own. */
export function PointDays({ kind, asker, today }: { kind: string; asker: Asker; today: string }) {
  const t = useT();
  const [received, setReceived] = useState(today);
  const [typed, setTyped] = useState<string | null>(null);
  const suggested = received ? suggestedLastDay(kind as PointKind, asker, received) : null;
  return (
    <>
      <DateField label={t("approvalPoints.fieldReceived")} name="receivedOn" value={received} onChange={(e) => setReceived(e.target.value)} max={today} required />
      <DateField label={t("approvalPoints.fieldDue")} name="dueOn" value={typed ?? suggested ?? ""} onChange={(e) => setTyped(e.target.value)} hint={t(!suggested ? "approvalPoints.dueOther" : kind === "SHOW_CAUSE" ? "approvalPoints.dueShowCause" : "approvalPoints.dueNaac")} />
    </>
  );
}

/** What the points stand under, their kind and their days: the last day depends on all three. */
export function PointParentFields({ groups, kinds, chosen, today, cut, children }: { groups: UnderGroup[]; kinds: readonly string[]; chosen: string; today: string; cut: boolean; children?: ReactNode }) {
  const t = useT();
  const [under, setUnder] = useState(chosen);
  const [kind, setKind] = useState("QUESTION");
  const asker = groups.flatMap((g) => g.options).find((o) => o.value === under)?.asker ?? null;
  return (
    <>
      <SelectField label={t("approvalPoints.fieldUnder")} name="under" value={under} onChange={(e) => setUnder(e.target.value)} hint={t(cut ? "approvalPoints.fieldUnderCut" : "approvalPoints.fieldUnderHint")} required>
        <option value="">{t("approvalPoints.choose")}</option>
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </optgroup>
        ))}
      </SelectField>
      <SelectField label={t("approvalPoints.fieldKind")} name="kind" value={kind} onChange={(e) => setKind(e.target.value)} required>
        {kinds.map((k) => (
          <option key={k} value={k}>
            {t(`approvalPoints.kind.${k}` as TranslationKey)}
          </option>
        ))}
      </SelectField>
      {children}
      <PointDays kind={kind} asker={asker} today={today} />
    </>
  );
}
