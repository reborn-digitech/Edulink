import { describe, expect, it } from "vitest";
import {
  AICTE_FIELDS,
  AICTE_STUDENTS_PER_COMPUTER,
  AICTE_TEACHER_NORMS,
  COUNCIL_NORM_SOURCES,
  PROGRAMME_LEVELS,
  aicteAdjunctsCounted,
  aicteComputersNeeded,
  aicteFewAdmissions,
  aicteNormsCover,
  aicteTeacherNorm,
  aicteTeachersNeeded,
  teachingHoursAsked,
} from "./index";

/** The worked figures are the handbook's own and those of the approvals register's and the engineering report's designs. */

const years = (seats: number, admitted: number) => [1, 2, 3].map(() => ({ seats, admitted }));
const engineering = (seatsOfAllYears: number, lastThreeYears: { seats: number; admitted: number }[] | null = null) => aicteTeachersNeeded({ field: "ENGINEERING", level: "UG", seatsOfAllYears, lastThreeYears });

describe("teachers and ranks", () => {
  it("holds the eighteen rows of Annexure 5", () => {
    // The annexure has rows for three levels; a page must not lend one of them to another level, but for the PGDM, which is AICTE's postgraduate management course.
    const none = AICTE_FIELDS.map(() => null);
    const ratios = Object.fromEntries(PROGRAMME_LEVELS.map((l) => [l, AICTE_FIELDS.map((f) => aicteTeacherNorm(f, l)?.seatsPerTeacher ?? null)]));
    expect(ratios).toEqual({ DIPLOMA: [25, null, 25, 25, 25, null, null], UG: [20, 16, 15, 15, 20, 25, 25], PG: [15, 10, 15, 15, 12, 20, 20], CERTIFICATE: none, PG_DIPLOMA: [null, null, null, null, null, null, 20], INTEGRATED: none, DOCTORATE: none });
    expect(Object.keys(AICTE_TEACHER_NORMS)).toHaveLength(18);
  });
  it("360 seats at 20 need 18 teachers: 2, 4 and 12 by rank", () => {
    expect(engineering(360)).toEqual({ seatsPerTeacher: 20, teachers: 18, byRank: { professor: 2, associate: 4, assistant: 12 }, quarterFewer: null });
    expect(engineering(480)!.teachers).toBe(24);
  });
  it("the handbook's example: 60 teachers; an average of 175 of 300 keeps 60, 130 and exactly 150 ask 45", () => {
    expect(engineering(1200, years(300, 175))).toMatchObject({ teachers: 60, quarterFewer: false });
    expect(engineering(1200, years(300, 130))).toMatchObject({ teachers: 45, quarterFewer: true, byRank: { professor: 5, associate: 10, assistant: 30 } });
    expect(engineering(1200, years(300, 150))!.teachers).toBe(45);
    expect(engineering(1200, [{ seats: 300, admitted: 150 }, { seats: 300, admitted: 149 }, { seats: 300, admitted: 152 }])!.teachers).toBe(60);
  });
  it("240 seats and 8 teachers: 12 needed, short 4; at half the seats or less 9, short 1", () => {
    expect(engineering(240)!.teachers - 8).toBe(4);
    expect(engineering(240, years(60, 30))!.teachers - 8).toBe(1);
  });
  it("part of a teacher is one more, rounded once at the end", () => {
    expect(engineering(241)!.teachers).toBe(13);
    expect(engineering(250, years(60, 20))!.teachers).toBe(10); // 12.5 less a quarter is 9.375: not 13 less a quarter
    expect(engineering(0)!.teachers).toBe(0);
  });
  it("without all three years the full number is asked and the quarter is not judged", () => {
    expect(engineering(240, years(60, 20).slice(1))).toMatchObject({ teachers: 12, quarterFewer: null });
    expect(engineering(240, years(0, 0))).toMatchObject({ teachers: 12, quarterFewer: null });
  });
  it("postgraduate engineering has equal ranks, a diploma none, and a pair the handbook does not print has no norm", () => {
    expect(aicteTeachersNeeded({ field: "ENGINEERING", level: "PG", seatsOfAllYears: 90, lastThreeYears: null })).toMatchObject({ teachers: 6, byRank: { professor: 2, associate: 2, assistant: 2 } });
    expect(aicteTeachersNeeded({ field: "ENGINEERING", level: "DIPLOMA", seatsOfAllYears: 180, lastThreeYears: null })).toMatchObject({ teachers: 8, byRank: null });
    expect(aicteTeachersNeeded({ field: "MANAGEMENT", level: "DIPLOMA", seatsOfAllYears: 180, lastThreeYears: null })).toBeNull();
  });
  it("of three professors of practice at most two count for 18 teachers", () => {
    expect(aicteAdjunctsCounted("ENGINEERING", 3, 18)).toBe(2);
    expect([aicteAdjunctsCounted("ENGINEERING", 1, 18), aicteAdjunctsCounted("ENGINEERING", 9, 20), aicteAdjunctsCounted("PLANNING", 9, 20), aicteAdjunctsCounted("DESIGN", 9, 20)]).toEqual([1, 3, 6, 4]);
  });
  it("17 of 60 is under the 30 % line, 18 is on it", () => {
    expect([aicteFewAdmissions(17, 60), aicteFewAdmissions(18, 60), aicteFewAdmissions(0, 0)]).toEqual([true, false, false]);
  });
  it("covers the three years of its edition", () => {
    expect([2023, 2024, 2026, 2027].map(aicteNormsCover)).toEqual([false, true, true, false]);
  });
});

