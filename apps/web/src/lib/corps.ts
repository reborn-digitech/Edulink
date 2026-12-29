import "server-only";
import { academicYearOf, academicYearWindow, NSS_HOURS_PER_YEAR, type ActivityDetailSave, type CorpsCode, type CorpsDesk, type DutyCode } from "@edulink/contracts";
import { db } from "./db";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { todayKey } from "./dates";
import { AccessError } from "./access-error";
import { deskCaller } from "./duty-desks";
import { named, ofUnit, takeOffRegister } from "./iqac-facts/activities";
import { assertLastDay, closingOf, correct, detailAfter, detailToStore, headCount, namedOn, readDetail, RECORD_AND_HOUR, versionOf, whileOpen } from "./activity-record";
import { currentRecordsYear } from "./stream-records";
import { corpsLeftOn, corpsSummary } from "./stream-summaries";
import type { ActiveContext } from "./session";

/**
 * NSS AND NCC (the NSS programme officer's and the NCC officer's desks,
 * 5 October 2026). A unit's enrolled students (CorpsEnrolment: when they
 * joined and, once they leave, when) and its activities — IQAC Activity rows
 * of kind NSS or NCC, so the IQAC's register and criterion 3.6's count keep
 * reading them, with the hours each participant earned and whether it was a
 * camp. The hours per student are worked out on read (stream-summaries.ts
 * `corpsSummary`); nothing derived is stored.
 *
 * The officer (a FACULTY or HOD holding NSS_OFFICER or NCC_OFFICER) and the
 * office write; the head reads. Under module IQAC, the activity register's.
 * Only enrolled students may be named on an activity. Leaving the college ends
 * the place in the unit on the same day (corpsLeftOn): such a student is off
 * the roll and its count, and stays in the history with the day they left.
 */

const DUTY: Record<CorpsCode, DutyCode> = { NSS: "NSS_OFFICER", NCC: "NCC_OFFICER" };
const nameOf = (u: { name: string; preferredName: string | null }) => u.preferredName ?? u.name;

/** The desk for this year, or for one that is over: its activities, and those who were in the unit in it, the ones who left it that year among them. */
export async function corpsDesk(ctx: ActiveContext, corps: CorpsCode, asked?: number): Promise<CorpsDesk> {
  const c = await deskCaller(ctx, DUTY[corps], "IQAC");
  const school = await db.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { timezone: true } });
  const thisYear = currentRecordsYear(school.timezone);
  const year = asked ?? thisYear;
  if (year > thisYear) throw new RuleRefusal("iqac.countedRefuseYear", 422, undefined, "year");
  const current = year === thisYear;
  const w = academicYearWindow(year);
  const [rows, students, activities, summary, first, closed] = await Promise.all([
    db.corpsEnrolment.findMany({ where: { schoolId: c.schoolId, corps }, orderBy: { enrolledOn: "asc" }, select: { studentMembershipId: true, unit: true, enrolledOn: true, leftOn: true, student: { select: { leftAt: true, user: { select: { name: true, preferredName: true } } } } } }),
    db.membership.findMany({ where: { schoolId: c.schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null }, take: 2000, select: { id: true, user: { select: { name: true, preferredName: true } } } }),
    db.activity.findMany({ where: { schoolId: c.schoolId, kind: corps, at: { gte: w.from, lte: w.to } }, orderBy: [{ at: "desc" }, { id: "desc" }], select: RECORD_AND_HOUR }),
    corpsSummary(c.schoolId, corps, year),
    db.activity.findFirst({ where: { schoolId: c.schoolId, kind: corps }, orderBy: { at: "asc" }, select: { at: true } }),
    closingOf(c.schoolId),
  ]);
  const everybody = rows.map((e) => ({ studentMembershipId: e.studentMembershipId, name: nameOf(e.student.user), unit: e.unit, enrolledOn: e.enrolledOn, leftOn: corpsLeftOn(e, school.timezone) }));
  // In a year that is over, who left only after it was in the unit to its end.
  const roll = current ? everybody : everybody.filter((e) => e.enrolledOn <= w.to && (e.leftOn === null || e.leftOn >= w.from)).map((e) => ({ ...e, leftOn: e.leftOn !== null && e.leftOn > w.to ? null : e.leftOn }));
  const firstDay = [rows[0]?.enrolledOn, first?.at].filter((d): d is string => d !== undefined).sort()[0];
  const firstYear = Math.min(firstDay ? academicYearOf(firstDay) : thisYear, thisYear);
  const hoursBy = new Map(summary.perStudent.map((s) => [s.studentMembershipId, s.hours]));
  return {
    corps,
    year,
    canEdit: c.role === "ADMIN" || c.holder,
    enrolled: roll.flatMap(({ leftOn, ...e }) => (leftOn === null ? [{ ...e, hours: hoursBy.get(e.studentMembershipId) ?? 0 }] : [])).sort((a, b) => a.name.localeCompare(b.name)),
    left: roll.flatMap((e) => (e.leftOn === null ? [] : [{ ...e, leftOn: e.leftOn, hours: hoursBy.get(e.studentMembershipId) ?? 0 }])).sort((a, b) => b.leftOn.localeCompare(a.leftOn) || a.name.localeCompare(b.name)),
    students: students.map((s) => ({ membershipId: s.id, name: nameOf(s.user) })).sort((a, b) => a.name.localeCompare(b.name)),
    activities: activities.map((a) => ({ id: a.id, title: a.title, at: a.at, hours: a.hours ?? 0, camp: a.camp, participants: Math.max(a.participants, namedOn(a).length), nationalDay: a.theme === "NATIONAL_DAY", participantIds: namedOn(a), endsOn: a.endsOn, detail: readDetail(a.detailJson).detail, version: versionOf(a), ...closed(a) })),
    summary,
    hoursPerYear: NSS_HOURS_PER_YEAR,
    years: Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i),
    current,
  };
}

