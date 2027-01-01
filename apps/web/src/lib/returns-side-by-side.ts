import "server-only";
import { type CollegeFilingKind } from "@edulink/contracts";
import { yearOf } from "./aishe-answers";
import { filingsOf } from "./council-filings";
import { formatDateKey } from "./dates";
import { db } from "./db";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import { iqacActor } from "./iqac";
import { rankingOf } from "./iqac-facts";
import { disclosureScope, facultyTable, naacContext, paperOf, programmeTable, surveyDay, technicalFaculty } from "./iqac-filings";
import { readJson } from "./json";
import { collegeZone, countedTeachers, daySpan, leftOutOf, onRolls, rollOf, sessionsOf, staffOf, teachersOfYear, yearSpan, type StaffPerson } from "./on-the-rolls";
import { naacLevelsOut } from "./programme-facts";
import type { ActiveContext } from "./session";

/**
 * THE SAME THREE NUMBERS IN EACH RETURN (24 December 2026): the students, the teachers and the students placed of a year,
 * as each return would print them from the records today, with the rule each counts by and the days it is true for, since
 * the councils do not ask for the same people. Every number comes from the function the return itself is built with, so
 * this page cannot say another one; tests/gap-teacher.test.ts holds the two together.
 */

/** The returns that print one of the three for a single year. The self-study speaks of five years at once, the councils' own returns of their own courses. */
export const COMPARED = ["AISHE", "AQAR", "NIRF", "AICTE_DISCLOSURE", "AFFILIATION_RETURN"] as const satisfies readonly CollegeFilingKind[];
export type ComparedKind = (typeof COMPARED)[number];
/** `n` null: nothing on record. `rule`: whom it counts, a sentence each. */
export type SideFigure = { n: number | null; rule: string[] };
export type SideRow = {
  kind: ComparedKind;
  /** Null: this return does not ask it. */
  students: SideFigure | null;
  teachers: SideFigure | null;
  placed: SideFigure | null;
  /** The newest file made of the year: what it printed then, and whether one of the numbers has changed since. */
  last: { generatedAt: Date; status: string; students: number | null; teachers: number | null; changed: boolean } | null;
};
export type SideBySide = {
  year: number;
  rows: SideRow[];
  /** Why the survey and the yearly report differ in students, a sentence for each reason. */
  students: string[];
  /** The teachers who are not in every return, each with the returns that count them. */
  teachers: { membershipId: string; name: string; in: ComparedKind[] }[];
};

type Counted = { students?: { n: number | null; ids?: ReadonlySet<string>; rule: string[] }; teachers: { n: number | null; people: readonly StaffPerson[]; rule: string[] }; placed?: SideFigure };
type Asked = { schoolId: string; year: number; zone: string; t: Translate; day: (key: string) => string; autonomous: boolean };

/** The batch that finishes with the year, as the placement cell's table has it; null with no batch or no cell on the platform. */
async function placedOf(schoolId: string, year: number, only?: { programmeIds: readonly string[] }): Promise<number | null> {
  const { filedBatches } = await import("./placement-analytics");
  return (await filedBatches(schoolId, year + 1, year + 1, only)).find((b) => b.batchYear === year + 1)?.placed ?? null;
}

/** The survey and the university's return read one table of courses and one day; the university asks for the teachers by department and no placement. */
async function onTheSurveysDay(c: Asked, kind: "AISHE" | "AFFILIATION_RETURN"): Promise<Counted> {
  const { schoolId, year, zone, t, day } = c;
  const { session, day: on } = await surveyDay(c);
  const { rows } = await programmeTable(schoolId, year, session, zone);
  const ids = rows.flatMap((p) => p.students.map((s) => s.id));
  const students = { n: ids.length, ids: new Set(ids), rule: [t("sideBySide.studentsSession", { from: day(session.from), to: day(session.to) })] };
  const people = (await facultyTable(schoolId, daySpan(on), new Date(`${on}T00:00:00.000Z`), zone)).map((f) => f.person);
  if (kind === "AISHE") return { students, teachers: { n: people.length, people, rule: [t("sideBySide.teachersDay", { date: day(on) })] }, placed: { n: await placedOf(schoolId, year), rule: [t("sideBySide.placedBatch", { batch: year + 1 })] } };
  const listed = new Set(rows.map((p) => p.departmentId));
  const links = await db.departmentFaculty.findMany({ where: { schoolId }, select: { membershipId: true, departmentId: true } });
  const linked = people.filter((p) => links.some((l) => listed.has(l.departmentId) && p.ids.includes(l.membershipId)));
  return { students, teachers: { n: linked.length, people: linked, rule: [t("sideBySide.teachersDepartments", { date: day(on) })] } };
}

