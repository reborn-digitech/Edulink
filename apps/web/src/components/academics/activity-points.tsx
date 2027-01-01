import type { ActivityPointRow, ActivityPointView } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { TextField } from "@/components/ui/field";
import { LINK } from "@/components/module-flash";
import { formatDateKey } from "@/lib/dates";
import type { FormState } from "@/lib/form-state";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";

/** The activities of the council's list, whole, for the pages that name one. */
export const POINT_KIND_KEY: Record<string, TranslationKey> = {
  JOBS: "activityPoints.kindJOBS", EDUCATION: "activityPoints.kindEDUCATION", INCOME: "activityPoints.kindINCOME", WATER: "activityPoints.kindWATER", HEALTH: "activityPoints.kindHEALTH", SANITATION: "activityPoints.kindSANITATION", TOURISM: "activityPoints.kindTOURISM", TECHNOLOGY: "activityPoints.kindTECHNOLOGY", ENERGY: "activityPoints.kindENERGY", SKILLS: "activityPoints.kindSKILLS", CONSTRUCTION: "activityPoints.kindCONSTRUCTION", GROWTH: "activityPoints.kindGROWTH", WOMEN: "activityPoints.kindWOMEN", GARBAGE: "activityPoints.kindGARBAGE", NATIONAL: "activityPoints.kindNATIONAL",
};
const STATE = { CLAIMED: { key: "activityPoints.stateCLAIMED", tone: "warn" }, APPROVED: { key: "activityPoints.stateAPPROVED", tone: "ok" }, REFUSED: { key: "activityPoints.stateREFUSED", tone: "danger" }, WITHDRAWN: { key: "activityPoints.stateWITHDRAWN", tone: "neutral" } } as const;
type Action = (previous: FormState, form: FormData) => Promise<FormState>;

export const kindWord = (t: Translate, kind: string) => t(POINT_KIND_KEY[kind] ?? "activityPoints.kindNATIONAL");

/** The day, the hours, the points asked and given, and the proof. */
export function ClaimFacts({ t, locale, claim: x }: { t: Translate; locale: string; claim: ActivityPointView }) {
  const state = STATE[x.status as keyof typeof STATE] ?? STATE.CLAIMED;
  return (
    <span className="block min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-2"><span className="font-medium text-fg">{x.title}</span><Badge tone={state.tone}>{t(state.key)}</Badge></span>
      <span className="block text-fg-muted">{kindWord(t, x.kind)}</span>
      <span className="block text-fg-muted">
        {[formatDateKey(x.onDay, { day: "numeric", month: "short", year: "numeric" }, locale), x.hours ? t(x.hours === 1 ? "activityPoints.hoursNOne" : "activityPoints.hoursN", { n: x.hours }) : null, x.given === null ? t(x.asked === 1 ? "activityPoints.askedOne" : "activityPoints.asked", { n: x.asked }) : t("activityPoints.givenOf", { given: x.given, asked: x.asked }), x.teacherName ?? t("activityPoints.office")].filter(Boolean).join(" · ")}
        {" · "}
        {x.fileId ? <a className={LINK} href={`/api/files/${x.fileId}`} target="_blank" rel="noreferrer" aria-label={t("activityPoints.openProofOf", { title: x.title })}>{t("activityPoints.openProof")}</a> : t("activityPoints.noProof")}
      </span>
      {x.decisionNote ? <span className="block text-fg">{t("activityPoints.noteSaid", { note: x.decisionNote })}</span> : null}
    </span>
  );
}

/** The claims a teacher or the office reads, with the boxes to decide each that is theirs. */
export function ClaimsToDecide({ t, locale, claims, action }: { t: Translate; locale: string; claims: readonly ActivityPointRow[]; action: Action }) {
  return (
    <ul className="divide-y divide-border text-sm" data-testid="claims">
      {claims.map((x) => (
        <li key={`${x.id} ${x.version}`} className="space-y-3 py-3">
          <p className="font-medium text-fg">{x.studentName} <span className="font-normal text-fg-muted">{[x.studentCode, x.programmeCode].filter(Boolean).join(" · ")}</span></p>
          <ClaimFacts t={t} locale={locale} claim={x} />
          {x.mayDecide && x.status === "CLAIMED" ? (
            <ActionForm action={action} className="grid items-start gap-3 sm:grid-cols-[8rem_1fr_auto]">
              <input type="hidden" name="claimId" value={x.id} />
              <input type="hidden" name="version" value={x.version ?? ""} />
              <TextField label={t("activityPoints.fieldGiven")} name="given" type="number" min={1} max={x.asked} defaultValue={x.asked} />
              <TextField label={t("activityPoints.fieldNote")} name="note" maxLength={300} hint={t("activityPoints.fieldNoteHint")} />
              {/* As far down as a label with its gap, so that the buttons stand level with the boxes. */}
              <span className="flex flex-wrap items-center gap-2 sm:mt-6.5 sm:min-h-11">
                <Button type="submit" name="status" value="APPROVED" size="sm" aria-label={t("activityPoints.approveOf", { name: x.studentName })}>{t("activityPoints.approve")}</Button>
                <Button type="submit" name="status" value="REFUSED" size="sm" variant="secondary" aria-label={t("activityPoints.refuseOf", { name: x.studentName })}>{t("activityPoints.refuse")}</Button>
              </span>
            </ActionForm>
          ) : null}
          {x.mayDecide && x.status !== "CLAIMED" ? (
            <ActionForm action={action}>
              <input type="hidden" name="claimId" value={x.id} />
              <input type="hidden" name="version" value={x.version ?? ""} />
              <input type="hidden" name="status" value="CLAIMED" />
              <ConfirmSubmit size="sm" variant="ghost" confirm={t("activityPoints.reopenAsk")} aria-label={t("activityPoints.reopenOf", { name: x.studentName })}>{t("activityPoints.reopen")}</ConfirmSubmit>
            </ActionForm>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
