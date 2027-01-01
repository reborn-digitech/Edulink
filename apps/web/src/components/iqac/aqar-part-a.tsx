import type { ReactElement, ReactNode } from "react";
import { AQAR_ANSWER_WORDS, AQAR_CONTRIBUTIONS, AQAR_LINK_ITEMS, AQAR_POLICY_HEADS, AQAR_POLICY_WORDS, NAAC_CRITERIA, wordsIn, type AqarPartA, type AqarView } from "@edulink/contracts";
import { CaretDownIcon } from "@phosphor-icons/react/ssr";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { ActionForm } from "@/components/ui/action-form";
import { day, keyed } from "@/components/iqac/parts";
import { WordCount } from "@/components/iqac/word-count";
import { saveYearlyReportAction } from "@/app/(app)/iqac/documents/yearly-actions";

type Props = { t: Translate; locale: string; view: AqarView };
/** Rupees as the money boxes read them back: no commas, the paise only where there are some. */
const rupees = (paise: number | null | undefined) => (paise === null || paise === undefined ? "" : String(paise / 100));
/** The empty lines a list ends with. A saved page has as many again. */
const MORE = 3;

/**
 * A form for one part. It is keyed on what is kept, so that a page refreshed under an open form shows the new words and not
 * the old ones beside them; what the part was goes with it, and the save is refused where it has changed since.
 */
function Part({ t, view, part, of, children }: { t: Translate; view: AqarView; part: string; of: AqarPartA; children: ReactNode }) {
  if (!view.canEdit) return <div className="space-y-4">{children}</div>;
  const was = JSON.stringify(of);
  return (
    <ActionForm key={`${view.year}:${was}`} action={saveYearlyReportAction} className="space-y-4">
      <input type="hidden" name="reportYear" value={view.year} />
      <input type="hidden" name="part" value={part} />
      <input type="hidden" name="wasPart" value={was} />
      {children}
      <Button type="submit">{t("common.save")}</Button>
    </ActionForm>
  );
}

/** What stands in a box, for whoever cannot write in it: the words themselves, or that there are none yet. */
const Said = ({ t, label, text }: { t: Translate; label: string; text: string }) => (
  <div className="space-y-0.5 text-sm">
    <p className="text-fg-muted">{label}</p>
    <p className="whitespace-pre-line break-words">{text || t("iqac.aqarNothingWritten")}</p>
  </div>
);

/** A box to write in, or for whoever cannot, its label and what it holds; `said` where that is not the box's own value. */
function Box({ t, canEdit, said, children }: { t: Translate; canEdit: boolean; said?: string; children: ReactElement<{ label: string; defaultValue?: string | number }> }) {
  return canEdit ? children : <Said t={t} label={children.props.label} text={said ?? String(children.props.defaultValue ?? "")} />;
}

