import type { CaseDetail } from "@edulink/contracts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { paperHref, papersOf } from "@/lib/cases/paper-list";
import { dateKeyInZone, formatDateKey } from "@/lib/dates";
import { LOCALES, type Locale } from "@/lib/i18n/locales";
import type { Translate } from "@/lib/i18n/dictionary";

/**
 * The papers of a case that can be printed now, each in the three languages (24 Dec 2026). Plain links that open the paper
 * itself: nothing is fetched ahead or drawn small, as every request to a paper is written down as an opening.
 */
export function CasePapers({ c, timeZone, t, locale }: { c: CaseDetail; timeZone: string; t: Translate; locale: Locale }) {
  if (c.policeAlone) return null;
  const papers = papersOf(c);
  const nameOf = new Map(c.people.map((p) => [p.id, p.hasAccount ? p.name : `${p.name}, ${t("casePages.noAccount")}`]));
  const day = (iso: string | null | undefined) => (iso ? formatDateKey(dateKeyInZone(new Date(iso), timeZone), { day: "numeric", month: "short", year: "numeric" }, locale) : null);
  return (
    <Card>
      <CardHeader title={t("casePapers.cardTitle")} description={t("casePapers.cardIntro")} />
      <CardBody className="text-sm">
        {papers.length === 0 ? <p className="text-fg-muted">{t("casePapers.none")}</p> : null}
        <ul className="divide-y divide-border">
          {papers.map((p) => {
            const title = t(p.paper === "COPY" && c.kind === "RAGGING" ? "casePapers.toldPaper" : `casePapers.paper.${p.paper}`);
            const more = [p.to && p.paper !== "REPORT_COVER" ? t("casePapers.forName", { name: nameOf.get(p.to) ?? "" }) : null, day(p.about ? (c.steps.find((s) => s.id === p.about)?.at ?? c.orders.find((o) => o.id === p.about)?.decidedAt) : null)].filter(Boolean).join(" · ");
            return (
              <li key={[p.paper, p.about, p.to].join(":")} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <span className="min-w-0 break-words">
                  <span className="font-medium">{title}</span>
                  {more ? <span className="block text-fg-muted">{more}</span> : null}
                </span>
                <span className="flex flex-wrap gap-x-4">
                  {LOCALES.map((l) => (
                    <a key={l.code} href={paperHref(c.id, p, l.code)} target="_blank" rel="noopener" lang={l.code} aria-label={t("casePapers.open", { paper: [title, more].filter(Boolean).join(", "), language: l.native })} className="inline-flex min-h-11 items-center text-accent-strong underline">
                      {l.native}
                    </a>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      </CardBody>
    </Card>
  );
}
