import type { Metadata } from "next";
import Link from "next/link";
import { IdentificationCardIcon } from "@phosphor-icons/react/ssr";
import { placingQuerySchema } from "@edulink/contracts";
import { OfficeTop } from "@/components/academics/parts";
import { ModuleOff } from "@/components/module-off";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SelectField, TextField } from "@/components/ui/field";
import { placingDesk } from "@/lib/college-placing";
import { db } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { academicsGate, one, type SearchParams } from "../shared";
import { PlacingForm } from "./placing-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("collegeOffice.placingTitle") };
}

/** Each student's social category and seat, filled in for those who were here before the platform, and an enrolment for whom there is none. */
export default async function PlacingPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college, canEdit } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const asked = Object.fromEntries((["year", "programmeId", "show", "q", "page"] as const).flatMap((k) => (one(params[k]) ? [[k, one(params[k])!]] : [])));
  const parsed = placingQuerySchema.safeParse(asked);
  const query = parsed.success ? parsed.data : {};
  const [desk, programmes] = await Promise.all([placingDesk(ctx, query), db.programme.findMany({ where: { schoolId: ctx.schoolId }, orderBy: { code: "asc" }, select: { id: true, code: true } })]);
  const href = (page: number) => `/admin/academics/placing?${new URLSearchParams({ ...(parsed.success ? asked : {}), page: String(page) })}`;
  const { year, ...rest } = parsed.success ? asked : { year: undefined };
  const sheetQuery = new URLSearchParams({ ...rest, year: year ?? String(desk.year) });
  sheetQuery.delete("page");
  return (
    <div className="space-y-6">
      <OfficeTop t={t} current="placing" params={params} />
      <Card>
        <CardHeader icon={<IdentificationCardIcon weight="duotone" className="size-5" />} title={t("collegeOffice.placingTitle")} description={t("collegeOffice.placingIntro")} />
        <CardBody className="space-y-4">
          <form method="get" className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <SelectField label={t("collegeOffice.placingYear")} name="year" defaultValue={String(desk.year)}>
              {desk.years.map((y) => <option key={y} value={y}>{`${y}-${String((y + 1) % 100).padStart(2, "0")}`}</option>)}
            </SelectField>
            <SelectField label={t("collegeOffice.placingProgramme")} name="programmeId" defaultValue={query.programmeId ?? ""}>
              <option value="">{t("collegeOffice.placingAllProgrammes")}</option>
              {programmes.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
            </SelectField>
            <SelectField label={t("collegeOffice.placingShow")} name="show" defaultValue={query.show ?? "MISSING"}>
              <option value="MISSING">{t("collegeOffice.placingShowMISSING")}</option>
              <option value="DIFFERS">{t("collegeOffice.placingShowDIFFERS")}</option>
              <option value="ALL">{t("collegeOffice.placingShowALL")}</option>
            </SelectField>
            <TextField label={t("collegeOffice.placingSearch")} name="q" defaultValue={query.q ?? ""} maxLength={80} />
            <Button type="submit" variant="secondary">{t("collegeOffice.placingFind")}</Button>
          </form>
          <p className="text-sm" data-testid="placing-counts">{t("collegeOffice.placingCounts", desk.counts)}</p>
          <PlacingForm desk={desk} canEdit={canEdit} query={`?${sheetQuery}`} />
          {desk.pages > 1 ? (
            <nav className="flex items-center gap-3 text-sm" aria-label={t("collegeOffice.placingPages", { page: desk.page, pages: desk.pages })}>
              {desk.page > 1 ? <Link href={href(desk.page - 1)} className="font-medium text-accent-strong hover:underline">{t("collegeOffice.placingPrevious")}</Link> : null}
              <span>{t("collegeOffice.placingPages", { page: desk.page, pages: desk.pages })}</span>
              {desk.page < desk.pages ? <Link href={href(desk.page + 1)} className="font-medium text-accent-strong hover:underline">{t("collegeOffice.placingNext")}</Link> : null}
            </nav>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
