import "server-only";
import { NBA_DATES, NBA_TYPED_FIGURES, type MissingLine, type NbaFormat, type NbaTypedFigure } from "@edulink/contracts";
import { seatBodyWords, sessionWords } from "./approval-seats";
import type { Role } from "./constants";
import { formatDateKey } from "./dates";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import { recordsDifferLines } from "./joining-day";
import type { NbaFacts, NbaSeatsLine, NbaTeacherYear } from "./nba-facts";
import type { NbaEnrolment, NbaPart, NbaWorkedItem, NbaWorkingLine } from "./nba-rules";

/**
 * WHAT THE ENGINEERING REPORT SAYS BESIDE ITS FIGURES, in the reader's language: why an item is open, what a mark is made
 * of, and everything nba-facts.ts hands over that is not a figure. One wording for the page, the phone and the paper.
 */
export type NbaWords = { t: Translate; locale: string; /** The college's own day: an unfinished year asks who is here now. */ today: string; /** Whose links are given: a link goes only to a page its reader may open. */ role: Role | null; courseName: (programmeId: string) => string };

const key = (k: string) => k as TranslationKey;
/** Two of one name are two: neither is dropped. */
const list = (xs: readonly string[]) => xs.join(", ");
const number = (n: number) => String(Math.round((n + 1e-9) * 100) / 100);
const day = (w: NbaWords, d: string) => formatDateKey(d, { day: "numeric", month: "short", year: "numeric" }, w.locale);
const line = (text: string, href: string | null = null): MissingLine => ({ text, href });

export const figureWords = (w: Pick<NbaWords, "t">, code: NbaPart): string => w.t(key(`nbaReport.figure.${code}`));
/** A batch is named by the year it entered; the seats of a session and every other figure by the year itself. */
const isOfBatch = (code: string) => (NBA_TYPED_FIGURES as Record<string, NbaTypedFigure>)[code]?.of === "BATCH";
export const yearOfFigureWords = (w: Pick<NbaWords, "t">, code: string, year: number): string => (isOfBatch(code) ? w.t("nbaReport.batchOf", { year: sessionWords(year) }) : sessionWords(year));

/* -------------------------------------------------------------------------- */
/* One item                                                                    */
/* -------------------------------------------------------------------------- */

const BATCH_ITEMS: readonly string[] = ["4.2", "4.6"];
export function workingWords(w: NbaWords, item: string, l: NbaWorkingLine): string {
  const parts = Object.entries(l.parts).map(([code, n]) => `${figureWords(w, code as NbaPart)} ${number(n!)}`);
  if (!parts.length) return "";
  const vars = { parts: parts.join(", "), result: l.result === null ? "" : number(l.result) };
  if (l.year === null) return w.t("nbaReport.workingAll", vars);
  const year = BATCH_ITEMS.includes(item) ? w.t("nbaReport.batchOf", { year: sessionWords(l.year) }) : sessionWords(l.year);
  return w.t(l.result === null ? "nbaReport.workingPart" : "nbaReport.workingYear", { year, ...vars });
}

export function openWords(w: NbaWords, a: Pick<NbaWorkedItem, "missing">): string[] {
  return a.missing.map((m) => {
    const figure = m.programmeId ? `${w.courseName(m.programmeId)}: ${figureWords(w, m.figure)}` : figureWords(w, m.figure);
    return w.t(m.why === "NOT_RECORDED" ? "nbaReport.openNotRecorded" : "nbaReport.openNought", { figure, year: yearOfFigureWords(w, m.figure, m.year) });
  });
}

