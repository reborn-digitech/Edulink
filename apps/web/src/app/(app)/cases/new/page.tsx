import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CASE_PARTS, CASE_RECEIVED_HOW } from "@edulink/contracts";
import { casesPage } from "@/lib/cases/desk";
import { getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { requireUser } from "@/lib/tenancy";
import { PeoplePicker } from "@/components/cases/people-picker";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { DateTimeField } from "@/components/ui/date-time-field";
import { DateField, SelectField, TextAreaField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { enterCaseAction, findPeopleAction } from "../actions";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("casePages.newTitle"), robots: { index: false, follow: false } };
}

/** A complaint that came otherwise than in the app, typed in by whoever may give it to its committee. */
export default async function NewCasePage() {
  const list = await casesPage(await requireUser(), 1);
  if (!list || list.canEnter.length === 0) notFound();
  const t = await getT();
  const word = (path: string) => t(path as TranslationKey);
  return (
    <div className="space-y-5">
      <PageHeader title={t("casePages.newTitle")} description={t("casePages.newIntro")} back={{ href: "/cases", label: t("casePages.back") }} />
      <Card>
        <CardBody className="pt-5">
          <ActionForm action={enterCaseAction} className="space-y-5">
            <SelectField name="kind" label={t("casePages.fieldKind")} required defaultValue={list.canEnter.length === 1 ? list.canEnter[0] : ""}>
              {list.canEnter.length > 1 ? <option value="">{t("casePages.choose")}</option> : null}
              {list.canEnter.map((kind) => (
                <option key={kind} value={kind}>
                  {word(`casePages.kind.${kind}`)}
                </option>
              ))}
            </SelectField>
            <SelectField name="receivedHow" label={t("casePages.fieldHow")} required defaultValue="">
              <option value="">{t("casePages.choose")}</option>
              {CASE_RECEIVED_HOW.filter((how) => how !== "APP").map((how) => (
                <option key={how} value={how}>
                  {word(`casePages.how.${how}`)}
                </option>
              ))}
            </SelectField>
            <DateTimeField name="receivedAt" label={t("casePages.fieldReceived")} required />
            <DateField name="incidentOn" label={t("casePages.fieldIncident")} />
            <TextAreaField name="text" label={t("casePages.fieldText")} required rows={8} maxLength={8000} />
            {list.canEnter.includes("HARASSMENT") ? <TextAreaField name="lateReason" label={t("casePages.lateTitle")} hint={t("casePages.lateHint")} maxLength={2000} /> : null}
            <PeoplePicker label={t("casePages.fieldPeople")} hint={t("casePages.peopleHint")} parts={CASE_PARTS.filter((p) => p !== "STEPPED_ASIDE").map((code) => ({ code, label: word(`casePages.part.${code}`) }))} find={findPeopleAction} />
            <Button type="submit">{t("casePages.saveNew")}</Button>
          </ActionForm>
        </CardBody>
      </Card>
    </div>
  );
}
