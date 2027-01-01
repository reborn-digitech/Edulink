import "server-only";
import { createHash } from "node:crypto";
import {
  AICTE_SHEET_KIND,
  AICTE_TYPED_PARTS,
  approvalStanding,
  LONG_APPROVAL,
  naacExtended,
  NAAC_BANDS,
  type AicteSheet,
  type AicteTyped,
  type AicteTypedPart,
  type AicteTypedSave,
  type ApprenticeshipLine,
  type LongApprovalTest,
} from "@edulink/contracts";
import { normProgrammes } from "./academics";
import { approvedSeats } from "./approval-seats";
import { sessionLabel } from "./approvals";
import { audit } from "./audit";
import { collegeDesk } from "./college-office";
import { formatDateKey, todayKey } from "./dates";
import { db } from "./db";
import type { Locale } from "./i18n/locales";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import { admissionsOf } from "./iqac-facts/seats";
import { readJson } from "./json";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";

/**
 * WHAT IS TYPED FOR AICTE'S WORKING SHEET, AND THE TESTS READ FROM IT (COUNCIL-14 and COUNCIL-20, 29 December 2026): the
 * library's numbers, a charge or a penalty with its reference, the national rank and the admissions of years before the
 * platform, in one FilingWorksheet row a session. The charge and the penalty are records of a payment made elsewhere.
 */
type Tx = typeof db;
export const TYPED_PARTS = Object.keys(AICTE_TYPED_PARTS) as AicteTypedPart[];
const sessionOn = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 6 ? 1 : 0);
const versionOf = (value: unknown): string => createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex").slice(0, 16);

/** Part by part, so that one nobody can read any more does not take the others with it. */
function readTyped(raw: string | null | undefined): AicteTyped {
  const held = readJson<Record<string, unknown>>(raw ?? "{}", {});
  return Object.fromEntries(TYPED_PARTS.flatMap((part) => { const read = AICTE_TYPED_PARTS[part].safeParse(held[part]); return held[part] !== undefined && read.success ? [[part, read.data]] : []; })) as AicteTyped;
}

/** The session's own words; the admissions typed for an earlier session's sheet stand here too until they are typed again, as a year gone by does not change. */
export async function aicteTyped(schoolId: string, session: number, client: Pick<Tx, "filingWorksheet"> = db): Promise<NonNullable<AicteSheet["typed"]>> {
  const rows = await client.filingWorksheet.findMany({ where: { schoolId, kind: AICTE_SHEET_KIND, departmentId: "", year: { lte: session } }, orderBy: { year: "asc" }, select: { year: true, itemsJson: true } });
  const typed = readTyped(rows.find((r) => r.year === session)?.itemsJson);
  const before = Object.assign({}, ...rows.map((r) => readTyped(r.itemsJson).admittedPercent ?? {})) as Record<string, number>;
  const admittedPercent = typed.admittedPercent ?? (Object.keys(before).length ? before : undefined);
  const now: AicteTyped = { ...typed, ...(admittedPercent ? { admittedPercent } : {}) };
  return { ...now, versions: Object.fromEntries(TYPED_PARTS.map((p) => [p, versionOf(now[p])])) as NonNullable<AicteSheet["typed"]>["versions"] };
}

