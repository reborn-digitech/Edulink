import Link from "next/link";
import { InfoIcon } from "@phosphor-icons/react/ssr";
import type { BenchmarkStatus, InsightCta, NaacInsights } from "@edulink/contracts";
import { BenchmarkLabel } from "./benchmark-status";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Translate } from "@/lib/i18n/dictionary";
import { recomputeAction } from "@/app/(app)/iqac/actions";
import { ActionForm } from "@/components/ui/action-form";

/** What the insight sections share (insights.tsx says what they are): the step, its call to action, what was done last, and the sentence each ends with. */

export type Who = string | null | undefined;

export function InsightsNotAScore({ t, benchmarks }: { t: Translate; benchmarks?: BenchmarkStatus | null }) {
  return (
    <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-border bg-surface-muted px-3 py-2 text-sm text-fg-muted" data-testid="insights-not-a-score">
      <InfoIcon weight="duotone" className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p>{t("insights.notAScore")}</p>
        {/* G4-15: a NAAC or NIRF figure is "provisional" until the coordinator signs the benchmark list. */}
        <BenchmarkLabel t={t} status={benchmarks} />
      </div>
    </div>
  );
}

/** A call to action: a link for a reader who makes the change there, else the page and who does it. */
export function CtaLink({ t, cta, role }: { t: Translate; cta: InsightCta; role: Who }) {
  if (role && (cta.roles as string[]).includes(role)) {
    return (
      // A label such as "Programmes, courses and mentoring — College office" is wider than a 390 px screen: the
      // button wraps instead of the kit's single line, which scrolled /iqac sideways by 35 px (A3-states-4).
      <Button asChild size="sm" variant="secondary" className="h-auto max-w-full whitespace-normal py-2 text-left">
        <Link href={cta.href} data-testid={`cta-${cta.code}`}>
          {cta.label}
        </Link>
      </Button>
    );
  }
  return <span className="text-sm text-fg-muted">{t("insights.ctaAsk", { label: cta.label })}</span>;
}

export function Step({ t, sentence, cta, role }: { t: Translate; sentence: string; cta: InsightCta; role: Who }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-0">
      <span className="min-w-0 flex-1 basis-64 text-sm">{sentence}</span>
      <CtaLink t={t} cta={cta} role={role} />
    </li>
  );
}

export function StepList<T extends { code: string; sentence: string; cta: InsightCta }>({ t, rows, role, limit }: { t: Translate; rows: T[]; role: Who; limit: number }) {
  const head = rows.slice(0, limit);
  const rest = rows.slice(limit);
  return (
    <>
      <ol>
        {head.map((r) => (
          <Step key={r.code} t={t} sentence={r.sentence} cta={r.cta} role={role} />
        ))}
      </ol>
      {rest.length ? (
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer py-2.5 text-sm text-accent-strong">{t("insights.moreRanked", { n: rest.length })}</summary>
          <ol>
            {rest.map((r) => (
              <Step key={r.code} t={t} sentence={r.sentence} cta={r.cta} role={role} />
            ))}
          </ol>
        </details>
      ) : null}
    </>
  );
}

const when = (iso: string, locale: string, zone: string) => new Intl.DateTimeFormat(locale === "en" ? "en-IN" : `${locale}-IN`, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: zone }).format(new Date(iso));

export function LastDone({ t, rows, locale, zone, sinceKey, recompute }: { t: Translate; rows: NaacInsights["lastDone"]; locale: string; zone: string; sinceKey: "insights.doneSince" | "insights.doneSinceFiling"; recompute?: { cycleId: string; back: string } | null }) {
  return (
    <section className="space-y-2" aria-labelledby="insights-done">
      <h3 id="insights-done" className="text-sm font-semibold text-fg">
        {t("insights.doneTitle")}
      </h3>
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("insights.doneNone")}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {rows.map((r) => (
            <li key={`${r.action}:${r.at}`} className="flex flex-wrap items-center gap-2">
              <span>{t("insights.doneLine", { action: r.label, by: r.by ?? "—", at: when(r.at, locale, zone) })}</span>
              <Badge tone={r.sinceCompute ? "warn" : "neutral"} className="max-w-full whitespace-normal">{t(r.sinceCompute ? sinceKey : "insights.doneCounted")}</Badge>
            </li>
          ))}
        </ul>
      )}
      {recompute && rows.some((r) => r.sinceCompute) ? (
        <ActionForm action={recomputeAction}>
          <input type="hidden" name="back" value={recompute.back} />
          <input type="hidden" name="cycleId" value={recompute.cycleId} />
          <Button type="submit" size="sm">
            {t("iqac.recompute")}
          </Button>
        </ActionForm>
      ) : null}
    </section>
  );
}
