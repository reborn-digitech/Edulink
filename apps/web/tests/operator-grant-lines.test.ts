/**
 * The operator gives a plan by phone number as well as by email address, and to a list of people at once (decision
 * 0012, point 12; R1.8): a preview names whom each line finds, with their roles and schools, before anything is
 * given; each person found is then given the plan as the email grant gives it, with an audit row of their own that
 * says how they were found and never the address or the number; a phone number is looked up through a body, never
 * an address.
 *
 * A ZZ school of this suite's own, its people stamped, removed in afterAll with what the grants wrote.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { GRANT_LIST_MAX } from "@edulink/contracts";
import { grantByLines, grantPlan, lookupEntitlements } from "@/lib/person-plans";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { POST as linesPost } from "@/app/api/v1/operator/entitlements/lines/route";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const email = (who: string) => `zz-grant-lines-${who}-${STAMP}@test.invalid`;
/** Ten-digit Indian mobile numbers of this run's own; stored as normalisePhone writes them. */
const NATIONAL = { pupil: `9${TAIL}`, parent: `8${TAIL}`, stranger: `7${TAIL}`, off: `6${TAIL}` };
const E164 = (national: string) => `+91${national}`;
const ids = { school: "", operator: "", pupil: "", teacher: "", parent: "", off: "", pupilM: "" };
const SCHOOL = `ZZ Grant Lines ${STAMP}`;

async function asOperator(): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids.operator, {});
  return (await getSession()) as ActiveContext;
}

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "went through";
  } catch (e) {
    return (e as { key?: string }).key ?? String(e);
  }
}

