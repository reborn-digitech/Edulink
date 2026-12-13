/**
 * A FIRST SIGN-IN CODE IS ASKED THE ONE TEST AGAIN WHEN IT IS REDEEMED (decision 0013, rule 1; src/lib/first-signin.ts
 * redeemFirstSignIn, src/lib/unchecked-school.ts hasLifeElsewhere). A first sign-in code is asked the same test again
 * when it is typed, as the office's reset code is asked its own: an account that is or was at another school, or has a
 * child at one, by then is not signed in by it, its password not set. A refusal by the test reads as the door's
 * answer to a wrong code, whatever the password typed with it.
 *
 * A CODE THAT OPENS NOTHING IS ANSWERED AS A WRONG CODE IS, WHATEVER THE PASSWORD TYPED WITH IT: the school its
 * record names, the person's place there, the office's rule for a reset code and the one test for a first sign-in
 * code are each asked before the password is judged; a password the rule refuses is answered as the password's own,
 * and its try given back, only for a code that would have signed its person in.
 *
 * As the database's owner (tests/setup.ts). Two ZZ schools, a ZZ office person and ZZ pupils of the suite's own, removed
 * after.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { hashToken } from "@/lib/crypto";
import { issueFirstSignIn, issueOfficeReset, redeemFirstSignIn, FIRST_SIGNIN_PURPOSE } from "@/lib/first-signin";
import { HANDLE_DOMAIN } from "@/lib/login-name";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const PREFIX = `ZZ Asked Again ${STAMP}`;
const ids: Record<string, string> = {};
const people: string[] = [];
let office: ActiveContext;

async function school(tag: string): Promise<string> {
  return (await db.school.create({ data: { name: `${PREFIX} ${tag}`, slug: `zz-asked-again-${tag.toLowerCase()}-${STAMP}`, code: `ZAA${SUFFIX}${tag.slice(0, 2).toUpperCase()}`, contactEmail: `zz-asked-again-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
}

/** A pupil of the acting school with a login handle and no password: one a first sign-in code is issued for. */
async function pupil(tag: string): Promise<{ userId: string; membershipId: string; handle: string }> {
  const handle = `zzasked.${tag.toLowerCase()}${SUFFIX}`;
  const user = await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: `${handle}@${HANDLE_DOMAIN}`, prefs: "{}", isMinor: true, isTestFixture: true }, select: { id: true } });
  people.push(user.id);
  const seat = await db.membership.create({ data: { userId: user.id, schoolId: ids.acting!, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZAA${tag.slice(0, 2).toUpperCase()}${SUFFIX}` }, select: { id: true } });
  return { userId: user.id, membershipId: seat.id, handle };
}

async function codeFor(p: { membershipId: string }): Promise<string> {
  const issued = await issueFirstSignIn(office, p.membershipId);
  if (!issued.ok) throw new Error(`no code: ${issued.errorKey}`);
  return issued.issued.code;
}

beforeAll(async () => {
  ids.acting = await school("Acting");
  ids.other = await school("Other");
  const admin = await db.user.create({ data: { name: `${PREFIX} Office`, email: `zz-asked-again-office-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } });
  people.push(admin.id);
  const seat = await db.membership.create({ data: { userId: admin.id, schoolId: ids.acting, role: "ADMIN", status: "ACTIVE" }, select: { id: true } });
  office = {
    sessionId: "test", membershipId: seat.id, schoolId: ids.acting, role: "ADMIN",
    user: { id: admin.id, name: "ZZ Office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
});

afterAll(async () => {
  const schools = [ids.acting, ids.other].filter(Boolean) as string[];
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { schoolId: { in: schools } }] } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.authToken.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { OR: [{ parentUserId: { in: people } }, { studentSchoolId: { in: schools } }] } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

const unchanged = async (userId: string) => {
  expect((await db.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } })).passwordHash, "the password").toBeNull();
};

