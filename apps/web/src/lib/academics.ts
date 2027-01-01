import "server-only";
import { createHash } from "node:crypto";
import {
  academicsSettingsSchema,
  aicteTeacherNorm,
  aicteTeachersNeeded,
  type AicteField,
  type AicteTeachersNeeded,
  APPROVED_SEATS_YEARS,
  DEFAULT_PASSING_RULES as EXAM_PASSING_RULES,
  defaultAttendanceThreshold,
  defaultRegulatorFor,
  regulatorChoiceNeeded,
  RESULT_CLASSES,
  STREAM_PRESETS,
  STREAMS,
  type StreamCode,
  type PrescribedHours,
  offeringOpenSchema,
  type OfferingOpen,
  ENTRY_KIND_YEAR,
  ENTRY_LIST_PAGE,
  SEATS_PAGE,
  exitPointSchema,
  exitsForPhones,
  LEVEL_FOR_OLD_PHONES,
  ROOM_KIND_FOR_OLD_PHONES,
  GRADE_LETTERS,
  gradeRowSchema,
  outcomeSchema,
  PROGRAMME_LEVELS,
  isCollegeKind,
  marksPlanBelowGrades,
  marksPlanSchema,
  partsGivenBy,
  partsMax,
  passingRulesSchema,
  attainmentRulesSchema,
  type AcademicsSettings,
  type AcademicsStructure,
  type AttainmentRules,
  type ExitPoint,
  type GradeRow,
  type MarksPlan,
  type Offering,
  type Outcome,
  type PassingRules,
  type SeatSaved,
} from "@edulink/contracts";
import type { z } from "zod";
import type {
  academicsTimetableSchema,
  courseMappingSaveSchema,
  courseSaveSchema,
  departmentSaveSchema,
  divisionSaveSchema,
  lectureSubstitutionsSchema,
  offeringSaveSchema,
  offeringsSchema,
  programmeOutcomesSaveSchema,
  programmeSaveSchema,
  programmeSeatsSaveSchema,
  roomSaveSchema,
  RoomKind,
  schemeSaveSchema,
  seatEntriesSaveSchema,
  seatEntriesSavedSchema,
  seatSaveSchema,
  seatsQuerySchema,
  seatsSchema,
  termSaveSchema,
  timetableSlotSaveSchema,
} from "@edulink/contracts";
import { db } from "./db";
import { syncGradeLevel } from "./grade-level";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { assertModuleOn, isModuleOn } from "./modules";
import { streamsOf } from "./streams";
import { audit } from "./audit";
import type { Translate } from "./i18n/dictionary";
import { getT } from "./i18n/server";
import { carryPlace } from "./inventory";
import { takeOwnUpload } from "./fresh-file";
import { deleteStoredFile } from "./storage";
import { notify } from "./notify";
import { classCode } from "./codes";
import { hoursOf, hourTeacherOn, readTeachersBefore, taughtBy, taughtEver, teacherOfLecture } from "./lecture-teacher";
import { lockWeek, putHours, readWeek, refuseHour, roomOfHour, standingAt, teacherOfHour, type WeekHour } from "./timetable-hours";
import { closedDayKeys, closedOn, listHolidays } from "./holidays";
import { readJson, writeJson } from "./json";
import { addDaysToKey, dateKeyInZone, dateKeyRange, isDateKey, isoToDisplayDate, isTeachingDay, parseTeachingDays, todayKey, weekdayOfKey } from "./dates";
import { aicteFieldOf, creditsForPhones, creditTenthsOf, DEFAULT_ATTAINMENT, hoursCouncilOf, loadState, readPrescribedHours, slotKey, type TeacherLoad } from "./academics-rules";
import { approvedSeats, keepApprovedSeats, typedSeats, type ApprovedSeats, type SeatsIn } from "./approval-seats";
import { admissionsOf } from "./iqac-facts/seats";
import { carryRegistrations } from "./academics-registration";
import { reopenEnrolment } from "./programme-enrolment";
import { countAgainst, placedBy, teachersThere } from "./teachers-there";
import { examRulesSaved, gradedBy, gradingTableOf, rulesOf } from "./exam-cell-rules";
import { MARKS_PLAN_OPEN, readMarksPlan, readPartMarks } from "./marks-plan";
import { checkProgrammeFacts, factColumns, factsOf, lastSemester } from "./programme-facts";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";
import type { Prisma } from "@prisma/client";

/**
 * THE COLLEGE'S ACADEMICS (module ACADEMICS, roles FACULTY and HOD; the
 * owner's plan of 4 October 2026) — the structure the office keeps, the
 * offerings, the timetable and the substitution board. Registration,
 * lectures and attendance, internal assessment, the course file, mentoring
 * and the homes are the academics-*.ts files beside this one, all through
 * `academicsCaller` below.
 *
 * WHO. The office (ADMIN) writes the structure; the head (PRINCIPAL) reads
 * it and decides what the regulations reserve to a principal (late
 * registrations, forwarded condonations). An HOD allots their own
 * department's offerings and decides its condonations; FACULTY teach. Every
 * door and page asks for its roles first and then for the module, so the
 * wrong role is answered 403 before anything is parsed, and a school (which
 * is never offered ACADEMICS) answers MODULE_OFF.
 *
 * A DIVISION IS A CLASS (see the schema's note): making one makes a Class
 * row and a Division row naming its programme, in one transaction.
 */

export type Caller = { schoolId: string; userId: string; membershipId: string; role: Role; timeZone: string };
export const OFFICE: readonly Role[] = ["ADMIN", "PRINCIPAL"];
export const TEACHING: readonly Role[] = ["FACULTY", "HOD"];
type Tx = typeof db;

export async function zoneOf(schoolId: string): Promise<string> {
  return (await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
}

/** The caller, in one of `roles`, at an institution with ACADEMICS on — or refused. */
export async function academicsCaller(ctx: ActiveContext, roles: readonly Role[]): Promise<Caller> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  // Side by side rather than one after the other (load campaign LOAD-2): every academics door starts here.
  const [, timeZone] = await Promise.all([assertModuleOn(ctx.schoolId, "ACADEMICS"), zoneOf(ctx.schoolId)]);
  return { schoolId: ctx.schoolId, userId: ctx.user.id, membershipId: ctx.membershipId, role: ctx.role, timeZone };
}

export const nameOf = (u: { name: string; preferredName: string | null } | null | undefined) => (u ? (u.preferredName ?? u.name) : "");

/**
 * STUDYING HERE (TA-003, testing analysis of 13 November 2026): the one meaning every reader of who studies here holds.
 * The leaving writes the membership's leftAt (recordDeparture) and, by the owner's decision on R-20, nothing writes the
 * seat's status, so a seat ACTIVE or a registration REGISTERED is not enough by itself: the student's membership must
 * not have left. With a day (a lecture's date, a term's last day), one who left on or after that day still counts —
 * they were here for it, so a past term keeps its graduates; with none, only those who have not left.
 */
export function studyingOn(day?: string | null): Prisma.MembershipWhereInput {
  return day ? { OR: [{ leftAt: null }, { leftAt: { gte: new Date(`${day}T00:00:00.000Z`) } }] } : { leftAt: null };
}
/** A seat of someone studying here now: for head-counts and lists of today. */
export const SEATED_NOW = { status: "ACTIVE", student: { leftAt: null } } satisfies Prisma.StudentProgrammeWhereInput;
/** A course registration that counts on `day` (or now): registered, and the student had not left before it. */
export const registeredStudying = (day?: string | null) => ({ status: "REGISTERED", student: studyingOn(day) }) satisfies Prisma.CourseRegistrationWhereInput;
const USER = { select: { name: true, preferredName: true } } as const;

/** Names of memberships, by id; inside a transaction with its client. */
export async function namesOf(ids: readonly (string | null | undefined)[], tx: Pick<Tx, "membership"> = db): Promise<Map<string, string>> {
  const clean = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!clean.length) return new Map();
  const rows = await tx.membership.findMany({ where: { id: { in: clean } }, select: { id: true, user: USER } });
  return new Map(rows.map((r) => [r.id, nameOf(r.user)]));
}

/* ------------------------------------------------------------ json fields */

export function readExitPoints(raw: string): ExitPoint[] {
  return readJson<unknown[]>(raw, []).flatMap((x) => {
    const p = exitPointSchema.safeParse(x);
    return p.success ? [p.data] : [];
  });
}
export function readGradingTable(raw: string): GradeRow[] {
  return readJson<unknown[]>(raw, []).flatMap((x) => {
    const p = gradeRowSchema.safeParse(x);
    return p.success ? [p.data] : [];
  });
}
// The maxima, the pass mark and the ATKT limit are the exam cell's own fallback (TA-070): a scheme with no rules was
// locked out of 40 here and graded on 30 + 70 there. G4-10 (the owner to confirm the figures) still stands; it is one set now.
export const DEFAULT_PASSING_RULES: PassingRules = { minPercentPerCourse: EXAM_PASSING_RULES.minTotalPercent, atktLimit: EXAM_PASSING_RULES.atktLimit, totalCredits: 120, internalMax: EXAM_PASSING_RULES.internalMax, externalMax: EXAM_PASSING_RULES.externalMax, minTermCredits: 16, maxTermCredits: 26 };
export function readPassingRules(raw: string): PassingRules {
  const p = passingRulesSchema.safeParse(readJson<unknown>(raw, {}));
  if (p.success) return p.data;
  const [attainment, headMinimums] = [storedAttainment(raw), storedHeadMinimums(raw)];
  return attainment || headMinimums ? { ...DEFAULT_PASSING_RULES, ...(attainment ? { attainment } : {}), ...(headMinimums ? { headMinimums } : {}) } : DEFAULT_PASSING_RULES;
}
/** The least credits by head (ACAD-03), read apart from the pass rules as the attainment figures are. */
function storedHeadMinimums(raw: string): PassingRules["headMinimums"] {
  const stored = readJson<{ headMinimums?: unknown } | null>(raw, null);
  const p = passingRulesSchema.shape.headMinimums.safeParse(stored?.headMinimums);
  return p.success ? p.data : undefined;
}
/** The scheme's own attainment figures (NBA-02), read apart from the pass rules: a scheme with no internal part, or with no pass rules saved, keeps them. */
function storedAttainment(raw: string): AttainmentRules | undefined {
  const stored = readJson<{ attainment?: unknown } | null>(raw, null);
  const p = attainmentRulesSchema.safeParse(stored?.attainment);
  return p.success ? p.data : undefined;
}
export const readAttainmentRules = (raw: string): AttainmentRules => storedAttainment(raw) ?? DEFAULT_ATTAINMENT;
/** A higher level asks for more of the students than the one below it. */
function checkAttainmentLevels(a: AttainmentRules): void {
  if (a.level3 <= a.level2 || a.level2 <= a.level1) throw new RuleRefusal("academics.refuseAttainmentLevels", 422, undefined, "level2");
}
/**
 * NO GUESSING (the owner's choice on TA-070, 14 November 2026): a scheme whose pass rules were never saved (the column's
 * "{}", or rules that do not read as a whole set) locks no internal marks until the office saves them, and runs no
 * results while the figures the run grades by are missing (examRulesSaved); the fallback above only fills the figures
 * a reader shows. The form starts the office from SUGGESTED_PASSING_RULES.
 */
export function passingRulesSaved(raw: string): boolean {
  return passingRulesSchema.safeParse(readJson<unknown>(raw, {})).success;
}
/** A scheme the office must still save rules for: not a whole set, unless it is a saved paper with no internal part. */
function rulesMissing(raw: string): boolean {
  return !passingRulesSaved(raw) && !(examRulesSaved(raw) && rulesOf(raw).internalMax === 0);
}
/** Where the scheme form starts the office (40 internal, 60 external), to confirm or change: never read as a scheme's rules. */
export const SUGGESTED_PASSING_RULES: PassingRules = { minPercentPerCourse: 40, atktLimit: 4, totalCredits: 120, internalMax: 40, externalMax: 60, minTermCredits: 16, maxTermCredits: 26 };
/** The college's schemes whose pass rules are not saved yet (TA-070), for the scheme list to say so and offer the form. */
export async function schemesWithoutRules(ctx: ActiveContext): Promise<string[]> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL", "HOD", "FACULTY"]);
  const rows = await db.scheme.findMany({ where: { schoolId: c.schoolId }, select: { id: true, passingRules: true } });
  return rows.filter((r) => rulesMissing(r.passingRules)).map((r) => r.id);
}
export function readOutcomes(raw: string): Outcome[] {
  return readJson<unknown[]>(raw, []).flatMap((x) => {
    const p = outcomeSchema.safeParse(x);
    return p.success ? [p.data] : [];
  });
}
export const readCodes = (raw: string): string[] => readJson<unknown[]>(raw, []).filter((x): x is string => typeof x === "string");

/* --------------------------------------------------------------- settings */

export const ACADEMICS_DEFAULTS: AcademicsSettings = { loadMinHours: 14, loadMaxHours: 18, studentsPerFaculty: 20, menteesPerMentor: 20, shortageBars: "FORM" };

export async function academicsSettings(schoolId: string): Promise<AcademicsSettings> {
  const row = await db.academicsSettings.findUnique({ where: { schoolId } });
  return row ? { loadMinHours: row.loadMinHours, loadMaxHours: row.loadMaxHours, studentsPerFaculty: row.studentsPerFaculty, menteesPerMentor: row.menteesPerMentor, shortageBars: row.shortageBars === "SUBJECT" ? "SUBJECT" : "FORM" } : { ...ACADEMICS_DEFAULTS };
}

export async function saveAcademicsSettings(ctx: ActiveContext, input: AcademicsSettings): Promise<AcademicsSettings> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const data = academicsSettingsSchema.parse(input);
  if (data.loadMinHours > data.loadMaxHours) throw new RuleRefusal("academics.refuseLoadRange", 422, undefined, "loadMinHours");
  await db.academicsSettings.upsert({ where: { schoolId: c.schoolId }, create: { schoolId: c.schoolId, ...data, updatedByUserId: c.userId }, update: { ...data, updatedByUserId: c.userId } });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.settings", targetType: "School", targetId: c.schoolId, meta: { ...data } });
  return academicsSettings(c.schoolId);
}

/* ---------------------------------------------------------------- terms */

/** The term a day falls in (the latest-starting one), or null. */
export async function termOn(schoolId: string, dateKey: string) {
  return db.academicTerm.findFirst({ where: { schoolId, startsOn: { lte: dateKey }, endsOn: { gte: dateKey } }, orderBy: { startsOn: "desc" } });
}

/** The term to show by default: the one today falls in, else the next to start, else the last that ended. */
export async function currentTerm(schoolId: string, today: string) {
  return (
    (await termOn(schoolId, today)) ??
    (await db.academicTerm.findFirst({ where: { schoolId, startsOn: { gt: today } }, orderBy: { startsOn: "asc" } })) ??
    (await db.academicTerm.findFirst({ where: { schoolId }, orderBy: { startsOn: "desc" } }))
  );
}

export function termView(t: { id: string; name: string; academicYear: string; startsOn: string; endsOn: string; registrationOpensOn: string; registrationClosesOn: string; withdrawBy?: string | null }, today: string) {
  return { id: t.id, name: t.name, academicYear: t.academicYear, startsOn: t.startsOn, endsOn: t.endsOn, registrationOpensOn: t.registrationOpensOn, registrationClosesOn: t.registrationClosesOn, registrationOpen: today >= t.registrationOpensOn && today <= t.registrationClosesOn, ...(t.withdrawBy ? { withdrawBy: t.withdrawBy } : {}) };
}

/* ------------------------------------------------------------ departments */

/** Every department an HOD heads: one HOD may head two (TA-275), and reads and acts in each. */
export async function hodDepartments(c: Pick<Caller, "role" | "schoolId" | "membershipId">) {
  if (c.role !== "HOD") return [];
  return db.department.findMany({ where: { schoolId: c.schoolId, hodMembershipId: c.membershipId }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, condoneFloorPercent: true } });
}

/** Whether the caller is an HOD who heads this department (any of theirs, TA-275). */
export async function headsDepartment(c: Pick<Caller, "role" | "schoolId" | "membershipId">, departmentId: string): Promise<boolean> {
  return (await hodDepartments(c)).some((d) => d.id === departmentId);
}

/** A teaching member's departments: every one they head, else the one they belong to. */
export async function departmentsOfMember(schoolId: string, membershipId: string): Promise<string[]> {
  const headed = await db.department.findMany({ where: { schoolId, hodMembershipId: membershipId }, orderBy: { code: "asc" }, select: { id: true } });
  if (headed.length) return headed.map((d) => d.id);
  const link = await db.departmentFaculty.findUnique({ where: { membershipId }, select: { departmentId: true } });
  return link ? [link.departmentId] : [];
}

/** The college's teaching staff: FACULTY and HOD memberships, each in the department where the ratio and the councils' returns count them (placedBy, teachers-there.ts). */
export async function teachingStaff(schoolId: string) {
  const [members, links, heads] = await Promise.all([
    db.membership.findMany({ where: { schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null }, select: { id: true, role: true, user: USER, facultyRecord: { select: { departmentId: true } } }, orderBy: { user: { name: "asc" } }, take: 1000 }),
    db.departmentFaculty.findMany({ where: { schoolId }, select: { membershipId: true, departmentId: true } }),
    db.department.findMany({ where: { schoolId, hodMembershipId: { not: null } }, orderBy: { code: "asc" }, select: { id: true, hodMembershipId: true } }),
  ]);
  const departmentOf = placedBy(links, heads);
  return members.map((m) => ({ membershipId: m.id, name: nameOf(m.user), role: m.role as "FACULTY" | "HOD", departmentId: departmentOf({ ids: [m.id], departmentId: m.facultyRecord?.departmentId ?? null }) }));
}

async function refuseTaken<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002") throw new RuleRefusal("academics.refuseCodeTaken", 409, undefined, "code");
    throw e;
  }
}

export async function saveDepartment(ctx: ActiveContext, input: z.infer<typeof departmentSaveSchema>): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  if (input.hodMembershipId) {
    const m = await db.membership.findFirst({ where: { id: input.hodMembershipId, schoolId: c.schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null }, select: { id: true, role: true } });
    if (!m) throw new RuleRefusal("academics.refuseNotFaculty", 422, undefined, "hodMembershipId");
    // A head acts through the HOD role alone (condonations, release, lock): a FACULTY head could do none of it (TA-275).
    if (m.role !== "HOD") throw new RuleRefusal("academics.refuseHeadNotHod", 422, undefined, "hodMembershipId");
  }
  const data = { code: input.code.toUpperCase(), name: input.name, hodMembershipId: input.hodMembershipId, condoneFloorPercent: input.condoneFloorPercent };
  const row = await refuseTaken(async () => {
    if (input.id) {
      const found = await db.department.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: { id: true } });
      if (!found) throw new AccessError("access.entryNotFound", "NOT_FOUND");
      return db.department.update({ where: { id: input.id }, data, select: { id: true } });
    }
    return db.department.create({ data: { schoolId: c.schoolId, ...data }, select: { id: true } });
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.department.save", targetType: "Department", targetId: row.id, meta: { code: data.code, hod: Boolean(data.hodMembershipId) } });
  return row;
}

