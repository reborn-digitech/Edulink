import { COLLEGE_APPOINTED_SUBJECTS, STAFF_APPOINTED_SUBJECTS, STAFF_GROUPS, isCollegeKind } from "@edulink/contracts";
import "server-only";
import { PUPIL_CATEGORIES } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./tenancy";
import { audit } from "./audit";
import { notify } from "./notify";
import { dateKeyRange, isDateKey, isTeachingDay, parseTeachingDays, todayKey, DEFAULT_TEACHING_DAYS } from "./dates";
import { ownRecordPage } from "./own-pages";
import type { ActiveContext } from "./session";
import { birthdateBeforeFloor } from "./birthdate-rules";
import type { TranslationKey } from "./i18n/dictionary";
import { closedDayKeys, listHolidays } from "./holidays";
import { carryJoiningDay, joiningDay } from "./joining-day";
import { lockTeacher, settleRecord } from "./teacher-history-record";
import { TEACHERS_LIST_ROLES } from "./on-the-rolls";

/**
 * Staff records, and the leave balance that falls out of them.
 *
 * WHAT THE LEAVE DESK WAS APPROVING BLIND. A teacher's row held a name, a
 * role and the day they joined the platform — no joining date a letter
 * could quote, no qualification, no designation, and no entitlement, so the
 * principal approved a fourth week of casual leave without a number in
 * front of them. The record is the office's (admin writes it, the member
 * reads their own, the principal reads it at the desk), and the balance is
 * DERIVED every time from approved leave in the current academic year —
 * never stored, so it cannot drift from the requests it counts.
 *
 * WHAT COUNTS. Casual and sick leave draw on the entitlement; unpaid leave
 * is by definition outside it and "other" is left to the desk's judgement
 * and not counted. Days are weekdays: a Friday-to-Monday request is two
 * days, not four, the way a school counts them.
 */

/** The teaching and office staff: who covers a lesson, who is appraised — and a college's faculty and HOD (4 Oct 2026). */
export const STAFF_ROLES = ["TEACHER", "PRINCIPAL", "ADMIN", "FACULTY", "HOD"] as const;
/**
 * EVERYONE WHO WORKS AT THE SCHOOL: the teaching and office staff and, since
 * the modules (3 Oct 2026), a driver, the library's desk and a warden. The
 * staff register, the staff list and records, and leave are theirs; covering
 * a lesson, an appraisal, signing a paper and two-step sign-in are not, and
 * keep STAFF_ROLES. The alumnus is not staff. A college's six staff roles
 * (4 Oct 2026) work there too: the register, records, leave and payroll are
 * theirs as well.
 */
