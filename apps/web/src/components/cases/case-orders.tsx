import { CASE_HOLDS, caseActionsFor, isRelief, RELIEF_ACTIONS, type CaseDetail, type CaseKind, type CaseOrders } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DateTimeField } from "@/components/ui/date-time-field";
import { CheckboxField, DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { appealAction, appealResultAction, decideAction, holdAction, proposeAction, takeBackAction } from "@/app/(app)/cases/actions";
import { memberDetail, PAPER, PersonOptions } from "./case-forms";
import { Folded, personName, type Say } from "./parts";
import { MemberBoxes } from "./people-picker";

type Order = CaseOrders["items"][number];
const TONE: Record<string, "warn" | "ok" | "neutral"> = { PROPOSED: "warn", APPROVED: "ok" };

/** What was asked, proposed and decided in a case, with what the reader may do about each. `kind` is null for the head who sees the request for interim relief and nothing more. */
export function CaseOrdersCard({ o, kind, finding, members, s }: { o: CaseOrders; kind: CaseKind | null; finding: string | null; members: NonNullable<CaseDetail["members"]>; s: Say }) {
  const { t } = s;
  const penalties = finding === "PROVED";
  const relief = kind === "HARASSMENT";
  const holds = o.holds ?? (o.hold ? [o.hold] : []);
  const mayAsk = CASE_HOLDS.filter((code) => !holds.includes(code));
  return (
    <Card>
      <CardHeader title={t("casePages.ordersTitle")} id="orders" />
      <CardBody className="space-y-4 text-sm">
        {o.reliefOnly && o.asked.length > 0 ? (
          <ul className="space-y-1">
            {o.asked.map((a, i) => (
              <li key={i}>
                {[t("casePages.step.RELIEF_ASKED"), s.time(a.at), personName(o.people, a.partyId)].filter(Boolean).join(" · ")}
                {a.note ? <p className="whitespace-pre-wrap break-words text-fg-muted">{a.note}</p> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {o.items.length === 0 ? <p className="text-fg-muted">{t("casePages.noOrders")}</p> : null}
        <ul className="divide-y divide-border">
          {o.items.map((x) => (
            <li key={x.id} className="space-y-3 py-3">
              <OrderLine x={x} o={o} s={s} />
              {o.mayDecide.includes(x.id) ? <Decide x={x} o={o} members={members} s={s} /> : null}
              {o.mayTakeBack.includes(x.id) ? (
                <>
                  <p className="text-fg-muted">{t("casePages.orderOthers")}</p>
                  <Folded title={t("casePages.takeBack")}>
                    <ActionForm action={takeBackAction} className="space-y-4">
                      <input type="hidden" name="caseId" value={o.id} />
                      <input type="hidden" name="orderId" value={x.id} />
                      <TextAreaField name="reason" label={t("casePages.fieldReasons")} required maxLength={400} />
                      <Button type="submit" variant="secondary">{t("casePages.takeBack")}</Button>
                    </ActionForm>
                  </Folded>
                </>
              ) : null}
            </li>
          ))}
        </ul>
        {o.may.includes("PROPOSE") && (relief || penalties) ? (
          <Folded title={t("casePages.proposeTitle")} intro={[t("casePages.proposeIntro"), ...(penalties ? [] : [t("caseOrders.refuseNotProved")])].join(" ")}>
            <ActionForm action={proposeAction} className="space-y-4">
              <input type="hidden" name="caseId" value={o.id} />
              <SelectField name="actionCode" label={t("casePages.fieldAction")} required defaultValue="">
                <option value="">{t("casePages.choose")}</option>
                {relief ? <Actions codes={RELIEF_ACTIONS} label={t("casePages.groupRelief")} s={s} /> : null}
                {penalties && kind ? <Actions codes={caseActionsFor(kind, "STUDENT")} label={t("casePages.groupStudent")} s={s} /> : null}
                {penalties && kind ? <Actions codes={caseActionsFor(kind, "EMPLOYEE")} label={t("casePages.groupEmployee")} s={s} /> : null}
              </SelectField>
              <SelectField name="partyId" label={t("casePages.fieldFor")} required defaultValue="">
                <PersonOptions people={o.people} s={s} />
              </SelectField>
              <div className="grid gap-4 sm:grid-cols-2">
                <DateField name="fromOn" label={t("casePages.fieldFrom")} hint={t("casePages.periodHint")} />
                <DateField name="toOn" label={t("casePages.fieldTo")} />
              </div>
              <TextAreaField name="reasons" label={t("casePages.fieldReasons")} maxLength={4000} />
              <TextField name="note" label={t("casePages.fieldOrderNote")} maxLength={1000} />
              <Button type="submit">{t("casePages.savePropose")}</Button>
            </ActionForm>
          </Folded>
        ) : null}
        {o.may.includes("APPEAL") ? (
          <Folded title={t("casePages.appealTitle")} intro={kind === "RAGGING" ? t("casePages.appealVice") : undefined}>
            <ActionForm action={appealAction} className="space-y-4">
              <input type="hidden" name="caseId" value={o.id} />
              <SelectField name="partyId" label={t("casePages.fieldAppellant")} required defaultValue="">
                <PersonOptions people={o.people} s={s} />
              </SelectField>
              {kind === "HARASSMENT" ? <TextField name="to" label={t("casePages.fieldAppealTo")} hint={t("casePages.appealToHint")} required maxLength={200} /> : null}
              {kind === "HARASSMENT" ? <CheckboxField name="tribunal" label={t("casePages.appealTribunal")} /> : null}
              <DateTimeField name="at" label={t("casePages.fieldAt")} required />
              <TextAreaField name="note" label={t("casePages.fieldNote")} maxLength={4000} />
              <FileField name="file" label={t("casePages.fieldPaper")} accept={PAPER} />
              <Button type="submit">{t("casePages.saveAppeal")}</Button>
            </ActionForm>
          </Folded>
        ) : null}
        {o.may.includes("APPEAL_RESULT") ? (
          <Folded title={t("casePages.resultTitle")}>
            <ActionForm action={appealResultAction} className="space-y-4">
              <input type="hidden" name="caseId" value={o.id} />
              <SelectField name="partyId" label={t("casePages.fieldWhose")} hint={t("casePages.aboutHint")} defaultValue="">
                <PersonOptions people={o.people} s={s} />
              </SelectField>
              <DateTimeField name="at" label={t("casePages.fieldAt")} required />
              <SelectField name="orderStands" label={t("casePages.fieldResult")} required defaultValue="">
                <option value="">{t("casePages.choose")}</option>
                <option value="YES">{t("casePages.resultStands")}</option>
                <option value="NO">{t("casePages.resultFalls")}</option>
              </SelectField>
              <TextAreaField name="note" label={t("casePages.fieldNote")} maxLength={4000} />
              <FileField name="file" label={t("casePages.fieldPaper")} accept={PAPER} />
              <Button type="submit">{t("casePages.saveResult")}</Button>
            </ActionForm>
          </Folded>
        ) : null}
        {o.may.includes("HOLD") ? (
          <Folded title={t("casePages.holdTitle")} intro={t("casePages.holdIntro")}>
            {holds.map((code) => (
              <ActionForm key={code} action={holdAction} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <input type="hidden" name="caseId" value={o.id} />
                <input type="hidden" name="lift" value={code} />
                <p>{t("discipline.holdLine", { who: s.word(`casePages.hold.${code}`) })}</p>
                <Button type="submit" variant="secondary" aria-label={`${t("discipline.holdLift")}: ${s.word(`casePages.hold.${code}`)}`}>
                  {t("discipline.holdLift")}
                </Button>
              </ActionForm>
            ))}
            {mayAsk.length > 0 ? (
              <ActionForm action={holdAction} className="space-y-4">
                <input type="hidden" name="caseId" value={o.id} />
                <SelectField name="hold" label={t("casePages.fieldHold")} required defaultValue="">
                  <option value="">{t("casePages.choose")}</option>
                  {mayAsk.map((code) => (
                    <option key={code} value={code}>
                      {s.word(`casePages.hold.${code}`)}
                    </option>
                  ))}
                </SelectField>
                <DateTimeField name="at" label={t("casePages.fieldAt")} required />
                <TextAreaField name="note" label={t("casePages.fieldNote")} maxLength={1000} />
                <Button type="submit" variant="secondary">{t("casePages.saveHold")}</Button>
              </ActionForm>
            ) : null}
          </Folded>
        ) : null}
      </CardBody>
    </Card>
  );
}

function Actions({ codes, label, s }: { codes: readonly string[]; label: string; s: Say }) {
  if (codes.length === 0) return null;
  return (
    <optgroup label={label}>
      {codes.map((code) => (
        <option key={code} value={code}>
          {s.word(`casePages.action.${code}`)}
        </option>
      ))}
    </optgroup>
  );
}

function OrderLine({ x, o, s }: { x: Order; o: CaseOrders; s: Say }) {
  const { t } = s;
  const who = personName(o.people, x.partyId);
  return (
    <div className="space-y-1">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{s.word(`casePages.action.${x.actionCode}`)}</span>
        <Badge tone={TONE[x.state] ?? "neutral"}>{s.word(`casePages.orderState.${x.state}`)}</Badge>
        {isRelief(x.actionCode) ? <Badge tone="outline">{t("casePages.groupRelief")}</Badge> : null}
      </p>
      <p className="text-fg-muted">
        {[
          who ? t("casePages.orderFor", { name: who }) : null,
          x.fromOn && x.toOn ? t("casePages.orderPeriod", { from: s.day(x.fromOn), to: s.day(x.toOn) }) : null,
          x.proposedBy ? t("casePages.orderProposed", { name: x.proposedBy, date: s.time(x.proposedAt) }) : null,
          x.decidedAt && x.decidedBy ? t("casePages.orderDecided", { name: x.decidedBy, date: s.time(x.decidedAt) }) : null,
          x.inNameOf ? t("casePages.orderInName", { authority: s.word(`casePages.authority.${x.inNameOf}`) }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {[x.reasons, x.note].filter(Boolean).map((words, i) => (
        <p key={i} className="whitespace-pre-wrap break-words">
          {words}
        </p>
      ))}
    </div>
  );
}

function Decide({ x, o, members, s }: { x: Order; o: CaseOrders; members: NonNullable<CaseDetail["members"]>; s: Say }) {
  const { t } = s;
  const arc = o.inNameOf.includes("ARC");
  return (
    <Folded title={t("casePages.decide")}>
      <ActionForm action={decideAction} className="space-y-4">
        <input type="hidden" name="caseId" value={o.id} />
        <input type="hidden" name="orderId" value={x.id} />
        <SelectField name="approve" label={t("casePages.fieldDecision")} required defaultValue="">
          <option value="">{t("casePages.choose")}</option>
          <option value="YES">{t("casePages.decisionYes")}</option>
          <option value="NO">{t("casePages.decisionNo")}</option>
        </SelectField>
        <SelectField name="inNameOf" label={t("casePages.fieldInName")} required defaultValue={o.inNameOf[0]}>
          {o.inNameOf.map((code) => (
            <option key={code} value={code}>
              {s.word(`casePages.authority.${code}`)}
            </option>
          ))}
        </SelectField>
        {arc ? <MemberBoxes label={t("casePages.fieldSat")} members={members.filter((m) => !m.waits).map((m) => ({ id: m.id, name: m.name, detail: memberDetail(m, s) }))} empty={t("casePages.noMembers")} /> : null}
        <TextAreaField name="reasons" label={t("casePages.fieldReasons")} maxLength={4000} />
        <DateTimeField name="at" label={t("casePages.fieldDecidedAt")} hint={t("casePages.decidedHint")} />
        <FileField name="file" label={t(arc ? "casePages.fieldPaper" : "casePages.fieldDecisionPaper")} accept={PAPER} />
        <Button type="submit">{t("casePages.saveDecision")}</Button>
      </ActionForm>
    </Folded>
  );
}
