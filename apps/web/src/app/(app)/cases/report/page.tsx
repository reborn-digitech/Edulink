import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { caseYear, YEARS_OFFERED, yearlyKinds } from "@/lib/cases/yearly";
import { formatDateKey, todayKey } from "@/lib/dates";
import { LOCALES } from "@/lib/i18n/locales";
import { getLocale, getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { schoolZone } from "@/lib/school-zone";
import { requireUser } from "@/lib/tenancy";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SelectField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("casePapers.yearTitle"), robots: { index: false, follow: false } };
}

const FIGURES = [["yearReceived", "received"], ["yearDisposed", "disposed"], ["yearPending", "pendingOver90"], ["yearWorkshops", "workshops"]] as const;

/** The year's figures of the committees whose cases the reader reads, and the sheet of them to print. To anybody else there is no such page. */
export default async function CaseYearPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requireUser();
  const may = await yearlyKinds(ctx);
  if (!may) notFound();
  const [t, locale, zone, asked] = [await getT(), await getLocale(), await schoolZone(may.schoolId), await searchParams];
  const thisYear = Number(todayKey(zone).slice(0, 4));
  const years = Array.from({ length: YEARS_OFFERED }, (_, i) => thisYear - i);
  const year = years.includes(Number(asked.year)) ? Number(asked.year) : thisYear;
  const y = await caseYear(ctx, year);
  const word = (path: string) => t(path as TranslationKey);
  return (
    <div className="space-y-5">
      <PageHeader title={t("casePapers.yearTitle")} description={t("casePapers.yearIntro")} back={{ href: "/cases", label: t("casePages.back") }}
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link href="/cases/report/sent">{t("committeeReports.title")}</Link>
          </Button>
        }
      />
      <Card>
        <CardBody className="space-y-5 pt-5 text-sm">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <SelectField name="year" label={t("casePapers.year")} defaultValue={String(year)}>
              {years.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </SelectField>
            <Button type="submit" variant="secondary">{t("casePapers.yearShow")}</Button>
          </form>
          <p className="text-fg-muted">{[t("casePapers.yearAsOf"), formatDateKey(y.asOf, { day: "numeric", month: "long", year: "numeric" }, locale)].join(": ")}</p>
        </CardBody>
      </Card>
      {y.kinds.map((k) => (
        <Card key={k.kind}>
          <CardHeader title={word(`casePages.kind.${k.kind}`)} />
          <CardBody className="space-y-4 text-sm">
            <dl className="divide-y divide-border">
              {FIGURES.map(([label, field]) => (
                <div key={field} className="flex items-baseline justify-between gap-4 py-2">
                  <dt>{t(`casePapers.${label}`)}</dt>
                  <dd className="font-semibold tabular-nums">{k[field]}</dd>
                </div>
              ))}
            </dl>
            <div>
              <h3 className="font-medium">{t("casePapers.yearActions", { kind: word(`casePages.kind.${k.kind}`) })}</h3>
              {k.actions.length === 0 ? <p className="text-fg-muted">{t("casePapers.yearNoActions")}</p> : null}
              <dl className="divide-y divide-border">
                {k.actions.map((a) => (
                  <div key={a.actionCode} className="flex items-baseline justify-between gap-4 py-2">
                    <dt>{word(`casePages.action.${a.actionCode}`)}</dt>
                    <dd className="font-semibold tabular-nums">{a.count}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </CardBody>
        </Card>
      ))}
      <Card>
        <CardHeader title={t("casePapers.yearPrint")} />
        <CardBody className="space-y-2 text-sm">
          <p className="flex flex-wrap gap-x-4">
            {LOCALES.map((l) => (
              <a key={l.code} href={`/api/v1/cases/yearly?year=${year}&as=pdf&language=${l.code}`} target="_blank" rel="noopener" lang={l.code} aria-label={t("casePapers.open", { paper: t("casePapers.yearPrint"), language: l.native })} className="inline-flex min-h-11 items-center text-accent-strong underline">
                {l.native}
              </a>
            ))}
          </p>
          <p className="text-fg-muted">{t("casePapers.yearNote")}</p>
          <p className="text-fg-muted">{t("casePapers.yearNamed")}</p>
        </CardBody>
      </Card>
    </div>
  );
}
