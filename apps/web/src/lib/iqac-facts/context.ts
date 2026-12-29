import "server-only";
import { db } from "../db";
import { sessionsOf, type LeftOut, type RollStudent, type StaffPerson } from "../on-the-rolls";
import type { Facts } from "../iqac-rules";
import { readActivities, type ActivityRow } from "./activities";
import { readProgrammes, type ProgrammeRow } from "./courses";
import type { Entered } from "./entered";
import { readPeople } from "./people";

/**
 * WHAT EVERY GROUP OF FACTS READS (lib/iqac-facts.ts joins the groups): the years of the window, the college's own days
 * and the people of each year. Read once, before any group, so that every figure of one gathering is cut from the same
 * people. What two groups count from — the activity register, the programmes — is read here too, by the reader of the
 * group that owns the rows.
 */

export type FactSource = "ROWS" | "ENTERED" | "MISSING";
/** `steps:` names the options counted and, after the bar, those not shown yet; `passed:` the surveys too small to be used. */
export type FactReason = "entered" | "zero" | `module:${string}` | `results:${number}` | `years:${string}` | `agreements:${number}` | `courses:${number}` | `trainings:${number}` | `attended:${number}` | `unmarked:${number}` | `held:${number}` | `steps:${string}` | `passed:${string}` | `seats:${number}/${number}` | `letters:${number}` | `studying:${string}`;
export const stepsReason = (counted: readonly string[], notShown: readonly string[]): FactReason => `steps:${counted.join(",")}|${notShown.join(",")}`;
export type EvidenceRow = { type: string; id: string; label: string };
export type YearPeople = { year: number; students: number; teachers: number; doctorates: number; staff: number };
/** Of a year's teachers: those counted who served part of it, with their dates, and how many the college took off. */
export type YearTeachers = { year: number; partYear: { id: string; name: string; joined: string | null; left: string | null }[]; takenOff: number };
export type UnsureCounts = { studentsNoAdmissionDay: number; studentsClosedNoDay: number; teachersNoJoiningDay: number; teachersNoRecord: number };
/** What one group gives back: its own figures, where each came from, why it is missing and the rows behind it. */
export type GroupFacts = { facts: Facts; source: Record<string, FactSource>; reasons: Record<string, FactReason>; evidence: Record<string, EvidenceRow[]> };

export type GatherOptions = { /** The yearly report counts doctorates alone, as an autonomous college does everywhere (NAAC 2.4.2). */ doctoratesOnly?: boolean };

export type FactsContext = {
  schoolId: string;
  windowFrom: string;
  windowTo: string;
  now: Date;
  opts: GatherOptions;
  entered: Entered;
  /** The academic years of the window, by the year each begins in; `begun` are those that have begun and `latest` the last of these. */
  years: number[];
  begun: number[];
  latest: number;
  /** The years that are over: a batch passes out at the end of its last one, so what is divided by outgoing students reads these alone. */
  over: number[];
  /** The first and the last moment of the window's academic years. */
  fromDate: Date;
  toDate: Date;
  /** The college's time zone: a day is the college's own. */
  zone: string;
  autonomous: boolean;
  /** The students counted (NAAC's own count), and those on the rolls of each year begun. */
  counted: RollStudent[];
  rolls: Map<number, RollStudent[]>;
  /** The full-time teachers and the whole staff of each year begun, without those the college took off the year (`leftOut`). */
  fullTimeBy: Map<number, StaffPerson[]>;
  staffBy: Map<number, StaffPerson[]>;
  leftOut: Map<number, LeftOut>;
  teachersBy: YearTeachers[];
  /** A count of each year begun, averaged over them. */
  average: (count: (year: number) => number) => number;
  activities: ActivityRow[];
  programmes: ProgrammeRow[];
};

/** The moment the figures are read at. A paper for a year still running is handed that year's end, and what is open today must not read as closed or late in it. */
export const latestMoment = (c: Pick<FactsContext, "now">): Date => new Date(Math.min(c.now.getTime(), Date.now()));

