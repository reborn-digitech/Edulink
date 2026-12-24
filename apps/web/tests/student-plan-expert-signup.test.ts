import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PLAN_FEATURES } from "@edulink/contracts";
import { gigSettings } from "@/lib/gig-questions";
import { bookSeat, familySessions, joinLink, offerSlot, setTeacherGuidance } from "@/lib/gig-sessions";
import { PlanRequiredError } from "@/lib/access-error";
import { setActivePlansForTests } from "@/lib/person-plans";
import type { ActiveContext } from "@/lib/session";

/**
 * AN EXPERT'S SIGN-UP IS IN THE PUPIL'S PLAN (the owner's word of 16 December 2026; decision 0008, amendment). While the
 * STUDENT plan is asked for, a seat in an expert's time is booked, by the pupil or by a guardian for them, only while
 * the child holds the plan, which no school's premium stands in for (decision 0012, decision 1); the expert times open
 * to book are listed only to such a child. A teacher's time asks no plan of a pupil. A seat already held stays listed and joinable after the plan
 * ends. While the plan is not asked for, nothing changes. On ZZ schools of the suite's own, removed afterwards.
 */
const db = new PrismaClient();
const STAMP = Date.now();
const HOUR = 3_600_000;
let saved: Awaited<ReturnType<typeof gigSettings>>;
const school = { a: "", b: "" };
const id: Record<string, string> = {};
const member: Record<string, string> = {};

const ctx = (key: string, role: ActiveContext["role"], schoolId: string | null): ActiveContext =>
  ({ sessionId: "test", membershipId: member[key] ?? null, schoolId, role, user: { id: id[key]!, name: key, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false } }) as ActiveContext;
const expert = () => ctx("expert", "EXPERT", null);
const teacher = () => ctx("teacher", "TEACHER", school.a);
const admin = () => ctx("admin", "ADMIN", school.a);
const p1 = () => ctx("p1", "STUDENT", school.a);
const g1 = () => ctx("g1", "PARENT", null);
const p2 = () => ctx("p2", "STUDENT", school.a);
const q = () => ctx("q", "STUDENT", school.b);

let n = 0;
const offer = async (who: ActiveContext, kind: "ONE_TO_ONE" | "WORKSHOP" = "ONE_TO_ONE") => {
  n += 1;
  const result = await offerSlot(who, { kind, title: `ZZ plan sign-up ${STAMP}-${n}`, startsAt: new Date(Date.now() + 72 * HOUR + n * 90 * 60_000).toISOString(), meetingUrl: `https://meet.jit.si/zz-plan-${STAMP}-${n}`, ...(kind === "WORKSHOP" ? { seats: 5, minutes: 60 } : {}) });
  if (!result.ok) throw new Error(`offer refused: ${result.errorKey}`);
  return result.slotId;
};
const PURPOSE = "ZZ a question about marine biology";
const openTo = async (who: ActiveContext, childKey: string) => (await familySessions(who)).children.find((c) => c.id === member[childKey])!.open.map((s) => s.id);
const grant = (userKey: string) =>
  db.entitlement.create({ data: { userId: id[userKey]!, feature: "EXPERT_SESSIONS", source: "GRANT", planCode: "STUDENT", validFrom: new Date(Date.now() - HOUR), validTo: new Date(Date.now() + 30 * 24 * HOUR) }, select: { id: true } });

