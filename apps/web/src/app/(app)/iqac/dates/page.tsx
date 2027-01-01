import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDotsIcon } from "@phosphor-icons/react/ssr";
import { APPROVAL_BODIES, type CollegeDates, type CollegeDateView } from "@edulink/contracts";
import { word } from "@/app/(app)/admin/approvals/words";
import { CouncilWindows, DateFacts } from "@/components/iqac/college-dates";
import { DeskNav } from "@/components/iqac/parts";
import { ModuleOff } from "@/components/module-off";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { collegeDates } from "@/lib/college-dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { markCollegeDateAction, removeCollegeDateAction, saveCollegeDateAction } from "./actions";

const LINK = "inline-flex min-h-11 items-center text-accent-strong underline underline-offset-4";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeDates.title"), robots: { index: false, follow: false } };
}

/** The councils' windows by their notices, and the college's own dates with the person who sees to each (29 December 2026). The office and the quality desk write, the principal reads. */
export default async function CollegeDatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale, sp] = await Promise.all([getT(), getLocale(), searchParams]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("collegeDates.title")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  const d = await collegeDates(ctx, sp.all === "1" ? { all: "1" } : {});
  const item = { t, locale, d };
  return (
    <div className="space-y-5">
      <PageHeader title={t("collegeDates.title")} description={t("collegeDates.intro")} back={{ href: "/iqac", label: t("peerVisit.backIqac") }} />
      <DeskNav t={t} here="/iqac/dates" />
      <Card data-testid="dates-open">
        <CardHeader title={t("collegeDates.openTitle")} description={t("collegeDates.openBody")} />
        <CardBody>
          {d.open.length === 0 ? (
            <EmptyState icon={<CalendarDotsIcon weight="duotone" />} title={t("collegeDates.openNone")} description={t(d.canWrite ? "collegeDates.openNoneBody" : "collegeDates.openNoneRead")} />
          ) : (
            <ul className="divide-y divide-border text-sm">{d.open.map((row) => <Item key={row.id} {...item} row={row} />)}</ul>
          )}
        </CardBody>
      </Card>
      {d.canWrite ? (
        <Card>
          <CardHeader title={t("collegeDates.addTitle")} />
          <CardBody>
            <DateForm t={t} people={d.people} />
          </CardBody>
        </Card>
      ) : null}
      {d.councils.length + d.waiting.length > 0 ? (
        <Card data-testid="dates-councils">
          <CardHeader title={t("collegeDates.councilsTitle")} description={t("collegeDates.councilsBody")} />
          <CardBody className="space-y-3 text-sm">
            <CouncilWindows t={t} locale={locale} windows={d.councils} />
            {d.waiting.length ? (
              <div className="space-y-1" data-testid="dates-waiting">
                <p className="text-warn">{t("collegeDates.waiting")}</p>
                <ul>
                  {d.waiting.map((w) => (
                    <li key={w.code} className="flex flex-wrap items-center gap-x-3">
                      <span>{w.label}</span>
                      <a className={LINK} href={w.source} target="_blank" rel="noreferrer noopener">{t("collegeDates.source")}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </CardBody>
        </Card>
      ) : null}
      {d.done.length + d.olderDone > 0 ? (
        <Card data-testid="dates-done">
          <CardHeader title={t("collegeDates.doneTitle")} description={sp.all === "1" ? undefined : t("collegeDates.doneBody")} />
          <CardBody className="space-y-2 text-sm">
            <ul className="divide-y divide-border">{d.done.map((row) => <Item key={row.id} {...item} row={row} />)}</ul>
            {d.olderDone > 0 ? <Link className={LINK} href="/iqac/dates?all=1">{t("collegeDates.showAllDone", { count: d.olderDone })}</Link> : null}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

function Item({ t, locale, d, row }: { t: Translate; locale: string; d: CollegeDates; row: CollegeDateView }) {
  return (
    <li className="space-y-2 py-3 first:pt-0" data-testid="college-date">
      <DateFacts t={t} locale={locale} d={row} />
      <p className={row.ownerName && !row.ownerGone ? "" : row.doneOn ? "text-fg-muted" : "text-warn"}>
        {!row.ownerName ? t("collegeDates.nobody") : row.ownerGone ? t("collegeDates.ownerGone", { name: row.ownerName }) : t("collegeDates.ownerLine", { name: row.ownerName })}
      </p>
      {d.canWrite ? (
        <div className="flex flex-wrap items-start gap-2">
          <ActionForm action={markCollegeDateAction}>
            <input type="hidden" name="dateId" value={row.id} />
            <input type="hidden" name="done" value={row.doneOn ? "" : "1"} />
            <Button type="submit" size="sm" variant="secondary" aria-label={`${t(row.doneOn ? "collegeDates.reopen" : "collegeDates.markDone")}: ${row.title}`}>{t(row.doneOn ? "collegeDates.reopen" : "collegeDates.markDone")}</Button>
          </ActionForm>
          <ActionForm action={removeCollegeDateAction}>
            <input type="hidden" name="dateId" value={row.id} />
            <ConfirmSubmit size="sm" variant="ghost" confirm={t("collegeDates.removeConfirm", { title: row.title })} aria-label={`${t("common.remove")}: ${row.title}`}>{t("common.remove")}</ConfirmSubmit>
          </ActionForm>
          {row.doneOn ? null : (
            <details className="w-full">
              <summary className="min-h-11 cursor-pointer py-2.5 text-accent-strong underline underline-offset-4">{t("collegeDates.change")}<span className="sr-only">{`: ${row.title}`}</span></summary>
              <DateForm key={row.version} t={t} people={d.people} row={row} />
            </details>
          )}
        </div>
      ) : null}
    </li>
  );
}

function DateForm({ t, people, row }: { t: Translate; people: CollegeDates["people"]; row?: CollegeDateView }) {
  // Somebody who has left stays named until another is chosen: the box says who, and keeps them if it is not touched.
  const gone = row?.ownerMembershipId && !people.some((p) => p.membershipId === row.ownerMembershipId) ? row : null;
  return (
    <ActionForm action={saveCollegeDateAction} className="grid items-start gap-4 sm:grid-cols-2">
      {row ? (
        <>
          <input type="hidden" name="dateId" value={row.id} />
          <input type="hidden" name="version" value={row.version} />
        </>
      ) : null}
      <TextField name="title" label={t("collegeDates.fieldTitle")} minLength={3} maxLength={160} required defaultValue={row?.title} />
      <DateField name="dueOn" label={t("collegeDates.fieldDueOn")} required defaultValue={row?.dueOn ?? ""} />
      <SelectField name="body" label={t("collegeDates.fieldBody")} defaultValue={row?.body ?? ""}>
        <option value="">{t("collegeDates.collegeItself")}</option>
        {APPROVAL_BODIES.map((b) => <option key={b} value={b}>{word(t, "body", b)}</option>)}
      </SelectField>
      <SelectField name="ownerMembershipId" label={t("collegeDates.fieldOwner")} hint={t("collegeDates.fieldOwnerHint")} defaultValue={row?.ownerMembershipId ?? ""}>
        <option value="">{t("approvalPoints.nobodyYet")}</option>
        {gone ? <option value={gone.ownerMembershipId!}>{t("collegeDates.ownerGone", { name: gone.ownerName ?? "" })}</option> : null}
        {people.map((p) => <option key={p.membershipId} value={p.membershipId}>{`${p.name} (${p.role})`}</option>)}
      </SelectField>
      <TextAreaField name="note" label={t("collegeDates.fieldNote")} rows={2} maxLength={1000} defaultValue={row?.note} className="sm:col-span-2" />
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" aria-label={row ? `${t("collegeDates.save")}: ${row.title}` : undefined}>{t(row ? "collegeDates.save" : "collegeDates.add")}</Button>
      </div>
    </ActionForm>
  );
}
