import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShieldCheckIcon } from "@phosphor-icons/react/ssr";
import { UNDERTAKING_HOW, UNDERTAKING_LIVES, UNDERTAKINGS_A_PAGE, undertakingsQuerySchema, type UndertakingRow, type Undertakings } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { BESIDE_BOX, BESIDE_BUTTON } from "@/components/ui/field-class";
import { PageHeader } from "@/components/ui/page-header";
import { Pager } from "@/components/ui/pager";
import { EmptyState } from "@/components/ui/states";
import { UndertakingLines } from "@/components/undertakings/state";
import { TickAll } from "@/components/undertakings/tick-all";
import { sessionLabel } from "@/lib/approvals";
import { formatDateKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { undertakings } from "@/lib/ragging-undertakings";
import { requireRole } from "@/lib/tenancy";
import { markPapersAction, remindAction, saveUndertakingAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("undertakings.title"), robots: { index: false, follow: false } };
}

const PAGE = "/admin/undertakings";
const PAPERS = "papers-together";
const LINK = "text-accent-strong underline underline-offset-4";

/** WHO HAS GIVEN THE YEAR'S ANTI-RAGGING UNDERTAKINGS AND WHO HAS NOT (29 December 2026): by course, then student by student. The office records, the principal reads. */
export default async function UndertakingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const raw = await searchParams;
  // An address typed by hand is read part by part: one that does not hold is left out.
  const asked = Object.fromEntries((["year", "course", "show", "q", "page"] as const).flatMap((k) => {
    const one = undertakingsQuerySchema.safeParse({ [k]: raw[k] || undefined });
    return one.success && one.data[k] !== undefined ? [[k, one.data[k]]] : [];
  })) as ReturnType<typeof undertakingsQuerySchema.parse>;
  const [t, locale, u] = await Promise.all([getT(), getLocale(), undertakings(ctx, asked)]);
  const kept = Object.fromEntries((["year", "course", "show", "q"] as const).flatMap((k) => (asked[k] ? [[k, String(asked[k])]] : [])));
  const from = u.total ? (u.page - 1) * UNDERTAKINGS_A_PAGE + 1 : 0;
  const to = Math.min(u.page * UNDERTAKINGS_A_PAGE, u.total);
  const all = asked.show === "ALL";
  return (
    <div className="space-y-5">
      <PageHeader title={t("undertakings.title")} description={t("undertakings.intro")} />
      <Courses t={t} locale={locale} u={u} />
      <Card>
        <CardHeader title={t(all ? "undertakings.listAll" : "undertakings.listMissing", { year: sessionLabel(u.year) })} />
        <CardBody className="space-y-4">
          <DataToolbar
            label={t("undertakings.search")}
            search={{ value: asked.q ?? "", placeholder: t("undertakings.searchShort"), label: t("undertakings.search") }}
            facets={[
              { key: "year", label: t("undertakings.fieldYear"), as: "select", value: asked.year ? String(asked.year) : "", options: [{ value: "", label: t("undertakings.thisYear", { year: sessionLabel(u.thisYear) }) }, ...u.years.filter((y) => y !== u.thisYear).map((y) => ({ value: String(y), label: sessionLabel(y) }))] },
              { key: "course", label: t("undertakings.fieldCourse"), as: "select", value: asked.course ?? "", options: [{ value: "", label: t("undertakings.anyCourse") }, ...u.courses.map((c) => ({ value: c.course?.id ?? "NONE", label: c.course?.name ?? t("undertakings.noCourse") }))] },
              { key: "show", label: t("undertakings.fieldShow"), as: "select", value: all ? "ALL" : "", options: [{ value: "", label: t("undertakings.showMissing") }, { value: "ALL", label: t("undertakings.showAll") }] },
            ]}
            labels={{ clearAll: t("common.clearAll"), clearSearch: t("common.clearSearch"), activeFilters: t("common.activeFilters") }}
            resultCount={u.total}
          />
          {u.items.length === 0 ? (
            <EmptyState icon={<ShieldCheckIcon weight="duotone" className="size-8" />} title={t(u.courses.length === 0 ? "undertakings.nobodyTitle" : "undertakings.noneTitle")} description={t(u.courses.length === 0 ? "undertakings.nobodyBody" : "undertakings.noneBody")} />
          ) : (
            <>
              {u.canWrite ? (
                <ActionForm id={PAPERS} action={markPapersAction} className="flex flex-wrap items-start gap-3 rounded-[var(--radius-md)] border border-border p-3">
                  <input type="hidden" name="year" value={u.year} />
                  <p className="basis-full text-sm text-fg-muted">{t("undertakings.papersIntro")}</p>
                  <DateField name="on" required label={t("undertakings.papersDay")} className={BESIDE_BUTTON} />
                  <div className={`flex flex-wrap items-center gap-3 ${BESIDE_BOX}`}>
                    <TickAll form={PAPERS} name="student" label={t("undertakings.tickAll")} />
                    <Button type="submit" size="sm">{t("undertakings.papersSave")}</Button>
                  </div>
                </ActionForm>
              ) : null}
              <ul id="list" className="scroll-mt-24 divide-y divide-border">
                {u.items.map((r) => (
                  <Student key={r.studentMembershipId} t={t} locale={locale} r={r} canWrite={u.canWrite} />
                ))}
              </ul>
              <Pager page={u.page} pages={u.pages} from={from} to={to} total={u.total} hrefFor={(page) => `${PAGE}?${new URLSearchParams({ ...kept, page: String(page) })}#list`} labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from, to, total: u.total }), pageOf: t("people.pageOf", { page: u.page, pages: u.pages }) }} />
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function Courses({ t, locale, u }: { t: Translate; locale: string; u: Undertakings }) {
  if (u.courses.length === 0) return null;
  return (
    <Card>
      <CardHeader icon={<ShieldCheckIcon weight="duotone" className="size-5" />} title={t("undertakings.byCourse", { year: sessionLabel(u.year) })} description={t("undertakings.byCourseBody")} />
      <CardBody>
        <ul className="divide-y divide-border text-sm">
          {u.courses.map((c) => {
            const key = c.course?.id ?? "NONE";
            return (
              <li key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2" data-testid={`course-${key}`}>
                <div>
                  <Link className={LINK} href={`${PAGE}?${new URLSearchParams({ ...(u.year === u.thisYear ? {} : { year: String(u.year) }), course: key })}`}>
                    {c.course?.name ?? t("undertakings.noCourse")}
                  </Link>
                  <p className={c.missing ? "text-warn" : "text-fg-muted"}>{t("undertakings.missingOf", { missing: c.missing, students: c.students })}</p>
                  {c.remindedOn ? <p className="text-fg-muted">{t("undertakings.remindedOn", { date: formatDateKey(c.remindedOn, { dateStyle: "medium" }, locale) })}</p> : null}
                </div>
                {c.canRemind ? (
                  <ActionForm action={remindAction}>
                    <input type="hidden" name="course" value={key} />
                    <Button type="submit" size="sm" variant="secondary" aria-label={`${t("undertakings.remind")}: ${c.course?.name ?? t("undertakings.noCourse")}`}>
                      {t("undertakings.remind")}
                    </Button>
                  </ActionForm>
                ) : null}
              </li>
            );
          })}
        </ul>
      </CardBody>
    </Card>
  );
}

