import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PeopleTable } from "@/components/appraisal/people";
import { word } from "@/components/appraisal/words";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { departmentAppraisals } from "@/lib/appraisal-rounds";
import { formatDateKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("appraisalRound.title"), robots: { index: false, follow: false } };
}

/** The yearly appraisals of a head's own teachers (26 Dec 2026): who still has to send theirs, and those that wait for the head. */
export default async function DepartmentAppraisalsPage() {
  const ctx = await requireRole("HOD");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [t, locale, { rounds }] = await Promise.all([getT(), getLocale(), departmentAppraisals(ctx)]);
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  return (
    <div className="space-y-5">
      <PageHeader title={t("appraisalRound.title")} description={t("appraisalRound.headIntro")} />
      {rounds.length === 0 ? <EmptyState title={t("appraisalRound.headNoneTitle")} description={t("appraisalRound.headNoneBody")} /> : null}
      {rounds.map((r) => (
        <Card key={r.id}>
          <CardHeader title={`${word(t, "form", r.form)} · ${r.yearLabel}`} description={[t("appraisalRound.daysOpen", { from: day(r.opensOn), to: day(r.closesOn) }), r.closed ? t("appraisalRound.closedBadge") : t("appraisalRound.waitForYou", { count: r.due.HEAD })].join(" · ")} />
          <CardBody>
            <PeopleTable t={t} round={r} base="/hod/appraisals" />
          </CardBody>
        </Card>
      ))}
    </div>
  );
}