export async function setFacultyDepartment(ctx: ActiveContext, input: { membershipId: string; departmentId: string | null }): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const m = await db.membership.findFirst({ where: { id: input.membershipId, schoolId: c.schoolId, role: { in: ["FACULTY", "HOD"] } }, select: { id: true } });
  if (!m) throw new RuleRefusal("academics.refuseNotFaculty", 422, undefined, "membershipId");
  const now = await db.departmentFaculty.findUnique({ where: { membershipId: input.membershipId }, select: { departmentId: true } });
  if ((now?.departmentId ?? null) === input.departmentId) return { changed: false };
  if (input.departmentId === null) await db.departmentFaculty.deleteMany({ where: { membershipId: input.membershipId, schoolId: c.schoolId } });
  else {
    const d = await db.department.findFirst({ where: { id: input.departmentId, schoolId: c.schoolId }, select: { id: true } });
    if (!d) throw new RuleRefusal("academics.refuseUnknownDepartment", 422, undefined, "departmentId");
    await db.departmentFaculty.upsert({ where: { membershipId: input.membershipId }, create: { schoolId: c.schoolId, membershipId: input.membershipId, departmentId: input.departmentId }, update: { departmentId: input.departmentId } });
  }
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.faculty.department", targetType: "Membership", targetId: input.membershipId, meta: { departmentId: input.departmentId } });
  return { changed: true };
}

/* ------------------------------------------------- programmes and schemes */

/** The credits of an exit count from the programme's start, so a later exit never asks for fewer than an earlier one. */
export function assertExitCreditsRise(exits: readonly Pick<ExitPoint, "afterYear" | "credits">[]): void {
  const inOrder = [...exits].sort((a, b) => a.afterYear - b.afterYear);
  inOrder.forEach((e, i) => {
    const earlier = inOrder[i - 1];
    if (earlier && e.credits < earlier.credits) throw new RuleRefusal("academics.refuseExitCreditsFall", 422, { year: e.afterYear, credits: e.credits, before: earlier.afterYear, earlier: earlier.credits }, `exitPoints.${exits.indexOf(e)}.credits`);
  });
}

export async function saveProgramme(ctx: ActiveContext, input: z.infer<typeof programmeSaveSchema>): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const d = await db.department.findFirst({ where: { id: input.departmentId, schoolId: c.schoolId }, select: { id: true } });
  if (!d) throw new RuleRefusal("academics.refuseUnknownDepartment", 422, undefined, "departmentId");
  const years = input.exitPoints.map((e) => e.afterYear);
  if (new Set(years).size !== years.length || years.some((y) => y > input.durationYears)) throw new RuleRefusal("academics.refuseExitPoints", 422, undefined, "exitPoints");
  const exitPoints = writeJson([...input.exitPoints].sort((a, b) => a.afterYear - b.afterYear));
  // Exits sent back as they are stored are not this save's to refuse: a regulator is corrected whatever they say.
  const kept = input.id ? await db.programme.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: { exitPoints: true } }) : null;
  if (!kept || writeJson(readExitPoints(kept.exitPoints)) !== exitPoints) assertExitCreditsRise(input.exitPoints);
  // THE STREAM (5 Oct 2026): one of the college's own, and the regulator defaults from it when none is sent.
  if (input.stream && !(await streamsOf(c.schoolId)).includes(input.stream)) throw new RuleRefusal("streams.refuseNotOurs", 422, undefined, "stream");
  // TA-538 (the owner's decision, 14 Nov 2026): a stream that lists more than one council has no default
  // regulator; the registrar names it, so a nursing programme is never stored as NMC at 75 % by omission.
  if (!input.regulator && input.stream && regulatorChoiceNeeded(input.stream)) {
    throw new RuleRefusal("streams.refuseChooseRegulator", 422, { councils: STREAM_PRESETS[input.stream].regulators.join(", ") }, "regulator");
  }
  const thisYear = Number(todayKey(c.timeZone).slice(0, 4));
  if (!MARKS_PLAN_OPEN && input.maxYears) throw new RuleRefusal("academics.refuseMarksPlanShut", 422, undefined, "maxYears");
  const checkMostYears = (most: number | null | undefined) => {
    if (most && most < input.durationYears) throw new RuleRefusal("academics.refuseMaxYears", 422, { years: input.durationYears }, "maxYears");
  };
  const regulator = input.regulator ?? (input.stream ? defaultRegulatorFor(input.stream) : null);
  if (!regulator) throw new RuleRefusal("streams.refuseNoRegulator", 422, undefined, "regulator");
  const { region } = await db.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { region: true } });
  const data = {
    departmentId: input.departmentId,
    code: input.code.toUpperCase(),
    name: input.name,
    level: input.level,
    durationYears: input.durationYears,
    intake: input.intake,
    regulator,
    ...(input.stream !== undefined ? { stream: input.stream } : {}),
    attendanceThreshold: input.attendanceThreshold ?? defaultAttendanceThreshold(regulator, { level: input.level, state: region }),
    exitPoints,
    ...(input.maxYears !== undefined ? { maxYears: input.maxYears } : {}),
    ...factColumns(input),
  };
  const row = await refuseTaken(async () => {
    if (input.id) {
      const found = await db.programme.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: { id: true, intake: true, maxYears: true, months: true, durationYears: true, startYear: true } });
      if (!found) throw new AccessError("access.entryNotFound", "NOT_FOUND");
      checkMostYears(input.maxYears === undefined ? found.maxYears : input.maxYears);
      checkProgrammeFacts(input.months === undefined ? found.months : input.months, input.durationYears, input.startYear, thisYear);
      // Asked only of a save that makes it shorter: a student past the last year already must not stop every other change.
      if (input.durationYears < found.durationYears && (await db.studentProgramme.findFirst({ where: { programmeId: found.id, ...SEATED_NOW, yearOfStudy: { gt: input.durationYears } }, select: { id: true } }))) throw new RuleRefusal("academics.refuseYearsBelowStudents", 409, { years: input.durationYears }, "durationYears");
      // Every return counts no seats before the first year, so it cannot stand after the first students came.
      if (input.startYear && input.startYear !== found.startYear) {
        const { everyAdmission } = await import("./final-year-results");
        const came = (await everyAdmission(c.schoolId)).admissions.filter((a) => a.programmeId === found.id && a.status !== "CANCELLED").map((a) => a.entryYear);
        const first = Math.min(...came);
        if (came.length && first < input.startYear) throw new RuleRefusal("academics.refuseStartYearAfterStudents", 409, { year: String(first) }, "startYear");
      }
      if (found.intake === data.intake) return db.programme.update({ where: { id: input.id }, data, select: { id: true } });
      // A changed intake is this year's: the years before keep the number they had (RANK-05).
      return db.$tenantTransaction(async (raw) => {
        const tx = raw as Tx;
        const year = academicYearOn(todayKey(c.timeZone));
        const before = (await typedSeats(c.schoolId, tx))(found, year - 1);
        await keepApprovedSeats(tx, { schoolId: c.schoolId, userId: c.userId, programmeId: found.id }, [
          ...(before.typed ? [] : [{ year: year - 1, seats: before.seats, letter: null, letterOn: null }]),
          { year, seats: data.intake, letter: null, letterOn: null },
        ]);
        return tx.programme.update({ where: { id: found.id }, data, select: { id: true } });
      });
    }
    checkMostYears(input.maxYears);
    checkProgrammeFacts(input.months, input.durationYears, input.startYear, thisYear);
    return db.programme.create({ data: { schoolId: c.schoolId, ...data }, select: { id: true } });
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.programme.save", targetType: "Programme", targetId: row.id, meta: { code: data.code, level: data.level, threshold: data.attendanceThreshold, regulator, stream: input.stream ?? null, ...(input.maxYears !== undefined ? { maxYears: input.maxYears } : {}) } });
  return row;
}

/** The academic year a day falls in, June to May, by the year it begins in. */
const academicYearOn = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 6 ? 1 : 0);

/** The number typed on a programme, for a form that sends back what it does not change: the structure gives the seats that hold. */
export async function typedIntake(ctx: ActiveContext, programmeId: string): Promise<number> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const p = await db.programme.findFirst({ where: { id: programmeId, schoolId: c.schoolId }, select: { intake: true } });
  if (!p) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  return p.intake;
}

/** The years the office types a programme's seats for: this one and the five before it. */
export function seatYearsShown(timeZone: string, now = new Date()): number[] {
  const year = academicYearOn(todayKey(timeZone, now));
  return Array.from({ length: APPROVED_SEATS_YEARS }, (_, i) => year - APPROVED_SEATS_YEARS + 1 + i);
}

/**
 * Each programme's seats in those years for the office's page: `of` as they hold, `typedOf` as the office typed them,
 * which alone its form may start from. Both fall back on the programme's own typed number and never on the caller's
 * `intake`: the structure's is the seats that hold, which may be a letter's.
 */
export async function programmeSeats(ctx: ActiveContext): Promise<{ years: number[]; of: SeatsIn; typedOf: SeatsIn }> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL", "HOD", "FACULTY"]);
  const [held, typed, rows] = await Promise.all([approvedSeats(c.schoolId), typedSeats(c.schoolId), db.programme.findMany({ where: { schoolId: c.schoolId }, select: { id: true, intake: true } })]);
  const own = new Map(rows.map((p) => [p.id, p]));
  return { years: seatYearsShown(c.timeZone), of: (p, year) => held(own.get(p.id) ?? p, year), typedOf: (p, year) => typed(own.get(p.id) ?? p, year) };
}

/**
 * A programme's seats as the office types them, year by year, with the letter that approved them (RANK-05). The
 * programme's one number, which admission holds to where no letter is on file, is this year's. A year still to come is not typed here: the number would bind before it begins.
 */
export async function saveProgrammeIntake(ctx: ActiveContext, input: z.infer<typeof programmeSeatsSaveSchema>): Promise<{ intake: number }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const p = await db.programme.findFirst({ where: { id: input.programmeId, schoolId: c.schoolId, archivedAt: null }, select: { id: true, code: true, intake: true } });
  if (!p) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const shown = seatYearsShown(c.timeZone);
  const years = input.years.map((y) => y.year);
  if (new Set(years).size !== years.length || years.some((y) => !shown.includes(y))) throw new RuleRefusal("academics.refuseSeatsYear", 422, { from: shown[0]!, to: shown.at(-1)! }, "years");
  const intake = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const thisYear = shown.at(-1)!;
    // This year left blank keeps its number: an older year's never becomes the limit admission holds to.
    const now = (await typedSeats(c.schoolId, tx))(p, thisYear);
    const kept = years.includes(thisYear) || now.typed ? [] : [{ year: thisYear, seats: now.seats, letter: null, letterOn: null }];
    await keepApprovedSeats(tx, { schoolId: c.schoolId, userId: c.userId, programmeId: p.id }, [...input.years, ...kept]);
    const { seats } = (await typedSeats(c.schoolId, tx))(p, thisYear);
    await tx.programme.update({ where: { id: p.id }, data: { intake: seats } });
    return seats;
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.programme.seats", targetType: "Programme", targetId: p.id, meta: { code: p.code, from: p.intake, to: intake, years: input.years.map((y) => `${y.year}: ${y.seats}`) } });
  return { intake };
}

/** A programme's outcomes, replaced whole (the office's, or the HOD's for their department). */
export async function saveProgrammeOutcomes(ctx: ActiveContext, input: z.infer<typeof programmeOutcomesSaveSchema>): Promise<{ count: number }> {
  const c = await academicsCaller(ctx, ["ADMIN", "HOD"]);
  const p = await db.programme.findFirst({ where: { id: input.programmeId, schoolId: c.schoolId }, select: { id: true, departmentId: true } });
  if (!p) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (c.role === "HOD" && !(await headsDepartment(c, p.departmentId))) throw new AccessError("academics.refuseOtherDepartment");
  const codes = input.outcomes.map((o) => o.code);
  if (new Set(codes).size !== codes.length) throw new RuleRefusal("academics.refuseDuplicateOutcome", 422, undefined, "outcomes");
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.programmeOutcome.deleteMany({ where: { programmeId: p.id, code: { notIn: codes } } });
    for (const o of input.outcomes) await tx.programmeOutcome.upsert({ where: { programmeId_code: { programmeId: p.id, code: o.code } }, create: { schoolId: c.schoolId, programmeId: p.id, code: o.code, text: o.text }, update: { text: o.text } });
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.outcomes.save", targetType: "Programme", targetId: p.id, meta: { count: codes.length } });
  return { count: codes.length };
}

/** The results that came out: a run superseded by a corrected one was published too. */
const CAME_OUT = { run: { status: { in: ["PUBLISHED", "SUPERSEDED"] } } } satisfies Prisma.CourseResultWhereInput;
/** Whether a result was published for a course of the scheme: from then on its numbers stay. */
async function schemePublished(tx: Tx, schoolId: string, schemeId: string): Promise<boolean> {
  const courses = await tx.course.findMany({ where: { schoolId, schemeId }, select: { id: true } });
  return Boolean(await tx.courseResult.findFirst({ where: { schoolId, courseId: { in: courses.map((k) => k.id) }, ...CAME_OUT }, select: { id: true } }));
}
/**
 * The class by the percentage of marks, and the finish by courses, as a scheme holds them after a save: refused while they
 * are shut to colleges (marks-plan.ts), and the percentages run downward, in the classes' own order, with one at least:
 * the class that does not start lower than the one above it is named.
 */
function checkMarksRules(t: Translate, sent: PassingRules, kept: PassingRules): void {
  if (!MARKS_PLAN_OPEN && (sent.classBy === "PERCENT" || sent.finishBy === "COURSES" || sent.percentBands || sent.subjectDistinctionPercent !== undefined)) throw new RuleRefusal("academics.refuseMarksRulesShut", 422, undefined, "passingRules");
  if (!kept.percentBands && kept.classBy !== "PERCENT") return;
  const bands = RESULT_CLASSES.flatMap((cls) => (kept.percentBands ?? []).filter((b) => b.cls === cls));
  if (bands.length === 0) throw new RuleRefusal("academics.refusePercentBands", 422, undefined, "passingRules.percentBands");
  const at = bands.findIndex((b, i) => i > 0 && b.minPercent >= bands[i - 1]!.minPercent);
  if (at < 0) return;
  const [upper, lower] = [bands[at - 1]!, bands[at]!];
  throw new RuleRefusal("academics.refusePercentOrder", 422, { lower: t(`examCell.class${lower.cls}` as const), upper: t(`examCell.class${upper.cls}` as const) }, `passingRules.percentBands.${kept.percentBands!.indexOf(lower)}.minPercent`);
}
/** Whether a student could pass by a course's table and still stand below the scheme's lowest passing grade, by the figures the run reads. */
const belowGrades = (plan: MarksPlan, s: { passingRules: string; gradingTable: string }) => marksPlanBelowGrades(plan, { minPercentPerCourse: rulesOf(s.passingRules).minTotalPercent, gradingTable: gradingTableOf(s.gradingTable) });
/** Room to wait for a result being published: both take the courses' rows. */
export const SAVE_WAITS = { timeout: 15_000 };
const gradedAs = (s: { passingRules: string; gradingTable: string }) => gradedBy(rulesOf(s.passingRules), gradingTableOf(s.gradingTable));

export async function saveScheme(ctx: ActiveContext, input: z.infer<typeof schemeSaveSchema>): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const p = await db.programme.findFirst({ where: { id: input.programmeId, schoolId: c.schoolId, ...(input.id ? {} : { archivedAt: null }) }, select: { id: true } });
  if (!p) throw new RuleRefusal("academics.refuseUnknownProgramme", 422, undefined, "programmeId");
  const rules = input.passingRules;
  if (rules.minTermCredits > rules.maxTermCredits) throw new RuleRefusal("academics.refuseCreditRange", 422, undefined, "passingRules");
  if (rules.attainment) checkAttainmentLevels(rules.attainment);
  const grades = input.gradingTable.map((g) => g.grade);
  if (new Set(grades).size !== grades.length) throw new RuleRefusal("academics.refuseGradingTable", 422, undefined, "gradingTable");
  // The table runs downward: each grade needs less than the one above it and is worth no more points.
  const sorted = [...input.gradingTable].sort((a, b) => b.minPercent - a.minPercent);
  for (let i = 1; i < sorted.length; i += 1) if (sorted[i]!.minPercent === sorted[i - 1]!.minPercent || sorted[i]!.points > sorted[i - 1]!.points) throw new RuleRefusal("academics.refuseGradingTable", 422, undefined, "gradingTable");
  // The classes run downward too, in their own order, and a college that sends the list names at least one.
  const bands = rules.classBands && RESULT_CLASSES.flatMap((cls) => rules.classBands!.filter((b) => b.cls === cls));
  if (bands && (bands.length === 0 || bands.some((b, i) => i > 0 && b.minSgpa >= bands[i - 1]!.minSgpa))) throw new RuleRefusal("academics.refuseClassBands", 422, undefined, "passingRules");
  const data = { programmeId: input.programmeId, name: input.name, effectiveYear: input.effectiveYear, gradingTable: writeJson(sorted), passingRules: writeJson(rules) };
  // Asked before the transaction: the reader's language is read from their session, which no transaction of a school may read.
  const t = await getT();
  const row = await refuseTaken(async () => {
    if (!input.id) {
      checkMarksRules(t, rules, rules);
      return db.scheme.create({ data: { schoolId: c.schoolId, ...data }, select: { id: true } });
    }
    return db.$tenantTransaction(async (raw) => {
      const tx = raw as Tx;
      // The scheme, then its courses by id: a course's table is saved and a result is published under the same locks, so
      // neither slips in between what is read here and the save.
      await tx.$queryRaw`SELECT "id" FROM "Scheme" WHERE "id" = ${input.id} AND "schoolId" = ${c.schoolId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "schemeId" = ${input.id} AND "schoolId" = ${c.schoolId} ORDER BY "id" FOR UPDATE`;
      const found = await tx.scheme.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: { id: true, passingRules: true, gradingTable: true } });
      if (!found) throw new AccessError("access.entryNotFound", "NOT_FOUND");
      // Internal marks locked under the scheme are totals out of its internal maximum then (TA-070): a new maximum
      // would have the exam cell read those totals on another scale, so it does not change once a lock exists. The
      // locks themselves are the measure, not the scheme's figure: a scheme with no rules of its own, locked out of the
      // old fallback's 40, may still be set to the 40 its locks carry (the run refuses until the two agree). A course with
      // a table of its own is locked out of its table's marks and says nothing here.
      const before = readPassingRules(found.passingRules).internalMax;
      const other = before === rules.internalMax ? null : await tx.internalLock.findFirst({ where: { schoolId: c.schoolId, offering: { course: { schemeId: found.id, marksPlan: null } }, outOf: { not: rules.internalMax } }, select: { outOf: true } });
      if (other) throw new RuleRefusal("academics.refuseInternalMaxLocked", 409, { max: other.outOf }, "passingRules");
      // A caller that does not send the numbers of 22 December 2026 (an older phone or script) does not wipe the scheme's own,
      // and a save that does not name the attainment figures keeps the ones the college set.
      const { minInternalPercent, minExternalPercent, graceMaxPerCourse, graceMaxPerSession, classBands, classBy, percentBands, subjectDistinctionPercent, finishBy } = readPassingRules(found.passingRules);
      const kept = { minInternalPercent, minExternalPercent, graceMaxPerCourse, graceMaxPerSession, classBands, classBy, percentBands, subjectDistinctionPercent, finishBy, ...rules };
      // Who names the percentages names the subject's distinction with them: left out beside them, there is none.
      if (rules.percentBands) kept.subjectDistinctionPercent = rules.subjectDistinctionPercent;
      checkMarksRules(t, rules, kept);
      data.passingRules = writeJson({ ...kept, attainment: rules.attainment ?? storedAttainment(found.passingRules), headMinimums: storedHeadMinimums(found.passingRules) });
      // A published result is never worked out again: a corrected run after publication grades the whole session, and a
      // later grade card reads the classes from the scheme, so what they are worked out from stays once one is out.
      if (examRulesSaved(found.passingRules) && gradedAs(found) !== gradedAs(data) && (await schemePublished(tx, c.schoolId, found.id))) throw new RuleRefusal("academics.refuseRulesPublished", 409, undefined, "passingRules");
      for (const k of await tx.course.findMany({ where: { schoolId: c.schoolId, schemeId: found.id, marksPlan: { not: null } }, orderBy: { code: "asc" }, select: { code: true, marksPlan: true } })) {
        const plan = readMarksPlan(k.marksPlan);
        if (plan && belowGrades(plan, data)) throw new RuleRefusal("academics.refuseGradesBelowPlan", 422, { code: k.code }, "gradingTable");
      }
      return tx.scheme.update({ where: { id: found.id }, data, select: { id: true } });
    }, SAVE_WAITS);
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.scheme.save", targetType: "Scheme", targetId: row.id, meta: { name: input.name, internalMax: rules.internalMax } });
  return row;
}

