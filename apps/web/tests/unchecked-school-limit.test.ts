/**
 * A SCHOOL THE OPERATOR HAS NOT CHECKED, AND A PERSON WITH A LIFE AT ANOTHER SCHOOL (decision 0013, rule 1;
 * src/lib/unchecked-school.ts). The one test: a person is or was at another school or college here, or has a child at
 * one, by a place of any role and any status, left or not, at a school checked or not, removed or not, or by a guardian's
 * link of any status and any relation; and the limit: it holds where the school is not checked and the person has such a
 * life, and holds again from the moment the operator withdraws the check.
 *
 * As the database's owner (tests/setup.ts), so no row security is met here: the reads under the application's role are
 * held by tests/unchecked-school-limit-app-role.test.ts. ZZ schools and people of the suite's own, removed after.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { markInTransaction } from "@/lib/tenant-context";
import { setSchoolVerified } from "@/lib/superuser";
import type { ActiveContext } from "@/lib/session";

type Lib = typeof import("@/lib/unchecked-school");

const db = new PrismaClient();
const STAMP = Date.now();
const PREFIX = `ZZ Unchecked ${STAMP}`;
const ids: Record<string, string> = {};
const people: string[] = [];
/** The functions under test, loaded once; absent where the code has none, so that each case fails on its own line. */
let lib: Lib | null = null;