describe("computers", () => {
  const ug = (students: number) => aicteComputersNeeded([{ field: "ENGINEERING", level: "UG", students }]).computers;
  it("goes by students: 360 need 36, 300 need 30, and 150 need the least there may be, 20", () => {
    expect([ug(360), ug(300), ug(150), ug(361)]).toEqual([36, 30, 20, 37]);
  });
  it("adds the courses before it rounds, and says how many it could not compare", () => {
    expect(
      aicteComputersNeeded([
        { field: "ENGINEERING", level: "UG", students: 201 },
        { field: "COMPUTER_APPLICATIONS", level: "PG", students: 30 },
        { field: "MANAGEMENT", level: "PG", students: 62 },
        { field: "HOTEL_MANAGEMENT", level: "PG", students: 40 },
      ]),
    ).toEqual({ computers: 38, notCompared: 1 }); // 20.1 + 7.5 + 10.33 = 37.93
    expect(aicteComputersNeeded([])).toEqual({ computers: 0, notCompared: 0 });
  });
  it("every ratio divides 60, which the whole-number sum rests on", () => {
    expect(Object.values(AICTE_STUDENTS_PER_COMPUTER).every((n) => 60 % n === 0)).toBe(true);
    expect(Object.keys(AICTE_STUDENTS_PER_COMPUTER)).toHaveLength(16);
  });
});

describe("teaching hours a week", () => {
  it("an assistant professor with 14 hours is two short of 16; with other duties, or as head, in order; an associate is in order", () => {
    for (const council of ["AICTE", "UGC"] as const) {
      expect(teachingHoursAsked(council, "ASSISTANT_PROFESSOR", false)! - 14).toBe(2);
      expect(teachingHoursAsked(council, "ASSISTANT_PROFESSOR", true)).toBe(14);
      expect(teachingHoursAsked(council, "ASSOCIATE_PROFESSOR", false)).toBe(14);
      expect(teachingHoursAsked(council, "PROFESSOR", true)).toBe(12);
    }
  });
  it("a principal has six hours under AICTE and none named by the UGC; a teacher with no rank, or one no council names, keeps the college's band", () => {
    expect([teachingHoursAsked("AICTE", "PRINCIPAL", true), teachingHoursAsked("UGC", "PRINCIPAL", false)]).toEqual([6, null]);
    expect([teachingHoursAsked("AICTE", null, false), teachingHoursAsked("AICTE", "LECTURER", true), teachingHoursAsked("UGC", "VISITING_FACULTY", false)]).toEqual([null, null, null]);
  });
});

describe("where the numbers come from", () => {
  it("each source says whether the council's own file was read, with its address where it was", () => {
    for (const s of Object.values(COUNCIL_NORM_SOURCES)) expect({ title: s.title, own: s.readIn === "OWN_FILE" }).toEqual({ title: s.title, own: s.address !== null });
  });
});
