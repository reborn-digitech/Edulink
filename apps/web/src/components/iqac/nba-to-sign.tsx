import Link from "next/link";
import type { NbaFormat } from "@edulink/contracts";
import type { listFilings } from "@/lib/iqac-filings";
import type { Translate } from "@/lib/i18n/dictionary";
import { formatWords } from "@/lib/nba-report-words";
import { dateKeyInZone } from "@/lib/dates";
import { day } from "@/components/iqac/parts";
import { paperTotalWords } from "@/components/iqac/nba-total";

/** What the principal is told of an engineering report before signing it: the paper's own figures, kept the day it was made, and what it lacked then. */
export function NbaToSign({ t, locale, zone, filing: f }: { t: Translate; locale: string; zone: string; filing: Awaited<ReturnType<typeof listFilings>>["items"][number] }) {
  const total = paperTotalWords(t, f.figures);
  return (
    <div className="space-y-2 text-sm" data-testid="nba-to-sign">
      {f.reportFormat ? <p className="text-fg-muted">{formatWords({ t }, f.reportFormat as NbaFormat)}</p> : null}
      {total ? <p className="font-medium text-fg">{total}</p> : null}
      <p>{t("nbaReport.page.signPaper", { date: day(dateKeyInZone(new Date(f.generatedAt), zone), locale) })}</p>
      {f.missing?.length ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-accent-strong">{t("nbaReport.page.signMissing")}</summary>
          <ul className="list-inside list-disc space-y-1">
            {f.missing.map((m) => (
              <li key={m.text}>{m.text}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <Link href={`/iqac/documents/nba?year=${f.year}&programmeId=${f.programmeId}`} className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-2">
        {t("nbaReport.page.openReport")}
      </Link>
    </div>
  );
}