export const SCHOOL_STAFF_ROLES = ["TEACHER", "PRINCIPAL", "ADMIN", "DRIVER", "LIBRARIAN", "WARDEN", "FACULTY", "HOD", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS", "SUPPORT"] as const;
/**
 * owner-batch-item2a (27 Oct 2026): the staff who sign in to do their work —
 * every staff role but SUPPORT. A support worker (cleaner, cook, guard, peon)
 * is on the staff register, the staff list and the payroll with everybody
 * else, but the self-service doors beyond their own payslips (check-in, my
 * attendance, my items, my leave, advances) are not theirs: the owner's
 * decision is that one who is given a login sees their payslips and profile
 * and nothing else.
 */
export const SIGNED_IN_STAFF_ROLES = SCHOOL_STAFF_ROLES.filter((r): r is Exclude<(typeof SCHOOL_STAFF_ROLES)[number], "SUPPORT"> => r !== "SUPPORT");
const COUNTED_KINDS = ["CASUAL", "SICK"];

export type StaffRecordView = {
  membershipId: string;
  staffNumber: string | null;
  designation: string | null;
  qualification: string | null;
  /** YYYY-MM-DD; null when the office has not said. */
  joinedOnKey: string | null;
  /** The DCF's own two dates: date of birth, and the first day in service anywhere (joinedOn is this school). */
  birthdateKey: string | null;
  serviceJoinedOnKey: string | null;
  leaveDaysPerYear: number | null;
  /** The UDISE+ teacher profile: gender M/F/T, social category, the highest academic and professional qualification codes, the nature of appointment. */
  gender: string | null;
  socialCategory: string | null;
  academicQualification: string | null;
  professionalQualification: string | null;
  appointmentType: string | null;
  /** DCF 3.2.18: the subject appointed for, one of STAFF_APPOINTED_SUBJECTS; at a college also one of COLLEGE_APPOINTED_SUBJECTS. */
  appointedSubject: string | null;
  /** The person's own starting time at a college, minutes from midnight; null reads the college's. */
  checkInMinute?: number | null;
  /** The national survey's group of somebody at a college who does not teach; absent for a teacher and at a school. */
  staffGroup?: string | null;
};

export type StaffRecordInput = {
  staffNumber?: string | null;
  designation?: string | null;
  qualification?: string | null;
  joinedOnKey?: string | null;
  birthdateKey?: string | null;
  serviceJoinedOnKey?: string | null;
  leaveDaysPerYear?: number | null;
  gender?: string | null;
  socialCategory?: string | null;
  academicQualification?: string | null;
  professionalQualification?: string | null;
  appointmentType?: string | null;
  appointedSubject?: string | null;
  /** Left out, it stays as it stands: a phone in use sends none. */
  checkInMinute?: number | null;
  /** Left out, it stays as it stands too. */
  staffGroup?: string | null;
};

/** The portal's own codes, so a filing needs no translation: UDISE+ DCF 2024-25 §3.2. */
export const STAFF_GENDERS = ["M", "F", "T"] as const;
/** The same list the pupil record uses; VJ, NT and SBC file with UDISE+ as OBC (code 4), as on the student sheet. */
export const STAFF_SOCIAL_CATEGORIES = PUPIL_CATEGORIES;
/** 3.2.6(a): 1 below secondary … 8 post-doctoral. */
export const ACADEMIC_QUALIFICATIONS = ["1", "2", "3", "4", "5", "6", "7", "8"] as const;
/** 3.2.7(a): 1 basic teacher training … 12 B.Ed (Nursery); 9 is not a code. */
export const PROFESSIONAL_QUALIFICATIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "10", "11", "12"] as const;
/** 3.2.12: regular, contract, part-time or guest. */
export const APPOINTMENT_TYPES = ["REGULAR", "CONTRACT", "PART_TIME"] as const;

export type LeaveBalance = {
  /** Null when no entitlement is set — the desk is told so rather than shown 0. */
  entitlement: number | null;
  /** Weekdays of APPROVED casual/sick leave in the current academic year. */
  used: number;
  /** Weekdays of PENDING casual/sick requests — what is being asked for. */
  pending: number;
  remaining: number | null;
  yearName: string | null;
};

function empty(membershipId: string): StaffRecordView {
  return { membershipId, staffNumber: null, designation: null, qualification: null, joinedOnKey: null, birthdateKey: null, serviceJoinedOnKey: null, leaveDaysPerYear: null, gender: null, socialCategory: null, academicQualification: null, professionalQualification: null, appointmentType: null, appointedSubject: null, checkInMinute: null, staffGroup: null };
}

function view(row: { membershipId: string; staffNumber: string | null; designation: string | null; qualification: string | null; joinedOn: Date | null; birthdate: Date | null; serviceJoinedOn: Date | null; leaveDaysPerYear: number | null; gender: string | null; socialCategory: string | null; academicQualification: string | null; professionalQualification: string | null; appointmentType: string | null; appointedSubject: string | null; checkInMinute: number | null; staffGroup: string | null }): StaffRecordView {
  return {
    membershipId: row.membershipId,
    staffNumber: row.staffNumber,
    designation: row.designation,
    qualification: row.qualification,
    joinedOnKey: row.joinedOn ? row.joinedOn.toISOString().slice(0, 10) : null,
    birthdateKey: row.birthdate ? row.birthdate.toISOString().slice(0, 10) : null,
    serviceJoinedOnKey: row.serviceJoinedOn ? row.serviceJoinedOn.toISOString().slice(0, 10) : null,
    leaveDaysPerYear: row.leaveDaysPerYear,
    gender: row.gender,
    socialCategory: row.socialCategory,
    academicQualification: row.academicQualification,
    professionalQualification: row.professionalQualification,
    appointmentType: row.appointmentType,
    appointedSubject: row.appointedSubject,
    checkInMinute: row.checkInMinute,
    staffGroup: row.staffGroup,
  };
}

/**
 * Who may read a record: the office and the head for anyone on the staff;
 * a member of staff for their own. A pupil, a parent, or another school gets
 * null — the same null a membership that does not exist gets.
 */