/** Items 3 to 14 of the form: the cell, its meetings, the links, the approval, the plan, the contributions and the funds. */
export function AqarPartACards({ t, locale, view }: Props) {
  const { partA: a, canEdit } = view;
  const tt = keyed(t);
  const plan = [...(a.plan ?? []), ...(canEdit ? Array.from({ length: MORE }, () => ({ action: "", outcome: "" })) : [])];
  const funds = [...(a.funds ?? []), ...(canEdit ? Array.from({ length: MORE }, () => null) : [])];
  const contributions = canEdit ? Array.from({ length: AQAR_CONTRIBUTIONS }, (_, i) => a.contributions?.[i] ?? "") : (a.contributions ?? []);
  const none = <p className="text-sm text-fg-muted">{t("iqac.aqarNothing")}</p>;
  return (
    <>
      <Card data-testid="aqar-cell">
        <CardHeader title={t("iqac.aqarCellTitle")} description={t("iqac.aqarCellIntro")} />
        <CardBody className="space-y-4">
          <div className="space-y-1 text-sm">
            <p className="font-medium">{t("iqac.aqarMembers", { n: view.members.length })}</p>
            {view.members.length ? <ul className="list-disc pl-5">{view.members.map((m, i) => <li key={i}>{[m.name, m.as].filter(Boolean).join(", ")}</li>)}</ul> : none}
            <p className="pt-2 font-medium">{t("iqac.aqarMeetings", { n: view.meetings.length })}</p>
            {view.meetings.length ? <p>{view.meetings.map((d) => day(d, locale)).join("; ")}</p> : none}
          </div>
          <Part t={t} view={view} part="cell" of={{ links: a.links, establishedOn: a.establishedOn, cellFunds: a.cellFunds, approvedBy: a.approvedBy }}>
            <div className="grid gap-3 sm:grid-cols-2">
              {AQAR_LINK_ITEMS.map((item) => <Box key={item} t={t} canEdit={canEdit}><TextField name={`link.${item}`} type="url" maxLength={500} label={tt(`iqac.aqarLink.${item.replace(/\W/g, "_")}`)} defaultValue={a.links?.[item] ?? ""} /></Box>)}
              <div className="space-y-1">
                <Box t={t} canEdit={canEdit} said={!a.establishedOn && view.orderedOn ? day(view.orderedOn, locale) : undefined}><DateField name="establishedOn" label={t("iqac.aqarEstablished")} defaultValue={a.establishedOn ?? ""} /></Box>
                {view.orderedOn && view.orderedOn !== a.establishedOn ? <p className="text-sm text-fg-muted">{t(a.establishedOn ? "iqac.aqarOrderDiffers" : "iqac.aqarOrderPrinted", { date: day(view.orderedOn, locale) })}</p> : null}
              </div>
              <Box t={t} canEdit={canEdit} said={t(!a.cellFunds ? "iqac.aqarNotSaid" : a.cellFunds.received ? "iqac.answerYes" : "iqac.answerNo")}>
                <SelectField name="received" label={t("iqac.aqarCellFunds")} defaultValue={a.cellFunds ? (a.cellFunds.received ? "YES" : "NO") : ""}>
                  <option value="">{t("iqac.aqarNotSaid")}</option>
                  <option value="YES">{t("iqac.answerYes")}</option>
                  <option value="NO">{t("iqac.answerNo")}</option>
                </SelectField>
              </Box>
              <Box t={t} canEdit={canEdit}><TextField name="cellAmount" inputMode="decimal" label={t("iqac.aqarCellAmount")} defaultValue={rupees(a.cellFunds?.amountPaise)} /></Box>
              <Box t={t} canEdit={canEdit}><TextField name="approvedBody" maxLength={200} label={t("iqac.aqarApprovedBody")} hint={t("iqac.aqarApprovedHint")} defaultValue={a.approvedBy?.body ?? ""} /></Box>
              <Box t={t} canEdit={canEdit}><DateField name="approvedOn" label={t("iqac.aqarApprovedOn")} defaultValue={a.approvedBy?.on ?? ""} /></Box>
            </div>
          </Part>
        </CardBody>
      </Card>
      <Card data-testid="aqar-plan">
        <CardHeader title={t("iqac.aqarPlanTitle")} description={t("iqac.aqarPlanIntro")} />
        <CardBody>
          <Part t={t} view={view} part="plan" of={{ plan: a.plan }}>
            {plan.length ? plan.map((x, i) => (
              <div key={i} className="grid gap-3 sm:grid-cols-2">
                <Box t={t} canEdit={canEdit}><TextAreaField name={`action.${i}`} rows={2} maxLength={1000} label={t("iqac.aqarAction", { n: i + 1 })} defaultValue={x.action} /></Box>
                <Box t={t} canEdit={canEdit}><TextAreaField name={`outcome.${i}`} rows={2} maxLength={1000} label={t("iqac.aqarOutcome", { n: i + 1 })} defaultValue={x.outcome} /></Box>
              </div>
            )) : none}
          </Part>
        </CardBody>
      </Card>
      <Card data-testid="aqar-contributions">
        <CardHeader title={t("iqac.aqarContributionsTitle")} description={t("iqac.aqarContributionsIntro")} />
        <CardBody>
          <Part t={t} view={view} part="contributions" of={{ contributions: a.contributions }}>
            {contributions.length ? contributions.map((x, i) => <Box key={i} t={t} canEdit={canEdit}><TextAreaField name={`contribution.${i}`} rows={2} maxLength={1000} label={t("iqac.aqarContribution", { n: i + 1 })} defaultValue={x} /></Box>) : none}
          </Part>
        </CardBody>
      </Card>
      <Card data-testid="aqar-funds">
        <CardHeader title={t("iqac.aqarFundsTitle")} description={t("iqac.aqarFundsIntro")} />
        <CardBody>
          <Part t={t} view={view} part="funds" of={{ funds: a.funds }}>
            {funds.length ? funds.map((f, i) => (
              <div key={i} className="grid gap-3 sm:grid-cols-4">
                <Box t={t} canEdit={canEdit}><TextField name={`scheme.${i}`} maxLength={200} label={t("iqac.aqarScheme", { n: i + 1 })} defaultValue={f?.scheme ?? ""} /></Box>
                <Box t={t} canEdit={canEdit}><TextField name={`agency.${i}`} maxLength={200} label={t("iqac.aqarAgency", { n: i + 1 })} defaultValue={f?.agency ?? ""} /></Box>
                <Box t={t} canEdit={canEdit}><TextField name={`year.${i}`} type="number" min={1950} max={2100} label={t("iqac.aqarFundYear", { n: i + 1 })} defaultValue={f?.year ?? ""} /></Box>
                <Box t={t} canEdit={canEdit}><TextField name={`amount.${i}`} inputMode="decimal" label={t("iqac.aqarAmount", { n: i + 1 })} defaultValue={rupees(f?.amountPaise)} /></Box>
              </div>
            )) : none}
          </Part>
        </CardBody>
      </Card>
    </>
  );
}

