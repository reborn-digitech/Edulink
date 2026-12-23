import "server-only";
import { isCollegeKind } from "@edulink/contracts";
import { hasStream } from "./streams";
import type { MyStaffAttendanceView, StaffAttendanceStatus, StaffRegisterView, StaffMonthView } from "./staff-attendance-types";
import { db } from "./db";
import { AccessError } from "./tenancy";
import { audit } from "./audit";
import { approvedLeaveBetween } from "./leave";
import { closedOn } from "./holidays";
import { SCHOOL_STAFF_ROLES } from "./staff-records";
import { dateKeyInZone, isDateKey, isTeachingDay, parseTeachingDays, todayKey, zonedStartOfDay } from "./dates";
import { MONTH_KEY, shiftMonth } from "./attendance-history";
import { joiningDay } from "./joining-day";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";

/**
 * The staff register.
 *
 * Two ways in: the office marks the staff room for a day at the desk, or a
 * person checks in on their phone — present, or late once the school's
 * grace after the start of the staff day has passed, decided in the
 * school's own timezone. A college may give a person a starting time of their
 * own. A day inside an approved leave shows as ON_LEAVE
 * without anyone marking it; the office may still record something else
 * for that day (a teacher who came in after all), and the row wins over the
 * leave for the counts while the leave stays visible. The month adds up
 * per person over the working days: not Sundays, not closures, and only
 * up to today — or the person's last day, for someone who left during the
 * month, who keeps their row for it. Every mark is audited under the school
 * with who and how many, never a name.
 */

const OFFICE: readonly Role[] = ["ADMIN", "PRINCIPAL"];
/** The delegate the register's write touches inside a tenant-bound transaction (typed here, as school-record.ts does). */
type TenantTx = { staffAttendance: { upsert(args: unknown): Promise<unknown> } };
type Office = ActiveContext & { schoolId: string; membershipId: string; role: Role };
type Staff = ActiveContext & { schoolId: string; membershipId: string; role: Role };

function office(ctx: ActiveContext): Office {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !OFFICE.includes(ctx.role)) throw new AccessError("access.notAllowed");
  return ctx as Office;
}
function staff(ctx: ActiveContext): Staff {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !(SCHOOL_STAFF_ROLES as readonly string[]).includes(ctx.role)) throw new AccessError("staffAttendance.refuseNotStaff");
  return ctx as Staff;
}

/** The minute of the day in a zone: 09:05 in Kolkata is 545 wherever the server sits. */
export function minuteOfDayIn(timeZone: string, now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
}

async function schoolOf(schoolId: string) {
  return db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true, staffCheckInMinute: true, staffLateGraceMinutes: true, teachingDays: true, kind: true } });
}

/**
 * WHEN A PERSON'S DAY STARTS: their own time where a college has set one, else the college's; a school has the one time
 * for everybody. Everything that says "late" asks here.
 */
type Clock = { timezone: string; staffCheckInMinute: number; staffLateGraceMinutes: number; kind: string };
const ownStart = (school: Clock, own: number | null | undefined): number | null => (isCollegeKind(school.kind) ? (own ?? null) : null);
const isLate = (school: Clock, own: number | null | undefined, at: Date): boolean => minuteOfDayIn(school.timezone, at) > (ownStart(school, own) ?? school.staffCheckInMinute) + school.staffLateGraceMinutes;

/**
 * IN ON A CLOSED DAY, at a college: a warden, a driver or a librarian on duty on a Sunday. It is no working day, so it
 * is late for nobody, stands in none of the month's figures and changes no pay; it is counted by itself. The office's
 * own "late" stays its word.
 */
const IN: readonly string[] = ["PRESENT", "LATE", "HALF_DAY"];
const onDuty = (school: Clock, closedDay: boolean, status: string | null | undefined): boolean => closedDay && isCollegeKind(school.kind) && IN.includes(status ?? "");
const statusOf = (row: { status: string; source: string }, duty: boolean) => (duty && row.source === "SELF" && row.status === "LATE" ? "PRESENT" : row.status) as StaffAttendanceStatus;

