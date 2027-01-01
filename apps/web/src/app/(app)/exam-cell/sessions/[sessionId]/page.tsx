import type { Metadata } from "next";
import Link from "next/link";
import { schoolZone } from "@/lib/school-zone";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { getLocale, getT } from "@/lib/i18n/server";
import { sessionView } from "@/lib/exam-cell";
import { latePapers, ordersToTakeBack } from "@/lib/exam-cell-after";
import { db } from "@/lib/db";
import { termsOf } from "@/lib/exam-cell-academics";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateField, TextField } from "@/components/ui/field";
import { DateTimeField } from "@/components/ui/date-time-field";
import { CellOff, FORM_STATUS_KEY, Hidden, Labelled, SessionFrame, localInput, maySend, money, when } from "@/components/exam-cell/parts";
import { LatePaperCard } from "@/components/exam-cell/late-paper";
import { decideFormAction, generateFormsAction, sessionStatusAction, submitFormAction, updateSessionAction } from "../../actions";
import { fieldClass } from "@/components/ui/field-class";
import { ActionForm } from "@/components/ui/action-form";
import { FEE_DEMAND_STATUS_KEY } from "@/app/(app)/parent/fees/labels";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("examCell.tabForms"), robots: { index: false, follow: false } };
}

const NEXT: Record<string, "FORMS" | "CONDUCT" | "ASSESSMENT" | "CLOSED" | null> = { DRAFT: "FORMS", FORMS: "CONDUCT", CONDUCT: "ASSESSMENT", ASSESSMENT: null, PUBLISHED: "CLOSED", CLOSED: null };

