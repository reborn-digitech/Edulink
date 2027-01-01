import type { Metadata } from "next";
import { CertificateIcon, EnvelopeOpenIcon, PaperPlaneTiltIcon } from "@phosphor-icons/react/ssr";
import { requireRole } from "@/lib/tenancy";
import { familyCertificates } from "@/lib/certificates";
import { familyRequests } from "@/lib/certificate-requests";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { FamilyCertificateList } from "@/components/certificates/family-list";
import { CertificateRequestForm } from "@/components/certificates/request-form";
import { CertificateRequestList } from "@/components/certificates/request-list";
import { RecordLink } from "@/components/certificates/record-link";
import { getT } from "@/lib/i18n/server";
import { schoolZone } from "@/lib/school-zone";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("certificates.myTitle"), robots: { index: false, follow: false } };
}

/** The pupil's own certificates, with the PDF to keep; the ask, and what came of it. */
export default async function StudentCertificatesPage() {
  const ctx = await requireRole("STUDENT");
  const t = await getT();
  const [{ items }, requests, zone] = await Promise.all([familyCertificates(ctx), familyRequests(ctx), schoolZone(ctx.schoolId)]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* The record the papers are drawn from; no other page leads to it once it is complete. */}
      <PageHeader title={t("certificates.myTitle")} description={t("certificates.myIntro")} back={{ href: "/student", label: t("nav.today") }} actions={<RecordLink t={t} href="/student/record" />} />
      <Card>
        <CardHeader icon={<CertificateIcon weight="duotone" className="size-5" />} title={t("certificates.title")} />
        <CardBody>
          <FamilyCertificateList items={items} zone={zone} showPupil={false} from="/student/certificates" />
        </CardBody>
      </Card>

      <Card>
        <CardHeader icon={<PaperPlaneTiltIcon weight="duotone" className="size-5" />} title={t("certificateRequests.askTitle")} description={t("certificateRequests.askIntro")} />
        <CardBody>
          <CertificateRequestForm kinds={requests.kinds} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader icon={<EnvelopeOpenIcon weight="duotone" className="size-5" />} title={t("certificateRequests.mine")} />
        <CardBody>
          <CertificateRequestList items={requests.items} zone={zone} from="/student/certificates" />
        </CardBody>
      </Card>
    </div>
  );
}
