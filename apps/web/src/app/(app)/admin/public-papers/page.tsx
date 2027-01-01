import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FilePdfIcon, ListChecksIcon } from "@phosphor-icons/react/ssr";
import { PUBLIC_PAPER_FIRST_YEAR, PUBLIC_PAPER_HEADINGS, type PublicShelfDesk, type ShelfPaper } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SelectField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { sessionLabel } from "@/lib/approvals";
import type { Translate } from "@/lib/i18n/dictionary";
import { getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { shelfDesk } from "@/lib/public-papers";
import { requireRole } from "@/lib/tenancy";
import { correctPaperAction, putUpPaperAction, standPaperAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("publicPapers.title"), robots: { index: false, follow: false } };
}

const LINK = "break-all text-accent-strong underline underline-offset-4";

/** THE PAPERS THE COLLEGE KEEPS OPEN TO ANYBODY (29 December 2026): what is asked for and empty, the form, and each paper with its address. */
export default async function PublicPapersPage() {
  const ctx = await requireRole("ADMIN", "PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [t, desk] = await Promise.all([getT(), shelfDesk(ctx)]);
  return (
    <div className="space-y-5">
      <PageHeader title={t("publicPapers.title")} description={t("publicPapers.intro")} />
      <Empties t={t} desk={desk} />
      <Card>
        <CardHeader title={t("publicPapers.putUpTitle")} description={t("publicPapers.putUpIntro")} />
        <CardBody>
          <ActionForm action={putUpPaperAction} className="grid items-start gap-3 sm:grid-cols-2">
            <Words t={t} thisYear={desk.thisYear} />
            <FileField name="file" required accept="application/pdf" label={t("publicPapers.fieldFile")} hint={t("publicPapers.fieldFileHint")} className="sm:col-span-2" />
            <div className="sm:col-span-2">
              <Button type="submit">{t("publicPapers.putUp")}</Button>
            </div>
          </ActionForm>
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<FilePdfIcon weight="duotone" className="size-5" />} title={t("publicPapers.listTitle")} />
        <CardBody className="space-y-4 text-sm">
          {desk.papers.length === 0 ? (
            <EmptyState icon={<FilePdfIcon weight="duotone" className="size-8" />} title={t("publicPapers.noneTitle")} description={t("publicPapers.noneBody")} />
          ) : (
            <>
              <p>
                {t("publicPapers.pageAddress")}{" "}
                <Link className={LINK} href={desk.address}>
                  {desk.address}
                </Link>
              </p>
              {PUBLIC_PAPER_HEADINGS.filter((h) => desk.papers.some((p) => p.heading === h)).map((h) => (
                <section key={h} className="space-y-1">
                  <h3 className="font-semibold text-fg">{t(`publicPapers.heading.${h}`)}</h3>
                  <ul className="divide-y divide-border">
                    {desk.papers.filter((p) => p.heading === h).map((p) => (
                      <PaperRow key={p.id} t={t} p={p} thisYear={desk.thisYear} />
                    ))}
                  </ul>
                </section>
              ))}
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

function Empties({ t, desk }: { t: Translate; desk: PublicShelfDesk }) {
  return (
    <Card>
      <CardHeader icon={<ListChecksIcon weight="duotone" className="size-5" />} title={t("publicPapers.emptyTitle")} description={t("publicPapers.emptyIntro")} />
      <CardBody className="space-y-3 text-sm">
        {desk.empty.length === 0 ? <p>{t("publicPapers.emptyDone")}</p> : null}
        {(["NAAC", "NIRF", "UGC"] as const)
          .map((by) => ({ by, rows: desk.empty.filter((e) => e.by === by) }))
          .filter((g) => g.rows.length > 0)
          .map(({ by, rows }) => (
            <div key={by} data-testid={`empty-${by}`}>
              <h3 className="font-semibold text-fg">{t(`publicPapers.askedBy.${by}`)}</h3>
              <ul className="list-disc pl-5">
                {rows.map((e) => (
                  <li key={e.heading}>
                    {t(`publicPapers.heading.${e.heading}`)}
                    {e.years ? `: ${e.years.map(sessionLabel).join(", ")}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        {desk.graded ? null : <p className="text-fg-muted">{t("publicPapers.emptyNoGrade")}</p>}
      </CardBody>
    </Card>
  );
}

function PaperRow({ t, p, thisYear }: { t: Translate; p: ShelfPaper; thisYear: number }) {
  const up = p.takenDownAt === null;
  return (
    <li className="space-y-1 py-3" data-testid={`paper-${p.id}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{p.title}</span>
        <span className="text-fg-muted">{sessionLabel(p.year)}</span>
        <Badge tone={up ? "ok" : "neutral"}>{t(up ? "publicPapers.up" : "publicPapers.down")}</Badge>
      </div>
      {up ? (
        <a className={LINK} href={p.address}>
          {p.address}
        </a>
      ) : (
        <p className="text-fg-muted">{t("publicPapers.downNote")}</p>
      )}
      <div className="flex flex-wrap items-start gap-3">
        <ActionForm action={standPaperAction}>
          <input type="hidden" name="paperId" value={p.id} />
          <input type="hidden" name="to" value={up ? "down" : "up"} />
          <Button type="submit" size="sm" variant="secondary" aria-label={`${t(up ? "publicPapers.takeDown" : "publicPapers.putBack")}: ${p.title}`}>
            {t(up ? "publicPapers.takeDown" : "publicPapers.putBack")}
          </Button>
        </ActionForm>
        <details className="min-w-0 flex-1">
          <summary className="min-h-11 cursor-pointer py-2.5 text-accent-strong">{t("publicPapers.correct")}</summary>
          <ActionForm key={p.updatedAt} action={correctPaperAction} className="grid items-start gap-3 pt-2 sm:grid-cols-2">
            <input type="hidden" name="paperId" value={p.id} />
            <input type="hidden" name="seen" value={p.updatedAt} />
            <Words t={t} thisYear={thisYear} p={p} />
            <div className="sm:col-span-2">
              <Button type="submit" size="sm" variant="secondary">
                {t("common.save")}
              </Button>
            </div>
          </ActionForm>
        </details>
      </div>
    </li>
  );
}

function Words({ t, thisYear, p }: { t: Translate; thisYear: number; p?: ShelfPaper }) {
  return (
    <>
      <SelectField name="heading" label={t("publicPapers.fieldHeading")} defaultValue={p?.heading ?? "SSR"}>
        {PUBLIC_PAPER_HEADINGS.map((h) => (
          <option key={h} value={h}>
            {t(`publicPapers.heading.${h}`)}
          </option>
        ))}
      </SelectField>
      <SelectField name="year" label={t("publicPapers.fieldYear")} hint={t("publicPapers.fieldYearHint")} defaultValue={String(p?.year ?? thisYear)}>
        {Array.from({ length: thisYear - PUBLIC_PAPER_FIRST_YEAR + 1 }, (_, i) => thisYear - i).map((y) => (
          <option key={y} value={y}>
            {sessionLabel(y)}
          </option>
        ))}
      </SelectField>
      <TextField name="title" required minLength={3} maxLength={160} label={t("publicPapers.fieldTitle")} hint={t("publicPapers.fieldTitleHint")} defaultValue={p?.title ?? ""} className="sm:col-span-2" />
    </>
  );
}
