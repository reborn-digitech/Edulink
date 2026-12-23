import type { ReactNode } from "react";
import Link from "next/link";
import { exitCreditsEntered, type AttainmentBasis, type CourseAttendance, type Condonation, type ExitPoint, type StreamCode, type TimetableCell } from "@edulink/contracts";
import { tv } from "@/lib/stream-words";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { TabBar } from "@/components/ui/tabs";
import { ModuleFlash, NUM, TD, TH } from "@/components/module-flash";
import { formatTimeRange, weekdayName, weekdayShortName } from "@/lib/school-day";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { TableScroll } from "@/components/ui/table-scroll";

/**
 * The pieces the college's academics pages share (4 October 2026): the
 * office's tabs, a student's attendance table with the projection, a weekly
 * grid, a condonation's status, and the coded words.
 */

export const KIND_KEY: Record<string, TranslationKey> = { CORE: "academics.kindCORE", ELECTIVE: "academics.kindELECTIVE", MINOR: "academics.kindMINOR", HONOURS: "academics.kindHONOURS", OPEN: "academics.kindOPEN" };
export const LECTURE_KIND_KEY: Record<string, TranslationKey> = { LECTURE: "academics.lectureLECTURE", LAB: "academics.lectureLAB", TUTORIAL: "academics.lectureTUTORIAL", MOOT_COURT: "academics.lectureMOOT_COURT", TRAINING_DAY: "academics.lectureTRAINING_DAY" };
export const MARK_KEY: Record<string, TranslationKey> = { PRESENT: "academics.markPRESENT", ABSENT: "academics.markABSENT", LATE: "academics.markLATE" };
export const GROUND_KEY: Record<string, TranslationKey> = { MEDICAL: "academics.groundMEDICAL", SPORTS: "academics.groundSPORTS", NCC_NSS: "academics.groundNCC_NSS", CULTURAL: "academics.groundCULTURAL", BEREAVEMENT: "academics.groundBEREAVEMENT", OTHER: "academics.groundOTHER" };
export const CONDONATION_KEY: Record<string, TranslationKey> = { ASKED: "academics.condASKED", HOD_APPROVED: "academics.condHOD_APPROVED", FORWARDED: "academics.condFORWARDED", PRINCIPAL_APPROVED: "academics.condPRINCIPAL_APPROVED", REFUSED: "academics.condREFUSED" };
export const INTERNAL_KIND_KEY: Record<string, TranslationKey> = { UNIT_TEST: "academics.internalUNIT_TEST", ASSIGNMENT: "academics.internalASSIGNMENT", PRACTICAL: "academics.internalPRACTICAL", VIVA: "academics.internalVIVA", PROJECT: "academics.internalPROJECT" };
export const FLAG_KEY: Record<string, TranslationKey> = { NONE: "academics.flagNONE", SLOW: "academics.flagSLOW", ADVANCED: "academics.flagADVANCED", COUNSELLING: "academics.flagCOUNSELLING" };
export const ITEM_KEY: Record<string, TranslationKey> = { RESOURCE: "academics.itemRESOURCE", NOTES: "academics.itemNOTES", QUESTION_PAPER: "academics.itemQUESTION_PAPER", MODEL_ANSWER: "academics.itemMODEL_ANSWER", LINK: "academics.itemLINK" };
/** What an attainment level is made of (NBA-02), whole on the course page and short in the principal's list. */
export const ATTAINMENT_BASIS_KEY: Record<AttainmentBasis, TranslationKey> = { UNSET: "academics.attainmentUNSET", INTERNAL: "academics.attainmentINTERNAL", WAITING: "academics.attainmentWAITING", BOTH: "academics.attainmentBOTH" };
export const ATTAINMENT_MADE_KEY: Record<AttainmentBasis, TranslationKey> = { UNSET: "collegeHub.attainmentMadeUNSET", INTERNAL: "collegeHub.attainmentMadeINTERNAL", WAITING: "collegeHub.attainmentMadeWAITING", BOTH: "collegeHub.attainmentMadeBOTH" };
export const LEVEL_KEY: Record<string, TranslationKey> = { UG: "academics.levelUG", PG: "academics.levelPG", DIPLOMA: "academics.levelDIPLOMA" };
export const ROOM_KEY: Record<string, TranslationKey> = { CLASSROOM: "academics.roomCLASSROOM", LAB: "academics.roomLAB", SEMINAR: "academics.roomSEMINAR", OTHER: "academics.roomOTHER" };
/**
 * A lecture's or a room's kind in the college's own words (5 Oct 2026): an
 * architecture college's lecture is a studio, a pharmacy college's lab a
 * practical (STREAM_PRESETS[…].vocabulary through `tv`); a college of several
 * streams, or none recorded, keeps the general word.
 */
