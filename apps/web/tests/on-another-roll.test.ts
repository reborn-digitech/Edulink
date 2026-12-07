/**
 * A PUPIL WHO IS ON ANOTHER SCHOOL'S ROLL NOW IS NOT PUT BACK ON THIS ONE: a leaving undone (src/lib/school-record.ts
 * undoDeparture) and a removed school restored (src/lib/superuser.ts restoreSchool) ask the test that the intake and the
 * admission ask before they bring a pupil over (src/lib/pen.ts onAnotherRoll): a STUDENT place at another school that
 * has not been left and is ACTIVE or SUSPENDED.
 *
 * Undoing a leaving is refused for such a pupil, in the school's sentence or the college's, and writes nothing. A restore
 * leaves such a pupil as the removal left them (the place left, the removal's certificate, the closed class place),
 * brings everyone else back as before, and says how many in its answer, in its own row, at the door and in the
 * console's sentence. A place that has been left at the other school is no roll, and a paused one is.
 *
 * As the database's owner (tests/setup.ts), the operator signed in through a minted session. ZZ schools and people of
 * the suite's own, removed after, scoped to them.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import type { Role } from "@/lib/constants";
import { __resetCookies } from "../tests/stubs/next-headers";
import { recordDeparture, undoDeparture } from "@/lib/school-record";
import { removeSchool, restoreSchool } from "@/lib/superuser";
import { restoreSchoolAction } from "@/app/root/actions";
import { POST as restorePost } from "@/app/api/v1/operator/schools/[schoolId]/restore/route";
import { POST as undoPost } from "@/app/api/v1/admin/people/[membershipId]/leaving/undo/route";
import { translator } from "@/lib/i18n/dictionary";

// A suite has no request for Next to revalidate in; the house stub (as tests/restore-plan-price.test.ts).
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const db = new PrismaClient();
const STAMP = Date.now();
const PREFIX = `ZZ OtherRoll ${STAMP}`;
const MAIL = (who: string) => `zz-otherroll-${who.toLowerCase()}-${STAMP}@test.invalid`;
const t = translator("en");
const schools: string[] = [];
const people: string[] = [];
let operatorId = "";
let elsewhereId = "";
let serial = 0;

async function school(tag: string, kind: "SCHOOL" | "COLLEGE" = "SCHOOL"): Promise<string> {
  serial += 1;
  const code = `ZO${String(STAMP).slice(-6)}${String(serial).padStart(2, "0")}`;
  const row = await db.school.create({
    data: { name: `${PREFIX} ${tag}`, slug: `zz-otherroll-${tag.toLowerCase()}-${STAMP}`, code, contactEmail: MAIL(`office-${tag}`), timezone: "Asia/Kolkata", kind, isTestFixture: true, verifiedAt: new Date() },
    select: { id: true },
  });
  schools.push(row.id);
  return row.id;
}

/** A person with a place at a school; a pupil is given a place in a class of the school's too where `classId` is given. */
async function member(schoolId: string, who: string, role: Role, classId?: string): Promise<{ userId: string; membershipId: string }> {
  const userId = (await db.user.create({ data: { name: `${PREFIX} ${who}`, email: MAIL(who), isTestFixture: true, prefs: "{}" }, select: { id: true } })).id;
  people.push(userId);
  const membershipId = (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE", joinedAt: new Date(Date.now() - 200 * 86_400_000) }, select: { id: true } })).id;
  if (classId) await db.enrollment.create({ data: { schoolId, classId, studentMembershipId: membershipId, status: "ACTIVE" } });
  return { userId, membershipId };
}

/** The pupil's place at the other school: on its roll, paused there, or left. */
async function placeElsewhere(userId: string, state: "ACTIVE" | "SUSPENDED" | "LEFT"): Promise<void> {
  await db.membership.create({ data: { userId, schoolId: elsewhereId, role: "STUDENT", status: state === "SUSPENDED" ? "SUSPENDED" : "ACTIVE", leftAt: state === "LEFT" ? new Date() : null, joinedAt: new Date() } });
}

function admin(schoolId: string, who: { userId: string; membershipId: string }): ActiveContext {
  return {
    sessionId: `zz-otherroll-${STAMP}`,
    membershipId: who.membershipId,
    schoolId,
    role: "ADMIN",
    user: {
      id: who.userId, name: "ZZ admin", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null },
    },
  };
}

