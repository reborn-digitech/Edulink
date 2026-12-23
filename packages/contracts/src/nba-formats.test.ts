import { describe, expect, it } from "vitest";
import {
  ITEM_LABELS,
  NBA_COMPARISONS,
  NBA_CRITERIA,
  NBA_FILES,
  NBA_FORMATS,
  NBA_FORMAT_FILES,
  NBA_FORMER_FORMAT,
  NBA_FULL_MARKS,
  NBA_HEADINGS,
  NBA_ITEMS,
  NBA_OPEN_POINTS,
  NBA_RULES,
  NBA_SAR_CRITERIA,
  NBA_SAR_ITEMS,
  TERM_RESULT_STATUSES,
  bandMarks,
  itemLabel,
  nbaAnswerRefusal,
  nbaAnswersSchema,
  nbaComparisonsStand,
  nbaFigureSchema,
  nbaItem,
  nbaReportOpen,
  nbaSetUpSchema,
  nbaTable,
  nbaTableHash,
  nbaTableHashOf,
  proceeded,
  type NbaComparison,
  type NbaFileKey,
  type NbaFormat,
  type NbaTable,
} from "./index";

/** The figures come from section 8 of the design, worked by hand there; the numbers of a case are the design's. */

const sum = (xs: readonly { marks: number }[]) => xs.reduce((n, x) => n + x.marks, 0);
const mean = (xs: readonly number[]) => xs.reduce((n, x) => n + x, 0) / xs.length;
const bandsOf = (format: NbaFormat, code: string) => nbaItem(format, code)!.bands!;
const each = NBA_FORMATS.map((f) => [f] as const);

describe("the items of each format", () => {
  it.each(each)("%s adds up: items to their heading, to their criterion and to 1,000", (format) => {
    const items = NBA_ITEMS[format];
    expect(new Set(items.map((i) => i.code)).size).toBe(items.length);
    for (const c of NBA_CRITERIA) expect({ criterion: c.code, marks: sum(items.filter((i) => i.code.startsWith(`${c.code}.`))) }).toEqual({ criterion: c.code, marks: c.marks });
    for (const h of NBA_HEADINGS[format]) {
      expect(items.some((i) => i.code === h.code)).toBe(false);
      expect({ heading: h.code, marks: sum(items.filter((i) => i.code.startsWith(`${h.code}.`))) }).toEqual({ heading: h.code, marks: h.marks });
    }
    expect(sum(items)).toBe(NBA_FULL_MARKS);
    expect(sum(NBA_CRITERIA)).toBe(NBA_FULL_MARKS);
  });

  it.each(each)("%s: 185 marks from records, 15 from typed figures, 800 judged", (format) => {
    const by = (way: string) => sum(NBA_ITEMS[format].filter((i) => i.markedBy === way));
    expect([by("WORKED"), by("TYPED"), by("JUDGED")]).toEqual([185, 15, 800]);
    expect(NBA_ITEMS[format].filter((i) => i.markedBy === "TYPED").map((i) => i.code)).toEqual(["5.4", "9.1"]);
  });

  it("the tiers split the marks inside criteria 1, 6, 7, 8 and 9 differently, and inside no other", () => {
    const split = (format: NbaFormat, c: string) => NBA_ITEMS[format].filter((i) => i.code.startsWith(`${c}.`)).map((i) => `${i.code}=${i.marks}`).join(" ");
    expect(NBA_CRITERIA.map((c) => c.code).filter((c) => split("TIER1_2024", c) !== split("TIER2_2025", c))).toEqual(["1", "6", "7", "8", "9"]);
  });

  it("the steps begin at the item's marks, or at the part of them they share, and go down", () => {
    for (const format of NBA_FORMATS)
      for (const item of NBA_ITEMS[format].filter((i) => i.bands)) {
        const { steps, outOf, reach } = item.bands!;
        expect({ item: item.code, first: steps[0]!.marks }).toEqual({ item: item.code, first: outOf ?? item.marks });
        for (let i = 1; i < steps.length; i += 1) {
          expect(steps[i]!.marks).toBeLessThan(steps[i - 1]!.marks);
          expect(reach === "AT_LEAST" ? steps[i]!.edge < steps[i - 1]!.edge : steps[i]!.edge > steps[i - 1]!.edge).toBe(true);
        }
      }
  });

  it("an item says where it was read, and each of the eight lines resting on one college's copy says what the other prints", () => {
    expect(NBA_ITEMS.TIER1_2024.every((i) => i.seen === "BLANK_COPY" && i.page >= 9 && i.page <= 54)).toBe(true);
    const one = NBA_ITEMS.TIER2_2025.filter((i) => i.seen === "ONE_FILLED_COPY");
    expect(one.map((i) => `${i.code} ${i.marks}/${i.otherCopyMarks}`)).toEqual(["1.4.1 15/10", "1.4.2 10/15", "6.2.1 10/15", "6.2.5 10/5", "7.1 50/40", "7.5 10/20", "8.3 10/15", "8.4 15/10"]);
    expect(NBA_ITEMS.TIER2_2025.every((i) => (i.seen === "ONE_FILLED_COPY") === (i.otherCopyMarks !== undefined) && i.seen !== "BLANK_COPY")).toBe(true);
    for (const p of NBA_OPEN_POINTS) expect({ p: p.item, known: nbaItem(p.format, p.item) !== null }).toEqual({ p: p.item, known: true });
  });

  it("the rules name items that exist, and their most is the item's marks", () => {
    for (const format of NBA_FORMATS) {
      const r = NBA_RULES[format];
      const codes = [r.enrolment, r.passingInTime, r.placement, r.studentsPerTeacher, r.qualification, r.ranks, r.visiting, r.stayingOn, r.firstYearTeachers, r.trainingAttended, r.programmesHeld].map((x) => x.item);
      for (const code of [...codes, ...r.performance.items]) expect({ code, known: nbaItem(format, code) !== null }).toEqual({ code, known: true });
      expect(r.passingInTime.marksPerPercent * 100).toBe(nbaItem(format, "4.2")!.marks);
      expect(r.placement.marksPerPercent * 100).toBe(nbaItem(format, "4.6")!.marks);
      expect(r.visiting.marksForHavingAny + r.visiting.marksPerYear * r.visiting.yearsBack.length).toBe(nbaItem(format, "5.4")!.marks);
      expect(r.stayingOn.mostAYear).toBe(nbaItem(format, "5.5")!.marks);
      expect(r.trainingAttended.mostAYear).toBe(nbaItem(format, "6.1.2.2")!.marks);
      expect(r.ranks.weights.reduce((n, w) => n + w, 0) * r.ranks.factor).toBe(nbaItem(format, "5.3")!.marks);
    }
  });
});

