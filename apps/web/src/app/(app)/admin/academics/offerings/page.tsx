import type { Metadata } from "next";
import Link from "next/link";
import { ChalkboardTeacherIcon, ScalesIcon } from "@phosphor-icons/react/ssr";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { LINK, NUM, TD, TH } from "@/components/module-flash";
import { KIND_KEY, OfficeTop } from "@/components/academics/parts";
import { LoadWords, TeachersNeeded, TeachersNotes } from "@/components/academics/load";
import { ChangeLink } from "@/components/academics/entry-edit";
import { OfferingEdit, OfferingForm } from "@/components/academics/offering-form";
import { openWords } from "@/components/academics/offering-open";
import { TermPicker } from "@/components/academics/term-picker";
import { academicsStructure, listOfferings, zoneOf } from "@/lib/academics";
import { todayKey } from "@/lib/dates";
import { leftAmong } from "@/lib/open-teaching";
import { schoolZone } from "@/lib/school-zone";
import { getT } from "@/lib/i18n/server";
import { academicsGate, one, type SearchParams } from "../shared";
import { TableScroll } from "@/components/ui/table-scroll";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.tabOfferings") };
}

/** The term's offerings with faculty and weekly load, each faculty member's hours against what is asked of them, and by department the teachers needed. */
export default async function OfferingsPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college, canEdit } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const [s, o] = await Promise.all([academicsStructure(ctx), listOfferings(ctx, { termId: one(params.termId) })]);
  const left = await leftAmong(ctx.schoolId!, o.offerings.map((x) => x.facultyMembershipId));
  const edited = canEdit ? o.offerings.find((x) => x.id === one(params.edit)) : undefined;
  const back = `/admin/academics/offerings${o.termId ? `?termId=${o.termId}` : ""}`;
  return (
    <div className="space-y-6">
      <OfficeTop t={t} current="offerings" params={params} />
      <TermPicker t={t} terms={s.terms} current={o.termId} path="/admin/academics/offerings" />
      <Card>
        <CardHeader icon={<ChalkboardTeacherIcon weight="duotone" className="size-5" />} title={t("academics.offeringsTitle")} description={t("academics.offeringsBody")} />
        <CardBody className="space-y-4">
          {edited ? <OfferingEdit key={edited.id} t={t} s={s} termId={edited.termId} offering={edited} today={todayKey(await zoneOf(ctx.schoolId!))} back={back} /> : null}
          {o.offerings.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.offeringsNone")} description={t("academics.offeringsNoneBody")} />
          ) : (
            <TableScroll>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={TH}>{t("academics.fieldCourse")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldKind")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldDivision")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldFaculty")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.colHours")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.colRegistered")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {o.offerings.map((x) => (
                    <tr key={x.id}>
                      <td className={TD}>
                        <Link className={LINK} href={`/admin/academics/attendance?offeringId=${x.id}`}>{x.courseCode}</Link> <span className="text-fg-muted">{x.courseName}</span>{x.openTo ? <span className="block text-fg-muted">{openWords(t, s, x)}</span> : null}{canEdit ? <span className="block"><ChangeLink t={t} href={`${back}&edit=${x.id}`} name={x.courseCode} /></span> : null}
                      </td>
                      <td className={TD}>{t(KIND_KEY[x.kind]!)}</td>
                      <td className={TD}>{x.divisionName ?? t("academics.sharedAcrossDivisions")}</td>
                      <td className={TD}>{x.facultyName ?? <Badge tone="warn">{t("academics.unstaffed")}</Badge>}{x.facultyMembershipId && left.has(x.facultyMembershipId) ? <> <Badge tone="warn">{t("academics.trackStudentLeft")}</Badge></> : null}</td>
                      <td className={NUM}>{t("academics.hoursLtp", { l: x.lectureHours, t: x.tutorialHours, p: x.practicalHours })}</td>
                      <td className={NUM}>{x.capacity ? `${x.registered}/${x.capacity}` : x.registered}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          {canEdit && o.termId ? <OfferingForm t={t} s={s} termId={o.termId} /> : null}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<ScalesIcon weight="duotone" className="size-5" />} title={t("academics.loadTitle")} description={t("academics.loadBody", { min: o.settings.loadMinHours, max: o.settings.loadMaxHours })} />
        <CardBody className="grid gap-6 lg:grid-cols-2">
          <ul className="divide-y divide-border text-sm">
            {o.load.map((l) => (
              <li key={l.membershipId} className="flex items-center justify-between gap-2 py-2">
                <span className="text-fg">{l.name}</span>
                <LoadWords t={t} load={l} />
              </li>
            ))}
          </ul>
          <div className="space-y-3 text-sm">
            <ul className="divide-y divide-border">
              {o.ratios.map((r) => (
                <li key={r.departmentId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="text-fg">{r.name}</span>
                  <TeachersNeeded t={t} ratio={r} />
                </li>
              ))}
            </ul>
            <TeachersNotes t={t} ratios={o.ratios} zone={await schoolZone(ctx.schoolId)} />
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
