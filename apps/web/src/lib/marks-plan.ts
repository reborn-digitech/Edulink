import { marksPlanSchema, partMarksSchema, partsGivenBy, partsMax, resultPartsSchema, type MarksPart, type MarksPlan, type PartMarks, type ResultPart, type ResultParts } from "@edulink/contracts";
import { courseOutcome, failGradeOf, gradeFor, type ExamRules, type GradeRow } from "./exam-cell-rules";

/**
 * A COURSE JUDGED BY ITS OWN TABLE OF MARKS (24 December 2026), with no database and no session, so that a suite can hold
 * each rule to a hand computation: passed or not by part, by head and on the total; what is carried when the student
 * sits again; the class by the percentage of marks; a programme finished by its courses.
 *
 * A course without a table goes through `courseOutcome`, today's own arithmetic, and not through a copy of it here.
 * Marks are thousandths; a pass mark is compared exactly, so 34.9 % does not meet 35 %.
 */

/** Whether a college may give a course its own table, take its classes by percentage or finish a programme by its courses. Open since 23 December 2026, every page that reads them being there. False again takes the fields away; tables already saved, and the results worked out by them, stay. */
export const MARKS_PLAN_OPEN: boolean = true;

const parsed = <T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } }, raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    const p = schema.safeParse(JSON.parse(raw));
    return p.success ? p.data : null;
  } catch {
    return null;
  }
};
/** Course.marksPlan; null where there is none, and where it cannot be read, which `coursesOf` tells apart. */
export const readMarksPlan = (raw: string | null | undefined): MarksPlan | null => parsed(marksPlanSchema, raw);
/** ExamMark.partsJson. */
export const readPartMarks = (raw: string | null | undefined): PartMarks | null => parsed(partMarksSchema, raw);
/** CourseResult.partsJson. */
export const readResultParts = (raw: string | null | undefined): ResultParts | null => parsed(resultPartsSchema, raw);

/** One student in one course, and the key of every map and set of them. The key has a type of its own so that a set of course ids alone, which would find nobody in it, cannot stand in for one of these. */
export type Sitting = { studentMembershipId: string; courseId: string };
export type SittingKey = `${string}|${string}`;
export const sittingKey = (s: Sitting): SittingKey => `${s.studentMembershipId}|${s.courseId}`;

/* ----------------------------------------------- where a part's mark is */

/** A mark won in an earlier session, and the published run and session it was won in. */
export type CarriedMark = { milli: number; graceMilli: number; from: NonNullable<ResultPart["carriedFrom"]> };
/** A student's locked college marks for a course: the sum, what it is out of, the figures by part, and the term they were taught in (`lockedInternalsFor`). */
export type LockedMarks = { milli: number; outOf: number; parts: Record<string, number> | null; lockedAt: Date; termId: string };
/** What is read of a student's latest mark in the session (`latestMarks`). */
export type MarkRow = { internalMilli: number | null; externalMilli: number | null; absent: boolean; matched: boolean; graceMilli: number; parts: PartMarks | null };
export type MarkSources = { row: MarkRow | null; lock: Pick<LockedMarks, "milli" | "parts"> | null; carried?: Readonly<Record<string, CarriedMark>> };

export type PartMark = { milli: number | null; absent: boolean; graceMilli: number; carriedFrom: ResultPart["carriedFrom"] };
export type MarksByPart = Readonly<Record<string, PartMark>>;

/**
 * Each part's mark from the places it can stand in: carried from an earlier session, typed or imported by part, or in the
 * college's lock. A lock, or a mark, from before the course had a table has one figure and no parts: it counts as the
 * one college part, or the one examination part, and as nothing where there are several.
 */
