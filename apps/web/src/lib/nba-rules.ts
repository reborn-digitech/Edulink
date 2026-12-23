import { NBA_RULES, bandMarks, nbaItem, type NbaFormat, type NbaTypedFigureCode } from "@edulink/contracts";

/**
 * THE WORKED MARKS OF THE ENGINEERING ACCREDITATION REPORT, in the Board's two present formats: Criteria 4 and 5 for a
 * programme and 9.1 for the college. Sums only, from figures handed in: nothing here reads the database, and every mark,
 * step and weight comes from NBA_ITEMS and NBA_RULES in packages/contracts (nba-formats.ts), where NBA_OPEN_POINTS says
 * what the copies read leave in doubt. The former format's sums stay in council-rules.ts and share nothing with these.
 *
 * YEARS. `reportYear` is the first calendar year of the report's own academic year: 2026 is 2026-27. Figures are handed
 * in by year, under the codes of NBA_TYPED_FIGURES, so that a figure read from the records and one typed by the college
 * have one name. The year of a batch is the one in which it entered its FIRST year, also for those who joined it later.
 *
 * A MISSING FIGURE (null, absent, not a number, below nought) makes the item open: `marks` is null and `missing` names
 * the year and the figure. It is never read as 0, and a mean is never taken over the years that happen to be there.
 * Three figures are not needed for the mark. MOVED_OUT and LEFT_WITH_CERTIFICATE left blank take nothing off, and `notes`
 * names the year; SEPARATE_DIVISION left blank is a college without one, and nothing is said of it.
 */

/**
 * What the college may type, and three figures it may not: the seats approved for the session (from its letter, never
 * today's number standing in for a past year), a separate division's entrants, and the teachers whose master's degree
 * nobody has said to be an M.E. or M.Tech. or not.
 */
export type NbaFigureCode = NbaTypedFigureCode | "APPROVED_SEATS" | "SEPARATE_DIVISION" | "MASTERS_NOT_SAID";
export type NbaYearFigures = Partial<Record<NbaFigureCode, number | null>>;
export type NbaByYear = Readonly<Record<number, NbaYearFigures | undefined>>;

/** An engineering programme whose students the department teaches. `batches` by the year of entry; an allied or PG programme needs its seats and (UG) lateral entrants only. */
export type NbaProgramme = { id: string; level: "UG" | "PG"; allied: boolean; batches: NbaByYear };

/** What the sums make on the way, beside the figures handed in. */
export type NbaPart =
  | NbaFigureCode
  | "ENTRANTS_COUNTED"
  | "ADMITTED"
  | "DIVIDED_BY"
  | "STUDENTS_COUNTED"
  | "TEACHERS_NEEDED"
  | "PROFESSORS_NEEDED"
  | "ASSOCIATE_PROFESSORS_NEEDED"
  | "ASSISTANT_PROFESSORS_NEEDED";

/** NOTHING_TO_DIVIDE_BY: the figure is there and is 0, so the year has no rate. For seats without a programme named, all of them together are 0. */
export type NbaMissing = { year: number; figure: NbaFigureCode; programmeId?: string; why: "NOT_RECORDED" | "NOTHING_TO_DIVIDE_BY" };
/** Said beside the mark, which stands: a figure the college left blank (null), or how many degrees are not said. */
export type NbaNote = { year: number; figure: NbaFigureCode; value: number | null };
/** One year's sum, or the last step over all of them (`year` null). `result` is null for a year with a figure missing, or with students and no teacher, and for the years of 5.3, whose sum is made once over their averages. */
export type NbaWorkingLine = { year: number | null; parts: Partial<Record<NbaPart, number>>; result: number | null };

export type NbaWorkedItem = {
  item: string;
  /** To two decimals. Null is OPEN, and only null is. */
  marks: number | null;
  /** The most the item can bring. */
  most: number;
  /** What the marks are given for, NOT rounded: round it to print it, and never choose a step by the printed number. Null when open, and when there are students and no teacher. */
  figure: number | null;
  /** marks = figure × factor, at most `most`; null where the marks go by the item's own steps. */
  factor: number | null;
  missing: NbaMissing[];
  notes: NbaNote[];
  working: NbaWorkingLine[];
};

