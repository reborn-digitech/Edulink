/**
 * THE PEN AT A SCHOOL THE OPERATOR HAS NOT CHECKED, AS THE APPLICATION ROLE (decision 0013, rule 1). The record's first
 * PEN, the intake's PEN, the ask for a change of PEN and the head's decision on one, each run under the acting school's
 * binding with the application's own role, for a person whose tie to another school is a place there: a place the
 * school's own binding cannot read, so each answer shows that the limit reads the person's places under the person's own
 * binding, not the school's. And an intake row that carries the number on the school's own record of a pupil of its own
 * who has left, with that pupil's date of birth: the record and the date of birth on the account are read under the
 * school's own binding, and the pupil comes back on the place they had.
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
import { savePupilRecord } from "@/lib/pupil-records";
import { admitPupils } from "@/lib/intake";
import { decidePenChange, proposePenChange } from "@/lib/pen-changes";
import type { IntakeRow } from "@/lib/csv";
import type { ActiveContext } from "@/lib/session";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Unchecked PEN Role ${STAMP}`;
const BORN = "2013-04-04";
const ids: Record<string, string> = {};
const users: string[] = [];

const school = async (tag: string) =>
  (ids[tag] = (await owner.school.create({ data: { name: `${PREFIX} ${tag}`, slug: `zz-unchecked-pen-role-${tag.toLowerCase()}-${STAMP}`, code: `ZUR${TAIL.slice(-6)}${tag}`, contactEmail: `zz-unchecked-pen-role-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id);
async function user(tag: string, extra: Record<string, unknown> = {}): Promise<string> {
  const id = (await owner.user.create({ data: { name: `ZZ Unchecked PEN Role ${tag}`, email: `zz-unchecked-pen-role-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, ...extra }, select: { id: true } })).id;
  users.push(id);
  return (ids[tag] = id);
}
const place = async (userId: string, schoolId: string, role = "STUDENT", data: Record<string, unknown> = {}) => (await owner.membership.create({ data: { userId, schoolId, role, status: "ACTIVE", ...data }, select: { id: true } })).id;
const ctxOf = (userId: string, membershipId: string, role: string): ActiveContext => ({
  sessionId: "test", membershipId, schoolId: ids.U!, role: role as ActiveContext["role"],
  user: { id: userId, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
    prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
const bound = (userId: string) => ({ schoolIds: [ids.U!], userId, joinCode: null, isSuperuser: false });

beforeAll(async () => {
  if (!ENV.appUser) return;
  await school("U");
  await school("O");
  ids.officeSeat = await place(await user("Office"), ids.U!, "ADMIN");
  ids.headSeat = await place(await user("Head"), ids.U!, "PRINCIPAL");
  // A pupil of U with a place left at O, and no PEN; another with a PEN and an ask for its change.
  ids.pupilSeat = await place(await user("Pupil"), ids.U!);
  await place(ids.Pupil!, ids.O!, "STUDENT", { leftAt: new Date() });
  ids.askedSeat = await place(await user("Asked", { penNumber: `71${TAIL}` }), ids.U!);
  await place(ids.Asked!, ids.O!, "STUDENT", { leftAt: new Date() });
  ids.request = (await owner.penChangeRequest.create({ data: { schoolId: ids.U!, studentMembershipId: ids.askedSeat, fromPen: `71${TAIL}`, toPen: `72${TAIL}`, reason: "ZZ a typing slip", requestedByUserId: ids.Office!, guardianWaived: true }, select: { id: true } })).id;
  // A pupil coming back to U by the code U gave them, with a place left at O.
  await user("Back", { birthdate: new Date(`${BORN}T00:00:00.000Z`), isMinor: true });
  await place(ids.Back!, ids.U!, "STUDENT", { studentCode: `STU-ZURBACK${TAIL.slice(-5)}`, leftAt: new Date("2026-04-30T00:00:00.000Z") });
  await place(ids.Back!, ids.O!, "STUDENT", { leftAt: new Date("2026-05-31T00:00:00.000Z") });
  await owner.class.create({ data: { schoolId: ids.U!, name: `${PREFIX} 6A`, gradeLevel: "6", joinCode: `ZUR-${TAIL.slice(-6)}` } });
  // A pupil of U's own who has left, whose PEN stands on U's record of them and on no account.
  await user("Kept", { birthdate: new Date(`${BORN}T00:00:00.000Z`), isMinor: true });
  ids.keptSeat = await place(ids.Kept!, ids.U!, "STUDENT", { leftAt: new Date("2026-04-30T00:00:00.000Z") });
  await owner.pupilRecord.create({ data: { schoolId: ids.U!, studentMembershipId: ids.keptSeat, penNumber: `76${TAIL}` } });
});

afterAll(async () => {
  const schools = [ids.U, ids.O].filter((x): x is string => Boolean(x));
  if (users.length) {
    await owner.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: users } }, { schoolId: { in: schools } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (schools.length) {
    await owner.penChangeRequest.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    await owner.enrollment.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.class.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.membership.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.rateLimit.deleteMany({ where: { bucket: { in: schools.flatMap((s) => [`intake:links:${s}`, `intake:lists:${s}`]) } } });
  }
  if (users.length) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("the PEN at a school not checked, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("under the acting school's binding, the record's first PEN and the ask for a change are refused for a person whose tie elsewhere is a place left there", async () => {
    const office = ctxOf(ids.Office!, ids.officeSeat!, "ADMIN");
    await expect(forTenant(bound(ids.Office!), () => savePupilRecord(office, ids.pupilSeat!, { penNumber: `73${TAIL}` }))).rejects.toMatchObject({ key: "refusal.schoolNotCheckedYet", field: "penNumber" });
    await expect(forTenant(bound(ids.Office!), () => proposePenChange(office, ids.askedSeat!, { toPen: `74${TAIL}`, reason: "ZZ another slip" }))).rejects.toMatchObject({ key: "refusal.schoolNotCheckedYet", field: "toPen" });
    expect((await owner.user.findUniqueOrThrow({ where: { id: ids.Pupil! }, select: { penNumber: true } })).penNumber).toBeNull();
  });

  it("under the acting school's binding, the head's decision on an ask is refused for such a person, and the ask stays pending", async () => {
    await expect(forTenant(bound(ids.Head!), () => decidePenChange(ctxOf(ids.Head!, ids.headSeat!, "PRINCIPAL"), ids.request!, { approve: true }))).rejects.toMatchObject({ key: "refusal.schoolNotCheckedYet" });
    expect((await owner.penChangeRequest.findUniqueOrThrow({ where: { id: ids.request! }, select: { status: true } })).status).toBe("PENDING");
  });

  it("under the acting school's binding, the intake leaves the PEN off for a returning pupil whose tie elsewhere is a place left there, and the row says so", async () => {
    const row = { line: 2, name: `${PREFIX} Back`, birthdateKey: BORN, className: `${PREFIX} 6A`, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: `STU-ZURBACK${TAIL.slice(-5)}`, pen: `75${TAIL}`, admissionDateKey: null } as IntakeRow;
    const res = await forTenant(bound(ids.Office!), () => admitPupils(ctxOf(ids.Office!, ids.officeSeat!, "ADMIN"), [row]));
    expect(res.outcomes[0]).toMatchObject({ status: "admitted", penNoteKey: "intake.penNotChecked" });
    expect((await owner.user.findUniqueOrThrow({ where: { id: ids.Back! }, select: { penNumber: true } })).penNumber).toBeNull();
  });

  it("under the acting school's binding, an intake row that carries the number on the school's record of a pupil of its own who has left, with that pupil's date of birth, takes the pupil back on the place they had", async () => {
    const row = { line: 2, name: `${PREFIX} Kept as typed`, birthdateKey: BORN, className: `${PREFIX} 6A`, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: null, pen: `76${TAIL}`, admissionDateKey: null } as IntakeRow;
    const res = await forTenant(bound(ids.Office!), () => admitPupils(ctxOf(ids.Office!, ids.officeSeat!, "ADMIN"), [row]));
    expect(res.outcomes[0]).toMatchObject({ status: "admitted", linked: true, penNoteKey: "intake.penKeptOnRecord" });
    expect(await owner.membership.findUniqueOrThrow({ where: { id: ids.keptSeat! }, select: { status: true, leftAt: true } })).toEqual({ status: "ACTIVE", leftAt: null });
    expect((await owner.user.findUniqueOrThrow({ where: { id: ids.Kept! }, select: { penNumber: true } })).penNumber).toBeNull();
  });
});
