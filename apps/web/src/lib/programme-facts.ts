import "server-only";
import { FILING_TEXT, PROGRAMME_FACTS, programmeFactsShape, type MotherTongue, type programmeLanguagesSchema, type ProgrammeMode } from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import type { z } from "zod";
import { LANGUAGE_KEY } from "@/components/pupil-record-words";
import { dateKeyInZone, isoToDisplayDate } from "./dates";
import { db } from "./db";
import { translator, type TranslationKey } from "./i18n/dictionary";
import { readJson, writeJson } from "./json";
import { RuleRefusal } from "./rule-refusal";

/**
 * WHAT THE YEARLY NATIONAL RETURN ASKS OF A PROGRAMME (December 2026): its length in months, first year, way of teaching,
 * languages, examination system and basis of admission, as the office types them, and the lines the return prints.
 */

export type ProgrammeFacts = z.infer<z.ZodObject<typeof programmeFactsShape>>;
type Stored = { months: number | null; startYear: number | null; mode: string | null; languagesJson: string | null; examSystem: string | null; admissionBasis: string | null };
export const FACT_COLUMNS = { months: true, startYear: true, mode: true, languagesJson: true, examSystem: true, admissionBasis: true } as const;

/** The facts stored on a programme; a value no list knows reads as not said. */
export function factsOf(p: Stored): { [K in keyof ProgrammeFacts]-?: NonNullable<ProgrammeFacts[K]> | null } {
  const raw: Record<(typeof PROGRAMME_FACTS)[number], unknown> = { months: p.months, startYear: p.startYear, mode: p.mode, languages: p.languagesJson ? readJson<z.infer<typeof programmeLanguagesSchema>>(p.languagesJson, { teaching: [], examination: [] }) : null, examSystem: p.examSystem, admissionBasis: p.admissionBasis };
  return Object.fromEntries(PROGRAMME_FACTS.map((k) => { const read = programmeFactsShape[k].safeParse(raw[k]); return [k, read.success ? (read.data ?? null) : null]; })) as ReturnType<typeof factsOf>;
}

/** The columns a save writes: what was left out of it stays as stored. */
export function factColumns(input: ProgrammeFacts): Partial<Stored> {
  const { languages, ...rest } = Object.fromEntries(PROGRAMME_FACTS.filter((k) => input[k] !== undefined).map((k) => [k, input[k]])) as ProgrammeFacts;
  const named = languages && { teaching: [...new Set(languages.teaching)], examination: [...new Set(languages.examination)] };
  return { ...rest, ...(languages !== undefined ? { languagesJson: named && named.teaching.length + named.examination.length ? writeJson(named) : null } : {}) };
}

/** The months say the same years as the programme's own number, which counts a year begun; and nothing begins later than next year. */
export function checkProgrammeFacts(months: number | null | undefined, durationYears: number, startYear: number | null | undefined, thisYear: number): void {
  if (months && Math.ceil(months / 12) !== durationYears) throw new RuleRefusal("academics.refuseMonths", 422, { months, years: durationYears, meant: Math.ceil(months / 12) }, "months");
  if (startYear && startYear > thisYear + 1) throw new RuleRefusal("academics.refuseStartYear", 422, { year: thisYear + 1 }, "startYear");
}

/** The last semester of a programme: by its length in months where that is given (one of 6 months ends in semester 1, one of 18 in semester 3), else two a year. */
export const lastSemester = (p: { months: number | null; durationYears: number }): number => (p.months ? Math.ceil(p.months / 6) : p.durationYears * 2);

/**
 * The levels NAAC's count of students leaves out (extended profile 1.1): doctoral students at every college, and at an
 * autonomous one its diploma and certificate students too. The manual does not name a postgraduate diploma, so it counts.
 * Whatever is set against that count (the students helped with fees) leaves out the same ones.
 */
export const naacLevelsOut = (autonomous: boolean): string[] => (autonomous ? ["DOCTORATE", "DIPLOMA", "CERTIFICATE"] : ["DOCTORATE"]);

/**
 * The programmes that ran in an academic year: those open at its end or closed later, and one closed within the year whose
 * last students were still here in it. A programme is closed when nobody studies in it any more, so its last year's
 * students would otherwise leave that year's returns on the day the office closes it. One first taught in a later year is
 * not among them, unless somebody had joined it by then. Of several years, `year` is the first and `last` the last.
 *
 * A graduate let go between June and November with the results studied last in the year before and is on no roll of the
 * new one (lastDayStudied in on-the-rolls.ts), so none of them keeps a closed programme in it.
 */
