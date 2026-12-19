/**
 * The operator gives a plan by phone number as well as by email address, and to a list of people at once (decision
 * 0012, point 12): a preview names whom each line finds, with their roles and schools and each place's state, before
 * anything is given; a grant sends back the account each line's preview found and the preview's time, gives a line
 * only where it still finds that account, and gives nothing to a person whom the operator making the grant has given
 * the plan since that preview, by a grant not revoked; each person found is then given the plan as the email grant
 * gives it, the window and an audit row of its own written together, the row saying how they were found and never the
 * address or the number; each line has its own outcome; a phone number is looked up through a body, never an address,
 * and the lookup by phone number answers the person's passes too.
 *
 * Three ZZ schools of this suite's own, its people stamped, removed in afterAll with what the grants wrote. A stand-in
 * at the log's writer, armed for one person, once, fails that person's next log row.
 */
import { inspect } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { GRANT_LIST_MAX, type PlanCode } from "@edulink/contracts";
import { grantByLines, grantPlan, lookupEntitlements } from "@/lib/person-plans";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { POST as linesPost } from "@/app/api/v1/operator/entitlements/lines/route";
import { lookupPersonAction } from "@/app/root/features/actions";
import { getT } from "@/lib/i18n/server";

/** The stand-in at the log's writer: armed for one person, it fails that person's next log row once, and disarms. */
const stand = vi.hoisted(() => ({ armedFor: null as string | null }));
vi.mock("@/lib/audit", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/audit")>();
  return {
    ...real,
    audit: (...args: Parameters<typeof real.audit>) => {
      if (stand.armedFor !== null && args[0].targetId === stand.armedFor) {
        stand.armedFor = null;
        return Promise.reject(Object.assign(new Error("the log's writer, stood in for"), { name: "StoodInForTheLog" }));
      }
      return real.audit(...args);
    },
  };
});

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const email = (who: string) => `zz-grant-lines-${who}-${STAMP}@test.invalid`;
/** The tail with its last digit moved on, for two more numbers of this run's own. */
const NEXT = `${TAIL.slice(0, 8)}${(Number(TAIL.slice(-1)) + 1) % 10}`;
/** Ten-digit Indian mobile numbers of this run's own; stored as normalisePhone writes them. */
const NATIONAL = { pupil: `9${TAIL}`, parent: `8${TAIL}`, stranger: `7${TAIL}`, off: `6${TAIL}`, moved: `9${NEXT}`, later: `8${NEXT}` };
const E164 = (national: string) => `+91${national}`;
const ids = { school: "", operator: "", pupil: "", teacher: "", parent: "", off: "", pupilM: "", west: "", east: "", first: "", second: "", later: "", places: "", westPupil: "", eastPupil: "" };
const SCHOOL = `ZZ Grant Lines ${STAMP}`;
const SCHOOL_W = `ZZ Grant Lines West ${STAMP}`;
const SCHOOL_E = `ZZ Grant Lines East ${STAMP}`;
/** This run's own pass order, made by the case of the lookup's passes and removed in afterAll by its key. */
const ORDER = `order_zzgrantlines${STAMP}`;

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
const notices = (userId: string) => db.notification.count({ where: { userId } });
/** A grant as the console sends it: its lines previewed first, then given with the preview's accounts and time. */
async function fromPreview(op: ActiveContext, body: { lines: string[]; plan: PlanCode; months: 1 | 3 | 6 | 12 }) {
  const seen = await grantByLines(op, { ...body, preview: true });
  return { ...body, accounts: seen.lines.map((l) => l.found?.userId ?? null), previewedAt: seen.previewedAt };
}

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { name: SCHOOL, slug: `zz-grant-lines-${STAMP}`, code: `ZGL${TAIL.slice(-6)}`, contactEmail: email("school"), timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
  const user = async (name: string, data: Record<string, unknown>) => (await db.user.create({ data: { name, isTestFixture: true, ...data }, select: { id: true } })).id;
  ids.operator = await user("ZZ Grant Operator", { email: email("operator"), isSuperuser: true });
  // A pupil who signs in by phone alone: no email address on the account.
  ids.pupil = await user("ZZ Grant Pupil", { phone: E164(NATIONAL.pupil), phoneVerifiedAt: new Date() });
  ids.teacher = await user("ZZ Grant Teacher", { email: email("teacher") });
  ids.parent = await user("ZZ Grant Parent", { phone: E164(NATIONAL.parent), phoneVerifiedAt: new Date() });
  // An account turned off: a grant by its number or by its address finds nobody.
  ids.off = await user("ZZ Grant Off", { email: email("off"), phone: E164(NATIONAL.off), phoneVerifiedAt: new Date(), disabledAt: new Date() });
  ids.pupilM = (await db.membership.create({ data: { userId: ids.pupil, schoolId: ids.school, role: "STUDENT", status: "ACTIVE", studentCode: `ZGL${STAMP}` }, select: { id: true } })).id;
  await db.membership.create({ data: { userId: ids.teacher, schoolId: ids.school, role: "TEACHER", status: "ACTIVE" } });
  await db.guardianship.create({ data: { parentUserId: ids.parent, studentMembershipId: ids.pupilM, studentSchoolId: ids.school, relation: "PARENT", status: "ACTIVE" } });
  // The moves: a number its first holder held at the preview, and an account turned off after the preview.
  ids.first = await user("ZZ Grant Holder First", { phone: E164(NATIONAL.moved), phoneVerifiedAt: new Date() });
  ids.second = await user("ZZ Grant Holder Second", {});
  ids.later = await user("ZZ Grant Turned Off Later", { phone: E164(NATIONAL.later), phoneVerifiedAt: new Date() });
  // A person with a place in each state, and a guardian's links waiting, ended and held, each link at a school of its
  // own so that a case can tell them apart.
  const school = async (name: string, tag: string) =>
    (await db.school.create({ data: { name, slug: `zz-grant-lines-${tag}-${STAMP}`, code: `ZG${tag.toUpperCase()}${TAIL.slice(-6)}`, contactEmail: email(`school-${tag}`), timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
  ids.west = await school(SCHOOL_W, "w");
  ids.east = await school(SCHOOL_E, "e");
  ids.places = await user("ZZ Grant Places", { email: email("places") });
  const pupilAt = async (name: string, schoolId: string, code: string) => {
    const id = await user(name, {});
    return { id, place: (await db.membership.create({ data: { userId: id, schoolId, role: "STUDENT", status: "ACTIVE", studentCode: code }, select: { id: true } })).id };
  };
  const west = await pupilAt("ZZ Grant Pupil West", ids.west, `ZGW${STAMP}`);
  const east = await pupilAt("ZZ Grant Pupil East", ids.east, `ZGE${STAMP}`);
  ids.westPupil = west.id;
  ids.eastPupil = east.id;
  const day = (n: number) => new Date(Date.UTC(2026, 0, n));
  const held = [
    [ids.school, "TEACHER", "PENDING", 1, null],
    [ids.school, "LIBRARIAN", "SUSPENDED", 2, null],
    [ids.school, "DRIVER", "ACTIVE", 3, 20],
    [ids.school, "WARDEN", "SUSPENDED", 4, 21],
    [ids.west, "TEACHER", "ACTIVE", 5, null],
  ] as const;
  for (const [schoolId, role, status, n, left] of held) {
    await db.membership.create({ data: { userId: ids.places, schoolId, role, status, joinedAt: day(n), leftAt: left === null ? null : day(left) } });
  }
  for (const [place, schoolId, status] of [[west.place, ids.west, "PENDING"], [east.place, ids.east, "REVOKED"], [ids.pupilM, ids.school, "ACTIVE"]] as const) {
    await db.guardianship.create({ data: { parentUserId: ids.places, studentMembershipId: place, studentSchoolId: schoolId, relation: "PARENT", status } });
  }
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const people = [ids.operator, ids.pupil, ids.teacher, ids.parent, ids.off, ids.first, ids.second, ids.later, ids.places, ids.westPupil, ids.eastPupil].filter(Boolean);
  await db.passOrder.deleteMany({ where: { gatewayOrderId: ORDER } });
  await db.entitlement.deleteMany({ where: { userId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { actorUserId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.school.deleteMany({ where: { id: { in: [ids.school, ids.west, ids.east].filter(Boolean) } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a plan given by phone number, or to a list", () => {
  it("gives a plan by phone number to a pupil's account that has no email address, its audit row saying how and holding no number", async () => {
    const op = await asOperator();
    const r = await grantByLines(op, await fromPreview(op, { lines: [`0${NATIONAL.pupil.slice(0, 5)} ${NATIONAL.pupil.slice(5)}`], plan: "STUDENT", months: 1 }));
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
    const r = await grantByLines(op, await fromPreview(op, { lines: [NATIONAL.stranger, NATIONAL.off, "not a number", "12"], plan: "STUDENT", months: 1 }));
    expect(r.lines.map((l) => l.refusedKey)).toEqual(["plans.grantNobody", "plans.grantNobody", "plans.grantNotAnAddress", "plans.grantNotAnAddress"]);
    expect(r.granted).toBe(0);
    expect(await db.entitlement.count({ where: { grantedByUserId: ids.operator } })).toBe(before);
  });

  it("the grant by email refuses an account turned off as it refuses an address no account has, writing nothing, as a line naming that address does", async () => {
    const op = await asOperator();
    const before = { rows: await grantRows(ids.off), logs: (await grantAudits(ids.off)).length, notices: await notices(ids.off) };
    expect(await refusal(grantPlan(op, { email: email("off"), plan: "STUDENT", months: 1 })), "the grant by email").toBe("plans.grantNoAccount");
    const line = await grantByLines(op, { lines: [email("off")], plan: "STUDENT", months: 1, preview: true });
    expect(line.lines[0]).toMatchObject({ found: null, refusedKey: "plans.grantNobody" });
    expect({ rows: await grantRows(ids.off), logs: (await grantAudits(ids.off)).length, notices: await notices(ids.off) }).toEqual(before);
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
    expect(preview.lines[1]!.found!.places).toEqual([{ role: "PARENT", school: SCHOOL, left: false, state: "HELD" }]);
    expect([await grantRows(ids.teacher), await grantRows(ids.parent)]).toEqual([teacherBefore, parentBefore]);
    const given = await grantByLines(op, { lines, plan: "TEACHER", months: 3, accounts: preview.lines.map((l) => l.found?.userId ?? null), previewedAt: preview.previewedAt });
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
    const r = await grantByLines(op, await fromPreview(op, { lines: [NATIONAL.pupil, E164(NATIONAL.pupil)], plan: "STUDENT", months: 1 }));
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

  it("the lookup by phone number answers the passes of the person it finds, worded as the lookup by email words them", async () => {
    await asOperator();
    const made = await db.passOrder.create({ data: { userId: ids.pupil, payerUserId: ids.pupil, planCode: "STUDENT", period: "MONTH", amountPaise: 9900, gstPaise: 1782, totalPaise: 11682, gstPercent: 18, gatewayOrderId: ORDER }, select: { id: true } });
    const r = await lookupPersonAction(NATIONAL.pupil);
    const passes = r.ok ? r.passes : undefined;
    expect(passes ? (passes.length === 1 ? "one" : `${passes.length}`) : "absent", "the passes").toBe("one");
    const t = await getT();
    expect(passes![0]).toEqual({
      id: made.id,
      status: "CREATED",
      title: t("passes.titleMonth", { plan: t("plans.nameStudent") }),
      holder: t("passes.orderFor", { name: "ZZ Grant Pupil" }),
      state: t("passes.statusCREATED"),
      line: expect.stringContaining("116.82 · ZZ Grant Pupil · "),
    });
  });

  it("of three lines whose second fails to be given, the first and the third are given and the second says it was not given, with no window, no log row and no notice", async () => {
    const op = await asOperator();
    const body = await fromPreview(op, { lines: [email("teacher"), `+91 ${NATIONAL.parent}`, NATIONAL.pupil], plan: "STUDENT", months: 1 });
    const before = { rows: await grantRows(ids.parent), logs: (await grantAudits(ids.parent)).length, notices: await notices(ids.parent) };
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let said: string;
    let logged: string[] = [];
    stand.armedFor = ids.parent;
    try {
      const r = await grantByLines(op, body);
      said = r.lines.map((l) => (l.granted ? "given" : l.refusedKey === "plans.grantLineFailed" ? "failed" : String(l.refusedKey))).join(", ");
    } catch {
      said = "threw";
    } finally {
      stand.armedFor = null;
      logged = errors.mock.calls.map((call) => inspect(call)).filter((line) => line.includes("grant line failed"));
      errors.mockRestore();
    }
    expect(said, "the answer").toBe("given, failed, given");
    expect((await grantRows(ids.parent)) === before.rows ? "none" : "written", "the second's window").toBe("none");
    expect((await grantAudits(ids.parent)).length).toBe(before.logs);
    expect(await notices(ids.parent)).toBe(before.notices);
    // The console's one line names the line and the error's name, and holds neither the error's message nor the number.
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain("line 2, StoodInForTheLog");
    expect(logged[0]).not.toContain("stood in for");
    expect(logged[0]).not.toContain(NATIONAL.parent);
  });

  it("a line whose number has moved to another account since its preview is refused as changed since, and neither account is given the plan", async () => {
    const op = await asOperator();
    const body = await fromPreview(op, { lines: [NATIONAL.moved], plan: "STUDENT", months: 1 });
    // After the preview the number moves from the first holder to the second.
    await db.user.update({ where: { id: ids.first }, data: { phone: null } });
    await db.user.update({ where: { id: ids.second }, data: { phone: E164(NATIONAL.moved), phoneVerifiedAt: new Date() } });
    const before = (await grantRows(ids.first)) + (await grantRows(ids.second));
    const r = await grantByLines(op, body);
    const line = r.lines[0]!;
    const given = (await grantRows(ids.first)) + (await grantRows(ids.second)) - before;
    const said = line.granted
      ? `given to the ${line.found?.userId === ids.second ? "second" : "first"}`
      : `${line.refusedKey === "plans.grantChangedSince" ? "changed since" : String(line.refusedKey)}, ${given === 0 ? "none given" : "some given"}`;
    expect(said, "the line").toBe("changed since, none given");
    expect(r.granted).toBe(0);
    expect(line.found?.userId).toBe(ids.second);
  });

  it("a line whose account has been turned off since its preview is refused as changed since, and nothing is given", async () => {
    const op = await asOperator();
    const body = await fromPreview(op, { lines: [NATIONAL.later], plan: "STUDENT", months: 1 });
    expect(body.accounts).toEqual([ids.later]);
    await db.user.update({ where: { id: ids.later }, data: { disabledAt: new Date() } });
    const before = await grantRows(ids.later);
    const r = await grantByLines(op, body);
    expect(r.lines[0]!.refusedKey, "the line").toBe("plans.grantChangedSince");
    expect(r.lines[0]!.found).toBeNull();
    expect(r.granted).toBe(0);
    expect(await grantRows(ids.later)).toBe(before);
  });

  it("a grant that does not send back its preview's accounts is refused as an invalid body, writing nothing", async () => {
    const op = await asOperator();
    const lines = [email("teacher")];
    const seen = await grantByLines(op, { lines, plan: "EXPERT", months: 1, preview: true });
    const before = await db.entitlement.count({ where: { grantedByUserId: ids.operator } });
    expect(await refusal(grantByLines(op, { lines, plan: "EXPERT", months: 1, previewedAt: seen.previewedAt })), "the refusal").toBe("plans.grantLinesInvalid");
    expect(await db.entitlement.count({ where: { grantedByUserId: ids.operator } })).toBe(before);
  });

  it("a person's places are read by their state: places waiting, paused, left, left while paused and held, and a guardian's links waiting, ended and held", async () => {
    const op = await asOperator();
    const r = await grantByLines(op, { lines: [email("places")], plan: "STUDENT", months: 1, preview: true });
    const places = (r.lines[0]!.found?.places ?? []) as { role: string; school: string; left: boolean; state?: string }[];
    const links = [SCHOOL_W, SCHOOL_E, SCHOOL].map((school) => places.find((p) => p.role === "PARENT" && p.school === school));
    const read = (some: ({ state?: string } | undefined)[]) => some.map((p) => p?.state).filter(Boolean).join(" ") || "none";
    expect(read(places.filter((p) => p.role !== "PARENT")), "the states").toBe("WAITING PAUSED LEFT LEFT HELD");
    expect(read(links), "the links").toBe("WAITING ENDED HELD");
    // A guardian's link that waits for approval is not drawn as left.
    expect(links.map((p) => p?.left)).toEqual([false, true, false]);
    expect(places.filter((p) => p.role !== "PARENT").map((p) => p.left)).toEqual([false, false, true, true, false]);
  });

  it("a text with an @ that is no email address is refused as no address, on a line and in the lookup", async () => {
    const op = await asOperator();
    const r = await grantByLines(op, { lines: ["a@", "@@"], plan: "STUDENT", months: 1, preview: true });
    expect(r.lines[0]!.refusedKey, "the line").toBe("plans.grantNotAnAddress");
    expect(r.lines[1]!.refusedKey).toBe("plans.grantNotAnAddress");
    expect(await lookupEntitlements(op, "a@")).toEqual({ person: null, refusedKey: "plans.grantNotAnAddress", entitlements: [] });
  });

  it("an empty list is refused as an invalid list, not as too long", async () => {
    const op = await asOperator();
    expect(await refusal(grantByLines(op, { lines: [], plan: "STUDENT", months: 1, preview: true })), "the refusal").toBe("plans.grantLinesInvalid");
  });

  it("the grant by email address writes its window and its log row together: where the log's writer fails, no window stands and no notice is written", async () => {
    const op = await asOperator();
    const before = { rows: await grantRows(ids.teacher), notices: await notices(ids.teacher) };
    let thrown = "went through";
    stand.armedFor = ids.teacher;
    try {
      await grantPlan(op, { email: email("teacher"), plan: "EXPERT", months: 1 });
    } catch (error) {
      thrown = (error as Error).name;
    } finally {
      stand.armedFor = null;
    }
    expect((await grantRows(ids.teacher)) === before.rows ? "none" : "written", "the windows").toBe("none");
    expect(thrown).toBe("StoodInForTheLog");
    expect(await notices(ids.teacher)).toBe(before.notices);
  });

  it("a list naming one account by two texts, with its preview's accounts sent back, gives it once: the second line is answered as the same person again", async () => {
    const op = await asOperator();
    const before = (await grantAudits(ids.teacher)).length;
    const r = await grantByLines(op, await fromPreview(op, { lines: [email("teacher"), email("teacher").toUpperCase()], plan: "TEACHER", months: 1 }));
    expect(r.lines.map((l) => l.refusedKey ?? "given"), "the duplicate").toEqual(["given", "plans.grantDuplicate"]);
    expect(r.granted).toBe(1);
    expect((await grantAudits(ids.teacher)).length).toBe(before + 1);
  });

  it("accounts of another length than the lines are refused at the door and in the library, writing nothing", async () => {
    const op = await asOperator();
    const seen = await fromPreview(op, { lines: [email("teacher"), NATIONAL.pupil], plan: "TEACHER", months: 1 });
    const short = { ...seen, accounts: seen.accounts.slice(0, 1) };
    const before = await db.entitlement.count({ where: { grantedByUserId: ids.operator } });
    expect(await refusal(grantByLines(op, short)), "the library").toBe("plans.grantLinesInvalid");
    const res = await linesPost(json({ ...short, previewedAt: seen.previewedAt?.toISOString() }));
    expect(String(res.status), "the door").toBe("422");
    expect(await db.entitlement.count({ where: { grantedByUserId: ids.operator } })).toBe(before);
  });

  it("a grant from one preview gives once: a second grant of that preview's lines gives nothing more", async () => {
    const op = await asOperator();
    const body = await fromPreview(op, { lines: [NATIONAL.pupil], plan: "STUDENT", months: 1 });
    const logs = (await grantAudits(ids.pupil)).length;
    const first = await grantByLines(op, body);
    const rows = await grantRows(ids.pupil);
    const second = await grantByLines(op, body);
    const line = second.lines[0]!;
    expect(line.granted ? "given" : String(line.refusedKey), "the second grant").toBe("plans.grantAlreadyGiven");
    expect([first.granted, second.granted]).toEqual([1, 0]);
    expect(await grantRows(ids.pupil)).toBe(rows);
    expect((await grantAudits(ids.pupil)).length).toBe(logs + 1);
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