/** How a scheme's courses work out the attainment of their outcomes (NBA-02): the college's figures, kept beside its pass rules, which stay as they are. */
export async function saveAttainmentRules(ctx: ActiveContext, schemeId: string, input: AttainmentRules): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  checkAttainmentLevels(input);
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "Scheme" WHERE "id" = ${schemeId} AND "schoolId" = ${c.schoolId} FOR UPDATE`;
    const found = await tx.scheme.findFirst({ where: { id: schemeId, schoolId: c.schoolId }, select: { id: true, passingRules: true } });
    if (!found) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    await tx.scheme.update({ where: { id: found.id }, data: { passingRules: writeJson({ ...readJson<Record<string, unknown>>(found.passingRules, {}), attainment: input }) } });
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.scheme.attainment", targetType: "Scheme", targetId: schemeId, meta: { ...input } });
  return { id: schemeId };
}

/* A COURSE'S OWN TABLE OF MARKS: what already stands on it, and what may then still change. */
type Standing = {
  published: boolean;
  /** What each lock of the college's marks is out of. */
  locks: number[];
  /** Somebody typed or imported a mark, an absence too. */
  typed: boolean;
  /** The highest marks typed or imported, in thousandths: the college's, the examination's one figure, and each part's. */
  inside: number;
  paper: number;
  parts: Record<string, number>;
};
/** What stands on each of these courses. Of a mark corrected only the figure that stands is read, and both entries where two people have not agreed yet. */
async function standingOf(tx: Tx, schoolId: string, courseIds: string[]): Promise<Map<string, Standing>> {
  const out = new Map(courseIds.map((id): [string, Standing] => [id, { published: false, locks: [], typed: false, inside: 0, paper: 0, parts: {} }]));
  if (courseIds.length === 0) return out;
  for (const r of await tx.courseResult.findMany({ where: { schoolId, courseId: { in: courseIds }, ...CAME_OUT }, distinct: ["courseId"], select: { courseId: true } })) out.get(r.courseId)!.published = true;
  for (const l of await tx.internalLock.findMany({ where: { schoolId, offering: { courseId: { in: courseIds } } }, select: { outOf: true, offering: { select: { courseId: true } } } })) out.get(l.offering.courseId)!.locks.push(l.outOf);
  const marks = await tx.examMark.findMany({
    where: { schoolId, courseId: { in: courseIds } },
    orderBy: { version: "desc" },
    distinct: ["sessionId", "courseId", "studentMembershipId"],
    select: { courseId: true, internalMilli: true, externalMilli: true, entry1Milli: true, entry2Milli: true, matched: true, partsJson: true },
  });
  for (const m of marks) {
    const s = out.get(m.courseId)!;
    s.typed = true;
    s.inside = Math.max(s.inside, m.internalMilli ?? 0);
    const parts = readPartMarks(m.partsJson);
    if (!parts) s.paper = Math.max(s.paper, m.matched ? (m.externalMilli ?? 0) : Math.max(m.entry1Milli ?? 0, m.entry2Milli ?? 0));
    else for (const [key, p] of Object.entries(parts)) s.parts[key] = Math.max(s.parts[key] ?? 0, p.matched ? (p.milli ?? 0) : Math.max(p.entry1?.milli ?? 0, p.entry2?.milli ?? 0));
  }
  return out;
}
/**
 * THE FREEZE, COURSE BY COURSE. Once a result of the course is published its table is not added, changed or removed, also
 * where it had none: no published figure can move. Before that, once a mark is typed or the college's marks are locked,
 * no part comes or goes, the college's maximums stand, and an examination's maximum stays at or above every mark typed. A
 * course marked so far without a table may still take one that its two figures fit: one part inside, one in the examination.
 */
function refusePlanChange(code: string, before: MarksPlan | null, after: MarksPlan | null, s: Standing): void {
  const refuse = (key: "refusePlanPublished" | "refusePlanPartsStand" | "refusePlanOnePart" | "refusePlanLockedMax" | "refusePlanInsideMax" | "refusePlanBelowMark", vars: Record<string, string | number> = {}): never => {
    throw new RuleRefusal(`academics.${key}`, 409, { code, ...vars }, "marksPlan");
  };
  if (s.published) refuse("refusePlanPublished");
  if (!s.typed && s.locks.length === 0) return;
  const holds = (p: { name: string; max: number }, milli: number) => {
    if (p.max * 1000 < milli) refuse("refusePlanBelowMark", { part: p.name, marks: milli / 1000 });
  };
  const [inside, papers] = after ? [partsGivenBy(after, "COLLEGE"), partsGivenBy(after, "EXAMINATION")] : [[], []];
  if (!before) {
    if (inside.length !== 1 || papers.length !== 1) refuse("refusePlanOnePart");
    const locked = s.locks.find((outOf) => outOf !== inside[0]!.max);
    if (locked !== undefined) refuse("refusePlanLockedMax", { max: locked });
    holds(inside[0]!, s.inside);
    holds(papers[0]!, s.paper);
    return;
  }
  const had = new Map(before.parts.map((p) => [p.key, p]));
  if (!after || after.parts.length !== had.size || after.parts.some((p) => had.get(p.key)?.givenBy !== p.givenBy)) refuse("refusePlanPartsStand");
  for (const p of inside) if (p.max !== had.get(p.key)!.max) refuse("refusePlanInsideMax", { part: p.name, max: had.get(p.key)!.max });
  // A mark typed before the course had a table is one figure, and counts as its one examination part.
  for (const p of papers) holds(p, Math.max(s.parts[p.key] ?? 0, papers.length === 1 ? s.paper : 0));
}
/** Whether two parts answer to one name: a result file names a part by its short code or by its name, and nobody could say which was meant. */
function saidTwice(plan: MarksPlan): boolean {
  const said = plan.parts.flatMap((p) => [...new Set([p.short, p.name].map((x) => x.trim().toUpperCase()))]);
  return new Set(said).size !== said.length;
}
/** A table as it is stored: the schema's own order of fields, so that the same table is the same text. */
const planText = (plan: MarksPlan | null) => (plan ? writeJson(marksPlanSchema.parse(plan)) : null);

/** What a course's form shows, in one text: sent back with the save (courseSaveSchema.version). */
export const courseVersion = (k: { schemeId: string; code: string; name: string; kind: string; semester: number; creditsL: number; creditsT: number; creditsP: number; creditsTenths?: number | null; outcomes: Outcome[]; hours?: PrescribedHours | null; neededCourseId?: string | null }): string =>
  createHash("sha256").update(JSON.stringify([k.schemeId, k.code, k.name, k.kind, k.semester, k.creditsL, k.creditsT, k.creditsP, k.creditsTenths ?? null, k.outcomes, k.hours ?? null, k.neededCourseId ?? null])).digest("hex").slice(0, 24);

/** The course to be passed first is the college's own, and does not in the end ask for this one: nobody could then take either. */
async function refuseNeeded(tx: Tx, schoolId: string, courseId: string | undefined, neededCourseId: string): Promise<void> {
  const seen = new Set<string>();
  for (let next: string | null = neededCourseId; next && !seen.has(next); ) {
    if (next === courseId) throw new RuleRefusal("academics.refuseNeededCircle", 422, undefined, "neededCourseId");
    seen.add(next);
    const row: { neededCourseId: string | null } | null = await tx.course.findFirst({ where: { id: next, schoolId }, select: { neededCourseId: true } });
    if (!row) throw new RuleRefusal("academics.refuseUnknownCourse", 422, undefined, "neededCourseId");
    next = row.neededCourseId;
  }
}

/** A course and, with `marksPlan`, its own table of marks: null goes back to the scheme's, left out it stays, and `copyTo` gives other courses of the scheme the same. */
export async function saveCourse(ctx: ActiveContext, input: z.infer<typeof courseSaveSchema>): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const known = await db.scheme.findFirst({ where: { id: input.schemeId, schoolId: c.schoolId, ...(input.id ? {} : { programme: { archivedAt: null } }) }, select: { id: true } });
  if (!known) throw new RuleRefusal("academics.refuseUnknownScheme", 422, undefined, "schemeId");
  const codes = input.outcomes.map((o) => o.code);
  if (new Set(codes).size !== codes.length) throw new RuleRefusal("academics.refuseDuplicateOutcome", 422, undefined, "outcomes");
  if (!MARKS_PLAN_OPEN && (input.marksPlan || input.copyTo?.length || input.noCredit)) throw new RuleRefusal("academics.refuseMarksPlanShut", 422, undefined, "marksPlan");
  if (input.marksPlan && saidTwice(input.marksPlan)) throw new RuleRefusal("academics.refusePlanShortTwice", 422, undefined, "marksPlan");
  const data = { schemeId: input.schemeId, code: input.code.toUpperCase(), name: input.name, semester: input.semester, creditsL: input.creditsL, creditsT: input.creditsT, creditsP: input.creditsP, kind: input.kind, outcomes: writeJson(input.outcomes), ...(input.creditsTenths === undefined ? {} : { creditsTenths: input.creditsTenths }), ...(input.hours === undefined ? {} : { hoursJson: input.hours && writeJson(input.hours) }), ...(input.neededCourseId === undefined ? {} : { neededCourseId: input.neededCourseId }) };
  const others = [...new Set(input.copyTo ?? [])].filter((id) => id !== input.id);
  const done = await refuseTaken(() =>
    db.$tenantTransaction(async (raw) => {
      const tx = raw as Tx;
      // The scheme, then the courses by id: publishing takes the session and then the courses in this order too, so a
      // table saved at that moment waits, and then reads the result that came out.
      await tx.$queryRaw`SELECT "id" FROM "Scheme" WHERE "id" = ${input.schemeId} AND "schoolId" = ${c.schoolId} FOR SHARE`;
      const ids = [...(input.id ? [input.id] : []), ...others];
      // The course asked for first is held too: of two courses named for each other at one moment, the second save sees the first.
      const held = [...ids, ...(input.neededCourseId ? [input.neededCourseId] : [])];
      if (held.length) await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "id" = ANY(${held}) AND "schoolId" = ${c.schoolId} ORDER BY "id" FOR UPDATE`;
      if (input.neededCourseId) await refuseNeeded(tx, c.schoolId, input.id, input.neededCourseId);
      const rows = new Map((await tx.course.findMany({ where: { id: { in: ids }, schoolId: c.schoolId }, select: { id: true, code: true, name: true, kind: true, outcomes: true, hoursJson: true, schemeId: true, semester: true, creditsL: true, creditsT: true, creditsP: true, creditsTenths: true, marksPlan: true, neededCourseId: true } })).map((k) => [k.id, k]));
      const own = input.id ? rows.get(input.id) : null;
      if (own === undefined || others.some((id) => rows.get(id)?.schemeId !== input.schemeId)) throw new AccessError("access.entryNotFound", "NOT_FOUND");
      // Two people with one course open: the second does not undo the first. The same save sent twice has nothing to undo.
      const stands = own ? { ...own, outcomes: readOutcomes(own.outcomes), hours: readPrescribedHours(own.hoursJson) } : null;
      const asked = { ...input, code: data.code, creditsTenths: input.creditsTenths === undefined ? (own?.creditsTenths ?? null) : input.creditsTenths, hours: input.hours === undefined ? stands?.hours : input.hours, neededCourseId: input.neededCourseId === undefined ? own?.neededCourseId : input.neededCourseId };
      if (own && stands && input.version !== undefined && ![input.version, courseVersion(asked)].includes(courseVersion(stands))) throw new RuleRefusal("academics.refuseCourseChanged", 409, { code: own.code });

      // Read with the exact figure that stands, where the save leaves it out: half a credit with three noughts is a course with credit.
      const tenths = creditTenthsOf(asked);
      const nought = tenths === 0;
      if (nought && !MARKS_PLAN_OPEN) throw new RuleRefusal("academics.refuseNoCredits", 422, undefined, "creditsL");
      if (!nought && input.noCredit) throw new RuleRefusal("academics.refuseNoCreditHours", 422, undefined, "creditsL");
      // An exact 0 says it; so does the tick. A save that does not say it, an older phone's, keeps a course without credit as it is.
      if (nought && !input.noCredit && input.creditsTenths !== 0 && !(input.noCredit === undefined && own && creditTenthsOf(own) === 0)) throw new RuleRefusal("academics.refuseNoCreditUnsaid", 422, undefined, "creditsL");

      const plan = input.marksPlan === undefined ? readMarksPlan(own?.marksPlan) : input.marksPlan;
      const text = planText(plan);
      const moved = own !== null && own.schemeId !== input.schemeId;
      const changes = [...rows.values()].filter((k) => planText(readMarksPlan(k.marksPlan)) !== text || (plan !== null && moved && k === own));
      const creditTurned = own !== null && (creditTenthsOf(own) === 0) !== nought;
      // A grade average is worked out from the credits and a result stands in its semester: neither moves under a published one.
      const figure = own === null ? null : own.semester !== input.semester ? "semester" : ((["creditsL", "creditsT", "creditsP"] as const).find((k) => own[k] !== input[k]) ?? (creditTenthsOf(own) !== tenths ? "creditsTenths" : null));
      // Another scheme has pass marks and grades of its own, so a published course stays under the one it was graded by.
      const stays = own !== null && (moved || figure !== null);
      const standing = await standingOf(tx, c.schoolId, [...new Set([...changes, ...(stays ? [own] : [])].map((k) => k.id))]);
      for (const k of changes) refusePlanChange(k.code, readMarksPlan(k.marksPlan), plan, standing.get(k.id)!);
      if (stays && standing.get(own.id)!.published) {
        if (moved || (MARKS_PLAN_OPEN && creditTurned)) throw new RuleRefusal("academics.refusePlanPublished", 409, { code: own.code }, moved ? "schemeId" : figure === "semester" ? "creditsL" : figure!);
        throw new RuleRefusal("academics.refuseCoursePublished", 409, { code: own.code }, figure!);
      }
      if (plan && (changes.length > 0 || own === null)) {
        const scheme = await tx.scheme.findUniqueOrThrow({ where: { id: input.schemeId }, select: { passingRules: true, gradingTable: true } });
        if (belowGrades(plan, scheme)) throw new RuleRefusal("academics.refusePlanBelowGrades", 422, { code: data.code }, "marksPlan");
      }

      const table = input.marksPlan === undefined ? {} : { marksPlan: text };
      const row = own ? await tx.course.update({ where: { id: own.id }, data: { ...data, ...table }, select: { id: true } }) : await tx.course.create({ data: { schoolId: c.schoolId, ...data, ...table }, select: { id: true } });
      // A line of the mapping for an outcome the course no longer has would count to nothing anybody can read.
      if (own) await tx.courseOutcomeMap.deleteMany({ where: { courseId: own.id, coCode: { notIn: codes } } });
      const copied = changes.filter((k) => k !== own);
      if (copied.length) await tx.course.updateMany({ where: { schoolId: c.schoolId, id: { in: copied.map((k) => k.id) } }, data: { marksPlan: text } });
      const said = changes.length > 0 || (own === null && plan !== null);
      return { row, meta: said ? { marksTable: plan ? { college: partsMax(partsGivenBy(plan, "COLLEGE")), examination: partsMax(partsGivenBy(plan, "EXAMINATION")) } : null, copiedTo: copied.map((k) => k.code) } : {} };
    }, SAVE_WAITS),
  );
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.course.save", targetType: "Course", targetId: done.row.id, meta: { code: data.code, ...done.meta, ...(input.creditsTenths === undefined || input.creditsTenths === null ? {} : { credits: input.creditsTenths / 10 }), ...(input.hours === undefined ? {} : { hoursPrescribed: input.hours }) } });
  return done.row;
}

/** A course's articulation matrix, replaced whole: the office, the department's HOD, or a faculty member teaching it. */
export async function saveCourseMapping(ctx: ActiveContext, courseId: string, input: z.infer<typeof courseMappingSaveSchema>): Promise<{ count: number }> {
  const c = await academicsCaller(ctx, ["ADMIN", "HOD", "FACULTY"]);
  const course = await db.course.findFirst({ where: { id: courseId, schoolId: c.schoolId }, select: { id: true, outcomes: true, scheme: { select: { programmeId: true, programme: { select: { departmentId: true } } } } } });
  if (!course) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (c.role === "HOD" && !(await headsDepartment(c, course.scheme.programme.departmentId))) throw new AccessError("academics.refuseOtherDepartment");
  if (c.role === "FACULTY" && !(await db.courseOffering.findFirst({ where: { courseId, facultyMembershipId: c.membershipId }, select: { id: true } }))) throw new AccessError("academics.refuseNotYours");
  const cos = new Set(readOutcomes(course.outcomes).map((o) => o.code));
  const pos = new Set((await db.programmeOutcome.findMany({ where: { programmeId: course.scheme.programmeId }, select: { code: true } })).map((p) => p.code));
  for (const r of input.rows) if (!cos.has(r.coCode) || !pos.has(r.poCode)) throw new RuleRefusal("academics.refuseUnknownOutcome", 422, { code: !cos.has(r.coCode) ? r.coCode : r.poCode }, "rows");
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.courseOutcomeMap.deleteMany({ where: { courseId } });
    if (input.rows.length) await tx.courseOutcomeMap.createMany({ data: input.rows.map((r) => ({ schoolId: c.schoolId, courseId, coCode: r.coCode, poCode: r.poCode, level: r.level })), skipDuplicates: true });
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.mapping.save", targetType: "Course", targetId: courseId, meta: { rows: input.rows.length } });
  return { count: input.rows.length };
}