async function school(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const row = await db.school.create({
    data: { name: `${PREFIX} ${tag}`, slug: `zz-unchecked-${tag.toLowerCase()}-${STAMP}`, code: `ZU${String(STAMP).slice(-6)}${tag.slice(0, 2).toUpperCase()}`, contactEmail: `zz-unchecked-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, ...data },
    select: { id: true },
  });
  return row.id;
}

async function person(tag: string): Promise<string> {
  const row = await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-unchecked-${tag.toLowerCase()}-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } });
  people.push(row.id);
  ids[tag] = row.id;
  return row.id;
}

const place = (userId: string, schoolId: string, data: Record<string, unknown> = {}) => db.membership.create({ data: { userId, schoolId, role: "STUDENT", status: "ACTIVE", ...data }, select: { id: true } });

/** A guardian's link from `parentId` to a pupil of the suite's own at `schoolId`. */
async function guards(parentId: string, schoolId: string, data: Record<string, unknown> = {}) {
  const child = await person(`Child${Object.keys(ids).length}`);
  const seat = await place(child, schoolId);
  await db.guardianship.create({ data: { parentUserId: parentId, studentMembershipId: seat.id, studentSchoolId: schoolId, relation: "PARENT", status: "ACTIVE", ...data } });
}

function operator(): ActiveContext {
  return {
    sessionId: "test", membershipId: null, schoolId: null, role: null,
    user: { id: ids.Operator!, name: "ZZ Operator", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: true, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
}

beforeAll(async () => {
  lib = await import("@/lib/unchecked-school").catch(() => null);
  ids.acting = await school("Acting");
  ids.other = await school("Other", { verifiedAt: new Date() });
  ids.otherUnchecked = await school("Elsewhere");
  ids.removed = await school("Removed", { removedAt: new Date() });
  ids.checked = await school("Checked", { verifiedAt: new Date() });
  ids.Operator = (await db.user.create({ data: { name: `${PREFIX} Operator`, email: `zz-unchecked-operator-${STAMP}@test.invalid`, isSuperuser: true, isTestFixture: true }, select: { id: true } })).id;
  people.push(ids.Operator);

  // Each at the acting school, and with one tie elsewhere.
  for (const [tag, at, data] of [
    ["OnRoll", ids.other, {}],
    ["Left", ids.other, { leftAt: new Date() }],
    ["Paused", ids.otherUnchecked, { status: "SUSPENDED", suspendedAt: new Date() }],
    ["Former", ids.other, { role: "ALUMNUS", leftAt: new Date() }],
    ["Staff", ids.otherUnchecked, { role: "TEACHER" }],
    ["Support", ids.other, { role: "SUPPORT" }],
    ["AtRemoved", ids.removed, {}],
  ] as const) {
    const id = await person(tag);
    await place(id, ids.acting!);
    await place(id, at!, data);
  }
  for (const [tag, data] of [
    ["GuardsActive", {}],
    ["GuardsPending", { status: "PENDING" }],
    ["GuardsEnded", { status: "REVOKED" }],
    ["StandIn", { relation: "SCHOOL" }],
  ] as const) {
    const id = await person(tag);
    await place(id, ids.acting!, { role: "TEACHER" });
    await guards(id, ids.other!, data);
  }
  // Ties at the acting school alone, and none at all.
  await guards(await person("GuardsHere"), ids.acting!);
  const here = await person("OnlyHere");
  await place(here, ids.acting!);
  await place(here, ids.acting!, { role: "ALUMNUS", leftAt: new Date() });
  await guards(here, ids.acting!, { status: "REVOKED" });
  await person("NoRows");
  // At a school the operator has checked, with a place elsewhere too.
  const atChecked = await person("AtChecked");
  await place(atChecked, ids.checked!);
  await place(atChecked, ids.other!);
});

afterAll(async () => {
  const schools = [ids.acting, ids.other, ids.otherUnchecked, ids.removed, ids.checked].filter(Boolean) as string[];
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { targetId: { in: schools } }, { schoolId: { in: schools } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { OR: [{ parentUserId: { in: people } }, { studentSchoolId: { in: schools } }] } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

const elsewhere = (tag: string) => lib!.hasLifeElsewhere(ids[tag]!, ids.acting!);

describe("the one test: is or was at another school or college here, or has a child at one", () => {
  it("a place at another school counts whatever it is: a student on the roll, one who has left, one paused, a former pupil, a staff post, a support worker's post, and a place at a school the operator has removed", async () => {
    expect(typeof lib?.hasLifeElsewhere, "the one test is one function").toBe("function");
    for (const tag of ["OnRoll", "Left", "Paused", "Former", "Staff", "Support", "AtRemoved"]) expect(await elsewhere(tag), tag).toBe(true);
  });

  it("a guardian's link to a pupil at another school counts whatever it is: active, pending, ended, or the school's stand-in", async () => {
    expect(typeof lib?.hasLifeElsewhere, "the one test is one function").toBe("function");
    for (const tag of ["GuardsActive", "GuardsPending", "GuardsEnded", "StandIn"]) expect(await elsewhere(tag), tag).toBe(true);
  });

  it("a guardian's link at the acting school alone, places and links there alone, and no rows at all do not count", async () => {
    expect(typeof lib?.hasLifeElsewhere, "the one test is one function").toBe("function");
    for (const tag of ["GuardsHere", "OnlyHere", "NoRows"]) expect(await elsewhere(tag), tag).toBe(false);
  });

  it("refuses to be asked from inside a tenant transaction's work", async () => {
    expect(typeof lib?.hasLifeElsewhere, "the one test is one function").toBe("function");
    await expect(markInTransaction(() => lib!.hasLifeElsewhere(ids.OnRoll!, ids.acting!))).rejects.toThrow(/asked from inside a tenant transaction's work, where its reads would run with nothing bound/);
    await expect(markInTransaction(() => lib!.uncheckedSchoolLimitHolds(ids.acting!, ids.OnRoll!))).rejects.toThrow(/asked from inside a tenant transaction's work, where its reads would run with nothing bound/);
  });
});

describe("the limit: a school the operator has not checked, and a person with a life elsewhere", () => {
  it("holds at a school not checked for a person with a life elsewhere, and not for a person with none", async () => {
    expect(typeof lib?.uncheckedSchoolLimitHolds, "the limit is one function").toBe("function");
    expect(await lib!.uncheckedSchoolLimitHolds(ids.acting!, ids.OnRoll!)).toBe(true);
    expect(await lib!.uncheckedSchoolLimitHolds(ids.acting!, ids.OnlyHere!)).toBe(false);
  });

  it("does not hold at a school the operator has checked", async () => {
    expect(typeof lib?.uncheckedSchoolLimitHolds, "the limit is one function").toBe("function");
    expect(await lib!.uncheckedSchoolLimitHolds(ids.checked!, ids.AtChecked!)).toBe(false);
  });

  it("a school whose row cannot be read is a fault, never taken as checked or as not checked", async () => {
    expect(typeof lib?.uncheckedSchoolLimitHolds, "the limit is one function").toBe("function");
    await expect(lib!.uncheckedSchoolLimitHolds(`zz-no-such-school-${STAMP}`, ids.OnRoll!)).rejects.toThrow(/could not be read/);
  });

  it("a mark names the school it was read for, and the limit takes a mark handed to it only for that school: another school's is a fault, thrown", async () => {
    expect(typeof lib?.uncheckedSchoolRefusal, "the refusal is one function").toBe("function");
    const own = await lib!.schoolMark(ids.acting!);
    expect((own as { schoolId?: string }).schoolId === ids.acting!, "the mark names the school it was read for").toBe(true);
    // The school's own mark, handed in, answers as a read of its own does.
    expect(await lib!.uncheckedSchoolRefusal(ids.acting!, ids.OnRoll!, own)).toBe(await lib!.uncheckedSchoolRefusal(ids.acting!, ids.OnRoll!));
    expect(await lib!.uncheckedSchoolRefusal(ids.acting!, ids.OnRoll!, own)).toBe("refusal.schoolNotCheckedYet");
    // A checked school's mark, handed in for the school that is not checked: thrown, and never taken as that school's.
    await expect(lib!.uncheckedSchoolRefusal(ids.acting!, ids.OnRoll!, await lib!.schoolMark(ids.checked!))).rejects.toThrow(/the mark of another school/);
  });

  it("stops holding once the operator checks the school, and holds again from the moment the check is withdrawn", async () => {
    expect(typeof lib?.uncheckedSchoolLimitHolds, "the limit is one function").toBe("function");
    expect(await setSchoolVerified(operator(), ids.acting!, true)).toEqual({ ok: true, moved: 0, leftOut: [] });
    expect(await lib!.uncheckedSchoolLimitHolds(ids.acting!, ids.OnRoll!)).toBe(false);
    expect(await setSchoolVerified(operator(), ids.acting!, false)).toEqual({ ok: true });
    expect(await lib!.uncheckedSchoolLimitHolds(ids.acting!, ids.OnRoll!)).toBe(true);
  });
});
