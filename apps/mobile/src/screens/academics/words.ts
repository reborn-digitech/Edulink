import type { TranslationKey } from "@edulink/i18n";
import { presetUnion, type AttainmentBasis, type CourseAttendance, type FacultyHome, type HodHome, type StreamCode } from "@edulink/contracts";

/** The academics module's coded words on the phone, as the web's components/academics/parts.tsx has them. */
export const MARK_KEY: Record<"PRESENT" | "ABSENT" | "LATE", TranslationKey> = { PRESENT: "academics.markPRESENT", ABSENT: "academics.markABSENT", LATE: "academics.markLATE" };
export const KIND_KEY: Record<string, TranslationKey> = { CORE: "academics.kindCORE", ELECTIVE: "academics.kindELECTIVE", MINOR: "academics.kindMINOR", HONOURS: "academics.kindHONOURS", OPEN: "academics.kindOPEN" };
export const LECTURE_KIND_KEY: Record<string, TranslationKey> = { LECTURE: "academics.lectureLECTURE", LAB: "academics.lectureLAB", TUTORIAL: "academics.lectureTUTORIAL", MOOT_COURT: "academics.lectureMOOT_COURT", TRAINING_DAY: "academics.lectureTRAINING_DAY", SEMINAR: "academics.lectureSEMINAR", TUTORIAL_TEST: "academics.lectureTUTORIAL_TEST", FIELD_VISIT: "academics.lectureFIELD_VISIT" };
export const GROUND_KEY: Record<string, TranslationKey> = { MEDICAL: "academics.groundMEDICAL", SPORTS: "academics.groundSPORTS", NCC_NSS: "academics.groundNCC_NSS", CULTURAL: "academics.groundCULTURAL", BEREAVEMENT: "academics.groundBEREAVEMENT", OTHER: "academics.groundOTHER" };
export const CONDONATION_KEY: Record<string, TranslationKey> = { ASKED: "academics.condASKED", HOD_APPROVED: "academics.condHOD_APPROVED", FORWARDED: "academics.condFORWARDED", PRINCIPAL_APPROVED: "academics.condPRINCIPAL_APPROVED", REFUSED: "academics.condREFUSED" };
export const INTERNAL_KIND_KEY: Record<string, TranslationKey> = { UNIT_TEST: "academics.internalUNIT_TEST", ASSIGNMENT: "academics.internalASSIGNMENT", PRACTICAL: "academics.internalPRACTICAL", VIVA: "academics.internalVIVA", PROJECT: "academics.internalPROJECT" };
export const FLAG_KEY: Record<string, TranslationKey> = { NONE: "academics.flagNONE", SLOW: "academics.flagSLOW", ADVANCED: "academics.flagADVANCED", COUNSELLING: "academics.flagCOUNSELLING" };
export const ITEM_KEY: Record<string, TranslationKey> = { RESOURCE: "academics.itemRESOURCE", NOTES: "academics.itemNOTES", QUESTION_PAPER: "academics.itemQUESTION_PAPER", MODEL_ANSWER: "academics.itemMODEL_ANSWER", LINK: "academics.itemLINK" };
export const ATTAINMENT_BASIS_KEY: Record<AttainmentBasis, TranslationKey> = { UNSET: "academics.attainmentUNSET", INTERNAL: "academics.attainmentINTERNAL", WAITING: "academics.attainmentWAITING", BOTH: "academics.attainmentBOTH" };

/** "09:00–09:50" from minutes after midnight. */
export function clock(start: number, end: number): string {
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return `${hm(start)}–${hm(end)}`;
}

type T = (key: TranslationKey, vars?: Record<string, string | number>) => string;

/**
 * A lecture's kind in the college's own words (TA-472), the web's
 * lectureKindLabel through tv(): an architecture college's lecture is a
 * studio, a pharmacy college's lab a practical (STREAM_PRESETS[…].vocabulary);
 * a college of several streams, or none recorded, keeps the general word. The
 * streams are /api/v1/me's.
 */
export function lectureKindLabel(kind: string, t: T, streams: readonly StreamCode[] = []): string {
  if (kind === "LECTURE" || kind === "LAB") {
    const word = kind === "LECTURE" ? "lecture" : "lab";
    const variant = presetUnion(streams).vocabulary[word] ?? word;
    return t(`streams.word.${variant}` as TranslationKey);
  }
  return t(LECTURE_KIND_KEY[kind] ?? "academics.lectureLECTURE");
}