export async function saveTerm(ctx: ActiveContext, input: z.infer<typeof termSaveSchema>): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  if (input.startsOn > input.endsOn) throw new RuleRefusal("academics.refuseTermDates", 422, undefined, "endsOn");
  if (input.registrationOpensOn > input.registrationClosesOn || input.registrationClosesOn > input.endsOn) throw new RuleRefusal("academics.refuseWindowDates", 422, undefined, "registrationClosesOn");
  // A day falls in one term at most, as a school's terms are kept (every read of "this term" depends on it).
  const overlap = await db.academicTerm.findFirst({ where: { schoolId: c.schoolId, startsOn: { lte: input.endsOn }, endsOn: { gte: input.startsOn }, ...(input.id ? { NOT: { id: input.id } } : {}) }, select: { name: true } });
  if (overlap) throw new RuleRefusal("academics.refuseTermOverlap", 409, { name: overlap.name }, "startsOn");
  const data = { name: input.name, academicYear: input.academicYear.replace("-", "–"), startsOn: input.startsOn, endsOn: input.endsOn, registrationOpensOn: input.registrationOpensOn, registrationClosesOn: input.registrationClosesOn, ...(input.withdrawBy === undefined ? {} : { withdrawBy: input.withdrawBy }) };
  // Read as it will stand: a window moved past the day that is kept is refused too, also from a caller that never heard of the day.
  const standing = input.id && input.withdrawBy === undefined ? (await db.academicTerm.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: { withdrawBy: true } }))?.withdrawBy : null;
  const withdrawBy = input.withdrawBy ?? standing ?? null;
  if (withdrawBy && (withdrawBy < input.registrationClosesOn || withdrawBy > input.endsOn)) throw new RuleRefusal("academics.refuseWithdrawDate", 422, undefined, "withdrawBy");
  const row = await refuseTaken(async () => {
    if (input.id) {
      const found = await db.academicTerm.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: { id: true } });
      if (!found) throw new AccessError("access.entryNotFound", "NOT_FOUND");
      return db.academicTerm.update({ where: { id: input.id }, data, select: { id: true } });
    }
    return db.academicTerm.create({ data: { schoolId: c.schoolId, ...data }, select: { id: true } });
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.term.save", targetType: "AcademicTerm", targetId: row.id, meta: { ...data } });
  return row;
}

