import { itemLabel, NBA_DATES, NBA_FULL_MARKS, NBA_ITEMS, NBA_TYPED_FIGURES, type InsightCtaCode, type InsightStep, type ItemLabel, type NbaFormat, type NbaTypedFigure, type NbaWhatIf } from "@edulink/contracts";
import { round2 } from "./council-rules";
import { firstYearTeachers, nbaProgrammeMarks, nbaYearsRead, type NbaByYear, type NbaFigureCode, type NbaPerformanceItem, type NbaWorkedItem } from "./nba-rules";
import { smallest } from "./accreditation-insights";

/**
 * THE "WHAT IF" AND THE ADVICE OF A PROGRAMME'S ENGINEERING REPORT, on the Board's present format: pure, and shipped to
 * the browser too. Every mark is nba-rules.ts's, asked the way the report asks it, so that a what-if with nothing changed
 * gives the report's own marks. The former format keeps nbaTotals and nbaInsightsOf in accreditation-insights.ts.
 *
 * An item with a figure missing is OPEN: it is in no total, its number is said beside the total, and no step is worked
 * out for it, as the first thing to do is to fill the figure in.
 *
 * ADVICE NAMES ONLY WHAT CAN STILL BE CHANGED on the day it is asked (`movesOf`). Most items read years that are over.
 */

/** Items for which the figures of a whole item stand in the inputs' own places. */
const PERFORMANCE: readonly NbaPerformanceItem[] = ["4.3", "4.4", "4.5"];

export type NbaItemMarks = { code: string; criterion: string; text: string; most: number; label: ItemLabel; marks: number | null; worked: NbaWorkedItem | null };
export type NbaWhatIfTotals = { items: NbaItemMarks[]; marks: Record<string, number>; computed: number; self: number; total: number; open: number; max: number };

/** `typedItems`: those for which the college typed a whole year's totals, which only wear another label. */
export function nbaWhatIfTotals(reportYear: number, w: NbaWhatIf, typedItems: readonly string[] = []): NbaWhatIfTotals {
  const worked: Record<string, NbaWorkedItem> = {
    ...nbaProgrammeMarks(w.format, reportYear, { programmeId: w.programmeId, programmes: w.programmes, performance: w.performance, teachers: w.teachers }),
    "9.1": firstYearTeachers(w.format, reportYear, w.college.programmes, w.college.teachers),
  };
  const items = NBA_ITEMS[w.format].map((i): NbaItemMarks => {
    const own = i.markedBy === "JUDGED" ? null : (worked[i.code] ?? null);
    const marks = own ? own.marks : i.markedBy === "JUDGED" && w.judged[i.code] !== undefined ? Math.min(i.marks, w.judged[i.code]!) : null;
    return { code: i.code, criterion: i.code.split(".")[0]!, text: i.text, most: i.marks, label: itemLabel(i, marks, typedItems.includes(i.code)), marks, worked: own };
  });
  const sum = (of: readonly NbaItemMarks[]) => round2(of.reduce((n, i) => n + (i.marks ?? 0), 0));
  const computed = sum(items.filter((i) => i.worked !== null));
  const self = sum(items.filter((i) => i.worked === null));
  return {
    items,
    marks: Object.fromEntries(items.flatMap((i) => (i.marks === null ? [] : [[i.code, i.marks]]))),
    computed,
    self,
    total: round2(computed + self),
    open: items.filter((i) => i.marks === null).length,
    max: NBA_FULL_MARKS,
  };
}

/* -------------------------------------------------------------------------- */
/* Figures that cannot be                                                      */
/* -------------------------------------------------------------------------- */

const OF_BATCH: { item: string; parts: NbaFigureCode[]; whole: NbaFigureCode } = { item: "4.6", parts: ["PLACED", "HIGHER_STUDY", "OWN_BUSINESS"], whole: "FINAL_YEAR_STUDENTS" };
const OF_TEACHERS: { item: string; parts: NbaFigureCode[]; whole: NbaFigureCode }[] = [
  { item: "5.2", parts: ["DOCTORATES", "ENGINEERING_MASTERS", "MASTERS_NOT_SAID"], whole: "TEACHERS" },
  { item: "5.3", parts: ["PROFESSORS", "ASSOCIATE_PROFESSORS", "ASSISTANT_PROFESSORS"], whole: "TEACHERS" },
  { item: "5.5", parts: ["SERVICE_UNDER_1", "SERVICE_1_TO_2", "SERVICE_2_TO_3", "SERVICE_3_TO_4", "SERVICE_OVER_4"], whole: "TEACHERS" },
];
export type NbaPartsOver = { item: string; year: number; parts: NbaFigureCode[]; whole: NbaFigureCode };