async function writer(ctx: ActiveContext, corps: CorpsCode) {
  const c = await deskCaller(ctx, DUTY[corps], "IQAC", ["ADMIN"]);
  const school = await db.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { timezone: true } });
  return { ...c, today: todayKey(school.timezone), timezone: school.timezone };
}

/**
 * THE DAYS A UNIT'S RECORDS MAY CARRY (A3-S-15, audit of 5 October 2026):
 * an activity is not in the future and a leaving day has come (a leaving day
 * ahead would take the student off the unit at once, since the desk reads a
 * set `leftOn` as gone); and no day is before a named student's programme
 * began (the June of their entry year), nor, for an activity naming nobody
 * with a programme seat, before the previous academic year (the desk shows
 * the year's register; last year's late entries still fit).
 */
async function assertCorpsDay(schoolId: string, timezone: string, day: string, studentIds: readonly string[], field: string): Promise<void> {
  const seats = studentIds.length ? await db.studentProgramme.findMany({ where: { schoolId, studentMembershipId: { in: [...studentIds] } }, select: { entryYear: true } }) : [];
  if (seats.length) {
    const latestStart = seats.map((s) => academicYearWindow(s.entryYear).from).sort().at(-1)!;
    if (day < latestStart) throw new RuleRefusal("duties.corps.refuseBeforeProgramme", 422, undefined, field);
    return;
  }
  if (day < academicYearWindow(currentRecordsYear(timezone) - 1).from) throw new RuleRefusal("duties.corps.refuseTooEarly", 422, undefined, field);
}

async function assertStudents(schoolId: string, ids: readonly string[], field: string) {
  const n = await db.membership.count({ where: { id: { in: [...ids] }, schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null } });
  if (n !== ids.length) throw new RuleRefusal("duties.corps.refuseStudent", 422, undefined, field);
}

/**
 * Students enrolled in the unit on the day they joined (`enrolledOn`, today when not given; not ahead, not before the
 * programme began), one who had left enrolled again; idempotent for one already in. Since an activity is checked
 * against the enrolment on its own day (TA-380), the joining day is what lets a volunteer entered late be credited the
 * camps they went to: a re-enrolment keeps the first joining day rather than overwriting it (the earlier spell's
 * activities and year stay theirs; the gap between spells is not held, which would need a row per spell), and an
 * earlier day given for one already in moves their joining day back.
 */