export async function saveRoom(ctx: ActiveContext, input: z.infer<typeof roomSaveSchema>): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const facts = roomFacts(input);
  if (facts.departmentId && !(await db.department.findFirst({ where: { id: facts.departmentId, schoolId: c.schoolId }, select: { id: true } }))) throw new RuleRefusal("academics.refuseUnknownDepartment", 422, undefined, "departmentId");
  const data = { name: input.name, capacity: input.capacity, kind: input.kind, ...facts };
  // TA-481: a rename carries what the stores keep under the old name (any room, the stores module on or off),
  // in the same transaction as the room and its audit row; a new name already holding stock or assets is refused.
  const { room, dropped } = await refuseTaken(() =>
    db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      let row: { id: string };
      let carried = { stockMoved: 0, assetsMoved: 0 };
      const photo = input.photoFileId;
      let was: string | null = null;
      if (input.id) {
        await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${input.id} AND "schoolId" = ${c.schoolId} FOR UPDATE`;
        const found = await tx.room.findFirst({ where: { id: input.id, schoolId: c.schoolId } });
        if (!found) throw new AccessError("access.entryNotFound", "NOT_FOUND");
        was = found.photoFileId;
        // Somebody else's save is not written over by an older page; the same save pressed twice finds its own answer there.
        const stands = Object.entries({ ...data, ...(photo === undefined ? {} : { photoFileId: photo }) }).every(([k, v]) => found[k as keyof typeof found] === v);
        if (stands) return { room: { id: found.id }, dropped: null };
        if (input.version !== undefined && input.version !== roomVersion(found)) throw new RuleRefusal("academics.refuseRoomChanged", 409);
        const photoFileId = photo && photo !== was ? await takeRoomPhoto(tx, c, photo, input.name) : photo;
        row = await tx.room.update({ where: { id: input.id }, data: { ...data, photoFileId }, select: { id: true } });
        carried = await carryPlace(tx, { schoolId: c.schoolId, from: found.name, to: input.name, byUserId: c.userId });
      } else {
        row = await tx.room.create({ data: { schoolId: c.schoolId, ...data, photoFileId: photo ? await takeRoomPhoto(tx, c, photo, input.name) : null }, select: { id: true } });
      }
      const gone = photo !== undefined && photo !== was ? await dropRoomPhoto(tx, c.schoolId, was) : null;
      await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.room.save", targetType: "Room", targetId: row.id, meta: { ...data, ...(photo !== undefined && photo !== was ? { photo: photo ? "new" : "removed" } : {}), ...carried } }, tx);
      return { room: row, dropped: gone };
    }),
  );
  if (dropped) await deleteStoredFile(dropped).catch(() => {});
  return room;
}

/** What the councils ask of a room, of those the save names: a caller that knows none of them leaves them as they stand. */
function roomFacts(input: z.infer<typeof roomSaveSchema>) {
  return {
    ...(input.areaSqm !== undefined ? { areaSqm: input.areaSqm === null ? null : Math.round(input.areaSqm * 100) / 100 } : {}),
    ...(input.building !== undefined ? { building: input.building || null } : {}),
    ...(input.floor !== undefined ? { floor: input.floor || null } : {}),
    ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
    ...(input.projector !== undefined ? { projector: input.projector } : {}),
  };
}

type RoomRow = Prisma.RoomGetPayload<object>;
/** The room as a person read it, sent back with their save (as versionOf does for an activity). */
export const roomVersion = (r: RoomRow): string => createHash("sha256").update(JSON.stringify([r.name, r.capacity, r.kind, r.areaSqm, r.building, r.floor, r.departmentId, r.projector, r.photoFileId])).digest("hex").slice(0, 24);

/** The caller's own fresh upload, kept as the room's photograph; only a picture is one. */
async function takeRoomPhoto(tx: Tx, c: Caller, fileId: string, name: string): Promise<string> {
  const ticket = await tx.uploadTicket.findFirst({ where: { fileId, userId: c.userId }, select: { mime: true } });
  if (ticket && !ticket.mime.startsWith("image/")) throw new RuleRefusal("academics.refuseRoomPhoto", 422, undefined, "photoFileId");
  return takeOwnUpload(c, fileId, { purpose: "ROOM", title: name }, tx);
}
/** A photograph that no room shows any longer: its row goes here, and the caller deletes the file once that is written. */
export const dropRoomPhoto = async (tx: Tx, schoolId: string, fileId: string | null): Promise<string | null> => (fileId && (await tx.iqacFile.deleteMany({ where: { schoolId, fileId, purpose: "ROOM" } })).count > 0 ? fileId : null);

/** A division: a Class of the college's and the Division naming its programme and year, in one transaction. */
export async function createDivision(ctx: ActiveContext, input: z.infer<typeof divisionSaveSchema>): Promise<{ id: string; classId: string }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const p = await db.programme.findFirst({ where: { id: input.programmeId, schoolId: c.schoolId, archivedAt: null }, select: { id: true, code: true, durationYears: true } });
  if (!p) throw new RuleRefusal("academics.refuseUnknownProgramme", 422, undefined, "programmeId");
  if (input.yearOfStudy > p.durationYears) throw new RuleRefusal("academics.refuseYearOfStudy", 422, undefined, "yearOfStudy");
  const academicYear = input.academicYear.replace("-", "–");
  const made = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const klass = await tx.class.create({ data: { schoolId: c.schoolId, name: input.name, gradeLevel: String(input.yearOfStudy), section: null, subject: p.code, joinCode: classCode() }, select: { id: true } });
    const d = await tx.division.create({ data: { schoolId: c.schoolId, classId: klass.id, programmeId: p.id, yearOfStudy: input.yearOfStudy, academicYear }, select: { id: true } });
    return { id: d.id, classId: klass.id };
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.division.create", targetType: "Division", targetId: made.id, meta: { name: input.name, programme: p.code, yearOfStudy: input.yearOfStudy } });
  return made;
}

/* -------------------------------------------------------------- structure */

/** The structure as the API gives it: a grade letter the UGC's table does not have goes in `grades` alone, since a phone built before such letters refuses the whole answer over one; a level, an exit's award and a kind of room that such a phone does not know likewise. */
export function structureForPhones(s: AcademicsStructure): AcademicsStructure {
  return { ...s, rooms: s.rooms.map((r) => ({ ...r, kind: ROOM_KIND_FOR_OLD_PHONES[r.kind], kindNow: r.kind })), programmes: s.programmes.map((p) => ({ ...p, level: LEVEL_FOR_OLD_PHONES[p.level], levelNow: p.level, ...exitsForPhones(p.exitPoints) })), schemes: s.schemes.map((x) => ({ ...x, gradingTable: x.gradingTable.filter((g) => (GRADE_LETTERS as readonly string[]).includes(g.grade)), grades: x.gradingTable })) };
}

const seatsShown = (s: ApprovedSeats) => ({ intake: s.seats, seatsFrom: s.from });

/** The whole structure in one read: the office writes it; the head, an HOD and faculty read it. */
export async function academicsStructure(ctx: ActiveContext): Promise<AcademicsStructure> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL", "HOD", "FACULTY"]);
  const today = todayKey(c.timeZone);
  const running = { programme: { archivedAt: null } } as const;
  const [settings, departments, programmes, pos, schemes, courses, maps, terms, rooms, divisions, periods, staff, seats, seatsIn, closed] = await Promise.all([
    academicsSettings(c.schoolId),
    db.department.findMany({ where: { schoolId: c.schoolId }, orderBy: { code: "asc" } }),
    db.programme.findMany({ where: { schoolId: c.schoolId, archivedAt: null }, orderBy: { code: "asc" } }),
    db.programmeOutcome.findMany({ where: { schoolId: c.schoolId }, orderBy: { code: "asc" } }),
    db.scheme.findMany({ where: { schoolId: c.schoolId, ...running }, orderBy: [{ effectiveYear: "desc" }, { name: "asc" }] }),
    db.course.findMany({ where: { schoolId: c.schoolId, scheme: running }, orderBy: [{ semester: "asc" }, { code: "asc" }] }),
    db.courseOutcomeMap.findMany({ where: { schoolId: c.schoolId } }),
    db.academicTerm.findMany({ where: { schoolId: c.schoolId }, orderBy: { startsOn: "desc" } }),
    db.room.findMany({ where: { schoolId: c.schoolId }, orderBy: { name: "asc" } }),
    db.division.findMany({ where: { schoolId: c.schoolId, ...running }, select: { id: true, classId: true, programmeId: true, yearOfStudy: true, academicYear: true, class: { select: { name: true, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } } } } }),
    db.timetablePeriod.findMany({ where: { schoolId: c.schoolId, archivedAt: null, kind: "LESSON" }, orderBy: [{ position: "asc" }, { startMinute: "asc" }] }),
    teachingStaff(c.schoolId),
    db.studentProgramme.groupBy({ by: ["programmeId"], where: { schoolId: c.schoolId, ...SEATED_NOW }, _count: { _all: true } }),
    approvedSeats(c.schoolId),
    db.programme.findMany({ where: { schoolId: c.schoolId, archivedAt: { not: null } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, archivedAt: true } }),
  ]);
  const session = academicYearOn(today);
  const hodNames = await namesOf(departments.map((d) => d.hodMembershipId));
  const seatsBy = new Map(seats.map((s) => [s.programmeId, s._count._all]));
  const mapBy = new Map<string, { coCode: string; poCode: string; level: number }[]>();
  for (const m of maps) (mapBy.get(m.courseId) ?? mapBy.set(m.courseId, []).get(m.courseId)!).push({ coCode: m.coCode, poCode: m.poCode, level: m.level });
  return {
    settings,
    departments: departments.map((d) => ({
      id: d.id,
      code: d.code,
      name: d.name,
      hodMembershipId: d.hodMembershipId,
      hodName: d.hodMembershipId ? (hodNames.get(d.hodMembershipId) ?? null) : null,
      condoneFloorPercent: d.condoneFloorPercent,
      faculty: staff.filter((s) => s.departmentId === d.id).length,
      students: programmes.filter((p) => p.departmentId === d.id).reduce((n, p) => n + (seatsBy.get(p.id) ?? 0), 0),
    })),
    // The seats that hold in the running session, or those a course first taught later begins with, which may be a letter's: never sent back to saveProgramme as the number typed.
    programmes: programmes.map((p) => ({ id: p.id, departmentId: p.departmentId, code: p.code, name: p.name, level: p.level as "UG", durationYears: p.durationYears, ...factsOf(p), ...seatsShown(seatsIn(p, Math.max(session, p.startYear ?? session))), regulator: p.regulator as "UGC", attendanceThreshold: p.attendanceThreshold, exitPoints: readExitPoints(p.exitPoints), stream: (STREAMS as readonly string[]).includes(p.stream ?? "") ? (p.stream as StreamCode) : null, ...(MARKS_PLAN_OPEN ? { maxYears: p.maxYears } : {}) })),
    programmeOutcomes: pos.map((o) => ({ programmeId: o.programmeId, code: o.code, text: o.text })),
    schemes: schemes.map((s) => ({ id: s.id, programmeId: s.programmeId, name: s.name, effectiveYear: s.effectiveYear, gradingTable: readGradingTable(s.gradingTable), passingRules: readPassingRules(s.passingRules) })),
    courses: courses.map((k) => ({ id: k.id, schemeId: k.schemeId, code: k.code, name: k.name, semester: k.semester, creditsL: k.creditsL, creditsT: k.creditsT, creditsP: k.creditsP, ...creditsForPhones(creditTenthsOf(k)), creditsTenths: k.creditsTenths, hours: readPrescribedHours(k.hoursJson), creditHead: k.creditHead, neededCourseId: k.neededCourseId, kind: k.kind as "CORE", outcomes: readOutcomes(k.outcomes), mapping: mapBy.get(k.id) ?? [], ...(MARKS_PLAN_OPEN ? { marksPlan: readMarksPlan(k.marksPlan), noCredit: creditTenthsOf(k) === 0 } : {}) })),
    terms: terms.map((t) => termView(t, today)),
    rooms: rooms.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity, kind: r.kind as RoomKind, version: roomVersion(r) })),
    divisions: divisions.map((d) => ({ id: d.id, classId: d.classId, programmeId: d.programmeId, name: d.class.name, yearOfStudy: d.yearOfStudy, academicYear: d.academicYear, students: d.class._count.enrollments })).sort((a, b) => a.name.localeCompare(b.name)),
    periods: periods.map((p) => ({ id: p.id, name: p.name, startMinute: p.startMinute, endMinute: p.endMinute })),
    faculty: staff,
    ...(closed.length ? { closedProgrammes: closed.map((p) => ({ id: p.id, code: p.code, name: p.name, closedOn: dateKeyInZone(p.archivedAt!, c.timeZone) })) } : {}),
    canEdit: c.role === "ADMIN",
  };
}

/* ------------------------------------------------------------------ seats */

/** Seats whose way of entry is not said. Somebody whose admission was cancelled was never counted, so nobody is asked about them. */
const ENTRY_NOT_SAID = { entryKind: null, NOT: { student: { programmeEnrolments: { some: { status: "CANCELLED" }, none: { status: { not: "CANCELLED" } } } } } } satisfies Prisma.StudentProgrammeWhereInput;

/** So many students a list of seats holds: a larger college chooses a programme, and is told how many are left out. */
export const SEATS_LISTED = 3000;

/** Every word of a search is in the name, the student's code or the university's number; a % or _ typed is itself. */
const wordsOf = (q: string | undefined) => (q ?? "").split(/\s+/).filter(Boolean).map((w) => ({ contains: w.replace(/[\\%_]/g, (x) => `\\${x}`), mode: "insensitive" as const }));

/**
 * Students and their seats; who has no seat yet, and of how many the way of entry is not said. The office writes; the
 * head and an HOD read. With `page`, SEATS_PAGE of those the search, the programme and the division leave.
 */
export async function listSeats(ctx: ActiveContext, query: z.infer<typeof seatsQuerySchema>): Promise<z.infer<typeof seatsSchema>> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL", "HOD"]);
  const depts = c.role === "HOD" ? (await hodDepartments(c)).map((d) => d.id) : null;
  const reach: Prisma.StudentProgrammeWhereInput = { schoolId: c.schoolId, ...(query.programmeId ? { programmeId: query.programmeId } : {}), ...(depts ? { programme: { departmentId: { in: depts } } } : {}) };
  const toFill = query.entry === "NOT_SAID";
  const entryNotSaid = await db.studentProgramme.count({ where: { ...reach, ...ENTRY_NOT_SAID } });
  // The list gets shorter as it is filled in: a page past its end is read as the last one.
  const pageOf = (count: number, size: number) => Math.min(query.page ?? 1, Math.max(1, Math.ceil(count / size)));
  const words = wordsOf(query.q);
  const named = (w: (typeof words)[number]): Prisma.MembershipWhereInput[] => [{ studentCode: w }, { user: { name: w } }, { user: { preferredName: w } }];
  const one = query.studentMembershipId;
  const here: Prisma.StudentProgrammeWhereInput = { ...reach, student: { status: "ACTIVE", leftAt: null }, ...(one ? { studentMembershipId: one } : {}), ...(query.divisionId ? { divisionId: query.divisionId } : {}), ...(words.length ? { AND: words.map((w) => ({ OR: [{ prn: w }, ...named(w).map((student) => ({ student }))] })) } : {}) };
  const noSeat: Prisma.MembershipWhereInput = { schoolId: c.schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null, academicSeat: null, ...(one ? { id: one } : {}), ...(words.length ? { AND: words.map((w) => ({ OR: named(w) })) } : {}) };
  // A division is read whole and cut in the order of its roll numbers, which stand on the class and not on the seat; a longer list is cut by name.
  const paged = !toFill && query.page !== undefined;
  const byName = paged && !query.divisionId;
  const found = byName ? await db.studentProgramme.count({ where: here }) : 0;
  const at = pageOf(found, SEATS_PAGE);
  const [seats, students] = await Promise.all([
    db.studentProgramme.findMany({
      // Whoever has left has no seat to change; the list to fill in keeps them, as their batch still counts them.
      where: toFill ? { ...reach, ...ENTRY_NOT_SAID } : here,
      ...(toFill ? { orderBy: [{ programme: { code: "asc" } }, { entryYear: "desc" }, { student: { user: { name: "asc" } } }, { id: "asc" }], skip: (pageOf(entryNotSaid, ENTRY_LIST_PAGE) - 1) * ENTRY_LIST_PAGE } : { orderBy: [{ programme: { code: "asc" } }, { student: { user: { name: "asc" } } }, { id: "asc" }] }),
      select: { studentMembershipId: true, programmeId: true, schemeId: true, entryYear: true, yearOfStudy: true, semester: true, divisionId: true, prn: true, status: true, entryKind: true, entryYearOfStudy: true, programme: { select: { code: true } }, student: { select: { studentCode: true, user: USER, enrollments: { where: { status: "ACTIVE", class: { division: { isNot: null } } }, select: { rollNumber: true, class: { select: { name: true, division: { select: { id: true } } } } } } } } },
      ...(byName ? { skip: (at - 1) * SEATS_PAGE, take: SEATS_PAGE } : { take: toFill ? ENTRY_LIST_PAGE : SEATS_LISTED }),
    }),
    c.role === "ADMIN" ? db.membership.findMany({ where: noSeat, select: { id: true, studentCode: true, user: USER }, take: SEATS_LISTED, orderBy: [{ user: { name: "asc" } }, { id: "asc" }] }) : Promise.resolve([]),
  ]);
  // Counted only where a list came back full.
  const [seatsTotal, unseatedTotal] = await Promise.all([
    !toFill && !byName && seats.length === SEATS_LISTED ? db.studentProgramme.count({ where: here }) : null,
    students.length === SEATS_LISTED ? db.membership.count({ where: noSeat }) : null,
  ]);
  const rows = seats.map((s) => {
    const e = s.student.enrollments.find((x) => x.class.division?.id === s.divisionId) ?? null;
    return { studentMembershipId: s.studentMembershipId, name: nameOf(s.student.user), studentCode: s.student.studentCode, programmeId: s.programmeId, programmeCode: s.programme.code, schemeId: s.schemeId, entryYear: s.entryYear, yearOfStudy: s.yearOfStudy, semester: s.semester, divisionId: s.divisionId, divisionName: e?.class.name ?? null, rollNumber: e?.rollNumber ?? null, prn: s.prn, status: s.status as "ACTIVE", entryKind: s.entryKind, entryYearOfStudy: s.entryYearOfStudy };
  });
  if (!toFill && !byName) rows.sort((a, b) => a.programmeCode.localeCompare(b.programmeCode) || (a.rollNumber ?? 9999) - (b.rollNumber ?? 9999) || a.name.localeCompare(b.name));
  const inDivision = paged && !byName;
  const page = byName ? at : pageOf(rows.length, SEATS_PAGE);
  const listed = inDivision ? rows.slice((page - 1) * SEATS_PAGE, page * SEATS_PAGE) : rows;
  const total = byName ? found : (seatsTotal ?? rows.length);
  return {
    // The lists cut by name keep the order their pages were cut in.
    seats: listed,
    ...(paged ? { page } : {}),
    unseated: students.map((m) => ({ studentMembershipId: m.id, name: nameOf(m.user), studentCode: m.studentCode })),
    entryNotSaid,
    ...(total > listed.length && !toFill ? { seatsTotal: total } : {}),
    ...(unseatedTotal !== null && unseatedTotal > students.length ? { unseatedTotal } : {}),
  };
}

type EntryAnswer = { entryKind?: string | null; entryYearOfStudy?: number | null };

/**
 * The way of entry and the year of study joined, as they are to be written. An answer the caller leaves out stays as it
 * stands, and with both left out (an older phone) neither is looked at. A way that leads into one year alone gives the
 * year by itself, so a diploma holder is never kept as having joined in the first.
 */
function entryAnswer(said: EntryAnswer, held: { entryKind: string | null; entryYearOfStudy: number | null } | null, durationYears: number): EntryAnswer {
  if (said.entryKind === undefined && said.entryYearOfStudy === undefined) return {};
  const entryKind = said.entryKind === undefined ? (held?.entryKind ?? null) : said.entryKind;
  const only = entryKind ? (ENTRY_KIND_YEAR as Record<string, number | undefined>)[entryKind] : undefined;
  if (only && said.entryYearOfStudy && said.entryYearOfStudy !== only) throw new RuleRefusal("academics.refuseEntryYearOfKind", 422, { year: only }, "entryYearOfStudy");
  const entryYearOfStudy = only ?? (said.entryYearOfStudy === undefined ? (held?.entryYearOfStudy ?? null) : said.entryYearOfStudy);
  if (entryYearOfStudy !== null && entryYearOfStudy > durationYears) throw new RuleRefusal("academics.refuseEntryYear", 422, { year: entryYearOfStudy, years: durationYears }, "entryYearOfStudy");
  return { entryKind, entryYearOfStudy };
}

/**
 * A later admission to another course, sent with the way into the course before: the form sends back what stands there. A
 * diploma entrant who goes on to the master's would otherwise pass out of it a year early, so it is asked for afresh.
 */
const intoAnotherCourse = (input: z.infer<typeof seatSaveSchema>, held: { programmeId: string; entryYear: number; entryKind: string | null; entryYearOfStudy: number | null } | null): boolean =>
  held !== null && held.programmeId !== input.programmeId && input.entryYear > held.entryYear && (held.entryYearOfStudy ?? 1) > 1 && (input.entryKind === undefined || input.entryKind === held.entryKind);

/**
 * One way of entry for several students of the list of those who have none on record. It fills in what is not said; an
 * answer that stands, also one given by somebody else a moment ago, is left and counted as kept.
 */
export async function saveSeatEntries(ctx: ActiveContext, input: z.infer<typeof seatEntriesSaveSchema>): Promise<z.infer<typeof seatEntriesSavedSchema>> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const ids = [...new Set(input.studentMembershipIds)];
  const seats = await db.studentProgramme.findMany({ where: { schoolId: c.schoolId, studentMembershipId: { in: ids } }, select: { programme: { select: { code: true, durationYears: true } } } });
  // Another college's student, and an id of nobody's, are the same answer.
  if (seats.length !== ids.length) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  const { entryKind, entryYearOfStudy } = entryAnswer({ entryKind: input.entryKind, entryYearOfStudy: input.entryYearOfStudy ?? null }, null, Math.min(...seats.map((s) => s.programme.durationYears)));
  // A year left at "not said" says nothing of it: one that stands beside a way not said is kept.
  const data = { entryKind, ...(entryYearOfStudy ? { entryYearOfStudy } : {}) };
  const filled = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const rows = await tx.studentProgramme.updateManyAndReturn({ where: { schoolId: c.schoolId, studentMembershipId: { in: ids }, entryKind: null }, data, select: { studentMembershipId: true } });
    for (const r of rows) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.seat.entry", targetType: "Membership", targetId: r.studentMembershipId, meta: data }, tx);
    return rows.length;
  });
  return { saved: filled, kept: ids.length - filled };
}

/**
 * A student's seat in a programme, set by the office: the programme and the
 * scheme they study under, the year and semester, the division (an
 * enrolment in its class, with the roll number on it) and the PRN.
 * Moving division ends the old class's enrolment and opens the new one, and takes the courses of an unfinished
 * term along (the owner, 22 December 2026: "Yes, count it"): the registrations and the test marks through
 * `carryRegistrations`, the attendance by being read over both classes (attendanceRows). What could not go is in
 * the answer, for the office to settle; saving the seat again takes along what has become possible since.
 */
export async function saveSeat(ctx: ActiveContext, input: z.infer<typeof seatSaveSchema>): Promise<SeatSaved> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const student = await db.membership.findFirst({ where: { id: input.studentMembershipId, schoolId: c.schoolId, role: "STUDENT", status: "ACTIVE" }, select: { id: true } });
  if (!student) throw new RuleRefusal("academics.refuseNotStudent", 422, undefined, "studentMembershipId");
  const scheme = await db.scheme.findFirst({ where: { id: input.schemeId, schoolId: c.schoolId, programmeId: input.programmeId, programme: { archivedAt: null } }, select: { id: true, programme: { select: { durationYears: true, months: true } } } });
  if (!scheme) throw new RuleRefusal("academics.refuseUnknownScheme", 422, undefined, "schemeId");
  if (input.yearOfStudy > scheme.programme.durationYears) throw new RuleRefusal("academics.refuseYearOfStudy", 422, undefined, "yearOfStudy");
  // A course of six months has one semester, though a year of it is begun.
  const last = lastSemester(scheme.programme);
  if (input.semester > last) throw new RuleRefusal(last === 1 ? "academics.refuseSemesterOne" : "academics.refuseSemester", 422, { last }, "semester");
  const division = input.divisionId ? await db.division.findFirst({ where: { id: input.divisionId, schoolId: c.schoolId, programmeId: input.programmeId }, select: { id: true, classId: true } }) : null;
  if (input.divisionId && !division) throw new RuleRefusal("academics.refuseUnknownDivision", 422, undefined, "divisionId");
  if (division && input.rollNumber !== null) {
    const clash = await db.enrollment.findFirst({ where: { classId: division.classId, rollNumber: input.rollNumber, status: "ACTIVE", NOT: { studentMembershipId: input.studentMembershipId } }, select: { id: true } });
    if (clash) throw new RuleRefusal("academics.refuseRollTaken", 409, { roll: input.rollNumber }, "rollNumber");
  }
  const before = await db.studentProgramme.findUnique({ where: { studentMembershipId: input.studentMembershipId }, select: { divisionId: true, prn: true, programmeId: true, entryYear: true, entryKind: true, entryYearOfStudy: true } });
  const entry = entryAnswer(intoAnotherCourse(input, before) ? { entryKind: null, entryYearOfStudy: null } : input, before, scheme.programme.durationYears);
  const oldDivision = before?.divisionId && before.divisionId !== input.divisionId ? await db.division.findUnique({ where: { id: before.divisionId }, select: { classId: true } }) : null;
  // The seat's PRN copies the record's when the form names none, and stays as it is where the record holds none (a student
  // who predates admissions), so an empty field never erases the office's PRN.
  const recordPrn = input.prn ? null : ((await db.pupilRecord.findFirst({ where: { schoolId: c.schoolId, studentMembershipId: input.studentMembershipId }, select: { prn: true } }))?.prn ?? null);
  const data = { programmeId: input.programmeId, schemeId: input.schemeId, entryYear: input.entryYear, yearOfStudy: input.yearOfStudy, semester: input.semester, divisionId: input.divisionId, prn: input.prn || recordPrn || (before?.prn ?? null), status: "ACTIVE", ...entry };
  let reopened = false;
  const [{ lockNumbers }, { registrationMoves }, { heldByAnother }, { keepGuides, tellGuideTaken }] = await Promise.all([import("./student-numbers"), import("./university-registration"), import("./number-moves"), import("./academics-tracks")]);
  let guideTaken: Awaited<ReturnType<typeof keepGuides>> = [];
  const moved = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // Under the lock that everyone takes who writes a number or a registration with the university: of two students given one number at one moment, the second is refused.
    await lockNumbers(tx, c.schoolId);
    if (input.prn) {
      // Compared case-folded, as the university's result file is matched (TA-531): zzv2026001 is ZZV2026001's PRN.
      // The person's own earlier record gives its number up (number-moves.ts).
      if (await heldByAnother(tx, c, input.studentMembershipId, "prn", input.prn)) throw new RuleRefusal("academics.refusePrnTaken", 409, undefined, "prn");
    }
    reopened = await reopenEnrolment(tx, { schoolId: c.schoolId, studentMembershipId: input.studentMembershipId, programmeId: input.programmeId });
    const seated = await tx.studentProgramme.findUnique({ where: { studentMembershipId: input.studentMembershipId }, select: { programme: { select: { id: true, code: true } } } });
    if (seated && seated.programme.id !== input.programmeId) await registrationMoves(tx, c, input.studentMembershipId, seated.programme, input.programmeId);
    await tx.studentProgramme.upsert({ where: { studentMembershipId: input.studentMembershipId }, create: { schoolId: c.schoolId, studentMembershipId: input.studentMembershipId, ...data }, update: data });
    // Back in the programme of an earlier research year, the student takes a place of its guide again, where there is one.
    guideTaken = seated && seated.programme.id !== input.programmeId ? await keepGuides(tx, c.schoolId, input.studentMembershipId, c.userId) : [];
    // ONE PRN (the integration builder, 4 Oct 2026): the office's record (PupilRecord.prn, written at admission) is
    // the truth; the seat's prn is its copy, written in the same transaction, and data:audit's college-prn check
    // holds the two equal. A student who predates admissions has no record yet, and the seat alone carries it.
    if (input.prn) await tx.pupilRecord.updateMany({ where: { schoolId: c.schoolId, studentMembershipId: input.studentMembershipId }, data: { prn: input.prn } });
    if (oldDivision) await tx.enrollment.updateMany({ where: { classId: oldDivision.classId, studentMembershipId: input.studentMembershipId, status: "ACTIVE" }, data: { status: "REMOVED", removedAt: new Date() } });
    if (division) {
      await tx.enrollment.upsert({
        where: { classId_studentMembershipId: { classId: division.classId, studentMembershipId: input.studentMembershipId } },
        create: { schoolId: c.schoolId, classId: division.classId, studentMembershipId: input.studentMembershipId, rollNumber: input.rollNumber },
        update: { status: "ACTIVE", removedAt: null, rollNumber: input.rollNumber },
      });
    }
    // Membership.gradeLevel is the live class's grade, written by one helper from every path that moves an enrolment (LIFECYCLE-5).
    if (division || oldDivision) await syncGradeLevel(tx, [input.studentMembershipId]);
    return carryRegistrations(tx, c, input.studentMembershipId, input.divisionId);
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.seat.save", targetType: "Membership", targetId: input.studentMembershipId, meta: { programmeId: input.programmeId, semester: input.semester, divisionId: input.divisionId, roll: input.rollNumber, ...entry, ...(reopened ? { enrolmentReopened: true } : {}), ...(moved.carried.length || moved.marksLeft.length ? { carried: moved.carried.map((r) => r.courseCode), left: moved.left.map((r) => r.courseCode), marksLeft: moved.marksLeft.map((r) => `${r.courseCode} ${r.test}`) } : {}) } });
  await tellGuideTaken(c.schoolId, input.studentMembershipId, guideTaken);
  // A course of a class he was never moved out of (a new year's division, a term still running) is told once, at the move.
  const told = Boolean(oldDivision) || moved.carried.length > 0 || moved.marksLeft.length > 0;
  return { changed: true, ...(told && moved.carried.length + moved.left.length + moved.marksLeft.length > 0 ? { registrations: moved } : {}) };
}

/* -------------------------------------------------------------- offerings */

const OFFERING_SELECT = {
  id: true,
  termId: true,
  courseId: true,
  divisionId: true,
  facultyMembershipId: true,
  lectureHours: true,
  tutorialHours: true,
  practicalHours: true,
  roomId: true,
  capacity: true,
  openToJson: true,
  course: { select: { code: true, name: true, kind: true, semester: true, creditsL: true, creditsT: true, creditsP: true, creditsTenths: true, scheme: { select: { programme: { select: { id: true, departmentId: true } } } } } },
  _count: { select: { registrations: { where: { status: "REGISTERED" } } } },
} as const;

type OfferingRow = { id: string; termId: string; courseId: string; divisionId: string | null; facultyMembershipId: string | null; lectureHours: number; tutorialHours: number; practicalHours: number; roomId: string | null; capacity: number | null; openToJson: string | null; course: { code: string; name: string; kind: string; semester: number; creditsL: number; creditsT: number; creditsP: number; creditsTenths: number | null; scheme: { programme: { id: string; departmentId: string } } }; _count: { registrations: number } };

/** The names of divisions, by Division id. */
export async function divisionNames(ids: readonly (string | null)[], tx: Pick<Tx, "division"> = db): Promise<Map<string, string>> {
  const clean = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!clean.length) return new Map();
  const rows = await tx.division.findMany({ where: { id: { in: clean } }, select: { id: true, class: { select: { name: true } } } });
  return new Map(rows.map((r) => [r.id, r.class.name]));
}

/** Who else an offering is open to; null: nobody, also where the text cannot be read. */
export function readOpenTo(raw: string | null): OfferingOpen | null {
  const read = offeringOpenSchema.safeParse(raw ? readJson<unknown>(raw, null) : null);
  return read.success ? read.data : null;
}
/** How many are registered on each offering from another programme than its course's own: the seats that `seats` limits. */
export async function fromOutside(client: Pick<Tx, "courseRegistration">, offerings: readonly { id: string; programmeId: string }[]): Promise<Map<string, number>> {
  if (!offerings.length) return new Map();
  const own = new Map(offerings.map((o) => [o.id, o.programmeId]));
  const rows = await client.courseRegistration.findMany({ where: { offeringId: { in: [...own.keys()] }, status: "REGISTERED" }, select: { offeringId: true, student: { select: { academicSeat: { select: { programmeId: true } } } } } });
  const out = new Map<string, number>();
  for (const r of rows) if (r.student.academicSeat?.programmeId !== own.get(r.offeringId)) out.set(r.offeringId, (out.get(r.offeringId) ?? 0) + 1);
  return out;
}

export async function offeringViews(rows: OfferingRow[]): Promise<Offering[]> {
  const [faculty, divisions, outside] = await Promise.all([namesOf(rows.map((r) => r.facultyMembershipId)), divisionNames(rows.map((r) => r.divisionId)), fromOutside(db as unknown as Tx, rows.filter((r) => r.openToJson).map((r) => ({ id: r.id, programmeId: r.course.scheme.programme.id })))]);
  return rows.map((o) => ({
    id: o.id,
    termId: o.termId,
    courseId: o.courseId,
    courseCode: o.course.code,
    courseName: o.course.name,
    kind: o.course.kind as "CORE",
    ...creditsForPhones(creditTenthsOf(o.course)),
    semester: o.course.semester,
    departmentId: o.course.scheme.programme.departmentId,
    divisionId: o.divisionId,
    divisionName: o.divisionId ? (divisions.get(o.divisionId) ?? null) : null,
    facultyMembershipId: o.facultyMembershipId,
    facultyName: o.facultyMembershipId ? (faculty.get(o.facultyMembershipId) ?? null) : null,
    lectureHours: o.lectureHours,
    tutorialHours: o.tutorialHours,
    practicalHours: o.practicalHours,
    roomId: o.roomId,
    capacity: o.capacity,
    registered: o._count.registrations,
    ...(o.openToJson ? { openTo: readOpenTo(o.openToJson), outside: outside.get(o.id) ?? 0 } : {}),
  }));
}

/** A college's running programmes as the councils' norms are looked up: one with no stream of its own is of the college's only one. `closedToo`: those closed since as well, for a year gone by. */
export async function normProgrammes(schoolId: string, closedToo = false) {
  const [streams, rows] = await Promise.all([streamsOf(schoolId), db.programme.findMany({ where: { schoolId, ...(closedToo ? {} : { archivedAt: null }) }, select: { id: true, code: true, name: true, archivedAt: true, departmentId: true, regulator: true, stream: true, level: true, durationYears: true, intake: true, startYear: true } })]);
  return rows.map((p) => ({ ...p, stream: p.stream ?? (streams.length === 1 ? streams[0]! : null) }));
}

/**
 * One teacher's share of a course's weekly hours (ACAD-15). An hour of the timetable with a teacher of its own counts one
 * for that teacher. The course's teacher has the hours typed for the course less those, kind by kind, but never fewer than
 * the timetable leaves them: a laboratory of two hours for two batches, one taken by a colleague, is two hours for each.
 */
function hoursTaken(o: { facultyMembershipId: string | null; lectureHours: number; tutorialHours: number; practicalHours: number; slots: { kind: string; facultyMembershipId: string | null }[] }, membershipId: string): number {
  const typed = { LECTURE: o.lectureHours, TUTORIAL: o.tutorialHours, LAB: o.practicalHours };
  return Object.entries(typed).reduce((n, [kind, hours]) => {
    const slots = o.slots.filter((s) => s.kind === kind);
    const given = slots.filter((s) => s.facultyMembershipId !== null && s.facultyMembershipId !== o.facultyMembershipId);
    if (o.facultyMembershipId !== membershipId) return n + given.filter((s) => s.facultyMembershipId === membershipId).length;
    return n + Math.min(hours, Math.max(hours - given.length, slots.length - given.length));
  }, 0);
}

/**
 * THE ONE READING OF A TEACHER'S WEEKLY HOURS (NBA-08): a term's hours against what the council asks of the rank, for the
 * office's list, the head's, the principal's, the teacher's own page and the phone. The council is that of the courses the
 * teacher teaches in the term, else of the department's programmes, else of the college's.
 */
export async function teacherLoads(schoolId: string, termId: string | null, settings: AcademicsSettings, teachers: readonly { membershipId: string; role: string; departmentId: string | null }[]): Promise<Map<string, TeacherLoad & { hours: number }>> {
  const ids = teachers.map((t) => t.membershipId);
  const [offerings, records, heads, programmes] = await Promise.all([
    termId ? db.courseOffering.findMany({ where: { schoolId, termId, OR: [{ facultyMembershipId: { in: ids } }, { slots: { some: { facultyMembershipId: { in: ids } } } }] }, select: { facultyMembershipId: true, lectureHours: true, tutorialHours: true, practicalHours: true, slots: { select: { kind: true, facultyMembershipId: true } }, course: { select: { scheme: { select: { programmeId: true } } } } } }) : Promise.resolve([]),
    db.facultyRecord.findMany({ where: { schoolId, membershipId: { in: ids } }, select: { membershipId: true, designation: true, loadRelief: true } }),
    db.department.findMany({ where: { schoolId, hodMembershipId: { in: ids } }, select: { id: true, hodMembershipId: true } }),
    normProgrammes(schoolId),
  ]);
  const record = new Map(records.map((r) => [r.membershipId, r]));
  const heading = (m: string) => heads.filter((h) => h.hodMembershipId === m).map((h) => h.id);
  return new Map(
    teachers.map((t) => {
      const mine = offerings.map((o) => ({ ...o, hours: hoursTaken(o, t.membershipId) })).filter((o) => o.facultyMembershipId === t.membershipId || o.hours > 0);
      const taught = new Set(mine.map((o) => o.course.scheme.programmeId));
      // The department they head before the one they were placed in: the list and the teacher's own page know the two in a different order.
      const headed = heading(t.membershipId);
      const of = [programmes.filter((p) => taught.has(p.id)), programmes.filter((p) => (headed.length ? headed.includes(p.departmentId) : p.departmentId === t.departmentId)), programmes].find((x) => x.length) ?? [];
      const r = record.get(t.membershipId);
      const hours = mine.reduce((n, o) => n + o.hours, 0);
      // A head of department has the two hours less without anybody ticking it.
      const asked = { council: hoursCouncilOf(of), designation: r?.designation ?? null, otherDuties: r?.loadRelief === true || t.role === "HOD" || headed.length > 0 };
      return [t.membershipId, { hours, ...loadState(hours, { min: settings.loadMinHours, max: settings.loadMaxHours }, asked) }];
    }),
  );
}

/** What AICTE asks for one course, with the seats of each year of study and the three years' admissions it was judged by (null: not all on record). */
export type AicteNeed = AicteTeachersNeeded & { field: AicteField; seats: number; seatsByYear: { year: number; seats: number }[]; lastThreeYears: { seats: number; admitted: number } | null };

/**
 * The teachers AICTE asks for each of its courses, on the approved seats of every year of study (NBA-07). A course with no
 * row in its table, or whose seats nobody has given, is left out and judged by its students as before. "The
 * last three years" are the three before this one: this year's admissions may still be going on. `session`: another year
 * than this one, for the working sheet of the approvals register, which reads its numbers here.
 */
export async function aicteTeachers(schoolId: string, programmes: Awaited<ReturnType<typeof normProgrammes>>, session?: number) {
  const courses = programmes.flatMap((p) => {
    const field = aicteFieldOf(p);
    const level = PROGRAMME_LEVELS.find((l) => l === p.level);
    return field && level && aicteTeacherNorm(field, level) ? [{ ...p, field, level }] : [];
  });
  const needs = new Map<string, AicteNeed>();
  if (!courses.length) return needs;
  const zone = await zoneOf(schoolId);
  const year = session ?? academicYearOn(todayKey(zone));
  const past = [year - 3, year - 2, year - 1];
  const [seatsIn, admissions] = await Promise.all([approvedSeats(schoolId), admissionsOf(schoolId, past, zone)]);
  for (const p of courses) {
    // A typed nought is no number for this year, and for an earlier one says that the course did not run then. A course first taught later asks nobody yet.
    const now = seatsIn(p, year);
    if (now.seats === 0 && now.from === "typed") continue;
    const seatsByYear = Array.from({ length: Math.max(1, p.durationYears) }, (_, i) => ({ year: year - i, seats: seatsIn(p, year - i).seats })).filter((y) => y.seats > 0 || y.year >= (p.startYear ?? y.year)).reverse();
    const seats = seatsByYear.reduce((n, y) => n + y.seats, 0);
    const three = past.map((y) => ({ seats: seatsIn(p, y).seats, admitted: admissions.filter((a) => a.programmeId === p.id && a.year === y).length }));
    // A year with nobody on record is a year not entered, never one of no admissions.
    const known = three.every((y) => y.admitted > 0 && y.seats > 0) ? three : null;
    const need = aicteTeachersNeeded({ field: p.field, level: p.level, seatsOfAllYears: seats, lastThreeYears: known });
    if (need) needs.set(p.id, { ...need, field: p.field, seats, seatsByYear, lastThreeYears: known && { seats: known.reduce((n, y) => n + y.seats, 0), admitted: known.reduce((n, y) => n + y.admitted, 0) } });
  }
  return needs;
}

/**
 * The teachers a department needs: what AICTE asks for each of its courses there, and for its courses of other councils
 * one to so many students, at the college's own number. Null where AICTE asks for none of them.
 */
export function departmentNeed(programmes: readonly { id: string }[], needs: ReadonlyMap<string, AicteNeed>, studentsIn: ReadonlyMap<string, number>, studentsPerFaculty: number): { asked: AicteNeed[]; others: number; needed: number } | null {
  const asked = programmes.flatMap((p) => needs.get(p.id) ?? []);
  if (!asked.length) return null;
  const others = Math.ceil(programmes.filter((p) => !needs.has(p.id)).reduce((n, p) => n + (studentsIn.get(p.id) ?? 0), 0) / studentsPerFaculty);
  return { asked, others, needed: asked.reduce((n, a) => n + a.teachers, 0) + others };
}

/** Each teaching member's weekly hours in a term against what is asked of them, and by department the teachers there against those needed. */
export async function loadAndRatios(schoolId: string, termId: string | null, settings: AcademicsSettings, department?: string | readonly string[] | null): Promise<Pick<z.infer<typeof offeringsSchema>, "load" | "ratios">> {
  const only = department ? [department].flat() : null;
  const [staff, departments, seated, programmes] = await Promise.all([
    teachingStaff(schoolId),
    db.department.findMany({ where: { schoolId, ...(only ? { id: { in: only } } : {}) }, select: { id: true, name: true, programmes: { select: { id: true } } } }),
    db.studentProgramme.groupBy({ by: ["programmeId"], where: { schoolId, ...SEATED_NOW }, _count: { _all: true } }),
    normProgrammes(schoolId),
  ]);
  const listed = staff.filter((s) => !only || (s.departmentId !== null && only.includes(s.departmentId)));
  const [loads, needs] = await Promise.all([teacherLoads(schoolId, termId, settings, listed), aicteTeachers(schoolId, programmes.filter((p) => !only || only.includes(p.departmentId)))]);
  const studentsIn = new Map(seated.map((s) => [s.programmeId, s._count._all]));
  const zone = needs.size ? await zoneOf(schoolId) : null;
  const there = zone ? await teachersThere(schoolId, academicYearOn(todayKey(zone)), zone) : null;
  const load = listed.map((s) => ({ membershipId: s.membershipId, name: s.name, departmentId: s.departmentId, ...loads.get(s.membershipId)! }));
  const ratios = departments.map((d) => {
    const students = d.programmes.reduce((n, p) => n + (studentsIn.get(p.id) ?? 0), 0);
    const faculty = staff.filter((s) => s.departmentId === d.id).length;
    const perFaculty = faculty === 0 ? null : Math.round((students / faculty) * 10) / 10;
    const row = { departmentId: d.id, name: d.name, students, faculty, perFaculty };
    const need = departmentNeed(d.programmes, needs, studentsIn, settings.studentsPerFaculty);
    if (!need) return { ...row, norm: settings.studentsPerFaculty, withinNorm: perFaculty !== null && perFaculty <= settings.studentsPerFaculty };
    const { asked, others, needed } = need;
    const { counted, visiting, visitingCounted, visitingPercent } = countAgainst(there!, there!.teachers.filter((p) => there!.departmentOf(p) === d.id), asked);
    const short = Math.max(0, needed - counted);
    const norms = new Set([...asked.map((a) => a.seatsPerTeacher), ...(others ? [settings.studentsPerFaculty] : [])]);
    const quarterFewer = asked.some((a) => a.quarterFewer) ? true : asked.some((a) => a.quarterFewer === null) ? null : false;
    return { ...row, faculty: counted, perFaculty: counted === 0 ? null : Math.round((students / counted) * 10) / 10, norm: norms.size === 1 ? [...norms][0]! : settings.studentsPerFaculty, withinNorm: short === 0, short, seats: asked.reduce((n, a) => n + a.seats, 0), needed, quarterFewer, ...(visiting ? { visiting: { all: visiting, counted: visitingCounted, percent: visitingPercent } } : {}) };
  });
  return { load, ratios };
}

export async function listOfferings(ctx: ActiveContext, query: { termId?: string; departmentId?: string }): Promise<z.infer<typeof offeringsSchema>> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL", "HOD", "FACULTY"]);
  const today = todayKey(c.timeZone);
  const term = query.termId ? await db.academicTerm.findFirst({ where: { id: query.termId, schoolId: c.schoolId } }) : await currentTerm(c.schoolId, today);
  const settings = await academicsSettings(c.schoolId);
  const departmentId = query.departmentId ?? null;
  const rows = term
    ? await db.courseOffering.findMany({ where: { schoolId: c.schoolId, termId: term.id, ...(departmentId ? { course: { scheme: { programme: { departmentId } } } } : {}) }, select: OFFERING_SELECT, orderBy: [{ course: { semester: "asc" } }, { course: { code: "asc" } }] })
    : [];
  const [{ load, ratios }, headed] = await Promise.all([loadAndRatios(c.schoolId, term?.id ?? null, settings, departmentId), hodDepartments(c)]);
  // The hours asked tell a rank, and the mark tells of other duties: the office's and the principal's to read, a head's for
  // the department they head, a teacher's for themselves. Anybody else's row is held to the college's own band, as it always was: "Within" and "Under" for
  // two colleagues of the same hours would tell the mark.
  const mayRead = (l: (typeof load)[number]) => c.role === "ADMIN" || c.role === "PRINCIPAL" || l.membershipId === c.membershipId || headed.some((d) => d.id === l.departmentId);
  const shown = load.map((l) => (mayRead(l) ? l : { membershipId: l.membershipId, name: l.name, departmentId: l.departmentId, hours: l.hours, state: loadState(l.hours, { min: settings.loadMinHours, max: settings.loadMaxHours }, { council: null, designation: null, otherDuties: false }).state }));
  return { termId: term?.id ?? null, offerings: await offeringViews(rows), load: shown, ratios, settings };
}

/**
 * An offering's hours stand on the timetable already when its teacher, room or division is changed, so each hour is asked
 * again what the timetable asked when it was put there. Only what the save changes is asked.
 */
async function refuseMovedClash(tx: Tx, schoolId: string, offering: { id: string; termId: string; kind: string; facultyMembershipId: string | null; roomId: string | null; divisionId: string | null }, changed: { teacher: boolean; room: boolean; division: boolean }): Promise<void> {
  if (!changed.teacher && !changed.room && !changed.division) return;
  const slots = await tx.offeringSlot.findMany({ where: { offeringId: offering.id }, select: { id: true, offeringId: true, weekday: true, periodId: true, kind: true, roomId: true, labBatchId: true, facultyMembershipId: true, labBatch: { select: { divisionId: true } } } });
  // A lab batch is a division's own: its hour cannot go to another division with the course.
  if (slots.some((s) => s.labBatch && s.labBatch.divisionId !== offering.divisionId)) throw new RuleRefusal("academics.refuseDivisionBatch", 409, undefined, "divisionId");
  if (slots.length) {
    const week = await readWeek(tx, schoolId, offering.termId, { hours: slots, offeringId: offering.id });
    // The course as it will be, with whoever is registered on it.
    week.courses.set(offering.id, { code: "", registered: new Set(), ...week.courses.get(offering.id), kind: offering.kind, divisionId: offering.divisionId, teacher: offering.facultyMembershipId, roomId: offering.roomId });
    for (const s of slots) {
      // The course's own other batches from its own hours: in another term than its present one the week does not have them.
      for (const o of [...(week.hours.get(slotKey(s)) ?? []).filter((x) => x.offeringId !== offering.id), ...slots.filter((x) => x.id !== s.id && slotKey(x) === slotKey(s))]) {
        const beside = o.offeringId === offering.id;
        const other = week.courses.get(o.offeringId)!;
        const vars = { course: other.code };
        const batch = { batch: week.batches.get(o.labBatchId ?? "")?.name ?? "" };
        // An hour with a teacher of its own does not change hands with the course.
        if (changed.teacher && !s.facultyMembershipId && offering.facultyMembershipId && teacherOfHour(week, o) === offering.facultyMembershipId) throw beside ? new RuleRefusal("academics.refuseTeacherOfBatch", 409, batch, "facultyMembershipId") : new RuleRefusal("academics.refuseTeacherBusy", 409, vars, "facultyMembershipId");
        if (changed.room && !s.roomId && offering.roomId && roomOfHour(week, o) === offering.roomId) throw beside ? new RuleRefusal("academics.refuseRoomOfBatch", 409, batch, "roomId") : new RuleRefusal("academics.refuseRoomBusy", 409, vars, "roomId");
        if (changed.division && !beside && offering.divisionId && other.divisionId === offering.divisionId && (offering.kind === "CORE" || other.kind === "CORE") && !(s.labBatchId !== null && o.labBatchId !== null && o.labBatchId !== s.labBatchId)) throw new RuleRefusal("academics.refuseDivisionBusy", 409, vars, "divisionId");
      }
    }
  }
  const whole = slots.some((s) => !s.labBatchId && !s.roomId);
  if (!whole || !offering.roomId || !(changed.room || changed.division)) return;
  const [room, registered, seated] = await Promise.all([
    tx.room.findUniqueOrThrow({ where: { id: offering.roomId }, select: { capacity: true } }),
    tx.courseRegistration.count({ where: { offeringId: offering.id, status: "REGISTERED" } }),
    offering.divisionId ? tx.enrollment.count({ where: { status: "ACTIVE", class: { division: { id: offering.divisionId } } } }) : 0,
  ]);
  const need = Math.max(registered, seated);
  if (need > room.capacity) throw new RuleRefusal("academics.refuseRoomTooSmall", 409, { capacity: room.capacity, need }, "roomId");
}

/**
 * A course passes to another teacher in mid-term (ACAD-04). Every lecture before the new one's first day is written with
 * whoever taught it, one of that day already marked too, and the day before is kept beside the course, for a past day whose
 * lectures are made late. Two changes from one day leave nobody a day in between, so nobody is written for it.
 */
async function handOver(tx: Tx, offering: { id: string; facultyMembershipId: string | null; teachersBeforeJson: string | null }, to: string | null, from: string, termStart: string): Promise<{ teachersBeforeJson?: string }> {
  const before = readTeachersBefore(offering.teachersBeforeJson);
  const last = before.at(-1);
  if (last && from <= last.until) throw new RuleRefusal("academics.refuseFirstDayTaught", 409, { date: isoToDisplayDate(last.until) }, "teacherFrom");
  // Nobody covers a lecture that is now their own.
  if (to) await tx.lecture.updateMany({ where: { offeringId: offering.id, dateKey: { gte: from }, substituteMembershipId: to, facultyMembershipId: null }, data: { substituteMembershipId: null } });
  if (!offering.facultyMembershipId) return {};
  await tx.lecture.updateMany({ where: { offeringId: offering.id, facultyMembershipId: null, OR: [{ dateKey: { lt: from } }, { dateKey: from, attendance: { some: {} } }] }, data: { facultyMembershipId: offering.facultyMembershipId } });
  const until = addDaysToKey(from, -1);
  if (until < termStart || until === last?.until) return {};
  return { teachersBeforeJson: writeJson([...before, { membershipId: offering.facultyMembershipId, until }]) };
}

/** An offering made or changed: the office's, or an HOD's within their own department. */
export async function saveOffering(ctx: ActiveContext, input: z.infer<typeof offeringSaveSchema>): Promise<Offering> {
  const c = await academicsCaller(ctx, ["ADMIN", "HOD"]);
  const [term, course] = await Promise.all([
    db.academicTerm.findFirst({ where: { id: input.termId, schoolId: c.schoolId }, select: { id: true, startsOn: true } }),
    db.course.findFirst({ where: { id: input.courseId, schoolId: c.schoolId, ...(input.id ? {} : { scheme: { programme: { archivedAt: null } } }) }, select: { id: true, kind: true, scheme: { select: { programmeId: true, programme: { select: { departmentId: true } } } } } }),
  ]);
  if (!term) throw new RuleRefusal("academics.refuseUnknownTerm", 422, undefined, "termId");
  if (!course) throw new RuleRefusal("academics.refuseUnknownCourse", 422, undefined, "courseId");
  if (c.role === "HOD" && !(await headsDepartment(c, course.scheme.programme.departmentId))) throw new AccessError("academics.refuseOtherDepartment");
  if (input.divisionId) {
    const d = await db.division.findFirst({ where: { id: input.divisionId, schoolId: c.schoolId, programmeId: course.scheme.programmeId }, select: { id: true } });
    if (!d) throw new RuleRefusal("academics.refuseUnknownDivision", 422, undefined, "divisionId");
  }
  if (input.openTo?.programmeIds.length) {
    const ids = [...new Set(input.openTo.programmeIds)];
    if ((await db.programme.count({ where: { id: { in: ids }, schoolId: c.schoolId } })) !== ids.length) throw new RuleRefusal("academics.refuseUnknownProgramme", 422, undefined, "openTo");
  }
  const today = todayKey(c.timeZone);
  const from = input.teacherFrom ?? today;
  if (!isDateKey(from) || from > today) throw new RuleRefusal("academics.refuseFirstDayLater", 422, undefined, "teacherFrom");
  if (input.roomId && !(await db.room.findFirst({ where: { id: input.roomId, schoolId: c.schoolId }, select: { id: true } }))) throw new RuleRefusal("academics.refuseUnknownRoom", 422, undefined, "roomId");
  const data = { termId: input.termId, courseId: input.courseId, divisionId: input.divisionId, facultyMembershipId: input.facultyMembershipId, lectureHours: input.lectureHours, tutorialHours: input.tutorialHours, practicalHours: input.practicalHours, roomId: input.roomId, capacity: input.capacity, ...(input.openTo === undefined ? {} : { openToJson: input.openTo && writeJson({ programmeIds: [...new Set(input.openTo.programmeIds)], years: [...new Set(input.openTo.years)].sort(), seats: input.openTo.seats }) }) };
  const known = async (client: Pick<Tx, "membership">, membershipId: string) => {
    const f = await client.membership.findFirst({ where: { id: membershipId, schoolId: c.schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null }, select: { id: true } });
    if (!f) throw new RuleRefusal("academics.refuseNotFaculty", 422, undefined, "facultyMembershipId");
  };
  type Taught = { facultyMembershipId: string | null; courseId: string; divisionId: string | null };
  let before: Taught | null = null;
  const row = await refuseTaken(async () => {
    if (input.id) {
      const id = input.id;
      const existing = await db.courseOffering.findFirst({ where: { id, schoolId: c.schoolId }, select: { course: { select: { scheme: { select: { programme: { select: { departmentId: true } } } } } } } });
      if (!existing) throw new AccessError("access.entryNotFound", "NOT_FOUND");
      // The offering being rewritten must be the HOD's department's too, not only the course it is
      // pointed at: otherwise another department's offering, its marks and lectures, change hands (campaign S-7).
      if (c.role === "HOD" && !(await headsDepartment(c, existing.course.scheme.programme.departmentId))) throw new AccessError("academics.refuseOtherDepartment");
      return db.$tenantTransaction(async (raw) => {
        const tx = raw as Tx;
        // The term first: two courses given to one teacher at one moment are saved one after the other, and the second sees the first.
        await tx.$queryRaw`SELECT "id" FROM "AcademicTerm" WHERE "id" = ${input.termId} FOR NO KEY UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM "CourseOffering" WHERE "id" = ${id} FOR UPDATE`;
        const now = await tx.courseOffering.findUniqueOrThrow({ where: { id }, select: { id: true, termId: true, courseId: true, divisionId: true, roomId: true, facultyMembershipId: true, teachersBeforeJson: true, _count: { select: { registrations: true, lectures: true } } } });
        if (await tx.internalLock.findUnique({ where: { offeringId: id }, select: { id: true } })) throw new RuleRefusal("academics.refuseLocked", 409);
        // Students registered for this course in this term, and its lectures are of them: another course is another offering.
        if ((now.termId !== input.termId || now.courseId !== input.courseId) && now._count.registrations + now._count.lectures > 0) throw new RuleRefusal("academics.refuseOfferingMoved", 409, undefined, now.courseId !== input.courseId ? "courseId" : "termId");
        const teacher = now.facultyMembershipId !== input.facultyMembershipId;
        // Whoever has left stays named on what they taught; only somebody newly named is asked whether they teach here.
        if (teacher && input.facultyMembershipId) await known(tx, input.facultyMembershipId);
        // Another term has other hours taken, and another course may be one the whole division has: then all three are asked.
        const moved = now.termId !== input.termId || now.courseId !== input.courseId;
        await refuseMovedClash(tx, c.schoolId, { id, kind: course.kind, ...input }, { teacher: teacher || moved, room: now.roomId !== input.roomId || moved, division: now.divisionId !== input.divisionId || moved });
        const history = teacher ? await handOver(tx, now, input.facultyMembershipId, from, term.startsOn) : {};
        before = { facultyMembershipId: now.facultyMembershipId, courseId: now.courseId, divisionId: now.divisionId };
        return tx.courseOffering.update({ where: { id }, data: { ...data, ...history }, select: { id: true } });
      }, SAVE_WAITS);
    }
    if (input.facultyMembershipId) await known(db, input.facultyMembershipId);
    // A shared offering (no division) is one per course and term: Postgres's unique index cannot see two NULLs as the same.
    if (!input.divisionId && (await db.courseOffering.findFirst({ where: { termId: input.termId, courseId: input.courseId, divisionId: null }, select: { id: true } }))) throw new RuleRefusal("academics.refuseCodeTaken", 409, undefined, "courseId");
    return db.courseOffering.create({ data: { schoolId: c.schoolId, ...data }, select: { id: true } });
  });
  const was = before as Taught | null;
  const taughtBefore = was?.facultyMembershipId ?? null;
  const changedFaculty = taughtBefore !== input.facultyMembershipId;
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.offering.save", targetType: "CourseOffering", targetId: row.id, meta: { courseId: input.courseId, facultyMembershipId: input.facultyMembershipId, hours: input.lectureHours + input.tutorialHours + input.practicalHours, ...(input.openTo === undefined ? {} : { openTo: input.openTo }), ...(taughtBefore && changedFaculty ? { before: taughtBefore, from } : {}) } });
  if (was && taughtBefore && changedFaculty) await tellNoLongerTeaching(c.schoolId, taughtBefore, was, "HANDED_OVER");
  if (input.facultyMembershipId && changedFaculty) {
    const f = await db.membership.findUnique({ where: { id: input.facultyMembershipId }, select: { userId: true } });
    const k = await db.course.findUnique({ where: { id: input.courseId }, select: { code: true, name: true } });
    if (f && k) await notify({ userId: f.userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: "academics.notifyAllottedTitle", titleVars: { course: `${k.code} ${k.name}` }, bodyKey: "academics.notifyAllottedBody", bodyVars: { course: `${k.code} ${k.name}` }, url: "/faculty" });
  }
  const view = await db.courseOffering.findUniqueOrThrow({ where: { id: row.id }, select: OFFERING_SELECT });
  return (await offeringViews([view]))[0]!;
}

/**
 * Whoever taught a course and does so no longer is told, as they were when it was given to them. It is of one offering, so
 * the division is named: the same teacher may keep the course in another.
 */
export async function tellNoLongerTeaching(schoolId: string, membershipId: string, of: { courseId: string; divisionId: string | null }, why: "HANDED_OVER" | "REMOVED"): Promise<void> {
  const [f, k, d] = await Promise.all([
    db.membership.findUnique({ where: { id: membershipId }, select: { userId: true, status: true } }),
    db.course.findUnique({ where: { id: of.courseId }, select: { code: true, name: true } }),
    of.divisionId ? db.division.findUnique({ where: { id: of.divisionId }, select: { class: { select: { name: true } } } }) : null,
  ]);
  if (!f || f.status !== "ACTIVE" || !k) return;
  const vars = { course: `${k.code} ${k.name}` };
  await notify({
    userId: f.userId,
    schoolId,
    kind: "SYSTEM",
    ...(d ? { titleKey: "academics.notifyNoLongerDivisionTitle" as const, titleVars: { ...vars, division: d.class.name } } : { titleKey: "academics.notifyNoLongerTitle" as const, titleVars: vars }),
    // Only this division's offering is off the list: the course itself may still be on it, and be theirs, for another.
    ...(why === "REMOVED" ? { bodyKey: "academics.notifyOfferingRemovedBody" as const, bodyVars: { course: d ? `${vars.course} (${d.class.name})` : vars.course } } : { bodyKey: "academics.notifyNoLongerBody" as const, bodyVars: vars }),
    url: "/faculty",
  });
}

/* -------------------------------------------------------------- timetable */

const SLOT_SELECT = {
  id: true,
  offeringId: true,
  weekday: true,
  periodId: true,
  kind: true,
  roomId: true,
  facultyMembershipId: true,
  offering: { select: { termId: true, divisionId: true, facultyMembershipId: true, roomId: true, course: { select: { code: true, name: true } } } },
  // A LAB hour for one batch (stream records, 5 Oct 2026).
  labBatch: { select: { name: true } },
} as const;

/**
 * Whether a student has a weekly hour on a day: an hour of one lab batch is its members' of that day alone, as their
 * attendance has it (stream-records.ts holdsOn). A student in no batch of that division on the day has every batch's
 * hour, each drawn with its batch's name, as nobody can say yet which is theirs.
 */
export async function studentHours(studentMembershipId: string, slotIds: readonly string[]): Promise<(slotId: string, dateKey: string) => boolean> {
  const ofBatch = slotIds.length ? await db.offeringSlot.findMany({ where: { id: { in: [...new Set(slotIds)] }, labBatchId: { not: null } }, select: { id: true, labBatch: { select: { id: true, divisionId: true } } } }) : [];
  const batchOf = new Map(ofBatch.map((s) => [s.id, s.labBatch!]));
  const rows = batchOf.size ? await db.labBatchMember.findMany({ where: { studentMembershipId, divisionId: { in: [...new Set([...batchOf.values()].map((b) => b.divisionId))] } }, select: { batchId: true, divisionId: true, fromKey: true, untilKey: true } }) : [];
  return (slotId, dateKey) => {
    const batch = batchOf.get(slotId);
    if (!batch) return true;
    const held = rows.filter((r) => r.divisionId === batch.divisionId && r.fromKey <= dateKey && (r.untilKey === null || r.untilKey >= dateKey));
    return held.length === 0 || held.some((r) => r.batchId === batch.id);
  };
}

/** The weekly grid of a term: a division's, a faculty member's, a room's, or (a student) their own. */
export async function academicsTimetable(ctx: ActiveContext, query: { termId?: string; divisionId?: string; facultyMembershipId?: string; roomId?: string }): Promise<z.infer<typeof academicsTimetableSchema>> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL", "HOD", "FACULTY", "STUDENT"]);
  return timetableFor(c, query);
}

/** A student's grid holds the batch hours of today (of the term's nearest day outside it); `everyBatch` leaves them all in, for a reader that goes day by day. */
export async function timetableFor(c: Caller, query: { termId?: string; divisionId?: string; facultyMembershipId?: string; roomId?: string; everyBatch?: boolean }): Promise<z.infer<typeof academicsTimetableSchema>> {
  const today = todayKey(c.timeZone);
  const [term, school, periods] = await Promise.all([
    query.termId ? db.academicTerm.findFirst({ where: { id: query.termId, schoolId: c.schoolId } }) : currentTerm(c.schoolId, today),
    db.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { teachingDays: true } }),
    db.timetablePeriod.findMany({ where: { schoolId: c.schoolId, archivedAt: null, kind: "LESSON" }, orderBy: [{ position: "asc" }, { startMinute: "asc" }] }),
  ]);
  const weekdays = parseTeachingDays(school.teachingDays);
  const base = { termId: term?.id ?? null, termName: term?.name ?? null, weekdays, periods: periods.map((p) => ({ id: p.id, name: p.name, startMinute: p.startMinute, endMinute: p.endMinute })) };
  if (!term) return { ...base, cells: [] };
  let offeringFilter: Record<string, unknown> = { termId: term.id };
  // A teacher's week is of the hours they take: a batch's of a colleague's course is in it, and one a colleague takes of theirs is not (ACAD-15).
  let whose: Prisma.OfferingSlotWhereInput = {};
  if (c.role === "STUDENT") {
    const mine = await db.courseRegistration.findMany({ where: { schoolId: c.schoolId, studentMembershipId: c.membershipId, termId: term.id, status: "REGISTERED" }, select: { offeringId: true } });
    offeringFilter = { ...offeringFilter, id: { in: mine.map((m) => m.offeringId) } };
  } else if (query.divisionId) offeringFilter = { ...offeringFilter, OR: [{ divisionId: query.divisionId }, { divisionId: null, registrations: { some: { status: "REGISTERED", student: { academicSeat: { divisionId: query.divisionId } } } } }] };
  else if (query.facultyMembershipId) whose = hoursOf(query.facultyMembershipId);
  else if (!query.roomId && (c.role === "FACULTY" || c.role === "HOD")) whose = hoursOf(c.membershipId);
  const slots = await db.offeringSlot.findMany({ where: { schoolId: c.schoolId, AND: [whose], offering: offeringFilter, ...(query.roomId ? { OR: [{ roomId: query.roomId }, { roomId: null, offering: { roomId: query.roomId } }] } : {}) }, select: SLOT_SELECT });
  if (c.role !== "STUDENT" || query.everyBatch) return { ...base, cells: await cellsOf(slots, periods) };
  const has = await studentHours(c.membershipId, slots.map((s) => s.id));
  const day = today < term.startsOn ? term.startsOn : today > term.endsOn ? term.endsOn : today;
  return { ...base, cells: await cellsOf(slots.filter((s) => has(s.id, day)), periods) };
}

type SlotRow = { id: string; offeringId: string; weekday: number; periodId: string; kind: string; roomId: string | null; facultyMembershipId: string | null; offering: { termId: string; divisionId: string | null; facultyMembershipId: string | null; roomId: string | null; course: { code: string; name: string } }; labBatch?: { name: string } | null };

export async function cellsOf(slots: SlotRow[], periods: { id: string; startMinute: number; endMinute: number }[]) {
  const periodBy = new Map(periods.map((p) => [p.id, p]));
  const [faculty, divisions, rooms] = await Promise.all([
    namesOf(slots.map(teacherOfLecture)),
    divisionNames(slots.map((s) => s.offering.divisionId)),
    (async () => {
      const ids = [...new Set(slots.map((s) => s.roomId ?? s.offering.roomId).filter((x): x is string => Boolean(x)))];
      return new Map((ids.length ? await db.room.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((r) => [r.id, r.name]));
    })(),
  ]);
  return slots
    .filter((s) => periodBy.has(s.periodId))
    .map((s) => {
      const p = periodBy.get(s.periodId)!;
      const room = s.roomId ?? s.offering.roomId;
      return { slotId: s.id, offeringId: s.offeringId, weekday: s.weekday, periodId: s.periodId, kind: s.kind as "LECTURE", courseCode: s.offering.course.code, courseName: s.offering.course.name, divisionName: s.offering.divisionId ? (divisions.get(s.offering.divisionId) ?? null) : null, facultyName: faculty.get(teacherOfLecture(s) ?? "") ?? null, roomName: room ? (rooms.get(room) ?? null) : null, startMinute: p.startMinute, endMinute: p.endMinute, labBatchName: s.labBatch?.name ?? null };
    })
    .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute || a.courseCode.localeCompare(b.courseCode) || (a.labBatchName ?? "").localeCompare(b.labBatchName ?? ""));
}

/** Whoever is named for an hour teaches here now; one who stands on it already may have left since, and stays named. */
export async function refuseHourTeacher(tx: Pick<Tx, "membership">, schoolId: string, membershipId: string): Promise<void> {
  const f = await tx.membership.findFirst({ where: { id: membershipId, schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null }, select: { id: true } });
  if (!f) throw new RuleRefusal("academics.refuseNotFaculty", 422, undefined, "facultyMembershipId");
}

/** Whoever is given an hour of a colleague's course, or gives it up, is told, as they are of a course. */
export async function tellHour(schoolId: string, membershipId: string, course: { code: string; name: string }, what: "GIVEN" | "TAKEN"): Promise<void> {
  const f = await db.membership.findFirst({ where: { id: membershipId, schoolId, status: "ACTIVE", leftAt: null }, select: { userId: true } });
  if (!f) return;
  const vars = { course: `${course.code} ${course.name}` };
  await notify({ userId: f.userId, schoolId, kind: "SYSTEM", ...(what === "GIVEN" ? { titleKey: "academics.notifyHourGivenTitle" as const, bodyKey: "academics.notifyHourGivenBody" as const } : { titleKey: "academics.notifyHourTakenTitle" as const, bodyKey: "academics.notifyHourTakenBody" as const }), titleVars: vars, bodyVars: vars, url: "/faculty" });
}

/**
 * One weekly hour of an offering, for the whole division or for one of its laboratory batches, with a room and a teacher
 * of its own where they are given (ACAD-15). What does not fit is refused (409, naming what is there): timetable-hours.ts
 * refuseHour has the rules, and they are asked under the term's row lock, so of two hours saved at one moment for one
 * teacher or room the second is refused.
 */
export async function saveTimetableSlot(ctx: ActiveContext, input: z.infer<typeof timetableSlotSaveSchema>): Promise<{ id: string }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const [offering, period, school] = await Promise.all([
    db.courseOffering.findFirst({ where: { id: input.offeringId, schoolId: c.schoolId }, select: { id: true, termId: true, term: { select: { startsOn: true } }, course: { select: { code: true, name: true } } } }),
    db.timetablePeriod.findFirst({ where: { id: input.periodId, schoolId: c.schoolId, archivedAt: null, kind: "LESSON" }, select: { id: true } }),
    db.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { teachingDays: true } }),
  ]);
  if (!offering) throw new RuleRefusal("academics.refuseUnknownOffering", 422, undefined, "offeringId");
  if (!period) throw new RuleRefusal("academics.refuseUnknownPeriod", 422, undefined, "periodId");
  if (!parseTeachingDays(school.teachingDays).includes(input.weekday)) throw new RuleRefusal("academics.refuseNotTeachingDay", 422, undefined, "weekday");
  if (input.roomId && !(await db.room.findFirst({ where: { id: input.roomId, schoolId: c.schoolId }, select: { id: true } }))) throw new RuleRefusal("academics.refuseUnknownRoom", 422, undefined, "roomId");
  const { id, was, now } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockWeek(tx, offering.termId, [offering.id]);
    const week = await readWeek(tx, c.schoolId, offering.termId, { hours: [input], offeringId: offering.id });
    const at: WeekHour = { id: null, offeringId: offering.id, weekday: input.weekday, periodId: input.periodId, kind: input.kind, roomId: input.roomId, labBatchId: input.labBatchId ?? null, facultyMembershipId: null };
    const there = standingAt(week, at);
    const asked = input.facultyMembershipId === undefined ? (there?.facultyMembershipId ?? null) : input.facultyMembershipId;
    // The course's teacher is null: the hour then goes with the course when it changes hands.
    const own = asked === week.courses.get(offering.id)!.teacher ? null : asked;
    if (own && own !== there?.facultyMembershipId) await refuseHourTeacher(tx, c.schoolId, own);
    const hour = { ...at, facultyMembershipId: own };
    const was = there?.facultyMembershipId ?? null;
    const no = refuseHour(week, hour);
    if (no) throw no;
    const [id] = await putHours(tx, { schoolId: c.schoolId, today: todayKey(c.timeZone), termStart: offering.term.startsOn }, week, [hour]);
    return { id: id!, was, now: own };
  }, SAVE_WAITS);
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.timetable.slot", targetType: "OfferingSlot", targetId: id, meta: { course: offering.course.code, weekday: input.weekday, periodId: input.periodId, ...(input.labBatchId ? { labBatchId: input.labBatchId } : {}), ...(was !== now ? { before: was, teacher: now } : {}) } });
  if (was !== now) {
    if (was) await tellHour(c.schoolId, was, offering.course, "TAKEN");
    if (now) await tellHour(c.schoolId, now, offering.course, "GIVEN");
  }
  return { id };
}

export async function removeTimetableSlot(ctx: ActiveContext, slotId: string): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const slot = await db.offeringSlot.findFirst({ where: { id: slotId, schoolId: c.schoolId }, select: { facultyMembershipId: true, offering: { select: { course: { select: { code: true, name: true } } } } } });
  const gone = await db.offeringSlot.deleteMany({ where: { id: slotId, schoolId: c.schoolId } });
  // The hour's lectures already made for today and later go with it while nobody has marked them (TA-057): a
  // board opened ahead made them, and they would stand beside the hour that replaces it. A marked one was taught, and
  // one recorded as not held stays on the register with its reason.
  if (gone.count) await db.lecture.deleteMany({ where: { schoolId: c.schoolId, slotId, dateKey: { gte: todayKey(c.timeZone) }, cancelledAt: null, attendance: { none: {} } } });
  if (gone.count) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.timetable.remove", targetType: "OfferingSlot", targetId: slotId });
  if (gone.count && slot?.facultyMembershipId) await tellHour(c.schoolId, slot.facultyMembershipId, slot.offering.course, "TAKEN");
  return { changed: gone.count > 0 };
}

/** Whether two sets of weekly slots share an hour. */
export function slotsClash(a: { weekday: number; periodId: string }[], b: { weekday: number; periodId: string }[]): boolean {
  const keys = new Set(a.map(slotKey));
  return b.some((s) => keys.has(slotKey(s)));
}

/* --------------------------------------------------------------- lectures */

/**
 * The day's lectures, made from the timetable the first time the day is
 * read: one per offering, day and slot (a unique key), so two readers at
 * once make each once. Nothing on a day the college does not teach or has
 * closed. `offeringIds` narrows to some offerings.
 */
export async function ensureLecturesForDay(schoolId: string, dateKey: string, offeringIds?: string[]): Promise<{ closed: boolean }> {
  if (!isDateKey(dateKey)) return { closed: true };
  const closure = await closedOn(schoolId, dateKey);
  if (!closure.teachingDay || closure.closed) return { closed: true };
  const term = await termOn(schoolId, dateKey);
  if (!term) return { closed: false };
  const weekday = weekdayOfKey(dateKey);
  const slots = await db.offeringSlot.findMany({
    where: { schoolId, weekday, offering: { termId: term.id, ...(offeringIds ? { id: { in: offeringIds } } : {}) } },
    select: { id: true, offeringId: true, kind: true, roomId: true, periodId: true, labBatchId: true, facultyMembershipId: true, teachersBeforeJson: true, offering: { select: { teachersBeforeJson: true } } },
  });
  if (!slots.length) return { closed: false };
  // A day already past keeps the lectures it was given (TA-057): an offering that has any lecture that day is not
  // given more from a timetable changed since; one nobody opened that day is made from the timetable as it stands.
  // A class added by hand (no slot) is not of the timetable, and does not keep its day's hours away.
  const tz = (await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
  const held = dateKey < todayKey(tz) ? new Set((await db.lecture.findMany({ where: { schoolId, dateKey, slotId: { not: null }, offeringId: { in: [...new Set(slots.map((s) => s.offeringId))] } }, select: { offeringId: true }, distinct: ["offeringId"] })).map((l) => l.offeringId)) : new Set<string>();
  const periods = new Map((await db.timetablePeriod.findMany({ where: { id: { in: [...new Set(slots.map((s) => s.periodId))] } }, select: { id: true, startMinute: true, endMinute: true } })).map((p) => [p.id, p]));
  await db.lecture.createMany({
    data: slots.filter((s) => periods.has(s.periodId) && !held.has(s.offeringId)).map((s) => ({ schoolId, offeringId: s.offeringId, slotId: s.id, dateKey, startMinute: periods.get(s.periodId)!.startMinute, endMinute: periods.get(s.periodId)!.endMinute, kind: s.kind, roomId: s.roomId, labBatchId: s.labBatchId, facultyMembershipId: hourTeacherOn(s, dateKey) })),
    skipDuplicates: true,
  });
  return { closed: false };
}

/** One lecture somebody is due to take: `takerMembershipId` is the substitute where one is named, else the lecture's own faculty member. */
export type DueLecture = { dateKey: string; startMinute: number; endMinute: number; courseCode: string; courseName: string; divisionId: string | null; takerMembershipId: string; offeringId: string; /** Already on the day's list, or only on the timetable. */ made: boolean };

/**
 * The lectures due over some days, for one person or the whole college: those already made, and those the timetable will
 * make. It writes nothing (ensureLecturesForDay makes a day's rows), so the leave desk can look months ahead. A school
 * has none, nor a college with Academics off: the board that names who takes them is closed there.
 */
export async function lecturesDueBetween(schoolId: string, from: string, to: string, membershipId?: string): Promise<DueLecture[]> {
  if (!isDateKey(from) || !isDateKey(to)) return [];
  const school = await db.school.findUnique({ where: { id: schoolId }, select: { kind: true, timezone: true, teachingDays: true } });
  if (!school || !isCollegeKind(school.kind) || !(await isModuleOn(schoolId, "ACADEMICS"))) return [];
  const terms = await db.academicTerm.findMany({ where: { schoolId, startsOn: { lte: to }, endsOn: { gte: from } }, select: { id: true, startsOn: true, endsOn: true }, orderBy: { startsOn: "desc" } });
  const offering = { select: { termId: true, facultyMembershipId: true, teachersBeforeJson: true, divisionId: true, course: { select: { code: true, name: true } } } } as const;
  const [made, slots, holidays] = await Promise.all([
    db.lecture.findMany({
      where: { schoolId, dateKey: { gte: from, lte: to }, ...(membershipId ? { OR: [{ offering: taughtEver(membershipId) }, { facultyMembershipId: membershipId }, { substituteMembershipId: membershipId }] } : {}) },
      select: { offeringId: true, slotId: true, dateKey: true, startMinute: true, endMinute: true, substituteMembershipId: true, facultyMembershipId: true, cancelledAt: true, offering },
    }),
    db.offeringSlot.findMany({
      where: { schoolId, offering: { termId: { in: terms.map((x) => x.id) }, ...(membershipId ? taughtEver(membershipId) : {}) } },
      select: { id: true, offeringId: true, weekday: true, periodId: true, facultyMembershipId: true, teachersBeforeJson: true, offering },
    }),
    listHolidays(schoolId, { fromKey: from, toKey: to }),
  ]);
  const periods = new Map((await db.timetablePeriod.findMany({ where: { id: { in: [...new Set(slots.map((s) => s.periodId))] } }, select: { id: true, startMinute: true, endMinute: true } })).map((p) => [p.id, p]));
  const closed = closedDayKeys(holidays);
  const week = parseTeachingDays(school.teachingDays);
  const today = todayKey(school.timezone);
  const madeKeys = new Set(made.map((l) => `${l.offeringId}|${l.dateKey}|${l.slotId}`));
  const heldDays = new Set(made.filter((l) => l.slotId !== null).map((l) => `${l.offeringId}|${l.dateKey}`));
  const out: DueLecture[] = [];
  const add = (o: (typeof slots)[number]["offering"], at: { dateKey: string; startMinute: number; endMinute: number; offeringId: string }, taker: string | null, made: boolean) => {
    if (!taker || (membershipId && taker !== membershipId)) return;
    out.push({ dateKey: at.dateKey, startMinute: at.startMinute, endMinute: at.endMinute, courseCode: o.course.code, courseName: o.course.name, divisionId: o.divisionId, takerMembershipId: taker, offeringId: at.offeringId, made });
  };
  const open = (d: string) => isTeachingDay(d, week) && !closed.has(d);
  // A class added by hand may stand on a day the college is closed.
  for (const l of made) if (!l.cancelledAt && (l.slotId === null || open(l.dateKey))) add(l.offering, l, l.substituteMembershipId ?? teacherOfLecture(l), true);
  for (const dateKey of dateKeyRange(from, to)) {
    const term = open(dateKey) ? terms.find((x) => x.startsOn <= dateKey && x.endsOn >= dateKey) : undefined;
    if (!term) continue;
    const weekday = weekdayOfKey(dateKey);
    for (const s of slots) {
      const p = periods.get(s.periodId);
      if (!p || s.weekday !== weekday || s.offering.termId !== term.id || madeKeys.has(`${s.offeringId}|${dateKey}|${s.id}`)) continue;
      // A past day keeps the lectures it was given, as ensureLecturesForDay has it (TA-057).
      if (dateKey < today && heldDays.has(`${s.offeringId}|${dateKey}`)) continue;
      add(s.offering, { dateKey, startMinute: p.startMinute, endMinute: p.endMinute, offeringId: s.offeringId }, hourTeacherOn(s, dateKey) ?? s.offering.facultyMembershipId, false);
    }
  }
  return out.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMinute - b.startMinute || a.courseCode.localeCompare(b.courseCode));
}

/* ---------------------------------------------------------- substitutions */

/** Who of the teaching staff is away on a day: the staff register's word first, then approved leave (the school's substitution board's rule). */
async function awayOn(schoolId: string, dateKey: string): Promise<Map<string, "ON_LEAVE" | "ABSENT">> {
  const [rows, leave] = await Promise.all([
    db.staffAttendance.findMany({ where: { schoolId, dateKey }, select: { membershipId: true, status: true } }),
    db.leaveRequest.findMany({ where: { schoolId, status: "APPROVED", fromDateKey: { lte: dateKey }, toDateKey: { gte: dateKey } }, select: { teacherMembershipId: true } }),
  ]);
  const out = new Map<string, "ON_LEAVE" | "ABSENT">();
  for (const l of leave) out.set(l.teacherMembershipId, "ON_LEAVE");
  for (const r of rows) {
    if (r.status === "ABSENT") out.set(r.membershipId, "ABSENT");
    else if (r.status === "ON_LEAVE") out.set(r.membershipId, "ON_LEAVE");
    else out.delete(r.membershipId);
  }
  return out;
}

/**
 * The lecture substitution board for a day: every lecture whose faculty
 * member is away, who stands in, and who could (teaching staff who are in
 * and have no lecture of their own at that time). The school's board
 * (substitutions.ts) is keyed on TimetableSlot and its covers; a college's
 * lectures are not timetable slots, so this board is its own, on the same
 * rule for who is away. An HOD sees their department's.
 */
export async function lectureSubstitutions(ctx: ActiveContext, date?: string): Promise<z.infer<typeof lectureSubstitutionsSchema>> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL", "HOD"]);
  const dateKey = date && isDateKey(date) ? date : todayKey(c.timeZone);
  await ensureLecturesForDay(c.schoolId, dateKey);
  const depts = c.role === "HOD" ? (await hodDepartments(c)).map((d) => d.id) : null;
  // An HOD who heads no department has no board: no lecture to cover and nobody to name, as the other HOD reads
  // answer an empty list (listSeats, eligibilityList). Before, the missing department dropped the filter and such
  // an HOD read the whole college's away lectures (owner's item 14, 1 Nov 2026).
  if (depts?.length === 0) return { dateKey, lectures: [], candidates: [] };
  const [away, lectures, staff] = await Promise.all([
    awayOn(c.schoolId, dateKey),
    db.lecture.findMany({ where: { schoolId: c.schoolId, dateKey, cancelledAt: null, ...(depts ? { offering: { course: { scheme: { programme: { departmentId: { in: depts } } } } } } : {}) }, select: { id: true, startMinute: true, endMinute: true, substituteMembershipId: true, facultyMembershipId: true, offering: { select: { facultyMembershipId: true, divisionId: true, course: { select: { code: true, name: true } } } } }, orderBy: { startMinute: "asc" } }),
    teachingStaff(c.schoolId),
  ]);
  const affected = lectures.map((l) => ({ ...l, teacher: teacherOfLecture(l)! })).filter((l) => l.teacher && away.has(l.teacher));
  // The colleague named on the approved leave is shown beside each lecture, not assigned: the head of department
  // arranges the cover (the owner's rule of 5 Oct 2026). Who teaches at each hour is read over the whole college,
  // as setLectureSubstitute refuses a colleague busy in any department.
  const [suggestions, dayLectures] = await Promise.all([
    db.leaveRequest.findMany({ where: { schoolId: c.schoolId, status: "APPROVED", fromDateKey: { lte: dateKey }, toDateKey: { gte: dateKey }, nominatedCoverMembershipId: { not: null } }, select: { teacherMembershipId: true, nominatedCoverMembershipId: true } }),
    db.lecture.findMany({ where: { schoolId: c.schoolId, dateKey, cancelledAt: null }, select: { id: true, startMinute: true, endMinute: true, substituteMembershipId: true, facultyMembershipId: true, offering: { select: { facultyMembershipId: true } } } }),
  ]);
  const suggested = new Map(suggestions.map((s) => [s.teacherMembershipId, s.nominatedCoverMembershipId]));
  const teaches = (l: (typeof dayLectures)[number], id: string) => teacherOfLecture(l) === id || l.substituteMembershipId === id;
  const lecturesOf = new Map(staff.map((s) => [s.membershipId, dayLectures.filter((l) => teaches(l, s.membershipId))]));
  const names = await namesOf([...affected.map((l) => l.teacher), ...affected.map((l) => l.substituteMembershipId), ...affected.map((l) => suggested.get(l.teacher))]);
  const divisions = await divisionNames(affected.map((l) => l.offering.divisionId));
  return {
    dateKey,
    lectures: affected.map((l) => ({ lectureId: l.id, courseCode: l.offering.course.code, courseName: l.offering.course.name, divisionName: l.offering.divisionId ? (divisions.get(l.offering.divisionId) ?? null) : null, startMinute: l.startMinute, endMinute: l.endMinute, facultyName: names.get(l.teacher) ?? null, reason: away.get(l.teacher)!, substituteMembershipId: l.substituteMembershipId, substituteName: l.substituteMembershipId ? (names.get(l.substituteMembershipId) ?? null) : null, suggestedMembershipId: suggested.get(l.teacher) ?? null, suggestedName: names.get(suggested.get(l.teacher) ?? "") ?? null, busyMembershipIds: staff.filter((s) => lecturesOf.get(s.membershipId)!.some((x) => x.id !== l.id && x.startMinute < l.endMinute && x.endMinute > l.startMinute)).map((s) => s.membershipId) })),
    // Fewest lectures of their own that day first; the list was in name order and the sort keeps it for equals.
    candidates: staff.filter((s) => !away.has(s.membershipId)).map((s) => ({ membershipId: s.membershipId, name: s.name, departmentId: s.departmentId, lectures: lecturesOf.get(s.membershipId)!.length })).sort((a, b) => a.lectures - b.lectures),
  };
}

/** Name who stands in for one lecture, or clear it; the same name twice changes nothing. The substitute is told. */
export async function setLectureSubstitute(ctx: ActiveContext, input: { lectureId: string; substituteMembershipId: string | null }): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["ADMIN", "HOD"]);
  const lecture = await db.lecture.findFirst({ where: { id: input.lectureId, schoolId: c.schoolId }, select: { id: true, dateKey: true, startMinute: true, endMinute: true, cancelledAt: true, substituteMembershipId: true, facultyMembershipId: true, offering: { select: { facultyMembershipId: true, course: { select: { code: true, name: true, scheme: { select: { programme: { select: { departmentId: true } } } } } } } } } });
  if (!lecture) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (c.role === "HOD" && !(await headsDepartment(c, lecture.offering.course.scheme.programme.departmentId))) throw new AccessError("academics.refuseOtherDepartment");
  if (lecture.cancelledAt) throw new RuleRefusal("academics.refuseCancelled", 409);
  if (lecture.substituteMembershipId === input.substituteMembershipId) return { changed: false };
  if (input.substituteMembershipId) {
    const s = await db.membership.findFirst({ where: { id: input.substituteMembershipId, schoolId: c.schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null }, select: { id: true, userId: true } });
    if (!s || s.id === teacherOfLecture(lecture)) throw new RuleRefusal("academics.refuseNotFaculty", 422, undefined, "substituteMembershipId");
    const busy = await db.lecture.findFirst({ where: { schoolId: c.schoolId, dateKey: lecture.dateKey, cancelledAt: null, startMinute: { lt: lecture.endMinute }, endMinute: { gt: lecture.startMinute }, OR: [taughtBy(s.id), { substituteMembershipId: s.id }], NOT: { id: lecture.id } }, select: { id: true } });
    if (busy) throw new RuleRefusal("academics.refuseSubstituteBusy", 409, undefined, "substituteMembershipId");
  }
  await db.lecture.update({ where: { id: lecture.id }, data: { substituteMembershipId: input.substituteMembershipId } });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.lecture.substitute", targetType: "Lecture", targetId: lecture.id, meta: { substituteMembershipId: input.substituteMembershipId } });
  if (input.substituteMembershipId) {
    const s = await db.membership.findUniqueOrThrow({ where: { id: input.substituteMembershipId }, select: { userId: true } });
    const course = `${lecture.offering.course.code} ${lecture.offering.course.name}`;
    await notify({ userId: s.userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: "academics.notifySubstituteTitle", titleVars: { course }, bodyKey: "academics.notifySubstituteBody", bodyVars: { course, date: lecture.dateKey }, url: `/faculty/lectures/${lecture.id}` });
  }
  return { changed: true };
}
