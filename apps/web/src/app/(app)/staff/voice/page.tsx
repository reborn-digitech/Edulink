import type { Metadata } from "next";
import { COMPLAINT_CASE_KINDS } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { getLocale, getT } from "@/lib/i18n/server";
import { collegeToday, partyCases } from "@/lib/cases/party";
import { SIGNED_IN_STAFF_ROLES } from "@/lib/staff-records";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ComplaintForm } from "@/components/voice/complaint-form";
import { PartyCases } from "@/components/voice/party-cases";
import { fileGrievanceAction } from "../../iqac/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("voiceCase.navTitle"), robots: { index: false, follow: false } };
}

/** A complaint of harassment or ragging by any member of staff, and their own cases (24 Dec 2026). A new one needs the quality module; a case already open is answered here without it. */
export default async function StaffVoicePage() {
  const ctx = await requireRole(...SIGNED_IN_STAFF_ROLES);
  const [t, locale, mine, today] = await Promise.all([getT(), getLocale(), partyCases(ctx), collegeToday(ctx.schoolId)]);
  return (
    <div className="space-y-5">
      <PageHeader title={t("voiceCase.navTitle")} description={t("voiceCase.staffIntro")} />
      <Card>
        <CardHeader title={t("voiceCase.formTitle")} />
        <CardBody className="space-y-3">
          {mine.form ? (
            <>
              <p className="text-sm text-fg-muted">{t("iqac.harassmentNote")}</p>
              <p className="text-sm text-fg-muted">{t("iqac.raggingNote")}</p>
              <ComplaintForm action={fileGrievanceAction} back="/staff/voice" kinds={COMPLAINT_CASE_KINDS} asked={mine.form} today={today} />
            </>
          ) : (
            <p className="text-sm text-fg-muted">{t("voiceCase.offNew")}</p>
          )}
        </CardBody>
      </Card>
      <PartyCases t={t} locale={locale} cases={mine.items} more={mine.more === true} />
    </div>
  );
}
