import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { CASE_HOLDS, DISCIPLINE_ACTIONS, isCollegeKind } from "@edulink/contracts";
import { FileLink, Typed } from "@/components/approval-points/point-card";
import { WhichTyped } from "@/components/cases/case-forms";
import { CasePapers } from "@/components/cases/papers";
import { PersonFinder } from "@/components/cases/person-finder";
import { TakeOff } from "@/components/cases/take-off";
import { day, keyed } from "@/components/iqac/parts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { PageHeader } from "@/components/ui/page-header";
import { disciplinePage } from "@/lib/cases/discipline";
import { dateKeyInZone, todayKey } from "@/lib/dates";
import { readRetentionConfig } from "@/lib/env";
import { getLocale, getT } from "@/lib/i18n/server";
import { institutionKindOf } from "@/lib/modules";
import { schoolZone } from "@/lib/school-zone";
import { requireRole } from "@/lib/tenancy";
import { addPersonAction, addStepAction, appealAction, appealResultAction, decideAction, findingAction, findPeopleAction, holdAction, proposeAction, removePersonAction, strikeStepAction, takeBackAction } from "../actions";

const ACCEPT = "application/pdf,image/*";
/** The steps the office writes here; an order, an appeal and a hold have their own forms. */
const STEPS = ["SHOW_CAUSE", "ANSWER", "HEARING_NOTICE", "HEARING", "NOTE"] as const;
const FINDINGS = ["PROVED", "NOT_PROVED", "NO_SUBSTANCE"] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("discipline.title"), robots: { index: false, follow: false } };
}

