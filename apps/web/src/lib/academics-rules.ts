/**
 * The arithmetic of the college's academics (4 October 2026), with no
 * database and no session, so the suite, the data audit and every reader
 * share one reading of each rule.
 *
 *   - a lecture's attendance: late counts as attended; the percentage is
 *     attended over held, to one decimal, and null before anything is marked;
 *   - the projection: how many of the lectures still to come may be missed
 *     with the percentage kept at the threshold (negative: how many short
 *     even with full attendance);
 *   - the internal total: each component's marks over its maximum, times its
 *     weight, summed, in hundredths of a mark — the figure InternalLock
 *     freezes and data:audit recomputes;
 *   - outcome attainment on the NBA's three levels;
 *   - a course file's coverage against the term's elapsed fraction, on the
 *     syllabus module's rule (behind when two or more weeks short).
 */

import { FACULTY_DESIGNATIONS, FIRST_DEGREE_LEVELS, STREAM_PRESETS, prescribedHoursSchema, teachingHoursAsked, type AicteField, type AttainmentRules, type PrescribedHours, type StreamCode, type TeachingHoursCouncil } from "@edulink/contracts";

export type Mark = "PRESENT" | "ABSENT" | "LATE";

export function attendedOf(marks: readonly string[]): { held: number; attended: number } {
  let attended = 0;
  for (const m of marks) if (m === "PRESENT" || m === "LATE") attended += 1;
  return { held: marks.length, attended };
}

/** Attended over held, to one decimal; null with nothing held. */
export function percentOf(attended: number, held: number): number | null {
  if (held <= 0) return null;
  return Math.round((attended / held) * 1000) / 10;
}

/**
 * How many of `remaining` lectures may be missed and the percentage still
 * reach `threshold` at the end of term: the largest m with
 * (attended + remaining − m) / (held + remaining) ≥ threshold %. Negative
 * when even full attendance falls short (by that many lectures).
 */
export function canMissMore(input: { attended: number; held: number; remaining: number; threshold: number }): number {
  const { attended, held, remaining, threshold } = input;
  const total = held + remaining;
  if (total === 0) return 0;
  // attended + remaining − m ≥ threshold/100 × total, in integers to dodge floating error.
  const need = Math.ceil((threshold * total) / 100 - 1e-9);
  const m = attended + remaining - need;
  return m >= 0 ? Math.min(m, remaining) : m;
}

/** Whether a student may sit: at or above the threshold, or condoned. A course with nothing held yet is not a shortfall. */
export function isEligible(percent: number | null, threshold: number, condoned: boolean): boolean {
  return condoned || percent === null || percent >= threshold;
}

export type ComponentRule = { id: string; maxMarks: number; weight: number };

/**
 * A student's internal total in hundredths of a mark: Σ marks/max × weight.
 * `marksTenths` by component id; a missing or null entry (absent) counts
 * nothing. Rounded once, at the end.
 */
export function internalTotalHundredths(components: readonly ComponentRule[], marksTenths: ReadonlyMap<string, number | null>): number {
  let sum = 0;
  for (const c of components) {
    const m = marksTenths.get(c.id);
    if (m === null || m === undefined || c.maxMarks <= 0) continue;
    // (m / 10) / max × weight × 100 = m × weight × 10 / max
    sum += (m * c.weight * 10) / c.maxMarks;
  }
  return Math.round(sum);
}

export const sumWeights = (components: readonly { weight: number }[]) => components.reduce((a, c) => a + c.weight, 0);

/** A course's credits in tenths, 15 for one and a half: the exact figure where the office typed one, else lecture, tutorial and practical credits added. The one reading of them. */
export const creditTenthsOf = (c: { creditsL: number; creditsT: number; creditsP: number; creditsTenths: number | null }) => c.creditsTenths ?? (c.creditsL + c.creditsT + c.creditsP) * 10;

/** Credits as the API gives them: the nearest whole number for an installed phone, which reads no other (never 0 for a course that carries some), and the exact tenths beside it where that is not whole. */
export function creditsForPhones(tenths: number): { credits: number; creditsTenths?: number } {
  if (tenths % 10 === 0) return { credits: tenths / 10 };
  return { credits: Math.max(1, Math.round(tenths / 10)), creditsTenths: tenths };
}