describe("the steps", () => {
  it.each(each)("%s, enrolment: case 1, 100 % is 20; case 2, 106, 90 and 125 of 120 is 89.17 %, 17 marks and not 20", (format) => {
    const bands = bandsOf(format, "4.1");
    expect(bandMarks(bands, mean([60, 60, 60].map((n) => (n / 60) * 100)))).toBe(20);
    const average = mean([106, 90, 125].map((n) => (n / 120) * 100));
    expect(average.toFixed(2)).toBe("89.17");
    expect(bandMarks(bands, average)).toBe(17);
    expect(((NBA_RULES[format].enrolment.shownBesideMarksAt100Percent * average) / 100).toFixed(2)).toBe("17.83");
    expect(bandMarks(bands, 39.99)).toBe(0);
    // The Board's own pages gave a Tier II college 11.00 for 63.33 %.
    expect(bandMarks(bands, mean([(46 / 60) * 100, 65, (29 / 60) * 100]))).toBe(11);
  });

  it.each(each)("%s, students to a teacher: cases 7 and 22", (format) => {
    const bands = bandsOf(format, "5.1");
    expect(bandMarks(bands, 180 / 8)).toBe(14);
    expect(bandMarks(bands, 240 / 8)).toBe(0);
    // The Board's example averages 19.003: printed as 19.00, but above 19, so 18 marks and not 22.
    const example = mean([2357 / 120, 2345 / 124, 2307 / 125]);
    expect(example.toFixed(2)).toBe("19.00");
    expect(bandMarks(bands, example)).toBe(18);
    // An edge is inside its step: 15 or less, and 25 or less. Above 25, nothing.
    expect([15, 15.01, 17, 19, 21, 23, 25, 25.01].map((n) => bandMarks(bands, n))).toEqual([30, 26, 26, 22, 18, 14, 10, 0]);
  });

  it.each(each)("%s, students and no teacher: the ratio has no end, and gives 0 and not 30", (format) => {
    expect(bandMarks(bandsOf(format, "5.1"), 180 / 0)).toBe(0);
  });

  it("first-year teachers, case 12: 72 % is 3 marks in Tier I and 4 in Tier II", () => {
    const r = NBA_RULES.TIER1_2024;
    const needed = 300 / r.studentsToOneTeacherRequired;
    const percent = ((12 * r.firstYearTeachers.scienceWeight + 6 * r.firstYearTeachers.engineeringScienceWeight) / needed) * 100;
    expect([needed, Math.round(percent * 100) / 100]).toEqual([15, 72]);
    expect([bandMarks(bandsOf("TIER1_2024", "9.1"), percent), bandMarks(bandsOf("TIER2_2025", "9.1"), percent)]).toEqual([3, 4]);
    expect([90, 80, 50, 49.9].map((n) => bandMarks(bandsOf("TIER1_2024", "9.1"), n))).toEqual([5, 4, 1, 0]);
    expect([80, 79.9, 40, 39.9].map((n) => bandMarks(bandsOf("TIER2_2025", "9.1"), n))).toEqual([5, 4, 1, 0]);
  });

  it("a mean that is exactly an edge reaches it, whatever the machine's arithmetic leaves behind", () => {
    const bands = bandsOf("TIER1_2024", "4.1");
    const justUnder = 0.1 + 0.7 - 0.8 + 90; // 89.99999999999999 or so
    expect(bandMarks(bands, Math.min(justUnder, 90 - 1.4e-14))).toBe(20);
    expect(bandMarks(bands, 89.9999)).toBe(17);
  });

  it("money: paise in, and the two tiers' own sums", () => {
    const lakh = 10_000_000;
    expect([20, 16, 15.99, 1, 0.99].map((n) => bandMarks(bandsOf("TIER1_2024", "6.2.4"), n * lakh))).toEqual([15, 12, 9, 1, 0]);
    expect([15, 12, 11.99, 1, 0.99].map((n) => bandMarks(bandsOf("TIER2_2025", "6.2.3"), n * lakh))).toEqual([15, 12, 9, 1, 0]);
    expect([6, 4, 2, 1.5].map((n) => bandMarks(bandsOf("TIER1_2024", "6.2.6"), n * lakh))).toEqual([3, 2, 1, 0]);
    expect([6, 4, 2, 1.5].map((n) => bandMarks(bandsOf("TIER2_2025", "6.2.5"), n * lakh))).toEqual([6, 4, 2, 0]);
  });
});

