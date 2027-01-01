import type { Metadata } from "next";
import Link from "next/link";
import { ModuleOff } from "@/components/module-off";
import { EmptyState } from "@/components/ui/states";
import { PrintSheet } from "@/components/academics/print-sheets";
import { TermPicker } from "@/components/academics/term-picker";
import { WeekPaperTable, paperName } from "@/components/academics/week-paper";
import { WEEK_BY, weekPapers } from "@/lib/academics-week";
import { zoneOf } from "@/lib/academics";
import { isoToDisplayDate, todayKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { PrintButton } from "../../../substitutions/print/print-button";
import { academicsGate, one, type SearchParams } from "../../shared";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.weekPrintTitle"), robots: { index: false, follow: false } };
}

const PILL = (on: boolean) => (on ? "rounded-full bg-accent-soft px-3 py-1 font-semibold text-accent-strong" : "rounded-full border border-border px-3 py-1 text-fg-muted hover:text-fg");

/** The week on paper (ACAD-15): by division, teacher or room, each on a page of its own, or one of them alone. */
export default async function WeekPrintPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, locale, on, college, streams } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const by = WEEK_BY.find((b) => b === one(params.by)) ?? "division";
  const id = one(params.id);
  const [papers, school, zone] = await Promise.all([weekPapers(ctx, { termId: one(params.termId), by, id }), db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { name: true } }), zoneOf(ctx.schoolId)]);
  const path = "/admin/academics/timetable/print";
  const term = papers.term ? `termId=${papers.term.id}&` : "";
  const tools = (
    <div className="flex flex-wrap items-center gap-3">
      <TermPicker t={t} terms={papers.terms} current={papers.term?.id ?? null} path={path} extra={`&by=${by}`} />
      <nav aria-label={t("academics.weekPrintTitle")} className="flex flex-wrap gap-2 text-sm">
        {WEEK_BY.map((b) => <Link key={b} href={`${path}?${term}by=${b}`} aria-current={b === by ? "page" : undefined} className={PILL(b === by)}>{t(`academics.weekBy${b}`)}</Link>)}
      </nav>
      {papers.choices.length > 1 ? (
        <nav aria-label={t(`academics.weekBy${by}`)} className="flex flex-wrap gap-2 text-sm">
          <Link href={`${path}?${term}by=${by}`} aria-current={!id ? "page" : undefined} className={PILL(!id)}>{t("academics.weekAll")}</Link>
          {papers.choices.map((x) => <Link key={x.id} href={`${path}?${term}by=${by}&id=${x.id}`} aria-current={x.id === id ? "page" : undefined} className={PILL(x.id === id)}>{paperName(t, by, x.name)}</Link>)}
        </nav>
      ) : null}
      <PrintButton />
    </div>
  );
  const of = [school.name, papers.term?.name, t("academics.printedOn", { date: isoToDisplayDate(todayKey(zone)) })].filter((l): l is string => Boolean(l));
  return (
    <PrintSheet back={`/admin/academics/timetable${papers.term ? `?termId=${papers.term.id}` : ""}`} backLabel={t("academics.tabTimetable")} tools={tools} title={t("academics.weekPrintTitle")} lines={papers.papers.length === 0 ? of : []}>
      {papers.papers.length === 0 ? <EmptyState className="border-0 bg-transparent py-4" title={t("academics.weekPrintNone")} /> : papers.papers.map((p) => <WeekPaperTable key={p.id} t={t} locale={locale} by={by} paper={p} of={of} weekdays={papers.weekdays} periods={papers.periods} streams={streams} />)}
    </PrintSheet>
  );
}