/** The last leaving punch of each day, by `membershipId:dateKey`, where a college's device sends them. */
async function lastPunchesOut(school: Clock, where: { schoolId: string; membershipId?: string }, from: string, to: string): Promise<Map<string, string>> {
  if (!isCollegeKind(school.kind)) return new Map();
  const rows = await db.attendancePunch.findMany({ where: { ...where, ...(where.membershipId ? {} : { membershipId: { not: null } }), direction: "OUT", outcome: "LOGGED", dateKey: { gte: from, lte: to } }, orderBy: { punchedAt: "asc" }, select: { membershipId: true, dateKey: true, punchedAt: true } });
  return new Map(rows.map((r) => [`${r.membershipId}:${r.dateKey}`, r.punchedAt.toISOString()]));
}

/** The staff on the roll; with `since`, also those who left on or after that instant, so a month keeps the row of someone who left during it. */
async function staffMembers(schoolId: string, since?: Date) {
  return db.membership.findMany({
    where: { schoolId, role: { in: [...SCHOOL_STAFF_ROLES] }, status: "ACTIVE", ...(since ? { OR: [{ leftAt: null }, { leftAt: { gte: since } }] } : { leftAt: null }) },
    select: { id: true, role: true, leftAt: true, user: { select: { name: true, preferredName: true, avatarKey: true } }, staffRecord: { select: { checkInMinute: true } } },
    orderBy: [{ role: "asc" }, { user: { name: "asc" } }],
  });
}

/** Membership ids on approved leave on a day, by day, over a range. */
async function leaveDays(ctx: Staff, from: string, to: string): Promise<Map<string, Set<string>>> {
  const rows = await approvedLeaveBetween(ctx, from, to);
  const byDay = new Map<string, Set<string>>();
  for (const r of rows) {
    for (let d = r.fromDateKey < from ? from : r.fromDateKey; d <= (r.toDateKey > to ? to : r.toDateKey); d = nextDay(d)) {
      (byDay.get(d) ?? byDay.set(d, new Set()).get(d)!).add(r.applicantMembershipId);
    }
  }
  return byDay;
}

/**
 * My own approved leave by day, for my own page: no other person's leave is
 * read. approvedLeaveBetween reads the whole school's and is open to the
 * office and the teachers only, which refused every other member of staff
 * their own month (campaign 2026-10-04, G-2).
 */
async function ownLeaveDays(caller: Staff, from: string, to: string): Promise<Map<string, Set<string>>> {
  const rows = await db.leaveRequest.findMany({
    where: { schoolId: caller.schoolId, teacherMembershipId: caller.membershipId, status: "APPROVED", fromDateKey: { lte: to }, toDateKey: { gte: from } },
    select: { fromDateKey: true, toDateKey: true },
  });
  const byDay = new Map<string, Set<string>>();
  for (const r of rows) {
    for (let d = r.fromDateKey < from ? from : r.fromDateKey; d <= (r.toDateKey > to ? to : r.toDateKey); d = nextDay(d)) {
      (byDay.get(d) ?? byDay.set(d, new Set()).get(d)!).add(caller.membershipId);
    }
  }
  return byDay;
}