describe("the numbers behind the worked marks", () => {
  // The sums belong to the web's nba-rules.ts; these hold only that the numbers handed to them give the design's figures.
  const r = NBA_RULES.TIER2_2025;
  it("cases 3, 4, 5 and 6: 12.14, 9, 15.74 and 6.0", () => {
    expect((mean([(103 / 132) * 100, (96 / 148) * 100, 100]) * r.passingInTime.marksPerPercent).toFixed(2)).toBe("12.14");
    expect(((36 / 60) * 100 * r.passingInTime.marksPerPercent).toFixed(2)).toBe("9.00");
    expect((mean([(68 / 132) * 100, (53 / 148) * 100, (96 / 137) * 100]) * r.placement.marksPerPercent).toFixed(2)).toBe("15.74");
    expect(7.5 * (8 / 10) * r.performance.marksPerPoint).toBe(6);
  });
  it("cases 8 to 11: 132, 12.22, 11.11, 24.17 and 6.39", () => {
    expect(120 + Math.min(28, (120 * r.studentsPerTeacher.lateralAtMostPercentOfSeats) / 100)).toBe(132);
    const needed = 180 / r.studentsToOneTeacherRequired;
    const q = (doctorates: number, masters: number) => (r.qualification.factor * (r.qualification.perDoctorate * doctorates + r.qualification.perMasters * masters)) / needed;
    expect([needed, q(2, 6).toFixed(2), q(2, 5).toFixed(2)]).toEqual([9, "12.22", "11.11"]);
    const shares = r.ranks.sharesRequired.reduce((n, s) => n + s, 0);
    const ranks = [1, 2, 5].reduce((n, has, i) => n + (r.ranks.weights[i]! * has) / ((needed * r.ranks.sharesRequired[i]!) / shares), 0) * r.ranks.factor;
    expect(ranks.toFixed(2)).toBe("24.17");
    const service = [0, 1, 1, 0, 5].reduce((n, teachers, i) => n + teachers * r.stayingOn.weightsByService[i]!, 0);
    expect([service, ((service / needed) * r.stayingOn.factor).toFixed(2)]).toEqual([23, "6.39"]);
  });
  it("staying on: Tier I looks at the three years before the running one with the allied departments, Tier II at the running year and two before, alone", () => {
    expect([NBA_RULES.TIER1_2024.stayingOn, NBA_RULES.TIER2_2025.stayingOn].map((s) => [s.yearsBack, s.countsAlliedDepartments])).toEqual([
      [[1, 2, 3], true],
      [[0, 1, 2], false],
    ]);
  });
});