type TypedFigure = { figure: string; year: number; value: number; programmeId?: string };
const typedWords = (w: NbaWords, typed: readonly TypedFigure[]) => typed.map((f) => `${f.programmeId ? `${w.courseName(f.programmeId)}: ` : ""}${figureWords(w, f.figure as NbaPart)}, ${yearOfFigureWords(w, f.figure, f.year)}: ${number(f.value)}`).join("; ");
/** What stands typed in the row and is not used: nobody is left to think that it is. */
export const notReadWords = (w: NbaWords, typed: readonly TypedFigure[]): MissingLine[] => (typed.length ? [line(w.t("nbaReport.saidNotRead", { figures: typedWords(w, typed) }))] : []);
/** `typed`: the figures behind this item that the college typed for years of which no records are kept here. */
export function noteWords(w: NbaWords, a: NbaWorkedItem | NbaEnrolment, typed: readonly TypedFigure[]): string[] {
  const { t } = w;
  return [
    ...(typed.length ? [t("nbaReport.noteTyped", { figures: typedWords(w, typed) })] : []),
    ...a.notes.map((n) => t(n.value === null ? "nbaReport.noteNotStated" : "nbaReport.noteCount", { figure: figureWords(w, n.figure), year: yearOfFigureWords(w, n.figure, n.year), value: n.value ?? "" })),
    ...("beside" in a && a.beside !== null ? [t("nbaReport.noteBeside", { marks: number(a.beside) })] : []),
    ...(a.item === "5.1" && a.figure !== null && Math.abs(a.figure - 25) < 1e-9 ? [t("nbaReport.noteTwentyFive")] : []),
  ];
}

/* -------------------------------------------------------------------------- */
/* The whole report                                                            */
/* -------------------------------------------------------------------------- */

const OFFICE_READS: readonly (Role | null)[] = ["ADMIN", "PRINCIPAL"];
const DESK_READS: readonly (Role | null)[] = ["ADMIN", "PRINCIPAL", "IQAC"];
export const approvalsPage = (w: NbaWords) => (DESK_READS.includes(w.role) ? "/admin/approvals" : null);

