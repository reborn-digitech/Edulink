import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { NBA_FORMATS, NBA_ITEMS, nbaItem } from "@edulink/contracts";
import * as rules from "@/lib/nba-rules";
import type { NbaByYear, NbaFigureCode, NbaProgramme, NbaProgrammeFigures, NbaYearFigures } from "@/lib/nba-rules";

/**
 * GAP PIECE "INDICES" (23 December 2026): the worked marks of Criteria 4, 5 and 9 in the Board's two present formats.
 * The figures are those of section 8 of the design, worked by hand there, and the Board's own examples. No database.
 *
 * Every report here is for 2026-27: the years counted back are 2026, 2025 and 2024 (or 2025, 2024 and 2023), and the
 * last three batches that finished entered in 2022, 2021 and 2020.
 */

const YEAR = 2026;
const T1 = "TIER1_2024" as const;
const T2 = "TIER2_2025" as const;
const each = NBA_FORMATS.map((f) => [f] as const);
const two = (n: number | null) => (n === null ? null : n.toFixed(2));
const span = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** The same figures in every year named. */
const alike = (years: readonly number[], figures: NbaYearFigures): NbaByYear => Object.fromEntries(years.map((y) => [y, figures]));
const programme = (id: string, seats: number, more: Partial<NbaProgramme> = {}): NbaProgramme => ({
  id,
  level: "UG",
  allied: false,
  batches: alike(span(2018, 2026), { APPROVED_SEATS: seats, LATERAL_ENTRANTS: 0 }),
  ...more,
});
const without = (byYear: NbaByYear, year: number, figure: NbaFigureCode): NbaByYear => ({ ...byYear, [year]: { ...byYear[year], [figure]: null } });

/** 60 seats in each of three years of study: 180 students, 9 teachers required. */
const BE = programme("be", 60);

describe("4.1, enrolment in the first year", () => {
  const batch = (seats: number, entrants: number): NbaYearFigures => ({ APPROVED_SEATS: seats, FIRST_YEAR_ENTRANTS: entrants, SUPERNUMERARY_ENTRANTS: 0, MOVED_OUT: 0 });

  it.each(each)("%s, case 1: 60 of 60 in all three years is 100 %, 20 marks; an M.Tech beside it plays no part", (format) => {
    expect(rules.enrolment(format, YEAR, alike([2024, 2025, 2026], batch(60, 60)))).toMatchObject({ item: "4.1", marks: 20, most: 20, figure: 100, missing: [] });
  });

  it.each(each)("%s, case 2: 106, 90 and 125 of 120 is 89.17 %, 17 marks, and the Board's second rule 17.83 beside", (format) => {
    const a = rules.enrolment(format, YEAR, { 2026: batch(120, 106), 2025: batch(120, 90), 2024: batch(120, 125) });
    expect([two(a.figure), a.marks, two(a.beside)]).toEqual(["89.17", 17, "17.83"]);
    expect(a.working.map((w) => [w.year, two(w.result)])).toEqual([[2026, "88.33"], [2025, "75.00"], [2024, "104.17"]]);
    expect(a.working[0]!.parts).toEqual({ APPROVED_SEATS: 120, FIRST_YEAR_ENTRANTS: 106, SUPERNUMERARY_ENTRANTS: 0, MOVED_OUT: 0, ENTRANTS_COUNTED: 106 });
  });

  it("the step is chosen before rounding: 89.996 % prints as 90.00 and gives 17; exactly 90 gives 20", () => {
    const near = rules.enrolment(T1, YEAR, alike([2024, 2025, 2026], batch(100_000, 89_996)));
    expect([two(near.figure), near.marks]).toEqual(["90.00", 17]);
    expect(rules.enrolment(T1, YEAR, { 2026: batch(10, 9), 2025: batch(10, 8), 2024: batch(10, 10) }).marks).toBe(20);
  });

  it("supernumerary entrants are added and those who moved out taken off", () => {
    const row = { APPROVED_SEATS: 100, FIRST_YEAR_ENTRANTS: 82, SUPERNUMERARY_ENTRANTS: 3, MOVED_OUT: 6 };
    expect(rules.enrolment(T1, YEAR, alike([2024, 2025, 2026], row))).toMatchObject({ figure: 79, marks: 14, notes: [] });
  });

  it("moved out left blank: worked out, and the year is named as not stated", () => {
    const a = rules.enrolment(T1, YEAR, without(alike([2024, 2025, 2026], batch(60, 60)), 2025, "MOVED_OUT"));
    expect(a.marks).toBe(20);
    expect(a.notes).toEqual([{ year: 2025, figure: "MOVED_OUT", value: null }]);
  });

  it("case 14: no letter for 2024 leaves the item open and names 2024; it is not 0, and not the mean of the other two", () => {
    const a = rules.enrolment(T1, YEAR, without(alike([2024, 2025, 2026], batch(120, 120)), 2024, "APPROVED_SEATS"));
    expect(a).toMatchObject({ marks: null, most: 20, figure: null, beside: null, missing: [{ year: 2024, figure: "APPROVED_SEATS", why: "NOT_RECORDED" }] });
    expect(a.working.map((w) => [w.year, w.result])).toEqual([[2026, 100], [2025, 100], [2024, null]]);
  });

  it("no seats approved in a year: nothing to divide by, open and named", () => {
    const a = rules.enrolment(T1, YEAR, { ...alike([2025, 2026], batch(120, 120)), 2024: batch(0, 0) });
    expect([a.marks, a.missing]).toEqual([null, [{ year: 2024, figure: "APPROVED_SEATS", why: "NOTHING_TO_DIVIDE_BY" }]]);
  });
});