describe("labels, and who went on", () => {
  it("nothing recorded is OPEN whoever marks it, and 0 marks are not OPEN", () => {
    const [worked, typed, judged] = ["4.1", "9.1", "1.1.1"].map((c) => nbaItem("TIER1_2024", c)!) as [never, never, never];
    expect([worked, typed, judged].map((i) => itemLabel(i, null))).toEqual(["OPEN", "OPEN", "OPEN"]);
    expect([worked, typed, judged].map((i) => itemLabel(i, 0))).toEqual(["WORKED", "TYPED", "JUDGED"]);
    expect([itemLabel(worked, 9, true), itemLabel(judged, 5, true)]).toEqual(["TYPED", "JUDGED"]);
    expect(ITEM_LABELS).toEqual(["WORKED", "TYPED", "JUDGED", "OPEN"]);
  });
  it("a student allowed to keep terms has gone on; ten appeared, six passed, two kept terms: eight", () => {
    expect(TERM_RESULT_STATUSES.map((s) => [s, proceeded(s)])).toEqual([["PASS", true], ["ATKT", true], ["FAIL", false]]);
    expect([proceeded(null), proceeded(undefined)]).toEqual([false, false]);
    expect([...Array(6).fill("PASS"), "ATKT", "ATKT", "FAIL", "FAIL"].filter(proceeded).length).toBe(8);
  });
});

describe("what the college writes", () => {
  it("a mark only where the college judges, and never above the item's most, which differs by tier", () => {
    expect(nbaAnswerRefusal("TIER1_2024", "7.1", { marks: 40 })).toBeNull();
    expect(nbaAnswerRefusal("TIER1_2024", "7.1", { marks: 41 })).toBe("ABOVE_THE_MOST");
    expect(nbaAnswerRefusal("TIER2_2025", "7.1", { marks: 50 })).toBeNull();
    expect(nbaAnswerRefusal("TIER2_2025", "4.1", { marks: 20 })).toBe("MARK_NOT_TYPED_HERE");
    expect(nbaAnswerRefusal("TIER2_2025", "4.1", { marks: null })).toBeNull();
    expect(nbaAnswerRefusal("TIER2_2025", "9.6.3", { marks: 1 })).toBe("NO_SUCH_ITEM");
    expect(nbaAnswerRefusal("TIER1_2024", "10", { marks: 1 })).toBe("NO_SUCH_ITEM");
    expect(nbaAnswersSchema.safeParse({ "6.1.2.2": { marks: 3, words: "x" }, "9.14": {} }).success).toBe(true);
    expect(nbaAnswersSchema.safeParse({ "4_2": { marks: 3 } }).success).toBe(false);
  });
  it("a teacher is taken off with a reason from the list, not with free words", () => {
    const off = (reason: string) => nbaSetUpSchema.safeParse({ teachersTakenOff: [{ membershipId: "m1", year: 2026, reason }] }).success;
    expect([off("FIRST_YEAR_ONLY"), off("on leave")]).toEqual([true, false]);
    expect(nbaSetUpSchema.parse({})).toEqual({ engineeringProgrammeIds: [], alliedDepartmentIds: [], seatKindsAboveApproved: [], teachersTakenOff: [], firstSessions: [] });
  });
  it("a typed figure belongs to its item, people are whole, a grade point is ten at most", () => {
    const ok = (item: string, figure: string, value: number) => nbaFigureSchema.safeParse({ item, year: 2023, figure, value }).success;
    expect([ok("4.4", "APPEARED", 58), ok("5.4", "VISITING_HOURS", 51.5), ok("4.3", "MEAN_GRADE_POINT", 7.5), ok("4.1", "MOVED_OUT", 2)]).toEqual([true, true, true, true]);
    expect([ok("5.4", "APPEARED", 58), ok("4.2", "MOVED_OUT", 2), ok("4.4", "APPEARED", 58.5), ok("4.3", "MEAN_GRADE_POINT", 75), ok("4.1", "SEATS", 60)]).toEqual([false, false, false, false, false]);
  });
  it("of another course only the second-year entrants are typed, for the students per teacher", () => {
    const ok = (item: string, figure: string, programmeId?: string) => nbaFigureSchema.safeParse({ item, year: 2023, figure, value: 6, programmeId }).success;
    expect([ok("5.1", "LATERAL_ENTRANTS", "p2"), ok("4.2", "LATERAL_ENTRANTS")]).toEqual([true, true]);
    expect([ok("4.2", "LATERAL_ENTRANTS", "p2"), ok("5.1", "LATERAL_ENTRANTS"), ok("4.1", "FIRST_YEAR_ENTRANTS", "p2"), ok("5.1", "TEACHERS", "p2")]).toEqual([false, false, false, false]);
  });
});