async function asOperator(): Promise<ActiveContext> {
  __resetCookies();
  await createSession(operatorId);
  return (await getSession())!;
}

const place = (membershipId: string) => db.membership.findUniqueOrThrow({ where: { id: membershipId }, select: { leftAt: true, status: true } });

beforeAll(async () => {
  operatorId = (await db.user.create({ data: { name: `${PREFIX} Operator`, email: MAIL("operator"), isSuperuser: true, isTestFixture: true }, select: { id: true } })).id;
  people.push(operatorId);
  elsewhereId = await school("Elsewhere");
});

afterAll(async () => {
  __resetCookies();
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { schoolId: null, actorUserId: { in: people } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.schoolRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: schools } } });
  await db.class.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a leaving is not undone for a pupil who is on another school's roll now", () => {
  let schoolId = "";
  let office: { userId: string; membershipId: string };

  /** A pupil of the school whose leaving is recorded, as the office records it. */
  async function leaver(who: string, at = schoolId, by = office): Promise<{ userId: string; membershipId: string }> {
    const pupil = await member(at, who, "STUDENT");
    expect((await recordDeparture(admin(at, by), pupil.membershipId, { reason: "LEFT" })).ok).toBe(true);
    return pupil;
  }

  beforeAll(async () => {
    schoolId = await school("Undo");
    office = await member(schoolId, "Undo Admin", "ADMIN");
  });

  it("undoing a leaving is refused for a pupil who is on another school's roll now, and writes nothing", async () => {
    const pupil = await leaver("Undo OnRoll");
    await placeElsewhere(pupil.userId, "ACTIVE");
    const before = await place(pupil.membershipId);
    expect(await undoDeparture(admin(schoolId, office), pupil.membershipId)).toEqual({ ok: false, errorKey: "refusal.onAnotherRoll" });
    expect(await place(pupil.membershipId)).toEqual(before);
    expect(before.leftAt).not.toBeNull();
    expect(await db.schoolRecord.count({ where: { schoolId, studentMembershipId: pupil.membershipId } })).toBe(1);
    expect(await db.auditLog.count({ where: { schoolId, action: "student.leave.undo", targetId: pupil.membershipId } })).toBe(0);
  });

  it("a place paused at the other school is on its roll: the undo is refused", async () => {
    const pupil = await leaver("Undo Paused");
    await placeElsewhere(pupil.userId, "SUSPENDED");
    expect(await undoDeparture(admin(schoolId, office), pupil.membershipId)).toEqual({ ok: false, errorKey: "refusal.onAnotherRoll" });
    expect((await place(pupil.membershipId)).leftAt).not.toBeNull();
  });

  it("at a college the refusal is the college's sentence", async () => {
    const collegeId = await school("UndoCollege", "COLLEGE");
    const collegeOffice = await member(collegeId, "UndoCollege Admin", "ADMIN");
    const student = await leaver("UndoCollege OnRoll", collegeId, collegeOffice);
    await placeElsewhere(student.userId, "ACTIVE");
    expect(await undoDeparture(admin(collegeId, collegeOffice), student.membershipId)).toEqual({ ok: false, errorKey: "refusal.onAnotherRollCollege" });
    expect(t("refusal.onAnotherRollCollege")).toBe("This student is on the roll of another college or school now, so their leaving here cannot be undone.");
    expect(t("refusal.onAnotherRoll")).toBe("This pupil is on the roll of another school or college now, so their leaving here cannot be undone.");
  });

  it("the undo's door answers the refusal as a sentence in the asker's language, and writes nothing", async () => {
    const pupil = await leaver("Undo Door");
    await placeElsewhere(pupil.userId, "ACTIVE");
    __resetCookies();
    await createSession(office.userId, { schoolId, role: "ADMIN" });
    const answered = await undoPost(new Request(`http://localhost/api/v1/admin/people/${pupil.membershipId}/leaving/undo`, { method: "POST" }), { params: Promise.resolve({ membershipId: pupil.membershipId }) });
    expect(answered.status).toBe(422);
    expect(await answered.json()).toMatchObject({ error: "This pupil is on the roll of another school or college now, so their leaving here cannot be undone." });
    expect((await place(pupil.membershipId)).leftAt).not.toBeNull();
  });

  it("guard: a pupil whose place at the other school has been left has the leaving undone", async () => {
    const pupil = await leaver("Undo LeftThere");
    await placeElsewhere(pupil.userId, "LEFT");
    expect(await undoDeparture(admin(schoolId, office), pupil.membershipId)).toEqual({ ok: true });
    expect((await place(pupil.membershipId)).leftAt).toBeNull();
  });

  it("guard: a pupil on no other roll has the leaving undone, as before", async () => {
    const pupil = await leaver("Undo Plain");
    expect(await undoDeparture(admin(schoolId, office), pupil.membershipId)).toEqual({ ok: true });
    expect((await place(pupil.membershipId)).leftAt).toBeNull();
    expect(await db.auditLog.count({ where: { schoolId, action: "student.leave.undo", targetId: pupil.membershipId } })).toBe(1);
  });
});

