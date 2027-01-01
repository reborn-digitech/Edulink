import type { Metadata } from "next";
import Link from "next/link";
import type { ExamAnalytics, PassRateRow } from "@edulink/contracts";
import { schoolZone } from "@/lib/school-zone";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { getLocale, getT } from "@/lib/i18n/server";
import { ANALYSIS_READERS, LEAST_IN_GROUP } from "@/lib/exam-analysis-access";
import { examAnalytics } from "@/lib/exam-cell-marks";
import { resultGroups } from "@/lib/exam-result-groups";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { partRatesLine } from "@/components/exam-cell/course-parts";
import { CellOff, day, firstYearNote } from "@/components/exam-cell/parts";
import { GroupTable, RankList } from "@/components/exam-cell/result-groups";
import type { Translate } from "@/lib/i18n/dictionary";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("examCell.analyticsTitle"), robots: { index: false, follow: false } };
}

/** `none` says why there is no row where the courses do have results: nobody is on record for them, not that no result is out. */
function Rates({ rows, t, title, none }: { rows: PassRateRow[]; t: Translate; title: string; none?: string | false }) {
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody className="p-0">
        {rows.every((r) => r.appeared === 0) ? (
          <p className="px-5 pb-5 text-sm text-fg-muted">{(rows.length === 0 && none) || t("examCell.noPublished")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.key} className="px-5 py-2 text-sm">
                <div className="flex items-center justify-between gap-3">
                <span className="font-medium">{r.label}</span>
                {r.appeared === 0 ? (
                  // A rate of nobody is no rate, and not a nought.
                  <span className="text-fg-muted">{t("examCell.noPublished")}</span>
                ) : (
                <span className="flex items-center gap-3">
                  <span className="text-fg-muted">{t("examCell.passedOf", { passed: r.passed, appeared: r.appeared })}</span>
                  <span className="w-28 overflow-hidden rounded-full bg-surface-muted" aria-hidden>
                    <span className="block h-2 bg-accent" style={{ width: `${Math.min(100, r.passRatePercent)}%` }} />
                  </span>
                  <span className="w-14 text-right font-semibold tabular-nums">{r.passRatePercent}%</span>
                </span>
                )}
                </div>
                {r.parts ? <p className="text-xs text-fg-muted">{partRatesLine(t, r.parts)}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

/** The first-year figures that are known, each with its name; what waits is said by the note beneath. */
function firstYearText(t: Translate, f: ExamAnalytics["firstYear"]): string {
  if (f.appeared === 0) return t("examCell.noPublished");
  const { wentOn, meanSgpa: mean, api, successRatePercent: rate } = f;
  return [t("examCell.firstYearAppeared", { appeared: f.appeared }), typeof wentOn === "number" ? t("examCell.firstYearWentOn", { wentOn }) : null, mean === null ? null : t("examCell.firstYearMean", { mean }), api === null ? null : t("examCell.firstYearIndex", { api }), rate === null ? null : t("examCell.firstYearClear", { rate })].filter(Boolean).join(" · ");
}

/** Pass rates from published results: by course, faculty and division for a term, the trend over sessions, and the first-year figures NBA asks for; the students by programme, gender and category, the grades, and a programme's rank list. */
export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ term?: string; programme?: string; semester?: string; page?: string }> }) {
  const ctx = await requireRole(...ANALYSIS_READERS);
  const [t, locale, on, kind, zone] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "EXAMS"), institutionKindOf(ctx.schoolId), schoolZone(ctx.schoolId)]);
  if (!on) return <CellOff t={t} college={isCollegeKind(kind)} />;
  const { term, programme, semester, page } = await searchParams;
  const a = await examAnalytics(ctx, term);
  const { groups: g, rankList } = await resultGroups(ctx, { termId: a.termId, programmeId: programme, semester: Number(semester) || undefined, page: Number(page) >= 1 ? Math.floor(Number(page)) : 1 });
  const chosen = g?.byProgramme.find((p) => p.key === programme);
  const at = (q: Record<string, string | number | undefined>) => `?${new URLSearchParams(Object.entries({ term: a.termId ?? undefined, ...q }).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])))}`;
  const sat = a.byCourse.some((r) => r.appeared > 0);
  // Where the small ones are left out of a list, an empty list does not mean that no result is out.
  const few = [a.smallLeftOut ? t("examCell.smallNotListed", { least: LEAST_IN_GROUP, count: a.smallLeftOut }) : null, a.papersNotCounted ? t("examCell.smallNotCounted", { count: a.papersNotCounted }) : null].filter(Boolean).join(" ") || null;
  return (
    <div className="space-y-5">
      <PageHeader title={t("examCell.analyticsTitle")} description={t("examCell.analyticsIntro")} back={ctx.role === "IQAC" ? undefined : { href: "/exam-cell", label: t("examCell.title") }} actions={<Button asChild variant="secondary"><Link href={`/exam-cell/analytics/export${at({ kind: "groups" })}`}>{t("examCell.exportAnalysis")}</Link></Button>} />
      <nav aria-label={t("examCell.termPicker")} className="flex flex-wrap gap-2">
        {a.terms.map((x) => (
          <Link key={x.id} href={`/exam-cell/analytics?term=${x.id}`} className={`rounded-[var(--radius-md)] border px-3 py-1.5 text-sm ${x.id === a.termId ? "border-accent text-accent-strong" : "border-border"}`}>
            {x.name}
          </Link>
        ))}
      </nav>
      <Card>
        <CardHeader title={t("examCell.firstYearTitle")} description={t("examCell.firstYearHint")} />
        <CardBody className="space-y-1 text-sm">
          <p>{firstYearText(t, a.firstYear)}</p>
          {firstYearNote(t, a.firstYear) ? <p className="text-fg-muted">{firstYearNote(t, a.firstYear)}</p> : null}
        </CardBody>
      </Card>
      {g && g.all.appeared > 0 ? (
        <>
          <p className="text-sm text-fg-muted">{t("examCell.groupsNote", { least: LEAST_IN_GROUP })}</p>
          <GroupTable t={t} title={t("examCell.byProgramme")} hint={t("examCell.byStudentHint")} rows={g.byProgramme} whole={g.all} />
          {g.finalYear ? <GroupTable t={t} title={t("examCell.finalYearTitle", { year: g.finalYear.year })} hint={t("examCell.finalYearHint")} rows={g.finalYear.byProgramme} whole={g.finalYear.all} /> : null}
          {g.byGender ? <GroupTable t={t} title={t("examCell.byGender")} hint={t("examCell.byStudentHint")} rows={g.byGender} whole={g.all} /> : null}
          {g.byCategory ? <GroupTable t={t} title={t("examCell.byCategory")} hint={t("examCell.byStudentHint")} rows={g.byCategory} whole={g.all} /> : null}
          {g.byProgramme.length > 0 ? (
            <nav aria-label={t("examCell.programmePicker")} className="flex flex-wrap gap-2">
              {[{ key: undefined, label: t("examCell.programmeAll") }, ...g.byProgramme].map((p) => (
                <Link key={p.key ?? ""} href={at({ programme: p.key })} aria-current={p.key === chosen?.key ? "true" : undefined} className={`rounded-[var(--radius-md)] border px-3 py-1.5 text-sm ${p.key === chosen?.key ? "border-accent text-accent-strong" : "border-border"}`}>
                  {p.label}
                </Link>
              ))}
            </nav>
          ) : null}
          <Card>
            <CardHeader title={chosen ? t("examCell.gradesOf", { programme: chosen.label }) : t("examCell.gradesTitle")} description={t("examCell.gradesHint")} />
            <CardBody className="text-sm">{g.grades.length === 0 ? <p className="text-fg-muted">{t("examCell.groupHidden")}</p> : <p>{g.grades.map((x) => t("examCell.gradeLine", { grade: x.grade, papers: x.papers, percent: x.percent })).join(" · ")}</p>}</CardBody>
          </Card>
          {rankList && chosen ? (
            <>
              <RankList t={t} list={rankList} programme={chosen.label} href={(q) => `${at({ programme: chosen.key, ...q })}#ranks`} />
              <Button asChild variant="secondary">
                <Link href={`/exam-cell/analytics/export${at({ kind: "ranks", programme: chosen.key })}`}>{t("examCell.exportRanks")}</Link>
              </Button>
            </>
          ) : null}
        </>
      ) : null}
      {few ? <p className="text-sm text-fg-muted">{few}</p> : null}
      <Rates rows={a.byCourse} t={t} title={t("examCell.byCourse")} none={few ?? false} />
      <Rates rows={a.byFaculty} t={t} title={t("examCell.byFaculty")} none={few ?? (sat && t("examCell.noFacultyOnRecord"))} />
      <Rates rows={a.byDivision} t={t} title={t("examCell.byDivision")} none={few ?? (sat && t("examCell.noDivisionOnRecord"))} />
      <Card>
        <CardHeader title={t("examCell.trendTitle")} />
        <CardBody className="space-y-1 text-sm">
          {a.trend.length === 0 ? <p className="text-fg-muted">{few ?? t("examCell.noPublished")}</p> : null}
          {a.trend.map((x) => (
            <p key={x.sessionId}>
              {x.sessionName} · {day(x.publishedAt, locale, zone)} · {x.appeared === 0 ? t("examCell.noPublished") : t("examCell.trendLine", { rate: x.passRatePercent, appeared: x.appeared })}
            </p>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
