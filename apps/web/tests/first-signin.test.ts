import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AccessError } from "@/lib/tenancy";
import { issueFirstSignIn, redeemFirstSignIn, MAX_FIRST_SIGNIN_ATTEMPTS, FIRST_SIGNIN_PURPOSE } from "@/lib/first-signin";
import { verifyPassword } from "@/lib/crypto";
import { HANDLE_DOMAIN } from "@/lib/login-name";
import type { ActiveContext } from "@/lib/session";

/**
 * A pupil's first sign-in, issued by the school. What holds: only a handle
 * pupil gets a code (an address uses Forgot password); the code is one-shot,
 * only the newest works, five wrong tries spend it, and redeeming it sets
 * the password, revokes every session and consumes every other token; every
 * failure reads the same.
 *
 * NOT COVERED HERE: the row-level fence. This suite's connection is not
 * fenced, and the live walkthrough found the membership lookup reading
 * nothing behind RLS with no session — hence the `forSchool` in the lib.
 *
 * On a ZZ school of the suite's own, with its own ZZ admin, teacher and pupils; everything it writes is at that school, on
 * those people, or on the ZZ school and people one case makes for itself, and all of it is removed afterwards.
 */

const db = new PrismaClient();
function ctx(over: Partial<ActiveContext> & { userId: string }): ActiveContext {
  return {
    sessionId: "test", membershipId: over.membershipId ?? null, schoolId: over.schoolId ?? null, role: over.role ?? null,
    user: { id: over.userId, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
}

const STAMP = Date.now();
const TAG = STAMP.toString(36);
const HANDLE = `zzfirst.${TAG}`;
const EMAIL_PUPIL = `zz.first.email.${TAG}@test.invalid`;
let admin: ActiveContext;
let teacher: ActiveContext;
let schoolId: string;
let pupilUserId: string;
let pupilMembershipId: string;
let emailPupilMembershipId: string;
/** Every person the suite makes outside a case, for the cleanup. */
const people: string[] = [];

async function person(name: string, email: string, extra: Record<string, unknown> = {}) {
  const made = await db.user.create({ data: { name, email, prefs: "{}", isTestFixture: true, ...extra }, select: { id: true } });
  people.push(made.id);
  return made.id;
}

beforeAll(async () => {
  schoolId = (await db.school.create({ data: { name: `ZZ First Sign-in ${TAG}`, slug: `zz-first-signin-${TAG}`, code: `ZZFS${String(STAMP).slice(-6)}`, contactEmail: `zz-first-signin-${TAG}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, verifiedAt: new Date() }, select: { id: true } })).id;
  const adminId = await person("ZZ First Admin", `zz-first-admin-${TAG}@test.invalid`);
  const teacherId = await person("ZZ First Teacher", `zz-first-teacher-${TAG}@test.invalid`);
  admin = ctx({ userId: adminId, membershipId: (await db.membership.create({ data: { userId: adminId, schoolId, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id, schoolId, role: "ADMIN" });
  teacher = ctx({ userId: teacherId, membershipId: (await db.membership.create({ data: { userId: teacherId, schoolId, role: "TEACHER", status: "ACTIVE" }, select: { id: true } })).id, schoolId, role: "TEACHER" });
  pupilUserId = await person("ZZ First Pupil", `${HANDLE}@${HANDLE_DOMAIN}`, { isMinor: true });
  pupilMembershipId = (await db.membership.create({ data: { userId: pupilUserId, schoolId, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZZFIRST${TAG}` } })).id;
  const withEmail = await person("ZZ First Email Pupil", EMAIL_PUPIL);
  emailPupilMembershipId = (await db.membership.create({ data: { userId: withEmail, schoolId, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZZFIRSTE${TAG}` } })).id;
});

afterAll(async () => {
  // Scoped to the suite's own school and people: its log, the codes and sessions of its people, their places, the
  // people and the school.
  if (schoolId) await db.auditLog.deleteMany({ where: { schoolId } });
  await db.auditLog.deleteMany({ where: { actorUserId: { in: people } } });
  await db.authToken.deleteMany({ where: { userId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  if (schoolId) await db.membership.deleteMany({ where: { schoolId } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  if (schoolId) await db.school.deleteMany({ where: { id: schoolId } });
  await db.$disconnect();
});

describe("issuing a first sign-in", () => {
  it("⚠ only an admin, only for a pupil with nowhere else to send a code", async () => {
    await expect(issueFirstSignIn(teacher, pupilMembershipId)).rejects.toBeInstanceOf(AccessError);
    expect(await issueFirstSignIn(admin, emailPupilMembershipId)).toMatchObject({ ok: false, errorKey: "firstSignin.hasAddressUseForgot" });
  });

  it("⚠ never for an account that already has a sign-in: a password, a verified address, or a life at another school", async () => {
    /**
     * Redeeming the code SETS THE PASSWORD. An admin who could issue one for
     * an account with a password, or for a pupil linked in from another
     * school, could take that account over — which is what the intake hole
     * this closes came down to. Refused by name of the rule, and nothing
     * minted.
     */
    const suffix = String(Date.now()).slice(-6);
    // The other school is the case's own ZZ school. It and the case's people are made inside the try, each id kept as it
    // is made, so that the finally removes whatever was made, whichever step fails.
    let otherId: string | undefined;
    const ids: string[] = [];
    const mk = async (handle: string, extra: Record<string, unknown> = {}) => {
      const made = await db.user.create({ data: { name: `ZZ First ${handle}`, email: `${handle}@${HANDLE_DOMAIN}`, prefs: "{}", isMinor: true, isTestFixture: true, ...extra }, select: { id: true } });
      ids.push(made.id);
      return made;
    };
    try {
      otherId = (await db.school.create({ data: { name: `ZZ First Other ${suffix}`, slug: `zz-first-other-${suffix}`, code: `ZZFO${suffix}`, contactEmail: `zz-first-other-${suffix}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
      await mk(`zzfirst.pw${suffix}`, { passwordHash: "not-a-real-hash" });
      await mk(`zzfirst.ve${suffix}`, { emailVerifiedAt: new Date() });
      const elsewhere = await mk(`zzfirst.el${suffix}`);
      const guards = await mk(`zzfirst.gu${suffix}`);
      const memberships = await Promise.all(ids.map((userId, i) => db.membership.create({ data: { userId, schoolId, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZZF${i}${suffix}` }, select: { id: true } })));
      const atOther = await db.membership.create({ data: { userId: elsewhere.id, schoolId: otherId, role: "STUDENT", status: "ACTIVE", leftAt: new Date(), studentCode: `STU-ZZFX${suffix}` }, select: { id: true } });
      await db.guardianship.create({ data: { parentUserId: guards.id, studentMembershipId: atOther.id, studentSchoolId: otherId, relation: "PARENT", status: "ACTIVE" } });
      for (const m of memberships) {
        expect(await issueFirstSignIn(admin, m.id)).toMatchObject({ ok: false, errorKey: "firstSignin.notEligible" });
      }
      expect(await db.authToken.count({ where: { userId: { in: ids }, purpose: FIRST_SIGNIN_PURPOSE } })).toBe(0);
    } finally {
      await db.guardianship.deleteMany({ where: { parentUserId: { in: ids } } });
      await db.membership.deleteMany({ where: { userId: { in: ids } } });
      await db.user.deleteMany({ where: { id: { in: ids } } });
      if (otherId) await db.school.deleteMany({ where: { id: otherId } });
    }
  });

  it("mints a readable code on the handle, and a new one replaces the old", async () => {
    const first = await issueFirstSignIn(admin, pupilMembershipId);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.issued.handle).toBe(HANDLE);
    expect(first.issued.code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    const second = await issueFirstSignIn(admin, pupilMembershipId);
    expect(second.ok).toBe(true);
    expect(await db.authToken.count({ where: { userId: pupilUserId, purpose: FIRST_SIGNIN_PURPOSE, consumedAt: null } })).toBe(1);
    // The first code is dead.
    expect(await redeemFirstSignIn(HANDLE, first.issued.code, "Sunflower-2031")).toMatchObject({ ok: false, errorKey: "firstSignin.noMatch" });
  });
});

describe("redeeming it", () => {
  it("⚠ a weak password does not spend an attempt; the right code sets it, signs everyone out, and is gone", async () => {
    const issued = await issueFirstSignIn(admin, pupilMembershipId);
    if (!issued.ok) throw new Error("no code");
    const stale = await db.session.create({ data: { userId: pupilUserId, tokenHash: `zz-first-${Date.now()}`, expiresAt: new Date(Date.now() + 86_400_000) } });

    const weak = await redeemFirstSignIn(HANDLE, issued.issued.code, "short");
    expect(weak.ok).toBe(false);
    expect(weak).not.toMatchObject({ errorKey: "firstSignin.noMatch" });

    const done = await redeemFirstSignIn(HANDLE, issued.issued.code.toLowerCase().replace("-", " "), "Sunflower-2031");
    expect(done).toMatchObject({ ok: true, userId: pupilUserId, schoolId });
    const user = await db.user.findUniqueOrThrow({ where: { id: pupilUserId } });
    expect(await verifyPassword(user.passwordHash!, "Sunflower-2031")).toBe(true);
    expect((await db.session.findUniqueOrThrow({ where: { id: stale.id } })).revokedAt).not.toBeNull();
    expect(await db.authToken.count({ where: { userId: pupilUserId, consumedAt: null } })).toBe(0);
    // One-shot.
    expect(await redeemFirstSignIn(HANDLE, issued.issued.code, "Sunflower-2032")).toMatchObject({ ok: false, errorKey: "firstSignin.noMatch" });
  });

  it("⚠ five wrong tries spend the code, and every failure reads the same", async () => {
    // The redeem above set a password, and an account with one is no longer
    // eligible (it uses the reset). Back to a fresh account for this one.
    expect(await issueFirstSignIn(admin, pupilMembershipId)).toMatchObject({ ok: false, errorKey: "firstSignin.notEligible" });
    await db.user.update({ where: { id: pupilUserId }, data: { passwordHash: null } });
    const issued = await issueFirstSignIn(admin, pupilMembershipId);
    if (!issued.ok) throw new Error("no code");
    for (let i = 0; i < MAX_FIRST_SIGNIN_ATTEMPTS; i++) {
      expect(await redeemFirstSignIn(HANDLE, "AAAA-BBBB", "Sunflower-2031")).toMatchObject({ ok: false, errorKey: "firstSignin.noMatch" });
    }
    expect(await redeemFirstSignIn(HANDLE, issued.issued.code, "Sunflower-2031")).toMatchObject({ ok: false, errorKey: "firstSignin.noMatch" });
    expect(await redeemFirstSignIn("nobody.0000", "AAAA-BBBB", "Sunflower-2031")).toMatchObject({ ok: false, errorKey: "firstSignin.noMatch" });
    expect(await redeemFirstSignIn(EMAIL_PUPIL, "AAAA-BBBB", "Sunflower-2031")).toMatchObject({ ok: false, errorKey: "firstSignin.noMatch" });
  });

  it("⚠ twenty wrong tries arriving TOGETHER spend the code after five, and the right one is then refused", async () => {
    const issued = await issueFirstSignIn(admin, pupilMembershipId);
    if (!issued.ok) throw new Error("no code");
    // The count was a JSON field read and then written, so a burst read 0
    // every time; it is one conditional UPDATE now.
    const burst = await Promise.all(Array.from({ length: 20 }, () => redeemFirstSignIn(HANDLE, "AAAA-BBBB", "Sunflower-2031")));
    expect(burst.every((r) => !r.ok)).toBe(true);
    const token = await db.authToken.findFirstOrThrow({ where: { userId: pupilUserId, purpose: FIRST_SIGNIN_PURPOSE }, orderBy: { createdAt: "desc" } });
    expect(token.attempts).toBe(MAX_FIRST_SIGNIN_ATTEMPTS);
    expect(token.consumedAt).not.toBeNull();
    expect(await redeemFirstSignIn(HANDLE, issued.issued.code, "Sunflower-2031")).toMatchObject({ ok: false, errorKey: "firstSignin.noMatch" });
  });
});
