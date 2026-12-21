/**
 * A SCHOOL THE OPERATOR HAS NOT CHECKED DOES NOT SET, CHANGE OR CLEAR THE DATE OF BIRTH, NOR CORRECT THE LEGAL NAME, OF A
 * PERSON WHO IS OR WAS AT ANOTHER SCHOOL OR COLLEGE HERE, OR WHO HAS A CHILD AT ONE (decision 0013, rule 1;
 * src/lib/birthdate.ts setMemberBirthdate, src/lib/legal-name.ts correctLegalName). Refused by the People page's actions
 * and at the doors each writer in a sentence that says the school has not been checked yet, and for a college that the
 * college has not, and nothing is written: not the date, not the stored mark, no audit row and no notice. A save of
 * what is already on file answers as it always has. A checked school, and a person with no life elsewhere, are as
 * before; once the operator checks the school its office does both, and from the moment the check is withdrawn it is
 * refused again.
 *
 * As the database's owner (tests/setup.ts), signed in through minted sessions as tests/api-v1-people-actions.test.ts
 * does: the reads under the application's role are held by tests/unchecked-school-date-and-name-app-role.test.ts. ZZ
 * schools and people of the suite's own, removed after.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies } from "../tests/stubs/next-headers";
import { setMemberBirthdate } from "@/lib/birthdate";
import { correctLegalName } from "@/lib/legal-name";
import { setSchoolVerified } from "@/lib/superuser";
import { setBirthdateAction, correctLegalNameAction } from "@/app/(app)/admin/people/actions";
import { POST as birthdatePost } from "@/app/api/v1/admin/people/[membershipId]/birthdate/route";
import { POST as legalNamePost } from "@/app/api/v1/admin/people/[membershipId]/legal-name/route";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const PREFIX = `ZZ Date And Name ${STAMP}`;
const SCHOOL_SENTENCE = "Shalaghar has not checked this school yet, and this cannot be done here until it has.";
const DATE_SENTENCE = "Shalaghar has not checked this school yet, and this cannot be done here.";
const DATE_COLLEGE_SENTENCE = "Shalaghar has not checked this college yet, and this cannot be done here.";
const BORN = new Date("2015-02-02T00:00:00.000Z");
const ids: Record<string, string> = {};
const who: Record<string, { userId: string; membershipId: string }> = {};
const people: string[] = [];

async function school(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  return (ids[tag] = (await db.school.create({ data: { name: `${PREFIX} ${tag}`, slug: `zz-date-name-${tag.toLowerCase()}-${STAMP}`, code: `ZDN${TAIL}${tag.slice(0, 2).toUpperCase()}`, contactEmail: `zz-date-name-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, ...data }, select: { id: true } })).id);
}

/** A person with a place at `schoolId`, and with a date of birth unless `bare`. */
async function member(tag: string, schoolId: string, role = "STUDENT", opts: { bare?: boolean } = {}) {
  // Letters alone in the name, which the legal name's writer requires; the address carries the stamp.
  const user = await db.user.create({ data: { name: `ZZ Date And Name ${tag}`, email: `zz-date-name-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, ...(opts.bare ? {} : { birthdate: BORN, isMinor: true }) }, select: { id: true } });
  people.push(user.id);
  const seat = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE" }, select: { id: true } });
  return (who[tag] = { userId: user.id, membershipId: seat.id });
}

const place = (userId: string, schoolId: string, data: Record<string, unknown> = {}) => db.membership.create({ data: { userId, schoolId, role: "STUDENT", status: "ACTIVE", ...data } });

async function asOffice(tag: "officeU" | "officeC" | "officeK"): Promise<void> {
  __resetCookies();
  const schoolId = { officeU: ids.U!, officeC: ids.C!, officeK: ids.K! }[tag];
  await createSession(who[tag]!.userId, { schoolId, role: "ADMIN" });
}

function ctxOf(tag: "officeU" | "officeC" | "officeK"): ActiveContext {
  const schoolId = { officeU: ids.U!, officeC: ids.C!, officeK: ids.K! }[tag];
  return {
    sessionId: "test", membershipId: who[tag]!.membershipId, schoolId, role: "ADMIN",
    user: { id: who[tag]!.userId, name: "ZZ Office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
}

const operator = (): ActiveContext => ({ ...ctxOf("officeU"), membershipId: null, schoolId: null, role: null, user: { ...ctxOf("officeU").user, id: ids.operator!, isSuperuser: true } });

/** What the writers would leave behind for a person: their date, stored mark and name, and the rows and notices about them. */
async function trace(tag: string) {
  const { userId, membershipId } = who[tag]!;
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { birthdate: true, isMinor: true, name: true } });
  return {
    ...user,
    audit: await db.auditLog.count({ where: { targetId: membershipId, action: { in: ["user.birthdate.set", "user.legalname.set"] } } }),
    notices: await db.notification.count({ where: { userId } }),
  };
}

const json = (body: unknown) => new Request("http://localhost/api/v1/admin/people/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const p = (membershipId: string) => ({ params: Promise.resolve({ membershipId }) });

beforeAll(async () => {
  await school("U");
  await school("C", { verifiedAt: new Date() });
  await school("O", { verifiedAt: new Date() });
  await school("K", { kind: "COLLEGE" });
  ids.operator = (await db.user.create({ data: { name: `${PREFIX} Operator`, email: `zz-date-name-operator-${STAMP}@test.invalid`, isSuperuser: true, isTestFixture: true }, select: { id: true } })).id;
  people.push(ids.operator);
  await member("officeU", ids.U!, "ADMIN", { bare: true });
  await member("officeC", ids.C!, "ADMIN", { bare: true });
  await member("officeK", ids.K!, "ADMIN", { bare: true });
  // At U, each with a tie to O.
  await place((await member("placed", ids.U!)).userId, ids.O!);
  await place((await member("placedBare", ids.U!, "STUDENT", { bare: true })).userId, ids.O!);
  await place((await member("leftThere", ids.U!)).userId, ids.O!, { leftAt: new Date() });
  const parent = await member("parentThere", ids.U!, "TEACHER");
  const child = await member("childAtO", ids.O!);
  await db.guardianship.create({ data: { parentUserId: parent.userId, studentMembershipId: child.membershipId, studentSchoolId: ids.O!, relation: "PARENT", status: "ACTIVE" } });
  // At U with no tie elsewhere; at C, checked, with a place at O; at K, a college not checked, with a place at O.
  await member("plain", ids.U!);
  await place((await member("placedAtC", ids.C!)).userId, ids.O!);
  await place((await member("placedAtK", ids.K!)).userId, ids.O!);
});

afterAll(async () => {
  __resetCookies();
  const schools = ["U", "C", "O", "K"].map((k) => ids[k]).filter(Boolean) as string[];
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { schoolId: { in: schools } }, { targetId: { in: schools } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { OR: [{ parentUserId: { in: people } }, { studentSchoolId: { in: schools } }] } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a school the operator has not checked does not set, change or clear the date of birth of a person with a life at another school", () => {
  it("by the People page's action and at the door, set, changed and cleared alike: refused in the sentence, and nothing written, not the date, the stored mark, an audit row or a notice", async () => {
    const before = { placed: await trace("placed"), placedBare: await trace("placedBare") };
    await asOffice("officeU");
    for (const [tag, dateKey] of [["placedBare", "2015-03-03"], ["placed", "2015-03-03"], ["placed", ""]] as const) {
      expect(await setBirthdateAction(who[tag]!.membershipId, dateKey), `the action, ${tag} to "${dateKey}"`).toEqual({ ok: false, errorKey: "refusal.schoolNotCheckedNotHere" });
      const res = await birthdatePost(json({ dateKey: dateKey === "" ? null : dateKey }), p(who[tag]!.membershipId));
      expect(res.status, `the door, ${tag} to "${dateKey}"`).toBe(422);
      expect(((await res.json()) as { error: string }).error).toBe(DATE_SENTENCE);
    }
    expect({ placed: await trace("placed"), placedBare: await trace("placedBare") }).toEqual(before);
  });

  it("the date's writer refuses the same for a person whose place at the other school has been left, and for one whose only tie there is a child", async () => {
    for (const tag of ["leftThere", "parentThere"]) {
      const before = await trace(tag);
      expect(await setMemberBirthdate(ctxOf("officeU"), who[tag]!.membershipId, "1990-05-05"), tag).toEqual({ ok: false, errorKey: "refusal.schoolNotCheckedNotHere" });
      expect(await trace(tag), tag).toEqual(before);
    }
  });

  it("a college not checked answers in the college's own sentence", async () => {
    expect(await setMemberBirthdate(ctxOf("officeK"), who.placedAtK!.membershipId, "2015-03-03")).toEqual({ ok: false, errorKey: "refusal.collegeNotCheckedNotHere" });
    __resetCookies();
    await createSession(who.officeK!.userId, { schoolId: ids.K!, role: "ADMIN" });
    const res = await birthdatePost(json({ dateKey: "2015-03-03" }), p(who.placedAtK!.membershipId));
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe(DATE_COLLEGE_SENTENCE);
  });

  it("a save of the date already on file answers as it always has and writes nothing (a guard)", async () => {
    const before = await trace("placed");
    // Whatever date is on file as the case runs, so that the guard leans on no case before it.
    const onFile = before.birthdate ? before.birthdate.toISOString().slice(0, 10) : "";
    expect(await setMemberBirthdate(ctxOf("officeU"), who.placed!.membershipId, onFile === "" ? null : onFile)).toEqual({ ok: true });
    expect(await trace("placed")).toEqual(before);
  });
});

describe("a school the operator has not checked does not correct the legal name of a person with a life at another school", () => {
  it("by the People page's action and at the door: refused in the sentence, and nothing written, not the name, an audit row or a notice", async () => {
    const before = await trace("placed");
    await asOffice("officeU");
    expect(await correctLegalNameAction(who.placed!.membershipId, "ZZ Date And Name Corrected", "SPELLING")).toEqual({ ok: false, errorKey: "refusal.schoolNotCheckedYet" });
    const res = await legalNamePost(json({ name: "ZZ Date And Name Corrected", reason: "SPELLING" }), p(who.placed!.membershipId));
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe(SCHOOL_SENTENCE);
    expect(await trace("placed")).toEqual(before);
  });

  it("a save of the legal name already on file answers as it always has and writes nothing (a guard)", async () => {
    const before = await trace("placed");
    // Whatever name is on file as the case runs, so that the guard leans on no case before it.
    expect(await correctLegalName(ctxOf("officeU"), who.placed!.membershipId, before.name, "SPELLING")).toEqual({ ok: true, changed: false });
    expect(await trace("placed")).toEqual(before);
  });
});

describe("where the limit does not hold, the office's writers are as before", () => {
  it("at a school not checked, for a person with no life elsewhere, the date and the legal name are set (a guard)", async () => {
    expect(await setMemberBirthdate(ctxOf("officeU"), who.plain!.membershipId, "2015-04-04")).toEqual({ ok: true });
    expect(await correctLegalName(ctxOf("officeU"), who.plain!.membershipId, "ZZ Date And Name Plain Corrected", "SPELLING")).toEqual({ ok: true, changed: true });
  });

  it("at a checked school, for a person with a place at another school, the date and the legal name are set (a guard)", async () => {
    expect(await setMemberBirthdate(ctxOf("officeC"), who.placedAtC!.membershipId, "2015-04-04")).toEqual({ ok: true });
    expect(await correctLegalName(ctxOf("officeC"), who.placedAtC!.membershipId, "ZZ Date And Name AtC Corrected", "SPELLING")).toEqual({ ok: true, changed: true });
  });
});

describe("the operator's check, given and withdrawn", () => {
  it("once the operator checks the school its office sets the date and corrects the legal name, and from the moment the check is withdrawn both are refused again", async () => {
    expect(await setSchoolVerified(operator(), ids.U!, true)).toEqual({ ok: true, moved: 0, leftOut: [] });
    expect(await setMemberBirthdate(ctxOf("officeU"), who.placed!.membershipId, "2015-05-05")).toEqual({ ok: true });
    expect(await correctLegalName(ctxOf("officeU"), who.placed!.membershipId, "ZZ Date And Name Checked", "SPELLING")).toEqual({ ok: true, changed: true });
    expect(await setSchoolVerified(operator(), ids.U!, false)).toEqual({ ok: true });
    expect(await setMemberBirthdate(ctxOf("officeU"), who.placed!.membershipId, "2015-06-06")).toEqual({ ok: false, errorKey: "refusal.schoolNotCheckedNotHere" });
    expect(await correctLegalName(ctxOf("officeU"), who.placed!.membershipId, "ZZ Date And Name Withdrawn", "SPELLING")).toEqual({ ok: false, errorKey: "refusal.schoolNotCheckedYet" });
  });
});
