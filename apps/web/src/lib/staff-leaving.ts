import "server-only";
import { STAFF_LEAVING_REASONS, type StaffLeavingReason } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { AccessError } from "./tenancy";
import { dateKeyInZone, isDateKey, momentOfDay, todayKey } from "./dates";
import { isCollegeKind } from "./institution";
import { schoolZone } from "./school-zone";
import { notify } from "./notify";
import { dayKeyOf } from "./joining-day";
import { SCHOOL_STAFF_ROLES } from "./staff-records";
import { guidedBy } from "./academics-tracks";
import { claimsOfLeaver } from "./activity-points";
import { tellToGuideInstead } from "./open-guiding";
import { openTeaching, teachingOf, tellToTeachInstead, type OpenTeaching } from "./open-teaching";
import { pointsOfLeaver, tellToNameAnother } from "./approval-points";
import { emptyPostOf, tellVacant, type EmptiedPost } from "./staff-posts";
import { datesOfLeaver, tellDatesToNameAnother } from "./college-dates";
import { actionsOfLeaver, tellActionsToNameAnother } from "./quality-plan";
import type { ActiveContext } from "./session";
import type { TranslationKey } from "./i18n/dictionary";

/**
 * A MEMBER OF STAFF'S LEAVING — TA-046, the owner's decision of 14 November 2026 (option 1).
 *
 * The office records a member of staff's last working day with a coded reason (STAFF_LEAVING_REASONS). That writes
 * `Membership.leftAt`, which every query resolving who somebody is reads, so access ends; payroll's roll for a month
 * takes everyone whose leaving day falls in it and pays them up to that day (payroll.ts `rollFor`, `lossOfPay`).
 *
 * ACCESS ENDS AFTER THAT DAY. A last day already past is recorded at once. Today or a later day is kept in the same
 * row a pupil's later last day is kept in (ScheduledDeparture), with the staff code as its reason: they keep access
 * through it, and the night job (`runDueDepartures`) records it the morning after through `writeStaffLeaving`.
 * Payroll reads a kept day as the leaving day, so a run drawn before that morning already pays up to it.
 *
 * Staff get no leaving certificate (school-record.ts refuses one for anyone but a pupil); the office's own leaving
 * is recorded by another admin, and the last admin is refused, as a pause is. So is a college's last principal, as in
 * membership.ts (TA-192): with none the office is the head, and would read the cases of an emptied committee, which the
 * owner gave to the "Principal only" (23 December 2026). The next principal is added first. A school's is recorded as before.
 */
export type StaffLeavingInput = { lastDay: string; reason: string };
export type StaffLeavingOutcome = { ok: true; leftOn: string | null; scheduledFor: string | null } | { ok: false; errorKey: TranslationKey };

type Tx = typeof db;

/**
 * Whom the step is offered to and taken for: a member of staff (SCHOOL_STAFF_ROLES), never a pupil, a guardian, an
 * alumnus or a row with no role. The directory's row menu reads it, so the step is not offered where it is refused.
 */
export function offersStaffLeaving(role: string | null | undefined): boolean {
  return typeof role === "string" && (SCHOOL_STAFF_ROLES as readonly string[]).includes(role);
}

/**
 * Whether the institution is the Government's, by the "Management" the office gives under Filings, as payroll reads it:
 * the Code on Wages 2019, s. 25 leaves it out of the chapter that pays a leaver in full within two working days. With
 * no management given nobody can know, and the sentence itself says whom it leaves out.
 */
export const isGovernmentInstitution = (managementType: string | null | undefined): boolean => managementType === "GOVT" || managementType === "CENTRAL_GOVT";

/** The leaving day as an instant: noon UTC of the day, which reads as that day in every zone a school keeps. */
export const leavingInstant = (dayKey: string) => momentOfDay(dayKey);

/** Whether this is a college's principal with no other active one beside them. */
async function onlyHeadOfCollege(client: Pick<Tx, "school" | "membership">, schoolId: string, m: { id: string; role: string }): Promise<boolean> {
  if (m.role !== "PRINCIPAL" || !isCollegeKind((await client.school.findUnique({ where: { id: schoolId }, select: { kind: true } }))?.kind)) return false;
  return (await client.membership.count({ where: { schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null, id: { not: m.id } } })) === 0;
}

class Refused extends Error {
  constructor(public readonly key: TranslationKey) {
    super(key);
  }
}