function nextDay(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
function daysOf(month: string): string[] {
  const out: string[] = [];
  for (let d = `${month}-01`; d.startsWith(month); d = nextDay(d)) out.push(d);
  return out;
}

/** The register for one day, every staff member on it. */
export async function staffRegister(ctx: ActiveContext, dateKey?: string): Promise<StaffRegisterView> {
  const caller = office(ctx);
  const school = await schoolOf(caller.schoolId);
  const today = todayKey(school.timezone);
  const day = dateKey && isDateKey(dateKey) ? dateKey : today;
  if (day > today) throw new AccessError("staffAttendance.refuseFuture");
  const [members, rows, closure, leave, punchedOut] = await Promise.all([
    staffMembers(caller.schoolId),
    db.staffAttendance.findMany({ where: { schoolId: caller.schoolId, dateKey: day } }),
    closedOn(caller.schoolId, day),
    leaveDays(caller, day, day),
    lastPunchesOut(school, { schoolId: caller.schoolId }, day, day),
  ]);
  const closed = !closure.teachingDay || closure.closed;
  const byMember = new Map(rows.map((r) => [r.membershipId, r]));
  const onLeave = leave.get(day) ?? new Set<string>();
  const out = members.map((m) => {
    const row = byMember.get(m.id);
    const duty = onDuty(school, closed, row?.status);
    const status = row ? statusOf(row, duty) : onLeave.has(m.id) ? ("ON_LEAVE" as const) : null;
    const lastOutAt = punchedOut.get(`${m.id}:${day}`);
    const own = ownStart(school, m.staffRecord?.checkInMinute);
    return {
      membershipId: m.id,
      name: m.user.preferredName ?? m.user.name,
      role: m.role,
      avatarKey: m.user.avatarKey,
      status,
      source: row ? (row.source as "OFFICE" | "SELF") : onLeave.has(m.id) ? ("LEAVE" as const) : null,
      checkedInAt: row?.checkedInAt?.toISOString() ?? null,
      note: row?.note ?? null,
      onLeave: onLeave.has(m.id),
      ...(duty ? { duty } : {}),
      ...(lastOutAt ? { lastOutAt } : {}),
      ...(own === null ? {} : { ownCheckInMinute: own }),
    };
  });
  const count = (s: StaffAttendanceStatus) => out.filter((r) => r.status === s).length;
  return {
    dateKey: day,
    today,
    closed,
    closedName: closure.closed ? (closure.entries[0]?.name ?? null) : !closure.teachingDay ? "" : null,
    checkInMinute: school.staffCheckInMinute,
    lateGraceMinutes: school.staffLateGraceMinutes,
    rows: out,
    counts: { total: out.length, present: count("PRESENT"), late: count("LATE"), halfDay: count("HALF_DAY"), absent: count("ABSENT"), onLeave: count("ON_LEAVE"), unmarked: out.filter((r) => r.status === null).length },
  };
}

/** The office marks some or all of the day. */
export async function markStaffRegister(ctx: ActiveContext, input: { date: string; entries: { membershipId: string; status: StaffAttendanceStatus; note?: string }[] }): Promise<{ marked: number }> {
  const caller = office(ctx);
  const school = await schoolOf(caller.schoolId);
  const today = todayKey(school.timezone);
  if (input.date > today) throw new AccessError("staffAttendance.refuseFuture");
  const members = new Set((await staffMembers(caller.schoolId)).map((m) => m.id));
  const entries = input.entries.filter((e) => members.has(e.membershipId));
  if (entries.length === 0) throw new AccessError("staffAttendance.refuseNotStaff", "NOT_FOUND");
  // `$tenantTransaction`, never `$transaction`: the plain form opens a
  // transaction nothing has bound the tenant on, and every row is refused
  // as zero rows. See db.ts and school-record.ts.
  await db.$tenantTransaction(async (tx: unknown) => {
    const t = tx as TenantTx;
    for (const e of entries) {
      await t.staffAttendance.upsert({
        where: { membershipId_dateKey: { membershipId: e.membershipId, dateKey: input.date } },
        create: { schoolId: caller.schoolId, membershipId: e.membershipId, dateKey: input.date, status: e.status, source: "OFFICE", note: e.note?.trim() || null, markedByUserId: caller.user.id },
        // The check-in time is a fact about arriving; it stays under a PRESENT
        // or LATE the office confirms and goes when the office says the person
        // was absent, on leave or there for half the day, so the register does
        // not show "absent, checked in 09:12".
        update: { status: e.status, source: "OFFICE", note: e.note?.trim() || null, markedByUserId: caller.user.id, ...(e.status === "PRESENT" || e.status === "LATE" ? {} : { checkedInAt: null }) },
      });
    }
  });
  await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "staffAttendance.mark", targetType: "School", targetId: caller.schoolId, meta: { dateKey: input.date, marked: entries.length } });
  return { marked: entries.length };
}

