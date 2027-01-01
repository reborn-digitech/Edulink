import type { Metadata } from "next";
import Link from "next/link";
import { BookOpenTextIcon, CalendarBlankIcon, CalendarCheckIcon, ChatsCircleIcon, ReceiptIcon, SealCheckIcon } from "@phosphor-icons/react/ssr";
import { exactKindOf } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { ModuleOff } from "@/components/module-off";
import { LINK, NUM, TD, TH } from "@/components/module-flash";
import { ModuleFlash } from "@/components/module-flash";
import { WeekList, clock, lectureKindLabel } from "@/components/academics/parts";
import { loadHint } from "@/components/academics/load";
import { streamsOf } from "@/lib/streams";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { facultyDaySteps, facultyHome } from "@/lib/academics-homes";
import { guidedStudents } from "@/lib/academics-tracks";
import { GuidedStudentsCard } from "@/components/academics/tracks";
import { academicsTimetable, zoneOf } from "@/lib/academics";
import { getLocale, getT } from "@/lib/i18n/server";
import { formatDateKey, todayKey } from "@/lib/dates";
import { componentsStateText, mentoringLinkText, weeksTaughtText } from "@/lib/count-copy";
import { TableScroll } from "@/components/ui/table-scroll";
import { DutyCards } from "@/components/college/duty-cards";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("role.faculty") };
}

/**
 * The FACULTY home (the college's academics, 4 October 2026): today's
 * lectures to mark, the offerings I teach with the course file's coverage
 * and the internal marks' state, my load, what colleagues have asked me to
 * countersign, my mentoring group, and my payslips. An HOD teaches too and
 * reads this page as their own teaching.
 */
