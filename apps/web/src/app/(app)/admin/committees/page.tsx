import type { Metadata } from "next";
import Link from "next/link";
import { COMMITTEE_KINDS, COMMITTEE_STAFF_ROLES } from "@edulink/contracts";
import { requireRole, requireUser } from "@/lib/tenancy";
import { committeeSeatsOf } from "@/lib/committee-members";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { listCommittees, memberChoices } from "@/lib/iqac";
import { getLocale, getT } from "@/lib/i18n/server";
import { todayKey } from "@/lib/dates";
import { schoolZone } from "@/lib/school-zone";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { IqacFlash, day, keyed } from "@/components/iqac/parts";
import { CommitteeMembers } from "@/components/iqac/committee-members";
import { CommitteeMeetings } from "@/components/iqac/committee-meetings";
import { changeCommitteeAction, removeCommitteeAction, saveCommitteeAction } from "../../iqac/actions";
import { ActionForm } from "@/components/ui/action-form";
import { PortalEntryCard } from "@/components/committees/portal-entry";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.committeesTitle"), robots: { index: false, follow: false } };
}

async function reader() {
  const ctx = await requireUser();
  const seated = ctx.schoolId && ctx.membershipId && (COMMITTEE_STAFF_ROLES as readonly string[]).includes(ctx.role ?? "") && (await committeeSeatsOf({ schoolId: ctx.schoolId, membershipId: ctx.membershipId })).length > 0;
  return seated ? ctx : requireRole("ADMIN", "PRINCIPAL");
}


/**
 * The committees and their minutes (module IQAC, 4 Oct 2026): the grievance
 * committee, the anti-ragging committee, the ICC, the CDC, the governing
 * body, the IQAC and the rest, with members and every meeting's minutes. The
 * office keeps them; the principal reads; the IQAC cites them. A sitting
 * member of the internal or the anti-ragging committee, of any staff role,
 * finds that committee here and writes its minutes (24 Dec 2026).
 */