describe("the gate", () => {
  const recordsFor = (format: NbaFormat, tableHash = nbaTableHash(format)): Partial<Record<NbaFileKey, NbaComparison | null>> =>
    Object.fromEntries(NBA_FORMAT_FILES[format].map((key) => [key, { file: NBA_FILES[key].fileName, sha256: "a".repeat(64), day: "2027-01-15", by: "A person", tableHash }]));

  // As delivered. The person who writes a comparison down changes this case in the same commit; nobody else does.
  it("is shut for both formats, with no comparison on record", () => {
    expect(NBA_FORMATS.map(nbaReportOpen)).toEqual([false, false]);
    for (const format of NBA_FORMATS) {
      expect(Object.keys(NBA_COMPARISONS[format])).toEqual([...NBA_FORMAT_FILES[format]]);
      expect(Object.values(NBA_COMPARISONS[format]).every((r) => r === null)).toBe(true);
    }
  });

  it.each(each)("%s opens with every record, and with any one missing or half filled in it stays shut", (format) => {
    const table = nbaTable(format);
    expect(nbaComparisonsStand(format, recordsFor(format), table)).toBe(true);
    expect(nbaComparisonsStand(format, {}, table)).toBe(false);
    for (const key of NBA_FORMAT_FILES[format]) {
      const full = recordsFor(format)[key]!;
      const bad: (NbaComparison | null)[] = [null, { ...full, by: " " }, { ...full, file: "" }, { ...full, sha256: "abc" }, { ...full, day: "2027-02-30" }, { ...full, tableHash: "0".repeat(16) }];
      for (const r of bad) expect({ key, r, open: nbaComparisonsStand(format, { ...recordsFor(format), [key]: r }, table) }).toEqual({ key, r, open: false });
    }
  });

  it.each(each)("%s shuts again when one mark, word, step or rule changes, and not for a note about the reading", (format) => {
    const table = nbaTable(format);
    const records = recordsFor(format);
    const withItem = (code: string, change: object): NbaTable => ({ ...table, items: table.items.map((i) => (i.code === code ? { ...i, ...change } : i)) });
    const bands = table.items.find((i) => i.code === "5.1")!.bands!;
    const changed: NbaTable[] = [
      withItem("1.1.3", { marks: 11 }),
      withItem("1.1.3", { text: "Process of defining the vision" }),
      withItem("5.1", { bands: { ...bands, steps: bands.steps.map((s) => (s.edge === 25 ? { ...s, marks: 9 } : s)) } }),
      { ...table, rules: { ...table.rules, placement: { ...table.rules.placement, marksPerPercent: 0.4 } } },
      { ...table, criteria: table.criteria.map((c) => (c.code === "8" ? { ...c, marks: 90 } : c)) },
    ];
    for (const t of changed) expect(nbaComparisonsStand(format, records, t)).toBe(false);
    expect(nbaComparisonsStand(format, records, withItem("1.1.3", { page: 99, seen: "BLANK_COPY", otherCopyMarks: 3 }))).toBe(true);
  });

  it("one format's comparison does not open the other", () => {
    expect(nbaTableHash("TIER1_2024")).toMatch(/^[0-9a-f]{16}$/);
    expect(nbaTableHash("TIER1_2024")).not.toBe(nbaTableHash("TIER2_2025"));
    expect(nbaTableHashOf(nbaTable("TIER1_2024"))).toBe(nbaTableHash("TIER1_2024"));
    expect(nbaComparisonsStand("TIER2_2025", recordsFor("TIER2_2025", nbaTableHash("TIER1_2024")), nbaTable("TIER2_2025"))).toBe(false);
  });
});

describe("the former format", () => {
  it("keeps its ten criteria and its items, and gains a name", () => {
    expect(sum(NBA_SAR_CRITERIA)).toBe(1000);
    expect([NBA_SAR_CRITERIA.length, sum(NBA_SAR_ITEMS)]).toEqual([10, 1000]);
    expect(NBA_FORMER_FORMAT.name).toBe("Former format, ten criteria");
  });
});