const PERCENT = 100;
/** The small allowance is for the machine's own arithmetic, as in bandMarks. */
const round2 = (n: number) => Math.round((n + 1e-9) * 100) / 100;
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const isFigure = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/* -------------------------------------------------------------------------- */
/* Which years                                                                 */
/* -------------------------------------------------------------------------- */

const back = (from: number, yearsBack: readonly number[]) => yearsBack.map((b) => from - b);
/** The batches that finished last: with four years of study the batch that finished in 2026 entered in 2022. */
const finishedBatches = (format: NbaFormat, reportYear: number, batchesBack: readonly number[]) =>
  back(reportYear - Math.max(...NBA_RULES[format].studentsPerTeacher.ugYearsOfStudy), batchesBack);

export type NbaPerformanceItem = "4.3" | "4.4" | "4.5";
export type NbaProgrammeItem = "4.1" | "4.2" | NbaPerformanceItem | "4.6" | "5.1" | "5.2" | "5.3" | "5.4" | "5.5";

/** The years whose figures each item reads: for 4.1, 4.2 and 4.6 the years of entry, for the others academic years. The seats behind 5.1, 5.2, 5.3 and 5.5 are those of nbaSeatYears for each year named here. */
export function nbaYearsRead(format: NbaFormat, reportYear: number): Record<NbaProgrammeItem | "9.1", number[]> {
  const r = NBA_RULES[format];
  const performanceYears = () => back(reportYear, r.performance.yearsBack);
  return {
    "4.1": back(reportYear, r.enrolment.yearsBack),
    "4.2": finishedBatches(format, reportYear, r.passingInTime.batchesBack),
    "4.3": performanceYears(),
    "4.4": performanceYears(),
    "4.5": performanceYears(),
    "4.6": finishedBatches(format, reportYear, r.placement.batchesBack),
    "5.1": back(reportYear, r.studentsPerTeacher.yearsBack),
    "5.2": back(reportYear, r.qualification.yearsBack),
    "5.3": back(reportYear, r.ranks.yearsBack),
    "5.4": back(reportYear, r.visiting.yearsBack),
    "5.5": back(reportYear, r.stayingOn.yearsBack),
    "9.1": back(reportYear, r.firstYearTeachers.yearsBack),
  };
}

const yearsOfStudy = (format: NbaFormat, level: NbaProgramme["level"]) =>
  level === "PG" ? NBA_RULES[format].studentsPerTeacher.pgYearsOfStudy : NBA_RULES[format].studentsPerTeacher.ugYearsOfStudy;
/** The years of entry of the students counted in an academic year: those in their second year in 2026-27 entered in 2025. */
export const nbaSeatYears = (format: NbaFormat, level: NbaProgramme["level"], year: number): number[] => yearsOfStudy(format, level).map((k) => year - (k - 1));

/* -------------------------------------------------------------------------- */
/* Reading the figures, and closing an item                                    */
/* -------------------------------------------------------------------------- */

/** What one item found missing and has to say, gathered over its years so that all of it is named at once. */
class Gathered {
  readonly missing: NbaMissing[] = [];
  readonly notes: NbaNote[] = [];

  miss(m: NbaMissing): void {
    if (!this.missing.some((x) => x.year === m.year && x.figure === m.figure && x.programmeId === m.programmeId)) this.missing.push(m);
  }

  /** The figures asked for, or null when one of them is missing. */
  need<C extends NbaFigureCode>(byYear: NbaByYear, year: number, figures: readonly C[], programmeId?: string): Record<C, number> | null {
    const out = {} as Record<C, number>;
    let all = true;
    for (const figure of figures) {
      const v = byYear[year]?.[figure];
      if (isFigure(v)) out[figure] = v;
      else {
        all = false;
        this.miss({ year, figure, ...(programmeId === undefined ? {} : { programmeId }), why: "NOT_RECORDED" });
      }
    }
    return all ? out : null;
  }

  /** A figure that only the college can state and that is taken off: left blank, nothing is taken off and the report says "not stated". */
  stated<C extends "MOVED_OUT" | "LEFT_WITH_CERTIFICATE">(byYear: NbaByYear, year: number, figure: C): number {
    const v = byYear[year]?.[figure];
    if (isFigure(v)) return v;
    this.notes.push({ year, figure, value: null });
    return 0;
  }
}