/** A session's forms: generate them, decide each submitted one, move the session forward, export the list for the university. */
export default async function SessionFormsPage({ params, searchParams }: { params: Promise<{ sessionId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireRole("EXAM_CONTROLLER", "ADMIN", "PRINCIPAL");
  const [t, locale, on, kind, zone] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "EXAMS"), institutionKindOf(ctx.schoolId), schoolZone(ctx.schoolId)]);
  if (!on) return <CellOff t={t} college={isCollegeKind(kind)} />;
  const { sessionId } = await params;
  const { ok, error } = await searchParams;
  const [s, terms] = await Promise.all([sessionView(ctx, sessionId), termsOf(ctx.schoolId)]);
  // The fee head may change while the session is a draft (no form exists yet); once forms exist each form's demand was raised under it, so it is fixed.
  const feeHeads = s.canWrite && s.status === "DRAFT" ? await db.feeHead.findMany({ where: { schoolId: ctx.schoolId, retiredAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [];
  const back = `/exam-cell/sessions/${s.id}`;
  const next = NEXT[s.status];
  const slab = s.lateFeeSlabs[0];
  return (
    <SessionFrame t={t} session={s} current="forms" autonomous={s.autonomous} ok={ok} error={error}>
      <Card>
        <CardHeader title={t("examCell.windowTitle")} description={t("examCell.windowLine", { opens: when(s.formOpensAt, locale, zone), closes: when(s.formClosesAt, locale, zone), course: money(s.feePerCoursePaise, locale), backlog: money(s.feePerBacklogPaise, locale) })} />
        {s.canWrite ? (
          <CardBody className="flex flex-wrap gap-2">
            {s.status === "DRAFT" || s.status === "FORMS" ? (
              <ActionForm action={generateFormsAction} className="space-y-2">
                <Hidden fields={{ sessionId: s.id, back }} />
                <Button type="submit" variant="secondary">
                  {t("examCell.generateForms")}
                </Button>
              </ActionForm>
            ) : null}
            {next ? (
              <ActionForm action={sessionStatusAction} className="space-y-2">
                <Hidden fields={{ sessionId: s.id, status: next, back }} />
                <Button type="submit">{t(`examCell.moveTo${next}` as const)}</Button>
              </ActionForm>
            ) : null}
            <Button asChild variant="ghost">
              <Link href={`/exam-cell/sessions/${s.id}/export?kind=forms`}>{t("examCell.exportForms")}</Link>
            </Button>
          </CardBody>
        ) : null}
      </Card>

      <Card>
        <CardHeader title={t("examCell.formsTitle")} description={t("examCell.formsCountLine", { count: s.forms.length })} />
        <CardBody className="p-0">
          {s.forms.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-fg-muted">{t("examCell.noForms")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {s.forms.map((f) => (
                <li key={f.id} className="space-y-2 px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-fg">
                      {f.name} <span className="font-normal text-fg-muted">{f.code ?? ""}</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone={f.status === "APPROVED" ? "ok" : f.status === "REFUSED" ? "danger" : f.status === "SUBMITTED" ? "accent" : "neutral"}>{t(FORM_STATUS_KEY[f.status]!)}</Badge>
                      {f.hallTicket ? <Badge tone="info">{[f.hallTicket.number, f.hallTicket.universitySeatNo].filter(Boolean).join(" · ")}</Badge> : null}
                      {f.lockedAt ? <Badge tone="outline">{t("examCell.locked")}</Badge> : null}
                    </div>
                  </div>
                  <p className="text-xs text-fg-muted">
                    {[
                      f.courses.length === 0 ? t("examCell.noPaperShort") : f.courses.map((c) => `${c.code}${c.kind === "BACKLOG" ? ` (${t("examCell.backlogShort")})` : ""}`).join(", "),
                      f.status !== "DRAFT" ? t("examCell.feeLine", { fee: money(f.feePaise + f.lateFeePaise, locale) }) : "",
                      f.demandStatus ? t("examCell.demandStatus", { status: FEE_DEMAND_STATUS_KEY[f.demandStatus] ? t(FEE_DEMAND_STATUS_KEY[f.demandStatus]!) : f.demandStatus }) : "",
                      ...(f.moreCharges ?? []).map((m) => `${t("examCell.addedCharge", { fee: money(m.feePaise, locale) })}${m.demandStatus && FEE_DEMAND_STATUS_KEY[m.demandStatus] ? ` (${t(FEE_DEMAND_STATUS_KEY[m.demandStatus]!)})` : ""}`),
                      ...(["BARRED", "LEFT"] as const).map((mark) => {
                        const codes = (f.paperMarks ?? []).filter((p) => p.mark === mark).map((p) => p.code).join(", ");
                        return codes ? t(mark === "BARRED" ? "examCell.barredLine" : "examCell.leftLine", { courses: codes }) : "";
                      }),
                      f.refusalReason ? t("examCell.refusedBecause", { reason: f.refusalReason }) : "",
                      f.waiverReason ? t("examCell.waived", { reason: f.waiverReason }) : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {s.canWrite && maySend(f) && s.status === "FORMS" ? (
                    <ActionForm action={submitFormAction} className="space-y-2">
                      <Hidden fields={{ formId: f.id, back }} />
                      <Button type="submit" size="sm" variant="secondary">
                        {t(f.status === "REFUSED" ? "examCell.submitForAgain" : "examCell.submitFor")}
                      </Button>
                    </ActionForm>
                  ) : null}
                  {s.canWrite && f.status === "SUBMITTED" && !f.lockedAt ? (
                    <ActionForm action={decideFormAction} className="flex flex-wrap items-end gap-2">
                      <Hidden fields={{ formId: f.id, back }} />
                      <TextField label={t("examCell.reason")} name="reason" maxLength={300} className="min-w-48 flex-1" />
                      <label className="flex min-h-11 items-center gap-2 text-sm">
                        <input type="checkbox" name="waiveFee" value="1" /> {t("examCell.waiveFee")}
                      </label>
                      <Button type="submit" size="sm" name="approve" value="1">
                        {t("examCell.approve")}
                      </Button>
                      <Button type="submit" size="sm" variant="secondary" name="approve" value="0">
                        {t("examCell.refuse")}
                      </Button>
                    </ActionForm>
                  ) : null}
                  {s.canWrite && s.status === "FORMS" && f.status === "APPROVED" && !f.lockedAt && (f.paperMarks ?? []).some((p) => p.mark === "BARRED") ? (
                    <ActionForm action={decideFormAction} className="flex flex-wrap items-end gap-2">
                      <Hidden fields={{ formId: f.id, back, approve: "0", sendBack: "1" }} />
                      <p className="w-full text-xs text-fg-muted">{t("examCell.sendBackHint")}</p>
                      <Labelled label={t("examCell.reason")} className="min-w-48 flex-1">
                        <input name="reason" required minLength={3} maxLength={300} className={fieldClass()} />
                      </Labelled>
                      <Button type="submit" size="sm" variant="secondary">
                        {t("examCell.sendBack")}
                      </Button>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <LatePaperCard t={t} session={s} late={await latePapers(ctx, s.id)} mayTakeBack={await ordersToTakeBack(ctx, s.id)} back={back} />

      {s.canWrite && (s.status === "DRAFT" || s.status === "FORMS") ? (
        <Card>
          <CardHeader title={t("examCell.editSession")} />
          <CardBody>
            <ActionForm action={updateSessionAction} className="grid gap-4 sm:grid-cols-2">
              <Hidden fields={{ sessionId: s.id, back }} />
              <Labelled label={t("examCell.fieldName")}>
                <input name="name" required defaultValue={s.name} className={fieldClass()} />
              </Labelled>
              <Labelled label={t("examCell.fieldTerm")}>
                <select name="termId" defaultValue={s.termId} className={fieldClass()}>
                  {terms.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </Labelled>
              <Labelled label={t("examCell.fieldKind")}>
                <select name="kind" defaultValue={s.kind} className={fieldClass()}>
                  <option value="REGULAR">{t("examCell.kindREGULAR")}</option>
                  <option value="SUPPLEMENTARY">{t("examCell.kindSUPPLEMENTARY")}</option>
                </select>
              </Labelled>
              {s.status === "DRAFT" ? (
                <Labelled label={t("examCell.fieldFeeHead")}>
                  <select name="feeHeadId" defaultValue={s.feeHeadId ?? ""} className={fieldClass()}>
                    <option value="">{t("examCell.noFeeHead")}</option>
                    {feeHeads.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </Labelled>
              ) : (
                <div className="space-y-1.5">
                  <input type="hidden" name="feeHeadId" value={s.feeHeadId ?? ""} />
                  <p className="text-sm text-fg-muted">{t("examCell.feeHeadFixed")}</p>
                </div>
              )}
              <DateTimeField label={t("examCell.fieldOpens")} name="formOpensAt" defaultValue={localInput(s.formOpensAt, zone)} defaultTime="00:00" />
              <DateTimeField label={t("examCell.fieldCloses")} name="formClosesAt" defaultValue={localInput(s.formClosesAt, zone)} defaultTime="23:59" />
              <Labelled label={t("examCell.fieldFeePerCourse")}>
                <input name="feePerCourse" defaultValue={String(s.feePerCoursePaise / 100)} className={fieldClass()} />
              </Labelled>
              <Labelled label={t("examCell.fieldFeePerBacklog")}>
                <input name="feePerBacklog" defaultValue={String(s.feePerBacklogPaise / 100)} className={fieldClass()} />
              </Labelled>
              <Labelled label={t("examCell.fieldPhotocopyFee")}>
                <input name="photocopyFee" defaultValue={String(s.photocopyFeePaise / 100)} className={fieldClass()} />
              </Labelled>
              <Labelled label={t("examCell.fieldRevalFee")}>
                <input name="revalFee" defaultValue={String(s.revalFeePaise / 100)} className={fieldClass()} />
              </Labelled>
              <DateField label={t("examCell.fieldLateFrom")} name="slabFrom1" defaultValue={slab?.fromDateKey ?? ""} />
              <Labelled label={t("examCell.fieldLateFee")}>
                <input name="slabFee1" defaultValue={slab ? String(slab.paise / 100) : ""} className={fieldClass()} />
              </Labelled>
              <div className="sm:col-span-2">
                <Button type="submit">{t("examCell.saveSession")}</Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </SessionFrame>
  );
}