/** The first year in which parts are more than their whole, as 9 with a doctorate among 8 teachers; null when there is none. A whole not recorded breaks nothing. */
export function nbaWhatIfOver(w: NbaWhatIf): NbaPartsOver | null {
  const over = (byYear: NbaByYear, r: { item: string; parts: NbaFigureCode[]; whole: NbaFigureCode }): NbaPartsOver | null => {
    for (const [year, f] of Object.entries(byYear)) {
      const whole = f?.[r.whole];
      if (typeof whole === "number" && r.parts.reduce((n, p) => n + (f?.[p] ?? 0), 0) > whole) return { ...r, year: Number(year) };
    }
    return null;
  };
  const own = w.programmes.find((p) => p.id === w.programmeId)?.batches ?? {};
  for (const r of OF_TEACHERS) {
    const found = over(w.teachers, r);
    if (found) return found;
  }
  for (const item of PERFORMANCE) {
    const found = over(w.performance[item], { item, parts: ["WENT_ON"], whole: "APPEARED" });
    if (found) return found;
  }
  return over(own, OF_BATCH);
}

/** The kinds of entry a batch is made of. */
const ENTRANTS: NbaFigureCode[] = ["FIRST_YEAR_ENTRANTS", "SUPERNUMERARY_ENTRANTS", "LATERAL_ENTRANTS", "MULTIPLE_ENTRANTS"];
/** The typed figures that are parts of others. Appeared and in the final year are parts of nothing here: both count students of an earlier batch who repeat the year. */
const PARTS_OF_BATCH: { parts: NbaFigureCode[]; whole: NbaFigureCode[] }[] = [
  { parts: ["MOVED_OUT"], whole: ["FIRST_YEAR_ENTRANTS", "SUPERNUMERARY_ENTRANTS"] },
  { parts: ["MOVED_OUT", "LEFT_WITH_CERTIFICATE", "GRADUATED_IN_TIME"], whole: ENTRANTS },
  { parts: OF_BATCH.parts, whole: [OF_BATCH.whole] },
];
/** `item` null: a figure of a batch or of the teachers of a year, typed once for every item that reads it. */
export type NbaTypedOver = { item: NbaPerformanceItem | null; year: number; parts: NbaFigureCode[]; whole: NbaFigureCode[]; value: number; most: number };

/**
 * Every typed part that is more than its whole. The parts together are looked at only where each by itself could be, so
 * that a reader is told of the one number that cannot be, and one that stood wrong before holds back none beside it. A whole with a figure not on record holds nothing back, and a part not on record is 0.
 */
export function nbaTypedOver(w: { batches: NbaByYear; performance: Record<NbaPerformanceItem, NbaByYear>; teachers: NbaByYear }): NbaTypedOver[] {
  const over = (item: NbaPerformanceItem | null, byYear: NbaByYear, rules: { parts: NbaFigureCode[]; whole: NbaFigureCode[] }[]): NbaTypedOver[] =>
    Object.entries(byYear).flatMap(([year, f]) =>
      rules.flatMap(({ parts, whole }) => {
        const wholes = whole.map((c) => f?.[c]);
        if (wholes.some((v) => typeof v !== "number")) return [];
        const most = wholes.reduce<number>((n, v) => n + v!, 0);
        const overIn = (ps: NbaFigureCode[]): NbaTypedOver[] => {
          const named = ps.filter((p) => (f?.[p] ?? 0) > 0);
          const value = named.reduce((n, p) => n + f![p]!, 0);
          return value > most ? [{ item, year: Number(year), parts: named, whole, value, most }] : [];
        };
        const alone = parts.flatMap((p) => overIn([p]));
        return alone.length ? alone : overIn(parts);
      }),
    );
  return [
    ...over(null, w.batches, PARTS_OF_BATCH),
    ...PERFORMANCE.flatMap((item) => over(item, w.performance[item], [{ parts: ["WENT_ON"], whole: ["APPEARED"] }])),
    ...over(null, w.teachers, OF_TEACHERS.map((r) => ({ parts: r.parts, whole: [r.whole] }))),
  ];
}

