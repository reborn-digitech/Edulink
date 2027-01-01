import { APPRAISAL_ACR_MOST, APPRAISAL_FIGURES, type AppraisalFigure, type AppraisalForm, type AppraisalGrade } from "@edulink/contracts";

/**
 * WHAT A SHEET COMES TO (26 December 2026), by the paper of its form and nothing else. Pure, so that the suite holds each
 * limit. The college's own working out: a promotion committee decides on the papers themselves.
 *
 * UGC Regulations 2018, Appendix II, Table 1 (teachers) and Table 4 (librarians); AICTE pay regulations for degree
 * colleges, 2019, Annexure IV (teachers).
 */
export type Hours = { due: number; held: number };
export type Activity = { code: string; text: string };
export type Figures = Record<AppraisalFigure, number | null>;
export type Feedback = { averageHundredths: number; answers: number };
export type Marks = Record<string, number>;
export type Part = { code: string; got: number; of: number };
export type Score = { parts: Part[]; total?: number; outOf?: number; grade?: AppraisalGrade; feedback?: Feedback | null };

const round2 = (n: number) => Math.round(n * 100) / 100;
const least = (n: number, good: number, fair: number): AppraisalGrade => (n >= good ? "GOOD" : n >= fair ? "SATISFACTORY" : "NOT_SATISFACTORY");
/** At least so many in a hundred, in whole numbers, so that 80 of 100 is never a hair under. */
const share = (p: Pick<Part, "got" | "of">, good: number, fair: number): AppraisalGrade => (p.got * 100 >= good * p.of ? "GOOD" : p.got * 100 >= fair * p.of ? "SATISFACTORY" : "NOT_SATISFACTORY");
const well = (g: AppraisalGrade | null | undefined) => g === "GOOD" || g === "SATISFACTORY";
const LEVEL: readonly AppraisalGrade[] = ["NOT_SATISFACTORY", "SATISFACTORY", "GOOD"];

/** What the person says of themselves, as the marks which the head and the principal settle. */
export function claimsOf(form: AppraisalForm, self: { activities: readonly Activity[]; papers: number; figures: Figures | null }): Marks {
  const of = (code: string) => self.activities.filter((a) => a.code === code).length;
  // "At least one publication" is one activity of the seven, however many papers there are, on the register or typed.
  if (form === "UGC_TEACHER") return { ACTIVITIES: self.activities.filter((a) => a.code !== "PUBLICATION").length + (self.papers > 0 || of("PUBLICATION") > 0 ? 1 : 0) };
  if (form === "AICTE_TEACHER") return { DEPARTMENT: of("DEPARTMENT"), INSTITUTE: of("INSTITUTE"), SOCIETY: of("SOCIETY") };
  const others = new Set(self.activities.map((a) => a.code).filter((c) => !c.startsWith("SEMINAR_")));
  const figures = Object.fromEntries(APPRAISAL_FIGURES.flatMap((f) => (self.figures?.[f] == null ? [] : [[f, self.figures[f]]])));
  return { SEMINAR_NATIONAL: of("SEMINAR_NATIONAL"), SEMINAR_STATE: of("SEMINAR_STATE"), SEMINAR_INSTITUTION: of("SEMINAR_INSTITUTION"), ACTIVITIES: others.size, ...figures };
}

/** Table 4's second line; a seminar of a higher level also stands for one of a lower. */
function seminars(m: Marks): AppraisalGrade {
  const [national, state, own] = [m.SEMINAR_NATIONAL ?? 0, m.SEMINAR_STATE ?? 0, m.SEMINAR_INSTITUTION ?? 0];
  const all = national + state + own;
  if (national >= 1 && all >= 2) return "GOOD";
  return national >= 1 || (state >= 1 && all >= 2) || all >= 4 ? "SATISFACTORY" : "NOT_SATISFACTORY";
}
const database = (m: Marks): AppraisalGrade => (m.DATABASE_PERCENT !== undefined ? least(m.DATABASE_PERCENT, 100, 99) : m.CATALOGUE_PERCENT !== undefined ? least(m.CATALOGUE_PERCENT, 100, 90) : "NOT_SATISFACTORY");
/** No figure means that nobody checked. */
const inventory = (m: Marks): AppraisalGrade => (m.MISSING_PERCENT === undefined || m.MISSING_PERCENT >= 1 ? "NOT_SATISFACTORY" : m.MISSING_PERCENT < 0.5 ? "GOOD" : "SATISFACTORY");
const level = (code: string, g: AppraisalGrade): Part => ({ code, got: LEVEL.indexOf(g), of: 2 });

