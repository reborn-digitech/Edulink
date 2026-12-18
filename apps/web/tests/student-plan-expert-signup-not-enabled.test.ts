import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { gigSettings } from "@/lib/gig-questions";
import { bookSeat, cancelBooking, closeBooking, familySessions, joinLink, offerSlot, rateBooking, setTeacherGuidance } from "@/lib/gig-sessions";
import { FeatureHiddenError, PlanRequiredError } from "@/lib/access-error";
import { setActivePlansForTests } from "@/lib/person-plans";
import { gateRequest } from "@/lib/role-gate";
import { hiddenByFeature, NAV } from "@/lib/nav";
import { menuFeaturesFor } from "@/lib/practice-once";
import { searchEverything } from "@/lib/search";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { GET as meGet } from "@/app/api/v1/me/route";

/**
 * AN EXPERT'S SIGN-UP AT A SCHOOL NOT ENABLED FOR ITS STUDENTS (decision 0012, decision 3 and point 22, beside decision
 * 0008's amendment of 16 December 2026). While the Student plan is asked for, signing up with an expert is a feature of
 * that plan. At a school not enabled for its students it is hidden from a pupil without the plan, who is answered as
 * if it were not there (FeatureHiddenError, 404 FEATURE_OFF), as the pupil and through a guardian, never with the
 * plan's 402, which a pupil at an enabled school meets. A seat held from before is the family's still: it is listed,
 * joined, given up and rated, and the family's doors of a seat held, which carry both session features, pass the gate
 * for the pupil. The pupil is told the feature is hidden and not locked, the menu drops Mentoring and keeps Sessions,
 * and the search follows the menu. The database's owner, with sessions of the suite's own people; on two ZZ schools of
 * its own, removed afterwards.
 */
const db = new PrismaClient();
const STAMP = Date.now();
const HOUR = 3_600_000;
let saved: Awaited<ReturnType<typeof gigSettings>> | null = null;
// Each school's id is the empty text until it is made, and the people's list is empty until one is: every removal
// below names what it removes, whatever the set-up reached.
const school = { n: "", e: "" };
const id: Record<string, string> = {};
const member: Record<string, string> = {};
const people: string[] = [];

const ctx = (key: string, role: ActiveContext["role"], schoolId: string | null): ActiveContext =>
  ({ sessionId: "test", membershipId: member[key] ?? null, schoolId, role, user: { id: id[key]!, name: key, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false } }) as ActiveContext;
const expert = () => ctx("expert", "EXPERT", null);
const teacher = () => ctx("teacher", "TEACHER", school.n);
const admin = () => ctx("admin", "ADMIN", school.n);
const pupilN = () => ctx("pn", "STUDENT", school.n);
const guardianN = () => ctx("gn", "PARENT", null);
const pupilE = () => ctx("pe", "STUDENT", school.e);
const guardianE = () => ctx("ge", "PARENT", null);

let n = 0;
const offer = async (who: ActiveContext) => {
  n += 1;
  const result = await offerSlot(who, { kind: "ONE_TO_ONE", title: `ZZ hidden sign-up ${STAMP}-${n}`, startsAt: new Date(Date.now() + 72 * HOUR + n * 90 * 60_000).toISOString(), meetingUrl: `https://meet.jit.si/zz-hidesign-${STAMP}-${n}` });
  if (!result.ok) throw new Error(`offer refused: ${result.errorKey}`);
  return result.slotId;
};
const PURPOSE = "ZZ a question about marine biology";

/** What a booking came to, in a word: booked, refused by a key, or the error thrown, by its class and its answer. */
const outcome = async (booking: Promise<unknown>): Promise<string> => {
  try {
    const result = (await booking) as { ok: boolean; errorKey?: string };
    return result.ok ? "booked" : `refused ${result.errorKey}`;
  } catch (error) {
    if (error instanceof PlanRequiredError) return "plan 402";
    if (error instanceof FeatureHiddenError && error.code === "NOT_FOUND") return "hidden 404";
    return error instanceof Error ? error.name : "thrown";
  }
};

/** A session of the suite's own person, as the doors and the search read it. */
async function signedIn(userId: string, opts: { schoolId: string | null; role: "STUDENT" | "PARENT" }): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(userId, opts);
  return (await getSession()) as ActiveContext;
}

