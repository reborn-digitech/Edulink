import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircleIcon } from "@phosphor-icons/react/ssr";
import { AccessError } from "@/lib/access-error";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { TextField } from "@/components/ui/field";
import { Hidden } from "@/components/college-office/parts";
import { itemWord, kindWord, NotHere, SafetyForm, safetyKeeper, SAFETY_PAGE, StateBadge } from "@/components/safety-register/parts";
import { formatDateKey } from "@/lib/dates";
import { getT } from "@/lib/i18n/server";
import { safetyEvent, safetyRegister } from "@/lib/safety-register";
import { momentFormatter, schoolZone } from "@/lib/school-zone";
import { strikeSafetyEventAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("safetyRegister.title"), robots: { index: false, follow: false } };
}

/** One entry of the register: read, corrected, or taken back with a reason. */
export default async function SafetyEventPage({ params, searchParams }: { params: Promise<{ eventId: string }>; searchParams?: Promise<{ saved?: string }> }) {
  const { ctx, t, locale, shut } = await safetyKeeper();
  if (shut) return shut;
  const e = await safetyEvent(ctx, (await params).eventId).catch((error: unknown) => {
    if (error instanceof AccessError) notFound();
    throw error;
  });
  const [r, when, zone] = await Promise.all([safetyRegister(ctx), momentFormatter(ctx.schoolId), schoolZone(ctx.schoolId)]);
  const justSaved = (await searchParams)?.saved === "1" && !e.struck;
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  return (
    <div className="space-y-6">
      <PageHeader title={kindWord(t, e.kind)} description={[when(e.at), ...new Set([e.hostelName, e.place])].filter(Boolean).join(" · ")} back={{ href: SAFETY_PAGE, label: t("safetyRegister.back") }} />
      {justSaved ? (
        <p role="status" className="flex items-start gap-2 rounded-[var(--radius-md)] border border-ok/30 bg-ok-soft px-3 py-2 text-sm font-medium text-ok">
          <CheckCircleIcon weight="fill" className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {t(e.kind === "HOSTEL_CHECK" ? "safetyRegister.savedCheck" : "safetyRegister.saved")}
        </p>
      ) : null}
      <Card>
        <CardBody className="space-y-3 pt-5 text-sm">
          <StateBadge e={e} t={t} locale={locale} />
          {e.struck ? <p>{t("safetyRegister.struckLine", { name: e.struck.byName, date: when(e.struck.at), reason: e.struck.reason })}</p> : null}
          <p className="whitespace-pre-line break-words">{e.what}</p>
          {e.done ? (
            <p className="whitespace-pre-line break-words">
              <span className="font-medium">{t("safetyRegister.fieldDone")}: </span>
              {e.done}
            </p>
          ) : null}
          {e.policeToldAt ? <p>{t("safetyRegister.policeLine", { date: when(e.policeToldAt) })}</p> : null}
          {e.participants !== null ? <p>{t("safetyRegister.peopleLine", { count: e.participants })}</p> : null}
          {e.kind === "HOSTEL_CHECK" ? (
            e.faults.length === 0 ? (
              <p>{t("safetyRegister.faultsNone")}</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5">
                {e.faults.map((f, i) => (
                  <li key={i}>{[itemWord(t, f.item), f.where, f.note, f.rightOn ? `${t("safetyRegister.faultRight")} ${day(f.rightOn)}` : t("safetyRegister.faultOpen")].filter(Boolean).join(" · ")}</li>
                ))}
              </ul>
            )
          ) : null}
          {e.hasPaper ? (
            <a href={`/api/v1/office/safety-register/${e.id}/file`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-accent-strong underline">
              {t("safetyRegister.openPaper")}
            </a>
          ) : null}
          <p className="text-fg-muted">{t("safetyRegister.byLine", { name: e.byName })}</p>
        </CardBody>
      </Card>
      {e.struck ? null : (
        <>
          <NotHere t={t} role={ctx.role} />
          <Card>
            <CardHeader title={t("safetyRegister.correctTitle")} />
            <CardBody>
              <SafetyForm key={e.version} of={r} was={e} check={e.kind === "HOSTEL_CHECK"} zone={zone} t={t} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t("safetyRegister.strikeTitle")} description={t("safetyRegister.strikeBody")} />
            <CardBody>
              <ActionForm action={strikeSafetyEventAction} className="flex flex-wrap items-end gap-3">
                <Hidden fields={{ id: e.id }} />
                <TextField name="reason" required minLength={3} maxLength={300} label={t("safetyRegister.strikeReason")} className="min-w-0 flex-1 basis-64" />
                <Button type="submit" variant="secondary">
                  {t("safetyRegister.strike")}
                </Button>
              </ActionForm>
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}