/** The grade of one line; null for the technical council's marks, which have none. */
export function partGrade(form: AppraisalForm, p: Part): AppraisalGrade | null {
  if (form === "AICTE_TEACHER") return null;
  if (p.code === "TEACHING") return share(p, 80, 70);
  if (p.code === "ATTENDANCE") return share(p, 90, 80);
  if (form === "UGC_TEACHER") return p.code === "ACTIVITIES" ? least(p.got, 3, 1) : null;
  return p.code === "ACTIVITIES" ? least(p.got, 2, 1) : (LEVEL[p.got] ?? null);
}

/**
 * A line whose record holds nothing (no class on the timetable, no day on the staff register, fewer than five answers) is
 * left out: the total is then out of less than a hundred, and a grade that rests on it is not given.
 */
export function scoreOf(form: AppraisalForm, known: { hours: Hours; attendance: Hours; feedback: Feedback | null }, marks: Marks): Score {
  const teaching: Part[] = known.hours.due > 0 ? [{ code: "TEACHING", got: known.hours.held, of: known.hours.due }] : [];
  if (form === "AICTE_TEACHER") {
    const capped = (code: string, each: number, most: number): Part => ({ code, got: Math.min(most, each * (marks[code] ?? 0)), of: most });
    const parts: Part[] = [
      ...(known.hours.due > 0 ? [{ code: "TEACHING", got: round2((25 * known.hours.held) / known.hours.due), of: 25 }] : []),
      // The survey answers from 0 to 4.
      ...(known.feedback ? [{ code: "FEEDBACK", got: round2((25 * known.feedback.averageHundredths) / 400), of: 25 }] : []),
      capped("DEPARTMENT", 3, 20),
      capped("INSTITUTE", 5, 10),
      capped("SOCIETY", 5, 10),
      ...(marks.ACR === undefined ? [] : [{ code: "ACR", got: round2(marks.ACR), of: APPRAISAL_ACR_MOST }]),
    ];
    return { parts, total: round2(parts.reduce((n, p) => n + p.got, 0)), outOf: parts.reduce((n, p) => n + p.of, 0), feedback: known.feedback };
  }
  if (form === "UGC_TEACHER") {
    const activities: Part = { code: "ACTIVITIES", got: marks.ACTIVITIES ?? 0, of: 3 };
    const [first] = teaching;
    if (!first) return { parts: [activities], feedback: known.feedback };
    const taught = partGrade(form, first)!;
    return { parts: [first, activities], grade: well(taught) && well(partGrade(form, activities)) ? taught : "NOT_SATISFACTORY", feedback: known.feedback };
  }
  const rest = [level("SEMINARS", seminars(marks)), level("DATABASE", database(marks)), level("INVENTORY", inventory(marks)), { code: "ACTIVITIES", got: marks.ACTIVITIES ?? 0, of: 2 }];
  if (known.attendance.due <= 0) return { parts: rest };
  const there: Part = { code: "ATTENDANCE", got: known.attendance.held, of: known.attendance.due };
  const came = partGrade(form, there)!;
  // "Any two other items including Item 4", which is the check of the books.
  const enough = well(partGrade(form, rest[2]!)) && rest.filter((p) => well(partGrade(form, p))).length >= 2;
  return { parts: [there, ...rest], grade: well(came) && enough ? came : "NOT_SATISFACTORY" };
}
