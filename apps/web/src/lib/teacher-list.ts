import "server-only";
import { ELIGIBILITY_TESTS, FILING_CATEGORY, FILING_TEXT as L, STAFF_GROUPS, TEACHER_LIST_TEXT as W, type OtherStaffRow, type TeacherEligibility, type TeacherList, type TeacherListRow } from "@edulink/contracts";
import { yearOf } from "./aishe-answers";
import { audit } from "./audit";
import { recordedCategory, type RecordedCategory } from "./category-seat";
import { toCsvValue } from "./csv";
import { todayKey } from "./dates";
import { db } from "./db";
import type { ExportFile } from "./export-file";
import { iqacActor } from "./iqac";
import { byCategory, bySex, dayWords, facultyTable, nonTeachingOn, said, SEX_HEAD, yearLabel } from "./iqac-filings";
import { readJsonArray } from "./json";
import { collegeZone, daySpan, onStaff, serviceIn, sessionsOf, staffDay, yearsHere, yearSpan, type StaffPerson } from "./on-the-rolls";
import { placedBy } from "./teachers-there";
import type { ActiveContext } from "./session";

/**
 * THE TEACHERS ROW BY ROW, AND THE OTHER STAFF BY GROUP (24 December 2026), for the national survey's block 6 and the
 * ranking's table of teachers. The teachers are the sheet's own (facultyTable, nonTeachingOn in iqac-filings.ts), so the
 * rows of those in service on the survey's day are as many as the number printed there. What the platform does not hold
 * (religion, disability) stays blank, the income tax number is left out, and the files say both.
 */

/** The rows hold each colleague's birth date and social category, which stand on the staff record: whoever reads that record reads them. */
export const TEACHER_LIST_READERS = ["ADMIN", "PRINCIPAL"] as const;

const STAFF_FACTS = { id: true, userId: true, user: { select: { birthdate: true } }, staffRecord: { select: { gender: true, birthdate: true, socialCategory: true, serviceJoinedOn: true, appointmentType: true, staffGroup: true } }, facultyRecord: { select: { degreeSubject: true, selectionMode: true, eligibilityJson: true } } } as const;
/**
 * What the two records hold of these people: by the places they stand in the list with first, then by any other they have
 * here, as a teacher who keeps the library too may have their sex and birth date on the librarian's staff record alone.
 */
async function factsOf(schoolId: string, people: readonly StaffPerson[]) {
  const rows = await db.membership.findMany({ where: { schoolId, userId: { in: people.map((p) => p.userId) } }, orderBy: { id: "asc" }, select: STAFF_FACTS });
  type Row = (typeof rows)[number];
  const of = new Map<string, Row[]>();
  for (const r of rows) of.set(r.userId, [...(of.get(r.userId) ?? []), r]);
  return (p: StaffPerson) => {
    const all = of.get(p.userId) ?? [];
    const ordered = [...p.ids.flatMap((id) => all.filter((r) => r.id === id)), ...all.filter((r) => !p.ids.includes(r.id))];
    return <T,>(pick: (r: Row) => T | null | undefined): T | null => ordered.map(pick).find((v) => v !== null && v !== undefined) ?? null;
  };
}
const keyOf = (d: Date) => d.toISOString().slice(0, 10);

