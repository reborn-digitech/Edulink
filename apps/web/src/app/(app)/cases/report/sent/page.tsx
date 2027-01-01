import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { COMMITTEE_REPORT_KINDS, committeeReportsQuerySchema, type CommitteeReportView } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { BESIDE_BOX, BESIDE_BUTTON } from "@/components/ui/field-class";
import { FileField } from "@/components/ui/file-field";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { Hidden } from "@/components/college-office/parts";
import { Folded, Notice } from "@/components/cases/parts";
import { yearlyKinds } from "@/lib/cases/yearly";
import { committeeReports, figureWord, nextFrom } from "@/lib/committee-reports";
import { formatDateKey, todayKey } from "@/lib/dates";
import { LOCALES } from "@/lib/i18n/locales";
import { getLocale, getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { RuleRefusal } from "@/lib/rule-refusal";
import { schoolZone } from "@/lib/school-zone";
import { requireUser } from "@/lib/tenancy";
import { committeeReportAction, removeCommitteeReportAction } from "../actions";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("committeeReports.title"), robots: { index: false, follow: false } };
}

/** THE REPORTS THE TWO COMMITTEES SEND OUT (29 December 2026): the counts of a week, a month or a year to send, and the college's own record of the day each went and to whom. lib/committee-reports.ts decides who reads them; to anybody else there is no such page. */
export default async function CommitteeReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireUser();
  const may = await yearlyKinds(ctx);
  if (!may) notFound();
  const [t, locale, zone, sp] = [await getT(), await getLocale(), await schoolZone(may.schoolId), await searchParams];
  const today = todayKey(zone);
  const query = committeeReportsQuerySchema.safeParse({ ...(sp.kind ? { kind: sp.kind } : {}), ...(sp.from ? { from: sp.from } : {}) });
  const asked = query.success ? { kind: query.data.kind, from: query.data.from } : {};
  // A day still to come shows the list with the reason, not an error page.
  const { r, refused } = await committeeReports(ctx, asked).then(
    (r) => ({ r, refused: null }),
    async (error: unknown) => {
      if (error instanceof RuleRefusal) return { r: await committeeReports(ctx), refused: t(error.key, error.vars) };
      if ((error as { code?: string } | null)?.code === "NOT_FOUND") notFound();
      throw error;
    },
  );
  const kinds = COMMITTEE_REPORT_KINDS.filter((k) => r.kinds.includes(k));
  const kind = asked.kind && kinds.includes(asked.kind) ? asked.kind : kinds[0]!;
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const word = (path: string) => t(path as TranslationKey);
  const span = (x: { periodFrom: string; periodTo: string }) => t("committeeReports.fromTo", { from: day(x.periodFrom), to: day(x.periodTo) });
  const next = nextFrom(r.items, kind);
  const counts = (of: CommitteeReportView["figures"]) => (
    <dl className="divide-y divide-border">
      {of.map((f) => (
        <div key={f.code} className="flex items-baseline justify-between gap-4 py-2">
          <dt>{figureWord(t, f.code)}</dt>
          <dd className="font-semibold tabular-nums">{f.n}</dd>
        </div>
      ))}
    </dl>
  );
  const sentFields = (was?: CommitteeReportView) => (
    <>
      <DateField name="sentOn" required label={t("committeeReports.sentOn")} defaultValue={was?.sentOn ?? today} />
      <TextField name="sentTo" required minLength={2} maxLength={200} label={t("committeeReports.sentTo")} hint={t("committeeReports.sentToHint")} defaultValue={was?.sentTo} />
      <FileField name="file" accept="application/pdf,image/*" label={t("committeeReports.paper")} hint={t(was?.hasPaper ? "committeeReports.paperReplace" : "committeeReports.paperHint")} />
      {was?.hasPaper ? (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="dropPaper" className="size-5 accent-[var(--accent)]" />
          {t("committeeReports.dropPaper")}
        </label>
      ) : null}
    </>
  );
  return (
    <div className="space-y-5">
      <PageHeader
        title={t("committeeReports.title")}
        description={t("committeeReports.intro")}
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link href="/cases/report">{t("casePapers.yearLink")}</Link>
          </Button>
        }
      />
      <Card>
        <CardHeader title={t("committeeReports.drawTitle")} description={t("committeeReports.drawBody")} />
        <CardBody className="space-y-4 text-sm">
          {refused ? <Notice>{refused}</Notice> : null}
          <form method="get" className="flex flex-wrap items-start gap-3">
            <SelectField name="kind" label={t("committeeReports.kind")} defaultValue={kind} className="basis-full sm:basis-64">
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {word(`committeeReports.kinds.${k}`)}
                </option>
              ))}
            </SelectField>
            <DateField name="from" required label={t("committeeReports.from")} hint={next && next <= today && kind.startsWith("RAGGING") ? t("committeeReports.next", { date: day(next) }) : t("committeeReports.fromHint")} defaultValue={asked.from ?? (next && next <= today ? next : undefined)} className={BESIDE_BUTTON} />
            <Button type="submit" variant="secondary" className={BESIDE_BOX}>
              {t("committeeReports.count")}
            </Button>
          </form>
          {r.draft ? (
            <div className="space-y-4 border-t border-border pt-4" data-testid="report-draft">
              <h3 className="font-medium">{[word(`committeeReports.kinds.${r.draft.kind}`), span(r.draft)].join(" · ")}</h3>
              <p className="text-fg-muted">{[t("casePapers.yearAsOf"), day(r.draft.asOf)].join(": ")}</p>
              {counts(r.draft.figures)}
              <p className="text-fg-muted">{t(r.draft.kind === "ICC_YEARLY" ? "committeeReports.noteIcc" : "committeeReports.noteRagging")}</p>
              <p className="text-fg-muted">{t("casePapers.yearNamed")}</p>
              <p className="flex flex-wrap items-center gap-x-4">
                <span>{t("committeeReports.print")}</span>
                {LOCALES.map((l) => (
                  <a key={l.code} href={`/api/v1/committees/reports?kind=${r.draft!.kind}&from=${r.draft!.periodFrom}&as=pdf&language=${l.code}`} target="_blank" rel="noopener" lang={l.code} aria-label={t("casePapers.open", { paper: t("committeeReports.print"), language: l.native })} className="inline-flex min-h-11 items-center text-accent-strong underline">
                    {l.native}
                  </a>
                ))}
              </p>
              {r.draft.sent ? (
                <Notice tone="info">{t("committeeReports.sentAlready")}</Notice>
              ) : (
                <ActionForm action={committeeReportAction} className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
                  <Hidden fields={{ kind: r.draft.kind, periodFrom: r.draft.periodFrom }} />
                  {sentFields()}
                  <div className="sm:col-span-2">
                    <Button type="submit">{t("committeeReports.record")}</Button>
                  </div>
                </ActionForm>
              )}
            </div>
          ) : null}
        </CardBody>
      </Card>
      <h2 className="text-lg font-semibold">{t("committeeReports.listTitle")}</h2>
      {r.items.length === 0 ? <EmptyState title={t("committeeReports.none")} description={t("committeeReports.noneBody")} /> : null}
      {r.total > r.items.length ? <p className="text-sm text-fg-muted">{t("committeeReports.shown", { shown: r.items.length, total: r.total })}</p> : null}
      {r.items.map((x) => (
        <Card key={x.id}>
          <CardHeader title={word(`committeeReports.kinds.${x.kind}`)} description={[span(x), t("committeeReports.sentLine", { date: day(x.sentOn), to: x.sentTo }), t("committeeReports.byLine", { name: x.byName })].join(" · ")} />
          <CardBody className="space-y-3 text-sm">
            {x.hasPaper ? (
              <a href={`/api/v1/committees/reports/${x.id}/file`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-accent-strong underline">
                {t("committeeReports.openPaper")}
              </a>
            ) : null}
            <Folded title={t("committeeReports.countsSent")}>{counts(x.figures)}</Folded>
            <Folded title={t("committeeReports.correct")} intro={t("committeeReports.correctBody")}>
              <ActionForm action={committeeReportAction} className="grid gap-3 sm:grid-cols-2">
                <Hidden fields={{ kind: x.kind, periodFrom: x.periodFrom, seen: x.version }} />
                {sentFields(x)}
                <div className="sm:col-span-2">
                  <Button type="submit" size="sm">
                    {t("committeeReports.saveCorrection")}
                  </Button>
                </div>
              </ActionForm>
              <ActionForm action={removeCommitteeReportAction}>
                <Hidden fields={{ id: x.id }} />
                <ConfirmSubmit size="sm" variant="ghost" confirm={t("committeeReports.removeAsk")}>
                  {t("committeeReports.remove")}
                </ConfirmSubmit>
              </ActionForm>
            </Folded>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}
