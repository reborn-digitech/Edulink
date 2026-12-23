import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isCollegeKind } from "@edulink/contracts";
import { PersonFinder } from "@/components/cases/person-finder";
import { day } from "@/components/iqac/parts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { DateField, SelectField, TextAreaField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { incidentsToName } from "@/lib/cases/discipline";
import { dateKeyInZone, todayKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { institutionKindOf } from "@/lib/modules";
import { schoolZone } from "@/lib/school-zone";
import { requireRole } from "@/lib/tenancy";
import { findStudentsAction, openDisciplineAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("discipline.newTitle"), robots: { index: false, follow: false } };
}

/** The office opens a matter about one student. */
export default async function NewDisciplinePage() {
  const ctx = await requireRole("ADMIN");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [t, locale, zone, incidents] = await Promise.all([getT(), getLocale(), schoolZone(ctx.schoolId), incidentsToName(ctx)]);
  const now = new Date();
  const today = todayKey(zone, now);
  return (
    <div className="space-y-5">
      <PageHeader title={t("discipline.newTitle")} description={t("discipline.newIntro")} back={{ href: "/cases/discipline", label: t("discipline.title") }} />
      <Card>
        <CardBody className="pt-5">
          <ActionForm action={openDisciplineAction} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="drawnAt" value={now.toISOString()} />
            <PersonFinder name="studentMembershipId" label={t("discipline.student")} findLabel={t("discipline.findStudent")} required search={findStudentsAction} />
            <TextAreaField label={t("discipline.charge")} name="charge" hint={t("discipline.chargeHint")} minLength={10} maxLength={4000} rows={6} required className="sm:col-span-2" />
            <SelectField label={t("discipline.incident")} name="incidentId" hint={incidents.more ? `${t("discipline.incidentHint")} ${t("discipline.incidentsCut", { count: incidents.items.length })}` : t("discipline.incidentHint")} defaultValue="" className="sm:col-span-2">
              <option value="">{t("discipline.noIncident")}</option>
              {incidents.items.map((i) => (
                <option key={i.id} value={i.id}>{`${day(dateKeyInZone(new Date(i.at), zone), locale)}: ${i.title}`}</option>
              ))}
            </SelectField>
            <DateField label={t("discipline.incidentOn")} name="incidentOn" max={today} />
            <DateField label={t("discipline.receivedOn")} name="on" defaultValue={today} max={today} required />
            <div>
              <Button type="submit">{t("discipline.openIt")}</Button>
            </div>
          </ActionForm>
        </CardBody>
      </Card>
    </div>
  );
}