describe("4.2, passing in time, and 4.6, placement", () => {
  const batch = (first: number, lateral: number, graduated: number, went: number): NbaYearFigures => ({
    APPROVED_SEATS: 120, FIRST_YEAR_ENTRANTS: first, SUPERNUMERARY_ENTRANTS: 0, MOVED_OUT: 0, LATERAL_ENTRANTS: lateral, MULTIPLE_ENTRANTS: 0, LEFT_WITH_CERTIFICATE: 0,
    GRADUATED_IN_TIME: graduated, FINAL_YEAR_STUDENTS: first + lateral, PLACED: went, HIGHER_STUDY: 0, OWN_BUSINESS: 0,
  });
  const batches = { 2022: batch(114, 12, 103, 68), 2021: batch(76, 28, 96, 53), 2020: batch(125, 12, 137, 96) };

  it.each(each)("%s, case 3: 103 of 132, 96 of 148 and 137 of 137 is 12.14 marks", (format) => {
    // The design prints the mean as 80.96, taken from the three rates already rounded; unrounded it is 80.965, and the mark is the same.
    const a = rules.passingInTime(format, YEAR, batches);
    expect(a.working.map((w) => [w.year, w.parts.ADMITTED, w.parts.DIVIDED_BY, two(w.result)])).toEqual([[2022, 126, 132, "78.03"], [2021, 104, 148, "64.86"], [2020, 137, 137, "100.00"]]);
    expect([two(a.figure), a.factor, a.marks]).toEqual(["80.97", 0.15, 12.14]);
  });

  it.each(each)("%s, case 4: 36 of 60 seats is 60 %, 9 marks, though only 45 were admitted", (format) => {
    const row = { ...batch(45, 0, 36, 0), APPROVED_SEATS: 60 };
    const a = rules.passingInTime(format, YEAR, alike([2020, 2021, 2022], row));
    expect([a.figure, a.marks]).toEqual([60, 9]);
  });

  it.each(each)("%s, case 5: 68 of 132, 53 of 148 and 96 of 137 gives 15.74 marks", (format) => {
    const a = rules.placement(format, YEAR, batches);
    expect(a.working.map((w) => two(w.result))).toEqual(["51.52", "35.81", "70.07"]);
    expect([two(a.figure), a.marks, a.most]).toEqual(["52.47", 15.74, 30]);
  });

  it("placed, higher study and own business are added", () => {
    const row = { ...batch(120, 0, 0, 40), HIGHER_STUDY: 15, OWN_BUSINESS: 5 };
    expect(rules.placement(T1, YEAR, alike([2020, 2021, 2022], row))).toMatchObject({ figure: 50, marks: 15 });
  });

  it("multiple entry, a separate division and multiple exit: the Board's own example, 120 + 11 + 4 - 1 admitted", () => {
    const row = { ...batch(120, 11, 124, 0), MULTIPLE_ENTRANTS: 4, LEFT_WITH_CERTIFICATE: 1 };
    expect(rules.passingInTime(T1, YEAR, alike([2020, 2021, 2022], row)).working[0]!.parts).toMatchObject({ ADMITTED: 134, DIVIDED_BY: 134 });
    expect(rules.passingInTime(T1, YEAR, alike([2020, 2021, 2022], { ...row, SEPARATE_DIVISION: 30 })).working[0]!.parts).toMatchObject({ ADMITTED: 164 });
  });

  it("4.2 adds supernumerary entrants and takes off those who moved out: 130 + 5 - 3 is 132", () => {
    const row = { ...batch(130, 0, 99, 0), SUPERNUMERARY_ENTRANTS: 5, MOVED_OUT: 3 };
    expect(rules.passingInTime(T1, YEAR, alike([2020, 2021, 2022], row))).toMatchObject({ figure: 75, marks: 11.25, notes: [] });
  });

  it("no seats and no students in a batch: nothing to divide by, open and named", () => {
    const none = { ...batches, 2021: { ...batch(0, 0, 0, 0), APPROVED_SEATS: 0 } };
    for (const a of [rules.passingInTime(T1, YEAR, none), rules.placement(T1, YEAR, none)])
      expect([a.marks, a.missing]).toEqual([null, [{ year: 2021, figure: "APPROVED_SEATS", why: "NOTHING_TO_DIVIDE_BY" }]]);
  });

  it("a batch above 100 % goes into the mean as it is, and the marks stay at the item's most", () => {
    const over = { ...batch(120, 0, 138, 0) };
    const a = rules.passingInTime(T2, YEAR, alike([2020, 2021, 2022], over));
    expect([two(a.figure), a.marks]).toEqual(["115.00", 15]);
    expect(rules.passingInTime(T2, YEAR, { ...alike([2020, 2021], batch(120, 0, 108, 0)), 2022: over }).marks).toBe(14.75);
  });

  it("an open year is named by the year the batch entered; who left with a certificate, not stated, is only noted", () => {
    const a = rules.passingInTime(T1, YEAR, without(without(batches, 2021, "GRADUATED_IN_TIME"), 2020, "LEFT_WITH_CERTIFICATE"));
    expect([a.marks, a.missing, a.notes]).toEqual([null, [{ year: 2021, figure: "GRADUATED_IN_TIME", why: "NOT_RECORDED" }], [{ year: 2020, figure: "LEFT_WITH_CERTIFICATE", value: null }]]);
    expect(rules.placement(T1, YEAR, without(batches, 2022, "LATERAL_ENTRANTS"))).toMatchObject({ marks: null, missing: [{ year: 2022, figure: "LATERAL_ENTRANTS" }] });
  });
});

