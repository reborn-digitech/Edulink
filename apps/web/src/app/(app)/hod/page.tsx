import type { Metadata } from "next";
import Link from "next/link";
import { ArrowsClockwiseIcon, BriefcaseIcon, ChalkboardTeacherIcon, ChartLineUpIcon, ScalesIcon } from "@phosphor-icons/react/ssr";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { ModuleOff } from "@/components/module-off";
import { LINK, ModuleFlash, NUM, TD, TH } from "@/components/module-flash";
import { LoadWords, TeachersNeeded, TeachersNotes } from "@/components/academics/load";
import { partRatesLine } from "@/components/exam-cell/course-parts";
import { CorrectionsCard } from "@/components/academics/corrections";
import { ChangeLink } from "@/components/academics/entry-edit";
import { OfferingEdit, OfferingForm } from "@/components/academics/offering-form";
import { SubstitutionBoard } from "@/components/academics/substitution-board";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { hodHome } from "@/lib/academics-homes";
import { courseHours } from "@/lib/academics-hours";
import { streamsOf } from "@/lib/streams";
import { CourseHoursCard } from "@/components/academics/course-hours";
import { academicsStructure, lectureSubstitutions, listOfferings } from "@/lib/academics";
import type { HodHome } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { formatDateKey } from "@/lib/dates";
import { schoolZone } from "@/lib/school-zone";
import { componentsStateText, mentoringSummaryText, weeksTaughtText } from "@/lib/count-copy";
import { TableScroll } from "@/components/ui/table-scroll";
import { DutyCards } from "@/components/college/duty-cards";
import { NbaCard } from "@/components/iqac/nba-card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("role.hod") };
}

/**
 * The HOD home (the college's academics, 4 October 2026), of every department they head: the department's
 * faculty and their load against what is asked of them, the teachers needed, the
 * offerings with their course files' coverage and the internal marks' state,
 * defaulters and condonations waiting, today's lectures of faculty who are
 * away, mentoring, the exam cell's published results for the department and
 * the students' projects (wired by the integration builder, 4 Oct 2026).
 */
