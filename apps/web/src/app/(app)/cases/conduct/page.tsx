import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ScrollIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind } from "@edulink/contracts";
import { FileLink, Typed } from "@/components/approval-points/point-card";
import { ClassTicks } from "@/components/cases/class-ticks";
import { day } from "@/components/iqac/parts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextAreaField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { conductClasses, conductFor, conductSigners } from "@/lib/conduct";
import { todayKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { institutionKindOf } from "@/lib/modules";
import { schoolZone } from "@/lib/school-zone";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";
import { requireRole } from "@/lib/tenancy";
import { markPaperAction, saveVersionAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("conduct.title"), robots: { index: false, follow: false } };
}

/** The code of conduct (24 Dec 2026): every colleague reads it, the office and the principal see who has signed, and the office writes. */
export default async function ConductPage({ searchParams }: { searchParams: Promise<{ v?: string; class?: string }> }) {
  const ctx = await requireRole(...SIGNED_IN_STAFF_ROLES);
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [t, locale, zone, sp, code] = await Promise.all([getT(), getLocale(), schoolZone(ctx.schoolId), searchParams, conductFor(ctx)]);
  const today = todayKey(zone);
  const office = ctx.role === "ADMIN" || ctx.role === "PRINCIPAL";
  const begun = code.versions.filter((v) => v.firstDay <= today);
  const chosen = begun.find((v) => v.id === sp.v) ?? begun[0];
  const classes = office && chosen ? await conductClasses(ctx) : [];
  // Nothing is listed before a class is asked for: `-` is the students who are in none.
  const classId = sp.class === "-" ? null : classes.find((k) => k.id === sp.class)?.id;
  const signers = office && chosen && classId !== undefined ? await conductSigners(ctx, chosen.id, classId) : null;
  // Two students of one name are told apart by their number.
  const named = (i: { name: string; studentCode: string | null }) => (i.studentCode ? `${i.name} (${i.studentCode})` : i.name);
  const unsigned = signers?.items.filter((i) => !i.signedOn) ?? [];
  const shown = office ? code.versions : [...code.versions, ...(code.current ? [code.current] : [])];
  return (
    <div className="space-y-5">
      <PageHeader title={t("conduct.title")} description={t(office ? "conduct.intro" : "conduct.introRead")} />
      <Card>
        <CardHeader title={t("conduct.versionsTitle")} description={code.waiting === undefined || !code.current ? undefined : t("conduct.waiting", { count: code.waiting })} />
        <CardBody>
          {shown.length === 0 ? (
            <EmptyState icon={<ScrollIcon weight="duotone" />} title={t("conduct.noneTitle")} description={t(code.canWrite ? "conduct.noneOffice" : "conduct.noneBody")} />
          ) : (
            <ul className="divide-y divide-border">
              {shown.map((v) => (
                <li key={v.id} className="space-y-2 py-4 first:pt-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                    <span className="font-medium text-fg">{t("conduct.version", { number: v.version })}</span>
                    {v.id === code.current?.id ? <Badge tone="ok">{t("conduct.inForce")}</Badge> : v.firstDay > today ? <Badge>{t("conduct.upcoming")}</Badge> : null}
                    <span className="text-fg-muted">{t("conduct.since", { date: day(v.firstDay, locale) })}</span>
                    {v.signed === undefined ? null : <span className="text-fg-muted">{t("conduct.signedCount", { count: v.signed })}</span>}
                  </div>
                  {v.fileId ? <FileLink fileId={v.fileId} label={t("conduct.openFile")} /> : null}
                  {v.text ? (
                    <details open={v.id === code.current?.id && !office}>
                      <summary className="flex min-h-11 cursor-pointer items-center text-sm text-accent-strong underline">{t("conduct.readText")}</summary>
                      <Typed>{v.text}</Typed>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {code.versionsMore ? <p className="mt-3 text-sm text-fg-muted">{t("conduct.versionsMore")}</p> : null}
        </CardBody>
      </Card>

      {office && chosen ? (
        <Card>
          <CardHeader title={t("conduct.signersTitle")} description={t("conduct.signersIntro")} />
          <CardBody className="space-y-5">
            <form className="grid gap-4 sm:grid-cols-3" action="/cases/conduct">
              <SelectField label={t("conduct.versionField")} name="v" defaultValue={chosen.id}>
                {begun.map((v) => (
                  <option key={v.id} value={v.id}>
                    {t("conduct.version", { number: v.version })}
                  </option>
                ))}
              </SelectField>
              <SelectField label={t("conduct.classField")} name="class" defaultValue={classId ?? "-"}>
                {classes.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
                <option value="-">{t("conduct.noClass")}</option>
              </SelectField>
              <div className="flex items-end">
                <Button type="submit" variant="secondary">
                  {t("conduct.show")}
                </Button>
              </div>
            </form>
            {signers ? (
              <>
                {signers.items.length === 0 ? <p className="text-sm text-fg-muted">{t("conduct.nobody")}</p> : null}
                {signers.more ? <p className="text-sm text-fg-muted">{t("conduct.classCut", { count: signers.items.length })}</p> : null}
                <ul className="divide-y divide-border">
                  {signers.items
                    .filter((i) => i.signedOn)
                    .map((i) => (
                      <li key={i.studentMembershipId} className="flex flex-wrap gap-x-3 gap-y-1 py-2.5 text-sm first:pt-0">
                        <span className="min-w-0 break-words font-medium text-fg">{named(i)}</span>
                        <span className="text-fg-muted">{i.how === "PAPER" ? t("conduct.rowPaper", { date: day(i.signedOn!, locale), name: i.markedBy ?? "" }) : t("conduct.rowApp", { date: day(i.signedOn!, locale) })}</span>
                      </li>
                    ))}
                </ul>
                {signers.items.length > 0 && unsigned.length === 0 ? <p className="text-sm text-fg-muted">{t("conduct.allSigned")}</p> : null}
                {unsigned.length > 0 && code.canWrite ? (
                  <section className="space-y-3">
                    <h3 className="text-sm font-semibold text-fg">{t("conduct.paperTitle")}</h3>
                    <p className="text-sm text-fg-muted">{t("conduct.paperIntro")}</p>
                    <ActionForm action={markPaperAction} className="space-y-4">
                      <input type="hidden" name="codeId" value={chosen.id} />
                      <ClassTicks key={unsigned.map((u) => u.studentMembershipId).join()} name="student" students={unsigned.map((u) => ({ id: u.studentMembershipId, name: u.name, code: u.studentCode }))} />
                      <DateField label={t("conduct.signedOn")} name="signedOn" defaultValue={today} max={today} required />
                      <ConfirmSubmit confirm={t("conduct.markConfirm")}>{t("conduct.mark")}</ConfirmSubmit>
                    </ActionForm>
                  </section>
                ) : unsigned.length > 0 ? (
                  <p className="text-sm text-fg-muted">{`${t("conduct.waiting", { count: unsigned.length })}. ${unsigned.map(named).join(", ")}`}</p>
                ) : null}
              </>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      {code.canWrite ? (
        <Card>
          <CardHeader title={t("conduct.newTitle")} description={t("conduct.newIntro")} />
          <CardBody>
            <ActionForm action={saveVersionAction} className="grid gap-4 sm:grid-cols-2">
              <DateField label={t("conduct.firstDay")} name="firstDay" hint={t("conduct.firstDayHint")} defaultValue={today} required />
              <FileField label={t("conduct.file")} name="file" accept="application/pdf,image/*" hint={t("conduct.fileHint")} />
              <TextAreaField label={t("conduct.text")} name="text" hint={t("conduct.textHint")} maxLength={60_000} rows={10} className="sm:col-span-2" />
              <div>
                <ConfirmSubmit confirm={t("conduct.saveConfirm")}>{t("conduct.save")}</ConfirmSubmit>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