/** The academic years (June to May) a window covers, by starting year. */
export function academicYears(windowFrom: string, windowTo: string): number[] {
  const from = Number(windowFrom.slice(0, 4)) - (Number(windowFrom.slice(5, 7)) < 6 ? 1 : 0);
  const to = Number(windowTo.slice(0, 4)) - (Number(windowTo.slice(5, 7)) < 6 ? 1 : 0);
  const out: number[] = [];
  for (let y = from; y <= to; y += 1) out.push(y);
  return out.length ? out : [from];
}
export const yearStart = (y: number) => new Date(Date.UTC(y, 5, 1));
export const yearEnd = (y: number) => new Date(Date.UTC(y + 1, 4, 31, 23, 59, 59));
export const academicYearAt = (d: Date) => d.getUTCFullYear() - (d.getUTCMonth() < 5 ? 1 : 0);
export const keyIn = (key: string, from: string, to: string) => key >= from && key <= to;
const round4 = (x: number) => Math.round(x * 10000) / 10000;
/** The batches left out while their last year of study runs or is ahead, by the year each passes out in; null when none is. */
export const stillStudying = (c: Pick<FactsContext, "years" | "over">): FactReason | null => {
  const ahead = c.years.filter((y) => !c.over.includes(y));
  return ahead.length ? `studying:${ahead.map((y) => y + 1).join(",")}` : null;
};

export const TEACHER_ROLES = ["FACULTY", "HOD"];
export const STAFF_ROLES = ["ADMIN", "PRINCIPAL", "FACULTY", "HOD", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS", "LIBRARIAN", "WARDEN", "DRIVER", "TEACHER", "SUPPORT"]; // SUPPORT: owner-batch-item2a

/** The most academic years one gathering reads (TA-071): a cycle is five, an IIQA five, a NIRF three; a stored window asking for more is cut to its first six. */
export const MAX_WINDOW_YEARS = 6;

export async function factsContext(schoolId: string, windowFrom: string, windowTo: string, entered: Entered, now: Date, opts: GatherOptions): Promise<FactsContext> {
  const years = academicYears(windowFrom, windowTo).slice(0, MAX_WINDOW_YEARS);
  const { timezone: zone, kind } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true, kind: true } });
  const autonomous = kind === "AUTONOMOUS_COLLEGE";
  // Nobody is on the rolls of a year that has not begun, also where `now` is the end of a window still running.
  const latest = Math.min(years[years.length - 1]!, academicYearAt(now), academicYearAt(new Date()));
  const begun = years.filter((y) => y <= latest);
  const [people, activities, programmes] = await Promise.all([
    sessionsOf(schoolId, years).then((sessions) => readPeople({ schoolId, zone, autonomous, begun, sessions })),
    readActivities(schoolId, windowFrom, windowTo),
    readProgrammes(schoolId, years[0]!, years[years.length - 1]!),
  ]);
  return {
    schoolId,
    windowFrom,
    windowTo,
    now,
    opts,
    entered,
    years,
    begun,
    latest,
    over: years.filter((y) => yearEnd(y) <= latestMoment({ now })),
    fromDate: yearStart(years[0]!),
    toDate: yearEnd(years[years.length - 1]!),
    zone,
    autonomous,
    ...people,
    average: (count) => (begun.length ? round4(begun.reduce((a, y) => a + count(y), 0) / begun.length) : 0),
    activities,
    programmes,
  };
}

/** Where a group writes: only the names it has given itself. */
export type FactSheet<K extends string> = {
  /** A figure with the rows behind it (`source`: where it is not the rows that give it); null where the rows give none, with the module that would hold them. */
  set: (key: K, value: number | null, from?: { module?: string; evidence?: EvidenceRow[]; source?: FactSource }) => void;
  /** Why a figure is missing or not whole, where that is not a module's name. */
  because: (key: K, reason: FactReason) => void;
};

export type FactGroup = { name: string; keys: readonly string[]; gather: (c: FactsContext) => Promise<GroupFacts> };

/**
 * One group of facts: its name, the figures it owns and how it counts them. The sheet takes no other figure's name, so
 * one group never writes over another's (tests/gap-split.test.ts holds that no name stands in two groups).
 */
export function factGroup<const K extends string>(name: string, keys: readonly K[], count: (c: FactsContext, sheet: FactSheet<K>) => void | Promise<void>): FactGroup {
  return {
    name,
    keys,
    gather: async (c) => {
      const out: GroupFacts = { facts: {}, source: {}, reasons: {}, evidence: {} };
      await count(c, {
        set: (key, value, from = {}) => {
          out.facts[key] = value;
          out.source[key] = value === null ? "MISSING" : (from.source ?? "ROWS");
          if (value === null && from.module) out.reasons[key] = `module:${from.module}`;
          if (from.evidence?.length) out.evidence[key] = from.evidence.slice(0, 50);
        },
        because: (key, reason) => {
          out.reasons[key] = reason;
        },
      });
      return out;
    },
  };
}
