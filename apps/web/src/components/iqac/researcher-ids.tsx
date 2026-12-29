import { RESEARCHER_IDS, type ResearcherIds } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import type { Translate } from "@/lib/i18n/dictionary";
import { saveResearcherIdsAction } from "@/app/(app)/iqac/actions";
import { keyed } from "./parts";

/** A teacher's public researcher numbers: their own to write, or the office's for the teacher named. */
export function ResearcherIdsForm({ t, back, ids, membershipId }: { t: Translate; back: string; ids: ResearcherIds; membershipId?: string }) {
  const tt = keyed(t);
  return (
    <ActionForm action={saveResearcherIdsAction} className="grid gap-3 border-t border-border pt-3 sm:grid-cols-3">
      <input type="hidden" name="back" value={back} />
      {membershipId ? <input type="hidden" name="membershipId" value={membershipId} /> : null}
      <div className="sm:col-span-3">
        <h3 className="text-sm font-semibold text-fg">{t("papers.numbersTitle")}</h3>
        <p className="text-xs text-fg-muted">{t("papers.numbersHint")}</p>
      </div>
      {RESEARCHER_IDS.map((k) => (
        <TextField key={k} name={`ids.${k}`} maxLength={80} autoComplete="off" defaultValue={ids[k] ?? ""} label={tt("papers.id." + k)} />
      ))}
      <div className="sm:col-span-3">
        <Button type="submit" size="sm" variant="secondary">{t("papers.saveNumbers")}</Button>
      </div>
    </ActionForm>
  );
}