/** The office sets when the staff day starts and the grace before a check-in is late. */
export async function saveStaffAttendanceSettings(ctx: ActiveContext, input: { checkInMinute: number; lateGraceMinutes: number }): Promise<void> {
  const caller = office(ctx);
  // The clock is set up by the admin; the head marks the register against it.
  if (caller.role !== "ADMIN") throw new AccessError("access.onlyAnAdminSetsUpTheSchool");
  await db.school.update({ where: { id: caller.schoolId }, data: { staffCheckInMinute: input.checkInMinute, staffLateGraceMinutes: input.lateGraceMinutes } });
  const relabelled = await rereadTodaysCheckIns(caller.schoolId);
  await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "staffAttendance.settings", targetType: "School", targetId: caller.schoolId, meta: { ...input, relabelled } });
}

/**
 * LATE was fixed at the moment of the tap against the clock of that moment.
 * Moving the clock (the school's, or one person's own) re-reads today's self
 * check-ins against the new one, so a start time set after the staff have
 * arrived does not leave the morning marked by the old rule; the office's own
 * marks are its word and stay.
 */
export async function rereadTodaysCheckIns(schoolId: string, membershipId?: string): Promise<number> {
  const school = await schoolOf(schoolId);
  const today = todayKey(school.timezone);
  const [closure, rows] = await Promise.all([
    closedOn(schoolId, today),
    db.staffAttendance.findMany({ where: { schoolId, ...(membershipId ? { membershipId } : {}), dateKey: today, source: "SELF", checkedInAt: { not: null }, status: { in: ["PRESENT", "LATE"] } }, select: { id: true, status: true, checkedInAt: true, membership: { select: { staffRecord: { select: { checkInMinute: true } } } } } }),
  ]);
  const closed = !closure.teachingDay || closure.closed;
  let relabelled = 0;
  for (const row of rows) {
    const late = !onDuty(school, closed, row.status) && isLate(school, row.membership.staffRecord?.checkInMinute, row.checkedInAt!);
    const status = late ? "LATE" : "PRESENT";
    if (status === row.status) continue;
    await db.staffAttendance.update({ where: { id: row.id }, data: { status } });
    relabelled += 1;
  }
  return relabelled;
}

/**
 * THE SELF CHECK-IN'S ONE WRITER (R-2, 5 Oct 2026): the person's own "I'm in"
 * (`checkIn`) and a punch at the school's attendance device
 * (attendance-devices.ts) both land here, so the day's row has one rule:
 * present, or late after the grace on the person's own starting time (the
 * school's where they have none), read at the moment of arriving in the
 * school's own zone; on a closed day refused at a school, and at a college
 * kept as duty, never late; a second arrival in the
 * day changes nothing and says what stands (an office mark included).
 * `created` is false for that no-op. The caller audits.
 */
export async function recordStaffCheckIn(input: { schoolId: string; membershipId: string; at: Date; byUserId: string | null }): Promise<{ created: boolean; dateKey: string; status: StaffAttendanceStatus; checkedInAt: Date; late: boolean; duty: boolean }> {
  const school = await schoolOf(input.schoolId);
  const dateKey = dateKeyInZone(input.at, school.timezone);
  const closure = await closedOn(input.schoolId, dateKey);
  const closed = !closure.teachingDay || closure.closed;
  if (closed && !isCollegeKind(school.kind)) throw new AccessError("staffAttendance.refuseClosed");
  const standing = (row: { status: string; source: string; checkedInAt: Date | null; createdAt: Date }) => {
    const duty = onDuty(school, closed, row.status);
    const status = statusOf(row, duty);
    return { created: false, dateKey, status, checkedInAt: row.checkedInAt ?? row.createdAt, late: status === "LATE", duty };
  };
  const existing = await db.staffAttendance.findUnique({ where: { membershipId_dateKey: { membershipId: input.membershipId, dateKey } } });
  // A second tap in the day, or a check-in after the office already marked
  // the person, changes nothing and says what stands: not a refusal.
  if (existing) return standing(existing);
  const record = isCollegeKind(school.kind) ? await db.staffRecord.findUnique({ where: { membershipId: input.membershipId }, select: { checkInMinute: true } }) : null;
  const late = !closed && isLate(school, record?.checkInMinute, input.at);
  const status: StaffAttendanceStatus = late ? "LATE" : "PRESENT";
  try {
    await db.staffAttendance.create({ data: { schoolId: input.schoolId, membershipId: input.membershipId, dateKey, status, source: "SELF", checkedInAt: input.at, markedByUserId: input.byUserId } });
  } catch (error) {
    // Two arrivals at once (a tap and a punch): the first row stands.
    if ((error as { code?: string }).code !== "P2002") throw error;
    const row = await db.staffAttendance.findUniqueOrThrow({ where: { membershipId_dateKey: { membershipId: input.membershipId, dateKey } } });
    return standing(row);
  }
  return { created: true, dateKey, status, checkedInAt: input.at, late, duty: closed };
}