/** The caller has bound the person. */
async function listOf(schoolId: string, year: number): Promise<TeacherList> {
  const zone = await collegeZone(schoolId);
  const day = staffDay(year, todayKey(zone));
  const upTo = new Date(`${day}T00:00:00.000Z`);
  const faculty = await facultyTable(schoolId, yearSpan(year), upTo, zone);
  const others = await nonTeachingOn(schoolId, day, zone, faculty.filter((f) => onStaff(f.person, daySpan(day))));
  const [facts, sessions, departments, links] = await Promise.all([
    factsOf(schoolId, [...faculty.map((f) => f.person), ...others]),
    sessionsOf(schoolId, [year]),
    db.department.findMany({ where: { schoolId }, orderBy: { code: "asc" }, select: { id: true, name: true, hodMembershipId: true } }),
    db.departmentFaculty.findMany({ where: { schoolId }, select: { membershipId: true, departmentId: true } }),
  ]);
  const departmentOf = placedBy(links, departments);
  const nameOf = new Map(departments.map((d) => [d.id, d.name]));
  const teachers = faculty.map(({ person: p }): TeacherListRow => {
    const first = facts(p);
    const { joined, left } = serviceIn(p, year, sessions.get(year)!.session);
    const birth = first((r) => r.staffRecord?.birthdate) ?? first((r) => r.user.birthdate);
    const service = first((r) => r.staffRecord?.serviceJoinedOn);
    const row = {
      membershipId: p.id,
      name: p.name,
      sex: first((r) => r.staffRecord?.gender) as TeacherListRow["sex"],
      category: recordedCategory(first((r) => r.staffRecord?.socialCategory)),
      bornOn: birth && keyOf(birth),
      department: nameOf.get(departmentOf(p) ?? "") ?? null,
      designation: (p.designation ?? (p.role === "PRINCIPAL" ? "PRINCIPAL" : null)) as TeacherListRow["designation"],
      appointment: p.appointment as TeacherListRow["appointment"],
      selectionMode: first((r) => r.facultyRecord?.selectionMode) as TeacherListRow["selectionMode"],
      qualification: p.qualification as TeacherListRow["qualification"],
      degreeSubject: first((r) => r.facultyRecord?.degreeSubject),
      tests: ELIGIBILITY_TESTS.filter((test) => readJsonArray<TeacherEligibility>(first((r) => r.facultyRecord?.eligibilityJson) ?? "[]").some((e) => e.test === test)),
      netSetQualified: p.netSetQualified,
      serviceFrom: service && keyOf(service),
      joinedOn: joined,
      leftOn: left,
      onTheDay: onStaff(p, daySpan(day)),
      experienceMonths: p.hasRecord && joined ? Math.round((p.experienceBeforeYears + yearsHere(p, upTo)) * 12) : null,
    };
    // Without a faculty record there is no box yet for the mode and the subject: the record comes first.
    const missing = [
      ...(p.hasRecord ? [] : ["RECORD" as const]),
      ...(row.sex ? [] : ["SEX" as const]),
      ...(row.category ? [] : ["CATEGORY" as const]),
      ...(row.bornOn ? [] : ["BIRTH" as const]),
      ...(p.hasRecord && !row.selectionMode ? ["SELECTION" as const] : []),
      ...(p.hasRecord && !row.degreeSubject ? ["SUBJECT" as const] : []),
      ...(row.serviceFrom ? [] : ["SERVICE" as const]),
      ...(row.joinedOn ? [] : ["JOINED" as const]),
    ];
    return { ...row, missing };
  });
  const staff = others.map((p) => {
    const first = facts(p);
    const type = first((r) => (p.ids.includes(r.id) ? r.staffRecord?.appointmentType : null));
    return { p, gender: first((r) => r.staffRecord?.gender), library: p.places.some((x) => x.role === "LIBRARIAN" && onStaff({ ...p, places: [x] }, daySpan(day))), group: first((r) => r.staffRecord?.staffGroup) as OtherStaffRow["group"], category: recordedCategory(first((r) => r.staffRecord?.socialCategory)), onContract: type === "CONTRACT" || type === "PART_TIME" };
  });
  const rows = [true, false].flatMap((library) =>
    [...STAFF_GROUPS, null].flatMap((group) => {
      const some = staff.filter((s) => s.library === library && s.group === group);
      return byCategory(some).filter(([, on]) => on.length).map(([, on]): OtherStaffRow => {
        const [men, women, transgender, sexNotSaid, total] = bySex(on);
        return { library, group, category: on[0]!.category, men, women, transgender, sexNotSaid, total, onContract: on.filter((s) => s.onContract).length };
      });
    }),
  );
  return {
    year,
    day,
    teachers: [...teachers.filter((r) => r.onTheDay), ...teachers.filter((r) => !r.onTheDay)],
    others: { total: staff.length, rows, noGroup: staff.filter((s) => s.group === null).map((s) => ({ membershipId: s.p.id, name: s.p.name })) },
  };
}

export async function teacherList(ctx: ActiveContext, asked?: number): Promise<TeacherList> {
  const actor = await iqacActor(ctx, TEACHER_LIST_READERS);
  return listOf(actor.schoolId, await yearOf(actor.schoolId, asked));
}

