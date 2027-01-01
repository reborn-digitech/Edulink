import Link from "next/link";
import { NBA_COLLEGE_SCOPE, type CouncilOverview, type CouncilView, type NbaFormat, type NbaInsights } from "@edulink/contracts";
import { AccessError } from "@/lib/access-error";
import { sessionWords } from "@/lib/approval-seats";
import { councilOverview, headsOf } from "@/lib/council-filings";
import { dateKeyInZone, todayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import type { Translate } from "@/lib/i18n/dictionary";
import { nbaInsights } from "@/lib/iqac-insights";
import { formerPapers } from "@/lib/nba-pages";
import { nbaReportView } from "@/lib/nba-report";
import { formatWords } from "@/lib/nba-report-words";
import { collegeZone } from "@/lib/on-the-rolls";
import { RuleRefusal } from "@/lib/rule-refusal";
import type { ActiveContext } from "@/lib/session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { OpenHashTarget } from "@/components/ui/open-hash-target";
import { EmptyState } from "@/components/ui/states";
import { ActionForm } from "@/components/ui/action-form";
import { NbaInsightsSection } from "@/components/iqac/insights";
import { day, keyed } from "@/components/iqac/parts";
import { NbaCriteria, NbaSeats, NbaTeachers, NbaTypedFigures } from "@/components/iqac/nba-report-parts";
import { NbaSetUpForm } from "@/components/iqac/nba-set-up-form";
import { totalWords } from "@/components/iqac/nba-total";
import { generateFilingAction } from "@/app/(app)/iqac/actions";

/**
 * THE ENGINEERING REPORT ON THE WEB (24 December 2026), in the Board's present format: a course's report, or the
 * college's part, on the coordinator's /iqac/documents/nba and the head's /hod/nba. Everything on it is nbaReportView's
 * answer, the phone's too, so no two readers see two totals. The former format, a department's, keeps its own worksheet
 * (council-worksheet.tsx) and its papers are listed apart.
 */
type Asked = { year?: string; programmeId?: string; departmentId?: string };
type Lines = NonNullable<CouncilOverview["nbaProgrammes"]>;

/** The reader's engineering courses while a present format is open to the college; null: the page is the former one. */
export async function nbaCourses(ctx: ActiveContext): Promise<{ courses: Lines; departments: CouncilOverview["nbaDepartments"] } | null> {
  const { nbaProgrammes: courses, nbaDepartments: departments } = await councilOverview(ctx);
  return courses?.length ? { courses, departments } : null;
}

const refusalOf = (error: unknown, t: Translate): string => {
  if (!(error instanceof AccessError) && !(error instanceof RuleRefusal)) throw error;
  return t(error.key, error.vars);
};

export async function NbaReportPage({ ctx, t, locale, here, simulator, asked, of }: { ctx: ActiveContext; t: Translate; locale: string; here: string; /** The simulator's address, which the year and the course are added to. */ simulator: string; asked: Asked; of: { courses: Lines; departments: CouncilOverview["nbaDepartments"] } }) {
  const year = Number(asked.year) >= 2000 && Number(asked.year) <= 2100 ? Number(asked.year) : undefined;
  const chosen = asked.programmeId || of.courses.find((c) => c.none === null)?.id;
  let view: CouncilView | null = null;
  let insights: NbaInsights | null = null;
  let refusal: string | null = null;
  if (chosen) {
    try {
      view = await nbaReportView(ctx, { programmeId: chosen, year });
    } catch (error) {
      refusal = refusalOf(error, t);
    }
  }
  const report = view?.report;
  const sent = Boolean(view?.signedOff || view?.withPrincipal);
  // A sent report shows what its paper kept; the advice reads today's records, whose total may be another.
  if (view && report?.programme && report.format && !sent) insights = await nbaInsights(ctx, { year: view.year, programmeId: chosen }).catch((error) => (refusalOf(error, t), null));
  const former = await formerPapers(ctx.schoolId!, ctx.role === "HOD" ? await headsOf({ role: "HOD", schoolId: ctx.schoolId!, membershipId: ctx.membershipId! }) : null);
  const departments = report?.canSetUp && report.programme ? await db.department.findMany({ where: { schoolId: ctx.schoolId!, id: { not: report.programme.departmentId } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }) : [];
  const returned = report?.paper?.status === "RETURNED" ? await db.collegeFiling.findFirst({ where: { id: report.paper.id, schoolId: ctx.schoolId! }, select: { principalNote: true } }) : null;
  const zone = await collegeZone(ctx.schoolId!);
  const scope = report?.scope;
  const address = (programmeId: string, y?: number) => `${here}?${y ? `year=${y}&` : ""}programmeId=${programmeId}`;
  return (
    <div className="space-y-5">
      <OpenHashTarget />
      <Card data-testid="nba-courses">
        <CardHeader title={t("nbaReport.page.coursesTitle")} description={t("nbaReport.page.coursesIntro")} />
        <CardBody className="space-y-3 text-sm">
          <ul className="space-y-1">
            {of.courses.map((c) => (
              <li key={c.id}>
                {c.none === null ? <CourseLink href={address(c.id, year)} current={scope === c.id}>{`${c.code} · ${c.name}`}</CourseLink> : <p className="py-2 text-fg-muted">{`${c.code} · ${c.name}: ${c.none}`}</p>}
              </li>
            ))}
            {of.courses.some((c) => c.none === null) ? (
              <li>
                <CourseLink href={address(NBA_COLLEGE_SCOPE, year)} current={scope === NBA_COLLEGE_SCOPE}>{t("nbaReport.page.collegePart")}</CourseLink>
              </li>
            ) : null}
          </ul>
          <p className="text-fg-muted">{t("nbaReport.page.notEngineering")}</p>
          {report ? (
            <form method="get" action={here} className="grid gap-3 sm:grid-cols-4 sm:items-start">
              <input type="hidden" name="programmeId" value={report.scope} />
              <TextField name="year" type="number" min={2000} max={2100} label={t("iqac.yearField")} hint={t("iqac.yearHint")} defaultValue={report.year} />
              <Button type="submit" variant="secondary" className={BESIDE_BOX}>{t("councilFilings.showButton")}</Button>
            </form>
          ) : null}
          {report?.years.length ? (
            <p>
              {t("nbaReport.page.yearsWith")}{" "}
              {report.years.map((y) => (
                <Link key={y} href={address(report.scope, y)} aria-current={y === report.year ? "page" : undefined} className="mr-3 inline-flex min-h-11 items-center text-accent-strong underline underline-offset-2">{sessionWords(y)}</Link>
              ))}
            </p>
          ) : null}
        </CardBody>
      </Card>

      {!view || !report ? (
        <EmptyState title={refusal ?? t("nbaReport.page.noCourse")} />
      ) : (
        <>
          <ReportTotals t={t} locale={locale} zone={zone} view={view} role={ctx.role} returnedWith={returned?.principalNote || null} />
          {report.canSetUp ? <NbaSetUpForm t={t} view={view} departments={departments} /> : null}
          {insights?.format ? <NbaInsightsSection t={t} insights={insights} role={ctx.role} locale={locale} zone={zone} simulatorHref={`${simulator}${simulator.includes("?") ? "&" : "?"}year=${view.year}&programmeId=${report.scope}`} /> : null}
          <NbaCriteria t={t} view={view} collegeHref={address(NBA_COLLEGE_SCOPE, view.year)} />
          <NbaTypedFigures t={t} view={view} />
          <NbaSeats t={t} report={report} approvalsHref={ctx.role === "HOD" ? null : "/admin/approvals"} />
          {report.programme ? <NbaTeachers t={t} locale={locale} view={view} today={todayKey(zone, sent && report.paper ? new Date(report.paper.generatedAt) : undefined)} /> : null}
        </>
      )}

      <Card data-testid="nba-former">
        <CardHeader title={t("nbaReport.former")} description={t(ctx.role === "HOD" ? "nbaReport.page.formerHead" : "nbaReport.page.formerIntro")} />
        <CardBody className="space-y-3 text-sm">
          {former.papers.length ? (
            <ul className="divide-y divide-border">
              {former.papers.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span>{[f.departmentName, sessionWords(f.year), day(dateKeyInZone(new Date(f.generatedAt), zone), locale)].filter(Boolean).join(" · ")}</span>
                  <Badge tone="neutral">{keyed(t)(`iqac.filingStatus.${f.status}`)}</Badge>
                  {ctx.role === "HOD" ? null : <a href={`/api/v1/iqac/filings/${f.id}/file`} className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-2">{t("nbaReport.page.paperOpen")}</a>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-fg-muted">{t("nbaReport.page.formerNone")}</p>
          )}
          {former.cut ? <p className="text-fg-muted">{t(ctx.role === "HOD" ? "nbaReport.page.formerCutHead" : "nbaReport.page.formerCut")}</p> : null}
          <ul>
            {of.departments.map((d) => (
              <li key={d.id}>
                <Link href={`${here}?departmentId=${d.id}`} className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-2">{t("nbaReport.page.formerSheet", { department: d.name })}</Link>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
    </div>
  );
}

function CourseLink({ href, current, children }: { href: string; current: boolean; children: string }) {
  return (
    <Link href={href} aria-current={current ? "page" : undefined} className={`inline-flex min-h-11 items-center underline underline-offset-2 ${current ? "font-semibold text-fg" : "text-accent-strong"}`}>
      {children}
    </Link>
  );
}

/** Said over a department's former worksheet: which format it is, and the way to the present reports or, while they are not open to the college (`here` null), when they come. */
export function FormerNote({ t, here }: { t: Translate; here: string | null }) {
  if (here === null) {
    return (
      <Card data-testid="nba-former-note">
        <CardHeader title={t("nbaReport.former")} description={t("nbaReport.page.formerReplaced")} />
      </Card>
    );
  }
  return (
    <Card data-testid="nba-former-note">
      <CardHeader title={t("nbaReport.former")} description={t("nbaReport.page.formerPage")} />
      <CardBody>
        <Button asChild size="sm" variant="secondary">
          <Link href={here}>{t("nbaReport.page.formerBack")}</Link>
        </Button>
      </CardBody>
    </Card>
  );
}

/** What the report comes to, what is open in it, what it lacks and the paper made of it. */
function ReportTotals({ t, locale, zone, view, role, returnedWith }: { t: Translate; locale: string; zone: string; view: CouncilView; role: ActiveContext["role"]; /** The principal's note on a paper that was returned; the head types the figures it may be about. */ returnedWith: string | null }) {
  const report = view.report!;
  const { totals, paper } = report;
  const sent = view.signedOff || Boolean(view.withPrincipal);
  const reads = !view.canEdit && !report.canSetUp && !sent && report.setUpDone;
  const mayMake = (role === "IQAC" || role === "ADMIN") && report.programme && report.setUpDone && !sent;
  return (
    <Card data-testid="nba-totals">
      <CardHeader
        // A card cuts a title to one line, and on a phone the year stood in what was cut: a title that is an element of its own wraps.
        title={<span className="block whitespace-normal">{`${report.programme ? `${report.programme.code} · ${report.programme.name}` : t("nbaReport.page.collegePart")} · ${sessionWords(view.year)}`}</span>}
        description={[report.programme?.departmentName, report.format ? formatWords({ t }, report.format as NbaFormat) : null].filter(Boolean).join(" · ") || undefined}
      />
      <CardBody className="space-y-4 text-sm">
        {report.format ? (
          <div className="space-y-1">
            <p className="text-base font-semibold tabular-nums" data-testid="nba-total">{totalWords(t, totals)}</p>
            <p>{t("nbaReport.page.parts", { worked: totals.worked, typed: totals.typed, judged: totals.judged })}</p>
            {totals.openItems ? <p>{t(totals.openItems === 1 ? "nbaReport.page.openWorthOne" : "nbaReport.page.openWorth", { marks: totals.openMarks })}</p> : null}
            <p className="text-fg-muted">{t("nbaReport.page.notResult")}</p>
          </div>
        ) : null}
        {sent ? <p role="note">{`${t(view.signedOff ? "councilFilings.refuseSignedOff" : "councilFilings.refuseWithPrincipal")} ${t("nbaReport.page.paperFrozen")}`}</p> : null}
        {reads ? <p className="text-fg-muted">{t(report.programme ? "nbaReport.page.readsOnly" : "nbaReport.refuseCollegePart")}</p> : null}
        {view.missing?.length ? <Sentences title={t("nbaReport.page.missingTitle")} lines={view.missing} testId="nba-report-missing" /> : null}
        {report.said.length ? (
          <details>
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium text-accent-strong">{t("nbaReport.page.saidTitle")}</summary>
            <Sentences lines={report.said} testId="nba-report-said" />
          </details>
        ) : null}
        {report.programme ? (
          <section className="space-y-2" data-testid="nba-paper">
            <h3 className="font-semibold text-fg">{t("nbaReport.page.paperTitle")}</h3>
            {paper ? (
              <p>
                {t("nbaReport.page.paperState", { date: day(dateKeyInZone(new Date(paper.generatedAt), zone), locale), state: keyed(t)(`iqac.filingStatus.${paper.status}`) })}{" "}
                <a href={`/api/v1/iqac/filings/${paper.id}/file`} className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-2">{t("nbaReport.page.paperOpen")}</a>
              </p>
            ) : (
              <p className="text-fg-muted">{t("nbaReport.page.paperNone")}</p>
            )}
            {returnedWith ? <p>{t("iqac.principalNoteLabel", { note: returnedWith })}</p> : null}
            <p className="text-fg-muted">{t("nbaReport.page.paperSigned")}</p>
            {mayMake ? (
              <ActionForm action={generateFilingAction} className="space-y-2">
                <input type="hidden" name="back" value="/iqac/documents/nba" />
                <input type="hidden" name="kind" value="NBA_SAR" />
                <input type="hidden" name="year" value={view.year} />
                <input type="hidden" name="programmeId" value={report.scope} />
                <Button type="submit" size="sm">{t("nbaReport.page.paperMake")}</Button>
                <p>
                  {t("nbaReport.page.paperSend")}{" "}
                  <Link href="/iqac/documents" className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-2">{t("councilFilings.backToDocuments")}</Link>
                </p>
              </ActionForm>
            ) : null}
          </section>
        ) : null}
      </CardBody>
    </Card>
  );
}

function Sentences({ title, lines, testId }: { title?: string; lines: readonly { text: string; href: string | null }[]; testId: string }) {
  return (
    <section className="space-y-2" data-testid={testId}>
      {title ? <h3 className="font-semibold text-fg">{title}</h3> : null}
      <ul className="list-inside list-disc space-y-1">
        {lines.map((m) => (
          <li key={m.text}>{m.href ? <Link href={m.href} className="text-accent-strong underline underline-offset-2">{m.text}</Link> : m.text}</li>
        ))}
      </ul>
    </section>
  );
}