export async function enrolInCorps(ctx: ActiveContext, corps: CorpsCode, input: { studentMembershipIds: string[]; unit: string; enrolledOn?: string }): Promise<{ count: number }> {
  const c = await writer(ctx, corps);
  const ids = [...new Set(input.studentMembershipIds)];
  await assertStudents(c.schoolId, ids, "studentMembershipIds");
  const day = input.enrolledOn ?? c.today;
  if (input.enrolledOn !== undefined) {
    if (input.enrolledOn > c.today) throw new RuleRefusal("duties.corps.refuseJoinFuture", 422, undefined, "enrolledOn");
    await assertCorpsDay(c.schoolId, c.timezone, input.enrolledOn, ids, "enrolledOn");
  }
  let count = 0;
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    for (const id of ids) {
      const had = await tx.corpsEnrolment.findUnique({ where: { corps_studentMembershipId: { corps, studentMembershipId: id } }, select: { leftOn: true, enrolledOn: true } });
      if (had && had.leftOn === null) {
        if (input.enrolledOn === undefined || input.enrolledOn >= had.enrolledOn) continue;
        await tx.corpsEnrolment.update({ where: { corps_studentMembershipId: { corps, studentMembershipId: id } }, data: { enrolledOn: input.enrolledOn } });
        count += 1;
        continue;
      }
      const joined = had && had.enrolledOn < day ? had.enrolledOn : day;
      await tx.corpsEnrolment.upsert({ where: { corps_studentMembershipId: { corps, studentMembershipId: id } }, create: { schoolId: c.schoolId, corps, studentMembershipId: id, unit: input.unit.trim(), enrolledOn: day, createdByUserId: c.userId }, update: { unit: input.unit.trim(), enrolledOn: joined, leftOn: null } });
      count += 1;
    }
  });
  if (count) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.corps.enrol", targetType: "School", targetId: c.schoolId, meta: { corps, count } });
  return { count };
}

/** Students leaving the unit on a day (not before they joined). */
export async function leaveCorps(ctx: ActiveContext, corps: CorpsCode, input: { studentMembershipIds: string[]; on: string }): Promise<{ count: number }> {
  const c = await writer(ctx, corps);
  const ids = [...new Set(input.studentMembershipIds)];
  const rows = await db.corpsEnrolment.findMany({ where: { schoolId: c.schoolId, corps, leftOn: null, studentMembershipId: { in: ids } }, select: { id: true, enrolledOn: true } });
  if (rows.length !== ids.length) throw new RuleRefusal("duties.corps.refuseNotEnrolled", 422, undefined, "studentMembershipIds");
  if (rows.some((r) => input.on < r.enrolledOn)) throw new RuleRefusal("duties.corps.refuseLeaveDay", 422, undefined, "on");
  if (input.on > c.today) throw new RuleRefusal("duties.corps.refuseLeaveFuture", 422, undefined, "on");
  await assertCorpsDay(c.schoolId, c.timezone, input.on, ids, "on");
  const done = await db.corpsEnrolment.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { leftOn: input.on } });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.corps.leave", targetType: "School", targetId: c.schoolId, meta: { corps, count: done.count } });
  return { count: done.count };
}

type CorpsActivityInput = { title: string; at: string; hours: number; camp: boolean; participantMembershipIds: string[]; nationalDay?: boolean; endsOn?: string | null; detail?: ActivityDetailSave };

/** An activity's day has come, and so has its last, as its students are given the hours of all of it; and every one of `asked` was enrolled on the day. `stays`: the day it stands on already. */
async function assertCorpsActivity(c: Awaited<ReturnType<typeof writer>>, corps: CorpsCode, at: string, endsOn: string | null | undefined, asked: readonly string[], stays?: string): Promise<void> {
  if (at > c.today) throw new RuleRefusal("duties.corps.refuseFutureDay", 422, undefined, "at");
  assertLastDay(at, endsOn);
  if (endsOn && endsOn > c.today) throw new RuleRefusal("duties.corps.refuseEndsFuture", 422, undefined, "endsOn");
  if (asked.length || at !== stays) await assertCorpsDay(c.schoolId, c.timezone, at, asked, "at");
  if (!asked.length) return;
  // Enrolled on the activity's day (TA-380), not today: a volunteer who has since left is credited the camp they went
  // to, and one who joined after it is not.
  const rows = await db.corpsEnrolment.findMany({ where: { schoolId: c.schoolId, corps, studentMembershipId: { in: [...asked] }, enrolledOn: { lte: at } }, select: { leftOn: true, student: { select: { leftAt: true } } } });
  const enrolled = rows.filter((r) => (corpsLeftOn(r, c.timezone) ?? at) >= at).length;
  if (enrolled === asked.length) return;
  // One never enrolled is told so; one enrolled, but not on that day, is told to enrol with the day they joined.
  const ever = await db.corpsEnrolment.count({ where: { schoolId: c.schoolId, corps, studentMembershipId: { in: [...asked] } } });
  throw new RuleRefusal(ever === asked.length ? "duties.corps.refuseNotEnrolledOn" : "duties.corps.refuseNotEnrolled", 422, undefined, "participantMembershipIds");
}