/** The years no letter names, a course at a time: those with the same letters missing and the same typed number stand together. */
export function seatWords(w: NbaWords, seats: readonly NbaSeatsLine[]): MissingLine[] {
  const groups = new Map<string, NbaSeatsLine[]>();
  for (const s of seats.filter((x) => !x.known)) {
    const k = `${s.programmeId}|${s.seats}|${s.missing.join()}`;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  return [...groups.values()].map((g) => {
    const { programmeId, seats: typed, missing } = g[0]!;
    return line(
      [
        w.t("nbaReport.missSeats", { course: w.courseName(programmeId), years: g.map((s) => sessionWords(s.year)).join(", ") }),
        ...(missing.length ? [w.t("nbaReport.missSeatsBodies", { bodies: missing.map((b) => seatBodyWords(w.t, b)).join(", ") })] : []),
        // A typed nought means that no limit was given: it is no number of seats.
        ...(typed > 0 ? [w.t("nbaReport.missSeatsTyped", { seats: typed })] : []),
        w.t("nbaReport.missSeatsBegan"),
      ].join(" "),
      approvalsPage(w),
    );
  });
}

/** What the coordinator said of a course that began later. */
export const notBegunWords = (w: NbaWords, seats: readonly NbaSeatsLine[], firstSessions: readonly { programmeId: string; year: number }[]): MissingLine[] =>
  firstSessions.filter((f) => seats.some((s) => s.programmeId === f.programmeId && s.notBegun)).map((f) => line(w.t("nbaReport.saidNotBegun", { course: w.courseName(f.programmeId), year: sessionWords(f.year) })));

/** The students with no way of entry on record, and of those the ones whose class shows that they joined later: said only where there are some. */
function entryWords(t: Translate, { students, asLater }: { students: number; asLater: number }): string {
  if (students === 1) return t(asLater ? "nbaReport.missEntryOneLater" : "nbaReport.missEntryOne");
  const all = t("nbaReport.missEntry", { students });
  return asLater ? `${all} ${asLater === 1 ? t("nbaReport.missEntryLaterOne") : t("nbaReport.missEntryLater", { later: asLater })}` : all;
}

/** What the records still lack for a programme's report, with the page that fills it. */
export function missingWords(w: NbaWords, f: NbaFacts): MissingLine[] {
  const { t } = w;
  const m = f.missing;
  const students = OFFICE_READS.includes(w.role) ? "/admin/academics/students" : null;
  const staff = DESK_READS.includes(w.role) ? "/admin/faculty-records" : null;
  const people = (k: TranslationKey, xs: readonly { name: string }[]) => (xs.length ? [line(t(k, { names: list(xs.map((x) => x.name)) }), staff)] : []);
  const unheld = f.teachers.filter((y) => !y.held).map((y) => sessionWords(y.year));
  return [
    ...seatWords(w, f.seats),
    ...(m.entryNotSaid.students ? [line(entryWords(t, m.entryNotSaid), students)] : []),
    ...(m.seatKindNotSaid ? [line(t("nbaReport.missSeatKind", { students: m.seatKindNotSaid }), students)] : []),
    ...m.endNotKnown.map((b) => line(t("nbaReport.missEnd", { year: sessionWords(b.year), students: b.students }))),
    ...m.offersNotMarked.map((o) => line(t("nbaReport.missOffers", { year: sessionWords(o.year), offers: o.offers }))),
    ...(unheld.length ? [line(t("nbaReport.missTeachersYear", { years: unheld.join(", ") }))] : []),
    ...people("nbaReport.missJoining", m.teachers.joiningDay),
    ...people("nbaReport.missMasters", m.teachers.masters),
    ...people("nbaReport.missQualification", m.teachers.qualification),
    ...people("nbaReport.missRank", m.teachers.rank),
    ...recordsDifferLines(t, w.locale, m.teachers.differ ?? [], staff !== null),
  ];
}

const dated = (year: number, d: { month: number; day: number }) => `${year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
/** Why one teacher is not counted in a year, with the Board's day where it goes by one. */
export function leftOutReason(w: NbaWords, y: NbaTeacherYear, why: NbaTeacherYear["leftOut"][number]["why"]): string {
  const limit = why === "JOINED_LATE" ? dated(y.year, NBA_DATES.teacherJoinedBy) : y.finished ? dated(y.year + 1, NBA_DATES.teacherStillThereOn) : w.today;
  return w.t(key(`nbaReport.why.${why}`), { day: day(w, limit) });
}
function leftOutWords(w: NbaWords, y: NbaTeacherYear): string {
  return y.leftOut
    .map((p) => {
      const said = [leftOutReason(w, y, p.why), ...(p.joined ? [w.t("nbaReport.joinedOn", { day: day(w, p.joined) })] : []), ...(p.left ? [w.t("nbaReport.leftOn", { day: day(w, p.left) })] : [])];
      return `${p.name} (${said.join("; ")})`;
    })
    .join(", ");
}

/** What the reader is told besides: how the figures were counted, and who and what is not in them. */
export function saidWords(w: NbaWords, f: NbaFacts, setUp: { firstSessions: readonly { programmeId: string; year: number }[] }): MissingLine[] {
  const { t } = w;
  const nameOf = (y: NbaTeacherYear, id: string) => y.counted.find((p) => p.membershipId === id)?.name ?? "";
  return [
    line(t("nbaReport.saidCourses", { courses: list(f.figures.programmes.map((p) => w.courseName(p.id))) })),
    ...notBegunWords(w, f.seats, setUp.firstSessions),
    ...(f.itemsWithTypedYears.length ? [line(t("nbaReport.saidTyped", { items: list(f.itemsWithTypedYears) }))] : []),
    ...f.teachers.filter((y) => y.held).flatMap((y) => [
      ...(y.finished ? [] : [line(t("nbaReport.saidNotFinished", { year: sessionWords(y.year) }))]),
      ...(y.leftOut.length ? [line(t("nbaReport.saidLeftOut", { year: sessionWords(y.year), teachers: leftOutWords(w, y) }))] : []),
      ...(y.suggested.length ? [line(t("nbaReport.saidSuggested", { year: sessionWords(y.year), teachers: y.suggested.map((s) => `${nameOf(y, s.membershipId)} (${t(key(`nbaReport.suggest.${s.reason}`))})`).join(", ") }))] : []),
    ]),
    ...f.movedToOtherCourse.map((m) => line(t("nbaReport.saidMoved", { year: sessionWords(m.year), students: m.students }))),
    ...(f.missing.separateDivisionNotKept ? [line(t("nbaReport.saidSeparateDivision"))] : []),
  ];
}

export const formatWords = (w: Pick<NbaWords, "t">, format: NbaFormat): string => w.t(key(`nbaReport.format.${format}`));
