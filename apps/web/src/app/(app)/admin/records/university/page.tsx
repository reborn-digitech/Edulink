import type { Metadata } from "next";
import { universityQuerySchema, UNIVERSITY_SHOW } from "@edulink/contracts";
import { ModuleOff } from "@/components/module-off";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { getT } from "@/lib/i18n/server";
import { universityList } from "@/lib/university-registration";
import { academicsGate, one, type SearchParams } from "../../academics/shared";
import { ListFilter, ListPages } from "../college-list";
import { UniversityDesk } from "./university-desk";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("collegeOffice.uniTitle") };
}

/** Each student's registration with the university: sent, objected to, answered, eligible, numbered (24 December 2026). */
export default async function UniversityRegistrationPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const given = Object.fromEntries((["programmeId", "divisionId", "show", "q", "page"] as const).flatMap((k) => (one(params[k]) ? [[k, one(params[k])!]] : [])));
  const parsed = universityQuerySchema.safeParse(given);
  const asked: Record<string, string> = parsed.success ? given : {};
  const desk = await universityList(ctx, parsed.success ? parsed.data : {});
  const words = (show: (typeof UNIVERSITY_SHOW)[number]) => t((show === "ALL" ? "collegeOffice.placingShowALL" : show === "NO_NUMBER" ? "collegeOffice.uniShowNO_NUMBER" : `collegeOffice.uniState${show}`) as TranslationKey);
  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.uniTitle")} description={t("collegeOffice.uniIntro")} back={{ href: "/admin/records", label: t("pupilRecord.officeTitle") }} />
      <Card>
        <CardBody className="space-y-4 pt-5">
          <ListFilter t={t} desk={desk} asked={asked} first="NOT_SENT" shows={UNIVERSITY_SHOW.map((value) => ({ value, label: words(value) }))} />
          <p className="text-sm" data-testid="university-counts">{t("collegeOffice.uniCounts", { ...desk.counts })}</p>
          <UniversityDesk desk={desk} division={desk.divisions.find((d) => d.id === asked.divisionId) ?? null} />
          <ListPages t={t} desk={desk} asked={asked} path="/admin/records/university" />
        </CardBody>
      </Card>
    </div>
  );
}
