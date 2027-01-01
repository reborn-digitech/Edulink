import type { Metadata } from "next";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { listCommittees } from "@/lib/iqac";
import { getLocale, getT } from "@/lib/i18n/server";
import { todayKey } from "@/lib/dates";
import { schoolZone } from "@/lib/school-zone";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { DeskNav } from "@/components/iqac/parts";
import { CommitteeMembers } from "@/components/iqac/committee-members";
import { CommitteeMeetings } from "@/components/iqac/committee-meetings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.cellMeetingsTitle"), robots: { index: false, follow: false } };
}

/** The quality cell's own meetings, which the cell itself calls and minutes (24 Dec 2026). Its members and every other committee are the office's page. */
export default async function CellMeetingsPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.cellMeetingsTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  const cells = (await listCommittees(ctx, (await searchParams).all)).items.filter((c) => c.kind === "IQAC");
  const today = todayKey(await schoolZone(ctx.schoolId));
  return (
    <div className="space-y-5">
      <PageHeader title={t("iqac.cellMeetingsTitle")} description={t("iqac.cellMeetingsIntro")} />
      <DeskNav t={t} here="/iqac/committees" />
      {cells.length === 0 ? (
        <EmptyState title={t("iqac.noCell")} description={t("iqac.noCellBody")} />
      ) : (
        cells.map((c) => (
          <Card key={c.id}>
            <CardHeader title={c.name} />
            <CardBody className="space-y-4 text-sm">
              <CommitteeMembers c={c} role="" choices={null} t={t} locale={locale} />
              <CommitteeMeetings c={c} back="/iqac/committees" t={t} locale={locale} today={today} />
            </CardBody>
          </Card>
        ))
      )}
    </div>
  );
}