/** Weeks taught of the plan, as the web's count-copy.ts says it: a course with no plan says so rather than "0 of 0". */
export function weeksTaughtText(t: T, taught: number, planned: number): string {
  if (planned === 0) return t("academics.planNone");
  return planned === 1 ? t("academics.weeksTaughtOne", { taught }) : t("academics.weeksTaught", { taught, planned });
}

/** The plan against the term, as the web's coverageLineText; nothing where there is no plan, which the list below says. */
export function coverageText(t: T, c: { taught: number; planned: number; expected: number; elapsed: number }): string | null {
  if (c.planned === 0) return null;
  return t(c.planned === 1 ? "academics.coverageLineOne" : "academics.coverageLine", c);
}

/** "may miss 3 more", "on the line", or "4 short": the web's projectionText. */
export function projectionText(t: T, a: Pick<CourseAttendance, "canMiss" | "remaining" | "held">, condoned = false): string {
  if (a.held === 0 && a.remaining === 0) return t("academics.projectionNone");
  if (a.canMiss > 0) return t("academics.projectionMiss", { n: a.canMiss, remaining: a.remaining });
  if (a.canMiss === 0 && a.remaining === 0) return t("academics.projectionNoneLeft");
  if (a.canMiss === 0) return t("academics.projectionNoMore", { remaining: a.remaining });
  return t(condoned ? "academics.projectionExcused" : "academics.projectionShort", { n: -a.canMiss });
}

/** A course's attendance in one line: attended of held, the standing and the projection; theory and practical each their own where the council judges them apart. */
export function attendanceCaption(t: T, a: CourseAttendance): string {
  const parts = a.parts?.map((p) => `${t(p.kind === "THEORY" ? "academics.partTHEORY" : "academics.partPRACTICAL")}: ${[p.held === 0 ? t("academics.notYet") : t("academics.attendedOf", { attended: p.attended, held: p.held }), p.percent === null ? "—" : `${p.percent}%`, projectionText(t, p, a.condoned)].join(", ")}`);
  return (parts ? [...parts, standingText(t, a)] : [...(a.held === 0 ? [] : [t("academics.attendedOf", { attended: a.attended, held: a.held })]), standingText(t, a), projectionText(t, a, a.condoned)]).join(" · ");
}

/** The standing of one course: condoned, not yet marked, at or above the line, or under it. */
export function standingText(t: T, a: Pick<CourseAttendance, "eligible" | "condoned" | "threshold" | "percent">): string {
  if (a.condoned) return t("academics.condoned");
  if (a.percent === null) return t("academics.notYet");
  return t(a.eligible ? "academics.aboveLine" : "academics.belowLine", { threshold: a.threshold });
}

const LOAD_KEY = { UNDER: "academics.loadUNDER", WITHIN: "academics.loadWITHIN", OVER: "academics.loadOVER" } as const satisfies Record<string, TranslationKey>;

/** A teacher's weekly hours and how they stand, in the web's words; from an older server the hours alone. */
export function loadText(t: T, hours: number, load: FacultyHome["load"]): string {
  const word = !load ? null : load.short && load.norm ? t("academics.loadShort", { short: load.short, norm: load.norm }) : t(LOAD_KEY[load.state]);
  return [t("academics.hoursWeek", { n: hours }), word, load?.otherDuties ? t("academics.otherDuties") : null].filter(Boolean).join(" · ");
}

/** A department's teachers against those needed, or its students against the college's own number. */
export function teachersText(t: T, r: HodHome["ratio"][number]): string {
  if (r.needed === undefined) return `${t("academics.ratioLine", { students: r.students, faculty: r.faculty, per: r.perFaculty ?? "—" })} · ${t(r.withinNorm ? "academics.ratioWithin" : "academics.ratioOver", { norm: r.norm })}`;
  return `${t("academics.teachersLine", { seats: r.seats ?? 0, students: r.students, needed: r.needed, faculty: r.faculty })} · ${r.short ? t("academics.teachersShort", { n: r.short }) : t("academics.teachersEnough")}${r.visiting ? `. ${t("academics.teachersVisiting", r.visiting)}` : ""}`;
}
