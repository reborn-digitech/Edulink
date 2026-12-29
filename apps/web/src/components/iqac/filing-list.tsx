import Link from "next/link";
import { SIGNED_FILINGS, type CouncilOverview } from "@edulink/contracts";
import type { listFilings, PointCount } from "@/lib/iqac-filings";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { ActionForm } from "@/components/ui/action-form";
import { dateKeyInZone } from "@/lib/dates";
import { day, keyed } from "@/components/iqac/parts";
import { paperTotalWords } from "@/components/iqac/nba-total";
import { FiledFacts, FiledForm, PointsLink } from "@/components/iqac/filed-facts";
import { submitFilingAction } from "@/app/(app)/iqac/actions";

type CollegeFilings = Awaited<ReturnType<typeof listFilings>>;

/** The filings made so far, or where to make the first. */
export function FilingList({ t, locale, filings, council, points, today, zone, back, signs = false }: { /** The reader is the principal, who signs off or returns a report on the accreditation file. */ signs?: boolean; t: Translate; locale: string; filings: CollegeFilings; council: CouncilOverview; points: Map<string, PointCount>; today: string; /** The college's time zone: a sheet made after midnight in India is of that day. */ zone: string; back: string }) {
  if (filings.items.length === 0) {
    return (
      <EmptyState
        title={t("iqac.noFilings")}
        action={
          filings.canGenerate ? (
            <Button asChild size="sm" variant="secondary">
              <a href="#generate">{t("iqac.generateTitle")}</a>
            </Button>
          ) : undefined
        }
      />
    );
  }
  const named = new Map([...council.nbaDepartments, ...(council.nbaDiplomaDepartments ?? []), ...(council.nbaProgrammes ?? [])].map((d) => [d.id, `${d.code} ${d.name}`]));
  // An engineering report is a programme's; one in the former format is its department's, and is named so once a present format is open here.
  const subject = (f: CollegeFilings["items"][number]) => (f.programmeId ? (named.get(f.programmeId) ?? "") : f.departmentId ? [named.get(f.departmentId) ?? "", ...(council.nbaProgrammes ? [t("nbaReport.former")] : [])].filter(Boolean).join(" · ") : null);
  const card = (f: CollegeFilings["items"][number]) => <FilingCard key={f.id} t={t} locale={locale} filing={f} subject={subject(f)} canGenerate={filings.canGenerate} signs={signs} points={points.get(f.id)} today={today} zone={zone} back={back} />;
  const former = council.nbaProgrammes ? filings.items.filter((f) => f.kind === "NBA_SAR" && !f.programmeId) : [];
  return (
    <div className="space-y-3">
      {filings.items.filter((f) => !former.includes(f)).map(card)}
      {former.length ? (
        <section aria-labelledby="nba-former" className="space-y-3 pt-3" data-testid="filings-former">
          <h2 id="nba-former" className="text-base font-semibold text-fg">{t("nbaReport.former")}</h2>
          <p className="text-sm text-fg-muted">{t("nbaReport.page.formerIntro")}</p>
          {former.map(card)}
        </section>
      ) : null}
    </div>
  );
}

/** One filing: its fingerprint and headline figures, its file, and what may be done with it next. `subject`: what an NBA report is of, null for a filing of the whole college. */
function FilingCard({ t, locale, filing: f, subject, canGenerate, signs, points, today, zone, back }: { t: Translate; locale: string; filing: CollegeFilings["items"][number]; subject: string | null; canGenerate: boolean; signs: boolean; points: PointCount | undefined; today: string; zone: string; back: string }) {
  const tt = keyed(t);
  const total = f.programmeId ? paperTotalWords(t, f.figures) : null;
  return (
    <Card data-testid={`filing-${f.id}`}>
      <CardHeader
        title={[tt("iqac.filingKind." + f.kind), subject ? ` · ${subject}` : "", " · ", f.year, "-", (String((f.year + 1) % 100).padStart(2, "0"))].join("")}
        description={[day(dateKeyInZone(new Date(f.generatedAt), zone), locale), " · ", f.format, " · ", t("iqac.hashLabel"), " ", f.hash.slice(0, 16)].join("")}
        action={<Badge tone={f.status === "FILED" || f.status === "SIGNED_OFF" ? "ok" : f.status === "RETURNED" ? "warn" : "neutral"}>{tt("iqac.filingStatus." + f.status)}</Badge>}
      />
      <CardBody className="space-y-3 text-sm">
        {total ? <p className="font-medium text-fg">{total}</p> : null}
        <p className="text-fg-muted">
          {Object.entries(f.figures)
            .filter(([k]) => f.figureNames?.[k] && (!total || (k !== "totalMarks" && k !== "openItems")))
            .slice(0, 12)
            .map(([k, v]) => `${f.figureNames![k]}: ${v}`)
            .join(" · ")}
        </p>
        {f.principalNote ? <p>{t("iqac.principalNoteLabel", { note: f.principalNote })}</p> : null}
        {f.signedOffAt ? <p>{t("iqac.signedOn", { date: day(dateKeyInZone(new Date(f.signedOffAt), zone), locale) })}</p> : null}
        {/* The council's questions are asked of what it holds; a draft with points already under it leads to them too. */}
        {f.status === "FILED" ? <FiledFacts t={t} locale={locale} filing={f} points={points} /> : points ? <PointsLink t={t} under={{ filingId: f.id }} count={points} /> : null}
        <div className="flex flex-wrap items-end gap-2">
          <Button asChild size="sm" variant="secondary">
            <a href={`/api/v1/iqac/filings/${f.id}/file`}>{t("iqac.download")}</a>
          </Button>
          {f.programmeId ? (
            <Button asChild size="sm" variant="ghost">
              <Link href={`/iqac/documents/nba?year=${f.year}&programmeId=${f.programmeId}`}>{t("nbaReport.page.openReport")}</Link>
            </Button>
          ) : null}
          {canGenerate && SIGNED_FILINGS.includes(f.kind) && (f.status === "DRAFT" || f.status === "RETURNED") ? (
            <ActionForm action={submitFilingAction}>
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="filingId" value={f.id} />
              <Button type="submit" size="sm">
                {t("iqac.submitButton")}
              </Button>
            </ActionForm>
          ) : null}
          {signs && f.status === "AWAITING_SIGNOFF" ? (
            <Button asChild size="sm">
              <Link href="/principal/accreditation">{t("iqac.signOrReturn")}</Link>
            </Button>
          ) : null}
        </div>
        {canGenerate && f.status !== "FILED" && (!SIGNED_FILINGS.includes(f.kind) || f.status === "SIGNED_OFF") ? <FiledForm t={t} filing={f} today={today} back={back} /> : null}
        {canGenerate && f.status === "FILED" ? (
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-accent-strong">{t("iqac.filedChange")}</summary>
            <div className="pt-2">
              <FiledForm t={t} filing={f} today={today} back={back} />
            </div>
          </details>
        ) : null}
      </CardBody>
    </Card>
  );
}