/** By a factor, or by the item's own steps. `figure` null is OPEN. An endless figure (students and no teacher) reaches no step and is not printed. */
function close(format: NbaFormat, item: string, g: Gathered, working: NbaWorkingLine[], figure: number | null, factor: number | null): NbaWorkedItem {
  const { marks: most, bands } = nbaItem(format, item)!;
  const base = { item, most, factor, missing: g.missing, notes: g.notes, working };
  if (figure === null || g.missing.length > 0) return { ...base, marks: null, figure: null };
  const marks = factor !== null ? figure * factor : bands ? bandMarks(bands, figure) : 0;
  return { ...base, marks: round2(Math.min(most, marks)), figure: Number.isFinite(figure) ? figure : null };
}

/** The mean of the years, only when every year has its result. */
const meanOf = (working: readonly NbaWorkingLine[]): number | null => {
  const results = working.map((w) => w.result).filter((x): x is number => x !== null);
  return results.length > 0 && results.length === working.length ? mean(results) : null;
};

/* -------------------------------------------------------------------------- */
/* Criterion 4: the programme's own students                                   */
/* -------------------------------------------------------------------------- */

/** `beside`: the figure of the Board's second rule, printed on the same page and shown beside the mark, never used for it. Not rounded and not held at the item's marks. */
export type NbaEnrolment = NbaWorkedItem & { beside: number | null };

/** 4.1. `batches`: the programme's own, by year of entry. */
export function enrolment(format: NbaFormat, reportYear: number, batches: NbaByYear): NbaEnrolment {
  const g = new Gathered();
  const working = nbaYearsRead(format, reportYear)["4.1"].map((year): NbaWorkingLine => {
    const f = g.need(batches, year, ["APPROVED_SEATS", "FIRST_YEAR_ENTRANTS", "SUPERNUMERARY_ENTRANTS"]);
    const MOVED_OUT = g.stated(batches, year, "MOVED_OUT");
    if (!f) return { year, parts: {}, result: null };
    const ENTRANTS_COUNTED = Math.max(0, f.FIRST_YEAR_ENTRANTS + f.SUPERNUMERARY_ENTRANTS - MOVED_OUT);
    const parts = { ...f, MOVED_OUT, ENTRANTS_COUNTED };
    if (f.APPROVED_SEATS === 0) {
      g.miss({ year, figure: "APPROVED_SEATS", why: "NOTHING_TO_DIVIDE_BY" });
      return { year, parts, result: null };
    }
    return { year, parts, result: (ENTRANTS_COUNTED / f.APPROVED_SEATS) * PERCENT };
  });
  const a = close(format, "4.1", g, working, meanOf(working), null);
  return { ...a, beside: a.figure === null ? null : (NBA_RULES[format].enrolment.shownBesideMarksAt100Percent * a.figure) / PERCENT };
}

/** A batch's percentage: 4.2 and 4.6 both divide by the students, and never by fewer than the approved seats and all the lateral entrants. */
function batchRate(g: Gathered, year: number, parts: NbaWorkingLine["parts"], reached: number, students: number, seats: number, lateral: number): NbaWorkingLine {
  const DIVIDED_BY = Math.max(students, seats + lateral);
  if (DIVIDED_BY > 0) return { year, parts: { ...parts, DIVIDED_BY }, result: (reached / DIVIDED_BY) * PERCENT };
  g.miss({ year, figure: "APPROVED_SEATS", why: "NOTHING_TO_DIVIDE_BY" });
  return { year, parts: { ...parts, DIVIDED_BY }, result: null };
}