const Lines = ({ rows }: { rows: AqarView["profile"] }) => (
  <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[1fr_auto]">
    {rows.map((l) => (
      <div key={l.label} className="contents">
        <dt className="text-fg-muted">{l.label}</dt>
        <dd className="tabular-nums">{l.value}</dd>
      </div>
    ))}
  </dl>
);

/** The statement on the education policy, with what the records count for it beside the boxes. */
export function AqarPolicyCard({ t, view }: Props) {
  const tt = keyed(t);
  const heads = AQAR_POLICY_HEADS.map((head) => (
    <Box key={head} t={t} canEdit={view.canEdit}><TextAreaField name={`policy.${head}`} rows={3} maxLength={4000} label={tt(`iqac.aqarPolicy.${head}`)} defaultValue={view.partA.policy?.[head] ?? ""} /></Box>
  ));
  return (
    <Card data-testid="aqar-policy">
      <CardHeader title={t("iqac.aqarPolicyTitle")} description={t("iqac.aqarPolicyIntro", { most: AQAR_POLICY_WORDS })} />
      <CardBody className="space-y-4">
        <Lines rows={view.policyCounts} />
        <Part t={t} view={view} part="policy" of={{ policy: view.partA.policy }}>
          {view.canEdit ? <WordCount words={view.policyWords} most={AQAR_POLICY_WORDS} className="space-y-3">{heads}</WordCount> : heads}
        </Part>
      </CardBody>
    </Card>
  );
}

