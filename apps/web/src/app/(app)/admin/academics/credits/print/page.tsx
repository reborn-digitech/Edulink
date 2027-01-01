import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import { ModuleOff } from "@/components/module-off";
import { HeadTableView } from "@/components/academics/credit-heads";
import { creditHeadsView } from "@/lib/academics-credits";
import { db } from "@/lib/db";
import { getT } from "@/lib/i18n/server";
import { PrintButton } from "../../../substitutions/print/print-button";
import { academicsGate, one, type SearchParams } from "../../shared";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.headTableTitle"), robots: { index: false, follow: false } };
}

/** A scheme's credits by head on a sheet by itself, as an accreditation visit asks for it. */
export default async function CreditHeadsPrintPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const [{ scheme: s }, school] = await Promise.all([creditHeadsView(ctx, { schemeId: one((await searchParams).scheme) }), db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { name: true } })]);
  return (
    <article className="mx-auto max-w-4xl print:max-w-none">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/admin/academics/credits${s ? `?scheme=${s.id}` : ""}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-fg-muted hover:text-fg">
          <ArrowLeftIcon weight="bold" className="size-4" />
          {t("academics.headsTitle")}
        </Link>
        <PrintButton />
      </div>
      <div className="rounded-[var(--radius-lg)] border border-border bg-surface p-6 print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black sm:p-8">
        <header className="mb-4 border-b border-border pb-4 print:border-black/20">
          <h1 className="text-xl font-bold tracking-tight text-fg print:text-black">{t("academics.headTableTitle")}</h1>
          <p className="mt-1 text-sm text-fg-muted print:text-black/70">{[school.name, s?.programme, s?.name, s ? s.table.effectiveYear : null].filter(Boolean).join(" · ")}</p>
        </header>
        {s?.used ? (
          <div className="space-y-3">
            <HeadTableView t={t} table={s.table} />
            {s.byCourses ? null : <p className="text-sm text-fg-muted print:text-black/70">{t("academics.headTableTotal", { total: s.table.totalCredits })}</p>}
            <p className="text-sm text-fg-muted print:text-black/70">{t("academics.headTableBody")}</p>
          </div>
        ) : (
          <p className="text-sm text-fg-muted print:text-black/70">{t("academics.headTableNone")}</p>
        )}
      </div>
    </article>
  );
}
