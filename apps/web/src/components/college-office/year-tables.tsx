import type { ReactNode } from "react";
import { StatTile } from "@/components/ui/card";
import { ChipLink } from "@/components/ui/chip";
import type { hostelTable, libraryTable } from "@/lib/college-campus";
import type { Translate } from "@/lib/i18n/dictionary";
import { day, money } from "./parts";

/**
 * A year's library and hostel numbers as tiles, on the desk's page and on the
 * office's. They print `kept`, never the plain fields: what was not kept of a
 * past year is said in words, not shown as today's figure or as nothing.
 */

const Words = ({ children }: { children: ReactNode }) => <span className="text-sm font-medium text-fg-muted">{children}</span>;

export function LibraryTiles({ lt, t, locale }: { lt: Awaited<ReturnType<typeof libraryTable>>; t: Translate; locale: string }) {
  const k = lt.kept;
  const kept = (n: number | null) => n ?? <Words>{t("collegeOffice.notKeptPast")}</Words>;
  const past = k.titles === null;
  return (
    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="library-table">
      <StatTile label={t("collegeOffice.ltTitles")} value={kept(k.titles)} hint={k.copies === null ? undefined : k.copies === 1 ? t("library.ltVolumesOne", { n: 1 }) : t("library.ltVolumesMany", { n: k.copies })} />
      <StatTile label={t("collegeOffice.ltPeriodicals")} value={kept(k.periodicals)} hint={past ? undefined : t("library.ltPeriodicalsHint")} />
      <StatTile label={t("library.ltTheses")} value={kept(k.theses)} />
      <StatTile label={t("library.ltBound")} value={kept(k.boundVolumes)} />
      <StatTile label={t("collegeOffice.ltEResources")} value={kept(k.eResources)} hint={k.eResourceClicks === null ? undefined : k.eResourceClicks === 1 ? t("collegeOffice.ltOpensOne", { n: 1 }) : t("collegeOffice.ltOpens", { n: k.eResourceClicks })} />
      <StatTile label={t("collegeOffice.ltIssues", { year: lt.academicYear })} value={k.issuesPerStudent === null && lt.issues === 0 ? kept(null) : lt.issues} hint={k.issuesPerStudent === null ? undefined : t("collegeOffice.ltPerStudent", { n: k.issuesPerStudent })} />
      <StatTile
        label={past ? t("collegeOffice.ltSpendIn", { year: lt.academicYear }) : t("collegeOffice.ltSpend")}
        value={k.expenditurePaise === null ? <Words>{t("collegeOffice.sheetNotRecorded")}</Words> : money(k.expenditurePaise, locale)}
        hint={lt.unheadedPaise > 0 ? t("collegeOffice.ltUnheaded", { amount: money(lt.unheadedPaise, locale) }) : undefined}
      />
      {/* 29 Dec 2026 (CAMPUS-04, -15, -29): beside the older five, each said to be not recorded where it is not. */}
      <StatTile label={t("library.ltReceived", { year: lt.academicYear })} value={lt.copiesReceived ?? <Words>{t("collegeOffice.sheetNotRecorded")}</Words>} hint={lt.copiesReceived === null ? t("library.ltReceivedHint") : undefined} />
      <StatTile label={t("library.ltReaders", { year: lt.academicYear })} value={lt.readingRoom?.readersADay ?? <Words>{t("collegeOffice.sheetNotRecorded")}</Words>} hint={lt.readingRoom?.days ? t("library.ltReadersHint", { visits: lt.readingRoom.visits, days: lt.readingRoom.days }) : undefined} />
      <StatTile label={t("library.ltMembershipCost", { year: lt.academicYear })} value={lt.eResourceCostPaise === null ? <Words>{t("collegeOffice.sheetNotRecorded")}</Words> : money(lt.eResourceCostPaise, locale)} hint={t("library.ltMembershipHint")} />
    </div>
  );
}

export function HostelTiles({ ht, t, locale }: { ht: Awaited<ReturnType<typeof hostelTable>>; t: Translate; locale: string }) {
  const k = ht.kept;
  const notKept = <Words>{t("collegeOffice.notKeptPast")}</Words>;
  const past = k.beds === null;
  return (
    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5" data-testid="hostel-table">
      {past ? (
        <StatTile label={k.onKey ? t("collegeOffice.htHeldOn", { day: day(k.onKey, locale) }) : t("collegeOffice.htOccupancy")} value={k.occupied ?? notKept} hint={t("collegeOffice.htBedsNotKept")} />
      ) : (
        <StatTile label={t("collegeOffice.htOccupancy")} value={k.beds === 0 ? "—" : `${k.occupancyPercent} %`} hint={k.beds === 0 ? t("collegeOffice.htNoBeds") : t("collegeOffice.htBeds", { occupied: k.occupied ?? 0, beds: k.beds ?? 0 })} />
      )}
      <StatTile label={t("collegeOffice.htBoarders", { year: ht.academicYear })} value={past && k.occupied === null && ht.boarders === 0 ? notKept : ht.boarders} />
      <StatTile label={t("collegeOffice.htIncidents")} value={ht.incidents} />
      <StatTile label={t("collegeOffice.htRounds")} value={ht.squadRounds} hint={t("collegeOffice.htFlagged", { n: ht.flaggedRounds })} />
      <StatTile label={t("collegeOffice.htLate")} value={ht.lateReturns} />
    </div>
  );
}

/** The years the tiles can be opened for, the newest first; nothing where the college keeps one year. */
export function YearChips({ years, current, base, t }: { years: string[]; current: string; base: string; t: Translate }) {
  if (years.length < 2) return null;
  return (
    <nav aria-label={t("collegeOffice.sheetYear")} className="flex flex-wrap gap-1.5">
      {years.map((y) => (
        <ChipLink key={y} current={y === current} href={`${base}?year=${y}`}>{y}</ChipLink>
      ))}
    </nav>
  );
}