export function lectureKindLabel(kind: string, t: Translate, streams: readonly StreamCode[] = []): string {
  if (kind === "LECTURE") return tv("lecture", streams, t);
  if (kind === "LAB") return tv("lab", streams, t);
  return t(LECTURE_KIND_KEY[kind] ?? "academics.lectureLECTURE");
}
export function roomKindLabel(kind: string, t: Translate, streams: readonly StreamCode[] = []): string {
  return kind === "LAB" ? tv("lab", streams, t) : t(ROOM_KEY[kind] ?? "academics.roomOTHER");
}
export const AWARD_KEY: Record<string, TranslationKey> = { CERTIFICATE: "academics.awardCERTIFICATE", DIPLOMA: "academics.awardDIPLOMA", DEGREE: "academics.awardDEGREE", HONOURS_DEGREE: "academics.awardHONOURS_DEGREE", ADVANCED_DIPLOMA: "academics.awardADVANCED_DIPLOMA" };
/** A programme's exits in one line, each with its credits and the extra asked of a student who leaves there. */
export function exitsSentence(exits: readonly ExitPoint[], t: Translate): string {
  const one = (e: ExitPoint) => {
    const vars = { year: e.afterYear, award: t(AWARD_KEY[e.award]!), credits: e.credits };
    if (!exitCreditsEntered(e)) return t("academics.exitNotEntered", vars);
    return e.extraCredits ? t("academics.exitAfterExtra", { ...vars, extra: e.extraCredits, total: e.credits + e.extraCredits }) : t("academics.exitAfter", vars);
  };
  return t("academics.exitsLine", { exits: exits.map(one).join(" · ") });
}
export const LOAD_KEY: Record<string, TranslationKey> = { UNDER: "academics.loadUNDER", WITHIN: "academics.loadWITHIN", OVER: "academics.loadOVER" };

const OFFICE_TABS: { key: string; href: string; labelKey: TranslationKey }[] = [
  { key: "setup", href: "/admin/academics", labelKey: "academics.tabSetup" },
  { key: "programmes", href: "/admin/academics/programmes", labelKey: "academics.tabProgrammes" },
  { key: "terms", href: "/admin/academics/terms", labelKey: "academics.tabTerms" },
  { key: "students", href: "/admin/academics/students", labelKey: "academics.tabStudents" },
  { key: "placing", href: "/admin/academics/placing", labelKey: "collegeOffice.placingTitle" },
  { key: "offerings", href: "/admin/academics/offerings", labelKey: "academics.tabOfferings" },
  { key: "timetable", href: "/admin/academics/timetable", labelKey: "academics.tabTimetable" },
  { key: "registration", href: "/admin/academics/registration", labelKey: "academics.tabRegistration" },
  { key: "attendance", href: "/admin/academics/attendance", labelKey: "academics.tabAttendance" },
  { key: "condonations", href: "/admin/academics/condonations", labelKey: "academics.tabCondonations" },
  { key: "substitutions", href: "/admin/academics/substitutions", labelKey: "academics.tabSubstitutions" },
];