/** "I'm in": present, or late after the grace; a second time in the day is a no-op that says what stands; on a closed day a college keeps it as duty and a school refuses. */
export async function checkIn(ctx: ActiveContext): Promise<{ status: StaffAttendanceStatus; checkedInAt: Date; late: boolean; duty: boolean }> {
  const caller = staff(ctx);
  const r = await recordStaffCheckIn({ schoolId: caller.schoolId, membershipId: caller.membershipId, at: new Date(), byUserId: caller.user.id });
  if (r.created) await audit({ schoolId: caller.schoolId, actorUserId: caller.user.id, action: "staffAttendance.checkIn", targetType: "Membership", targetId: caller.membershipId, meta: { dateKey: r.dateKey, late: r.late, ...(r.duty ? { duty: true } : {}) } });
  return { status: r.status, checkedInAt: r.checkedInAt, late: r.late, duty: r.duty };
}

type Tally = { present: number; late: number; halfDay: number; absent: number; onLeave: number; unmarked: number; workingDays: number; workingDaysInMonth: number; percent: number | null; overWorkingDays?: { daysIn: number; workingDays: number; unmarked: number; percent: number | null }; dutyDays?: number };

/** What the councils for medicine, dentistry, Ayurveda and homoeopathy ask of teaching staff, over working days (STAFF-08). A check only: they count from their own attendance system. */
const COUNCIL_MINIMUM_PERCENT = 75;
async function councilMinimumOf(schoolId: string, kind: string): Promise<number | undefined> {
  return isCollegeKind(kind) && (await hasStream(schoolId, "HEALTH_SCIENCES")) ? COUNCIL_MINIMUM_PERCENT : undefined;
}
/** The day each person joined, where a record of theirs says one: the working days before it are not theirs. */
async function joinedDays(schoolId: string, membershipIds?: string[]): Promise<Map<string, string>> {
  const rows = await db.membership.findMany({ where: { schoolId, ...(membershipIds ? { id: { in: membershipIds } } : {}), OR: [{ staffRecord: { is: { joinedOn: { not: null } } } }, { facultyRecord: { is: { joinedOn: { not: null } } } }] }, select: { id: true, staffRecord: { select: { joinedOn: true } }, facultyRecord: { select: { joinedOn: true } } } });
  return new Map(rows.map((r) => [r.id, joiningDay(r.facultyRecord?.joinedOn, r.staffRecord?.joinedOn)!]));
}

/**
 * The counts over the open teaching days up to `upTo` (today, or the
 * person's last day), so present + late + halfDay + absent + onLeave +
 * unmarked = workingDays; `workingDaysInMonth` is the whole month's count.
 *
 * `percent` is of the days marked, leave and unmarked days left out. A college
 * (`college`) is also given the days in over every working day, leave and
 * unmarked days counted in it, from the day the person joined: what a council
 * asks about, where twelve days in of twenty-five is not 100 (STAFF-08). A
 * day before they joined that nobody marked is in no figure of theirs, so the
 * unmarked days beside the two percentages are the same days. The days in on
 * which the college was closed are counted apart, in `dutyDays`.
 */
