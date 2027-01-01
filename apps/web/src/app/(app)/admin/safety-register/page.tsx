import type { Metadata } from "next";
import Link from "next/link";
import type { Route } from "next";
import { safetyRegisterQuerySchema, SAFETY_EVENTS_A_PAGE } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { SelectField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { Table } from "@/components/college-office/parts";
import { kindWord, NotHere, safetyKeeper, SAFETY_PAGE, StateBadge } from "@/components/safety-register/parts";
import { getT } from "@/lib/i18n/server";
import { sessionLabel } from "@/lib/approvals";
import { safetyRegister } from "@/lib/safety-register";
import { momentFormatter } from "@/lib/school-zone";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("safetyRegister.title"), robots: { index: false, follow: false } };
}

/** THE SAFETY REGISTER (29 December 2026): the office's and the principal's in full, a warden's what is of a hostel. lib/safety-register.ts reads it. */
export default async function SafetyRegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { ctx, t, locale, shut, warden } = await safetyKeeper();
  if (shut) return shut;
  const sp = await searchParams;
  const asked = safetyRegisterQuerySchema.safeParse(Object.fromEntries(["year", "kind", "open", "page"].flatMap((k) => (sp[k] ? [[k, sp[k]]] : []))));
  const q = asked.success ? asked.data : {};
  const [r, when] = await Promise.all([safetyRegister(ctx, q), momentFormatter(ctx.schoolId)]);
  const to = (page: number) => `${SAFETY_PAGE}?${new URLSearchParams({ year: String(r.year), ...(q.kind ? { kind: q.kind } : {}), ...(q.open ? { open: "1" } : {}), page: String(page) })}` as Route;
  return (
    <div className="space-y-6">
      <PageHeader
        title={t("safetyRegister.title")}
        description={t("safetyRegister.intro")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/admin/safety-register/new">{t("safetyRegister.writeEvent")}</Link>
            </Button>
            {r.hostels.length > 0 ? (
              <Button asChild variant="secondary">
                <Link href="/admin/safety-register/new?check=1">{t("safetyRegister.writeCheck")}</Link>
              </Button>
            ) : null}
          </div>
        }
      />
      <NotHere t={t} role={ctx.role} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t("safetyRegister.statDrills")} value={r.summary.drills} />
        <StatTile label={t("safetyRegister.statTrainings")} value={r.summary.trainings} />
        <StatTile label={t("safetyRegister.statRisk")} value={r.summary.riskAssessments} />
        <StatTile label={t("safetyRegister.statOpen")} value={r.summary.open} tone={r.summary.open ? "warn" : "ok"} />
      </div>
      <p className="text-sm text-fg-muted">{[t("safetyRegister.counts"), ...(warden ? [t("safetyRegister.countsWarden")] : [])].join(" ")}</p>
      <Card>
        <CardHeader title={t("safetyRegister.listTitle")} description={t("safetyRegister.listCount", { total: r.total })} />
        <CardBody className="space-y-4">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <SelectField name="year" label={t("safetyRegister.filterYear")} defaultValue={String(r.year)} className="basis-40">
              {r.years.map((y) => (
                <option key={y} value={y}>
                  {sessionLabel(y)}
                </option>
              ))}
            </SelectField>
            <SelectField name="kind" label={t("safetyRegister.filterKind")} defaultValue={q.kind ?? ""} className="basis-56">
              <option value="">{t("safetyRegister.allKinds")}</option>
              {r.kinds.map((k) => (
                <option key={k} value={k}>
                  {kindWord(t, k)}
                </option>
              ))}
            </SelectField>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" name="open" value="1" defaultChecked={q.open === "1"} className="size-5 accent-[var(--accent)]" />
              {t("safetyRegister.filterOpen")}
            </label>
            <Button type="submit" variant="secondary">
              {t("safetyRegister.show")}
            </Button>
          </form>
          {r.items.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("safetyRegister.none")} description={t("safetyRegister.noneBody")} />
          ) : (
            <Table head={[t("safetyRegister.colWhen"), t("safetyRegister.colKind"), t("safetyRegister.colPlace"), t("safetyRegister.colWhat"), t("safetyRegister.colState")]} testId="safety-register">
              {r.items.map((e) => (
                <tr key={e.id}>
                  <td className="py-2 pr-3">
                    <Link href={`${SAFETY_PAGE}/${e.id}` as Route} className="inline-flex min-h-11 items-center text-accent-strong underline">
                      {when(e.at)}
                    </Link>
                  </td>
                  <td className="py-2 pr-3">{kindWord(t, e.kind)}</td>
                  <td className="py-2 pr-3">{[...new Set([e.hostelName, e.place])].filter(Boolean).join(" · ")}</td>
                  <td className="max-w-md break-words py-2 pr-3">{e.what.length > 160 ? `${e.what.slice(0, 160)}…` : e.what}</td>
                  <td className="py-2 pr-3">
                    <StateBadge e={e} t={t} locale={locale} />
                  </td>
                </tr>
              ))}
            </Table>
          )}
          <nav className="flex flex-wrap gap-3">
            {r.page > 1 ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={to(r.page - 1)}>{t("safetyRegister.newer")}</Link>
              </Button>
            ) : null}
            {r.page * SAFETY_EVENTS_A_PAGE < r.total ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={to(r.page + 1)}>{t("safetyRegister.older")}</Link>
              </Button>
            ) : null}
          </nav>
        </CardBody>
      </Card>
    </div>
  );
}