export const ranIn = (year: number, last = year): Prisma.ProgrammeWhereInput => {
  const [from, to] = [new Date(`${year}-06-01T00:00:00.000Z`), new Date(`${year + 1}-05-31T23:59:59.999Z`)];
  const withResults = { leftAt: { gte: from, lt: new Date(`${year}-12-01T00:00:00.000Z`) }, programmeEnrolments: { some: { status: "COMPLETED" } } };
  return {
    AND: [
      { OR: [{ archivedAt: null }, { archivedAt: { gt: to } }, { archivedAt: { gt: from }, seats: { some: { student: { leftAt: { gte: from }, NOT: withResults } } } }] },
      { OR: [{ startYear: null }, { startYear: { lte: last } }, { seats: { some: { entryYear: { lte: last } } } }] },
    ],
  };
};

const say = translator("en", "COLLEGE");
const word = (list: "level" | "mode" | "examSystem" | "admissionBasis", code: string) => say(`academics.${list}${code}` as TranslationKey);
/** A level as the papers print it: the three they always had by their short name, the others in words. */
export const levelOnPaper = (level: string): string => (["UG", "PG", "DIPLOMA", ""].includes(level) ? level : word("level", level));

/** A length as the papers print it: in months where the office gave them, as a course of six months is one year begun; else in years. */
export const lengthOnPaper = (p: { durationYears: number; months?: number | null }): string | number => (p.months ? FILING_TEXT.lengthMonths.replace("{n}", String(p.months)) : p.durationYears);

type Counted = { id: string; code: string; name: string; level: string; durationYears: number; enrolled: number };
/**
 * The return's lines of each programme beside its students: what the form asks about the programme itself. One closed
 * within the year is named with the day it closed, whether or not it still had students in that year. Where any programme is
 * taught at a distance or online, the students of each way of teaching stand apart.
 */
export async function programmeFactRows(schoolId: string, year: number, zone: string, counted: readonly Counted[], heading: string): Promise<string[][]> {
  const yearEnd = new Date(`${year + 1}-05-31T23:59:59.999Z`);
  const rows = await db.programme.findMany({
    where: { schoolId, OR: [{ id: { in: counted.map((p) => p.id) } }, { archivedAt: { gt: new Date(`${year}-05-31T23:59:59.999Z`), lte: yearEnd } }] },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true, level: true, durationYears: true, archivedAt: true, ...FACT_COLUMNS },
  });
  const on = new Map(counted.map((p) => [p.id, p]));
  const none = say("academics.factNotSaid");
  const languages = (list: readonly MotherTongue[] | undefined) => (list?.length ? list.map((l) => say(LANGUAGE_KEY[l])).join("; ") : none);
  const ask = (["fieldLevel", "fieldMonths", "factStatus", "fieldStartYear", "fieldMode", "fieldExamSystem", "fieldAdmissionBasis", "fieldTeachingIn", "fieldExaminationIn"] as const).map((k) => say(`academics.${k}`)).join(" / ");
  const lines = rows.map((p) => {
    const f = factsOf(p);
    const here = on.get(p.id);
    const status = p.archivedAt && p.archivedAt <= yearEnd ? say("academics.closedOn", { date: isoToDisplayDate(dateKeyInZone(p.archivedAt, zone)) }) : say(here?.enrolled ? "academics.statusRunning" : "academics.statusNoStudents");
    return [heading, `${p.code} ${p.name}`, ask, [word("level", p.level), f.months ?? p.durationYears * 12, status, f.startYear ?? none, word("mode", f.mode ?? "REGULAR"), f.examSystem ? word("examSystem", f.examSystem) : none, f.admissionBasis ? word("admissionBasis", f.admissionBasis) : none, languages(f.languages?.teaching), languages(f.languages?.examination)].join(" / ")];
  });
  const modeOf = new Map(rows.map((p) => [p.id, factsOf(p).mode ?? "REGULAR"]));
  const modes = (["REGULAR", "EVENING", "DISTANCE", "ONLINE"] as const satisfies readonly ProgrammeMode[]).map((mode) => ({ mode, of: counted.filter((p) => modeOf.get(p.id) === mode) })).filter((m) => m.of.length);
  if (!modes.some((m) => m.mode === "DISTANCE" || m.mode === "ONLINE")) return lines;
  return [...lines, ...modes.map((m) => [heading, `${say("academics.fieldMode")}: ${word("mode", m.mode)}`, say("academics.factProgrammesStudents"), `${m.of.length} / ${m.of.reduce((n, p) => n + p.enrolled, 0)}`])];
}