/** Hours are added line by line, so a second line of one activity would give its students the hours twice. Asked and written under one lock, as two may press at once. */
async function assertOnlyOne(tx: typeof db, schoolId: string, corps: CorpsCode, a: { title: string; at: string }, self?: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`corps-activity:${schoolId}:${corps}`}))`;
  const thatDay = await tx.activity.findMany({ where: { schoolId, kind: corps, at: a.at, ...(self ? { id: { not: self } } : {}) }, select: { kind: true, title: true, hours: true } });
  if (thatDay.some((x) => ofUnit(x) && named(x.title) === named(a.title))) throw new RuleRefusal("duties.corps.refuseSameActivity", 409, undefined, "title");
}

const corpsColumns = (input: CorpsActivityInput, ids: string[]) => ({ title: input.title.trim(), at: input.at, participantIdsJson: JSON.stringify(ids), hours: input.hours, camp: input.camp, theme: input.nationalDay ? "NATIONAL_DAY" : null });

/** An activity of the unit — on a day not in the future, every participant enrolled on that day — written as the IQAC register's Activity row of that kind. */
export async function addCorpsActivity(ctx: ActiveContext, corps: CorpsCode, input: CorpsActivityInput): Promise<{ id: string }> {
  const c = await writer(ctx, corps);
  const ids = [...new Set(input.participantMembershipIds)];
  await assertCorpsActivity(c, corps, input.at, input.endsOn, ids);
  const participants = headCount(ids.length, ids.length, input.detail, "iqac.activityDetail.refuseHeadsUnit");
  const row = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await assertOnlyOne(tx, c.schoolId, corps, input);
    return tx.activity.create({ data: { schoolId: c.schoolId, kind: corps, ...corpsColumns(input, ids), participants, endsOn: input.endsOn ?? null, detailJson: detailToStore(input.detail ?? {}, ids), createdByUserId: c.userId }, select: { id: true } });
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.corps.activity", targetType: "Activity", targetId: row.id, meta: { corps, at: input.at, participants: ids.length, hours: input.hours, camp: input.camp } });
  return row;
}

/** Correct an activity of the unit, and with it the hours its students have from it, while the years it was and will be in are open (activity-record.ts). Where the day stays, those named already are not asked about again. */
export async function updateCorpsActivity(ctx: ActiveContext, corps: CorpsCode, activityId: string, input: CorpsActivityInput & { version: string }): Promise<{ id: string }> {
  const c = await writer(ctx, corps);
  const was = await db.activity.findFirst({ where: { id: activityId, schoolId: c.schoolId, kind: corps }, select: RECORD_AND_HOUR });
  if (!was || !ofUnit(was)) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  const ids = [...new Set(input.participantMembershipIds)];
  const already = new Set(input.at === was.at ? namedOn(was) : []);
  const endsOn = input.endsOn === undefined ? was.endsOn : input.endsOn;
  await assertCorpsActivity(c, corps, input.at, endsOn, ids.filter((id) => !already.has(id)), was.at);
  const participants = headCount(ids.length, ids.length, input.detail ?? readDetail(was.detailJson).detail, "iqac.activityDetail.refuseHeadsUnit");
  await whileOpen(c.schoolId, was.createdAt, [was.at, input.at], async (tx) => {
    await assertOnlyOne(tx, c.schoolId, corps, input, was.id);
    const fields = await correct(tx, c.schoolId, was, input.version, { ...corpsColumns(input, ids), participants, endsOn, detailJson: detailAfter(input.detail, was.detailJson, ids) });
    if (fields.length) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.corps.change", targetType: "Activity", targetId: was.id, meta: { corps, at: input.at, fields } }, tx);
  });
  return { id: was.id };
}

/** Take off an activity of the unit entered wrongly: the hours it gave its students go with it. One the IQAC wrote on its register, without hours, is removed there. */
export async function removeCorpsActivity(ctx: ActiveContext, corps: CorpsCode, activityId: string): Promise<{ id: string }> {
  const c = await writer(ctx, corps);
  const a = await db.activity.findFirst({ where: { id: activityId, schoolId: c.schoolId, kind: corps }, select: { id: true, kind: true, at: true, participants: true, hours: true, createdAt: true } });
  if (!a || !ofUnit(a)) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  await whileOpen(c.schoolId, a.createdAt, [a.at], (tx) => takeOffRegister(c, a, "duties.corps.remove", tx));
  return { id: a.id };
}