describe("4.3, 4.4 and 4.5, how a year of study did", () => {
  const row = { APPEARED: 10, WENT_ON: 8, MEAN_GRADE_POINT: 7.5 };
  it.each(each)("%s, case 6: 8 of 10 went on with a mean of 7.5: the index is 6.0, and 6 marks for each of the three", (format) => {
    for (const item of ["4.3", "4.4", "4.5"] as const) {
      const a = rules.performance(format, item, YEAR, alike([2023, 2024, 2025], row));
      expect(a).toMatchObject({ item, most: 10, figure: 6, marks: 6, missing: [] });
      expect(a.working.map((w) => w.year)).toEqual([2025, 2024, 2023]);
    }
  });
  it("nobody went on: 0 for that year, and no mean is asked for", () => {
    const a = rules.performance(T1, "4.3", YEAR, { ...alike([2024, 2025], row), 2023: { APPEARED: 10, WENT_ON: 0, MEAN_GRADE_POINT: null } });
    expect(a).toMatchObject({ marks: 4, missing: [] });
  });
  it("nobody appeared: nothing to divide by, open and named", () => {
    const a = rules.performance(T1, "4.4", YEAR, { ...alike([2024, 2025], row), 2023: { APPEARED: 0, WENT_ON: 0, MEAN_GRADE_POINT: null } });
    expect([a.marks, a.missing]).toEqual([null, [{ year: 2023, figure: "APPEARED", why: "NOTHING_TO_DIVIDE_BY" }]]);
  });
});