/** One matter of discipline, and what its reader may enter now. That it was opened is written down before a word of it is read. */
export default async function DisciplineCasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [t, locale, zone, { caseId }] = await Promise.all([getT(), getLocale(), schoolZone(ctx.schoolId), params]);
  const tt = keyed(t);
  const now = new Date();
  const { detail: c, orders, incidentAt } = await disciplinePage(ctx, caseId, now);
  const today = todayKey(zone, now);
  const on = (iso: string) => day(dateKeyInZone(new Date(iso), zone), locale);
  const nameOf = new Map(c.people.map((p) => [p.id, p.name]));
  const accused = c.people.find((p) => p.part === "COMPLAINED_OF");
  const steps = STEPS.filter((s) => c.may.includes(s));
  const strikes = c.may.includes("strike");
  const mayPropose = orders.may.includes("PROPOSE") && c.finding === "PROVED" && accused;
  const ordered = orders.items.some((o) => o.state === "APPROVED");
  const id = (
    <>
      <input type="hidden" name="caseId" value={c.id} />
      <input type="hidden" name="drawnAt" value={now.toISOString()} />
    </>
  );
  const dayField = <DateField label={t("discipline.day")} name="on" defaultValue={today} max={today} required />;
  const paperField = <FileField label={t("discipline.addPaper")} name="file" accept={ACCEPT} />;
  const grid = "grid gap-4 sm:grid-cols-2";
  const holds = orders.holds ?? [];
  const mayAsk = CASE_HOLDS.filter((h) => !holds.includes(h));

  return (
    <div className="space-y-5">
      <PageHeader title={t("discipline.matter", { reference: c.reference })} description={t("discipline.recorded")} back={{ href: "/cases/discipline", label: t("discipline.title") }} />

      <Card>
        <CardHeader title={t("discipline.charge")} />
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-fg-muted">
            <Badge tone={c.state === "RESOLVED" ? "ok" : "neutral"}>{tt(`discipline.state.${c.state}`)}</Badge>
            <span>{t("discipline.receivedLine", { date: day(c.receivedOn, locale) })}</span>
            {c.incidentOn ? <span>{t("discipline.happenedLine", { date: day(c.incidentOn, locale) })}</span> : null}
            {incidentAt ? <span>{t("discipline.fromIncident", { date: on(incidentAt) })}</span> : null}
            {c.closedOn ? <span>{t("discipline.closedLine", { date: day(c.closedOn, locale) })}</span> : null}
          </div>
          <Typed>{c.charge}</Typed>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("discipline.peopleTitle")} />
        <CardBody className="space-y-5">
          <ul className="divide-y divide-border">
            {c.people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm first:pt-0">
                <span className="min-w-0 break-words font-medium text-fg">{p.name}</span>
                <span className="text-fg-muted">{tt(`discipline.part.${p.part}`)}</span>
                {p.hasAccount ? null : <Badge tone="warn">{t("discipline.noAccount")}</Badge>}
                {p.mayGo ? <TakeOff action={removePersonAction} caseId={c.id} partyId={p.id} t={t} /> : null}
              </li>
            ))}
          </ul>
          {c.may.includes("people") ? (
            <Fold title={t("discipline.addPerson")} intro={t("discipline.addPersonIntro")}>
              <ActionForm action={addPersonAction} className={grid}>
                {id}
                <PersonFinder name="membershipId" label={t("discipline.person")} findLabel={t("discipline.findPerson")} search={findPeopleAction} />
                <TextField label={t("discipline.typedName")} name="typedName" maxLength={120} autoComplete="off" />
                <SelectField label={t("discipline.personPart")} name="part" defaultValue="WITNESS">
                  <option value="WITNESS">{t("discipline.part.WITNESS")}</option>
                  <option value="AFFECTED">{t("discipline.part.AFFECTED")}</option>
                </SelectField>
                <WhichTyped people={c.people} s={{ t, word: tt }} />
                <div>
                  <Button type="submit" variant="secondary">
                    {t("discipline.addPerson")}
                  </Button>
                </div>
              </ActionForm>
            </Fold>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("discipline.stepsTitle")} />
        <CardBody className="space-y-5">
          {c.steps.length === 0 ? <p className="text-sm text-fg-muted">{t("discipline.stepsNone")}</p> : null}
          <ol className="divide-y divide-border">
            {c.steps.map((s) => (
              <li key={s.id} className="space-y-1.5 py-3 text-sm first:pt-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className={s.struck ? "font-medium text-fg-muted line-through" : "font-medium text-fg"}>{tt(`discipline.step.${s.code}`)}</span>
                  {s.hold ? <span className="text-fg">{tt(`discipline.hold.${s.hold}`)}</span> : null}
                  <span className="text-fg-muted">{on(s.at)}</span>
                  {s.partyId && s.partyId !== accused?.id ? <span className="text-fg-muted">{nameOf.get(s.partyId)}</span> : null}
                  {s.by ? <span className="text-fg-muted">{t("discipline.byLine", { name: s.by })}</span> : null}
                </div>
                {s.note ? <Typed>{s.note}</Typed> : null}
                {s.fileId ? <FileLink fileId={s.fileId} label={t("discipline.paper")} /> : null}
                {s.struck ? (
                  <p className="text-fg-muted">{t("discipline.struck", { name: s.struck.by ?? "", reason: s.struck.reason })}</p>
                ) : strikes && ((STEPS as readonly string[]).includes(s.code) || s.code === "APPEAL") ? (
                  <Fold title={t("discipline.strike")}>
                    <ActionForm action={strikeStepAction} className={grid}>
                      {id}
                      <input type="hidden" name="stepId" value={s.id} />
                      <TextField label={t("discipline.strikeReason")} name="reason" minLength={4} maxLength={400} required />
                      <div className="flex items-end">
                        <Button type="submit" variant="secondary">
                          {t("discipline.strike")}
                        </Button>
                      </div>
                    </ActionForm>
                  </Fold>
                ) : null}
              </li>
            ))}
          </ol>
          {steps.length > 0 ? (
            <Fold title={t("discipline.addStep")} intro={t("discipline.addStepIntro")} open={c.steps.length === 0}>
              <ActionForm action={addStepAction} className={grid}>
                {id}
                <SelectField label={t("discipline.stepKind")} name="code" defaultValue={steps[0]}>
                  {steps.map((s) => (
                    <option key={s} value={s}>
                      {tt(`discipline.step.${s}`)}
                    </option>
                  ))}
                </SelectField>
                {dayField}
                <TextAreaField label={t("discipline.stepWords")} name="note" hint={t("discipline.stepWordsHint")} maxLength={4000} className="sm:col-span-2" />
                {c.people.length > 1 ? (
                  <SelectField label={t("discipline.stepAbout")} name="partyId" defaultValue="">
                    <option value="">{t("discipline.aboutAll")}</option>
                    {c.people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {`${p.name} (${tt(`discipline.part.${p.part}`)})`}
                      </option>
                    ))}
                  </SelectField>
                ) : null}
                {paperField}
                <div>
                  <Button type="submit">{t("discipline.saveStep")}</Button>
                </div>
              </ActionForm>
            </Fold>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("discipline.findingTitle")} />
        <CardBody className="space-y-5">
          <p className="text-sm text-fg">{c.finding ? tt(`discipline.finding.${c.finding}`) : t("discipline.findingNone")}</p>
          {c.may.includes("finding") && !ordered ? (
            <Fold title={t("discipline.saveFinding")} intro={t("discipline.findingIntro")}>
              <ActionForm action={findingAction} className={grid}>
                {id}
                <SelectField label={t("discipline.findingTitle")} name="finding" defaultValue={c.finding ?? ""} required={!c.finding}>
                  {c.finding ? <option value="">{t("discipline.takeFindingBack")}</option> : <option value="" disabled>{t("discipline.choose")}</option>}
                  {FINDINGS.map((f) => (
                    <option key={f} value={f}>
                      {tt(`discipline.finding.${f}`)}
                    </option>
                  ))}
                </SelectField>
                <TextAreaField label={t("discipline.findingNote")} name="note" maxLength={4000} className="sm:col-span-2" />
                <div>
                  <Button type="submit">{t("discipline.saveFinding")}</Button>
                </div>
              </ActionForm>
            </Fold>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("discipline.ordersTitle")} description={t("discipline.ordersNote")} />
        <CardBody className="space-y-5">
          {orders.items.length === 0 ? <p className="text-sm text-fg-muted">{t("discipline.ordersNone")}</p> : null}
          <ul className="divide-y divide-border">
            {orders.items.map((o) => (
              <li key={o.id} className="space-y-2 py-3 text-sm first:pt-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium text-fg">{tt(`discipline.action.${o.actionCode}`)}</span>
                  <Badge tone={o.state === "PROPOSED" ? "warn" : "neutral"}>{tt(`discipline.orderState.${o.state}`)}</Badge>
                  {o.fromOn && o.toOn ? <span className="text-fg-muted">{t("discipline.period", { from: day(o.fromOn, locale), to: day(o.toOn, locale) })}</span> : null}
                </div>
                {o.reasons ? <Typed>{o.reasons}</Typed> : null}
                {o.note ? <Typed>{o.note}</Typed> : null}
                <p className="text-fg-muted">
                  {o.proposedBy ? t("discipline.proposedLine", { name: o.proposedBy }) : null}
                  {o.decidedBy && o.decidedAt && o.inNameOf ? ` · ${t("discipline.decidedLine", { name: o.decidedBy, date: on(o.decidedAt) })} · ${tt(`discipline.authority.${o.inNameOf}`)}` : null}
                </p>
                {orders.mayDecide.includes(o.id) ? (
                  <ActionForm action={decideAction} className={grid}>
                    {id}
                    <input type="hidden" name="orderId" value={o.id} />
                    <SelectField label={t("discipline.decision")} name="approve" defaultValue="" required>
                      <option value="" disabled>
                        {t("discipline.choose")}
                      </option>
                      <option value="yes">{t("discipline.order")}</option>
                      <option value="no">{t("discipline.doNotOrder")}</option>
                    </SelectField>
                    <SelectField label={t("discipline.inNameOf")} name="inNameOf" defaultValue={orders.inNameOf[0]}>
                      {orders.inNameOf.map((a) => (
                        <option key={a} value={a}>
                          {tt(`discipline.authority.${a}`)}
                        </option>
                      ))}
                    </SelectField>
                    <TextAreaField label={t("discipline.decisionReasons")} name="reasons" hint={t("discipline.decisionReasonsHint")} maxLength={4000} className="sm:col-span-2" />
                    {dayField}
                    <FileField label={t("discipline.addPaper")} name="file" accept={ACCEPT} hint={t("discipline.decisionPaperHint")} />
                    <div>
                      <ConfirmSubmit confirm={t("discipline.decideConfirm")}>{t("discipline.decide")}</ConfirmSubmit>
                    </div>
                  </ActionForm>
                ) : null}
                {orders.mayTakeBack.includes(o.id) ? (
                  <Fold title={t("discipline.takeBack")}>
                    <ActionForm action={takeBackAction} className={grid}>
                      {id}
                      <input type="hidden" name="orderId" value={o.id} />
                      <TextField label={t("discipline.why")} name="reason" minLength={4} maxLength={400} required />
                      <div className="flex items-end">
                        <Button type="submit" variant="secondary">
                          {t("discipline.takeBack")}
                        </Button>
                      </div>
                    </ActionForm>
                  </Fold>
                ) : null}
              </li>
            ))}
          </ul>
          {mayPropose ? (
            <Fold title={t("discipline.proposeTitle")}>
              <ActionForm action={proposeAction} className={grid}>
                {id}
                <input type="hidden" name="partyId" value={accused.id} />
                <SelectField label={t("discipline.actionField")} name="actionCode" defaultValue="WARNING">
                  {DISCIPLINE_ACTIONS.map((a) => (
                    <option key={a} value={a}>
                      {tt(`discipline.action.${a}`)}
                    </option>
                  ))}
                </SelectField>
                <TextField label={t("discipline.actionNote")} name="note" hint={t("discipline.actionNoteHint")} maxLength={1000} />
                <DateField label={t("discipline.firstDay")} name="fromOn" hint={t("discipline.daysHint")} />
                <DateField label={t("discipline.lastDay")} name="toOn" />
                <TextAreaField label={t("discipline.reasons")} name="reasons" hint={t("discipline.reasonsHint")} maxLength={4000} className="sm:col-span-2" />
                <div>
                  <Button type="submit">{t("discipline.propose")}</Button>
                </div>
              </ActionForm>
            </Fold>
          ) : null}
        </CardBody>
      </Card>

      {(ordered || orders.may.includes("APPEAL_RESULT")) && accused ? (
        <Card>
          <CardHeader title={t(orders.may.includes("APPEAL_RESULT") ? "discipline.resultTitle" : "discipline.appealTitle")} description={orders.may.includes("APPEAL_RESULT") ? undefined : t("discipline.appealIntro")} />
          <CardBody>
            {orders.may.includes("APPEAL_RESULT") ? (
              <ActionForm action={appealResultAction} className={grid}>
                {id}
                <SelectField label={t("discipline.decision")} name="orderStands" defaultValue="" required>
                  <option value="" disabled>
                    {t("discipline.choose")}
                  </option>
                  <option value="yes">{t("discipline.stands")}</option>
                  <option value="no">{t("discipline.fallen")}</option>
                </SelectField>
                {dayField}
                <TextAreaField label={t("discipline.resultWords")} name="note" maxLength={4000} className="sm:col-span-2" />
                {paperField}
                <div>
                  <Button type="submit">{t("discipline.enterResult")}</Button>
                </div>
              </ActionForm>
            ) : (
              <Fold title={t("discipline.enterAppeal")}>
                <ActionForm action={appealAction} className={grid}>
                  {id}
                  <input type="hidden" name="partyId" value={accused.id} />
                  <TextField label={t("discipline.appealTo")} name="to" hint={t("discipline.appealToHint")} maxLength={200} />
                  {dayField}
                  <TextAreaField label={t("discipline.appealWords")} name="note" maxLength={4000} className="sm:col-span-2" />
                  {paperField}
                  <div>
                    <Button type="submit" variant="secondary">
                      {t("discipline.enterAppeal")}
                    </Button>
                  </div>
                </ActionForm>
              </Fold>
            )}
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title={t("discipline.holdTitle")} description={t("discipline.holdIntro", { years: readRetentionConfig().config.caseYears })} />
        <CardBody className="space-y-3">
          {holds.map((h) => (
            <ActionForm key={h} action={holdAction} className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {id}
              <input type="hidden" name="lift" value={h} />
              <p className="text-sm text-fg">{t("discipline.holdLine", { who: tt(`discipline.hold.${h}`) })}</p>
              <Button type="submit" variant="secondary" aria-label={`${t("discipline.holdLift")}: ${tt(`discipline.hold.${h}`)}`}>
                {t("discipline.holdLift")}
              </Button>
            </ActionForm>
          ))}
          {mayAsk.length > 0 ? (
            <ActionForm action={holdAction} className={grid}>
              {id}
              <SelectField label={t("discipline.holdFor")} name="hold" defaultValue={mayAsk[0]}>
                {mayAsk.map((h) => (
                  <option key={h} value={h}>
                    {tt(`discipline.hold.${h}`)}
                  </option>
                ))}
              </SelectField>
              <div className="flex items-end">
                <Button type="submit" variant="secondary">
                  {t("discipline.holdPut")}
                </Button>
              </div>
            </ActionForm>
          ) : null}
        </CardBody>
      </Card>

      <CasePapers c={c} timeZone={zone} t={t} locale={locale} />

      {c.reads ? (
        <Card>
          <CardHeader title={t("discipline.readsTitle")} />
          <CardBody className="space-y-2 text-sm">
            <ul className="space-y-1">
              {c.reads.map((r, i) => (
                <li key={`${r.at}-${i}`}>{t("discipline.readLine", { name: r.by, date: on(r.at) })}</li>
              ))}
            </ul>
            {c.readsMore ? <p className="text-fg-muted">{t("discipline.readsMore")}</p> : null}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

/** A form that stands closed until it is asked for, so that the matter reads before its forms. */
function Fold({ title, intro, open, children }: { title: string; intro?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="rounded-[var(--radius-md)] border border-border px-4" open={open}>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-fg">{title}</summary>
      <div className="space-y-4 pb-4 pt-2">
        {intro ? <p className="text-sm text-fg-muted">{intro}</p> : null}
        {children}
      </div>
    </details>
  );
}