/* The two files ---------------------------------------------------------------- */

/** A day as the survey's own site takes it, "26-Jan-1983". */
const surveyDate = (key: string | null) => (key ? `${key.slice(8)}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(key.slice(5, 7)) - 1]}-${key.slice(0, 4)}` : "");
const or = (v: string | number | null) => (v === null || v === "" ? L.notRecorded : v);
const SEX = { M: L.male, F: L.female, T: L.transgender } as const;
const categoryWord = (code: string | null) => (code ? FILING_CATEGORY[code as RecordedCategory] : null);
const csvOf = (rows: readonly (readonly (string | number)[])[]) => rows.map((r) => r.map(toCsvValue).join(",")).join("\r\n") + "\r\n";
const note = (text: string) => [L.note, text];

export function teachersCsv(list: TeacherList): string {
  const day = dayWords(list.day);
  const fill = (text: string) => text.replace("{day}", day).replace("{year}", yearLabel(list.year));
  const tests = (r: TeacherListRow) => (r.tests.length ? r.tests.join(", ") : r.netSetQualified ? W.netSet : "");
  return csvOf([
    [W.serial, L.facultyName, W.sex, W.category, W.bornOn, W.department, L.designation, L.appointment, W.selection, L.qualification, W.degreeSubject, W.tests, W.serviceFrom, W.joinedOn, W.leftOn, fill(W.onTheDay), fill(W.experience), W.religion, W.disability],
    ...list.teachers.map((r, i) => [
      i + 1, r.name, or(r.sex && SEX[r.sex]), or(categoryWord(r.category)), or(surveyDate(r.bornOn)), or(r.department), or(said("iqac.designation", r.designation)), or(said("iqac.appointment", r.appointment)), or(r.selectionMode && W.selectionModes[r.selectionMode]),
      or(said("iqac.qualification", r.qualification)), or(r.degreeSubject), tests(r), or(surveyDate(r.serviceFrom)), or(surveyDate(r.joinedOn)), surveyDate(r.leftOn), r.onTheDay ? W.yes : W.no, or(r.experienceMonths), "", "",
    ]),
    ...[fill(W.who), W.months, W.notHeld, W.pan, W.notInFile].map(note),
  ]);
}

export function otherStaffCsv(list: TeacherList): string {
  const sum = (pick: (r: OtherStaffRow) => number) => list.others.rows.reduce((n, r) => n + pick(r), 0);
  const numbers = (of: (pick: (r: OtherStaffRow) => number) => number) => [of((r) => r.men), of((r) => r.women), of((r) => r.transgender), of((r) => r.sexNotSaid), of((r) => r.total), of((r) => r.onContract)];
  return csvOf([
    [W.staffType, W.group, W.category, ...SEX_HEAD, W.onContract],
    ...list.others.rows.map((r) => [r.library ? W.library : W.other, r.group ?? W.noGroup, categoryWord(r.category) ?? L.categoryNotOnRecord, ...numbers((pick) => pick(r))]),
    [W.all, "", "", ...numbers(sum)],
    ...[W.whoOthers.replace("{day}", dayWords(list.day)), W.groups, W.physical, W.notHeldOthers].map(note),
  ]);
}

/** One of the two as a file. The log says which year's was taken and how many rows it had, and names nobody. */
export async function teacherListFile(ctx: ActiveContext, asked: number | undefined, of: "TEACHERS" | "OTHERS"): Promise<ExportFile> {
  const actor = await iqacActor(ctx, TEACHER_LIST_READERS);
  const list = await listOf(actor.schoolId, await yearOf(actor.schoolId, asked));
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.teacherList.download", targetType: "School", targetId: actor.schoolId, meta: { list: of, year: list.year, rows: of === "TEACHERS" ? list.teachers.length : list.others.rows.length } });
  return of === "TEACHERS" ? { filename: `shalaghar-teachers-${yearLabel(list.year)}.csv`, csv: teachersCsv(list) } : { filename: `shalaghar-other-staff-${yearLabel(list.year)}.csv`, csv: otherStaffCsv(list) };
}