/** 4.2. A batch above 100 % goes into the mean as it is, as no limit is printed (NBA_OPEN_POINTS). */
export function passingInTime(format: NbaFormat, reportYear: number, batches: NbaByYear): NbaWorkedItem {
  const g = new Gathered();
  const working = nbaYearsRead(format, reportYear)["4.2"].map((year): NbaWorkingLine => {
    const f = g.need(batches, year, ["APPROVED_SEATS", "FIRST_YEAR_ENTRANTS", "SUPERNUMERARY_ENTRANTS", "LATERAL_ENTRANTS", "MULTIPLE_ENTRANTS", "GRADUATED_IN_TIME"]);
    const MOVED_OUT = g.stated(batches, year, "MOVED_OUT");
    const LEFT_WITH_CERTIFICATE = g.stated(batches, year, "LEFT_WITH_CERTIFICATE");
    if (!f) return { year, parts: {}, result: null };
    // "Separate division, if any": a college without one hands nothing in, and nothing is said of it.
    const division = batches[year]?.SEPARATE_DIVISION;
    const SEPARATE_DIVISION = isFigure(division) ? division : 0;
    const ADMITTED = Math.max(0, f.FIRST_YEAR_ENTRANTS + f.SUPERNUMERARY_ENTRANTS + f.LATERAL_ENTRANTS + f.MULTIPLE_ENTRANTS + SEPARATE_DIVISION - MOVED_OUT - LEFT_WITH_CERTIFICATE);
    return batchRate(g, year, { ...f, SEPARATE_DIVISION, MOVED_OUT, LEFT_WITH_CERTIFICATE, ADMITTED }, f.GRADUATED_IN_TIME, ADMITTED, f.APPROVED_SEATS, f.LATERAL_ENTRANTS);
  });
  return close(format, "4.2", g, working, meanOf(working), NBA_RULES[format].passingInTime.marksPerPercent);
}

/** The index of one year of study: the mean grade point of those who went on, times the share who did. The exam cell's page asks it too, so that the two give one number. */
export const performanceIndex = (f: { APPEARED: number; WENT_ON: number; MEAN_GRADE_POINT: number }): number => (f.MEAN_GRADE_POINT * f.WENT_ON) / f.APPEARED;

/** 4.3, 4.4 and 4.5: the first, second and third year of study. `years`: that year of study's own figures, by the academic year of the results. Who went on is `proceeded` in the contracts. */
export function performance(format: NbaFormat, item: NbaPerformanceItem, reportYear: number, years: NbaByYear): NbaWorkedItem {
  const g = new Gathered();
  const working = nbaYearsRead(format, reportYear)[item].map((year): NbaWorkingLine => {
    const f = g.need(years, year, ["APPEARED", "WENT_ON"]);
    if (!f) return { year, parts: {}, result: null };
    if (f.APPEARED === 0) {
      g.miss({ year, figure: "APPEARED", why: "NOTHING_TO_DIVIDE_BY" });
      return { year, parts: f, result: null };
    }
    // Nobody went on, so nobody has a mean: the index is a real 0.
    if (f.WENT_ON === 0) return { year, parts: f, result: 0 };
    const m = g.need(years, year, ["MEAN_GRADE_POINT"]);
    return { year, parts: { ...f, ...m }, result: m && performanceIndex({ ...f, ...m }) };
  });
  return close(format, item, g, working, meanOf(working), NBA_RULES[format].performance.marksPerPoint);
}

/** 4.6. Placed, gone to higher study and in a business of their own, out of the final-year students. */
export function placement(format: NbaFormat, reportYear: number, batches: NbaByYear): NbaWorkedItem {
  const g = new Gathered();
  const working = nbaYearsRead(format, reportYear)["4.6"].map((year): NbaWorkingLine => {
    const f = g.need(batches, year, ["APPROVED_SEATS", "LATERAL_ENTRANTS", "FINAL_YEAR_STUDENTS", "PLACED", "HIGHER_STUDY", "OWN_BUSINESS"]);
    if (!f) return { year, parts: {}, result: null };
    return batchRate(g, year, f, f.PLACED + f.HIGHER_STUDY + f.OWN_BUSINESS, f.FINAL_YEAR_STUDENTS, f.APPROVED_SEATS, f.LATERAL_ENTRANTS);
  });
  return close(format, "4.6", g, working, meanOf(working), NBA_RULES[format].placement.marksPerPercent);
}

/* -------------------------------------------------------------------------- */
/* The students a department is counted for                                    */
/* -------------------------------------------------------------------------- */

/** One year of study of one programme in the table under 5.1. `batch` is its year of entry; lateral entrants above the limit are not counted. */
export type NbaStudentsLine = { programmeId: string; yearOfStudy: number; batch: number; approvedSeats: number; lateralEntrants: number; lateralCounted: number; counted: number };
/** `students` null: a figure is missing, or there are no seats at all. */
export type NbaStudents = { students: number | null; missing: NbaMissing[]; lines: NbaStudentsLine[] };