export function OfficeTop({ t, current, params, description }: { t: Translate; current: string; params: Record<string, string | string[] | undefined>; description?: string }) {
  return (
    <>
      <PageHeader title={t("academics.title")} description={description ?? t("academics.officeIntro")} />
      <TabBar wrap ariaLabel={t("academics.title")} current={current} tabs={OFFICE_TABS.map((tab) => ({ key: tab.key, href: tab.href, label: t(tab.labelKey) }))} />
      <ModuleFlash t={t} params={params} />
    </>
  );
}

/** Beside a list of students that stops short of the college's: how many there are, and the choice of the programme to list. */
export function SeatsCut({ t, seats, programmes, chosen }: { t: Translate; seats: { seats: unknown[]; seatsTotal?: number }; programmes: { id: string; code: string; name: string }[]; chosen: string }) {
  if (!seats.seatsTotal && !chosen) return null;
  return (
    <div className="space-y-3" data-testid="seats-cut">
      {seats.seatsTotal ? <p className="text-sm text-fg">{t("academics.seatsListed", { shown: seats.seats.length, total: seats.seatsTotal })}</p> : null}
      <form method="get" className="flex flex-wrap items-end gap-3">
        <SelectField label={t("academics.fieldProgramme")} name="programme" defaultValue={chosen}>
          <option value="">{t("collegeOffice.placingAllProgrammes")}</option>
          {programmes.map((p) => <option key={p.id} value={p.id}>{`${p.code} · ${p.name}`}</option>)}
        </SelectField>
        <Button type="submit" variant="secondary">{t("academics.show")}</Button>
      </form>
    </div>
  );
}

export const clock = (start: number, end: number) => formatTimeRange(start, end);

/** "may miss 3 more", "on the line", or "4 short even attending all". */
export function projectionText(t: Translate, a: Pick<CourseAttendance, "canMiss" | "remaining" | "held">): string {
  if (a.held === 0 && a.remaining === 0) return t("academics.projectionNone");
  if (a.canMiss > 0) return t("academics.projectionMiss", { n: a.canMiss, remaining: a.remaining });
  if (a.canMiss === 0 && a.remaining === 0) return t("academics.projectionNoneLeft");
  if (a.canMiss === 0) return t("academics.projectionNoMore", { remaining: a.remaining });
  return t("academics.projectionShort", { n: -a.canMiss });
}

/** A course's cell, one line for each kind of class where theory and practical are judged apart (EXAM-06). */
export function ByKind({ t, a, children }: { t: Translate; a: CourseAttendance; children: (x: Pick<CourseAttendance, "held" | "attended" | "percent" | "remaining" | "canMiss">) => ReactNode }) {
  if (!a.parts) return children(a);
  return a.parts.map((p) => (
    <span key={p.kind} className="block">
      <span className="text-fg-muted">{t(p.kind === "THEORY" ? "academics.partTHEORY" : "academics.partPRACTICAL")}:</span> {children(p)}
    </span>
  ));
}

/** Attended of held; a course with no class held yet says so rather than "0 of 0". */
export const attendedText = (t: Translate, x: Pick<CourseAttendance, "attended" | "held">) => (x.held === 0 ? t("academics.notYet") : t("academics.attendedOf", { attended: x.attended, held: x.held }));

export const percentText = (percent: number | null) => (percent === null ? "—" : `${percent}%`);

