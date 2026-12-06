import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { setActiveContext } from "@/lib/session";
import { hashToken, generateToken } from "@/lib/crypto";

/**
 * Switching role or school on an existing session.
 *
 * The role switcher is the one place a signed-in user asks to BE something else,
 * and the request is entirely client-supplied — a role string and a school id
 * off a form. So the only thing standing between "I would like to be an admin"
 * and being one is the re-check inside `setActiveContext`.
 *
 * PARENT is the interesting case and the reason this file exists. Every other
 * role is proved by a Membership row; PARENT has none by design (see
 * constants.ts) and is proved by an ACTIVE Guardianship instead. That means it
 * takes a *different* branch from every other role — one that had no test.
 * A branch that grants a role and has never run is worth pinning.
 *
 * On two ZZ schools of the suite's own, with its own ZZ people; everything it writes is at those schools or on those
 * people, and all of it is removed afterwards.
 */

const db = new PrismaClient();

/** One stamp per run: every name, address, slug and code the suite makes carries it. */
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Switch ${TAG}`;
/** Every school and person the suite makes, for its clean-up. */
const madeSchools: string[] = [];
const madePeople: string[] = [];

let teacherUserId: string;
let teacherSchoolId: string;
let otherSchoolId: string;
let parentUserId: string;
let sessionId: string;
let parentSessionId: string;

async function school(tag: string, timezone: string) {
  const id = (
    await db.school.create({
      data: {
        name: `${PREFIX} ${tag}`,
        slug: `zz-switch-${tag.toLowerCase()}-${TAG}`,
        code: `ZZSW${tag}${String(STAMP).slice(-6)}`,
        contactEmail: `zz-switch-${tag.toLowerCase()}-${STAMP}@test.invalid`,
        timezone,
        isTestFixture: true,
        verifiedAt: new Date(),
      },
      select: { id: true },
    })
  ).id;
  madeSchools.push(id);
  return id;
}

async function person(tag: string) {
  const id = (
    await db.user.create({
      data: { name: `${PREFIX} ${tag}`, email: `zz-switch-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true },
      select: { id: true },
    })
  ).id;
  madePeople.push(id);
  return id;
}