/**
 * The Board's S for an academic year: approved seats, not heads, of the years of study the format names, with lateral
 * entrants up to the format's share of the seats. Hand in engineering programmes only; a B.E. and the department's own
 * M.Tech. both. Supernumerary students are not in it, by the Board's own words.
 */
export function studentsCounted(format: NbaFormat, programmes: readonly NbaProgramme[], year: number): NbaStudents {
  const g = new Gathered();
  const atMost = NBA_RULES[format].studentsPerTeacher.lateralAtMostPercentOfSeats;
  const lines: NbaStudentsLine[] = [];
  for (const p of programmes)
    for (const yearOfStudy of yearsOfStudy(format, p.level)) {
      const batch = year - (yearOfStudy - 1);
      const seats = g.need(p.batches, batch, ["APPROVED_SEATS"], p.id);
      const lateral = p.level === "PG" ? { LATERAL_ENTRANTS: 0 } : g.need(p.batches, batch, ["LATERAL_ENTRANTS"], p.id);
      if (!seats || !lateral) continue;
      const lateralCounted = Math.min(lateral.LATERAL_ENTRANTS, (seats.APPROVED_SEATS * atMost) / PERCENT);
      lines.push({ programmeId: p.id, yearOfStudy, batch, approvedSeats: seats.APPROVED_SEATS, lateralEntrants: lateral.LATERAL_ENTRANTS, lateralCounted, counted: seats.APPROVED_SEATS + lateralCounted });
    }
  const students = lines.reduce((n, l) => n + l.counted, 0);
  if (g.missing.length === 0 && students === 0) g.miss({ year, figure: "APPROVED_SEATS", why: "NOTHING_TO_DIVIDE_BY" });
  return { students: g.missing.length > 0 ? null : students, missing: g.missing, lines };
}

/** The students of a year and the teachers required for them, not rounded to whole teachers: the Board prints RF = S/20. */
function needed(format: NbaFormat, g: Gathered, programmes: readonly NbaProgramme[], year: number): { STUDENTS_COUNTED: number; TEACHERS_NEEDED: number } | null {
  const s = studentsCounted(format, programmes, year);
  for (const m of s.missing) g.miss(m);
  return s.students === null ? null : { STUDENTS_COUNTED: s.students, TEACHERS_NEEDED: s.students / NBA_RULES[format].studentsToOneTeacherRequired };
}

/* -------------------------------------------------------------------------- */
/* Criterion 5: teachers                                                       */
/* -------------------------------------------------------------------------- */

/**
 * 5.1. `programmes`: the department's engineering programmes and the allied ones. `teachers`, here and below, by
 * academic year: those who count for the report, chosen by the caller. The mean is of the three ratios.
 */
export function studentsPerTeacher(format: NbaFormat, reportYear: number, programmes: readonly NbaProgramme[], teachers: NbaByYear): NbaWorkedItem {
  const g = new Gathered();
  const ratios: number[] = [];
  const years = nbaYearsRead(format, reportYear)["5.1"];
  const working = years.map((year): NbaWorkingLine => {
    const n = needed(format, g, programmes, year);
    const f = g.need(teachers, year, ["TEACHERS"]);
    if (!n || !f) return { year, parts: { ...(n && { STUDENTS_COUNTED: n.STUDENTS_COUNTED }), ...f }, result: null };
    const ratio = f.TEACHERS === 0 ? Number.POSITIVE_INFINITY : n.STUDENTS_COUNTED / f.TEACHERS;
    ratios.push(ratio);
    return { year, parts: { STUDENTS_COUNTED: n.STUDENTS_COUNTED, ...f }, result: Number.isFinite(ratio) ? ratio : null };
  });
  return close(format, "5.1", g, working, ratios.length === years.length ? mean(ratios) : null, null);
}