function tally(days: string[], closedDays: Set<string>, rows: Map<string, StaffAttendanceStatus>, leave: (d: string) => boolean, upTo: string, week: readonly number[], college?: { joined: string | undefined }): Tally {
  const t = { present: 0, late: 0, halfDay: 0, absent: 0, onLeave: 0, unmarked: 0, workingDays: 0, workingDaysInMonth: 0 };
  const over = { daysIn: 0, workingDays: 0, unmarked: 0 };
  let dutyDays = 0;
  for (const d of days) {
    if (!isTeachingDay(d, week) || closedDays.has(d)) {
      if (d <= upTo && IN.includes(rows.get(d) ?? "")) dutyDays += 1;
      continue;
    }
    t.workingDaysInMonth += 1;
    if (d > upTo) continue;
    const s = rows.get(d) ?? (leave(d) ? "ON_LEAVE" : null);
    if (!s && college?.joined && d < college.joined) continue;
    t.workingDays += 1;
    if (s === "PRESENT") t.present += 1;
    else if (s === "LATE") t.late += 1;
    else if (s === "HALF_DAY") t.halfDay += 1;
    else if (s === "ABSENT") t.absent += 1;
    else if (s === "ON_LEAVE") t.onLeave += 1;
    else t.unmarked += 1;
    if (college?.joined && d < college.joined) continue;
    over.workingDays += 1;
    if (s === "PRESENT" || s === "LATE") over.daysIn += 1;
    else if (s === "HALF_DAY") over.daysIn += 0.5;
    else if (!s) over.unmarked += 1;
  }
  const marked = t.present + t.late + t.halfDay + t.absent;
  return { ...t, percent: marked === 0 ? null : Math.round(((t.present + t.late + t.halfDay * 0.5) / marked) * 100), ...(college ? { overWorkingDays: { ...over, percent: over.workingDays === 0 ? null : Math.round((over.daysIn / over.workingDays) * 100) }, dutyDays } : {}) };
}

async function closedDaysIn(schoolId: string, days: string[], week: readonly number[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const d of days) if (isTeachingDay(d, week) && (await closedOn(schoolId, d)).closed) out.add(d);
  return out;
}

/** The month, person by person, for the office. */
export async function staffMonth(ctx: ActiveContext, month?: string): Promise<StaffMonthView> {
  const caller = office(ctx);
  const school = await schoolOf(caller.schoolId);
  const today = todayKey(school.timezone);
  const thisMonth = today.slice(0, 7);
  const m = month && MONTH_KEY.test(month) && month <= thisMonth ? month : thisMonth;
  const days = daysOf(m);
  const week = parseTeachingDays(school.teachingDays);
  const [members, rows, closedDays, leave] = await Promise.all([
    staffMembers(caller.schoolId, zonedStartOfDay(days[0]!, school.timezone)),
    db.staffAttendance.findMany({ where: { schoolId: caller.schoolId, dateKey: { gte: days[0]!, lte: days[days.length - 1]! } }, select: { membershipId: true, dateKey: true, status: true } }),
    closedDaysIn(caller.schoolId, days, week),
    leaveDays(caller, days[0]!, days[days.length - 1]!),
  ]);
  const byMember = new Map<string, Map<string, StaffAttendanceStatus>>();
  for (const r of rows) (byMember.get(r.membershipId) ?? byMember.set(r.membershipId, new Map()).get(r.membershipId)!).set(r.dateKey, r.status as StaffAttendanceStatus);
  const joined = isCollegeKind(school.kind) ? await joinedDays(caller.schoolId) : null;
  const councilMinimum = await councilMinimumOf(caller.schoolId, school.kind);
  const next = shiftMonth(m, 1);
  const open = days.filter((d) => isTeachingDay(d, week) && !closedDays.has(d));
  // A person who left during the month is counted to their last day, in the school's zone.
  const lastDay = (mem: { leftAt: Date | null }) => (mem.leftAt ? dateKeyInZone(mem.leftAt, school.timezone) : today);
  return {
    month: m,
    previousMonth: shiftMonth(m, -1),
    nextMonth: next <= thisMonth ? next : null,
    workingDays: open.filter((d) => d <= today).length,
    workingDaysInMonth: open.length,
    ...(councilMinimum ? { councilMinimum } : {}),
    rows: members.map((mem) => ({ membershipId: mem.id, name: mem.user.preferredName ?? mem.user.name, role: mem.role, ...tally(days, closedDays, byMember.get(mem.id) ?? new Map(), (d) => leave.get(d)?.has(mem.id) ?? false, lastDay(mem) < today ? lastDay(mem) : today, week, joined ? { joined: joined.get(mem.id) } : undefined) })),
  };
}

