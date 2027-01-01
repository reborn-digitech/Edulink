import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import { ModuleOff } from "@/components/module-off";
import { GROUND_KEY } from "@/components/academics/parts";
import { TermPicker } from "@/components/academics/term-picker";
import { TableScroll } from "@/components/ui/table-scroll";
import { excusedForCouncil } from "@/lib/academics-attendance";
import { zoneOf } from "@/lib/academics";
import { dateKeyInZone, formatDateKey } from "@/lib/dates";
import { db } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { PrintButton } from "../../../substitutions/print/print-button";
import { academicsGate, one, type SearchParams } from "../../shared";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.excusedLink"), robots: { index: false, follow: false } };
}

/** The law students excused a shortage in a term, as the sheet the college sends to the Bar Council. */
export default async function ExcusedPrintPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, locale, on, college } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const [list, zone, school] = await Promise.all([excusedForCouncil(ctx, one(params.termId)), zoneOf(ctx.schoolId), db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { name: true } })]);
  const head = "py-2 pr-3 text-left font-semibold";
  const cell = "py-2 pr-3 align-top text-fg print:text-black";
  const percent = (p: number | null) => (p === null ? "—" : `${p}%`);
  return (
    <article className="mx-auto max-w-4xl print:max-w-none">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/admin/academics/condonations" className="inline-flex items-center gap-1.5 text-sm font-medium text-fg-muted hover:text-fg">
          <ArrowLeftIcon weight="bold" className="size-4" />
          {t("academics.tabCondonations")}
        </Link>
        <TermPicker t={t} terms={list.terms} current={list.term?.id ?? null} path="/admin/academics/condonations/print" />
        <PrintButton />
      </div>
      <div className="rounded-[var(--radius-lg)] border border-border bg-surface p-6 print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black sm:p-8">
        <header className="border-b border-border pb-4 print:border-black/20">
          <h1 className="text-xl font-bold tracking-tight text-fg print:text-black">{t("academics.excusedTitle")}</h1>
          <p className="mt-1 text-sm text-fg-muted print:text-black/70">{[school.name, list.term?.name].filter(Boolean).join(" · ")}</p>
          <p className="mt-1 text-sm text-fg-muted print:text-black/70">{t("academics.excusedRule")}</p>
        </header>
        {list.rows.length === 0 ? (
          <p className="mt-5 text-sm text-fg-muted print:text-black/70">{t("academics.excusedNone")}</p>
        ) : (
          <TableScroll>
            <table className="mt-4 w-full text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase tracking-wide text-fg-muted print:border-black/20 print:text-black/70">
                  <th scope="col" className={head}>{t("academics.colStudent")}</th>
                  <th scope="col" className={head}>{t("academics.colCourse")}</th>
                  <th scope="col" className={head}>{t("academics.colPercent")}</th>
                  <th scope="col" className={head}>{t("academics.excusedOverall")}</th>
                  <th scope="col" className={head}>{t("academics.excusedGround")}</th>
                  <th scope="col" className={`${head} pr-0`}>{t("academics.excusedBy")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border print:divide-black/20">
                {list.rows.map((r) => (
                  <tr key={`${r.studentMembershipId}|${r.courseCode}`} className="break-inside-avoid">
                    <td className={`${cell} [overflow-wrap:anywhere]`}>
                      <span className="block font-medium">{r.name}</span>
                      <span className="block text-xs text-fg-muted print:text-black/70">{[r.programmeCode, r.prn].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td className={cell}>{`${r.courseCode} · ${r.courseName}`}</td>
                    <td className={`${cell} tabular-nums`}>{percent(r.percent)}</td>
                    <td className={`${cell} tabular-nums`}>{percent(r.overallPercent)}</td>
                    <td className={cell}>
                      {t(GROUND_KEY[r.ground]!)}
                      {r.decisionNote ? <span className="block text-xs text-fg-muted print:text-black/70">{r.decisionNote}</span> : null}
                      {r.counts ? null : <span className="block text-xs font-medium text-warn print:text-black">{t("academics.excusedNotCounting")}</span>}
                    </td>
                    <td className={`${cell} pr-0 [overflow-wrap:anywhere]`}>
                      {r.decidedBy ?? "—"}
                      {r.decidedAt ? <span className="block text-xs text-fg-muted print:text-black/70">{formatDateKey(dateKeyInZone(r.decidedAt, zone), { day: "numeric", month: "long", year: "numeric" }, locale)}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </div>
    </article>
  );
}
