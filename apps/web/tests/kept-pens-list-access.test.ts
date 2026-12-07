/**
 * THE LIST OF NUMBERS KEPT BACK ASKS ITS OWN ACCESS (decision 0013; src/lib/pupil-records.ts keptBackPupils). The pupils of
 * a checked school whose record holds a PEN that is not on their account are listed for the school's own office, and for
 * the operator, who reads inside the school through the school's door and so leaves a visit; anybody else who asks is
 * refused by the list itself.
 *
 * As the database's owner (tests/setup.ts). Two ZZ schools marked as test fixtures and checked, with ZZ people of this
 * suite's own: an office and a teacher at the first, an office at the second, a person with no place, an operator, and a
 * pupil of the first whose record holds a PEN that is not on the account. Removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AccessError } from "@/lib/access-error";
import { keptBackPupils, officeRecords } from "@/lib/pupil-records";
import { keptBackAt } from "@/lib/superuser";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Kept List ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-kept-list-${who}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];

async function school(tag: string): Promise<void> {
  ids[tag] = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} ${tag}`, slug: `zz-kept-list-${tag.toLowerCase()}-${STAMP}`, code: `ZKL${TAIL.slice(-6)}${tag}`, contactEmail: MAIL(`school-${tag.toLowerCase()}`), timezone: "Asia/Kolkata", verifiedAt: new Date() }, select: { id: true } })).id;
  schools.push(ids[tag]!);
}
async function person(tag: string, data: Record<string, unknown> = {}): Promise<void> {
  ids[tag] = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, ...data }, select: { id: true } })).id;
  people.push(ids[tag]!);
}
async function place(tag: string, schoolTag: string, role: string, data: Record<string, unknown> = {}): Promise<void> {
  seat[tag] = (await db.membership.create({ data: { userId: ids[tag]!, schoolId: ids[schoolTag]!, role, status: "ACTIVE", ...data }, select: { id: true } })).id;
}
function ctx(tag: string, schoolTag: string | null, role: string | null): ActiveContext {
  return {
    sessionId: "test-session", membershipId: schoolTag ? (seat[tag] ?? null) : null, schoolId: schoolTag ? ids[schoolTag]! : null, role,
    user: { id: ids[tag]!, name: `${PREFIX} ${tag}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: tag === "Operator", isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  } as ActiveContext;
}
/** What the list answers a person who asks it for the first school: how many it lists, or that it refused, and by which key. */
const asked = (who: ActiveContext) =>
  keptBackPupils(who, ids.A!).then(
    (rows) => `listed ${rows.length}`,
    (error: unknown) => (error instanceof AccessError ? `refused: ${error.message}` : "another error"),
  );
const visits = () => db.operatorAccess.count({ where: { userId: ids.Operator!, schoolId: ids.A! } });

beforeAll(async () => {
  await school("A");
  await school("B");
  await person("Office");
  await place("Office", "A", "ADMIN");
  await person("Teacher");
  await place("Teacher", "A", "TEACHER");
  await person("OtherOffice");
  await place("OtherOffice", "B", "ADMIN");
  await person("Nobody");
  await person("Operator", { isSuperuser: true });
  await person("Pupil");
  await place("Pupil", "A", "STUDENT", { studentCode: `STU-ZKL${TAIL.slice(-6)}` });
  await db.pupilRecord.create({ data: { schoolId: ids.A!, studentMembershipId: seat.Pupil!, penNumber: `${TAIL}95` } });
});

afterAll(async () => {
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { schoolId: { in: schools } }, { targetId: { in: schools } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.operatorAccess.deleteMany({ where: { OR: [{ userId: { in: people } }, { schoolId: { in: schools } }] } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("the list of numbers kept back is read by the school's own office and by the operator, and it asks that itself", () => {
  it("the school's office is given the list, and so is the operator through the school's door, which records the visit", async () => {
    expect(await asked(ctx("Office", "A", "ADMIN"))).toBe("listed 1");
    const before = await visits();
    const listed = await keptBackAt(ctx("Operator", null, null), ids.A!, true);
    expect(listed.map((p) => p.studentMembershipId)).toEqual([seat.Pupil]);
    expect((await visits()) - before, "visits recorded by the operator's read").toBe(1);
  });

  it("a teacher of the school, the office of another school and a person with no place are each refused by the list itself", async () => {
    expect([await asked(ctx("Teacher", "A", "TEACHER")), await asked(ctx("OtherOffice", "B", "ADMIN")), await asked(ctx("Nobody", null, null))]).toEqual(["refused: access.notAllowed", "refused: access.notAllowed", "refused: access.notAllowed"]);
  });

  it("guard: the office's records door gives its list as before", async () => {
    const records = await officeRecords(ctx("Office", "A", "ADMIN"), false, { keptBack: true });
    expect((records.keptBack ?? []).map((p) => p.studentMembershipId)).toEqual([seat.Pupil]);
  });
});
