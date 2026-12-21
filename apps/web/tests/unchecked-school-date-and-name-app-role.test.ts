/**
 * THE DATE OF BIRTH AND THE LEGAL NAME AT A SCHOOL THE OPERATOR HAS NOT CHECKED, AS THE APPLICATION ROLE (decision 0013,
 * rule 1). The office's two writers, run under the acting school's binding with the application's own role, refuse for a
 * person whose tie to another school is a place there: a place the school's own binding cannot read, so the refusal shows
 * that the limit reads the person's places under the person's own binding, not the school's.
 *
 * Most suites connect as the OWNER (tests/setup.ts), where none of this can be seen. Here src/lib/db.ts connects as
 * the app role (DATABASE_URL put back to it before anything imports db.ts); fixtures are written and read back through a
 * second, owner client. Skipped, and says so, where the configuration has one role. ZZ schools and people of this suite's
 * own, removed afterwards.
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
import { setMemberBirthdate } from "@/lib/birthdate";
import { correctLegalName } from "@/lib/legal-name";
import type { ActiveContext } from "@/lib/session";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const PREFIX = `ZZ Date And Name Role ${STAMP}`;
const ids: Record<string, string> = {};

const school = async (tag: string) =>
  (ids[tag] = (await owner.school.create({ data: { name: `${PREFIX} ${tag}`, slug: `zz-date-name-role-${tag.toLowerCase()}-${STAMP}`, code: `ZDR${TAIL}${tag}`, contactEmail: `zz-date-name-role-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id);
const user = async (tag: string, extra: Record<string, unknown> = {}) =>
  (ids[tag] = (await owner.user.create({ data: { name: `ZZ Date And Name Role ${tag}`, email: `zz-date-name-role-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, ...extra }, select: { id: true } })).id);
const place = async (userId: string, schoolId: string, role = "STUDENT", data: Record<string, unknown> = {}) => (await owner.membership.create({ data: { userId, schoolId, role, status: "ACTIVE", ...data }, select: { id: true } })).id;

let office: ActiveContext;

beforeAll(async () => {
  if (!ENV.appUser) return;
  await school("U");
  await school("O");
  await user("Office");
  ids.officeSeat = await place(ids.Office!, ids.U!, "ADMIN");
  await user("Pupil", { birthdate: new Date("2015-02-02T00:00:00.000Z"), isMinor: true });
  ids.pupilSeat = await place(ids.Pupil!, ids.U!);
  await place(ids.Pupil!, ids.O!, "STUDENT", { leftAt: new Date() });
  office = {
    sessionId: "test", membershipId: ids.officeSeat, schoolId: ids.U!, role: "ADMIN",
    user: { id: ids.Office!, name: "ZZ Office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
});

afterAll(async () => {
  const schools = [ids.U, ids.O].filter((x): x is string => Boolean(x));
  const users = [ids.Office, ids.Pupil].filter((x): x is string => Boolean(x));
  if (users.length) {
    await owner.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: users } }, { schoolId: { in: schools } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (schools.length) {
    await owner.membership.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("the date of birth and the legal name at a school not checked, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("under the acting school's binding, the office's date of birth and legal name are refused for a person whose tie elsewhere is a place left there, and nothing is written", async () => {
    const tenant = { schoolIds: [ids.U!], userId: ids.Office!, joinCode: null, isSuperuser: false };
    expect(await forTenant(tenant, () => setMemberBirthdate(office, ids.pupilSeat!, "2015-03-03"))).toEqual({ ok: false, errorKey: "refusal.schoolNotCheckedNotHere" });
    expect(await forTenant(tenant, () => correctLegalName(office, ids.pupilSeat!, "ZZ Date And Name Role Corrected", "SPELLING"))).toEqual({ ok: false, errorKey: "refusal.schoolNotCheckedYet" });
    expect(await owner.user.findUniqueOrThrow({ where: { id: ids.Pupil! }, select: { birthdate: true, name: true } })).toEqual({ birthdate: new Date("2015-02-02T00:00:00.000Z"), name: "ZZ Date And Name Role Pupil" });
    expect(await owner.auditLog.count({ where: { targetId: ids.pupilSeat!, action: { in: ["user.birthdate.set", "user.legalname.set"] } } })).toBe(0);
  });
});