/** The hours prescribed for a course, as stored; null where none are, or where what is stored cannot be read. */
export function readPrescribedHours(raw: string | null): PrescribedHours | null {
  if (!raw) return null;
  try {
    const parsed = prescribedHoursSchema.safeParse(JSON.parse(raw));
    return parsed.success && Object.values(parsed.data).some(Boolean) ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The share of a component's maximum that counts as attaining its outcomes. */
export const ATTAINMENT_TARGET_PERCENT = 60;

/**
 * What a course counts by until the college sets its own figures (NBA-02). The final examination's share has no figure
 * here on purpose: it is the college's to choose, and until then the final examination is not counted.
 */
export const DEFAULT_ATTAINMENT: AttainmentRules = { finalPercent: null, targetPercent: ATTAINMENT_TARGET_PERCENT, level3: 70, level2: 60, level1: 50, surveyPercent: 20 };

/** The NBA's levels: 3 when 70 % or more of the students reach the target, 2 at 60 %, 1 at 50 %, else 0, or at the college's own shares. */
export function attainmentLevel(reached: number, assessed: number, at: Pick<AttainmentRules, "level3" | "level2" | "level1"> = DEFAULT_ATTAINMENT): number | null {
  if (assessed <= 0) return null;
  const reaches = (percent: number) => reached * 100 >= percent * assessed;
  return reaches(at.level3) ? 3 : reaches(at.level2) ? 2 : reaches(at.level1) ? 1 : 0;
}

/** The marks' part of a level: internal and final by the college's share, or the one there is; never the internal where the college counts the final examination alone. */
export function marksLevel(internal: number | null, final: number | null, finalPercent: number | null): number | null {
  if (!finalPercent) return internal;
  if (final === null) return finalPercent === 100 ? null : internal;
  if (internal === null) return final;
  return Math.round(internal * (100 - finalPercent) + final * finalPercent) / 100;
}

/** Direct and indirect combined, 80:20 as most affiliating universities ask unless the college sets another share; the direct alone while the exit survey is not in. */
export function combinedLevel(direct: number | null, indirect: number | null, surveyPercent: number = DEFAULT_ATTAINMENT.surveyPercent): number | null {
  if (surveyPercent === 0) return direct;
  if (direct === null) return indirect;
  if (indirect === null) return direct;
  return Math.round(direct * (100 - surveyPercent) + indirect * surveyPercent) / 100;
}

/** A programme outcome's attainment: the course outcomes mapped to it, weighted by the mapping's level (1–3). */
export function poAttainment(rows: readonly { coLevel: number | null; mapLevel: number }[]): number | null {
  let num = 0;
  let den = 0;
  for (const r of rows) {
    if (r.coLevel === null) continue;
    num += r.coLevel * r.mapLevel;
    den += r.mapLevel;
  }
  return den === 0 ? null : Math.round((num / den) * 100) / 100;
}

/** Days between two YYYY-MM-DD keys. */
export function daysBetweenKeys(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number) as [number, number, number];
  const [by, bm, bd] = b.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** How far through the term `today` is, 0–1. */
export function termElapsed(startsOn: string, endsOn: string, today: string): number {
  const span = daysBetweenKeys(startsOn, endsOn);
  if (span <= 0) return today >= endsOn ? 1 : 0;
  return Math.min(1, Math.max(0, daysBetweenKeys(startsOn, today) / span));
}

/** The syllabus module's rule: by now this many weeks should be taught; behind at two or more short. */
export function coverage(planned: number, taught: number, elapsed: number): { expected: number; behind: boolean } {
  const expected = Math.round(elapsed * planned);
  return { expected, behind: expected - taught >= 2 };
}

/** Two weekly slots clash when they fall on the same weekday and period. */
export const slotKey = (s: { weekday: number; periodId: string }) => `${s.weekday}|${s.periodId}`;

/** A programme as the councils' norms are looked up: its council, and its stream (the college's only one where none is on it). */
export type NormProgramme = { regulator: string; stream: string | null; code?: string; name?: string; level?: string; durationYears?: number };

/** The council whose teaching hours a programme's teachers are held to: null where the stream's own council (pharmacy, law, architecture…) sets hours that are not held here. */
function hoursCouncil(p: NormProgramme): TeachingHoursCouncil | null {
  const own = p.stream ? STREAM_PRESETS[p.stream as StreamCode]?.regulators[0] : undefined;
  if (own && own !== "AICTE" && own !== "UGC") return null;
  return p.regulator === "AICTE" || p.regulator === "UGC" ? p.regulator : null;
}

/** …and of a teacher of several programmes: one programme of another council leaves the teacher to the college's own band. */
export function hoursCouncilOf(programmes: readonly NormProgramme[]): TeachingHoursCouncil | null {
  const councils = programmes.map(hoursCouncil);
  if (!councils.length || councils.includes(null)) return null;
  return councils.includes("AICTE") ? "AICTE" : "UGC";
}

/** No stream is of design or of planning, so such a course is known by its name: "Machine design" of an M.Tech is neither. */
const DESIGN = /\b[BM]\.?\s?Des(ign)?\b|\b(bachelor|master)s? of design\b/i;
const PLANNING = /\b[BM]\.?\s?Plan(ning)?\b|\b(bachelor|master)s? of (\w+ (and \w+ )?)?planning\b/i;
const COMPUTER_APPLICATIONS = /\bP\.?\s?G\.?\s?D\.?\s?C\.?\s?A\b|computer application/i;

/**
 * The row of AICTE's table of teachers for a programme. BCA and MCA are of the management stream and have its numbers.
 * An integrated planning course asks two different numbers in its earlier and later years, so it is not worked out here;
 * nor is architecture, whose council's number is not among the norms held.
 */
export function aicteFieldOf(p: NormProgramme): AicteField | null {
  if (p.regulator !== "AICTE") return null;
  const called = `${p.code ?? ""} ${p.name ?? ""}`;
  if (PLANNING.test(called)) return p.level === "UG" && (p.durationYears ?? 4) > 4 ? null : "PLANNING";
  if (DESIGN.test(called)) return "DESIGN";
  // A PGDM is asked what an MBA is; a postgraduate diploma in computer applications is none, and has no row.
  if (p.level === "PG_DIPLOMA" && COMPUTER_APPLICATIONS.test(called)) return "COMPUTER_APPLICATIONS";
  return p.stream === "ENGINEERING" || p.stream === "MANAGEMENT" ? p.stream : null;
}

/**
 * A BBA, BCA or BMS recorded under the UGC: AICTE approves these courses, whatever stream the college keeps them in
 * (ADMIT-05). Known by the degree's letters or its name; an integrated law degree (BBA LL.B.) answers to the Bar Council.
 */
export function underUgcButAicte(p: { code: string; name: string; regulator: string; level: string }): boolean {
  if (p.regulator !== "UGC" || !FIRST_DEGREE_LEVELS.includes(p.level)) return false;
  const called = `${p.code} ${p.name}`.replace(/\./g, "");
  return !/\bLL\s?B\b/i.test(called) && /\b(BBA|BCA|BMS)\b|\bbachelors? (of|in) (business administration|computer applications?|management studies)\b/i.test(called);
}

export type TeacherLoad = { state: "UNDER" | "WITHIN" | "OVER"; norm: number | null; short?: number; otherDuties?: boolean };

/**
 * A faculty member's weekly hours against the fewest the council asks of the rank, or, where it names none or no rank is
 * on record, against the college's own band. A council sets no most: the college's holds, but never below what is asked.
 */
export function loadState(hours: number, band: { min: number; max: number }, asked: { council: TeachingHoursCouncil | null; designation: string | null; otherDuties: boolean }): TeacherLoad {
  const rank = FACULTY_DESIGNATIONS.find((d) => d === asked.designation) ?? null;
  const norm = asked.council ? teachingHoursAsked(asked.council, rank, asked.otherDuties) : null;
  const min = norm ?? band.min;
  const state = hours < min ? "UNDER" : hours > Math.max(band.max, min) ? "OVER" : "WITHIN";
  if (norm === null) return { state, norm };
  // Said only where it lowers the hours: a principal's six stay six.
  return { state, norm, short: Math.max(0, norm - hours), otherDuties: norm < teachingHoursAsked(asked.council!, rank, false)! };
}

/** Marks typed by a person ("7.5", "AB" for absent) in tenths; undefined when it is not a number. */
export function parseMarks(raw: string): number | null | undefined {
  const v = raw.trim();
  if (/^(ab|abs|absent|-)$/i.test(v)) return null;
  if (!/^\d+(\.\d)?$/.test(v)) return undefined;
  return Math.round(Number(v) * 10);
}

/**
 * A term's registration window against today, the college's day key
 * (A3-journeys-28): a window that opens on 01/11 was listed as "Registration
 * closed" in October, which a registrar reads as missed. Not yet open, open
 * (the closing day included), or over.
 */
export function registrationWindow(opensOn: string, closesOn: string, today: string): "UPCOMING" | "OPEN" | "CLOSED" {
  if (today < opensOn) return "UPCOMING";
  return today <= closesOn ? "OPEN" : "CLOSED";
}