/** A coded field: one of the portal's values, or null for blank. An answer off the list sets `bad`, and the save is refused — never stored as null and reported saved. */
function pick<T extends string>(value: string | null | undefined, allowed: readonly T[], bad: { hit: boolean }): T | null {
  const v = value?.trim().toUpperCase();
  if (!v) return null;
  if ((allowed as readonly string[]).includes(v)) return v as T;
  bad.hit = true;
  return null;
}

/** `facultyRecord`: what the returns read of a college teacher, for the office to see beside its own record; absent where there is none. */
export async function staffRecordFor(ctx: ActiveContext, membershipId: string): Promise<(StaffRecordView & { facultyRecord?: { designation: string; joinedOn: string | null } }) | null> {
  if (!ctx.schoolId) return null;
  const own = ctx.membershipId === membershipId;
  const office = ctx.role === "ADMIN" || ctx.role === "PRINCIPAL";
  if (!own && !office) return null;
  const member = await db.membership.findFirst({
    where: { id: membershipId, schoolId: ctx.schoolId, role: { in: [...SCHOOL_STAFF_ROLES] } },
    select: { id: true, role: true, school: { select: { kind: true } }, staffRecord: true, facultyRecord: { select: { designation: true, joinedOn: true } } },
  });
  if (!member) return null;
  const record = member.staffRecord ? view(member.staffRecord) : empty(member.id);
  // A school has one starting time for everybody, so its answer is as it was.
  if (!isCollegeKind(member.school.kind)) delete record.checkInMinute;
  if (!isCollegeKind(member.school.kind) || TEACHERS_LIST_ROLES.includes(member.role)) delete record.staffGroup;
  // A staff record with no joining day reads the faculty record's; with one of its own it shows its own, also where the two differ.
  return member.facultyRecord ? { ...record, joinedOnKey: record.joinedOnKey ?? joiningDay(member.facultyRecord.joinedOn, null), facultyRecord: member.facultyRecord } : record;
}