/** 5.2. MASTERS_NOT_SAID teachers bring no points, and their number is said beside the mark. */
export function qualification(format: NbaFormat, reportYear: number, programmes: readonly NbaProgramme[], teachers: NbaByYear): NbaWorkedItem {
  const g = new Gathered();
  const r = NBA_RULES[format].qualification;
  const working = nbaYearsRead(format, reportYear)["5.2"].map((year): NbaWorkingLine => {
    const n = needed(format, g, programmes, year);
    const f = g.need(teachers, year, ["DOCTORATES", "ENGINEERING_MASTERS"]);
    const notSaid = teachers[year]?.MASTERS_NOT_SAID;
    if (isFigure(notSaid) && notSaid > 0) g.notes.push({ year, figure: "MASTERS_NOT_SAID", value: notSaid });
    const result = n && f && (r.factor * (r.perDoctorate * f.DOCTORATES + r.perMasters * f.ENGINEERING_MASTERS)) / n.TEACHERS_NEEDED;
    return { year, parts: { ...n, ...f }, result };
  });
  return close(format, "5.2", g, working, meanOf(working), 1);
}

/** 5.3. The numbers required and present are averaged first, and the shares taken from the averages: the last working line. */
export function ranks(format: NbaFormat, reportYear: number, programmes: readonly NbaProgramme[], teachers: NbaByYear): NbaWorkedItem {
  const g = new Gathered();
  const r = NBA_RULES[format].ranks;
  const allShares = r.sharesRequired.reduce((a, b) => a + b, 0);
  const present = ["PROFESSORS", "ASSOCIATE_PROFESSORS", "ASSISTANT_PROFESSORS"] as const;
  const required = ["PROFESSORS_NEEDED", "ASSOCIATE_PROFESSORS_NEEDED", "ASSISTANT_PROFESSORS_NEEDED"] as const;
  const working = nbaYearsRead(format, reportYear)["5.3"].map((year): NbaWorkingLine => {
    const n = needed(format, g, programmes, year);
    const f = g.need(teachers, year, present);
    const shares = n && Object.fromEntries(required.map((name, i) => [name, (n.TEACHERS_NEEDED * r.sharesRequired[i]!) / allShares]));
    return { year, parts: { ...n, ...shares, ...f }, result: null };
  });
  if (g.missing.length > 0) return close(format, "5.3", g, working, null, r.factor);
  const average = (part: NbaPart) => mean(working.map((w) => w.parts[part]!));
  const averages: NbaWorkingLine["parts"] = Object.fromEntries([...required, ...present].map((part) => [part, average(part)]));
  const nobodySenior = averages.PROFESSORS === 0 && averages.ASSOCIATE_PROFESSORS === 0;
  const figure = nobodySenior ? 0 : present.reduce((sum, part, i) => sum + (r.weights[i]! * averages[part]!) / averages[required[i]!]!, 0);
  return close(format, "5.3", g, [...working, { year: null, parts: averages, result: figure }], figure, r.factor);
}

/** 5.4, from hours the college types. The last working line is the mark for having visiting teachers at all. */
export function visiting(format: NbaFormat, reportYear: number, teachers: NbaByYear): NbaWorkedItem {
  const g = new Gathered();
  const r = NBA_RULES[format].visiting;
  const working = nbaYearsRead(format, reportYear)["5.4"].map((year): NbaWorkingLine => {
    const f = g.need(teachers, year, ["VISITING_HOURS"]);
    return { year, parts: { ...f }, result: f && (f.VISITING_HOURS >= r.hoursAYear ? r.marksPerYear : 0) };
  });
  if (g.missing.length > 0) return close(format, "5.4", g, working, null, 1);
  const hours = working.reduce((n, w) => n + w.parts.VISITING_HOURS!, 0);
  working.push({ year: null, parts: { VISITING_HOURS: hours }, result: hours > 0 ? r.marksForHavingAny : 0 });
  return close(format, "5.4", g, working, working.reduce((n, w) => n + w.result!, 0), 1);
}

/**
 * 5.5. Where the format leaves allied departments out (countsAlliedDepartments), their programmes are dropped here; the
 * teachers by length of service must then be the department's own too, which only the caller can see to.
 */
