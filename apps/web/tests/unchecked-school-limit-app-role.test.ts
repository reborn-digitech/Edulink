/**
 * THE ONE TEST AND THE LIMIT, READ UNDER ROW SECURITY (decision 0013, rule 1; src/lib/unchecked-school.ts). Asked by an
 * office of the acting school, under that school's binding, the one test still sees a place and a guardian's link at
 * another school; and the limit reads the acting school's own mark whatever binding its caller runs under, an office of
 * another school or a signed-out invitation's, which binds no school.
 *
 * Every other suite connects as the OWNER (tests/setup.ts), where none of this can be seen. Here src/lib/db.ts connects
 * as the app role (DATABASE_URL put back to it before anything imports db.ts); fixtures are written and read back through
 * a second, owner client. Skipped, and says so, where the configuration has one role. Guardianship carries no policy, so
 * only the half on places shows the read under the policies. Every row belongs to ZZ schools and ZZ people of this
 * suite's own (the stamp in each name), removed afterwards.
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

type Lib = typeof import("@/lib/unchecked-school");

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const PREFIX = `ZZ Unchecked Role ${STAMP}`;
const ids: Record<string, string> = {};
let lib: Lib | null = null;

async function school(tag: string): Promise<string> {
  const row = await owner.school.create({
    data: { name: `${PREFIX} ${tag}`, slug: `zz-unchecked-role-${tag.toLowerCase()}-${STAMP}`, code: `ZUR${String(STAMP).slice(-6)}${tag.slice(0, 2).toUpperCase()}`, contactEmail: `zz-unchecked-role-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true },
    select: { id: true },
  });
  return row.id;
}
const user = async (tag: string) => (ids[tag] = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-unchecked-role-${tag.toLowerCase()}-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } })).id);
const place = (userId: string, schoolId: string, data: Record<string, unknown> = {}) => owner.membership.create({ data: { userId, schoolId, role: "STUDENT", status: "ACTIVE", ...data }, select: { id: true } });

/** The binding an office of `schoolId` works under: its school, and the office person. */
const officeOf = (schoolId: string, userId: string) => ({ schoolIds: [schoolId], userId, joinCode: null, isSuperuser: false });
/** A signed-out invitation's binding: no school, no person. */
const signedOut = { schoolIds: [] as string[], userId: null, joinCode: null, isSuperuser: false };

beforeAll(async () => {
  if (!ENV.appUser) return;
  lib = await import("@/lib/unchecked-school").catch(() => null);
  ids.acting = await school("Acting");
  ids.other = await school("Other");
  await user("Office");
  await place(ids.Office!, ids.acting, { role: "ADMIN" });
  await user("OtherOffice");
  await place(ids.OtherOffice!, ids.other, { role: "ADMIN" });
  // A pupil at the acting school who has left a place at another.
  await user("Placed");
  await place(ids.Placed!, ids.acting);
  await place(ids.Placed!, ids.other, { leftAt: new Date() });
  // A teacher at the acting school who is a guardian of a pupil at another.
  await user("Guardian");
  await place(ids.Guardian!, ids.acting, { role: "TEACHER" });
  await user("Child");
  const seat = await place(ids.Child!, ids.other);
  await owner.guardianship.create({ data: { parentUserId: ids.Guardian!, studentMembershipId: seat.id, studentSchoolId: ids.other, relation: "PARENT", status: "ACTIVE" } });
  // A pupil with a place at the acting school alone.
  await user("Here");
  await place(ids.Here!, ids.acting);
});

afterAll(async () => {
  const schools = [ids.acting, ids.other].filter((x): x is string => Boolean(x));
  const users = ["Office", "OtherOffice", "Placed", "Guardian", "Child", "Here"].map((k) => ids[k]).filter((x): x is string => Boolean(x));
  if (users.length) await owner.guardianship.deleteMany({ where: { parentUserId: { in: users } } });
  if (schools.length) {
    await owner.membership.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("the one test and the limit, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("asked under an office's binding of the acting school, the one test sees a place at another school and a guardian's link to a pupil at another school, and nothing for a pupil of the acting school alone", async () => {
    expect(typeof lib?.hasLifeElsewhere, "the one test is one function").toBe("function");
    const ask = (tag: string) => forTenant(officeOf(ids.acting!, ids.Office!), () => lib!.hasLifeElsewhere(ids[tag]!, ids.acting!));
    expect(await ask("Placed"), "a place left at another school").toBe(true);
    expect(await ask("Guardian"), "a guardian of a pupil at another school").toBe(true);
    expect(await ask("Here"), "a pupil of the acting school alone").toBe(false);
  });

  it("the limit reads the acting school's own mark under an office's binding of that school, of another school, and with no school bound, as a signed-out invitation is", async () => {
    expect(typeof lib?.uncheckedSchoolLimitHolds, "the limit is one function").toBe("function");
    for (const [label, tenant] of [["its own office", officeOf(ids.acting!, ids.Office!)], ["another school's office", officeOf(ids.other!, ids.OtherOffice!)], ["no school bound", signedOut]] as const) {
      expect(await forTenant(tenant, () => lib!.uncheckedSchoolLimitHolds(ids.acting!, ids.Placed!)), label).toBe(true);
      expect(await forTenant(tenant, () => lib!.uncheckedSchoolLimitHolds(ids.acting!, ids.Here!)), label).toBe(false);
    }
  });
});