/**
 * The one writer of a member of staff's leftAt: in one transaction, under the school's row lock (the lock pauses
 * take, so two admins cannot end each other's access at once), the membership's leftAt, any kept day cleared, and
 * the audit row. Refused (nothing written) for somebody not on the staff, already left, the school's last admin, or a college's last principal.
 */
export async function writeStaffLeaving(input: { schoolId: string; membershipId: string; lastDay: string; reason: StaffLeavingReason; actorUserId: string; via?: string }): Promise<StaffLeavingOutcome> {
  // A council's points that named them are nobody's now, and the office is told to name another (24 Dec 2026).
  let points = 0;
  // So are the students' claims for activity points that waited for them; a research student they guide is the office's to give another (29 Dec 2026).
  let claims = 0;
  let guided = 0;
  // The sanctioned post they held stands vacant from the next day (26 Dec 2026).
  let post: EmptiedPost | null = null;
  let dates = 0;
  let actions = 0;
  // The courses, batches and hours still in their name are the office's to give to another teacher (29 Dec 2026).
  let teaching: OpenTeaching | undefined;
  const today = todayKey(await schoolZone(input.schoolId));
  try {
    await db.$tenantTransaction(async (raw) => {
      const tx = raw as Tx;
      await tx.$queryRaw`SELECT id FROM "School" WHERE id = ${input.schoolId} FOR UPDATE`;
      const target = await tx.membership.findFirst({ where: { id: input.membershipId, schoolId: input.schoolId }, select: { id: true, role: true, status: true, leftAt: true } });
      if (!target) throw new Refused("refusal.personNotHere");
      if (!offersStaffLeaving(target.role)) throw new Refused("refusal.onlyStaffLeaves");
      if (target.leftAt) throw new Refused("refusal.alreadyLeft");
      if (target.role === "ADMIN") {
        const others = await tx.membership.count({ where: { schoolId: input.schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null, id: { not: target.id } } });
        if (others === 0) throw new Refused("refusal.onlyAdminLeft");
      }
      if (await onlyHeadOfCollege(tx, input.schoolId, target)) throw new Refused("refusal.onlyHeadLeaves");
      // Conditional on nobody having written it meanwhile.
      const written = await tx.membership.updateMany({ where: { id: target.id, leftAt: null }, data: { leftAt: leavingInstant(input.lastDay) } });
      if (written.count !== 1) throw new Refused("refusal.alreadyLeft");
      await tx.scheduledDeparture.deleteMany({ where: { membershipId: target.id, schoolId: input.schoolId } });
      points = await pointsOfLeaver(tx, input.schoolId, target.id);
      post = await emptyPostOf(tx, input.schoolId, target.id, input.lastDay, input.reason);
      claims = await claimsOfLeaver(tx, input.schoolId, target.id);
      guided = await guidedBy(tx, input.schoolId, target.id);
      dates = await datesOfLeaver(tx, input.schoolId, target.id);
      actions = await actionsOfLeaver(tx, input.schoolId, target.id);
      teaching = (await openTeaching(input.schoolId, [target.id], { tx, today })).get(target.id);
      await audit({ schoolId: input.schoolId, actorUserId: input.actorUserId, action: "staff.leave", targetType: "Membership", targetId: target.id, meta: { lastDay: input.lastDay, reason: input.reason, role: target.role, wasPaused: target.status === "SUSPENDED", ...(points ? { pointsToName: points } : {}), ...(claims ? { claimsToDecide: claims } : {}), ...(guided ? { researchStudents: guided } : {}), ...(dates ? { datesToName: dates } : {}), ...(actions ? { actionsToName: actions } : {}), ...(teaching ? { teachingToName: teachingOf(teaching) } : {}), ...(input.via ? { via: input.via } : {}) } }, tx);
    });
  } catch (error) {
    if (error instanceof Refused) return { ok: false, errorKey: error.key };
    throw error;
  }
  await tellToNameAnother(input.schoolId, points);
  await tellVacant(input.schoolId, post);
  await tellOfficeOfLeaver(input.schoolId, claims, guided);
  await tellDatesToNameAnother(input.schoolId, dates);
  await tellActionsToNameAnother(input.schoolId, actions);
  await tellToTeachInstead(input.schoolId, input.membershipId, teaching);
  // A day kept for later has told them already (recordStaffLeaving).
  if (!input.via) await tellToGuideInstead(input.schoolId, input.membershipId);
  return { ok: true, leftOn: input.lastDay, scheduledFor: null };
}