export function stayingOn(format: NbaFormat, reportYear: number, programmes: readonly NbaProgramme[], teachers: NbaByYear): NbaWorkedItem {
  const g = new Gathered();
  const r = NBA_RULES[format].stayingOn;
  const counted = programmes.filter((p) => r.countsAlliedDepartments || !p.allied);
  const service = ["SERVICE_UNDER_1", "SERVICE_1_TO_2", "SERVICE_2_TO_3", "SERVICE_3_TO_4", "SERVICE_OVER_4"] as const;
  const working = nbaYearsRead(format, reportYear)["5.5"].map((year): NbaWorkingLine => {
    const n = needed(format, g, counted, year);
    const f = g.need(teachers, year, service);
    const weighed = f && service.reduce((sum, code, i) => sum + r.weightsByService[i]! * f[code], 0);
    return { year, parts: { ...n, ...f }, result: n && weighed !== null ? Math.min(r.mostAYear, (r.factor * weighed) / n.TEACHERS_NEEDED) : null };
  });
  return close(format, "5.5", g, working, meanOf(working), 1);
}

/* -------------------------------------------------------------------------- */
/* Criterion 9: the college's first year                                       */
/* -------------------------------------------------------------------------- */

/** 9.1, from teachers the college types. `programmes`: every engineering programme of the college; first-year seats of the UG ones are counted, whichever department's they are. */
export function firstYearTeachers(format: NbaFormat, reportYear: number, programmes: readonly NbaProgramme[], teachers: NbaByYear): NbaWorkedItem {
  const g = new Gathered();
  const r = NBA_RULES[format].firstYearTeachers;
  const ug = programmes.filter((p) => p.level === "UG");
  const working = nbaYearsRead(format, reportYear)["9.1"].map((year): NbaWorkingLine => {
    const seats = ug.map((p) => g.need(p.batches, year, ["APPROVED_SEATS"], p.id));
    const f = g.need(teachers, year, ["FIRST_YEAR_SCIENCE_TEACHERS", "FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS"]);
    if (!f || seats.includes(null)) return { year, parts: { ...f }, result: null };
    const APPROVED_SEATS = seats.reduce((n, s) => n + s!.APPROVED_SEATS, 0);
    if (APPROVED_SEATS === 0) {
      g.miss({ year, figure: "APPROVED_SEATS", why: "NOTHING_TO_DIVIDE_BY" });
      return { year, parts: { ...f, APPROVED_SEATS }, result: null };
    }
    const TEACHERS_NEEDED = APPROVED_SEATS / NBA_RULES[format].studentsToOneTeacherRequired;
    const weighed = r.scienceWeight * f.FIRST_YEAR_SCIENCE_TEACHERS + r.engineeringScienceWeight * f.FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS;
    return { year, parts: { ...f, APPROVED_SEATS, TEACHERS_NEEDED }, result: (weighed / TEACHERS_NEEDED) * PERCENT };
  });
  return close(format, "9.1", g, working, meanOf(working), null);
}

/* -------------------------------------------------------------------------- */
/* A programme's items together                                                */
/* -------------------------------------------------------------------------- */

/** `programmes` holds the programme itself (`programmeId`) with all its batches' figures, and the others its teachers teach. 9.1 is the college's and is asked by itself. */
export type NbaProgrammeFigures = {
  programmeId: string;
  programmes: readonly NbaProgramme[];
  performance: Record<NbaPerformanceItem, NbaByYear>;
  teachers: NbaByYear;
};

/** THE ONE PLACE a programme's worked marks are put together: the report and the "what if" both ask it, so that they give one number. */
export function nbaProgrammeMarks(format: NbaFormat, reportYear: number, f: NbaProgrammeFigures): Record<Exclude<NbaProgrammeItem, "4.1">, NbaWorkedItem> & { "4.1": NbaEnrolment } {
  const own = f.programmes.find((p) => p.id === f.programmeId)?.batches ?? {};
  return {
    "4.1": enrolment(format, reportYear, own),
    "4.2": passingInTime(format, reportYear, own),
    "4.3": performance(format, "4.3", reportYear, f.performance["4.3"]),
    "4.4": performance(format, "4.4", reportYear, f.performance["4.4"]),
    "4.5": performance(format, "4.5", reportYear, f.performance["4.5"]),
    "4.6": placement(format, reportYear, own),
    "5.1": studentsPerTeacher(format, reportYear, f.programmes, f.teachers),
    "5.2": qualification(format, reportYear, f.programmes, f.teachers),
    "5.3": ranks(format, reportYear, f.programmes, f.teachers),
    "5.4": visiting(format, reportYear, f.teachers),
    "5.5": stayingOn(format, reportYear, f.programmes, f.teachers),
  };
}
