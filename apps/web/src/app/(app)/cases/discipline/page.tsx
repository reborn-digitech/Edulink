import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GavelIcon } from "@phosphor-icons/react/ssr";
import { caseListQuerySchema, isCollegeKind } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { day, keyed } from "@/components/iqac/parts";
import { disciplineList } from "@/lib/cases/discipline";
import { getLocale, getT } from "@/lib/i18n/server";
import { institutionKindOf } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";

const HERE = "/cases/discipline";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("discipline.title"), robots: { index: false, follow: false } };
}

/** The matters of discipline (24 Dec 2026), by reference and state, with no name: whoever looks over a shoulder learns nothing. */
export default async function DisciplinePage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [t, locale, sp] = await Promise.all([getT(), getLocale(), searchParams]);
  const tt = keyed(t);
  const asked = caseListQuerySchema.safeParse(sp.page ? { page: sp.page } : {});
  const page = asked.success ? asked.data.page : 1;
  const { items, canEnter, more } = await disciplineList(ctx, page);
  const mayOpen = canEnter.length > 0;
  const link = "inline-flex min-h-11 items-center text-sm text-accent-strong underline";
  return (
    <div className="space-y-5">
      <PageHeader
        title={t("discipline.title")}
        description={t(mayOpen ? "discipline.intro" : "discipline.introHead")}
        actions={
          mayOpen ? (
            <Button asChild>
              <Link href={`${HERE}/new`}>{t("discipline.newTitle")}</Link>
            </Button>
          ) : undefined
        }
      />
      <Card>
        <CardHeader title={t("discipline.listTitle")} />
        <CardBody>
          {items.length === 0 ? (
            <EmptyState icon={<GavelIcon weight="duotone" />} title={t("discipline.noneTitle")} description={t(mayOpen ? "discipline.noneBody" : "discipline.noneBodyHead")} />
          ) : (
            <ul className="divide-y divide-border">
              {items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3 text-sm first:pt-0">
                  {/* No fetch ahead: opening a matter is recorded. */}
                  <Link className={link} href={`${HERE}/${i.id}`} prefetch={false}>
                    {t("discipline.open", { reference: i.reference })}
                  </Link>
                  <Badge tone={i.state === "RESOLVED" ? "ok" : "neutral"}>{tt(`discipline.state.${i.state}`)}</Badge>
                  {i.waitsForDecision ? <Badge tone="warn">{t("discipline.waits")}</Badge> : null}
                  <span className="text-fg-muted">{i.closedOn ? t("discipline.closedLine", { date: day(i.closedOn, locale) }) : t("discipline.receivedLine", { date: day(i.receivedOn, locale) })}</span>
                </li>
              ))}
            </ul>
          )}
          {page > 1 || more ? (
            <nav aria-label={t("discipline.listTitle")} className="mt-4 flex flex-wrap justify-between gap-3">
              {page > 1 ? (
                <Link className={link} href={`${HERE}?page=${page - 1}`} rel="prev">
                  {t("discipline.newer")}
                </Link>
              ) : (
                <span />
              )}
              {more ? (
                <Link className={link} href={`${HERE}?page=${page + 1}`} rel="next">
                  {t("discipline.older")}
                </Link>
              ) : null}
            </nav>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
