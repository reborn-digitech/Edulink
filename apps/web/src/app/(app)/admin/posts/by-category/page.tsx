import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DownloadSimpleIcon } from "@phosphor-icons/react/ssr";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { TableScroll } from "@/components/ui/table-scroll";
import { formatDateKey, todayKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { schoolZone } from "@/lib/school-zone";
import { postsByCategory } from "@/lib/staff-posts";
import { requireRole } from "@/lib/tenancy";
import { DayForm, dayOf, HEAD, NUMBER } from "../figures";
import { word } from "../words";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("posts.byCategoryTitle"), robots: { index: false, follow: false } };
}

const COLUMNS = [["sanctioned", "colSanctioned"], ["filled", "colFilled"], ["men", "colMen"], ["women", "colWomen"], ["transgender", "colTransgender"], ["genderNotOnRecord", "colGenderNotOnRecord"], ["vacant", "colVacant"]] as const;

/** The teaching posts by rank and category, men and women (26 Dec 2026): the office and the principal. No name stands here. */
export default async function PostsByCategoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const today = todayKey(await schoolZone(ctx.schoolId!));
  const [t, locale, c] = await Promise.all([getT(), getLocale(), searchParams.then((sp) => postsByCategory(ctx, { day: dayOf(sp.day, today) }))]);
  const date = formatDateKey(c.day, { dateStyle: "medium" }, locale);
  const ranks = [...new Set(c.rows.map((r) => r.designation))];
  const sum = (rows: typeof c.rows, key: (typeof COLUMNS)[number][0]) => rows.reduce((a, r) => a + r[key], 0);
  const cells = (rows: typeof c.rows) => COLUMNS.map(([key]) => <td key={key} className={NUMBER}>{sum(rows, key)}</td>);
  const rank = (d: string) => t(`iqac.designation.${d}` as TranslationKey);
  return (
    <div className="space-y-5">
      <PageHeader title={t("posts.byCategoryTitle")} description={t("posts.byCategoryIntro")} back={{ href: "/admin/posts", label: t("posts.back") }} />
      <Card>
        <CardHeader title={t("posts.figuresTitle", { date })} description={t("posts.figuresBody")} />
        <CardBody className="space-y-4">
          <DayForm t={t} day={c.day} today={c.today} />
          {c.rows.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("posts.noneOnDay")}</p>
          ) : (
            <>
              <TableScroll label={t("posts.byCategoryTitle")}>
                <table className="w-full text-sm">
                  <thead className="text-left text-fg-muted">
                    <tr className="border-b border-border">
                      <th scope="col" className={HEAD}>{t("posts.fieldDesignation")}</th>
                      <th scope="col" className={HEAD}>{t("posts.fieldCategory")}</th>
                      {COLUMNS.map(([key, label]) => <th key={key} scope="col" className={NUMBER}>{t(`posts.${label}`)}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {ranks.flatMap((d) => {
                      const of = c.rows.filter((r) => r.designation === d);
                      return [
                        ...of.map((r) => (
                          <tr key={`${d}-${r.category}`} className="border-b border-border">
                            <th scope="row" className={`${HEAD} text-left font-medium`}>{rank(d)}</th>
                            <td className={HEAD}>{r.category ? word(t, "category", r.category) : t("posts.notOnRecord")}</td>
                            {cells([r])}
                          </tr>
                        )),
                        ...(of.length > 1 ? [
                          <tr key={`${d}-all`} className="border-b border-border font-medium">
                            <th scope="row" className={`${HEAD} text-left`}>{rank(d)}</th>
                            <td className={HEAD}>{t("posts.total")}</td>
                            {cells(of)}
                          </tr>,
                        ] : []),
                      ];
                    })}
                    <tr className="font-semibold">
                      <th scope="row" className={`${HEAD} text-left`} colSpan={2}>{t("posts.totalTeaching")}</th>
                      {cells(c.rows)}
                    </tr>
                  </tbody>
                </table>
              </TableScroll>
              {c.vacantReasons.length ? (
                <section className="space-y-1 text-sm" aria-labelledby="posts-why">
                  <h3 id="posts-why" className="font-semibold">{t("posts.reasonsTitle")}</h3>
                  <ul>
                    {c.vacantReasons.map((r) => <li key={r.reason}>{`${r.reason ? word(t, "vacantReason", r.reason) : t("posts.notOnRecord")}: ${r.posts}`}</li>)}
                  </ul>
                </section>
              ) : null}
              <a className="inline-flex min-h-11 items-center gap-1.5 text-sm text-accent-strong underline underline-offset-4" href={`/api/v1/staff/posts/export?${new URLSearchParams({ sheet: "categories", day: c.day, format: "xlsx" })}`}>
                <DownloadSimpleIcon className="size-4" aria-hidden />
                {t("posts.exportCategories")}
              </a>
            </>
          )}
          <p className="text-sm text-fg-muted">{t("posts.byCategoryNotHeld")}</p>
        </CardBody>
      </Card>
    </div>
  );
}