const NOT_TYPED: readonly NbaFigureCode[] = ["APPROVED_SEATS", "SEPARATE_DIVISION", "MASTERS_NOT_SAID"];
/** Whether every figure is one the rules read, whole where it counts people, and a grade point of ten at most. */
export function nbaWhatIfReads(w: NbaWhatIf): boolean {
  const reads = ([code, v]: [string, number | null]): boolean => {
    const spec = Object.hasOwn(NBA_TYPED_FIGURES, code) ? (NBA_TYPED_FIGURES as Record<string, NbaTypedFigure>)[code] : undefined;
    if (!spec && !(NOT_TYPED as readonly string[]).includes(code)) return false;
    if (v === null) return true;
    return spec?.unit === "GRADE_POINT" ? v <= 10 : spec?.unit === "HOURS" || Number.isInteger(v);
  };
  const years = [w.teachers, w.college.teachers, ...PERFORMANCE.map((i) => w.performance[i]), ...[...w.programmes, ...w.college.programmes].map((p) => p.batches)];
  return years.every((byYear) => Object.values(byYear).every((f) => Object.entries(f).every(reads)));
}

/* -------------------------------------------------------------------------- */
/* What can still be changed                                                   */
/* -------------------------------------------------------------------------- */

const dayOf = (year: number, d: { month: number; day: number }) => `${year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
/** The academic year from June to May, as everywhere in the college's returns. */
const running = (year: number, today: string) => today >= `${year}-06-01` && today <= `${year + 1}-05-31`;

export type NbaMoveKind = "ENTRANTS" | "PLACED" | "TEACHERS" | "DOCTORATES" | "PROFESSORS" | "ASSOCIATES" | "FIRST_YEAR_TEACHERS";
/** `by`: the last day on which it still counts for the report, where the Board names one. `most`: null when nothing on record limits it. */
type Move = { kind: NbaMoveKind; figure: NbaFigureCode; year: number; start: number; most: number | null; by: string | null; cta: InsightCtaCode; at: (k: number) => NbaWhatIf };

function movesOf(reportYear: number, w: NbaWhatIf, today: string): Partial<Record<string, Move>> {
  const read = nbaYearsRead(w.format, reportYear);
  const own = w.programmes.find((p) => p.id === w.programmeId)?.batches ?? {};
  const inBatch = (year: number, f: Record<string, number>): NbaWhatIf => ({ ...w, programmes: w.programmes.map((p) => (p.id === w.programmeId ? { ...p, batches: { ...p.batches, [year]: { ...p.batches[year], ...f } } } : p)) });
  const inTeachers = (year: number, f: Record<string, number>): NbaWhatIf => ({ ...w, teachers: { ...w.teachers, [year]: { ...w.teachers[year], ...f } } });
  const out: Partial<Record<string, Move>> = {};

  // First-year seats still empty. The college knows whether its admissions of the year are open, and the sentence says "if".
  const entry = read["4.1"].find((y) => running(y, today));
  const seats = entry === undefined ? undefined : own[entry];
  if (entry !== undefined && typeof seats?.APPROVED_SEATS === "number" && typeof seats.FIRST_YEAR_ENTRANTS === "number" && seats.APPROVED_SEATS > seats.FIRST_YEAR_ENTRANTS) {
    const start = seats.FIRST_YEAR_ENTRANTS;
    out["4.1"] = { kind: "ENTRANTS", figure: "FIRST_YEAR_ENTRANTS", year: entry, start, most: seats.APPROVED_SEATS - start, by: null, cta: "ADMISSIONS", at: (k) => inBatch(entry, { FIRST_YEAR_ENTRANTS: start + k }) };
  }

  // The batch that finished last goes on finding work in the months after; the ones before it are settled.
  const last = Math.max(...read["4.6"]);
  const b = own[last];
  if (running(reportYear, today) && typeof b?.PLACED === "number" && typeof b.FINAL_YEAR_STUDENTS === "number") {
    const start = b.PLACED;
    const left = b.FINAL_YEAR_STUDENTS - start - (b.HIGHER_STUDY ?? 0) - (b.OWN_BUSINESS ?? 0);
    if (left > 0) out["4.6"] = { kind: "PLACED", figure: "PLACED", year: last, start, most: left, by: null, cta: "PLACEMENT", at: (k) => inBatch(last, { PLACED: start + k }) };
  }

  // A teacher counts for a year only if there by 31 August of it.
  for (const y of read["5.1"]) {
    const by = dayOf(y, NBA_DATES.teacherJoinedBy);
    const start = w.teachers[y]?.TEACHERS;
    if (running(y, today) && today <= by && typeof start === "number") out["5.1"] = { kind: "TEACHERS", figure: "TEACHERS", year: y, start, most: null, by, cta: "PEOPLE", at: (k) => inTeachers(y, { TEACHERS: start + k }) };
  }

  // Degrees and ranks of teachers already here, until the day on which the Board looks at who is still there.
  for (const y of read["5.2"]) {
    const by = dayOf(y + 1, NBA_DATES.teacherStillThereOn);
    const f = w.teachers[y];
    if (!running(y, today) || today > by || !f) continue;
    const masters = f.ENGINEERING_MASTERS;
    const doctors = f.DOCTORATES;
    if (typeof doctors === "number" && typeof masters === "number" && masters > 0) out["5.2"] = { kind: "DOCTORATES", figure: "DOCTORATES", year: y, start: doctors, most: masters, by, cta: "FACULTY_RECORDS", at: (k) => inTeachers(y, { DOCTORATES: doctors + k, ENGINEERING_MASTERS: masters - k }) };
    const [professors, associates, assistants] = [f.PROFESSORS, f.ASSOCIATE_PROFESSORS, f.ASSISTANT_PROFESSORS];
    if (typeof professors !== "number" || typeof associates !== "number" || typeof assistants !== "number") continue;
    if (associates > 0) out["5.3"] = { kind: "PROFESSORS", figure: "PROFESSORS", year: y, start: professors, most: associates, by, cta: "FACULTY_RECORDS", at: (k) => inTeachers(y, { PROFESSORS: professors + k, ASSOCIATE_PROFESSORS: associates - k }) };
    else if (assistants > 0) out["5.3"] = { kind: "ASSOCIATES", figure: "ASSOCIATE_PROFESSORS", year: y, start: associates, most: assistants, by, cta: "FACULTY_RECORDS", at: (k) => inTeachers(y, { ASSOCIATE_PROFESSORS: associates + k, ASSISTANT_PROFESSORS: assistants - k }) };
  }
  for (const y of read["9.1"]) {
    const start = w.college.teachers[y]?.FIRST_YEAR_SCIENCE_TEACHERS;
    if (running(y, today) && typeof start === "number") out["9.1"] = { kind: "FIRST_YEAR_TEACHERS", figure: "FIRST_YEAR_SCIENCE_TEACHERS", year: y, start, most: null, by: null, cta: "ACADEMICS", at: (k) => ({ ...w, college: { ...w.college, teachers: { ...w.college.teachers, [y]: { ...w.college.teachers[y], FIRST_YEAR_SCIENCE_TEACHERS: start + k } } } }) };
  }
  return out;
}

/** `inSteps`: the marks go by the item's own steps, so a smaller change than `next` adds nothing at all. */
export type NbaAdvice = { code: string; criterion: string; text: string; most: number; marks: number; label: ItemLabel; kind: NbaMoveKind; figure: NbaFigureCode; year: number; start: number; by: string | null; cta: InsightCtaCode; next: InsightStep | null; top: InsightStep | null; inSteps: boolean };

/**
 * The items below their full marks: what one change that is still possible would add (by the marks one unit brings, most
 * first), those that nothing done now changes (`settled`), those open, and the college's own marks still to write.
 */
export function nbaAdviceOf(reportYear: number, w: NbaWhatIf, today: string, typedItems: readonly string[] = []): { ranked: NbaAdvice[]; settled: string[]; open: NbaItemMarks[]; judged: NbaItemMarks[] } {
  const { items } = nbaWhatIfTotals(reportYear, w, typedItems);
  const moves = movesOf(reportYear, w, today);
  const ranked: NbaAdvice[] = [];
  const settled: string[] = [];
  for (const i of items) {
    if (i.worked === null || i.marks === null || i.marks >= i.most) continue;
    const move = moves[i.code];
    if (!move) {
      settled.push(i.code);
      continue;
    }
    const now = i.marks;
    const marksAt = (value: number) => nbaWhatIfTotals(reportYear, move.at(value - move.start)).marks[i.code] ?? now;
    const most = move.most === null ? null : move.start + move.most;
    const step = (to: { units: number; value: number } | null): InsightStep | null => (to ? { units: to.units, delta: to.units, toValue: to.value, toScore: marksAt(to.value), points: round2(marksAt(to.value) - now) } : null);
    const next = step(smallest(move.start, 1, most, (v) => marksAt(v) - now >= Math.min(1, i.most - now) - 1e-9));
    ranked.push({ code: i.code, criterion: i.criterion, text: i.text, most: i.most, marks: now, label: i.label, kind: move.kind, figure: move.figure, year: move.year, start: move.start, by: move.by, cta: move.cta, next, top: step(smallest(move.start, 1, most, (v) => marksAt(v) >= i.most - 1e-9)), inSteps: i.worked.factor === null });
  }
  const perUnit = (a: NbaAdvice) => (a.next ? a.next.points / a.next.units : 0);
  ranked.sort((a, b) => perUnit(b) - perUnit(a) || a.code.localeCompare(b.code, "en", { numeric: true }));
  return {
    ranked,
    settled,
    open: items.filter((i) => i.worked !== null && i.marks === null),
    judged: items.filter((i) => i.worked === null && (i.marks === null || i.marks < i.most)).sort((a, b) => Number(a.marks !== null) - Number(b.marks !== null) || b.most - (b.marks ?? 0) - (a.most - (a.marks ?? 0)) || a.code.localeCompare(b.code, "en", { numeric: true })),
  };
}

/* -------------------------------------------------------------------------- */
/* For the form and the comparison                                             */
/* -------------------------------------------------------------------------- */

/** Where a figure stands: `of` is the programme (the approved seats and entrants of a year of entry), an item of 4.3 to 4.5, or the teachers of a year. */
export type NbaFigureAt = { of: { programmeId: string } | { performance: NbaPerformanceItem } | "TEACHERS" | "FIRST_YEAR"; year: number; figure: NbaFigureCode };

export function withNbaFigure(w: NbaWhatIf, at: NbaFigureAt, value: number | null): NbaWhatIf {
  const set = (byYear: NbaWhatIf["teachers"]) => ({ ...byYear, [at.year]: { ...byYear[at.year], [at.figure]: value } });
  if (at.of === "TEACHERS") return { ...w, teachers: set(w.teachers) };
  if (at.of === "FIRST_YEAR") return { ...w, college: { ...w.college, teachers: set(w.college.teachers) } };
  if ("performance" in at.of) return { ...w, performance: { ...w.performance, [at.of.performance]: set(w.performance[at.of.performance]) } };
  // A programme's seats stand in 9.1 too, and one number is one number.
  const { programmeId } = at.of;
  const inBoth = (ps: NbaWhatIf["programmes"]) => ps.map((p) => (p.id === programmeId && Object.hasOwn(p.batches[at.year] ?? {}, at.figure) ? { ...p, batches: set(p.batches) } : p));
  return { ...w, programmes: inBoth(w.programmes), college: { ...w.college, programmes: inBoth(w.college.programmes) } };
}

/** Every figure of a what-if, once, in the order of the form. */
export function nbaFigures(w: NbaWhatIf): { at: NbaFigureAt; value: number | null }[] {
  const of = (where: NbaFigureAt["of"], byYear: NbaByYear) => Object.entries(byYear).sort(([a], [b]) => Number(b) - Number(a)).flatMap(([year, f]) => Object.entries(f ?? {}).map(([figure, value]) => ({ at: { of: where, year: Number(year), figure: figure as NbaFigureCode }, value: value ?? null })));
  const shown = new Set(w.programmes.map((p) => p.id));
  // Another course whose teaching counts here has its first-year seats of the running year in 9.1 alone.
  const everyBatch = (p: NbaWhatIf["programmes"][number]): NbaWhatIf["teachers"] => {
    const inFirstYear = w.college.programmes.find((x) => x.id === p.id)?.batches ?? {};
    return { ...p.batches, ...Object.fromEntries(Object.entries(inFirstYear).map(([year, f]) => [year, { ...f, ...p.batches[year] }])) };
  };
  return [
    ...[...w.programmes].sort((a, b) => Number(b.id === w.programmeId) - Number(a.id === w.programmeId)).flatMap((p) => of({ programmeId: p.id }, everyBatch(p))),
    ...PERFORMANCE.flatMap((item) => of({ performance: item }, w.performance[item])),
    ...of("TEACHERS", w.teachers),
    ...w.college.programmes.filter((p) => !shown.has(p.id)).flatMap((p) => of({ programmeId: p.id }, p.batches)),
    ...of("FIRST_YEAR", w.college.teachers),
  ];
}
export const nbaFigureKey = (at: NbaFigureAt): string => `${typeof at.of === "string" ? at.of : "performance" in at.of ? at.of.performance : at.of.programmeId}:${at.year}:${at.figure}`;

/** The format a scenario's stored figures name; null for one of the former format, which names none. */
export function nbaFormatNamed(inputsJson: string): NbaFormat | null {
  const { format } = JSON.parse(inputsJson || "{}") as { format?: string };
  return (format as NbaFormat | undefined) ?? null;
}
