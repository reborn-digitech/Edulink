import type { Metadata } from "next";
import Link from "next/link";
import { HandHeartIcon, ListChecksIcon } from "@phosphor-icons/react/ssr";
import { ClaimsToDecide } from "@/components/academics/activity-points";
import { OfficeTop } from "@/components/academics/parts";
import { ModuleOff } from "@/components/module-off";
import { LINK, NUM, TD, TH } from "@/components/module-flash";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SelectField } from "@/components/ui/field";
import { Pager } from "@/components/ui/pager";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { pointClaims, pointTotals } from "@/lib/activity-points";
import { getT } from "@/lib/i18n/server";
import { decidePointsAction } from "@/app/(app)/faculty/points/actions";
import { academicsGate, one, type SearchParams } from "../shared";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("activityPoints.officeTitle") };
}

const PAGE = "/admin/academics/points";
const pageAt = (v: string | undefined) => Math.max(1, Number.parseInt(v ?? "1", 10) || 1);

/** The college's activity points (WELFARE-22): the claims that wait for the office, those decided, and each student's total beside what is asked. */
export default async function OfficePointsPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, locale, on, college, canEdit } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const decided = one(params.show) === "decided";
  const [claims, totals] = await Promise.all([pointClaims(ctx, { status: decided ? "DECIDED" : "WAITING", page: pageAt(one(params.claims)) }), pointTotals(ctx, { programmeId: one(params.programme), page: pageAt(one(params.list)) })]);
  const pager = (x: { page: number; pageSize: number; total: number }, shown: number, name: string) => {
    const from = (x.page - 1) * x.pageSize + 1;
    const to = from + shown - 1;
    const pages = Math.max(1, Math.ceil(x.total / x.pageSize));
    const kept = { ...(decided ? { show: "decided" } : {}), ...(one(params.programme) ? { programme: one(params.programme)! } : {}), claims: String(claims.page), list: String(totals.page) };
    return <Pager page={x.page} pages={pages} from={from} to={to} total={x.total} hrefFor={(n) => `${PAGE}?${new URLSearchParams({ ...kept, [name]: String(n) })}#${name}`} labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from, to, total: x.total }), pageOf: t("people.pageOf", { page: x.page, pages }) }} />;
  };
  return (
    <div className="space-y-6">
      <OfficeTop t={t} current="students" params={params} />
      <Card id="claims" className="scroll-mt-24">
        <CardHeader icon={<HandHeartIcon weight="duotone" className="size-5" />} title={t(decided ? "activityPoints.decidedTitle" : "activityPoints.officeWaitTitle")} description={decided ? undefined : t("activityPoints.officeWaitBody")} action={<Link className={LINK} href={decided ? PAGE : `${PAGE}?show=decided`}>{t(decided ? "activityPoints.showWaiting" : "activityPoints.showDecided")}</Link>} />
        <CardBody className="space-y-4">
          {claims.items.length === 0 ? <EmptyState className="border-0 bg-transparent py-4" title={t(decided ? "activityPoints.decidedNone" : "activityPoints.waitNone")} description={t(decided ? "activityPoints.decidedNoneBody" : "activityPoints.officeNoneBody")} /> : <ClaimsToDecide t={t} locale={locale} claims={canEdit ? claims.items : claims.items.map((x) => ({ ...x, mayDecide: false }))} action={decidePointsAction} />}
          {pager(claims, claims.items.length, "claims")}
        </CardBody>
      </Card>
      <Card id="list" className="scroll-mt-24">
        <CardHeader icon={<ListChecksIcon weight="duotone" className="size-5" />} title={t("activityPoints.totalsTitle")} description={t("activityPoints.totalsBody")} />
        <CardBody className="space-y-4">
          {totals.programmes.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("activityPoints.totalsNoneTitle")} description={t("activityPoints.totalsNoneBody")} />
          ) : (
            <>
              <form method="get" className="flex flex-wrap items-end gap-3">
                <SelectField key={one(params.programme) ?? ""} label={t("academics.fieldProgramme")} name="programme" defaultValue={one(params.programme) ?? ""}>
                  <option value="">{t("activityPoints.allProgrammes")}</option>
                  {totals.programmes.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
                </SelectField>
                <Button type="submit" variant="secondary">{t("academics.show")}</Button>
              </form>
              <TableScroll>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th scope="col" className={TH}>{t("academics.colStudent")}</th>
                      <th scope="col" className={TH}>{t("academics.fieldProgramme")}</th>
                      <th scope="col" className={`${TH} text-right`}>{t("activityPoints.colPoints")}</th>
                      <th scope="col" className={`${TH} text-right`}>{t("activityPoints.colAsked")}</th>
                      <th scope="col" className={TH}>{t("activityPoints.colStanding")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {totals.items.map((x) => (
                      <tr key={x.studentMembershipId}>
                        <td className={TD}><span className="font-medium text-fg">{x.name}</span> <span className="text-fg-muted">{x.studentCode ?? ""}</span></td>
                        <td className={TD}>{`${x.programmeCode} · ${t("academics.semesterShort", { semester: x.semester })}`}</td>
                        <td className={NUM}>{x.total}</td>
                        <td className={NUM}>{x.target ?? "—"}</td>
                        <td className={TD}>{x.target === null ? <span className="text-fg-muted">{t(x.entrySaid ? "activityPoints.noTargetShort" : "activityPoints.entryNotSaidShort")}</span> : x.total >= x.target ? <Badge tone="ok">{t("activityPoints.reachedShort")}</Badge> : <Badge tone="neutral">{t("activityPoints.toGoShort", { n: x.target - x.total })}</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
              {pager(totals, totals.items.length, "list")}
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
