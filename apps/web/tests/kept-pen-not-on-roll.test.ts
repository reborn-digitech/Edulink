/**
 * A PLACE THAT IS NEITHER ON THE ROLL NOR LEFT IS TOLD AS THAT (decision 0013; src/lib/superuser.ts moveKeptPens,
 * src/lib/pupil-records.ts keptBackPupils). At the check, a number on the record of a pupil whose place is not on the
 * roll, though it has not been left, is kept back under a reason of its own, and only a place that has been left is told
 * as left; the list of numbers kept back marks such a row.
 *
 * As the database's owner (tests/setup.ts). A ZZ school marked as a test fixture and not checked, a ZZ operator and four ZZ
 * pupils of this suite's own, each with a PEN on the school's record and none on the account: one whose place is still
 * waiting, one whose place is off the roll with no leaving, one who has left, and one on the roll. Removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { keptBackAt, setSchoolVerified } from "@/lib/superuser";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Not On Roll ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-not-on-roll-${who}-${STAMP}@test.invalid`;
/** An eleven-digit number of this run's own, in the form of a PEN. */
const PEN = (n: number) => `${TAIL}${String(n).padStart(2, "0")}`;
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const codes: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];

const operator = (): ActiveContext =>
  ({
    sessionId: "test-session", membershipId: null, schoolId: null, role: null,
    user: { id: ids.operator!, name: `${PREFIX} Operator`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: true, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  }) as ActiveContext;

/** A pupil of the school, by the name the lists sort on, with a PEN on the school's record and none on the account. */
async function pupil(tag: string, name: string, n: number, place: Record<string, unknown> = {}): Promise<void> {
  const userId = (await db.user.create({ data: { name: `${PREFIX} ${name}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
  people.push(userId);
  codes[tag] = `STU-ZNR${n}${TAIL.slice(-5)}`;
  seat[tag] = (await db.membership.create({ data: { userId, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE", studentCode: codes[tag], ...place }, select: { id: true } })).id;
  await db.pupilRecord.create({ data: { schoolId: ids.school!, studentMembershipId: seat[tag]!, penNumber: PEN(n) } });
  ids[tag] = userId;
}
/** The pupil a place is, by the tag the suite made it under. */
const who = (membershipId: string) => Object.keys(seat).find((tag) => seat[tag] === membershipId) ?? "another";
const accountPen = (tag: string) => db.user.findUniqueOrThrow({ where: { id: ids[tag]! }, select: { penNumber: true } }).then((u) => u.penNumber);

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} School`, slug: `zz-not-on-roll-${STAMP}`, code: `ZNR${TAIL}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata" }, select: { id: true } })).id;
  schools.push(ids.school);
  ids.operator = (await db.user.create({ data: { name: `${PREFIX} Operator`, email: MAIL("operator"), prefs: "{}", isTestFixture: true, isSuperuser: true }, select: { id: true } })).id;
  people.push(ids.operator);
  await pupil("Pending", "A Pending", 91, { status: "PENDING" });
  await pupil("Removed", "B Removed", 92, { status: "REMOVED" });
  await pupil("Left", "C Left", 93, { leftAt: new Date("2026-05-31T00:00:00.000Z") });
  await pupil("OnRoll", "D OnRoll", 94);
});

afterAll(async () => {
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { schoolId: { in: schools } }, { targetId: { in: [...schools, ...Object.values(seat)] } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.operatorAccess.deleteMany({ where: { OR: [{ userId: { in: people } }, { schoolId: { in: schools } }] } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a place that is neither on the roll nor left is told as that, and only a place that has been left as left", () => {
  it("at the check, the number of a pupil whose place is waiting, or is off the roll with no leaving, is kept back as not on the roll; one who has left, as left; and a pupil on the roll is given the number", async () => {
    const answer = await setSchoolVerified(operator(), ids.school!, true);
    expect(answer.ok && answer.moved).toBe(1);
    expect((answer.leftOut ?? []).map((line) => [who(line.membershipId), line.left, line.reason])).toEqual([
      ["Pending", false, "NOT_ON_ROLL"],
      ["Removed", false, "NOT_ON_ROLL"],
      ["Left", true, "LEFT"],
    ]);
    expect((answer.leftOut ?? []).map((line) => line.studentCode)).toEqual([codes.Pending, codes.Removed, codes.Left]);
    expect({ Pending: await accountPen("Pending"), Removed: await accountPen("Removed"), Left: await accountPen("Left"), OnRoll: await accountPen("OnRoll") }).toEqual({ Pending: null, Removed: null, Left: null, OnRoll: PEN(94) });
  });

  it("the list of numbers kept back marks the two as not on the roll and the one who has left as left", async () => {
    const listed = await keptBackAt(operator(), ids.school!, true);
    expect(listed.map((p) => [who(p.studentMembershipId), p.left, p.notOnRoll])).toEqual([
      ["Pending", false, true],
      ["Removed", false, true],
      ["Left", true, false],
    ]);
  });
});