export default async function CommitteesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; all?: string }> }) {
  const ctx = await reader();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const tt = keyed(t);
  const { ok, error, all } = await searchParams;
  const kind = await institutionKindOf(ctx.schoolId);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.committeesTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(kind)} />
      </div>
    );
  }
  const c = await listCommittees(ctx, all);
  const office = ctx.role === "ADMIN" || ctx.role === "PRINCIPAL";
  const choices = c.canEdit && c.items.some((x) => x.kind !== "STUDENT_COUNCIL") ? await memberChoices(ctx) : null;
  const back = "/admin/committees";
  const today = todayKey(await schoolZone(ctx.schoolId));
  return (
    <div className="space-y-5">
      <PageHeader
        title={t("iqac.committeesTitle")}
        description={t("iqac.committeesIntro")}
        actions={
          office ? (
            <Button asChild variant="secondary">
              <Link href="/iqac/grievances">{t("iqac.navGrievances")}</Link>
            </Button>
          ) : undefined
        }
      />
      <IqacFlash ok={ok} error={error} />
      {c.canEdit ? (
        <Card>
          <CardHeader title={t("iqac.newCommitteeTitle")} />
          <CardBody>
            <ActionForm action={saveCommitteeAction} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="back" value={back} />
              <SelectField name="kind" label={t("iqac.committeeKindField")} defaultValue="GRIEVANCE">
                {[...COMMITTEE_KINDS.filter((k) => k !== "STUDENT_COUNCIL" && k !== "OTHER"), "OTHER"].map((k) => (
                  <option key={k} value={k}>
                    {tt("iqac.committeeKind." + k)}
                  </option>
                ))}
              </SelectField>
              <TextField name="name" required minLength={3} maxLength={200} label={t("iqac.committeeName")} />
              <DateField name="orderedOn" label={t("iqac.orderDay")} hint={t("iqac.orderDayHint")} />
              <TextAreaField name="members" label={t("iqac.membersField")} hint={t("iqac.membersOneByOne")} className="sm:col-span-2" />
              <div className="sm:col-span-2">
                <Button type="submit">{t("iqac.saveCommittee")}</Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      {c.missingKinds ? (
        <div role="note" className="space-y-1 rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-3 py-2 text-sm">
          <p className="font-medium">{t("iqac.missingKinds")}</p>
          <ul className="list-disc space-y-1 pl-5">
            {c.missingKinds.map((k) => (
              <li key={k}>{tt("iqac.committeeKind." + k)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {c.items.length === 0 ? (
        <EmptyState title={t("iqac.noCommittees")} />
      ) : (
        c.items.map((x) => (
          <Card key={x.id}>
            <CardHeader title={x.name} description={[tt("iqac.committeeKind." + x.kind), " · ", t(x.members.length === 1 ? "iqac.membersCountOne" : "iqac.membersCount", { n: x.members.length }), x.orderedOn ? ` · ${t("iqac.orderOf", { date: day(x.orderedOn, locale) })}` : "", x.termFrom && x.termTo ? ` · ${t("councilNotices.yearSpan", { from: day(x.termFrom, locale), to: day(x.termTo, locale) })}` : ""].join("")} />
            <CardBody className="space-y-4 text-sm">
              {x.kind !== "STUDENT_COUNCIL" ? (
                <CommitteeMembers c={x} role={ctx.role ?? ""} choices={choices} t={t} locale={locale} />
              ) : (
                <ul className="list-disc pl-5">
                  {x.members.map((m, i) => (
                    <li key={i}>{m.role ? `${m.name} (${m.role})` : m.name}</li>
                  ))}
                </ul>
              )}
              {/* The student council is kept on its own page (council-notices.ts), so it is not changed here. */}
              {x.kind === "ANTI_RAGGING" ? (
                <p className="flex flex-wrap gap-x-5">
                  <Link href="/duties/anti-ragging" className="inline-flex min-h-11 items-center text-accent-strong underline">
                    {t("duties.antiRagging.title")}
                  </Link>
                  <Link href="/duties/anti-ragging/mentors" className="inline-flex min-h-11 items-center text-accent-strong underline">
                    {t("duties.freshers.title")}
                  </Link>
                  <Link href="/duties/anti-ragging/surveys" className="inline-flex min-h-11 items-center text-accent-strong underline">
                    {t("raggingSurvey.title")}
                  </Link>
                </p>
              ) : null}
              {x.portal ? <PortalEntryCard committeeId={x.id} entry={x.portal} staff={choices} t={t} locale={locale} /> : null}
              {c.canEdit && x.kind !== "STUDENT_COUNCIL" ? (
                <details>
                  <summary className="cursor-pointer text-accent-strong">{t("iqac.changeCommittee")}</summary>
                  <div className="space-y-3 pt-3">
                    {/* Keyed on what is stored: the boxes and the version start again from it after a save. */}
                    <ActionForm key={x.version} action={changeCommitteeAction} className="space-y-3">
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="committeeId" value={x.id} />
                      <TextField name="name" required minLength={3} maxLength={200} label={t("iqac.committeeName")} defaultValue={x.name} />
                      <input type="hidden" name="version" value={x.version} />
                      <DateField name="orderedOn" label={t("iqac.orderDay")} hint={t("iqac.orderDayHint")} defaultValue={x.orderedOn ?? ""} />
                      <Button type="submit" size="sm">
                        {t("iqac.saveChanges")}
                      </Button>
                    </ActionForm>
                    <ActionForm action={removeCommitteeAction}>
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="committeeId" value={x.id} />
                      <ConfirmSubmit size="sm" variant="ghost" confirm={t("iqac.removeCommitteeAsk", { name: x.name })}>
                        {t("iqac.removeCommittee")}
                      </ConfirmSubmit>
                    </ActionForm>
                  </div>
                </details>
              ) : null}
              <CommitteeMeetings c={x} back={back} t={t} locale={locale} today={today} office={ctx.role === "ADMIN"} />
            </CardBody>
          </Card>
        ))
      )}
    </div>
  );
}