beforeAll(async () => {
  saved = await gigSettings();
  await db.gigSettings.update({ where: { id: "gigs" }, data: { pupilFreeOneToOnes: 5, pupilFreeWorkshops: 5, freeCancelHours: 12, workshopMaxSeats: 30, expertStartOneToOnes: 10, expertStartWorkshops: 4, expertMonthlyOneToOnes: 2, expertQuarterlyWorkshops: 1, teacherMonthlyGuidance: 4 } });
  // School N is not enabled for its students: no switch of decision 0012 is set on it. School E is enabled for them.
  for (const [k, open] of [["n", false], ["e", true]] as const) {
    const s = await db.school.create({ data: { name: `ZZ Hidden Sign-up School ${k.toUpperCase()} ${STAMP}`, slug: `zz-hidesign-${k}-${STAMP}`, code: `ZHS${k}${String(STAMP).slice(-6)}`, contactEmail: `zz-hidesign-${k}-${STAMP}@test.invalid`, isTestFixture: true, studentPlanOpen: open }, select: { id: true } });
    school[k] = s.id;
    await db.academicYear.create({ data: { schoolId: s.id, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true } });
  }
  const person = async (key: string, role: string | null, schoolId: string | null, flags: Record<string, unknown> = {}) => {
    const user = await db.user.create({ data: { name: `ZZ ${key} ${STAMP}`, email: `zz-hidesign-${key}-${STAMP}@test.invalid`, isTestFixture: true, ...flags }, select: { id: true } });
    id[key] = user.id;
    people.push(user.id);
    if (role && schoolId) member[key] = (await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  };
  await person("expert", null, null);
  await db.expertProfile.create({ data: { userId: id.expert!, headline: "ZZ Marine biologist", offering: "BOTH", publishedAt: new Date() } });
  await person("teacher", "TEACHER", school.n);
  await person("admin", "ADMIN", school.n);
  for (const [pupil, guardian, s] of [["pn", "gn", school.n], ["pe", "ge", school.e]] as const) {
    await person(pupil, "STUDENT", s, { isMinor: true });
    await person(guardian, null, null);
    await db.guardianship.create({ data: { parentUserId: id[guardian]!, studentMembershipId: member[pupil]!, studentSchoolId: s, status: "ACTIVE" } });
  }
  expect(await setTeacherGuidance(admin(), true)).toMatchObject({ ok: true, guidanceOn: true });
}, 60_000);

afterAll(async () => {
  if (saved) await db.gigSettings.update({ where: { id: "gigs" }, data: saved });
  setActivePlansForTests([]);
  __resetCookies();
  __setHeaders({});
  const schools = [school.n, school.e];
  await db.gigSlot.deleteMany({ where: { providerUserId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }] } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
}, 60_000);

describe("an expert's sign-up where the school is not enabled for its students (decision 0012, decision 3)", () => {
  it("at a school not enabled for its students, a pupil with no plan is offered no expert's time and is refused it as a feature not there, as the pupil and through a guardian; a teacher's time is booked", async () => {
    setActivePlansForTests(["STUDENT"]);
    const byExpert = await offer(expert());
    const byTeacher = await offer(teacher());
    const asPupil = await outcome(bookSeat(pupilN(), { slotId: byExpert, purpose: PURPOSE }));
    const throughGuardian = await outcome(bookSeat(guardianN(), { slotId: byExpert, studentMembershipId: member.pn!, purpose: PURPOSE }));
    expect([asPupil, throughGuardian], "where not enabled, the two refusals").toEqual(["hidden 404", "hidden 404"]);
    // The refusal whole: a feature not there, never the plan's; and nothing written.
    await expect(bookSeat(guardianN(), { slotId: byExpert, studentMembershipId: member.pn!, purpose: PURPOSE })).rejects.toMatchObject({ name: "FeatureHiddenError", code: "NOT_FOUND", feature: "EXPERT_SESSIONS" });
    expect(await db.gigBooking.count({ where: { slotId: byExpert } })).toBe(0);
    const open = async (who: ActiveContext) => (await familySessions(who)).children.find((c) => c.id === member.pn)!.open.map((s) => s.id);
    expect(await open(pupilN())).not.toContain(byExpert);
    expect(await open(guardianN())).not.toContain(byExpert);
    expect(await open(pupilN())).toContain(byTeacher);
    expect(await bookSeat(pupilN(), { slotId: byTeacher, purpose: PURPOSE })).toMatchObject({ ok: true });
  });

  it("there, the seats held in an expert's times from before the plan was asked for are listed, joined, given up and rated, and the family's doors of a seat held pass the gate for the pupil", async () => {
    // Booked through the guardian while no plan was asked for: the guardian's booking is the consent.
    setActivePlansForTests([]);
    const book = async (slotId: string) => {
      const booked = await bookSeat(guardianN(), { slotId, studentMembershipId: member.pn!, purpose: PURPOSE });
      expect(booked).toMatchObject({ ok: true, status: "CONFIRMED" });
      return booked.ok ? booked.bookingId : "";
    };
    const ahead = await offer(expert());
    const begun = await offer(expert());
    const seat = await book(ahead);
    const held = await book(begun);
    // The second time has been held: its hours are put in the past, and the expert closes it as held.
    await db.gigSlot.update({ where: { id: begun }, data: { startsAt: new Date(Date.now() - 2 * HOUR), endsAt: new Date(Date.now() - HOUR) } });
    expect(await closeBooking(expert(), held, "DELIVERED")).toMatchObject({ ok: true });
    setActivePlansForTests(["STUDENT"]);
    const listed = (await familySessions(pupilN())).children.find((c) => c.id === member.pn)!.bookings.map((b) => b.id);
    expect([listed.includes(seat), listed.includes(held)], "the two seats held, listed").toEqual([true, true]);
    expect(await joinLink(pupilN(), seat)).toMatchObject({ bookingId: seat, as: "SEAT" });
    // The family's doors of a seat held, as the gate reads them for the pupil: each carries both session features
    // and asks the platform switch alone.
    const gated: string[] = [];
    for (const door of ["GET /api/v1/gigs/sessions", "POST /api/v1/gigs/sessions/zz/cancel", "POST /api/v1/gigs/sessions/zz/rate", "GET /api/v1/gigs/sessions/zz/join"]) {
      gated.push(await gateRequest(door, { role: "STUDENT", schoolId: school.n, userId: id.pn! }).then(String, (error: Error) => error.name));
    }
    expect(gated).toEqual(["pass", "pass", "pass", "pass"]);
    expect(await cancelBooking(pupilN(), seat)).toMatchObject({ ok: true, status: "CANCELLED" });
    expect(await rateBooking(pupilN(), held, { rating: 5 })).toMatchObject({ ok: true });
    expect(await db.gigBooking.findUnique({ where: { id: held }, select: { rating: true } })).toEqual({ rating: 5 });
  });

  it("there, the pupil is told that signing up with an expert is hidden and not locked: the menu drops Mentoring and keeps Sessions, and the search follows it", async () => {
    setActivePlansForTests(["STUDENT"]);
    const session = await signedIn(id.pn!, { schoolId: school.n, role: "STUDENT" });
    const me = (await (await meGet()).json()) as { hidden: { features: string[] }; locked: string[] };
    expect([me.hidden.features.includes("EXPERT_SESSIONS"), me.locked.includes("EXPERT_SESSIONS")], "hidden, locked").toEqual([true, false]);
    const menu = hiddenByFeature(NAV.STUDENT, await menuFeaturesFor(session));
    expect(menu).toContain("/mentoring");
    expect(menu).not.toContain("/sessions");
    const pages = async (q: string) => (await searchEverything(session, { q, limit: 50 })).pages.map((h) => h.href);
    expect(await pages("/mentoring")).not.toContain("/mentoring");
    expect(await pages("/sessions")).toContain("/sessions");
  });

  it("at a school enabled for its students, the same booking is refused for the plan, as the pupil and through a guardian", async () => {
    setActivePlansForTests(["STUDENT"]);
    const byExpert = await offer(expert());
    const asPupil = await outcome(bookSeat(pupilE(), { slotId: byExpert, purpose: PURPOSE }));
    const throughGuardian = await outcome(bookSeat(guardianE(), { slotId: byExpert, studentMembershipId: member.pe!, purpose: PURPOSE }));
    expect([asPupil, throughGuardian], "where enabled, the two refusals").toEqual(["plan 402", "plan 402"]);
    await expect(bookSeat(guardianE(), { slotId: byExpert, studentMembershipId: member.pe!, purpose: PURPOSE })).rejects.toMatchObject({ plan: "STUDENT", feature: "EXPERT_SESSIONS" });
    expect(await db.gigBooking.count({ where: { slotId: byExpert } })).toBe(0);
  });
});
