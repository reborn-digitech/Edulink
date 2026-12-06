/**
 * A ROW WITH NO ACTOR IN A SCHOOL'S LOG IS DRAWN IN THE READER'S LANGUAGE by src/lib/safety.ts listAudit, by the key the
 * operator's log draws it by (root.systemActor), in Hindi and in Marathi: decision 0013, rule 3's row, written with no
 * actor, among them. The web's table and the door's answer, and through it the phone's entries, take that name from
 * listAudit, by reading; this suite runs listAudit alone. "Removed user" stays as it was, by reading.
 *
 * As the database's owner; the reader's language is the cookie's (tests/stubs/next-headers), as for a reader signed out.
 * A ZZ school and people of this suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setCookie } from "../tests/stubs/next-headers";
import { listAudit } from "@/lib/safety";
import { translator } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const ids: Record<string, string> = {};

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { isTestFixture: true, name: `ZZ No Actor ${STAMP.toString(36)}`, slug: `zz-no-actor-${STAMP}`, code: `ZNA${String(STAMP).slice(-6)}`, contactEmail: `zz-no-actor-${STAMP}@test.invalid`, timezone: "Asia/Kolkata" }, select: { id: true } })).id;
  ids.admin = (await db.user.create({ data: { name: "ZZ No Actor Admin", email: `zz-no-actor-admin-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
  ids.seat = (await db.membership.create({ data: { userId: ids.admin, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  await db.auditLog.create({ data: { schoolId: ids.school, actorUserId: null, action: "user.birthdate.changedElsewhere", targetType: "Membership", targetId: ids.seat } });
});

afterAll(async () => {
  __resetCookies();
  if (ids.school) {
    await db.auditLog.deleteMany({ where: { schoolId: ids.school } });
    await db.membership.deleteMany({ where: { schoolId: ids.school } });
    await db.school.deleteMany({ where: { id: ids.school } });
  }
  if (ids.admin) await db.user.deleteMany({ where: { id: ids.admin } });
  await db.$disconnect();
});

const office = () => ({ sessionId: "test", membershipId: ids.seat, schoolId: ids.school, role: "ADMIN", user: { id: ids.admin, prefs: { locale: "en" } } }) as unknown as ActiveContext;

describe("a row with no actor in a school's log is drawn in the reader's language", () => {
  it("in Hindi and in Marathi, by the key the operator's log uses", async () => {
    for (const locale of ["hi", "mr"] as const) {
      __resetCookies();
      __setCookie("edulink_locale", locale);
      const [row] = await listAudit(office(), { action: "user.birthdate.changedElsewhere" });
      expect(row?.actorName).toBe(translator(locale)("root.systemActor"));
      expect(row?.actorName).not.toBe("System");
    }
  });
});