describe("a removed school restored leaves as left a pupil who is on another school's roll now", () => {
  /** A school with a class, a teacher and the pupils named, each in the class. */
  async function roll(tag: string, pupils: string[], kind: "SCHOOL" | "COLLEGE" = "SCHOOL") {
    const schoolId = await school(tag, kind);
    const classId = (await db.class.create({ data: { schoolId, name: `${PREFIX} ${tag} Class`, gradeLevel: "5", joinCode: `ZOC${String(STAMP).slice(-6)}${String(serial).padStart(2, "0")}` }, select: { id: true } })).id;
    const teacher = await member(schoolId, `${tag} Teacher`, "TEACHER");
    const made: Record<string, { userId: string; membershipId: string }> = {};
    for (const who of pupils) made[who] = await member(schoolId, `${tag} ${who}`, "STUDENT", classId);
    return { schoolId, teacher, pupils: made };
  }

  const classPlace = async (membershipId: string) => (await db.enrollment.findFirstOrThrow({ where: { studentMembershipId: membershipId }, select: { status: true } })).status;
  const certificates = (schoolId: string, membershipId: string) => db.schoolRecord.count({ where: { schoolId, studentMembershipId: membershipId } });
  const restoreRow = async (schoolId: string) => {
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "superuser.school.restore", targetId: schoolId }, orderBy: { createdAt: "desc" }, select: { meta: true } });
    return JSON.parse(row.meta ?? "{}") as Record<string, unknown>;
  };

  it("a restore leaves such a pupil as the removal left them, the place left, the removal's certificate standing and the class place closed; a pupil who has left the other school, a pupil on no other roll and the staff are back; the answer and the restore's row say how many", async () => {
    const op = await asOperator();
    const { schoolId, teacher, pupils } = await roll("Restore", ["OnRoll", "LeftThere", "Plain"]);
    expect(await removeSchool(op, schoolId)).toEqual({ ok: true });
    const removedAt = (await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { removedAt: true } })).removedAt!;
    await placeElsewhere(pupils.OnRoll!.userId, "ACTIVE");
    await placeElsewhere(pupils.LeftThere!.userId, "LEFT");

    expect(await restoreSchool(op, schoolId)).toEqual({ ok: true, pupilsOnOtherRolls: 1 });

    expect((await place(pupils.OnRoll!.membershipId)).leftAt).toEqual(removedAt);
    expect(await certificates(schoolId, pupils.OnRoll!.membershipId)).toBe(1);
    expect(await classPlace(pupils.OnRoll!.membershipId)).toBe("REMOVED");
    for (const back of [pupils.LeftThere!, pupils.Plain!]) {
      expect((await place(back.membershipId)).leftAt).toBeNull();
      expect(await certificates(schoolId, back.membershipId)).toBe(0);
      expect(await classPlace(back.membershipId)).toBe("ACTIVE");
    }
    expect((await place(teacher.membershipId)).leftAt).toBeNull();
    // Three of the four places the removal closed are open again, and one pupil stays left.
    expect(await restoreRow(schoolId)).toMatchObject({ members: 3, certificates: 2, enrollments: 2, pupilsOnOtherRolls: 1 });
  });

  it("guard: a restore with no such pupil answers as before, and its row holds no count of them", async () => {
    const op = await asOperator();
    const { schoolId, pupils } = await roll("RestorePlain", ["Plain"]);
    expect(await removeSchool(op, schoolId)).toEqual({ ok: true });
    expect(await restoreSchool(op, schoolId)).toEqual({ ok: true });
    expect((await place(pupils.Plain!.membershipId)).leftAt).toBeNull();
    expect(await restoreRow(schoolId)).not.toHaveProperty("pupilsOnOtherRolls");
  });

  it("at a college the answer says so, and each such student is counted; the door answers the same, and the console's action says the college's sentence", async () => {
    const op = await asOperator();
    const lib = await roll("RestoreCollege", ["OnRollA", "OnRollB"], "COLLEGE");
    expect(await removeSchool(op, lib.schoolId)).toEqual({ ok: true });
    await placeElsewhere(lib.pupils.OnRollA!.userId, "ACTIVE");
    await placeElsewhere(lib.pupils.OnRollB!.userId, "SUSPENDED");
    expect(await restoreSchool(op, lib.schoolId)).toEqual({ ok: true, pupilsOnOtherRolls: 2, atCollege: true });

    const door = await roll("RestoreDoor", ["OnRollA", "OnRollB"], "COLLEGE");
    expect(await removeSchool(op, door.schoolId)).toEqual({ ok: true });
    for (const who of Object.values(door.pupils)) await placeElsewhere(who.userId, "ACTIVE");
    const answered = await restorePost(new Request(`http://localhost/api/v1/operator/schools/${door.schoolId}/restore`, { method: "POST" }), { params: Promise.resolve({ schoolId: door.schoolId }) });
    expect(answered.status).toBe(200);
    expect(await answered.json()).toEqual({ ok: true, pupilsOnOtherRolls: 2, atCollege: true });

    const action = await roll("RestoreAction", ["OnRollA", "OnRollB"], "COLLEGE");
    expect(await removeSchool(op, action.schoolId)).toEqual({ ok: true });
    for (const who of Object.values(action.pupils)) await placeElsewhere(who.userId, "ACTIVE");
    expect(await restoreSchoolAction(action.schoolId)).toEqual({ ok: true, notice: "2 students are on the roll of another college or school now and stay recorded as left here." });
  });

  it("the console's action says, after a restore that left one pupil as left, the school's sentence for one, and after one that left none, no sentence", async () => {
    const op = await asOperator();
    const one = await roll("ActionOne", ["OnRoll", "Plain"]);
    expect(await removeSchool(op, one.schoolId)).toEqual({ ok: true });
    await placeElsewhere(one.pupils.OnRoll!.userId, "ACTIVE");
    expect(await restoreSchoolAction(one.schoolId)).toEqual({ ok: true, notice: "1 pupil is on the roll of another school or college now and stays recorded as left here." });
    expect(t("root.restoredOnOtherRolls", { count: 3 })).toBe("3 pupils are on the roll of another school or college now and stay recorded as left here.");
    expect(t("root.restoredOnOtherRollsCollegeOne")).toBe("1 student is on the roll of another college or school now and stays recorded as left here.");

    const none = await roll("ActionNone", ["Plain"]);
    expect(await removeSchool(op, none.schoolId)).toEqual({ ok: true });
    expect(await restoreSchoolAction(none.schoolId)).toEqual({ ok: true });
  });
});