export async function setStaffRecord(
  ctx: ActiveContext,
  membershipId: string,
  input: StaffRecordInput,
): Promise<{ ok: true } | { ok: false; errorKey: TranslationKey; field?: keyof StaffRecordInput }> {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) throw new AccessError("access.onlyAnAdminCanEditStaffRecords");
  const schoolId = ctx.schoolId;
  const member = await db.membership.findFirst({
    where: { id: membershipId, schoolId, role: { in: [...SCHOOL_STAFF_ROLES] } },
    select: { id: true, userId: true, role: true, school: { select: { kind: true } }, staffRecord: { select: { checkInMinute: true } } },
  });
  if (!member) return { ok: false, errorKey: "staff.notStaffHere" };
  const college = isCollegeKind(member.school.kind);

  const trim = (v: string | null | undefined, max: number) => (v?.trim().slice(0, max) || null);
  // Three dates and one sentence: the refusal names the field, so that the form marks the one that is wrong.
  for (const field of ["joinedOnKey", "birthdateKey", "serviceJoinedOnKey"] as const) if (input[field] && !isDateKey(input[field])) return { ok: false, field, errorKey: "staff.badDate" };
  if (input.birthdateKey && birthdateBeforeFloor(new Date(`${input.birthdateKey}T00:00:00.000Z`))) return { ok: false, field: "birthdateKey", errorKey: "common.birthdateBefore1900" };
  if (input.birthdateKey || input.serviceJoinedOnKey) {
    const school = await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } });
    const today = todayKey(school?.timezone ?? "UTC");
    // A date of birth in the future has its own sentence; a joining date's is the joining date's.
    if (input.birthdateKey && input.birthdateKey > today) return { ok: false, field: "birthdateKey", errorKey: "admissions.refuseBirthdateFuture" };
    if (input.serviceJoinedOnKey && input.serviceJoinedOnKey > today) return { ok: false, field: "serviceJoinedOnKey", errorKey: "staff.joinedInFuture" };
  }
  if (input.joinedOnKey) {
    // Today in the school's zone, not the server's: at 02:00 IST on the 1st a
    // UTC server still thinks it is yesterday.
    const school = await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } });
    if (input.joinedOnKey > todayKey(school?.timezone ?? "UTC")) return { ok: false, field: "joinedOnKey", errorKey: "staff.joinedInFuture" };
  }
  const days = input.leaveDaysPerYear;
  if (days != null && (!Number.isInteger(days) || days < 0 || days > 365)) return { ok: false, field: "leaveDaysPerYear", errorKey: "staff.badLeaveDays" };

  const bad = { hit: false };
  const coded = {
    gender: pick(input.gender, STAFF_GENDERS, bad),
    socialCategory: pick(input.socialCategory, STAFF_SOCIAL_CATEGORIES, bad),
    academicQualification: pick(input.academicQualification, ACADEMIC_QUALIFICATIONS, bad),
    professionalQualification: pick(input.professionalQualification, PROFESSIONAL_QUALIFICATIONS, bad),
    appointmentType: pick(input.appointmentType, APPOINTMENT_TYPES, bad),
    appointedSubject: pick(input.appointedSubject, college ? [...STAFF_APPOINTED_SUBJECTS, ...COLLEGE_APPOINTED_SUBJECTS] : STAFF_APPOINTED_SUBJECTS, bad),
  };
  const start = input.checkInMinute;
  if (start != null && (!college || !Number.isInteger(start) || start < 0 || start > 1439)) bad.hit = true;
  // The survey's groups are of those who do not teach: a teacher stands in its list of teachers.
  const staffGroup = input.staffGroup === undefined ? undefined : pick(input.staffGroup, STAFF_GROUPS, bad);
  if (staffGroup && (!college || TEACHERS_LIST_ROLES.includes(member.role))) bad.hit = true;
  if (bad.hit) return { ok: false, errorKey: "staff.badCode" };
  const data = {
    ...coded,
    staffNumber: trim(input.staffNumber, 40),
    designation: trim(input.designation, 80),
    qualification: trim(input.qualification, 200),
    joinedOn: input.joinedOnKey ? new Date(`${input.joinedOnKey}T00:00:00.000Z`) : null,
    birthdate: input.birthdateKey ? new Date(`${input.birthdateKey}T00:00:00.000Z`) : null,
    serviceJoinedOn: input.serviceJoinedOnKey ? new Date(`${input.serviceJoinedOnKey}T00:00:00.000Z`) : null,
    leaveDaysPerYear: days ?? null,
    ...(start === undefined ? {} : { checkInMinute: start }),
    ...(staffGroup === undefined ? {} : { staffGroup }),
  };
  const carried = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    if (college) await lockTeacher(tx, schoolId, member.id);
    const both = await carryJoiningDay(tx, { schoolId, membershipId: member.id }, "STAFF", input.joinedOnKey || null);
    await tx.staffRecord.upsert({ where: { membershipId: member.id }, create: { schoolId, membershipId: member.id, ...data }, update: data });
    // A college teacher's confirmed posts count up to the joining day, which may just have changed.
    if (college) await settleRecord(tx, member.id);
    return both;
  });
  if (start !== undefined && start !== (member.staffRecord?.checkInMinute ?? null)) {
    // Loaded here: the register reads this file's roles.
    const { rereadTodaysCheckIns } = await import("./staff-attendance");
    await rereadTodaysCheckIns(schoolId, member.id);
  }

  await audit({
    schoolId,
    actorUserId: ctx.user.id,
    action: "staff.record.set",
    targetType: "Membership",
    targetId: member.id,
    meta: { designation: data.designation, joinedOn: input.joinedOnKey ?? null, leaveDaysPerYear: data.leaveDaysPerYear, ...(carried ? { facultyRecordToo: true } : {}) },
  });
  // Told, because it is a record about them — in their own language.
  await notify({
    userId: member.userId,
    schoolId,
    kind: "SYSTEM",
    titleKey: "notifTitle.staffRecordUpdated",
    // Only the school teacher has a profile page that shows the record; "open your profile" would send anyone else to look for it in vain.
    bodyKey: member.role === "TEACHER" ? "notifBody.staffRecordUpdated" : "notifBody.staffRecordUpdatedAsk",
    url: ownRecordPage(member.role),
  }).catch(() => {});
  return { ok: true };
}

/**
 * School days in a range — what a leave draws from the entitlement.
 *
 * THE SIX-DAY WEEK, the same rule `isTeachingDay` and `schoolDaysBetween`
 * apply everywhere else: Sunday is the day off, Saturday is a school day.
 * This used to count Monday to Friday, so a Saturday's sick leave drew
 * nothing and Friday-to-Monday drew two where the school would count three.
 * `closed` — the days the calendar shuts the school — are not leave either.
 */
export function leaveDays(fromDateKey: string, toDateKey: string, closed: ReadonlySet<string> = new Set(), teachingDays: readonly number[] = DEFAULT_TEACHING_DAYS): number {
  return dateKeyRange(fromDateKey, toDateKey, 400).filter((k) => isTeachingDay(k, teachingDays) && !closed.has(k)).length;
}

