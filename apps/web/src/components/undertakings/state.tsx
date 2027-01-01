import Link from "next/link";
import { ShieldCheckIcon } from "@phosphor-icons/react/ssr";
import type { MyUndertakings, UndertakingAsk, UndertakingState } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { formatDateKey } from "@/lib/dates";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";

const label = (year: number) => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
const day = (key: string, locale: string) => formatDateKey(key, { dateStyle: "medium" }, locale);

/** What is recorded of one year, a line for each undertaking. The further one stands only where the student lives in a hostel or in lodging. */
export function UndertakingLines({ t, locale, u }: { t: Translate; locale: string; u: UndertakingState }) {
  const lines = [
    { part: "STUDENT" as const, on: u.studentOn },
    { part: "PARENT" as const, on: u.parentOn },
    ...(u.livesWhere === "HOSTEL" || u.livesWhere === "LODGING" ? [{ part: "LODGING" as const, on: u.lodgingOn }] : []),
  ].filter(({ on }) => on !== null || !u.awaitsResults);
  return (
    <ul className="space-y-0.5 text-sm">
      {lines.map(({ part, on }) => (
        <li key={part}>
          {t(`undertakings.part.${part}`)}: {on ? t("undertakings.givenOn", { date: day(on, locale) }) : <span className="font-medium text-warn">{t("undertakings.notRecorded")}</span>}
        </li>
      ))}
      {u.portalRef ? <li>{t("undertakings.refLine", { ref: u.portalRef })}</li> : null}
      {u.livesWhere ? <li className="text-fg-muted">{t(u.fromHostel ? "undertakings.livesByRegister" : `undertakings.lives.${u.livesWhere}`)}</li> : null}
    </ul>
  );
}

/** A student's own undertakings, or a child's for a guardian: this year's whole, and whether each earlier year is complete. */
export function MyUndertakingsCard({ t, locale, mine, child }: { t: Translate; locale: string; mine: MyUndertakings; child?: boolean }) {
  if (!mine.allowed || mine.years.length === 0) return null;
  const now = mine.years.find((y) => y.year === mine.thisYear);
  const earlier = mine.years.filter((y) => y !== now);
  return (
    <Card data-testid="my-undertakings">
      <CardHeader
        icon={<ShieldCheckIcon weight="duotone" className="size-5" />}
        title={t("undertakings.mineTitle")}
        description={`${label(mine.thisYear)}. ${t("undertakings.mineBody")}`}
        action={now?.awaitsResults ? <Badge tone="neutral">{t("undertakings.notAsked")}</Badge> : now ? <Badge tone={now.missing.length ? "warn" : "ok"}>{t(now.missing.length ? "undertakings.incomplete" : "undertakings.complete")}</Badge> : undefined}
      />
      <CardBody className="space-y-3">
        {now ? <UndertakingLines t={t} locale={locale} u={now} /> : null}
        {now?.awaitsResults ? <p className="text-sm">{t("undertakings.notAskedWhy")}</p> : null}
        {now?.missing.length ? <p className="text-sm">{t(child ? "undertakings.howToGiveParent" : "undertakings.howToGive")}</p> : null}
        {earlier.length ? (
          <ul className="text-sm text-fg-muted">
            {earlier.map((y) => (
              <li key={y.year}>
                {label(y.year)}: {t(y.awaitsResults ? "undertakings.notAsked" : y.missing.length ? "undertakings.incomplete" : "undertakings.complete")}
              </li>
            ))}
          </ul>
        ) : null}
      </CardBody>
    </Card>
  );
}

/** On the first page of whoever gives an undertaking, there only while one is missing: whose it is, for each student it concerns, and the way to where it is said how it is given. */
export function UndertakingAsks({ t, asks, guardian }: { t: Translate; asks: readonly UndertakingAsk[]; guardian?: boolean }) {
  return asks.map((a) => {
    const said = { name: a.name, year: label(a.year), missing: a.missing.map((part) => t(`undertakings.askPart.${part}`)).join(", ") };
    return (
      <Card key={a.studentMembershipId} data-testid="undertaking-ask">
        <CardHeader
          title={t("undertakings.askTitle")}
          description={t(guardian ? "undertakings.askBodyChild" : "undertakings.askBody", said)}
          action={
            <Link href={guardian ? `/parent/academics?child=${a.studentMembershipId}` : "/student/academics"} aria-label={guardian ? `${t("undertakings.askOpen")}: ${a.name}` : undefined} className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">
              {t("undertakings.askOpen")}
            </Link>
          }
        />
      </Card>
    );
  });
}