const json = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const grantRows = (userId: string) => db.entitlement.count({ where: { userId, source: "GRANT" } });
const grantAudits = (userId: string) => db.auditLog.findMany({ where: { actorUserId: ids.operator, action: "operator.entitlement.grant", targetId: userId }, select: { meta: true }, orderBy: { createdAt: "asc" } });
const metaOf = (raw: unknown): Record<string, unknown> => (typeof raw === "string" ? (JSON.parse(raw) as Record<string, unknown>) : ((raw ?? {}) as Record<string, unknown>));

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { name: SCHOOL, slug: `zz-grant-lines-${STAMP}`, code: `ZGL${TAIL.slice(-6)}`, contactEmail: email("school"), timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
  const user = async (name: string, data: Record<string, unknown>) => (await db.user.create({ data: { name, isTestFixture: true, ...data }, select: { id: true } })).id;
  ids.operator = await user("ZZ Grant Operator", { email: email("operator"), isSuperuser: true });
  // A pupil who signs in by phone alone: no email address on the account.
  ids.pupil = await user("ZZ Grant Pupil", { phone: E164(NATIONAL.pupil), phoneVerifiedAt: new Date() });
  ids.teacher = await user("ZZ Grant Teacher", { email: email("teacher") });
  ids.parent = await user("ZZ Grant Parent", { phone: E164(NATIONAL.parent), phoneVerifiedAt: new Date() });
  // An account turned off: its number finds nobody.
  ids.off = await user("ZZ Grant Off", { phone: E164(NATIONAL.off), phoneVerifiedAt: new Date(), disabledAt: new Date() });
  ids.pupilM = (await db.membership.create({ data: { userId: ids.pupil, schoolId: ids.school, role: "STUDENT", status: "ACTIVE", studentCode: `ZGL${STAMP}` }, select: { id: true } })).id;
  await db.membership.create({ data: { userId: ids.teacher, schoolId: ids.school, role: "TEACHER", status: "ACTIVE" } });
  await db.guardianship.create({ data: { parentUserId: ids.parent, studentMembershipId: ids.pupilM, studentSchoolId: ids.school, relation: "PARENT", status: "ACTIVE" } });
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const people = [ids.operator, ids.pupil, ids.teacher, ids.parent, ids.off].filter(Boolean);
  await db.entitlement.deleteMany({ where: { userId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { actorUserId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.school.deleteMany({ where: { id: ids.school } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a plan given by phone number, or to a list", () => {
  it("gives a plan by phone number to a pupil's account that has no email address, its audit row saying how and holding no number", async () => {
    const op = await asOperator();
    const r = await grantByLines(op, { lines: [`0${NATIONAL.pupil.slice(0, 5)} ${NATIONAL.pupil.slice(5)}`], plan: "STUDENT", months: 1 });
    expect(r.granted).toBe(1);
    expect(r.lines[0]).toMatchObject({ n: 1, refusedKey: null, found: { userId: ids.pupil, name: "ZZ Grant Pupil", places: [{ role: "STUDENT", school: SCHOOL, left: false }] } });
    expect(r.lines[0]!.granted).not.toBeNull();
    expect(await grantRows(ids.pupil)).toBeGreaterThan(0);
    const audits = await grantAudits(ids.pupil);
    expect(audits).toHaveLength(1);
    const meta = metaOf(audits[0]!.meta);
    expect(meta.found).toBe("phone");
    expect(JSON.stringify(meta)).not.toContain(NATIONAL.pupil);
  });

  it("refuses a number that finds nobody, an account turned off, and a text that is no number, writing nothing", async () => {
    const op = await asOperator();
    const before = await db.entitlement.count({ where: { grantedByUserId: ids.operator } });
    const r = await grantByLines(op, { lines: [NATIONAL.stranger, NATIONAL.off, "not a number", "12"], plan: "STUDENT", months: 1 });
    expect(r.lines.map((l) => l.refusedKey)).toEqual(["plans.grantNobody", "plans.grantNobody", "plans.grantNotAnAddress", "plans.grantNotAnAddress"]);
    expect(r.granted).toBe(0);
    expect(await db.entitlement.count({ where: { grantedByUserId: ids.operator } })).toBe(before);
  });

  it("previews a list of an email address, a phone number and a stranger, writing nothing, then gives two, each with its own audit row", async () => {
    const op = await asOperator();
    const lines = [email("teacher"), `+91 ${NATIONAL.parent}`, `stranger-${STAMP}@test.invalid`];
    const teacherBefore = await grantRows(ids.teacher);
    const parentBefore = await grantRows(ids.parent);
    const preview = await grantByLines(op, { lines, plan: "TEACHER", months: 3, preview: true });
    expect(preview.preview).toBe(true);
    expect(preview.lines.map((l) => [l.found?.userId ?? null, l.refusedKey])).toEqual([
      [ids.teacher, null],
      [ids.parent, null],
      [null, "plans.grantNobody"],
    ]);
    // A family's number finds the guardian's account: the preview says so.
    expect(preview.lines[1]!.found!.places).toEqual([{ role: "PARENT", school: SCHOOL, left: false }]);
    expect([await grantRows(ids.teacher), await grantRows(ids.parent)]).toEqual([teacherBefore, parentBefore]);
    const given = await grantByLines(op, { lines, plan: "TEACHER", months: 3 });
    expect(given.granted).toBe(2);
    const audits = [...(await grantAudits(ids.teacher)), ...(await grantAudits(ids.parent))].map((a) => metaOf(a.meta));
    expect(audits.map((m) => [m.found, m.list])).toEqual([
      ["email", 3],
      ["phone", 3],
    ]);
    expect(JSON.stringify(audits)).not.toContain(NATIONAL.parent);
    expect(JSON.stringify(audits)).not.toContain(email("teacher"));
  });

  it("gives the same person once where a list names them twice", async () => {
    const op = await asOperator();
    const before = await grantAudits(ids.pupil);
    const r = await grantByLines(op, { lines: [NATIONAL.pupil, E164(NATIONAL.pupil)], plan: "STUDENT", months: 1 });
    expect(r.lines.map((l) => l.refusedKey)).toEqual([null, "plans.grantDuplicate"]);
    expect(r.granted).toBe(1);
    expect((await grantAudits(ids.pupil)).length).toBe(before.length + 1);
  });

  it(`refuses a list of ${GRANT_LIST_MAX + 1}, in the library and at the door`, async () => {
    const op = await asOperator();
    const lines = Array.from({ length: GRANT_LIST_MAX + 1 }, (_, i) => `zz-list-${i}-${STAMP}@test.invalid`);
    expect(await refusal(grantByLines(op, { lines, plan: "STUDENT", months: 1, preview: true }))).toBe("plans.grantListTooLong");
    expect((await linesPost(json({ lines, plan: "STUDENT", months: 1, preview: true }))).status).toBe(422);
  });

  it("at the door: the operator's preview names whom each line finds; anybody else is refused, at the door and in the library; an empty body is 422", async () => {
    await asOperator();
    const res = await linesPost(json({ lines: [NATIONAL.pupil, NATIONAL.stranger], plan: "STUDENT", months: 1, preview: true }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { preview: boolean; granted: number; lines: { found: { userId: string } | null; refused: string | null }[] };
    expect(body).toMatchObject({ preview: true, granted: 0 });
    expect(body.lines.map((l) => [l.found?.userId ?? null, l.refused === null])).toEqual([
      [ids.pupil, true],
      [null, false],
    ]);
    expect((await linesPost(json({}))).status).toBe(422);
    __resetCookies();
    __setHeaders({});
    await createSession(ids.teacher, { schoolId: ids.school, role: "TEACHER" });
    expect((await linesPost(json({ lines: [NATIONAL.pupil], plan: "STUDENT", months: 1, preview: true }))).status).toBe(403);
    const teacher = (await getSession()) as ActiveContext;
    expect(await refusal(grantByLines(teacher, { lines: [NATIONAL.pupil], plan: "STUDENT", months: 1, preview: true }))).toBe("access.thisAreaBelongsToWhoeverRunsThe");
  });

  it("looks a person's entitlements up by phone number, an account with no email address fitting the answer", async () => {
    const op = await asOperator();
    const found = await lookupEntitlements(op, NATIONAL.pupil);
    expect(found.person).toEqual({ id: ids.pupil, name: "ZZ Grant Pupil", email: null });
    expect(found.entitlements.length).toBeGreaterThan(0);
    expect(await lookupEntitlements(op, NATIONAL.stranger)).toEqual({ person: null, refusedKey: "plans.grantNobody", entitlements: [] });
  });
});

describe("what stays as it was", () => {
  it("the grant by email address gives as before, its audit row as before", async () => {
    const op = await asOperator();
    const g = await grantPlan(op, { email: email("teacher"), plan: "STUDENT", months: 1 });
    expect(g.userId).toBe(ids.teacher);
    const last = (await grantAudits(ids.teacher)).map((a) => metaOf(a.meta)).at(-1)!;
    expect(Object.keys(last).sort()).toEqual(["features", "months", "note", "plan", "validFrom", "validTo"]);
  });
});
