import Link from "next/link";
import { PencilSimpleLineIcon } from "@phosphor-icons/react/ssr";
import type { InternalCorrection, InternalCorrections } from "@edulink/contracts";
import { askCorrectionAction, decideCorrectionAction, withdrawCorrectionAction } from "@/app/(app)/faculty/correction-actions";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { LINK } from "@/components/module-flash";
import { formatInZone } from "@/lib/dates";
import { zoneOf } from "@/lib/academics";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { internalCorrections } from "@/lib/internal-corrections";
import { isModuleOn } from "@/lib/modules";
import type { ActiveContext } from "@/lib/session";

/**
 * The corrections of closed internal marks (internal-corrections.ts): with a course, its own with the form to ask for one;
 * without, what waits, on the head's page and the examination cell's. Nothing is drawn where there is nothing to say.
 */
export async function CorrectionsCard({ ctx, offeringId }: { ctx: ActiveContext; offeringId?: string }) {
  if (!(await isModuleOn(ctx.schoolId, "ACADEMICS"))) return null;
  const { items, ask } = await internalCorrections(ctx, { offeringId });
  if (!items.length && !ask) return null;
  const [t, locale, timezone] = await Promise.all([getT(), getLocale(), zoneOf(ctx.schoolId ?? "")]);
  const day = (iso: string) => formatInZone(new Date(iso), timezone, { day: "numeric", month: "short", year: "numeric" }, locale);
  const head = offeringId ? ({ title: "academics.correctionTitle", body: "academics.correctionBody" } as const) : ({ title: "academics.correctionsTitle", body: ctx.role === "HOD" ? "academics.correctionsHeadBody" : "academics.correctionsCellBody" } as const);
  return (
    <Card data-testid="internal-corrections">
      <CardHeader icon={<PencilSimpleLineIcon weight="duotone" className="size-5" />} title={t(head.title)} description={t(head.body)} />
      <CardBody className="space-y-4">
        {ask ? <AskForm t={t} offeringId={offeringId!} ask={ask} /> : null}
        {items.length ? (
          <ul className="divide-y divide-border text-sm">
            {items.map((i) => <CorrectionRow key={i.id} t={t} day={day} item={i} cell={ctx.role === "EXAM_CONTROLLER" || ctx.role === "ADMIN" || ctx.role === "PRINCIPAL"} linked={!offeringId && ctx.role === "HOD"} />)}
          </ul>
        ) : null}
      </CardBody>
    </Card>
  );
}

function AskForm({ t, offeringId, ask }: { t: Translate; offeringId: string; ask: NonNullable<InternalCorrections["ask"]> }) {
  return (
    <ActionForm action={askCorrectionAction} className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="offeringId" value={offeringId} />
      <SelectField label={t("academics.colStudent")} name="studentMembershipId" required>
        <option value="">—</option>
        {ask.students.map((s) => <option key={s.studentMembershipId} value={s.studentMembershipId}>{`${s.rollNumber ?? ""} ${s.name}`.trim()}</option>)}
      </SelectField>
      <SelectField label={t("academics.fieldComponent")} name="componentId" required>
        <option value="">—</option>
        {ask.tests.map((k) => <option key={k.componentId} value={k.componentId}>{`${k.name} (${k.maxMarks})`}</option>)}
      </SelectField>
      <TextField label={t("academics.correctionMark")} name="marks" required maxLength={6} hint={t("academics.correctionMarkHint")} />
      <TextAreaField className="sm:col-span-3" label={t("academics.correctionReason")} name="reason" rows={2} required minLength={4} maxLength={400} hint={t("academics.correctionReasonHint")} />
      <p className="text-sm text-fg-muted sm:col-span-3">{t("academics.correctionWho")}</p>
      <div>
        <Button type="submit" variant="secondary">{t("academics.correctionAsk")}</Button>
      </div>
    </ActionForm>
  );
}

function CorrectionRow({ t, day, item: i, cell, linked }: { t: Translate; day: (iso: string) => string; item: InternalCorrection; cell: boolean; linked: boolean }) {
  const line = t("academics.correctionLine", { student: i.studentName, course: [i.courseCode, i.divisionName].filter(Boolean).join(" "), test: i.test, from: i.from ?? t("academics.correctionNone"), to: i.to ?? t("academics.absentShort"), max: i.maxMarks });
  const answered = { name: i.decidedByName ?? "—", date: i.decidedAt ? day(i.decidedAt) : "—" };
  return (
    <li className="space-y-2 py-3">
      <p className="font-medium text-fg">{linked ? <Link className={LINK} href={`/faculty/offerings/${i.offeringId}?tab=marks`}>{line}</Link> : line}</p>
      <p className="text-fg-muted">{t("academics.correctionAskedBy", { name: i.askedByName ?? "—", date: day(i.askedAt), reason: i.reason })}</p>
      {i.waitsFor ? <Badge tone="warn">{t(`academics.correctionWaits${i.waitsFor}`)}</Badge> : null}
      {i.status === "AGREED" ? <p>{t("academics.correctionAgreedBy", answered)}{i.decisionNote ? ` · ${i.decisionNote}` : ""}</p> : null}
      {i.status === "REFUSED" ? <p>{t("academics.correctionRefusedBy", { ...answered, note: i.decisionNote ?? "—" })}</p> : null}
      {i.status === "WITHDRAWN" ? <p>{t("academics.correctionTakenBack", answered)}</p> : null}
      {i.results.map((r) => (
        <p key={r.sessionId} className={r.state === "RERUN" ? "text-warn" : "text-fg-muted"}>
          {t(r.state === "UNIVERSITY" ? "academics.correctionUniversity" : r.computed ? "academics.correctionComputed" : "academics.correctionRerun", { session: r.sessionName })}{" "}
          {cell && r.state === "RERUN" ? <Link className={LINK} href={`/exam-cell/sessions/${r.sessionId}/results`}>{t("academics.correctionOpenResults")}</Link> : null}
        </p>
      ))}
      {i.canDecide ? (
        <ActionForm action={decideCorrectionAction} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="offeringId" value={i.offeringId} />
          <input type="hidden" name="correctionId" value={i.id} />
          {/* Of several lines: in a box of one, Enter after the reason for refusing would press the first button, "Agree". */}
          <TextAreaField label={t("academics.correctionNote")} name="note" rows={2} maxLength={400} />
          <Button type="submit" size="sm" name="approve" value="1">{t("academics.correctionAgree")}</Button>
          <Button type="submit" size="sm" variant="secondary" name="approve" value="0">{t("academics.correctionRefuse")}</Button>
        </ActionForm>
      ) : null}
      {i.canWithdraw ? (
        <ActionForm action={withdrawCorrectionAction}>
          <input type="hidden" name="offeringId" value={i.offeringId} />
          <input type="hidden" name="correctionId" value={i.id} />
          <Button type="submit" size="sm" variant="ghost">{t("academics.correctionWithdraw")}</Button>
        </ActionForm>
      ) : null}
    </li>
  );
}