/** What a teacher who has left leaves with the college office: claims to decide, and research students to give another guide. */
async function tellOfficeOfLeaver(schoolId: string, claims: number, guided: number): Promise<void> {
  if (claims + guided === 0) return;
  const office = await db.membership.findMany({ where: { schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null }, select: { userId: true } });
  for (const userId of new Set(office.map((m) => m.userId))) {
    if (claims) await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "activityPoints.notifyLeaverTitle", bodyKey: claims === 1 ? "activityPoints.notifyLeaverBodyOne" : "activityPoints.notifyLeaverBody", bodyVars: { count: claims }, url: "/admin/academics/points" });
    if (guided) await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "academics.notifyGuideLeftTitle", bodyKey: guided === 1 ? "academics.notifyGuideLeftBodyOne" : "academics.notifyGuideLeftBody", bodyVars: { count: guided }, url: "/admin/academics/tracks?status=ACTIVE" });
  }
}

/** The office records a member of staff's last working day: at once when it is past, kept until the morning after it otherwise. */
export async function recordStaffLeaving(ctx: ActiveContext, membershipId: string, input: StaffLeavingInput): Promise<StaffLeavingOutcome> {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) throw new AccessError("access.onlyAnAdminCanRecordStaffLeaving");
  const schoolId = ctx.schoolId;
  if (!(STAFF_LEAVING_REASONS as readonly string[]).includes(input.reason)) return { ok: false, errorKey: "refusal.sayStaffLeavingReason" };
  if (!isDateKey(input.lastDay)) return { ok: false, errorKey: "refusal.leaveDateInvalid" };
  // One's own leaving is another admin's to record, as one's own pause is refused.
  if (membershipId === ctx.membershipId) return { ok: false, errorKey: "refusal.staffLeaveSelf" };
  const reason = input.reason as StaffLeavingReason;

  const [school, member] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } }),
    db.membership.findFirst({ where: { id: membershipId, schoolId }, select: { id: true, role: true, status: true, leftAt: true, joinedAt: true, staffRecord: { select: { joinedOn: true } }, facultyRecord: { select: { joinedOn: true } } } }),
  ]);
  if (!member) return { ok: false, errorKey: "refusal.personNotHere" };
  if (!offersStaffLeaving(member.role)) return { ok: false, errorKey: "refusal.onlyStaffLeaves" };
  if (member.leftAt) return { ok: false, errorKey: "refusal.alreadyLeft" };
  if (member.status !== "ACTIVE" && member.status !== "SUSPENDED") return { ok: false, errorKey: "refusal.inviteNotAccepted" };
  // Not before they joined: the earliest of the account's joining here and the joining day of the office's two records.
  const joinedKeys = [dateKeyInZone(member.joinedAt, school.timezone), dayKeyOf(member.staffRecord?.joinedOn), member.facultyRecord?.joinedOn].filter((k): k is string => Boolean(k)).sort();
  if (input.lastDay < joinedKeys[0]!) return { ok: false, errorKey: "refusal.leaveBeforeJoin" };

  if (input.lastDay < todayKey(school.timezone)) {
    return writeStaffLeaving({ schoolId, membershipId: member.id, lastDay: input.lastDay, reason, actorUserId: ctx.user.id });
  }
  // Today or later: kept, access lasting through the day. The last admin, and a college's last principal, are refused now rather than on the morning.
  if (member.role === "ADMIN") {
    const others = await db.membership.count({ where: { schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null, id: { not: member.id } } });
    if (others === 0) return { ok: false, errorKey: "refusal.onlyAdminLeft" };
  }
  if (await onlyHeadOfCollege(db, schoolId, member)) return { ok: false, errorKey: "refusal.onlyHeadLeaves" };
  const data = { leaveOnKey: input.lastDay, reason, destination: null, note: null, conduct: null, scheduledByMembershipId: ctx.membershipId };
  const keptBefore = (await db.scheduledDeparture.count({ where: { membershipId: member.id, schoolId } })) > 0;
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.scheduledDeparture.upsert({ where: { membershipId: member.id }, create: { schoolId, membershipId: member.id, ...data }, update: data });
    await audit({ schoolId, actorUserId: ctx.user.id, action: "staff.leave.schedule", targetType: "Membership", targetId: member.id, meta: { lastDay: input.lastDay, reason, role: member.role } }, tx);
  });
  if (!keptBefore) await tellToGuideInstead(schoolId, member.id);
  return { ok: true, leftOn: null, scheduledFor: input.lastDay };
}