describe("5.1, students to a teacher", () => {
  const eight = alike([2024, 2025, 2026], { TEACHERS: 8 });

  it.each(each)("%s, cases 7 and 22: 180 to 8 is 22.5, 14 marks", (format) => {
    expect(rules.studentsPerTeacher(format, YEAR, [BE], eight)).toMatchObject({ item: "5.1", most: 30, figure: 22.5, marks: 14, missing: [] });
  });

  it.each(each)("%s, case 7: with an M.Tech of 30 seats 240 to 8 is 30, and 0 marks", (format) => {
    const a = rules.studentsPerTeacher(format, YEAR, [BE, programme("mtech", 30, { level: "PG" })], eight);
    expect([a.figure, a.marks, a.missing]).toEqual([30, 0, []]);
    expect(a.working[0]!.parts).toEqual({ STUDENTS_COUNTED: 240, TEACHERS: 8 });
  });

  it.each(each)("%s, the Board's example: 2,357, 2,345 and 2,307 students average 19.00, 18 marks and not 22", (format) => {
    const seats = { 2025: 757, 2024: 800, 2023: 800, 2022: 745, 2021: 762 };
    const all = programme("all", 0, { batches: Object.fromEntries(Object.entries(seats).map(([y, n]) => [y, { APPROVED_SEATS: n, LATERAL_ENTRANTS: 0 }])) });
    const a = rules.studentsPerTeacher(format, YEAR, [all], { 2026: { TEACHERS: 120 }, 2025: { TEACHERS: 124 }, 2024: { TEACHERS: 125 } });
    expect(a.working.map((w) => [w.parts.STUDENTS_COUNTED, two(w.result)])).toEqual([[2357, "19.64"], [2345, "18.91"], [2307, "18.46"]]);
    expect([two(a.figure), a.marks]).toEqual(["19.00", 18]);
  });

  it("case 8: of 28 diploma entrants on 120 seats 12 count, 132 in all; the passing rate counts all 28", () => {
    const p = programme("be", 0, { batches: alike(span(2020, 2026), { APPROVED_SEATS: 120, LATERAL_ENTRANTS: 28 }) });
    const s = rules.studentsCounted(T1, [p], 2026);
    expect(s.students).toBe(396);
    expect(s.lines).toEqual([2, 3, 4].map((yearOfStudy) => ({ programmeId: "be", yearOfStudy, batch: 2027 - yearOfStudy, approvedSeats: 120, lateralEntrants: 28, lateralCounted: 12, counted: 132 })));
  });

  it("an M.Tech's second-year entrants are never asked for", () => {
    const pg = programme("mtech", 0, { level: "PG", batches: alike(span(2020, 2026), { APPROVED_SEATS: 30 }) });
    expect(rules.studentsCounted(T1, [pg], 2026)).toMatchObject({ students: 60, missing: [] });
  });

  it("students and no teacher: 0 marks, and no figure to print; not open, and never 30", () => {
    const a = rules.studentsPerTeacher(T1, YEAR, [BE], alike([2024, 2025, 2026], { TEACHERS: 0 }));
    expect([a.marks, a.figure, a.missing]).toEqual([0, null, []]);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
  });

  it("no students at all is not the best ratio: open", () => {
    const a = rules.studentsPerTeacher(T1, YEAR, [], eight);
    expect(a.marks).toBeNull();
    expect(a.missing.map((m) => [m.year, m.why])).toEqual([2026, 2025, 2024].map((y) => [y, "NOTHING_TO_DIVIDE_BY"]));
  });

  it("a missing letter is named once, with its programme and session, though three years rest on it", () => {
    const allied = programme("it", 60, { allied: true });
    const a = rules.studentsPerTeacher(T1, YEAR, [BE, { ...allied, batches: without(allied.batches, 2023, "APPROVED_SEATS") }], without(eight, 2024, "TEACHERS"));
    expect(a.marks).toBeNull();
    expect(a.missing).toEqual([
      { year: 2023, figure: "APPROVED_SEATS", programmeId: "it", why: "NOT_RECORDED" },
      { year: 2024, figure: "TEACHERS", why: "NOT_RECORDED" },
    ]);
  });
});

