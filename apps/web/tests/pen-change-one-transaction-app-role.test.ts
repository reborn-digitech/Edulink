/**
 * A PEN CORRECTION'S DECISION AND CHANGE IN ONE TRANSACTION, AS THE APPLICATION ROLE (src/lib/pen-changes.ts). The
 * transaction is bound to the ask's own school and locks the ask and the account's row before it reads them; its writes
 * (the ask, the account, the record) and its log rows go through it. Here each runs under row security, as on a hosted
 * copy: a last yes applies the correction, and a yes on a correction whose account's PEN has changed since the ask was
 * made closes it and tells the office and the family.
 *
 * Most suites connect as the OWNER (tests/setup.ts), where none of this can be seen. Here src/lib/db.ts connects as
 * the app role (DATABASE_URL put back to it before anything imports db.ts); fixtures are written and read back through a
 * second, owner client. Skipped, and says so, where the configuration has one role. A ZZ school and people of this
 * suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  let appUser: string | null = null;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) appUser = new URL(app).username;
  } catch {
    appUser = null;
  }
  if (appUser) process.env.DATABASE_URL = app;
  return { appUser, admin };
});

import { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { forTenant } from "@/lib/tenant-context";
import { decidePenChange } from "@/lib/pen-changes";
import type { ActiveContext } from "@/lib/session";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-8);
const PREFIX = `ZZ PenTx Role ${STAMP.toString(36)}`;
const ids: Record<string, string> = {};
const users: string[] = [];

async function user(tag: string, extra: Record<string, unknown> = {}): Promise<string> {
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-pentx-role-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, ...extra }, select: { id: true } })).id;
  users.push(id);
  return (ids[tag] = id);
}
const place = async (userId: string, role = "STUDENT") => (await owner.membership.create({ data: { userId, schoolId: ids.V!, role, status: "ACTIVE" }, select: { id: true } })).id;
const ctxOf = (userId: string, role: "PRINCIPAL" | "PARENT"): ActiveContext => ({
  sessionId: "test", membershipId: null, schoolId: role === "PARENT" ? null : ids.V!, role,
  user: { id: userId, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
    prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
}) as unknown as ActiveContext;
// The binding a request of theirs carries: the head's school, and a guardian's children's schools (tenant-request.ts).
const bound = (userId: string) => ({ schoolIds: [ids.V!], userId, joinCode: null, isSuperuser: false });

async function pupil(tag: string, held: string, guardian: boolean): Promise<{ userId: string; seat: string }> {
  const userId = await user(tag, { penNumber: held });
  const seat = await place(userId);
  await owner.pupilRecord.create({ data: { schoolId: ids.V!, studentMembershipId: seat, penNumber: held } });
  if (guardian) await owner.guardianship.create({ data: { parentUserId: ids.Parent!, studentMembershipId: seat, studentSchoolId: ids.V!, status: "ACTIVE" } });
  return { userId, seat };
}

beforeAll(async () => {
  if (!ENV.appUser) return;
  ids.V = (await owner.school.create({ data: { name: `${PREFIX} School`, slug: `zz-pentx-role-${STAMP}`, code: `ZPR${TAIL.slice(-6)}`, contactEmail: `zz-pentx-role-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", verifiedAt: new Date(), isTestFixture: true }, select: { id: true } })).id;
  await place(await user("Office"), "ADMIN");
  await place(await user("Head"), "PRINCIPAL");
  await user("Parent");
});

afterAll(async () => {
  if (ids.V) {
    await owner.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: users } }, { schoolId: ids.V }] } });
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await owner.penChangeRequest.deleteMany({ where: { schoolId: ids.V } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: ids.V } });
    await owner.pupilRecord.deleteMany({ where: { schoolId: ids.V } });
    await owner.membership.deleteMany({ where: { schoolId: ids.V } });
    await owner.school.deleteMany({ where: { id: ids.V } });
  }
  if (users.length) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("a PEN correction's decision and change in one transaction, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("under the head's binding, the head's yes on a correction the head's word settles applies it: the account, the record, the correction and its two log rows (a guard)", async () => {
    const [a, b] = [`61${TAIL}0`, `62${TAIL}0`];
    const p = await pupil("Settled", a, false);
    const request = (await owner.penChangeRequest.create({ data: { schoolId: ids.V!, studentMembershipId: p.seat, fromPen: a, toPen: b, reason: "ZZ a typing slip", requestedByUserId: ids.Office!, guardianWaived: true }, select: { id: true } })).id;
    const answered = await forTenant(bound(ids.Head!), () => decidePenChange(ctxOf(ids.Head!, "PRINCIPAL"), request, { approve: true }));
    expect(answered.status).toBe("APPLIED");
    expect((await owner.user.findUniqueOrThrow({ where: { id: p.userId }, select: { penNumber: true } })).penNumber).toBe(b);
    expect((await owner.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId: p.seat }, select: { penNumber: true } })).penNumber).toBe(b);
    expect((await owner.auditLog.findMany({ where: { OR: [{ targetId: request }, { targetId: p.seat, action: "pen.apply" }] }, orderBy: { createdAt: "asc" }, select: { action: true } })).map((r) => r.action)).toEqual(["pen.decide", "pen.apply"]);
  });

  it("under a guardian's binding, the guardian's yes on a correction whose account's PEN has changed closes it, logged, and the office and the family are told", async () => {
    const [a, b, c] = [`63${TAIL}0`, `64${TAIL}0`, `65${TAIL}0`];
    const p = await pupil("Changed", a, true);
    const request = (await owner.penChangeRequest.create({ data: { schoolId: ids.V!, studentMembershipId: p.seat, fromPen: a, toPen: b, reason: "ZZ a typing slip", requestedByUserId: ids.Office! }, select: { id: true } })).id;
    await owner.user.update({ where: { id: p.userId }, data: { penNumber: c } });
    await expect(forTenant(bound(ids.Parent!), () => decidePenChange(ctxOf(ids.Parent!, "PARENT"), request, { approve: true }))).rejects.toMatchObject({ key: "pupilRecord.penChangeStale", status: 409 });
    expect((await owner.penChangeRequest.findUniqueOrThrow({ where: { id: request }, select: { status: true } })).status).toBe("WITHDRAWN");
    expect((await owner.auditLog.findMany({ where: { targetId: request }, select: { action: true } })).map((r) => r.action)).toEqual(["pen.stale"]);
    for (const who of [ids.Office!, ids.Parent!]) expect(await owner.notification.count({ where: { userId: who, titleKey: "pupilRecord.notifPenStale" } })).toBe(1);
  });
});
