import type { Metadata } from "next";
import Link from "next/link";
import { NotebookIcon } from "@phosphor-icons/react/ssr";
import { requireRole } from "@/lib/tenancy";
import { myAppraisals } from "@/lib/appraisal";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/lib/i18n/server";
import { EntryView } from "../../principal/staff/[membershipId]/appraisal/appraisal-panel";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("appraisal.myTitle") };
}

/** What the head has shown me: my observations, targets and appraisals marked visible, newest first. Read-only. A college's FACULTY and HOD read theirs here too (A3-inventory-5). */
export default async function MyAppraisalsPage() {
  const ctx = await requireRole("TEACHER", "ADMIN", "PRINCIPAL", "FACULTY", "HOD");
  const t = await getT();
  const { items } = await myAppraisals(ctx);
  // A college's yearly appraisal, with the person's own part, has a page of its own (26 Dec 2026).
  const yearly = (ctx.role === "FACULTY" || ctx.role === "HOD") && isCollegeKind(await institutionKindOf(ctx.schoolId));
  return (
    <div className="space-y-6">
      <PageHeader title={t("appraisal.myTitle")} description={t("appraisal.myIntro")} />
      {items.length === 0 ? (
        <EmptyState icon={<NotebookIcon weight="duotone" className="size-8" />} title={t("appraisal.myEmpty")} description={t("appraisal.myEmptyBody")} />
      ) : (
        <Card>
          <CardHeader icon={<NotebookIcon weight="duotone" className="size-5" />} title={t("appraisal.timeline")} />
          <CardBody>
            <ol className="divide-y divide-border">
              {items.map((e) => (
                <li key={e.id} className="py-3">
                  <EntryView entry={e} canEdit={false} membershipId={e.staffMembershipId} />
                </li>
              ))}
            </ol>
          </CardBody>
        </Card>
      )}
      {yearly ? (
        <p className="text-sm text-fg-muted">
          {t("appraisalRound.yearlyBeside")}{" "}
          <Link href="/account/appraisal" className="text-accent-strong underline underline-offset-4">{t("appraisalRound.mineTitle")}</Link>
        </p>
      ) : null}
    </div>
  );
}
