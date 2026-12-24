import Link from "next/link";
import type { CollegeFilingKind, CouncilOverview } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { keyed } from "@/components/iqac/parts";

/** The returns with a page of their own: the councils' figures and worksheet, and the national survey's blocks. */
const COUNCIL_PAGE: Partial<Record<CollegeFilingKind, string>> = { PCI_INSPECTION: "pci", BCI_RETURN: "bci", NCTE_RETURN: "ncte", NBA_SAR: "nba", AISHE: "survey" };

/** A card per filing: those the college's streams bring first and open, the others greyed with the streams that would bring them. */
export function FilingCards({ t, council }: { t: Translate; council: CouncilOverview }) {
  const tt = keyed(t);
  const streamNames = (list: readonly string[]) => list.map((s) => tt(`streams.${s}.name`)).join(", ");
  return (
    <Card>
      <CardHeader title={t("councilFilings.streamsTitle")} description={t("councilFilings.streamsIntro")} />
      <CardBody>
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="filing-cards">
          {[...council.items].sort((a, b) => Number(b.applies) - Number(a.applies)).map((item) => (
            <li key={item.kind} data-testid={`filing-card-${item.kind}`} data-applies={item.applies ? "1" : "0"} className={`space-y-2 rounded-[var(--radius-md)] border p-3 text-sm ${item.applies ? "border-border" : "border-dashed border-border bg-surface-muted text-fg-muted"}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{tt("iqac.filingKind." + item.kind)}</span>
                {item.applies ? <Badge tone="ok">{t("councilFilings.yours")}</Badge> : null}
              </div>
              <p className="text-fg-muted">{tt("councilFilings.what." + item.kind)}</p>
              {item.applies ? null : <p>{t("councilFilings.bringsLine", { streams: streamNames(item.streams) })}</p>}
              {item.applies && COUNCIL_PAGE[item.kind] ? (
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/iqac/documents/${COUNCIL_PAGE[item.kind]}`}>{t("councilFilings.openWorksheet")}</Link>
                </Button>
              ) : null}
              {item.applies && item.kind === "AQAR" ? (
                <Button asChild size="sm" variant="secondary">
                  <Link href="/iqac/documents/yearly">{t("iqac.aqarOpenPage")}</Link>
                </Button>
              ) : null}
              {/* NIRF's actionable insights (5 Oct 2026): what moves the estimate, on its own page. */}
              {item.applies && item.kind === "NIRF" ? (
                <Button asChild size="sm" variant="secondary">
                  <Link href="/iqac/documents/nirf">{t("insights.nirfTitle")}</Link>
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

/** The councils whose return is not built, said so with the preset's sentences. */
export function CouncilsNotBuilt({ t, council }: { t: Translate; council: CouncilOverview }) {
  const tt = keyed(t);
  return (
    <Card>
      <CardHeader title={t("councilFilings.notBuiltTitle")} description={t("councilFilings.notBuiltIntro")} />
      <CardBody>
        <ul className="space-y-3 text-sm" data-testid="councils-not-built">
          {council.notBuilt.map((n) => (
            <li key={n.stream} className={`space-y-1 ${n.here ? "" : "text-fg-muted"}`}>
              <div className="flex flex-wrap items-center gap-2 font-medium">
                <span>{t("councilFilings.notBuiltLine", { stream: tt(`streams.${n.stream}.name`), councils: n.councils.join(", ") })}</span>
                {n.here ? <Badge tone="warn">{t("councilFilings.yourStream")}</Badge> : null}
              </div>
              {n.items.map((code) => (
                <p key={code} className="text-fg-muted">
                  {tt(`streams.notBuilt.${code}`)}
                </p>
              ))}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