function Student({ t, locale, r, canWrite }: { t: Translate; locale: string; r: UndertakingRow; canWrite: boolean }) {
  // Papers collected together fill in the student's and the parent's: nothing to tick where both stand.
  const tick = canWrite && !r.left && (r.missing.includes("STUDENT") || r.missing.includes("PARENT"));
  return (
    <li className="space-y-2 py-3" data-testid={`undertaking-${r.studentMembershipId}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {tick ? (
          <label className="inline-flex min-h-11 items-center gap-3 font-medium">
            <input type="checkbox" name="student" value={r.studentMembershipId} form={PAPERS} className="size-5 shrink-0 accent-[var(--accent)]" />
            {r.name}
          </label>
        ) : (
          <span className="font-medium">{r.name}</span>
        )}
        <span className="text-sm text-fg-muted">{[r.studentCode, r.course?.name ?? t("undertakings.noCourse"), r.yearOfStudy ? t("undertakings.yearOfStudy", { n: r.yearOfStudy }) : null].filter(Boolean).join(" · ")}</span>
        {r.left ? <Badge tone="neutral">{t("undertakings.left")}</Badge> : r.awaitsResults ? <Badge tone="neutral">{t("undertakings.notAsked")}</Badge> : <Badge tone={r.missing.length ? "warn" : "ok"}>{t(r.missing.length ? "undertakings.incomplete" : "undertakings.complete")}</Badge>}
      </div>
      <UndertakingLines t={t} locale={locale} u={r} />
      {r.fromAdmission ? <p className="text-xs text-fg-muted">{t("undertakings.fromAdmission")}</p> : null}
      {canWrite && !(r.left && r.seen === "none") ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-2.5 text-sm text-accent-strong">{t("undertakings.record")}</summary>
          <ActionForm key={r.seen} action={saveUndertakingAction} className="grid items-start gap-3 pt-2 sm:grid-cols-2">
            <input type="hidden" name="student" value={r.studentMembershipId} />
            <input type="hidden" name="year" value={r.year} />
            <input type="hidden" name="seen" value={r.seen} />
            <DateField name="studentOn" label={t("undertakings.fieldStudent")} defaultValue={r.studentOn ?? ""} />
            <DateField name="parentOn" label={t("undertakings.fieldParent")} defaultValue={r.parentOn ?? ""} />
            <SelectField name="how" label={t("undertakings.fieldHow")} defaultValue={r.how ?? ""}>
              <option value="">{t("undertakings.notSaid")}</option>
              {UNDERTAKING_HOW.map((h) => (
                <option key={h} value={h}>
                  {t(`undertakings.how.${h}`)}
                </option>
              ))}
            </SelectField>
            <TextField name="portalRef" label={t("undertakings.fieldRef")} hint={t("undertakings.fieldRefHint")} maxLength={60} defaultValue={r.portalRef ?? ""} />
            {r.fromHostel ? (
              <p className="text-sm text-fg-muted">{t("undertakings.livesByRegister")}</p>
            ) : (
              <SelectField name="livesWhere" label={t("undertakings.fieldLives")} defaultValue={r.livesWhere ?? ""}>
                <option value="">{t("undertakings.notSaid")}</option>
                {UNDERTAKING_LIVES.map((l) => (
                  <option key={l} value={l}>
                    {t(`undertakings.lives.${l}`)}
                  </option>
                ))}
              </SelectField>
            )}
            <DateField name="lodgingOn" label={t("undertakings.fieldLodging")} hint={t("undertakings.fieldLodgingHint")} defaultValue={r.lodgingOn ?? ""} />
            <div className="sm:col-span-2">
              <Button type="submit" size="sm" variant="secondary">
                {t("common.save")}
              </Button>
            </div>
          </ActionForm>
        </details>
      ) : null}
    </li>
  );
}