beforeAll(async () => {
  saved = await gigSettings();
  await db.gigSettings.update({ where: { id: "gigs" }, data: { pupilFreeOneToOnes: 5, pupilFreeWorkshops: 5, freeCancelHours: 12, workshopMaxSeats: 30, expertStartOneToOnes: 10, expertStartWorkshops: 4, expertMonthlyOneToOnes: 2, expertQuarterlyWorkshops: 1, teacherMonthlyGuidance: 4 } });
  // School A is enabled for its students (decision 0012) and school B is not: at a school not enabled, while the plan
  // is asked for, a pupil without the plan is answered as if the feature were not there, 404 FEATURE_OFF, and never
  // meets the plan's 402 that the second case below asks. B's premium is on, and opens nothing (decision 1).
  for (const k of ["a", "b"] as const) {
    const s = await db.school.create({ data: { name: `ZZ Plan Sign-up School ${k.toUpperCase()} ${STAMP}`, slug: `zz-plansign-${k}-${STAMP}`, code: `ZZP${k}${String(STAMP).slice(-6)}`, contactEmail: `zz-plansign-${k}-${STAMP}@test.invalid`, isTestFixture: true, studentPlanOpen: k === "a" }, select: { id: true } });
    school[k] = s.id;
    await db.academicYear.create({ data: { schoolId: s.id, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true } });
  }
  // School B's premium is on, which opens nothing for its pupils (decision 0012, decision 1); school A's is off.
  await db.school.update({ where: { id: school.b }, data: { premiumStudents: true } });
  const person = async (key: string, role: string | null, schoolId: string | null, flags: Record<string, unknown> = {}) => {
    const user = await db.user.create({ data: { name: `ZZ ${key} ${STAMP}`, email: `zz-plansign-${key}-${STAMP}@test.invalid`, isTestFixture: true, ...flags }, select: { id: true } });
    id[key] = user.id;
    if (role && schoolId) member[key] = (await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  };
  await person("expert", null, null, { isTestFixture: true });
  await db.expertProfile.create({ data: { userId: id.expert!, headline: "ZZ Marine biologist", offering: "BOTH", publishedAt: new Date() } });
  await person("teacher", "TEACHER", school.a);
  await person("admin", "ADMIN", school.a);
  for (const [pupil, guardian, s] of [["p1", "g1", school.a], ["p2", "g2", school.a], ["q", "gq", school.b]] as const) {
    await person(pupil, "STUDENT", s, { isMinor: true });
    await person(guardian, null, null);
    await db.guardianship.create({ data: { parentUserId: id[guardian]!, studentMembershipId: member[pupil]!, studentSchoolId: s, status: "ACTIVE" } });
  }
  expect(await setTeacherGuidance(admin(), true)).toMatchObject({ ok: true, guidanceOn: true });
});

afterAll(async () => {
  if (saved) await db.gigSettings.update({ where: { id: "gigs" }, data: saved });
  setActivePlansForTests([]);
  const users = Object.values(id);
  if (users.length) {
    await db.gigSlot.deleteMany({ where: { providerUserId: { in: users } } });
    await db.entitlement.deleteMany({ where: { userId: { in: users } } });
    await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } }).catch(() => {});
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  const schools = [school.a, school.b].filter(Boolean);
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("an expert's sign-up in the pupil's plan (16 December 2026)", () => {
  it("the STUDENT plan lists EXPERT_SESSIONS, and the plan row the migration wrote says so", async () => {
    expect(PLAN_FEATURES.STUDENT).toContain("EXPERT_SESSIONS");
    const row = await db.personPlan.findUnique({ where: { code: "STUDENT" }, select: { features: true } });
    expect(row?.features).toContain("EXPERT_SESSIONS");
  });

  it("while the plan is asked for, a pupil without it is not offered an expert's time and is refused it 402, as the pupil and through a guardian; a teacher's time stays open", async () => {
    setActivePlansForTests(["STUDENT"]);
    const byExpert = await offer(expert());
    const byTeacher = await offer(teacher());
    expect(await openTo(p1(), "p1")).not.toContain(byExpert);
    expect(await openTo(g1(), "p1")).not.toContain(byExpert);
    expect(await openTo(p1(), "p1")).toContain(byTeacher);
    const asPupil = bookSeat(p1(), { slotId: byExpert, purpose: PURPOSE });
    await expect(asPupil).rejects.toBeInstanceOf(PlanRequiredError);
    await expect(asPupil).rejects.toMatchObject({ plan: "STUDENT", feature: "EXPERT_SESSIONS" });
    await expect(bookSeat(g1(), { slotId: byExpert, studentMembershipId: member.p1!, purpose: PURPOSE })).rejects.toMatchObject({ plan: "STUDENT", feature: "EXPERT_SESSIONS" });
    expect(await db.gigBooking.count({ where: { slotId: byExpert } })).toBe(0);
    expect(await bookSeat(p1(), { slotId: byTeacher, purpose: PURPOSE })).toMatchObject({ ok: true });
  });

  it("a school's premium opens nothing: at a school not enabled for its students, with its premium on, a pupil without the plan is offered no expert's time and is refused it as a feature not there", async () => {
    setActivePlansForTests(["STUDENT"]);
    const byExpert = await offer(expert());
    expect(await openTo(q(), "q")).not.toContain(byExpert);
    await expect(bookSeat(q(), { slotId: byExpert, purpose: PURPOSE })).rejects.toMatchObject({ name: "FeatureHiddenError", code: "NOT_FOUND", feature: "EXPERT_SESSIONS" });
    expect(await db.gigBooking.count({ where: { slotId: byExpert } })).toBe(0);
  });

  it("with the plan a guardian books the seat; when the plan ends the seat stays listed and its link still opens", async () => {
    setActivePlansForTests(["STUDENT"]);
    const byExpert = await offer(expert());
    const held = await grant("p1");
    expect(await openTo(g1(), "p1")).toContain(byExpert);
    const booked = await bookSeat(g1(), { slotId: byExpert, studentMembershipId: member.p1!, purpose: PURPOSE });
    expect(booked).toMatchObject({ ok: true, status: "CONFIRMED" });
    const bookingId = booked.ok ? booked.bookingId : "";
    await db.entitlement.update({ where: { id: held.id }, data: { revokedAt: new Date() } });
    // The plan is gone: no new sign-up, but the seat held is the pupil's still.
    expect(await openTo(p1(), "p1")).not.toContain(byExpert);
    const listed = (await familySessions(p1())).children.find((c) => c.id === member.p1)!.bookings.map((b) => b.id);
    expect(listed).toContain(bookingId);
    expect(await joinLink(p1(), bookingId)).toMatchObject({ bookingId, as: "SEAT" });
    expect(await joinLink(g1(), bookingId)).toMatchObject({ bookingId, as: "SEAT" });
  });

  it("while the plan is not asked for, a pupil signs up with an expert as before", async () => {
    setActivePlansForTests([]);
    const byExpert = await offer(expert());
    expect(await openTo(p2(), "p2")).toContain(byExpert);
    expect(await bookSeat(p2(), { slotId: byExpert, purpose: PURPOSE })).toMatchObject({ ok: true });
  });
});