export default async function HodHomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("HOD");
  const t = await getT();
  const locale = await getLocale();
  const [on, kind] = await Promise.all([isModuleOn(ctx.schoolId, "ACADEMICS"), institutionKindOf(ctx.schoolId)]);
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={isCollegeKind(kind)} />;
  const params = await searchParams;
  const home = await hodHome(ctx);
  if (!home.department) {
    // The set-up page the sentence names is the office's (ADMIN, PRINCIPAL); the head's own way on meanwhile is their teaching.
    return (
      <div className="space-y-6">
        <PageHeader title={t("nav.hodHome")} />
        <EmptyState
          title={t("academics.noDepartmentTitle")}
          description={t("academics.noDepartmentBody")}
          action={<Button asChild size="sm" variant="secondary"><Link href="/faculty">{t("academics.myTeaching")}</Link></Button>}
        />
      </div>
    );
  }

  const departments = home.departments ?? [home.department];
  const nameOf = new Map(departments.length > 1 ? departments.map((d) => [d.id, d.name]) : []);
  const allHours = params.hours === "all";
  const [s, board, hours, streams] = await Promise.all([academicsStructure(ctx), lectureSubstitutions(ctx), courseHours(ctx, { termId: home.term?.id }), streamsOf(ctx.schoolId)]);
  // One course is changed at a time (`?edit=`), and only one of the head's own departments.
  const edited = home.term && typeof params.edit === "string" && home.offerings.some((o) => o.offeringId === params.edit) ? (await listOfferings(ctx, { termId: home.term.id })).offerings.find((o) => o.id === params.edit) : undefined;
  return (
    <div className="space-y-6">
      <PageHeader title={t("academics.hodHomeTitle", { department: departments.map((d) => d.name).join(", ") })} description={home.term?.name ?? t("academics.noTermBody")} />
      <ModuleFlash t={t} params={params} />
      {/* My duties (5 Oct 2026). */}
      <DutyCards ctx={ctx} t={t} />
      {/* The department's NBA report, at an engineering college (5 Oct 2026). */}
      <NbaCard ctx={ctx} t={t} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t("academics.statOfferings")} value={home.offerings.length} />
        <StatTile label={t("academics.statBehind")} value={home.offerings.filter((o) => o.behind).length} tone={home.offerings.some((o) => o.behind) ? "warn" : "ok"} />
        {/* The whole tile is the link: a bare number was a 15×28 px target (the walk of 4 October). */}
        <Link href="/hod/defaulters" className="block rounded-[var(--radius-lg)] hover:shadow-md">
          <StatTile className="h-full" label={t("academics.statDefaulters")} value={home.defaulters} hint={home.defaulterCourses ? t("academics.defaulterCourses", { n: home.defaulterCourses }) : undefined} tone={home.defaulters ? "warn" : "ok"} />
        </Link>
        <Link href="/hod/condonations" className="block rounded-[var(--radius-lg)] hover:shadow-md">
          <StatTile className="h-full" label={t("academics.statCondonations")} value={home.condonationsWaiting} tone={home.condonationsWaiting ? "warn" : "neutral"} />
        </Link>
      </div>
      <CorrectionsCard ctx={ctx} />
      <Card>
        <CardHeader icon={<ChalkboardTeacherIcon weight="duotone" className="size-5" />} title={t("academics.deptOfferingsTitle")} description={t("academics.deptOfferingsBody")} />
        <CardBody className="space-y-4">
          {edited ? <OfferingEdit key={edited.id} t={t} s={s} termId={edited.termId} departmentIds={departments.map((d) => d.id)} offering={edited} today={board.dateKey} back="/hod" /> : null}
          {home.offerings.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.offeringsNone")} description={t("academics.offeringsNoneBody")} />
          ) : (
            <TableScroll>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={TH}>{t("academics.colCourse")}</th>
                    <th scope="col" className={TH}>{t("academics.fieldFaculty")}</th>
                    <th scope="col" className={TH}>{t("academics.colCoverage")}</th>
                    <th scope="col" className={TH}>{t("academics.colMarks")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("academics.colDefaulters")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {home.offerings.map((o) => (
                    <tr key={o.offeringId}>
                      <td className={TD}>
                        <Link className={LINK} href={`/faculty/offerings/${o.offeringId}`}>{o.courseCode}</Link> <span className="text-fg-muted">{[o.courseName, o.divisionName, nameOf.get(o.departmentId ?? "")].filter(Boolean).join(" · ")}</span>
                        <span className="block"><ChangeLink t={t} href={`/hod?edit=${o.offeringId}`} name={o.courseCode} /></span>
                      </td>
                      <td className={TD}>{o.facultyName ?? <Badge tone="warn">{t("academics.unstaffed")}</Badge>}</td>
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
          {home.term ? <OfferingForm t={t} s={s} termId={home.term.id} departmentIds={departments.map((d) => d.id)} /> : null}
        </CardBody>
      </Card>
      {hours.rows.length ? <CourseHoursCard t={t} hours={hours} streams={streams} all={allHours} other={allHours ? "/hod#hours" : "/hod?hours=all#hours"} /> : null}
      <Card>
        <CardHeader icon={<ScalesIcon weight="duotone" className="size-5" />} title={t("academics.loadTitle")} description={t("academics.loadBody", { min: s.settings.loadMinHours, max: s.settings.loadMaxHours })} />
        <CardBody className="space-y-3">
          <ul className="divide-y divide-border text-sm">
            {home.load.map((l) => (
              <li key={l.membershipId} className="flex items-center justify-between gap-2 py-2">
                <span className="text-fg">{l.name}</span>
                <LoadWords t={t} load={l} />
              </li>
            ))}
          </ul>
          {home.ratio.map((r) => (
            <div key={r.departmentId} className="text-sm">
              {departments.length > 1 ? <p className="font-medium text-fg">{r.name}</p> : null}
              <TeachersNeeded t={t} ratio={r} />
            </div>
          ))}
          <TeachersNotes t={t} ratios={home.ratio} zone={await schoolZone(ctx.schoolId)} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<ArrowsClockwiseIcon weight="duotone" className="size-5" />} title={t("academics.boardTitle", { date: formatDateKey(board.dateKey, { weekday: "long", day: "numeric", month: "long" }, locale) })} description={t("academics.boardBody")} />
        <CardBody>
          <SubstitutionBoard t={t} board={board} canAssign back="/hod" />
        </CardBody>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader icon={<ChartLineUpIcon weight="duotone" className="size-5" />} title={t("academics.resultsTitle")} description={home.resultsBy ? undefined : home.results ? t("collegeHub.hodResultsTerm", { term: home.results.termName, passed: home.results.passed, appeared: home.results.appeared, rate: home.results.passRatePercent }) : t("collegeHub.hodResultsNone")} />
          <CardBody className="space-y-2 text-sm">
            {home.resultsBy ? (
              // A head of more than one department reads each one's figures under its own name.
              home.resultsBy.map((d) => (
                <section key={d.departmentId} className="space-y-1">
                  <h3 className="font-semibold text-fg">{d.name}</h3>
                  <p className="text-fg-muted">{d.results ? t("collegeHub.hodResultsTerm", { term: d.results.termName, passed: d.results.passed, appeared: d.results.appeared, rate: d.results.passRatePercent }) : t("collegeHub.hodResultsNone")}</p>
                  {d.results ? <DepartmentResults t={t} results={d.results} /> : null}
                </section>
              ))
            ) : home.results ? (
              <DepartmentResults t={t} results={home.results} />
            ) : null}
            <p className="text-fg-muted">{mentoringSummaryText(t, home.mentoringGroups, home.mentees)}</p>
          </CardBody>
        </Card>
        {/* The projects card only while PLACEMENT is on (DS-7, 10 Oct 2026): its page said "Placement is not switched on" at a vocational college. */}
        {home.placementOn ? (
        <Card data-testid="hod-projects-card">
          <CardHeader icon={<BriefcaseIcon weight="duotone" className="size-5" />} title={t("academics.projectsTitle")} description={t("collegeHub.projectsBody")} action={<Button asChild size="sm" variant="secondary"><Link href="/hod/projects">{t("collegeHub.projectsOpen")}</Link></Button>} />
          <CardBody>
            {home.projects.length === 0 ? (
              <p className="text-sm text-fg-muted">{t("academics.projectsNone")}</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {home.projects.map((p, i) => (
                  <li key={`${p.title}-${i}`}>
                    <span className="font-medium">{p.title}</span> <span className="text-fg-muted">· {p.studentName}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
        ) : null}
      </div>
      <Card>
        <CardBody className="flex flex-wrap gap-3 pt-5">
          <Button asChild variant="secondary">
            <Link href="/faculty">{t("academics.myTeaching")}</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/faculty/mentoring">{t("academics.mentoringTitle")}</Link>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/admin/academics/tracks">{t("academics.tracksTitle")}</Link>
          </Button>
        </CardBody>
      </Card>
    </div>
  );
}

/** One department's results in the latest term: by course, the best students, the repeat examination and the open backlogs. */
function DepartmentResults({ t, results: r }: { t: Translate; results: NonNullable<HodHome["results"]> }) {
  return (
    <>
      <ul className="space-y-1">
        {r.byCourse.map((c) => (
          <li key={c.key}>
            <div className="flex justify-between gap-3">
            <span>{c.label}</span>
            <span className="tabular-nums text-fg-muted">{c.appeared ? t("collegeHub.passRateLine", { passed: c.passed, appeared: c.appeared, rate: c.passRatePercent }) : t("collegeHub.passRateNone")}</span>
            </div>
            {c.parts ? <p className="text-xs text-fg-muted">{partRatesLine(t, c.parts)}</p> : null}
          </li>
        ))}
      </ul>
      {r.toppers.length ? <p className="text-fg-muted">{t("collegeHub.toppersLine", { names: r.toppers.map((x) => t("collegeHub.topperOne", { name: x.name, sgpa: x.sgpa.toFixed(2) })).join(", ") })}</p> : null}
      {r.repeat ? <p className="text-fg-muted">{t("collegeHub.repeatLine", { passed: r.repeat.passed, appeared: r.repeat.appeared })}</p> : null}
      <p className="text-fg-muted">{t("collegeHub.openBacklogs", { count: r.openBacklogs })}</p>
    </>
  );
}