/** NAAC's and the ranking's own count of students: the odd semester's, without the levels it leaves out. */
async function oddSemesterRule({ schoolId, year, t, day, autonomous }: Asked): Promise<string[]> {
  const { odd } = (await sessionsOf(schoolId, [year])).get(year)!;
  return [t("sideBySide.studentsOdd", { from: day(odd.from), to: day(odd.to), levels: naacLevelsOut(autonomous).map((l) => t(`academics.level${l}` as TranslationKey)).join(", ") })];
}
async function fullTimeThen({ schoolId, year, zone }: Asked) {
  const [people, off] = await Promise.all([staffOf(schoolId, ["FACULTY", "HOD"], zone), leftOutOf(schoolId, [year])]);
  const counted = countedTeachers(people, year, off.get(year));
  return { counted, takenOff: teachersOfYear(people, year).length - counted.length };
}

async function yearlyReport(c: Asked): Promise<Counted> {
  const { schoolId, year, t } = c;
  const { facts, reasons } = (await naacContext(await paperOf(schoolId, "AQAR", year, null), "AQAR")).gathered;
  const { counted, takenOff } = await fullTimeThen(c);
  // Of an affiliated college the report counts, of those placed, the ones who passed.
  const passedOnly = facts.outgoingPassed !== undefined;
  return {
    students: { n: facts.studentsLatest ?? null, rule: await oddSemesterRule(c) },
    teachers: { n: facts.teachersLatest ?? null, people: counted, rule: [t("sideBySide.teachersFullTime"), ...(takenOff ? [t("sideBySide.takenOff", { count: takenOff })] : [])] },
    placed: { n: facts.placed ?? null, rule: [t(passedOnly ? "sideBySide.placedPassed" : "sideBySide.placedOver", { batch: year + 1 }), ...(passedOnly && reasons.outgoingPassed?.startsWith("results:") ? [t("sideBySide.noResult", { count: Number(reasons.outgoingPassed.slice("results:".length)) })] : [])] },
  };
}

async function ranking(c: Asked): Promise<Counted> {
  const { schoolId, year, t } = c;
  const r = await rankingOf(schoolId, year);
  const out = r.notCounted;
  const line = (key: "noMasters" | "noQualification" | "oneSemester") => (out[key] ? [t(`insights.nirf${key[0]!.toUpperCase()}${key.slice(1)}` as TranslationKey, { n: out[key] })] : []);
  return {
    students: { n: r.students, rule: await oddSemesterRule(c) },
    teachers: { n: r.inputs.faculty, people: r.teachers, rule: [t("sideBySide.teachersRanking"), ...line("noMasters"), ...line("noQualification"), ...line("oneSemester")] },
    placed: { n: await placedOf(schoolId, year), rule: [t("sideBySide.placedThree", { batch: year + 1 })] },
  };
}

async function disclosure(c: Asked): Promise<Counted> {
  const { schoolId, year, zone, t, day } = c;
  const { session } = (await sessionsOf(schoolId, [year])).get(year)!;
  const scope = await disclosureScope(schoolId, year, false);
  const { rows } = await programmeTable(schoolId, year, session, zone, scope.only && new Set(scope.only.programmeIds));
  const everybody = await facultyTable(schoolId, yearSpan(year), new Date(`${year + 1}-05-31T23:59:59.999Z`), zone);
  const people = (scope.departments ? (await technicalFaculty(schoolId, everybody, scope.departments, yearSpan(year))).rows : everybody).map((f) => f.person);
  const ids = rows.flatMap((p) => p.students.map((s) => s.id));
  const theirs = scope.only ? [t("sideBySide.aicteCourses")] : [];
  return {
    students: { n: ids.length, ids: new Set(ids), rule: [t("sideBySide.studentsSession", { from: day(session.from), to: day(session.to) }), ...theirs] },
    teachers: { n: people.length, people, rule: [t("sideBySide.teachersAnyTime"), ...(scope.departments ? [t("sideBySide.aicteDepartments")] : [])] },
    placed: { n: await placedOf(schoolId, year, scope.only), rule: [t("sideBySide.placedBatch", { batch: year + 1 }), ...theirs] },
  };
}

const COUNT: Record<ComparedKind, (c: Asked) => Promise<Counted>> = { AISHE: (c) => onTheSurveysDay(c, "AISHE"), AQAR: yearlyReport, NIRF: ranking, AICTE_DISCLOSURE: disclosure, AFFILIATION_RETURN: (c) => onTheSurveysDay(c, "AFFILIATION_RETURN") };