export function marksByPart(plan: MarksPlan, { row, lock, carried }: MarkSources): MarksByPart {
  const none: PartMark = { milli: null, absent: false, graceMilli: 0, carriedFrom: null };
  const markOf = (p: MarksPart): PartMark => {
    const before = p.givenBy === "EXAMINATION" ? carried?.[p.key] : undefined;
    if (before) return { milli: before.milli, absent: false, graceMilli: before.graceMilli, carriedFrom: before.from };
    const typed = row?.parts?.[p.key];
    if (typed) return typed.matched ? { ...none, milli: typed.absent ? null : typed.milli, absent: typed.absent, graceMilli: typed.graceMilli } : none;
    const alone = partsGivenBy(plan, p.givenBy).length === 1;
    if (p.givenBy === "EXAMINATION") return alone && row?.matched && !row.parts ? { ...none, milli: row.absent ? null : row.externalMilli, absent: row.absent, graceMilli: row.graceMilli } : none;
    // The university's imported figure goes before the college's lock, as it does without a table.
    if (alone && row && row.internalMilli !== null) return { ...none, milli: row.internalMilli };
    if (!lock) return none;
    return { ...none, milli: lock.parts ? (lock.parts[p.key] ?? null) : alone ? lock.milli : null };
  };
  return Object.fromEntries(plan.parts.map((p) => [p.key, markOf(p)]));
}

/** The parts with neither a mark nor an absence: a run is refused, naming them, before anything is judged. */
export const partsWithoutMark = (plan: MarksPlan, marks: MarksByPart): MarksPart[] => plan.parts.filter((p) => !marks[p.key] || (marks[p.key]!.milli === null && !marks[p.key]!.absent));

/* ------------------------------------------------------------- the judge */

export type Verdict = {
  /** The sums the result's own columns hold; null where no part of that kind has a mark. */
  internalMilli: number | null;
  externalMilli: number | null;
  graceMilli: number;
  totalMilli: number;
  maxMilli: number;
  grade: string;
  pointsTenths: number;
  passed: boolean;
  absent: boolean;
  /** Each part and head as judged, for CourseResult.partsJson; null for a course without a table. */
  parts: ResultParts | null;
};

const reaches = (milli: number, minPercent: number, maxMilli: number): boolean => milli * 100 >= minPercent * maxMilli;

/**
 * One course by its own table: each part with a pass mark meets it, each head's sum meets the head's, and the total the
 * course's, or the scheme's where the table leaves it empty. The grade comes from the total, by the scheme's grades.
 * Absent in every examination part sat now is AB; absent in some of them, or missing any pass mark, is the fail grade.
 * A part's grace counts towards its own mark, its head and the total, and never past the part's maximum.
 */
export function judgeByPlan(plan: MarksPlan, marks: MarksByPart, rules: Pick<ExamRules, "minTotalPercent">, table: readonly GradeRow[]): Verdict {
  const parts = plan.parts.map((p): ResultPart => {
    const m = marks[p.key];
    const maxMilli = p.max * 1000;
    // An examination part with no mark is an absence, as an external with none is without a table.
    const absent = p.givenBy === "EXAMINATION" && (!m || m.absent || m.milli === null);
    const milli = absent ? null : (m?.milli ?? null);
    const graceMilli = milli === null ? 0 : Math.min(m!.graceMilli, maxMilli - milli);
    return { key: p.key, name: p.name, short: p.short, kind: p.kind, head: p.head, givenBy: p.givenBy, milli, maxMilli, graceMilli, minPercent: p.minPercent, met: p.minPercent === null ? null : milli !== null && reaches(milli + graceMilli, p.minPercent, maxMilli), absent, carriedFrom: m?.carriedFrom ?? null };
  });
  const sum = (of: readonly ResultPart[]) => of.reduce((a, p) => a + (p.milli ?? 0) + p.graceMilli, 0);
  const heads = plan.heads.map((h) => {
    const under = parts.filter((p) => p.head === h.key);
    const maxMilli = under.reduce((a, p) => a + p.maxMilli, 0);
    return { key: h.key, name: h.name, milli: under.some((p) => p.milli !== null) ? sum(under) : null, maxMilli, minPercent: h.minPercent, met: h.minPercent === null ? null : !under.some((p) => p.absent) && reaches(sum(under), h.minPercent, maxMilli) };
  });
  const totalMilli = sum(parts);
  const maxMilli = partsMax(plan.parts) * 1000;
  const minPercent = plan.minPercent ?? rules.minTotalPercent;
  const met = reaches(totalMilli, minPercent, maxMilli);
  const satNow = parts.filter((p) => p.givenBy === "EXAMINATION" && p.carriedFrom === null);
  const absent = satNow.length > 0 && satNow.every((p) => p.absent);
  const passed = met && !parts.some((p) => p.absent || p.met === false) && !heads.some((h) => h.met === false);
  const g = passed ? gradeFor(Math.floor((totalMilli * 100_000) / maxMilli), table) : { grade: absent ? "AB" : failGradeOf(table), pointsTenths: 0 };
  const sumOf = (by: MarksPart["givenBy"]) => {
    const got = parts.filter((p) => p.givenBy === by && p.milli !== null);
    return got.length ? got.reduce((a, p) => a + p.milli!, 0) : null;
  };
  return {
    internalMilli: sumOf("COLLEGE"),
    externalMilli: sumOf("EXAMINATION"),
    graceMilli: parts.reduce((a, p) => a + p.graceMilli, 0),
    totalMilli,
    maxMilli,
    ...g,
    passed,
    absent,
    parts: { parts, heads, minPercent, met },
  };
}