/** One part of the session's words, or null to take it away. The office and the quality desk. */
export async function saveAicteTyped(ctx: ActiveContext, input: AicteTypedSave): Promise<void> {
  const desk = await collegeDesk(ctx, ["ADMIN", "IQAC"]);
  const today = todayKey((await db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { timezone: true } })).timezone);
  const value = input.value as { paidOn?: string | null; year?: number } | null;
  if (value?.paidOn && value.paidOn > today) throw new RuleRefusal("aicteSheet.refusePaidLater", 422, undefined, "paidOn");
  if (input.part === "rank" && value?.year && value.year > Number(today.slice(0, 4))) throw new RuleRefusal("aicteSheet.refuseRankYear", 422, undefined, "year");
  const empty = input.value === null || Object.keys(input.value).length === 0;
  const key = { schoolId: desk.schoolId, kind: AICTE_SHEET_KIND, year: input.session, departmentId: "" };
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`aicte-sheet:${desk.schoolId}`}))`;
    const now = await aicteTyped(desk.schoolId, input.session, tx);
    // The same words again, as after a second press, have nothing to write and nothing to refuse.
    if (versionOf(now[input.part]) === versionOf(empty ? undefined : AICTE_TYPED_PARTS[input.part].parse(input.value))) return;
    if (now.versions[input.part] !== input.version) throw new RuleRefusal("aicteSheet.refuseTypedChanged", 409);
    const row = await tx.filingWorksheet.findUnique({ where: { schoolId_kind_year_departmentId: key }, select: { itemsJson: true } });
    const kept: Record<string, unknown> = readTyped(row?.itemsJson);
    // The admissions emptied are kept as nothing typed, else those of an earlier session's sheet would come back.
    if (empty && input.part !== "admittedPercent") delete kept[input.part];
    else kept[input.part] = input.value ?? {};
    const itemsJson = JSON.stringify(kept);
    await tx.filingWorksheet.upsert({ where: { schoolId_kind_year_departmentId: key }, create: { ...key, itemsJson, updatedByUserId: desk.userId }, update: { itemsJson, updatedByUserId: desk.userId } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "approvals.aicteTyped", targetType: "FilingWorksheet", targetId: `${AICTE_SHEET_KIND}:${input.session}`, meta: { session: input.session, part: input.part, emptied: empty } }, tx);
  });
}

/* --------------------------------------------------- the tests */

/** A list of the national ranking in words. */
export const rankList = (t: Translate, category: string): string => (category === "UNIVERSITY" ? t("aicteSheet.rankUniversity") : t(`college.nirf.${category}` as TranslationKey));

type Said = { t: Translate; day: (key: string) => string };
const saidIn = (t: Translate, locale: Locale): Said => ({ t, day: (key) => formatDateKey(key, { dateStyle: "medium" }, locale) });
const percentOf = (part: number, whole: number) => (whole > 0 ? Math.round((part * 1000) / whole) / 10 : null);

type College = { kind: string; naacGrade: string | null; naacUntil: string | null; autonomousFrom: string | null };
async function collegeFacts(schoolId: string): Promise<College> {
  const s = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { kind: true, naacGrade: true, naacValidUntil: true, autonomousFrom: true } });
  return { kind: s.kind, naacGrade: s.naacGrade?.trim() || null, naacUntil: s.naacValidUntil?.toISOString().slice(0, 10) ?? null, autonomousFrom: s.autonomousFrom };
}
/** Whether NAAC's grade stands today; null where its last day is not on the college profile. One that NAAC's notice keeps in force stands. */
const gradeStands = (c: College, today: string): boolean | null => (c.naacUntil === null ? null : c.naacUntil >= today || naacExtended(c.naacUntil, today));

/** The share of the seats of AICTE's courses filled in one year: the number typed, else from the records; null where neither says.
 * A course of the year with nobody on record may be one whose students were never entered, as those who passed out before
 * the college came here are not: the records then say only what cannot fall, a share above what the council asks. */
export type YearFilled = { year: number; percent: number | null; from: "typed" | "records" | null };
export async function filledYears(schoolId: string, zone: string, session: number, typed: Record<string, number>): Promise<YearFilled[]> {
  const years = Array.from({ length: LONG_APPROVAL.admissionYears }, (_, i) => session - 1 - i);
  const [programmes, seatsIn, admissions] = await Promise.all([normProgrammes(schoolId, true), approvedSeats(schoolId), admissionsOf(schoolId, years, zone)]);
  const mine = programmes.filter((p) => p.regulator === "AICTE");
  return years.map((year) => {
    const own = typed[String(year)];
    if (own !== undefined) return { year, percent: own, from: "typed" };
    const running = mine.filter((p) => (p.startYear === null || p.startYear <= year) && (p.archivedAt === null || sessionOn(todayKey(zone, p.archivedAt)) > year));
    const courses = running.map((p) => ({ seats: seatsIn(p, year).seats, admitted: admissions.filter((a) => a.year === year && a.programmeId === p.id).length }));
    const share = percentOf(courses.reduce((n, c) => n + c.admitted, 0), courses.reduce((n, c) => n + c.seats, 0));
    const percent = share !== null && (share > LONG_APPROVAL.admissionPercent || courses.every((c) => c.seats === 0 || c.admitted > 0)) ? share : null;
    return { year, percent, from: percent === null ? null : "records" };
  });
}

/** AICTE's tests for an approval of three years, any one of which is enough (LONG_APPROVAL in the contracts names the clause). */
export async function longApprovalTests(schoolId: string, zone: string, session: number, typed: AicteTyped, t: Translate, locale: Locale): Promise<LongApprovalTest[]> {
  const { day } = saidIn(t, locale);
  const today = todayKey(zone);
  const [college, letters, programmes, filled] = await Promise.all([
    collegeFacts(schoolId),
    db.collegeApproval.findMany({ where: { schoolId, state: "GRANTED", kind: { in: ["NBA_AWARD", "AUTONOMY"] } }, select: { id: true, kind: true, body: true, state: true, letterDate: true, fromSession: true, toSession: true, validUntil: true, appliedOn: true, seats: { select: { programmeId: true } } } }),
    normProgrammes(schoolId),
    filledYears(schoolId, zone, session, typed.admittedPercent ?? {}),
  ]);

  const { rank } = typed;
  const rankTest: Omit<LongApprovalTest, "code"> = !rank
    ? { met: null, text: t("aicteSheet.testRankNone") }
    : { met: rank.year >= session - 1 ? true : null, text: t(rank.year >= session - 1 ? "aicteSheet.testRank" : "aicteSheet.testRankOld", { rank: rank.rank, category: rankList(t, rank.category), year: rank.year }) };

  // Two batches have passed out once a course has run for its own length and a year more. The NBA itself decides what is eligible.
  const eligible = programmes.filter((p) => p.regulator === "AICTE" && (p.startYear === null || p.startYear + Math.max(1, p.durationYears) + 1 <= session));
  const until = `${session + 1}-04-30`;
  const awarded = new Set(letters.filter((l) => l.kind === "NBA_AWARD" && (l.validUntil ?? (l.toSession === null ? "" : `${l.toSession + 1}-05-31`)) >= until && (l.fromSession === null || l.fromSession <= session)).flatMap((l) => l.seats.map((s) => s.programmeId)));
  const accredited = eligible.filter((p) => awarded.has(p.id)).length;
  const share = percentOf(accredited, eligible.length);

  const stands = gradeStands(college, today);
  const high = NAAC_BANDS.some((b) => b.grade === college.naacGrade && b.min >= LONG_APPROVAL.naacScore);
  const grade = { grade: college.naacGrade ?? "", score: LONG_APPROVAL.naacScore };

  const autonomy = approvalStanding(letters, "AUTONOMY", null, session, today);
  const isAutonomous = college.kind === "AUTONOMOUS_COLLEGE" || (college.autonomousFrom !== null && college.autonomousFrom <= today);
  const noPeriod = autonomy.letter !== null && autonomy.standing !== "IN_FORCE";

  const known = filled.filter((f) => f.percent !== null);
  const years = filled.map((f) => `${sessionLabel(f.year)}: ${f.percent === null ? t("aicteSheet.notOnRecord") : `${f.percent} %`}`).join("; ");
  return [
    { code: "RANK", ...rankTest },
    share === null
      ? { code: "ACCREDITED", met: null, text: t("aicteSheet.testAccreditedNone") }
      : { code: "ACCREDITED", met: accredited * 100 >= LONG_APPROVAL.accreditedPercent * eligible.length, text: t("aicteSheet.testAccredited", { n: accredited, of: eligible.length, percent: share, date: day(until) }) },
    college.naacGrade === null
      ? { code: "NAAC", met: null, text: t("aicteSheet.testNaacNone") }
      : { code: "NAAC", met: high ? stands : false, text: !high ? t("aicteSheet.testNaacLow", grade) : stands === null ? t("aicteSheet.testNaacNoDay", grade) : t(stands ? "aicteSheet.testNaac" : "aicteSheet.testNaacEnded", { ...grade, date: day(college.naacUntil!) }) },
    autonomy.standing === "IN_FORCE" || (isAutonomous && !noPeriod)
      ? { code: "AUTONOMY", met: true, text: autonomy.endsOn ? t("aicteSheet.testAutonomyUntil", { date: day(autonomy.endsOn) }) : t("aicteSheet.testAutonomy") }
      : { code: "AUTONOMY", met: false, text: noPeriod && autonomy.endsOn ? t("aicteSheet.testAutonomyEnds", { date: day(autonomy.endsOn) }) : t("aicteSheet.testAutonomyNone") },
    {
      code: "ADMISSIONS",
      met: known.some((f) => f.percent! <= LONG_APPROVAL.admissionPercent) ? false : known.length === filled.length ? true : null,
      text: t("aicteSheet.testAdmissions", { years }),
    },
  ];
}

/** The rank typed last, on whatever session's sheet. */
async function newestRank(schoolId: string): Promise<AicteTyped["rank"]> {
  const rows = await db.filingWorksheet.findMany({ where: { schoolId, kind: AICTE_SHEET_KIND, departmentId: "" }, select: { itemsJson: true } });
  return rows.flatMap((r) => readTyped(r.itemsJson).rank ?? []).sort((a, b) => b.year - a.year)[0];
}

/** Whether the college may offer a degree with apprenticeship built in, by the UGC's paragraph 6. A NAAC grade with no last day on the profile is taken as standing, and the line says so. */
export async function apprenticeshipLine(schoolId: string, t: Translate, locale: Locale): Promise<ApprenticeshipLine> {
  const { day } = saidIn(t, locale);
  const [college, rank, school] = await Promise.all([collegeFacts(schoolId), newestRank(schoolId), db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })]);
  const today = todayKey(school.timezone);
  const stands = college.naacGrade !== null && college.naacGrade !== "D" ? gradeStands(college, today) : false;
  if (stands !== false) return { may: true, text: stands ? t("aicteSheet.apprenticeNaac", { grade: college.naacGrade!, date: day(college.naacUntil!) }) : t("aicteSheet.apprenticeNaacNoDay", { grade: college.naacGrade! }) };
  // "The latest ranking" is that of this year, or of the last one until this year's is out.
  if (rank?.category === "UNIVERSITY" && rank.year >= Number(today.slice(0, 4)) - 1) return { may: true, text: t("aicteSheet.apprenticeRank", { rank: rank.rank, year: rank.year }) };
  return { may: false, text: college.naacGrade && college.naacUntil && college.naacUntil < today ? t("aicteSheet.apprenticeEnded", { date: day(college.naacUntil) }) : t("aicteSheet.apprenticeNone") };
}