export function AttendanceTable({ t, rows, withProjection = true }: { t: Translate; rows: CourseAttendance[]; withProjection?: boolean }) {
  if (rows.length === 0) return <EmptyState className="border-0 bg-transparent py-4" title={t("academics.attendanceNone")} description={t("academics.attendanceNoneBody")} />;
  return (
    <TableScroll>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className={TH}>{t("academics.colCourse")}</th>
            <th scope="col" className={`${TH} text-right`}>{t("academics.colAttended")}</th>
            <th scope="col" className={`${TH} text-right`}>{t("academics.colPercent")}</th>
            {withProjection ? <th scope="col" className={TH}>{t("academics.colProjection")}</th> : null}
            <th scope="col" className={TH}>{t("academics.colStanding")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((a) => (
            <tr key={a.offeringId}>
              <td className={TD}>
                <span className="font-medium text-fg">{a.courseCode}</span> <span className="text-fg-muted">{a.courseName}</span>
              </td>
              <td className={NUM}><ByKind t={t} a={a}>{(x) => attendedText(t, x)}</ByKind></td>
              <td className={NUM}><ByKind t={t} a={a}>{(x) => percentText(x.percent)}</ByKind></td>
              {withProjection ? <td className={TD}><ByKind t={t} a={a}>{(x) => projectionText(t, x)}</ByKind></td> : null}
              <td className={TD}>
                <StandingBadge t={t} a={a} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

export function StandingBadge({ t, a }: { t: Translate; a: Pick<CourseAttendance, "eligible" | "condoned" | "threshold" | "percent"> }) {
  if (a.condoned) return <Badge tone="info">{t("academics.condoned")}</Badge>;
  if (a.percent === null) return <Badge tone="neutral">{t("academics.notYet")}</Badge>;
  return a.eligible ? <Badge tone="ok">{t("academics.aboveLine", { threshold: a.threshold })}</Badge> : <Badge tone="danger">{t("academics.belowLine", { threshold: a.threshold })}</Badge>;
}

export function CondonationBadge({ t, c }: { t: Translate; c: Pick<Condonation, "status"> }) {
  const tone = c.status === "REFUSED" ? "danger" : c.status === "HOD_APPROVED" || c.status === "PRINCIPAL_APPROVED" ? "ok" : "warn";
  return <Badge tone={tone}>{t(CONDONATION_KEY[c.status]!)}</Badge>;
}

/**
 * The week as a list per day (a grid is too wide for a phone; the web's narrow screens read this too). `heading` is
 * the days' level: h3 under a card's title, h2 straight under the page's h1 (QA-68: heading-order on /timetable).
 * `desk` is the timetable desk's own page: it alone is told to add the hours, not the student or guardian reading.
 */
export function WeekList({ t, locale, weekdays, cells, linkFor, streams = [], heading = "h3", desk = false }: { t: Translate; locale: string; weekdays: number[]; cells: TimetableCell[]; desk?: boolean; linkFor?: (c: TimetableCell) => string; streams?: readonly StreamCode[]; heading?: "h2" | "h3" }) {
  const Day = heading;
  if (cells.length === 0) return <EmptyState className="border-0 bg-transparent py-4" title={t("academics.timetableNone")} description={desk ? t("academics.timetableNoneBody") : undefined} />;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {weekdays.map((d) => {
        const day = cells.filter((c) => c.weekday === d);
        return (
          <section key={d} className="rounded-[var(--radius-md)] border border-border p-3">
            <Day className="mb-2 text-sm font-semibold text-fg">
              <abbr title={weekdayName(d, locale)} className="no-underline">{weekdayShortName(d, locale)}</abbr>
            </Day>
            {day.length === 0 ? (
              <p className="text-sm text-fg-muted">{t("academics.noLectures")}</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {day.map((c) => (
                  <li key={c.slotId}>
                    <span className="tabular-nums text-fg-muted">{clock(c.startMinute, c.endMinute)}</span>{" "}
                    {linkFor ? <Link className="font-medium text-accent-strong underline underline-offset-2" href={linkFor(c)}>{c.courseCode}</Link> : <span className="font-medium text-fg">{c.courseCode}</span>}{" "}
                    <span className="text-fg-muted">
                      {[lectureKindLabel(c.kind, t, streams), c.divisionName, c.labBatchName ? t("streamRecords.batchN", { name: c.labBatchName }) : null, c.roomName, c.facultyName].filter(Boolean).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