/**
 * A COURSE'S OUTCOME, WITH A TABLE OR WITHOUT: the one question a run, a grace and a revaluation ask. Without a table the
 * answer is `courseOutcome`'s, word for word.
 */
export function courseVerdict(course: { plan: MarksPlan | null; rules: ExamRules; table: readonly GradeRow[] }, from: MarkSources): Verdict {
  if (course.plan) return judgeByPlan(course.plan, marksByPart(course.plan, from), course.rules, course.table);
  const { row, lock } = from;
  const m = { internalMilli: row?.internalMilli ?? lock?.milli ?? null, externalMilli: row?.externalMilli ?? null, absent: row?.absent ?? false, graceMilli: row?.graceMilli ?? 0 };
  return { internalMilli: m.internalMilli, externalMilli: m.absent ? null : m.externalMilli, graceMilli: m.graceMilli, ...courseOutcome(m, course.rules, course.table), parts: null };
}

/* ------------------------------------------- what is carried, what is sat */

/**
 * WHAT A STUDENT WHO FAILED KEEPS OF THE EXAMINATION, by part, from the result as it was judged; every other examination
 * part is sat again. College marks are never carried here: they come from the latest lock.
 *
 *  - Cancelled for malpractice: nothing, whatever the course's choice.
 *  - Failed only inside, with the total and every head that holds a paper reached: everything, whatever the choice, so
 *    nothing is sat. A head of college marks alone that fell short is inside too: no paper could mend it.
 *  - "Failed parts": a part that met its own pass mark, or that has none and stands under a head that met its own. Where a
 *    head alone fell short, all of its parts are sat again; where only the total did, all of the course.
 *  - "Failed heads": the parts of a head that passed. A part under no head stands for itself.
 *  - "Whole course": nothing.
 */
export function carryFrom(plan: MarksPlan, last: ResultParts, run: NonNullable<ResultPart["carriedFrom"]>, cancelled: boolean): Record<string, CarriedMark> {
  if (cancelled) return {};
  const failed = (p: ResultPart) => p.absent || p.met === false;
  const short = last.heads.filter((h) => h.met === false);
  const paperShort = short.some((h) => last.parts.some((p) => p.head === h.key && p.givenBy === "EXAMINATION"));
  const exam = last.parts.filter((p) => p.givenBy === "EXAMINATION" && plan.parts.some((x) => x.key === p.key));
  const onlyInside = last.met && !paperShort && !exam.some(failed) && (short.length > 0 || last.parts.some(failed));
  const onlyTotal = !last.met && short.length === 0 && !last.parts.some(failed);
  const kept = (p: ResultPart): boolean => {
    if (p.milli === null) return false;
    if (onlyInside) return true;
    if (onlyTotal || plan.resit === "COURSE") return false;
    const head = last.heads.find((h) => h.key === p.head);
    const siblings = head ? last.parts.filter((x) => x.head === head.key) : [];
    if (plan.resit === "HEADS" && head) return !siblings.some(failed) && (head.met ?? siblings.some((x) => x.met === true));
    if (head?.met === false && !siblings.some(failed)) return false;
    return p.met ?? head?.met ?? false;
  };
  return Object.fromEntries(exam.filter(kept).map((p) => [p.key, { milli: p.milli!, graceMilli: p.graceMilli, from: p.carriedFrom ?? run }]));
}

