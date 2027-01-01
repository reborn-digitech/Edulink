import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ClockCounterClockwiseIcon, SealCheckIcon } from "@phosphor-icons/react/ssr";
import { requireRole } from "@/lib/tenancy";
import { pupilRecordFor } from "@/lib/pupil-records";
import { FILING_FORM_FIELDS, OPTIONAL_RECORD_FIELDS, REQUIRED_RECORD_FIELDS } from "@/lib/certificate-rules";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { PersonLink } from "@/components/person-link";
import { PupilRecordForm } from "@/components/pupil-record-form";
import { RecordChangePanel } from "@/components/record-change-panel";
import { PupilRecordPenChange } from "@/components/pupil-record-pen-change";
import { IdCardPanel } from "./id-card-panel";
// R-70 and R-69 (10 Oct 2026): the previous schools' papers and the copy from the previous school's record.
import { PreviousSchoolsPanel } from "@/components/previous-schools-panel";
import { RecordCopyPanel } from "@/components/record-copy-panel";
import { previousSchoolZones, previousSchoolsFor } from "@/lib/previous-schools";
import { recordCopyPreview } from "@/lib/record-copy";
import { CollegeNumbersCard } from "@/components/college-numbers";
import { CollegeNumbersForm } from "@/components/college-numbers-form";
import { getLocale, getT } from "@/lib/i18n/server";
import { schoolZone } from "@/lib/school-zone";
import type { TranslationKey } from "@/lib/i18n/dictionary";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("pupilRecord.metaTitle") };
}

/** One pupil's record as the office sees and corrects it, with the door to issuing a certificate from it. */
export default async function OfficePupilRecordPage({ params }: { params: Promise<{ membershipId: string }> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL");
  const t = await getT();
  const { membershipId } = await params;
  let view;
  try {
    view = await pupilRecordFor(ctx, membershipId);
  } catch {
    notFound();
  }
  const fieldLabel = (f: string) => t(`pupilRecord.${f}` as TranslationKey);
  // R-70, R-69: read under the roll clause; empty and null for a pupil with no leaving certificate elsewhere.
  const [previous, copyPreview, zone] = await Promise.all([previousSchoolsFor(ctx, membershipId).catch(() => null), recordCopyPreview(ctx, membershipId).catch(() => null), schoolZone(ctx.schoolId)]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={<PersonLink membershipId={view.studentMembershipId} name={view.studentName} />}
        description={[view.className, view.studentCode].filter(Boolean).join(" · ") || t("pupilRecord.intro")}
        meta={view.complete ? <Badge tone="ok" size="sm">{t("pupilRecord.complete")}</Badge> : <Badge tone="warn" size="sm">{t("pupilRecord.incomplete", { count: view.missing.length })}</Badge>}
        back={{ href: "/admin/records", label: t("pupilRecord.officeTitle") }}
        actions={
          <>
            <Button asChild size="sm" icon={<SealCheckIcon weight="bold" />}>
              <Link href={`/admin/certificates/issue?membershipId=${view.studentMembershipId}`}>{t("certificates.issueFor")}</Link>
            </Button>
            {/* The identity card, a PDF drawn from the record on every read (5 Oct 2026, id-card.ts). */}
            <Button asChild size="sm" variant="secondary">
              <a href={`/api/v1/id-cards/pdf?student=${encodeURIComponent(view.studentMembershipId)}`} target="_blank" rel="noreferrer">
                {t("collegeDesks.idCardDownload")}
              </a>
            </Button>
          </>
        }
      />
      {/* The card's reprint notice and, for the office, a new claim code for a lost card (R-52). */}
      <IdCardPanel studentMembershipId={view.studentMembershipId} studentName={view.studentName} canRotate={ctx.role === "ADMIN"} t={t} />
      {/* What the family has asked to have changed: approving puts their values on the record below. */}
      {view.change && (
        <Card className="border-warn/40" data-testid="record-change-waiting">
          <CardHeader icon={<ClockCounterClockwiseIcon weight="duotone" className="size-5" />} title={t("recordChanges.officeTitle")} description={t("recordChanges.officeIntro")} />
          <CardBody>
            <RecordChangePanel key={view.change.id} change={view.change} zone={zone} />
          </CardBody>
        </Card>
      )}
      <Card>
        <CardHeader
          title={t("pupilRecord.title")}
          description={
            <>
              {view.missing.length > 0 ? t("pupilRecord.missingList", { fields: view.missing.map(fieldLabel).join(", ") }) : t("pupilRecord.intro")}
              {view.missingForFiling.length > 0 && (
                <>
                  <br />
                  <span data-testid="record-missing-filing">{t("filings.missingFilingList", { fields: view.missingForFiling.map(fieldLabel).join(", ") })}</span>
                </>
              )}
            </>
          }
        />
        <CardBody>
          <PupilRecordForm key={view.record?.updatedAt ?? "new"} view={view} required={[...REQUIRED_RECORD_FIELDS]} optional={[...OPTIONAL_RECORD_FIELDS]} filing={[...FILING_FORM_FIELDS]} admin={ctx.role === "ADMIN"} office />
        </CardBody>
      </Card>
      {/* A college student's national numbers, registration with the university and second programme (24 December 2026). */}
      {view.collegeNumbers ? view.collegeNumbers.canEdit ? <CollegeNumbersForm studentMembershipId={view.studentMembershipId} numbers={view.collegeNumbers} /> : <CollegeNumbersCard numbers={view.collegeNumbers} t={t} locale={await getLocale()} /> : null}
      {/* The PEN correction: the admin's door to proposing one, or the pending one the head decides here. */}
      <PupilRecordPenChange view={view} role={ctx.role === "ADMIN" ? "ADMIN" : "PRINCIPAL"} />
      {/* R-69 (10 Oct 2026): the coded lines the previous school's record would carry over, and the one click; nothing for a pupil with no leaving certificate elsewhere. */}
      <RecordCopyPanel preview={copyPreview} zone={zone} office={ctx.role === "ADMIN"} />
      {/* R-70 (10 Oct 2026): the previous schools' leaving certificates and published report cards, read-only. */}
      {previous && previous.schools.length > 0 && <PreviousSchoolsPanel view={previous} zones={await previousSchoolZones(ctx, previous)} />}
    </div>
  );
}
