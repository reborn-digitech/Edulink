import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { approvalCourses, ownCouncil, sessionChoices } from "@/lib/approvals";
import { getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { LetterForm } from "../letter-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("approvals.add"), robots: { index: false, follow: false } };
}

/** A letter, certificate or application entered (24 Dec 2026): the office and the quality coordinator. */
export default async function NewLetterPage() {
  const ctx = await requireRole("ADMIN", "IQAC");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [t, courses, { now, sessions }, council] = await Promise.all([getT(), approvalCourses(ctx), sessionChoices(ctx), ownCouncil(ctx)]);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={t("approvals.add")} description={t("approvals.addIntro")} back={{ href: "/admin/approvals", label: t("approvals.back") }} />
      <Card>
        <CardBody className="pt-5">
          <LetterForm courses={courses} sessions={sessions} now={now} council={council} />
        </CardBody>
      </Card>
    </div>
  );
}