describe("5.2, degrees", () => {
  const points = (doctorates: number, masters: number, notSaid = 0): NbaYearFigures => ({ DOCTORATES: doctorates, ENGINEERING_MASTERS: masters, MASTERS_NOT_SAID: notSaid });
  const years = [2024, 2025, 2026];

  it.each(each)("%s, case 9: 2 doctorates and 6 M.Tech on 9 required is 12.22; one degree not said, 11.11 with a note", (format) => {
    expect(rules.qualification(format, YEAR, [BE], alike(years, points(2, 6)))).toMatchObject({ most: 25, marks: 12.22, notes: [] });
    const a = rules.qualification(format, YEAR, [BE], alike(years, points(2, 5, 1)));
    expect(a.marks).toBe(11.11);
    expect(a.notes).toEqual([2026, 2025, 2024].map((year) => ({ year, figure: "MASTERS_NOT_SAID", value: 1 })));
  });

  it.each(each)("%s, case 9: 44, 54 and 62 points is 12.22, 15.00 and 17.22: mean 14.81", (format) => {
    const a = rules.qualification(format, YEAR, [BE], { 2026: points(2, 6), 2025: points(3, 6), 2024: points(3, 8) });
    expect(a.working.map((w) => two(w.result))).toEqual(["12.22", "15.00", "17.22"]);
    expect([two(a.figure), a.marks]).toEqual(["14.81", 14.81]);
  });

  it("the mean is held at 25 and a single year is not: three years at 27 give 25; 27, 27 and 12 give 22", () => {
    // 200 students, 10 required: 108 points are 27 and 48 are 12.
    const p = { ...programme("be", 0), batches: { ...alike([2022, 2025], { APPROVED_SEATS: 60, LATERAL_ENTRANTS: 0 }), ...alike([2021, 2023, 2024], { APPROVED_SEATS: 70, LATERAL_ENTRANTS: 0 }) } };
    expect([2026, 2025, 2024].map((y) => rules.studentsCounted(T1, [p], y).students)).toEqual([200, 200, 200]);
    const [high, low] = [points(8, 7), points(4, 2)];
    expect(rules.qualification(T1, YEAR, [p], alike(years, high))).toMatchObject({ figure: 27, marks: 25 });
    expect(rules.qualification(T1, YEAR, [p], { 2026: high, 2025: high, 2024: low })).toMatchObject({ figure: 22, marks: 22 });
  });
});

describe("5.3, ranks", () => {
  const staff = (professors: number, associates: number, assistants: number): NbaYearFigures => ({ PROFESSORS: professors, ASSOCIATE_PROFESSORS: associates, ASSISTANT_PROFESSORS: assistants });
  const years = [2024, 2025, 2026];

  it.each(each)("%s, case 10: 1, 2 and 5 against 1, 2 and 6 is 24.17", (format) => {
    const a = rules.ranks(format, YEAR, [BE], alike(years, staff(1, 2, 5)));
    expect([a.marks, a.most, a.factor]).toEqual([24.17, 25, 12.5]);
    expect(a.working.at(-1)).toMatchObject({ year: null, parts: { PROFESSORS_NEEDED: 1, ASSOCIATE_PROFESSORS_NEEDED: 2, ASSISTANT_PROFESSORS_NEEDED: 6, PROFESSORS: 1, ASSOCIATE_PROFESSORS: 2, ASSISTANT_PROFESSORS: 5 } });
  });

  it.each(each)("%s, case 10: the numbers are averaged first, 0.67, 2 and 4, and give 19.17", (format) => {
    const a = rules.ranks(format, YEAR, [BE], { 2026: staff(0, 1, 3), 2025: staff(1, 2, 4), 2024: staff(1, 3, 5) });
    expect(a.marks).toBe(19.17);
    expect(two(a.working.at(-1)!.parts.PROFESSORS!)).toBe("0.67");
  });

  it("no professor and no associate in any year is 0, and not open; the Board's second case is held at 25", () => {
    expect(rules.ranks(T1, YEAR, [BE], alike(years, staff(0, 0, 12)))).toMatchObject({ marks: 0, missing: [] });
    expect(rules.ranks(T1, YEAR, [BE], alike(years, staff(1, 4, 8))).marks).toBe(25);
  });

  it("the example of the other Tier II copy follows the printed formula: 18.33", () => {
    const a = rules.ranks(T2, YEAR, [BE], { 2026: staff(0, 0, 9), 2025: staff(1, 1, 9), 2024: staff(1, 1, 9) });
    expect(a.marks).toBe(18.33);
  });
});

describe("5.4, visiting teachers", () => {
  const hours = (a: number, b: number, c: number): NbaByYear => ({ 2025: { VISITING_HOURS: a }, 2024: { VISITING_HOURS: b }, 2023: { VISITING_HOURS: c } });
  it.each(each)("%s: one mark for having them, and three for each year of 50 hours or more", (format) => {
    const marks = (h: NbaByYear) => rules.visiting(format, YEAR, h).marks;
    expect([marks(hours(50, 60, 120)), marks(hours(50, 49, 0)), marks(hours(10, 0, 0)), marks(hours(0, 0, 0))]).toEqual([10, 4, 1, 0]);
  });
  it("a year not typed leaves it open, also when the other two are typed", () => {
    expect(rules.visiting(T1, YEAR, without(hours(50, 50, 50), 2024, "VISITING_HOURS"))).toMatchObject({ marks: null, missing: [{ year: 2024, figure: "VISITING_HOURS" }] });
  });
});

