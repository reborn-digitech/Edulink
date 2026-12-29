import type { Metadata } from "next";
import Link from "next/link";
import { studentNumbersQuerySchema } from "@edulink/contracts";
import { ModuleOff } from "@/components/module-off";
import { TD, TH } from "@/components/module-flash";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { getT } from "@/lib/i18n/server";
import { numbersList } from "@/lib/student-numbers";
import { academicsGate, one, type SearchParams } from "../../academics/shared";
import { ListFilter, ListPages } from "../college-list";
import { NumbersSheet } from "./numbers-sheet";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("collegeOffice.numbersTitle") };
}

/** Who has no APAAR or credit bank number, and a class's numbers pasted in (24 December 2026). One student's are corrected on their record. */
export default async function StudentNumbersPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const given = Object.fromEntries((["programmeId", "divisionId", "show", "q", "page"] as const).flatMap((k) => (one(params[k]) ? [[k, one(params[k])!]] : [])));
  const parsed = studentNumbersQuerySchema.safeParse(given);
  const asked: Record<string, string> = parsed.success ? given : {};
  const desk = await numbersList(ctx, parsed.success ? parsed.data : {});
  const division = desk.divisions.find((d) => d.id === asked.divisionId);
  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.numbersTitle")} description={t("collegeOffice.numbersIntro")} back={{ href: "/admin/records", label: t("pupilRecord.officeTitle") }} />
      <Card>
        <CardBody className="space-y-4 pt-5">
          <ListFilter t={t} desk={desk} asked={asked} first="MISSING" shows={(["MISSING", "FAILED", "ALL"] as const).map((value) => ({ value, label: t(`collegeOffice.numbersShow${value}` as TranslationKey) }))} />
          <p className="text-sm" data-testid="numbers-counts">{t("collegeOffice.numbersCounts", { ...desk.counts })}</p>
          {desk.rows.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("collegeOffice.placingNone")} description={t("collegeOffice.numbersNobodyHere")} />
          ) : (
            <TableScroll>
              <table className="w-full text-sm" data-testid="numbers-list">
                <thead>
                  <tr className="border-b border-border">
                    {(["placingName", "numbersDivision", "prn", "apaar", "abc"] as const).map((k) => <th key={k} scope="col" className={TH}>{t(`collegeOffice.${k}` as TranslationKey)}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {desk.rows.map((r) => (
                    <tr key={r.studentMembershipId}>
                      <td className={TD}>
                        <Link className="font-medium text-accent-strong hover:underline" href={`/admin/records/${r.studentMembershipId}#numbers`}>{r.name}</Link> <span className="text-fg-muted">{r.studentCode ?? ""}</span>
                        {r.left ? <span className="block text-xs text-fg-muted">{t("collegeOffice.placingLeft")}</span> : null}
                        {r.creditsFailed ? <span className="block text-xs text-fg-muted">{t("collegeOffice.numbersCreditsFailed", { n: r.creditsFailed })}</span> : null}
                      </td>
                      <td className={TD}>{r.divisionName ? [r.divisionName, r.rollNumber].filter((x) => x !== null).join(", ") : (r.programmeCode ?? "—")}</td>
                      <td className={TD}>{r.prn ?? "—"}</td>
                      <td className={TD}>{r.apaarId ?? "—"}</td>
                      <td className={TD}>{r.abcId ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          <ListPages t={t} desk={desk} asked={asked} path="/admin/records/numbers" />
          {desk.canEdit ? <NumbersSheet key={division?.id ?? "all"} division={division ?? null} /> : <p className="text-sm text-fg-muted">{t("collegeOffice.placingReadOnly")}</p>}
        </CardBody>
      </Card>
    </div>
  );
}