/** The numbers a made file keeps of itself, under the names it keeps them by. */
const KEPT: Record<ComparedKind, { students?: string; teachers?: string }> = { AISHE: { students: "enrolled", teachers: "teachers" }, AQAR: {}, NIRF: { students: "students", teachers: "faculty" }, AICTE_DISCLOSURE: { teachers: "faculty" }, AFFILIATION_RETURN: {} };
async function lastMade({ schoolId, year }: Asked, kind: ComparedKind, now: Counted): Promise<SideRow["last"]> {
  const f = await db.collegeFiling.findFirst({ where: { schoolId, kind, year }, orderBy: [{ generatedAt: "desc" }, { id: "desc" }], select: { generatedAt: true, status: true, figuresJson: true } });
  if (!f) return null;
  const figures = readJson<Record<string, number>>(f.figuresJson, {});
  const kept = (of: "students" | "teachers") => (KEPT[kind][of] === undefined ? null : (figures[KEPT[kind][of]!] ?? null));
  const [students, teachers] = [kept("students"), kept("teachers")];
  // The ranking's file prints a figure that is not on record as 0 among those it keeps.
  return { generatedAt: f.generatedAt, status: f.status, students, teachers, changed: (students !== null && students !== (now.students?.n ?? 0)) || (teachers !== null && teachers !== (now.teachers.n ?? 0)) };
}

/** Each student who stands in one of the two counts alone, by the reason: the survey's list of the courses against NAAC's rolls. */
async function studentsApart(c: Asked, survey: ReadonlySet<string>): Promise<string[]> {
  const { schoolId, year, zone, t, autonomous } = c;
  const [roll, sessions] = await Promise.all([rollOf(schoolId, zone), sessionsOf(schoolId, [year])]);
  const out = naacLevelsOut(autonomous);
  const levelOut = (s: (typeof roll)[number]) => !!s.seat && out.includes(s.seat.level);
  const naac = new Set(roll.filter((s) => !levelOut(s) && onRolls(s, sessions.get(year)!.odd)).map((s) => s.id));
  const surveyAlone = roll.filter((s) => survey.has(s.id) && !naac.has(s.id));
  const line = (key: TranslationKey, count: number, vars: Record<string, string> = {}) => (count ? [t(key, { count, ...vars })] : []);
  return [
    ...line("sideBySide.apartLevel", surveyAlone.filter(levelOut).length, { levels: out.map((l) => t(`academics.level${l}` as TranslationKey)).join(", ") }),
    ...line("sideBySide.apartLater", surveyAlone.filter((s) => !levelOut(s)).length),
    ...line("sideBySide.apartNoCourse", [...naac].filter((id) => !survey.has(id)).length),
  ];
}

export async function returnsSideBySide(ctx: ActiveContext, t: Translate, locale: string, asked?: number): Promise<SideBySide> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN", "PRINCIPAL"]);
  const { schoolId } = desk;
  const year = await yearOf(schoolId, asked);
  const [zone, brought, school] = await Promise.all([collegeZone(schoolId), filingsOf(schoolId, year), db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { kind: true } })]);
  const c: Asked = { schoolId, year, zone, t, day: (key) => formatDateKey(key, { dateStyle: "medium" }, locale), autonomous: school.kind === "AUTONOMOUS_COLLEGE" };
  const kinds = COMPARED.filter((k) => brought.includes(k));
  const rows: SideRow[] = [];
  const counted = new Map<ComparedKind, Counted>();
  // One return after another: each reads the college's whole rolls, and all of them at once would take every connection.
  for (const kind of kinds) {
    const now = await COUNT[kind](c);
    counted.set(kind, now);
    // Nobody on the rolls or on the staff of a year is a year with nothing on record, not a count of 0.
    rows.push({ kind, students: now.students ? { n: now.students.n || null, rule: now.students.rule } : null, teachers: { n: now.teachers.n || null, rule: now.teachers.rule }, placed: now.placed ?? null, last: await lastMade(c, kind, now) });
  }
  const survey = counted.get("AISHE")?.students?.ids;
  const everybody = new Map([...counted.values()].flatMap((x) => x.teachers.people).map((p) => [p.userId, p]));
  return {
    year,
    rows,
    students: survey && counted.has("AQAR") ? await studentsApart(c, survey) : [],
    teachers: [...everybody.values()]
      .map((p) => ({ membershipId: p.id, name: p.name, in: kinds.filter((k) => counted.get(k)!.teachers.people.some((x) => x.userId === p.userId)) }))
      .filter((p) => p.in.length < kinds.length)
      .sort((a, b) => a.name.localeCompare(b.name) || a.membershipId.localeCompare(b.membershipId)),
  };
}