describe("5.5, staying on", () => {
  const service = (...n: [number, number, number, number, number]): NbaYearFigures => ({ SERVICE_UNDER_1: n[0], SERVICE_1_TO_2: n[1], SERVICE_2_TO_3: n[2], SERVICE_3_TO_4: n[3], SERVICE_OVER_4: n[4] });

  it("case 11: 23 on 9 required is 6.39; Tier I counts back from last year, Tier II from this one", () => {
    const row = service(0, 1, 1, 0, 5);
    const one = rules.stayingOn(T1, YEAR, [BE], alike([2023, 2024, 2025], row));
    const second = rules.stayingOn(T2, YEAR, [BE], alike([2024, 2025, 2026], row));
    expect([one.marks, second.marks]).toEqual([6.39, 6.39]);
    expect([one, second].map((a) => a.working.map((w) => w.year))).toEqual([[2025, 2024, 2023], [2026, 2025, 2024]]);
    expect(rules.stayingOn(T1, YEAR, [BE], alike([2024, 2025, 2026], row))).toMatchObject({ marks: null, missing: expect.arrayContaining([{ year: 2023, figure: "SERVICE_OVER_4", why: "NOT_RECORDED" }]) });
  });

  it("allied departments are required for in Tier I and left out in Tier II", () => {
    const both = [BE, programme("it", 60, { allied: true })];
    const row = alike(span(2023, 2026), service(0, 1, 1, 0, 5));
    expect(rules.stayingOn(T1, YEAR, both, row).working[0]!.parts.TEACHERS_NEEDED).toBe(18);
    expect(rules.stayingOn(T2, YEAR, both, row).working[0]!.parts.TEACHERS_NEEDED).toBe(9);
  });

  it("each year is held at 10 before the mean: 12.50, 10 and 5 are 8.33 and not 9.17", () => {
    // 80 students, 4 required: 20 points are 12.50, 16 are 10 and 8 are 5.
    const p = programme("mtech", 40, { level: "PG" });
    const a = rules.stayingOn(T1, YEAR, [p], { 2025: service(0, 0, 0, 0, 5), 2024: service(0, 0, 0, 0, 4), 2023: service(3, 0, 0, 0, 2) });
    expect([a.working.map((w) => w.result), a.marks]).toEqual([[10, 10, 5], 8.33]);
  });
});

describe("9.1, first-year teachers of the whole college", () => {
  const years = [2024, 2025, 2026];
  const staff = alike(years, { FIRST_YEAR_SCIENCE_TEACHERS: 12, FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS: 6 });
  const college = [programme("a", 180), programme("b", 120, { allied: true }), programme("mtech", 30, { level: "PG" })];

  it("case 12: 10.8 of 15 is 72 %: 3 marks in Tier I, 4 in Tier II; an M.Tech's seats are not first-year seats", () => {
    const [one, second] = [T1, T2].map((f) => rules.firstYearTeachers(f, YEAR, college, staff));
    expect([one!.marks, second!.marks, two(one!.figure), one!.working[0]!.parts.TEACHERS_NEEDED]).toEqual([3, 4, "72.00", 15]);
  });

  it("the Board's example with 0.2 in every line, as the formula prints it: 100, 88 and 70 is 86 %", () => {
    const p = programme("all", 300);
    const a = rules.firstYearTeachers(T1, YEAR, [{ ...p, batches: { ...p.batches, 2024: { APPROVED_SEATS: 240 } } }], {
      2026: { FIRST_YEAR_SCIENCE_TEACHERS: 18, FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS: 3 },
      2025: { FIRST_YEAR_SCIENCE_TEACHERS: 16, FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS: 2 },
      2024: { FIRST_YEAR_SCIENCE_TEACHERS: 10, FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS: 2 },
    });
    expect([two(a.figure), a.marks]).toEqual(["86.00", 4]);
  });

  it("no first-year seats in a year: nothing to divide by, open and named", () => {
    const p = programme("a", 180);
    const a = rules.firstYearTeachers(T1, YEAR, [{ ...p, batches: { ...p.batches, 2025: { APPROVED_SEATS: 0 } } }], staff);
    expect([a.marks, a.missing]).toEqual([null, [{ year: 2025, figure: "APPROVED_SEATS", why: "NOTHING_TO_DIVIDE_BY" }]]);
  });

  it("a letter missing for one programme leaves it open and names the programme", () => {
    const b = college[1]!;
    const a = rules.firstYearTeachers(T1, YEAR, [college[0]!, { ...b, batches: without(b.batches, 2025, "APPROVED_SEATS") }], staff);
    expect([a.marks, a.missing]).toEqual([null, [{ year: 2025, figure: "APPROVED_SEATS", programmeId: "b", why: "NOT_RECORDED" }]]);
  });
});