/** My own month, with today's state and whether "I'm in" is still open. */
export async function myStaffAttendance(ctx: ActiveContext, month?: string): Promise<MyStaffAttendanceView> {
  const caller = staff(ctx);
  const school = await schoolOf(caller.schoolId);
  const today = todayKey(school.timezone);
  const thisMonth = today.slice(0, 7);
  const m = month && MONTH_KEY.test(month) && month <= thisMonth ? month : thisMonth;
  const days = daysOf(m);
  const week = parseTeachingDays(school.teachingDays);
  const [rows, closedDays, leave, todayRow, todayClosure, record, punchedOut] = await Promise.all([
    db.staffAttendance.findMany({ where: { membershipId: caller.membershipId, dateKey: { gte: days[0]!, lte: days[days.length - 1]! } } }),
    closedDaysIn(caller.schoolId, days, week),
    ownLeaveDays(caller, days[0]!, days[days.length - 1]!),
    db.staffAttendance.findUnique({ where: { membershipId_dateKey: { membershipId: caller.membershipId, dateKey: today } }, select: { status: true, source: true } }),
    closedOn(caller.schoolId, today),
    db.staffRecord.findUnique({ where: { membershipId: caller.membershipId }, select: { checkInMinute: true } }),
    lastPunchesOut(school, { schoolId: caller.schoolId, membershipId: caller.membershipId }, days[0]!, days[days.length - 1]!),
  ]);
  const todayClosed = !todayClosure.teachingDay || todayClosure.closed;
  const own = ownStart(school, record?.checkInMinute);
  const byDay = new Map(rows.map((r) => [r.dateKey, r]));
  const statuses = new Map(rows.map((r) => [r.dateKey, r.status as StaffAttendanceStatus]));
  const leaveOn = (d: string) => leave.get(d)?.has(caller.membershipId) ?? false;
  const next = shiftMonth(m, 1);
  const joined = isCollegeKind(school.kind) ? await joinedDays(caller.schoolId, [caller.membershipId]) : null;
  // The councils ask it of teachers; an accounts officer's own page has no such line.
  const councilMinimum = caller.role === "FACULTY" || caller.role === "HOD" ? await councilMinimumOf(caller.schoolId, school.kind) : undefined;
  const todayStatus = todayRow ? statusOf(todayRow, onDuty(school, todayClosed, todayRow.status)) : leaveOn(today) ? ("ON_LEAVE" as const) : null;
  const joinedOn = joined?.get(caller.membershipId);
  return {
    month: m,
    previousMonth: shiftMonth(m, -1),
    nextMonth: next <= thisMonth ? next : null,
    today,
    todayStatus,
    canCheckIn: !todayRow && (!todayClosed || isCollegeKind(school.kind)),
    checkInMinute: school.staffCheckInMinute,
    lateGraceMinutes: school.staffLateGraceMinutes,
    ...(own === null ? {} : { ownCheckInMinute: own }),
    ...(councilMinimum ? { councilMinimum } : {}),
    summary: tally(days, closedDays, statuses, leaveOn, today, week, joined ? { joined: joinedOn } : undefined),
    days: days
      // A day before the person joined is listed only where somebody marked it, so the list and the count agree.
      .filter((d) => d <= today && (!joinedOn || d >= joinedOn || byDay.has(d) || leaveOn(d)))
      .reverse()
      .map((d) => {
        const row = byDay.get(d);
        const closed = !isTeachingDay(d, week) || closedDays.has(d);
        const duty = onDuty(school, closed, row?.status);
        const lastOutAt = punchedOut.get(`${caller.membershipId}:${d}`);
        return {
          dateKey: d,
          status: row ? statusOf(row, duty) : leaveOn(d) ? ("ON_LEAVE" as const) : null,
          source: row ? (row.source as "OFFICE" | "SELF") : leaveOn(d) ? ("LEAVE" as const) : null,
          checkedInAt: row?.checkedInAt?.toISOString() ?? null,
          note: row?.note ?? null,
          closed,
          ...(duty ? { duty } : {}),
          ...(lastOutAt ? { lastOutAt } : {}),
        };
      }),
  };
}