/** The school's teaching week, for the counters below. */
async function teachingWeekOf(schoolId: string): Promise<number[]> {
  const school = await db.school.findUnique({ where: { id: schoolId }, select: { teachingDays: true } });
  return parseTeachingDays(school?.teachingDays);
}

/**
 * The same count against the school's calendar, and only the part of the
 * span inside `within` when a window is given — a leave that straddles the
 * year boundary belongs to each year for its own days.
 */
export async function leaveDaysFor(
  schoolId: string,
  fromDateKey: string,
  toDateKey: string,
  within?: { from: string; to: string },
): Promise<number> {
  const from = within && within.from > fromDateKey ? within.from : fromDateKey;
  const to = within && within.to < toDateKey ? within.to : toDateKey;
  if (from > to) return 0;
  const [spans, week] = await Promise.all([listHolidays(schoolId, { fromKey: from, toKey: to }), teachingWeekOf(schoolId)]);
  return leaveDays(from, to, closedDayKeys(spans), week);
}

/**
 * One counter for many spans: the school's week and its closed days loaded
 * once for the window, then `leaveDays` for each request. The desk's queue
 * used the default six-day week and no holidays for the "this request" figure
 * beside a balance computed on the real calendar, so the two disagreed
 * whenever a request crossed a holiday or a day the school does not teach.
 */
export async function leaveDayCounterFor(schoolId: string, fromDateKey: string, toDateKey: string): Promise<(from: string, to: string) => number> {
  if (fromDateKey > toDateKey) return () => 0;
  const [spans, week] = await Promise.all([listHolidays(schoolId, { fromKey: fromDateKey, toKey: toDateKey }), teachingWeekOf(schoolId)]);
  const closed = closedDayKeys(spans);
  return (from, to) => leaveDays(from, to, closed, week);
}

/** The balance for one member of staff, against the current academic year. */
export async function leaveBalanceFor(schoolId: string, membershipId: string): Promise<LeaveBalance> {
  const [record, year] = await Promise.all([
    db.staffRecord.findUnique({ where: { membershipId }, select: { leaveDaysPerYear: true } }),
    db.academicYear.findFirst({ where: { schoolId, isCurrent: true }, select: { name: true, startDate: true, endDate: true } }),
  ]);
  const from = year ? year.startDate.toISOString().slice(0, 10) : `${new Date().getUTCFullYear()}-01-01`;
  const to = year ? year.endDate.toISOString().slice(0, 10) : `${new Date().getUTCFullYear()}-12-31`;
  // Overlapping the year, not starting in it: a leave across the boundary
  // counts here for its days inside the year and nowhere else for the rest.
  const requests = await db.leaveRequest.findMany({
    where: { schoolId, teacherMembershipId: membershipId, kind: { in: COUNTED_KINDS }, status: { in: ["APPROVED", "PENDING"] }, fromDateKey: { lte: to }, toDateKey: { gte: from } },
    select: { status: true, fromDateKey: true, toDateKey: true },
  });
  const [spans, week] = await Promise.all([listHolidays(schoolId, { fromKey: from, toKey: to }), teachingWeekOf(schoolId)]);
  const closed = closedDayKeys(spans);
  let used = 0;
  let pending = 0;
  for (const r of requests) {
    // A stored request whose day is not a day (before applyForLeave checked it, TA-033) counts nothing rather than
    // throwing for the whole desk.
    if (!isDateKey(r.fromDateKey) || !isDateKey(r.toDateKey)) continue;
    const n = leaveDays(r.fromDateKey > from ? r.fromDateKey : from, r.toDateKey < to ? r.toDateKey : to, closed, week);
    if (r.status === "APPROVED") used += n;
    else pending += n;
  }
  const entitlement = record?.leaveDaysPerYear ?? null;
  return { entitlement, used, pending, remaining: entitlement === null ? null : entitlement - used, yearName: year?.name ?? null };
}

/** Balances for many, for the desk — one query each is fine at desk sizes. */
export async function leaveBalancesFor(schoolId: string, membershipIds: string[]): Promise<Map<string, LeaveBalance>> {
  // One wave, not one round trip per person: a roster of thirty staff was
  // ninety sequential queries before the page could paint.
  const ids = [...new Set(membershipIds)];
  const balances = await Promise.all(ids.map((id) => leaveBalanceFor(schoolId, id)));
  return new Map(ids.map((id, i) => [id, balances[i]!]));
}