describe("a programme's marks put together", () => {
  const own = alike(span(2018, 2026), {
    APPROVED_SEATS: 60, FIRST_YEAR_ENTRANTS: 60, SUPERNUMERARY_ENTRANTS: 0, MOVED_OUT: 0, LATERAL_ENTRANTS: 0, MULTIPLE_ENTRANTS: 0, LEFT_WITH_CERTIFICATE: 0,
    GRADUATED_IN_TIME: 36, FINAL_YEAR_STUDENTS: 60, PLACED: 30, HIGHER_STUDY: 0, OWN_BUSINESS: 0,
  });
  const did = alike(span(2020, 2026), { APPEARED: 10, WENT_ON: 8, MEAN_GRADE_POINT: 7.5 });
  const figures: NbaProgrammeFigures = {
    programmeId: "be",
    programmes: [{ id: "be", level: "UG", allied: false, batches: own }],
    performance: { "4.3": did, "4.4": did, "4.5": did },
    teachers: alike(span(2020, 2026), {
      TEACHERS: 8, DOCTORATES: 2, ENGINEERING_MASTERS: 6, PROFESSORS: 1, ASSOCIATE_PROFESSORS: 2, ASSISTANT_PROFESSORS: 5, VISITING_HOURS: 50,
      SERVICE_UNDER_1: 0, SERVICE_1_TO_2: 1, SERVICE_2_TO_3: 1, SERVICE_3_TO_4: 0, SERVICE_OVER_4: 5,
    }),
  };

  it.each(each)("%s: every worked and typed item of Criteria 4 and 5, each the same as from its own function", (format) => {
    const marks = rules.nbaProgrammeMarks(format, YEAR, figures);
    expect(Object.fromEntries(Object.entries(marks).map(([k, a]) => [k, a.marks]))).toEqual({
      "4.1": 20, "4.2": 9, "4.3": 6, "4.4": 6, "4.5": 6, "4.6": 15, "5.1": 14, "5.2": 12.22, "5.3": 24.17, "5.4": 10, "5.5": 6.39,
    });
    const items = NBA_ITEMS[format].filter((i) => i.markedBy !== "JUDGED").map((i) => i.code);
    expect([...Object.keys(marks), "9.1"]).toEqual(items);
    for (const [code, a] of Object.entries(marks)) expect([a.item, a.most]).toEqual([code, nbaItem(format, code)!.marks]);
  });

  it("Criterion 4 is the named programme's own, wherever it stands in the list, and each year of study has its own figures", () => {
    const other: NbaProgramme = { id: "it", level: "UG", allied: true, batches: alike(span(2018, 2026), { ...own[2026], FIRST_YEAR_ENTRANTS: 30, GRADUATED_IN_TIME: 6, PLACED: 6 }) };
    const mean = (MEAN_GRADE_POINT: number) => alike(span(2020, 2026), { APPEARED: 10, WENT_ON: 10, MEAN_GRADE_POINT });
    const a = rules.nbaProgrammeMarks(T1, YEAR, { ...figures, programmes: [other, ...figures.programmes], performance: { "4.3": mean(5), "4.4": mean(6), "4.5": mean(7) } });
    expect(["4.1", "4.2", "4.3", "4.4", "4.5", "4.6"].map((k) => a[k as keyof typeof a].marks)).toEqual([20, 9, 5, 6, 7, 15]);
  });

  it("nothing recorded: every item is open and names its years, none is 0", () => {
    for (const format of NBA_FORMATS) {
      const nothing = rules.nbaProgrammeMarks(format, YEAR, { programmeId: "be", programmes: [{ id: "be", level: "UG", allied: false, batches: {} }], performance: { "4.3": {}, "4.4": {}, "4.5": {} }, teachers: {} });
      for (const [code, a] of Object.entries({ ...nothing, "9.1": rules.firstYearTeachers(format, YEAR, [], {}) })) {
        expect({ code, marks: a.marks, named: a.missing.length > 0 }).toEqual({ code, marks: null, named: true });
      }
    }
  });

  it("any one figure taken away opens the items that rest on it, and the year is named; a figure that is not a number is a missing one", () => {
    const asked: [NbaFigureCode, string[]][] = [
      ["TEACHERS", ["5.1"]], ["DOCTORATES", ["5.2"]], ["ENGINEERING_MASTERS", ["5.2"]], ["PROFESSORS", ["5.3"]], ["ASSOCIATE_PROFESSORS", ["5.3"]], ["ASSISTANT_PROFESSORS", ["5.3"]],
      ["VISITING_HOURS", ["5.4"]], ["SERVICE_UNDER_1", ["5.5"]], ["SERVICE_1_TO_2", ["5.5"]], ["SERVICE_2_TO_3", ["5.5"]], ["SERVICE_3_TO_4", ["5.5"]], ["SERVICE_OVER_4", ["5.5"]],
    ];
    for (const bad of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -1])
      for (const [figure, items] of asked) {
        const teachers = { ...figures.teachers, 2025: { ...figures.teachers[2025], [figure]: bad } };
        const marks = rules.nbaProgrammeMarks(T1, YEAR, { ...figures, teachers });
        const open = Object.values(marks).filter((a) => a.marks === null);
        expect({ figure, open: open.map((a) => [a.item, a.missing]) }).toEqual({ figure, open: items.map((i) => [i, [{ year: 2025, figure, why: "NOT_RECORDED" }]]) });
      }
    const batchFigures: [NbaFigureCode, number, string[]][] = [
      ["FIRST_YEAR_ENTRANTS", 2025, ["4.1"]], ["SUPERNUMERARY_ENTRANTS", 2025, ["4.1"]], ["FIRST_YEAR_ENTRANTS", 2021, ["4.2"]], ["MULTIPLE_ENTRANTS", 2021, ["4.2"]], ["GRADUATED_IN_TIME", 2021, ["4.2"]],
      ["FINAL_YEAR_STUDENTS", 2021, ["4.6"]], ["PLACED", 2021, ["4.6"]], ["HIGHER_STUDY", 2021, ["4.6"]], ["OWN_BUSINESS", 2021, ["4.6"]], ["APPROVED_SEATS", 2020, ["4.2", "4.6", "5.5"]],
    ];
    for (const [figure, year, items] of batchFigures) {
      const marks = rules.nbaProgrammeMarks(T1, YEAR, { ...figures, programmes: [{ ...figures.programmes[0]!, batches: without(own, year, figure) }] });
      const open = Object.values(marks).filter((a) => a.marks === null);
      expect({ figure, year, open: open.map((a) => a.item) }).toEqual({ figure, year, open: items });
      for (const a of open) expect(a.missing).toEqual([expect.objectContaining({ year, figure })]);
    }
  });
});