beforeAll(async () => {
  teacherSchoolId = await school("A", "Europe/London");
  // The second school, where the teacher holds no place.
  otherSchoolId = await school("B", "America/New_York");

  teacherUserId = await person("Teacher");
  await db.membership.create({ data: { userId: teacherUserId, schoolId: teacherSchoolId, role: "TEACHER", status: "ACTIVE" } });

  // A parent whose one ACTIVE guardianship is of a pupil at the first school.
  const pupilUserId = await person("Pupil");
  const pupilMembershipId = (
    await db.membership.create({ data: { userId: pupilUserId, schoolId: teacherSchoolId, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })
  ).id;
  parentUserId = await person("Parent");
  await db.guardianship.create({ data: { parentUserId, studentMembershipId: pupilMembershipId, studentSchoolId: teacherSchoolId, status: "ACTIVE" } });

  sessionId = (await session(teacherUserId)).id;
  parentSessionId = (await session(parentUserId)).id;
});

afterAll(async () => {
  // The suite's own alone, by its lists: the sessions of its people, its schools' log and the rows with no school written
  // by its people, their notices, the guardianships and places at its schools, then the schools and the people.
  await db.session.deleteMany({ where: { userId: { in: madePeople } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: madeSchools } }, { schoolId: null, actorUserId: { in: madePeople } }] } });
  await db.notification.deleteMany({ where: { userId: { in: madePeople } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: madeSchools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.school.deleteMany({ where: { id: { in: madeSchools } } });
  await db.user.deleteMany({ where: { id: { in: madePeople } } });
  await db.$disconnect();
});

function session(userId: string) {
  return db.session.create({
    data: {
      userId,
      tokenHash: hashToken(generateToken()),
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
}

describe("roles proved by a membership", () => {
  it("accepts a role the user actually holds at that school", async () => {
    const ok = await setActiveContext(sessionId, teacherUserId, {
      schoolId: teacherSchoolId,
      role: "TEACHER",
    });
    expect(ok).toBe(true);

    const row = await db.session.findUniqueOrThrow({ where: { id: sessionId } });
    expect(row.activeRole).toBe("TEACHER");
    expect(row.activeSchoolId).toBe(teacherSchoolId);
  });

  it("⚠ refuses a role the user does not hold", async () => {
    // The teacher teaches, is not an admin, and asking nicely must not make them one.
    const ok = await setActiveContext(sessionId, teacherUserId, {
      schoolId: teacherSchoolId,
      role: "ADMIN",
    });
    expect(ok).toBe(false);

    const row = await db.session.findUniqueOrThrow({ where: { id: sessionId } });
    expect(row.activeRole).toBe("TEACHER"); // unchanged
  });

  it("⚠ refuses the right role at the wrong school", async () => {
    // The whole point of the second school: "is a teacher somewhere" must
    // never be enough.
    const ok = await setActiveContext(sessionId, teacherUserId, {
      schoolId: otherSchoolId,
      role: "TEACHER",
    });
    expect(ok).toBe(false);
  });

  it("refuses a membership role with no school at all", async () => {
    const ok = await setActiveContext(sessionId, teacherUserId, {
      schoolId: null,
      role: "TEACHER",
    });
    expect(ok).toBe(false);
  });
});

describe("PARENT, which no membership proves", () => {
  it("accepts a guardian, with no school scope", async () => {
    // A parent legitimately spans schools, so schoolId stays null here — which
    // is exactly why this cannot go through the membership check.
    const ok = await setActiveContext(parentSessionId, parentUserId, {
      schoolId: null,
      role: "PARENT",
    });
    expect(ok).toBe(true);

    const row = await db.session.findUniqueOrThrow({ where: { id: parentSessionId } });
    expect(row.activeRole).toBe("PARENT");
    expect(row.activeSchoolId).toBeNull();
  });

  it("⚠ refuses someone with no active guardianship", async () => {
    // A fresh account with no guardianship of ANY kind. A class teacher is the
    // stand-in guardian of their unclaimed pupils (standin-guardian.ts), so a
    // teacher holding PARENT would be that feature working rather than the check
    // failing. The claim under test: no active guardianship, no PARENT role.
    const nobody = await db.user.create({
      data: { name: "ZZ No Guardianship", email: `zz-switch-noguard-${STAMP}@test.invalid`, isTestFixture: true },
      select: { id: true },
    });
    madePeople.push(nobody.id);
    const strayId = `zz-noguard-session-${Date.now()}`;
    await db.session.create({
      data: {
        id: strayId,
        userId: nobody.id,
        tokenHash: `zz-noguard-${Date.now()}`,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });

    try {
      const ok = await setActiveContext(strayId, nobody.id, {
        schoolId: null,
        role: "PARENT",
      });
      expect(ok).toBe(false);
    } finally {
      await db.session.delete({ where: { id: strayId } });
      await db.user.delete({ where: { id: nobody.id } });
    }
  });

  it("⚠ refuses a parent whose guardianships have all been revoked", async () => {
    const links = await db.guardianship.findMany({
      where: { parentUserId, status: "ACTIVE" },
      select: { id: true },
    });
    expect(links.length).toBeGreaterThan(0);
    const ids = links.map((l) => l.id);

    await db.guardianship.updateMany({ where: { id: { in: ids } }, data: { status: "REVOKED" } });
    try {
      const ok = await setActiveContext(parentSessionId, parentUserId, {
        schoolId: null,
        role: "PARENT",
      });
      expect(ok).toBe(false);
    } finally {
      await db.guardianship.updateMany({ where: { id: { in: ids } }, data: { status: "ACTIVE" } });
    }
  });
});