describe("a first sign-in code is asked the one test again when it is redeemed", () => {
  it("an account that has come to have a place at another school since its code was issued is not signed in by it, and its password is not set", async () => {
    const p = await pupil("Placed");
    const code = await codeFor(p);
    await db.membership.create({ data: { userId: p.userId, schoolId: ids.other!, role: "STUDENT", status: "ACTIVE" } });
    expect(await redeemFirstSignIn(p.handle, code, "Sunflower-2031")).toEqual({ ok: false, errorKey: "firstSignin.noMatch" });
    await unchanged(p.userId);
  });

  it("an account that has come to be the guardian of a pupil at another school since its code was issued is not signed in by it, and its password is not set", async () => {
    const p = await pupil("Guards");
    const code = await codeFor(p);
    const child = await db.user.create({ data: { name: `${PREFIX} Child`, email: `zz-asked-again-child-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } });
    people.push(child.id);
    const seat = await db.membership.create({ data: { userId: child.id, schoolId: ids.other!, role: "STUDENT", status: "ACTIVE" }, select: { id: true } });
    await db.guardianship.create({ data: { parentUserId: p.userId, studentMembershipId: seat.id, studentSchoolId: ids.other!, relation: "PARENT", status: "ACTIVE" } });
    expect(await redeemFirstSignIn(p.handle, code, "Sunflower-2031")).toEqual({ ok: false, errorKey: "firstSignin.noMatch" });
    await unchanged(p.userId);
  });

  it("an account with no life elsewhere is signed in by its code as before (a guard)", async () => {
    const p = await pupil("Here");
    const code = await codeFor(p);
    expect(await redeemFirstSignIn(p.handle, code, "Sunflower-2031")).toMatchObject({ ok: true, userId: p.userId, schoolId: ids.acting });
    expect(await db.authToken.count({ where: { userId: p.userId, purpose: FIRST_SIGNIN_PURPOSE, consumedAt: null } })).toBe(0);
  });
});

/** A password the rule refuses though a form takes it: it holds the handle (refusal.pwContainsName). */
const refused = (p: { handle: string }) => `${p.handle}-Kite`;
const KEPT_HASH = "zz-asked-again-kept-hash";
const CODE = "ABCD2345";

/** The tries charged on the account's live code. */
const tries = async (userId: string) => (await db.authToken.findFirstOrThrow({ where: { userId, consumedAt: null }, orderBy: { createdAt: "desc" }, select: { attempts: true } })).attempts;
const hashOf = async (userId: string) => (await db.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } })).passwordHash;

/** The field that the answer last read by `answered` named, or "none". */
let fieldNamed = "none";

/** What a code typed with a password was answered, and the tries then charged on it: the short list a case compares. */
async function answered(p: { userId: string; handle: string }, code: string, password: string): Promise<[string, number]> {
  const result = await redeemFirstSignIn(p.handle, code, password);
  fieldNamed = result.ok ? "none" : (result.field ?? "none");
  return [result.ok ? "signed in" : result.errorKey, await tries(p.userId)];
}

/** A pupil of the acting school who has chosen a password, with the office's reset code for them. */
async function resetCodeFor(tag: string): Promise<{ userId: string; membershipId: string; handle: string; code: string }> {
  const p = await pupil(tag);
  await db.user.update({ where: { id: p.userId }, data: { passwordHash: KEPT_HASH } });
  const issued = await issueOfficeReset(office, p.membershipId);
  if (!issued.ok) throw new Error(`no reset code: ${issued.errorKey}`);
  return { ...p, code: issued.issued.code };
}

describe("a code that opens nothing is answered as a wrong code is, whatever the password typed with it", () => {
  const AS_A_WRONG_CODE = ["firstSignin.noMatch", 1];
  const AS_THE_PASSWORDS_OWN = ["refusal.pwContainsName", 0];

  it("a first sign-in code of an account that has come to have a place at another school, typed with a password the rule refuses, is answered as a wrong code is, and its try is not given back", async () => {
    const p = await pupil("Elsewhere");
    const code = await codeFor(p);
    await db.membership.create({ data: { userId: p.userId, schoolId: ids.other!, role: "STUDENT", status: "ACTIVE" } });
    expect(await answered(p, code, refused(p))).toEqual(AS_A_WRONG_CODE);
    expect(fieldNamed, "the field").toBe("none");
    await unchanged(p.userId);
  });

  it("a first sign-in code of a pupil whose place at the school has ended, typed with a password the rule refuses, is answered as a wrong code is, and its try is not given back", async () => {
    const p = await pupil("Ended");
    const code = await codeFor(p);
    await db.membership.update({ where: { id: p.membershipId }, data: { leftAt: new Date() } });
    expect(await answered(p, code, refused(p))).toEqual(AS_A_WRONG_CODE);
    expect(fieldNamed, "the field").toBe("none");
    await unchanged(p.userId);
  });

  it("an office's reset code of an account that has since confirmed a mobile number, typed with a password the rule refuses, is answered as a wrong code is, and its try is not given back", async () => {
    const p = await resetCodeFor("Mobile");
    await db.user.update({ where: { id: p.userId }, data: { phoneVerifiedAt: new Date() } });
    expect(await answered(p, p.code, refused(p))).toEqual(AS_A_WRONG_CODE);
    expect(fieldNamed, "the field").toBe("none");
    expect(await hashOf(p.userId), "the password").toBe(KEPT_HASH);
  });

  it("a first sign-in code whose record names no school, typed with a password the rule refuses, is answered as a wrong code is, and its try is not given back", async () => {
    const p = await pupil("Unnamed");
    await db.authToken.create({ data: { userId: p.userId, purpose: FIRST_SIGNIN_PURPOSE, tokenHash: hashToken(`${p.userId}:${CODE}`), meta: "{}", expiresAt: new Date(Date.now() + 86_400_000) } });
    expect(await answered(p, CODE, refused(p))).toEqual(AS_A_WRONG_CODE);
    expect(fieldNamed, "the field").toBe("none");
    await unchanged(p.userId);
  });

  it("a first sign-in code that signs its person in, typed with a password the rule refuses, is answered as the password's own, and its try is given back (a guard)", async () => {
    const p = await pupil("Signs");
    const code = await codeFor(p);
    const result = await redeemFirstSignIn(p.handle, code, refused(p));
    expect([result.ok ? "signed in" : result.errorKey, await tries(p.userId)]).toEqual(AS_THE_PASSWORDS_OWN);
    expect(result.ok ? null : result.field, "the field").toBe("password");
    await unchanged(p.userId);
    expect(await redeemFirstSignIn(p.handle, code, "Sunflower-2031")).toMatchObject({ ok: true, userId: p.userId });
  });

  it("an office's reset code that the office's rule allows, typed with a password the rule refuses, is answered as the password's own, and its try is given back (a guard)", async () => {
    const p = await resetCodeFor("Allowed");
    const result = await redeemFirstSignIn(p.handle, p.code, refused(p));
    expect([result.ok ? "signed in" : result.errorKey, await tries(p.userId)]).toEqual(AS_THE_PASSWORDS_OWN);
    expect(result.ok ? null : result.field, "the field").toBe("password");
    expect(await hashOf(p.userId), "the password after the refused one").toBe(KEPT_HASH);
    expect(await redeemFirstSignIn(p.handle, p.code, "Sunflower-2031")).toMatchObject({ ok: true, userId: p.userId });
    expect(await hashOf(p.userId), "the password after the good one").not.toBe(KEPT_HASH);
  });
});