/**
 * The month as CSV rows: a person per row, a day per column, for the office's
 * file. A column only for the days the tallies count — open teaching days up
 * to today, never a Sunday or a closing holiday — so the day cells and the
 * count columns beside them agree; a person who left during the month has
 * their row, with nothing after their last day. A college's file ends with the
 * days in on closed days, which are in no other column, and with the figures the page shows over working days: a
 * blank day cell is a day nobody marked.
 */
export async function staffMonthCsvRows(ctx: ActiveContext, month?: string): Promise<{ month: string; headers: string[]; rows: Record<string, string | number>[] }> {
  const caller = office(ctx);
  const view = await staffMonth(ctx, month);
  const school = await schoolOf(caller.schoolId);
  const today = todayKey(school.timezone);
  const week = parseTeachingDays(school.teachingDays);
  const all = daysOf(view.month);
  const closedDays = await closedDaysIn(caller.schoolId, all, week);
  const days = all.filter((d) => d <= today && isTeachingDay(d, week) && !closedDays.has(d));
  const marks = days.length ? await db.staffAttendance.findMany({ where: { schoolId: caller.schoolId, dateKey: { in: days } }, select: { membershipId: true, dateKey: true, status: true } }) : [];
  const leave = days.length ? await leaveDays(caller, days[0]!, days[days.length - 1]!) : new Map<string, Set<string>>();
  const byKey = new Map(marks.map((r) => [`${r.membershipId}:${r.dateKey}`, r.status]));
  const short: Record<string, string> = { PRESENT: "P", LATE: "L", HALF_DAY: "H", ABSENT: "A", ON_LEAVE: "LV" };
  // The tally stops at the person's last day; so does their row.
  const left = await db.membership.findMany({ where: { id: { in: view.rows.map((r) => r.membershipId) }, leftAt: { not: null } }, select: { id: true, leftAt: true } });
  const lastDay = new Map(left.map((m) => [m.id, dateKeyInZone(m.leftAt!, school.timezone)]));
  const college = isCollegeKind(school.kind);
  const rows = view.rows.map((r) => {
    const row: Record<string, string | number> = { name: r.name, role: r.role };
    const last = lastDay.get(r.membershipId);
    for (const d of days) row[d] = last && d > last ? "" : (short[byKey.get(`${r.membershipId}:${d}`) ?? (leave.get(d)?.has(r.membershipId) ? "ON_LEAVE" : "")] ?? "");
    row.present = r.present;
    row.late = r.late;
    row.half_day = r.halfDay;
    row.absent = r.absent;
    row.on_leave = r.onLeave;
    if (college) {
      row.duty_days = r.dutyDays ?? 0;
      row.unmarked = r.overWorkingDays?.unmarked ?? 0;
      row.working_days = r.overWorkingDays?.workingDays ?? 0;
      row.percent_of_working_days = r.overWorkingDays?.percent ?? "";
    }
    return row;
  });
  return { month: view.month, headers: ["name", "role", ...days, "present", "late", "half_day", "absent", "on_leave", ...(college ? ["duty_days", "unmarked", "working_days", "percent_of_working_days"] : [])], rows };
}