describe("which years a report reads", () => {
  it("a report for 2026-27", () => {
    expect(rules.nbaYearsRead(T1, YEAR)).toEqual({
      "4.1": [2026, 2025, 2024], "4.2": [2022, 2021, 2020], "4.3": [2025, 2024, 2023], "4.4": [2025, 2024, 2023], "4.5": [2025, 2024, 2023], "4.6": [2022, 2021, 2020],
      "5.1": [2026, 2025, 2024], "5.2": [2026, 2025, 2024], "5.3": [2026, 2025, 2024], "5.4": [2025, 2024, 2023], "5.5": [2025, 2024, 2023], "9.1": [2026, 2025, 2024],
    });
    expect(rules.nbaYearsRead(T2, YEAR)["5.5"]).toEqual([2026, 2025, 2024]);
    // Tier I's 5.5 looks furthest back: the fourth-year students of 2023 entered in 2020.
    expect(rules.nbaSeatYears(T1, "UG", 2023)).toEqual([2022, 2021, 2020]);
    expect(rules.nbaSeatYears(T1, "PG", 2026)).toEqual([2026, 2025]);
  });
});

describe("the file itself", () => {
  const source = readFileSync(resolve(__dirname, "../src/lib/nba-rules.ts"), "utf8");
  it("reads no database and imports the contracts alone", () => {
    expect([...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1])).toEqual(["@edulink/contracts"]);
  });
  it("holds no mark, step or weight: they are all the format's", () => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/"[^"]*"/g, "").replace(/\b[A-Za-z_]\w*/g, "");
    expect([...new Set(code.match(/\d+(\.\d+)?(e-?\d+)?/g))].sort()).toEqual(["0", "1", "100", "1e-9"]);
  });
});
