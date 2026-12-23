import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MEMBER_CONFIRM_OPEN } from "@/lib/committee-confirm";
import { casesPage, type CommitteeGap } from "@/lib/cases/desk";
import { yearlyKinds } from "@/lib/cases/yearly";
import { todayKey } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { requireUser } from "@/lib/tenancy";
import { dayWords, isLate, Notice, say, StateBadge, type Say } from "@/components/cases/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import type { CaseRow } from "@edulink/contracts";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("casePages.title"), robots: { index: false, follow: false } };
}

/**
 * CASES (24 Dec 2026): the cases this person may see, each by its reference, with its state and its next legal day. No name
 * stands here. For the confirmed members of the two committees, whatever their role, for the head, and for the office only
 * where a case stands with it; to anybody else there is no such page.
 */
export default async function CasesPage({ searchParams }: { searchParams: Promise<{ page?: string; aside?: string }> }) {
  const ctx = await requireUser();
  const asked = await searchParams;
  const page = Math.min(1000, Math.max(1, Math.floor(Number(asked.page)) || 1));
  const list = await casesPage(ctx, page);
  if (!list) notFound();
  const [t, locale] = [await getT(), await getLocale()];
  const s = say(t, locale, list.timeZone);
  const figures = (await yearlyKinds(ctx)) !== null;
  const today = todayKey(list.timeZone);
  return (
    <div className="space-y-5">
      <PageHeader
        title={t("casePages.title")}
        description={t("casePages.intro")}
        actions={
          <>
            {/* Confirmed on a committee: its members and the minutes of its meetings, whatever else the menu shows them. */}
            {list.seats.length > 0 ? (
              <Button asChild variant="secondary" size="sm">
                <Link href="/admin/committees">{t("iqac.navCommittees")}</Link>
              </Button>
            ) : null}
            {figures ? (
              <Button asChild variant="secondary" size="sm">
                <Link href="/cases/report">{t("casePapers.yearLink")}</Link>
              </Button>
            ) : null}
            {list.canEnter.length > 0 ? (
              <Button asChild variant="secondary" size="sm">
                <Link href="/cases/new">{t("casePages.enterLink")}</Link>
              </Button>
            ) : null}
          </>
        }
      />
      {asked.aside ? <Notice tone="info">{t("casePages.asideDone")}</Notice> : null}
      {list.gaps.length > 0 ? <Gaps gaps={list.gaps} head={ctx.role === "PRINCIPAL"} s={s} /> : null}
      {list.items.length === 0 ? (
        <EmptyState title={t("casePages.emptyTitle")} description={t("casePages.emptyBody")} />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {list.items.map((row) => (
              <Row key={row.id} row={row} today={today} s={s} />
            ))}
          </ul>
        </Card>
      )}
      {page > 1 || list.more ? (
        <nav aria-label={t("casePages.title")} className="flex flex-wrap justify-between gap-2">
          {page > 1 ? <Link className="inline-flex min-h-11 items-center text-sm text-accent-strong underline" href={page === 2 ? "/cases" : `/cases?page=${page - 1}`}>{t("casePages.newer")}</Link> : <span />}
          {list.more ? <Link className="inline-flex min-h-11 items-center text-sm text-accent-strong underline" href={`/cases?page=${page + 1}`}>{t("casePages.older")}</Link> : null}
        </nav>
      ) : null}
    </div>
  );
}

function Row({ row, today, s }: { row: CaseRow; today: string; s: Say }) {
  const { t } = s;
  return (
    <li className="space-y-1 px-5 py-4 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        {/* Never fetched ahead of the press: drawing a case writes down that it was opened. */}
        <Link href={`/cases/${row.id}`} prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-accent-strong underline tabular-nums">
          {row.reference}
        </Link>
        <Badge tone="outline">{s.word(`casePages.kind.${row.kind}`)}</Badge>
        {row.relief ? null : <StateBadge state={row.state} waits={row.waitsForDecision} s={s} />}
        {row.waitsForYou ? <Badge tone="warn">{t("casePages.waitsForYou")}</Badge> : null}
      </p>
      <p className="text-fg-muted">{[t("casePages.received", { date: s.day(row.receivedOn) }), row.closedOn ? t("casePages.closed", { date: s.day(row.closedOn) }) : null].filter(Boolean).join(" · ")}</p>
      {row.relief ? <p>{t("casePages.reliefRow")}</p> : null}
      {row.waitsForAbout ? <p>{t("casePages.waitsForAbout")}</p> : null}
      {row.next ? <p className={isLate(row.next) ? "font-medium text-danger" : undefined}>{t("casePages.nextLine", { what: s.word(`casePages.day.${row.next.code}`), when: dayWords(row.next, today, s) })}</p> : null}
    </li>
  );
}

/** What the two committees lack, for the office and the principal, each with the way to mend it. */
function Gaps({ gaps, head, s }: { gaps: CommitteeGap[]; head: boolean; s: Say }) {
  const { t } = s;
  const who = head ? "HEAD" : "OFFICE";
  const go = (g: CommitteeGap) => t(g.gap === "EMPTY" && !head ? "casePages.gapName" : g.gap === "TO_CONFIRM" && head && MEMBER_CONFIRM_OPEN ? "casePages.gapConfirm" : "casePages.gapLook");
  return (
    <Card>
      <CardHeader title={t("casePages.gapsTitle")} />
      <CardBody>
        <ul className="divide-y divide-border text-sm">
          {gaps.map((g) => (
            <li key={`${g.kind}:${g.gap}`} className="space-y-1 py-2">
              <p className="font-medium">{s.word(`iqac.committeeKind.${g.kind}`)}</p>
              <p className="text-fg-muted">
                {[...(g.emptied && g.gap === "EMPTY" ? [] : [s.word(g.gap === "EMPTY" || g.gap === "TO_CONFIRM" ? `casePages.gap.${g.gap}_${who}` : `casePages.gap.${g.gap}`)]), ...(g.emptied ? [t(`casePages.gap.EMPTIED_${who}`)] : []), ...((g.gap === "EMPTY" || g.gap === "TO_CONFIRM") && !MEMBER_CONFIRM_OPEN ? [t("iqac.confirmNotOpen")] : [])].join(" ")}
              </p>
              <Link href="/admin/committees" className="inline-flex min-h-11 items-center text-accent-strong underline">
                {go(g)}
              </Link>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
