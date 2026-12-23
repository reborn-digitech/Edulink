import type { CaseDetail } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { TextField } from "@/components/ui/field";
import { strikeAction } from "@/app/(app)/cases/actions";
import { personName, stepPath, type Say } from "./parts";

/** These stand with an order, a hold or a member's own word, and are struck out by nobody here (work.ts `strikeOut`). */
const STAYS = ["STEPPED_ASIDE", "RELIEF_ASKED", "RELIEF_GIVEN", "RELIEF_ENDED", "ORDER", "APPEAL_RESULT", "HOLD_PUT", "HOLD_LIFTED"];
/** The head's own steps: the committee strikes one only where it may enter it. */
const HEADS = ["SHOW_CAUSE", "ANSWER", "SUSPENSION", "NO_CRIME_SHOWN"];

/** The dated steps in their order. A wrong one stays to be read, struck through, with who struck it and why. */
export function CaseSteps({ c, s }: { c: CaseDetail; s: Say }) {
  const { t } = s;
  const committee = c.seat === "ICC" || c.seat === "ANTI_RAGGING";
  const mayStrike = (step: CaseDetail["steps"][number]) =>
    c.may.includes("strike") && !step.struck && !step.withheld && !STAYS.includes(step.code) && (step.code === "APPEAL" || c.may.includes(step.code) || (committee && step.code !== "MEMBER_LET_IN" && !HEADS.includes(step.code)));
  return (
    <Card>
      <CardHeader title={t("casePages.stepsTitle")} id="steps" />
      <CardBody className="text-sm">
        {c.steps.length === 0 ? <p className="text-fg-muted">{t("casePages.noSteps")}</p> : null}
        <ol className="divide-y divide-border">
          {c.steps.map((step) => {
            const about = personName(c.people, step.partyId);
            const said = (
              <>
                <span className="font-medium">{s.word(stepPath(c.kind, step.code))}</span> · <time dateTime={step.at}>{s.time(step.at)}</time>
              </>
            );
            return (
              <li key={step.id} className="space-y-1 py-3">
                <p>{step.struck ? <s className="text-fg-muted">{said}</s> : said}</p>
                {step.struck ? (
                  <p>
                    {step.struck.by ? t("casePages.struckBy", { date: s.time(step.struck.at), name: step.struck.by }) : t("casePages.struckOn", { date: s.time(step.struck.at) })}{" "}
                    {step.struck.reason ? t("casePages.struckReason", { reason: step.struck.reason }) : null}
                  </p>
                ) : null}
                <p className="text-fg-muted">{[about ? t("casePages.stepAbout", { name: about }) : null, step.sat.length > 0 ? t("casePages.stepSat", { names: step.sat.join(", ") }) : null, step.by ? t("casePages.stepBy", { name: step.by }) : null].filter(Boolean).join(" · ")}</p>
                {step.note ? <p className="whitespace-pre-wrap break-words">{step.struck ? <s className="text-fg-muted">{step.note}</s> : step.note}</p> : null}
                {step.withheld ? <p className="text-fg-muted">{t("casePages.stepWithheld")}</p> : null}
                {step.struck ? null : (step.warnings ?? []).map((w) => <p key={w} className="text-warn">{s.word(`casePages.warning.${w}`)}</p>)}
                {step.fileId ? (
                  <a href={`/api/files/${step.fileId}`} className="inline-flex min-h-11 items-center text-accent-strong underline">
                    {t("casePages.stepPaper")}
                  </a>
                ) : null}
                {mayStrike(step) ? (
                  <details>
                    <summary className="inline-flex min-h-11 cursor-pointer items-center text-fg-muted underline">{t("casePages.strike")}</summary>
                    <ActionForm action={strikeAction} className="space-y-3 pb-2">
                      <input type="hidden" name="caseId" value={c.id} />
                      <input type="hidden" name="stepId" value={step.id} />
                      <TextField name="reason" label={t("casePages.strikeField")} required maxLength={400} />
                      <ConfirmSubmit variant="secondary" size="sm" confirm={t("casePages.strikeAsk")}>
                        {t("casePages.strike")}
                      </ConfirmSubmit>
                    </ActionForm>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ol>
      </CardBody>
    </Card>
  );
}
