import "server-only";
import { isCollegeKind } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./tenancy";
import { isMinorOn } from "./adulthood";
import { ageInYears } from "./dates";
import type { ActiveContext } from "./session";

/**
 * WHO MAY SEE AND PAY THEIR OWN FEES (the owner's decision of 22 December 2026, "Yes, from 18"; decision 0003). One rule,
 * read by the student's pages, the doors, the phone and the agenda:
 *   - at a college, a student who is 18 on the college's own day, by the birth date on record, sees their fees and pays
 *     them, whatever age the office set. With no birth date on record the answer is "not yet", and says so: no other
 *     mark of an adult is taken in its place;
 *   - anyone else, a student under 18 at a college and every pupil at a school, sees them only from the age the office
 *     set (School.pupilFeeViewAge), and never pays.
 */
export type OwnFees = { see: boolean; pay: boolean; college: boolean; fromAge: number | null; reason: "OFF" | "NO_BIRTHDATE" | "UNDER_AGE" | null };

const PAYS_FROM = 18;

/** Whether a pupil of this age may read their fees under the school's setting. */
export function pupilMaySeeFees(fromAge: number | null, birthdate: Date | null, now: Date = new Date()): { allowed: boolean; reason: OwnFees["reason"] } {
  if (fromAge === null) return { allowed: false, reason: "OFF" };
  if (!birthdate) return { allowed: false, reason: "NO_BIRTHDATE" };
  return ageInYears(birthdate, now) >= fromAge ? { allowed: true, reason: null } : { allowed: false, reason: "UNDER_AGE" };
}

export function ownFees(school: { kind: string; timezone: string; pupilFeeViewAge: number | null }, birthdate: Date | null, now: Date = new Date()): OwnFees {
  const college = isCollegeKind(school.kind);
  if (college && !birthdate) return { see: false, pay: false, college, fromAge: PAYS_FROM, reason: "NO_BIRTHDATE" };
  if (college && birthdate && !isMinorOn(birthdate, now, school.timezone)) return { see: true, pay: true, college, fromAge: PAYS_FROM, reason: null };
  // Under 18 at a college whose setting is off or later than 18: closed as before, but the age it opens at is 18.
  if (college && (school.pupilFeeViewAge === null || school.pupilFeeViewAge >= PAYS_FROM)) return { see: false, pay: false, college, fromAge: PAYS_FROM, reason: "UNDER_AGE" };
  const view = pupilMaySeeFees(school.pupilFeeViewAge, birthdate, now);
  return { see: view.allowed, pay: false, college, fromAge: school.pupilFeeViewAge, reason: view.reason };
}

/** The signed-in student's own place, with what the rule above lets them do. */
export async function ownFeesOf(ctx: ActiveContext, now: Date = new Date()) {
  if (ctx.role !== "STUDENT" || !ctx.schoolId || !ctx.membershipId) throw new AccessError("fees.refusePupil");
  const place = await db.membership.findFirst({
    where: { id: ctx.membershipId, schoolId: ctx.schoolId, userId: ctx.user.id, role: "STUDENT" },
    select: { id: true, user: { select: { id: true, name: true, preferredName: true, birthdate: true } }, school: { select: { id: true, name: true, kind: true, timezone: true, pupilFeeViewAge: true, feeUpiId: true, feeUpiPayee: true, feeBankNote: true } } },
  });
  if (!place) throw new AccessError("fees.notFound", "NOT_FOUND");
  return { ...place, rule: ownFees(place.school, place.user.birthdate, now) };
}

/** The same, for a door that takes a payment: refused to a student who may not pay, with the reason they can act on. */
export async function assertPaysOwnFees(ctx: ActiveContext, now: Date = new Date()) {
  const own = await ownFeesOf(ctx, now);
  if (!own.rule.pay) throw new AccessError(own.rule.college && own.rule.reason === "NO_BIRTHDATE" ? "fees.ownNoBirthdate" : "fees.refuseFamily");
  return own;
}