/** The extended profile, then a fold for each criterion with every question of the form: the year's figure, and a box for what the college says of it. */
export function AqarQuestionCards({ t, view }: Props) {
  const tt = keyed(t);
  return (
    <>
      <Card data-testid="aqar-profile">
        <CardHeader title={t("iqac.aqarProfileTitle")} description={t("iqac.aqarProfileIntro")} />
        <CardBody className="space-y-3">
          <Lines rows={view.profile} />
          {view.noCycle ? <p className="text-sm text-fg-muted">{t("iqac.aqarProfileNoCycle")}</p> : null}
        </CardBody>
      </Card>
      <Card data-testid="aqar-questions">
        <CardHeader title={t("iqac.aqarQuestionsTitle")} description={t("iqac.aqarQuestionsIntro", { ...AQAR_ANSWER_WORDS })} />
        <CardBody className="space-y-3">
          {NAAC_CRITERIA.map((c) => {
            const asked = view.questions.filter((q) => q.criterion === c.code);
            const open = asked.filter((q) => !q.value).length;
            return (
              <details key={c.code} className="group/line rounded-[var(--radius-md)] border border-border p-3" data-testid={`aqar-criterion-${c.code}`}>
                <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-medium">
                  <span>{t("iqac.aqarCriterion", { code: c.code, name: tt(`iqac.aqarCriterionName.${c.code}`) })}</span>
                  <span className="flex items-center gap-2">
                    <Badge tone={open ? "warn" : "ok"}>{open ? t("iqac.aqarOpen", { n: open, of: asked.length }) : t("iqac.aqarAllAnswered")}</Badge>
                    <CaretDownIcon weight="bold" className="size-4 shrink-0 text-fg-muted transition-transform group-open/line:rotate-180" aria-hidden />
                  </span>
                </summary>
                {view.canEdit ? (
                  <ActionForm action={saveYearlyReportAction} className="mt-3 space-y-4">
                    <input type="hidden" name="reportYear" value={view.year} />
                    {asked.map((q) => <QuestionRow key={`${view.year}:${q.code}:${q.answer}`} t={t} canEdit question={q} />)}
                    <Button type="submit">{t("iqac.aqarSaveAnswers")}</Button>
                  </ActionForm>
                ) : (
                  <div className="mt-3 space-y-4">{asked.map((q) => <QuestionRow key={q.code} t={t} canEdit={false} question={q} />)}</div>
                )}
              </details>
            );
          })}
        </CardBody>
      </Card>
    </>
  );
}

function QuestionRow({ t, canEdit, question: q }: { t: Translate; canEdit: boolean; question: AqarView["questions"][number] }) {
  const counted = q.beside || Boolean(q.value && !q.answer && !q.fromCycle);
  return (
    <div className="space-y-2 border-t border-border pt-3 text-sm first:border-0 first:pt-0" data-testid={`aqar-${q.code}`}>
      {/* The question in NAAC's own words, which are English. */}
      <p><span className="font-mono text-fg-muted">{q.code}</span> <span lang="en">{q.text}</span></p>
      {counted ? <p className="tabular-nums">{t("iqac.aqarCounted", { value: q.value })}</p> : null}
      {q.numbers ? <p className="text-fg-muted">{q.numbers}</p> : null}
      {q.fromCycle ? <p className="text-fg-muted">{t("iqac.aqarFromCycle", { text: q.value })}</p> : null}
      {canEdit ? <AnswerBox t={t} counted={counted} question={q} /> : q.answer || !q.value ? <Said t={t} label={counted ? t("iqac.aqarAdded") : t("iqac.aqarAnswer", { code: q.code })} text={q.answer} /> : null}
    </div>
  );
}

function AnswerBox({ t, counted, question: q }: { t: Translate; counted: boolean; question: AqarView["questions"][number] }) {
  const box = <TextAreaField name={`answer.${q.code}`} rows={q.kind === "QlM" ? 4 : 2} maxLength={4000} label={t(q.kind === "QlM" ? "iqac.aqarAnswer" : counted ? "iqac.aqarBeside" : "iqac.aqarTyped", { code: q.code })} defaultValue={q.answer} />;
  return (
    <>
      <input type="hidden" name={`was.${q.code}`} value={q.answer} />
      {q.kind === "QlM" ? <WordCount words={wordsIn(q.answer)} most={AQAR_ANSWER_WORDS.most}>{box}</WordCount> : box}
    </>
  );
}