/** The examination parts still to sit, in the table's order. None: the course waits for new college marks. */
export const partsToSit = (plan: MarksPlan, carried: Readonly<Record<string, CarriedMark>>): MarksPart[] => partsGivenBy(plan, "EXAMINATION").filter((p) => !carried[p.key]);

/* ------------------------------------------ the class by marks, the finish */

/** Marks got of marks possible, in thousandths of a per cent; null with no marks possible. A paper cancelled for unfair means got none. */
export function percentOfMarks(rows: readonly { totalMilli: number; maxMilli: number; partsJson?: string | null }[]): number | null {
  const max = rows.reduce((a, r) => a + r.maxMilli, 0);
  return max > 0 ? Math.floor((rows.reduce((a, r) => a + (readResultParts(r.partsJson)?.cancelled ? 0 : r.totalMilli), 0) * 100_000) / max) : null;
}

/**
 * THE CLASS AND THE SUBJECT DISTINCTIONS OF A PROGRAMME THAT GIVES THEM BY MARKS. The percentage is over every regular
 * course of the session, with credits or without. The class is a first attempt's alone: a session that is not
 * supplementary, passed in full, with none of its regular courses failed in an earlier published result
 * (`failedBefore` of marks-carry.ts, by `sittingKey`), since a year repeated is a regular session too. `status` is the term's, which counts the
 * old papers sat beside them and a subject barred. A programme that goes by the grade average gets nothing from here.
 */
export function classByMarks(
  rows: readonly (Sitting & { kind: string; totalMilli: number; maxMilli: number })[],
  term: { sessionKind: string; status: string; failedBefore: ReadonlySet<SittingKey> },
  rules: Pick<ExamRules, "classBy" | "percentBands" | "subjectDistinctionPercent">,
): { percentMilli: number | null; cls: NonNullable<ExamRules["percentBands"]>[number]["cls"] | null; distinctions: string[] } {
  if (rules.classBy !== "PERCENT") return { percentMilli: null, cls: null, distinctions: [] };
  const regular = rows.filter((r) => r.kind === "REGULAR");
  const percentMilli = percentOfMarks(regular);
  if (percentMilli === null || term.status !== "PASS" || term.sessionKind === "SUPPLEMENTARY" || regular.some((r) => term.failedBefore.has(sittingKey(r)))) return { percentMilli, cls: null, distinctions: [] };
  const from = rules.subjectDistinctionPercent;
  return {
    percentMilli,
    cls: [...(rules.percentBands ?? [])].sort((a, b) => b.minPercent - a.minPercent).find((b) => percentMilli >= b.minPercent * 1000)?.cls ?? null,
    distinctions: from === undefined ? [] : regular.filter((r) => reaches(r.totalMilli, from, r.maxMilli)).map((r) => r.courseId),
  };
}

/**
 * Whether a programme that counts no credits is finished: every core course of the scheme passed, every elective the
 * student registered for passed, and no paper open. A scheme with no core course finishes nobody.
 */
export function finishedByCourses(s: { core: readonly string[]; electives: readonly string[]; passed: ReadonlySet<string>; openBacklogs: number }): { done: boolean; passed: number; needed: number } {
  const asked = [...new Set([...s.core, ...s.electives])];
  const passed = asked.filter((id) => s.passed.has(id)).length;
  return { done: s.core.length > 0 && passed === asked.length && s.openBacklogs === 0, passed, needed: asked.length };
}