export default async function FacultyHomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("FACULTY", "HOD");
  const t = await getT();
  // The college's own word for a lecture and a lab (5 Oct 2026).
  const streams = await streamsOf(ctx.schoolId);
  const locale = await getLocale();
  const [on, kind] = await Promise.all([isModuleOn(ctx.schoolId, "ACADEMICS"), institutionKindOf(ctx.schoolId)]);
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={isCollegeKind(kind)} />;
  const params = await searchParams;
  const guided = ctx.role === "FACULTY" && (await isModuleOn(ctx.schoolId, "PLACEMENT")) ? null : await guidedStudents(ctx);
  // ?day= an earlier day (TA-059): its lectures, to mark a register that was not marked on its own day.
  const asked = typeof params.day === "string" ? params.day : undefined;
  const [home, zone, week] = await Promise.all([facultyHome(ctx, asked), zoneOf(ctx.schoolId), academicsTimetable(ctx, {})]);
  // Today's own page for ?day=<today> or later, and Next day from yesterday leads there (not to ?day=<today>).
  const steps = facultyDaySteps(asked, todayKey(zone));
  const earlierDay = steps.earlier;
  const load = home.load!;
  return (
    <div className="space-y-6">
      <PageHeader title={t("academics.facultyHomeTitle", { name: home.name })} description={[home.departmentName, home.term?.name].filter(Boolean).join(" · ") || t("academics.facultyHomeIntro")} />
      <ModuleFlash t={t} params={params} />
      {/* A teacher reads this card on "Students' work"; a head's menu has no such page, nor has a teacher's with the placement module off. */}
      {guided ? <GuidedStudentsCard t={t} students={guided.students} /> : null}
      {/* My duties (5 Oct 2026): the HOD's own card is on /hod. */}
      {ctx.role === "FACULTY" && <DutyCards ctx={ctx} t={t} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t("academics.statToday")} value={home.today.lectures.length} />
        <StatTile label={t("academics.statOfferings")} value={home.offerings.length} />
        <StatTile label={t("academics.statLoad")} value={t("academics.hoursWeek", { n: home.hours })} hint={loadHint(t, load, home.settings)} tone={load.state === "WITHIN" ? "ok" : "warn"} />
        <StatTile label={t("academics.statToModerate")} value={home.toModerate.length} tone={home.toModerate.length ? "warn" : "neutral"} />
      </div>
      <Card>
        <CardHeader icon={<CalendarCheckIcon weight="duotone" className="size-5" />} title={t("academics.todayTitle", { date: formatDateKey(home.today.dateKey, { weekday: "long", day: "numeric", month: "long" }, locale) })} description={t("academics.todayBody")} />
        <CardBody>
          <nav aria-label={t("academics.todayTitle", { date: formatDateKey(home.today.dateKey, { weekday: "long", day: "numeric", month: "long" }, locale) })} className="mb-2 flex flex-wrap gap-2">
            <Button asChild size="sm" variant="secondary">
              <Link href={`/faculty?day=${steps.previous}`}>{t("substitutions.previousDay")}</Link>
            </Button>
            {earlierDay ? (
              <>
                <Button asChild size="sm" variant="secondary">
                  <Link href={steps.next ? `/faculty?day=${steps.next}` : "/faculty"}>{t("substitutions.nextDay")}</Link>
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <Link href="/faculty">{t("substitutions.today")}</Link>
                </Button>
              </>
            ) : null}
          </nav>
          {home.today.closed && home.today.lectures.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t(earlierDay ? "academics.closedOnDay" : "academics.closedToday")} description={earlierDay ? undefined : t("academics.closedTodayBody")} />
          ) : home.today.lectures.length === 0 && home.today.notHeld?.length ? null : home.today.lectures.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t(earlierDay ? "academics.noLecturesOnDay" : "academics.noLecturesToday")} description={earlierDay ? undefined : t("academics.noLecturesTodayBody")} />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {home.today.lectures.map((l) => (
                <li key={l.lectureId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="tabular-nums text-fg-muted">{clock(l.startMinute, l.endMinute)}</span> <span className="font-medium text-fg">{l.courseCode}</span>{" "}
                    <span className="text-fg-muted">{[lectureKindLabel(exactKindOf(l), t, streams), l.divisionName, l.labBatchName ? t("streamRecords.batchN", { name: l.labBatchName }) : null, l.roomName].filter(Boolean).join(" · ")}</span>
                    {l.substitute ? <> <Badge tone="info">{t("academics.standingIn")}</Badge></> : null}
                  </span>
                  <span className="flex items-center gap-2">
                    {l.marked > 0 ? <Badge tone="ok">{t("academics.markedOf", { marked: l.marked, registered: l.registered })}</Badge> : null}
                    <Button asChild size="sm" variant={l.marked ? "secondary" : "primary"}>
                      <Link href={`/faculty/lectures/${l.lectureId}`}>{t(l.marked ? "academics.reviewMarks" : "academics.markLecture")}</Link>
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {home.today.notHeld?.length ? (
            <div className={home.today.lectures.length ? "mt-4 border-t border-border pt-3" : ""}>
              <h3 className="text-sm font-semibold text-fg">{t("academics.notHeldTitle")}</h3>
              <ul className="mt-1 divide-y divide-border text-sm">
                {home.today.notHeld.map((l) => (
                  <li key={l.lectureId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-fg-muted">{[clock(l.startMinute, l.endMinute), l.courseCode, l.divisionName, l.labBatchName ? t("streamRecords.batchN", { name: l.labBatchName }) : null, l.cancelReason].filter(Boolean).join(" · ")}</span>
                    <Button asChild size="sm" variant="secondary">
                      <Link href={`/faculty/lectures/${l.lectureId}`}>{t("academics.openClass")}</Link>
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardBody>
      </Card>
      {/* The whole week (ACAD-15): an hour taken of a colleague's course is in no list of courses below. */}
      {week.cells.length ? (
        <Card>
          <CardHeader icon={<CalendarBlankIcon weight="duotone" className="size-5" />} title={t("academics.takenWeekTitle")} description={t("academics.takenWeekBody")} />
          <CardBody>
            <WeekList t={t} locale={locale} weekdays={week.weekdays} cells={week.cells.map((c) => ({ ...c, facultyName: null }))} streams={streams} />
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardHeader icon={<BookOpenTextIcon weight="duotone" className="size-5" />} title={t("academics.myOfferingsTitle")} description={t("academics.myOfferingsBody")} />
        <CardBody>
          {home.offerings.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.myOfferingsNone")} description={t("academics.myOfferingsNoneBody")} />
          ) : (
            <TableScroll>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={TH}>{t("academics.colCourse")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.colRegistered")}</th>
                    <th scope="col" className={TH}>{t("academics.colCoverage")}</th>
                    <th scope="col" className={TH}>{t("academics.colMarks")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.colDefaulters")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {home.offerings.map((o) => (
                    <tr key={o.offeringId}>
                      <td className={TD}>
                        <Link className={LINK} href={`/faculty/offerings/${o.offeringId}`}>{o.courseCode}</Link> <span className="text-fg-muted">{[o.courseName, o.divisionName].filter(Boolean).join(" · ")}</span>
                      </td>
                      <td className={NUM}>{o.registered}</td>
                      <td className={TD}>
                        {weeksTaughtText(t, o.taught, o.planned)} {o.behind ? <Badge tone="danger">{t("academics.behind")}</Badge> : null}
                      </td>
                      <td className={TD}>{o.locked ? <Badge tone="ok">{t("academics.lockedBadge")}</Badge> : componentsStateText(t, o)}</td>
                      <td className={NUM}>{o.defaulters}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </CardBody>
      </Card>
      {home.toModerate.length ? (
        <Card>
          <CardHeader icon={<SealCheckIcon weight="duotone" className="size-5" />} title={t("academics.toModerateTitle")} description={t("academics.toModerateBody")} />
          <CardBody>
            <ul className="divide-y divide-border text-sm">
              {home.toModerate.map((m) => (
                <li key={m.componentId} className="py-2">
                  <Link className={LINK} href={`/faculty/offerings/${m.offeringId}?tab=marks`}>{`${m.courseCode} · ${m.name}`}</Link> <span className="text-fg-muted">{[m.divisionName, m.facultyName].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardBody className="flex flex-wrap gap-3 pt-5">
          <Button asChild variant="secondary">
            <Link href="/faculty/mentoring">
              <ChatsCircleIcon weight="duotone" className="size-5" aria-hidden />
              {mentoringLinkText(t, home.mentoringGroups)}
            </Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/account/payslips">
              <ReceiptIcon weight="duotone" className="size-5" aria-hidden />
              {t("payroll.myTitle")}
            </Link>
          </Button>
        </CardBody>
      </Card>
    </div>
  );
}
