/**
 * One complaint reads the same in every count of complaints (24 December 2026).
 *
 *   late          an inquiry that has ended is late nowhere, though the complaint is still open: the quality cell's home,
 *                 the principal's page, the squad's register, the operator's count and NAAC's figure;
 *   by whom       whoever is named in a case, or made the complaint, finds it in no number, under any post at the college;
 *   whole         the operator's count and NAAC's figure hold every complaint, and the college's log does not repeat it.
 *
 * src/lib/db.ts connects as the APPLICATION'S role, under row security, as gap-keeper.test.ts does: the database hides
 * every case outside the case desk, and only so does a count that forgot it fail here. One ZZ college of this suite's own,
 * removed at the end by its id. The clock is set per case.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  const appUser = app && admin && new URL(app).username !== new URL(admin).username ? new URL(app).username : null;
  if (appUser) process.env.DATABASE_URL = app;
  return { appUser, admin };
});
const signedIn = vi.hoisted(() => ({ as: null as unknown }));
vi.mock("@/lib/session", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/session")>()), getSession: async () => signedIn.as }));

import { PrismaClient } from "@prisma/client";
import { GET as registerDoor } from "@/app/api/v1/duties/anti-ragging/route";
import { GET as homeDoor } from "@/app/api/v1/iqac/overview/route";
import { antiRaggingRegister } from "@/lib/anti-ragging";
import { principalCollege } from "@/lib/college-principal";
import { db } from "@/lib/db";
import { complaintTimes, type CaseForTimes } from "@/lib/grievance-limits";
import { iqacOverview } from "@/lib/iqac";
import { gatherFacts } from "@/lib/iqac-facts";
import { listColleges } from "@/lib/operator-college";
import { listAudit } from "@/lib/safety";
import type { ActiveContext } from "@/lib/session";
import { forTenant, NO_TENANT } from "@/lib/tenant-context";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TZ = "Asia/Kolkata";
const day = (key: string, time = "10:00") => new Date(`${key}T${time}:00+05:30`);
const at = (key: string, time = "10:00") => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: day(key, time) });

/** HEAD2 is the principal's second post at the same college, under the same account. */
const ROLE = { HEAD: "PRINCIPAL", OFFICE: "ADMIN", IQAC: "IQAC", SQUAD: "FACULTY", SQUAD2: "HOD", HEAD2: "FACULTY", PUPIL: "STUDENT", OTHER: "STUDENT" } as const;
type Who = keyof typeof ROLE;
const people = {} as Record<Who, { userId: string; membershipId: string }>;
const users: string[] = [];
let college = "";
let operatorId = "";

const ctx = (who: Who): ActiveContext => ({
  sessionId: "test", membershipId: people[who].membershipId, schoolId: college, role: ROLE[who] as ActiveContext["role"],
  user: { id: people[who].userId, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});
const as = <T,>(who: Who, work: (c: ActiveContext) => Promise<T>) => forTenant({ ...NO_TENANT, schoolIds: [college], userId: people[who].userId }, () => work(ctx(who)));
const operator = () => ({ user: { id: operatorId, isSuperuser: true, email: `zz-gap-tallies-op-${STAMP}@test.invalid` } }) as unknown as Parameters<typeof listColleges>[0];

type Step = { code: string; at: Date; struckAt?: Date };
type Filed = { kind?: string; filed?: string; status?: string; resolved?: string | null; dueOn?: string; by?: Who | null; received?: string; named?: Partial<Record<Who, string>>; steps?: Step[]; noCase?: boolean };
/** A complaint and its case. The complainant is on the case too, as the update and the form write them. */
async function complaint({ kind = "HARASSMENT", filed = "2026-07-01", status = "ACKNOWLEDGED", resolved = null, dueOn = "2026-07-18", by = "PUPIL", received, named = {}, steps = [], noCase = false }: Filed = {}) {
  const committeeKind = kind === "RAGGING" ? "ANTI_RAGGING" : kind === "HARASSMENT" ? "ICC" : "GRIEVANCE";
  const g = await owner.grievance.create({ data: { schoolId: college, byMembershipId: by && people[by].membershipId, kind, committeeKind, text: "ZZ words nobody may count", status, filedAt: day(filed), dueOn, resolvedAt: resolved ? day(resolved) : null }, select: { id: true } });
  if (committeeKind === "GRIEVANCE" || noCase) return g.id;
  const parties = [...(by ? [["COMPLAINANT", by] as const] : []), ...Object.entries(named).map(([who, part]) => [part, who as Who] as const)];
  await owner.caseFile.create({
    data: {
      schoolId: college, kind, grievanceId: g.id, reference: `TA${g.id.slice(-6).toUpperCase()}`, receivedAt: day(received ?? filed), receivedHow: "APP",
      parties: { create: parties.map(([part, who]) => ({ schoolId: college, part, membershipId: people[who].membershipId })) },
      steps: { create: steps.map((s) => ({ schoolId: college, ...s })) },
    },
  });
  return g.id;
}
const ended = (key: string, struckAt?: string): Step => ({ code: "INQUIRY_ENDED", at: day(key, "16:00"), ...(struckAt ? { struckAt: day(struckAt) } : {}) });

const home = async (who: Who) => as(who, async (c) => { const { openGrievances, overdueGrievances } = (await iqacOverview(c)).counts; return { open: openGrievances, late: overdueGrievances }; });
const headPage = async (who: Who = "HEAD") => as(who, async (c) => { const g = (await principalCollege(c)).glance.grievances!; return { open: g.open, late: g.overdue }; });
const register = async (who: Who) => as(who, async (c) => { const r = await antiRaggingRegister(c); return { open: r.summary.open, late: r.summary.overdue, listed: r.complaints.map((x) => [x.id, x.dueOn, x.overdue]) }; });
const company = () => forTenant({ ...NO_TENANT, userId: operatorId, isSuperuser: true }, async () => (await listColleges(operator(), { schoolIds: [college] })).items[0]!.health.grievancesPastDue);
/** Whether NAAC's option "nine in ten settled in time" counts for the year from 1 June 2026. */
const naac = () => forTenant({ ...NO_TENANT, schoolIds: [college] }, async () => (await gatherFacts(college, "2026-06-01", "2027-05-31", {})).reasons.grievanceOptions!.split("|")[0]!.includes("SETTLED_IN_TIME"));

beforeAll(async () => {
  college = (await owner.school.create({ data: { name: `ZZ Gap tallies ${STAMP}`, slug: `zz-gap-tallies-${STAMP}`, code: `ZGT${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-tallies-${STAMP}@test.invalid`, timezone: TZ, kind: "COLLEGE", isTestFixture: true } as never, select: { id: true } })).id;
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: college, module })) });
  for (const who of Object.keys(ROLE) as Who[]) {
    const userId = who === "HEAD2" ? people.HEAD.userId : (await owner.user.create({ data: { name: `ZZ Gap tallies ${who}`, email: `zz-gap-tallies-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}" }, select: { id: true } })).id;
    if (who !== "HEAD2") users.push(userId);
    const squad = who.startsWith("SQUAD") || who === "HEAD2";
    people[who] = { userId, membershipId: (await owner.membership.create({ data: { userId, schoolId: college, role: ROLE[who], status: "ACTIVE", ...(squad ? { dutiesJson: JSON.stringify(["ANTI_RAGGING_SQUAD"]) } : {}) } as never, select: { id: true } })).id };
  }
  operatorId = (await owner.user.create({ data: { name: "ZZ Gap tallies operator", email: `zz-gap-tallies-op-${STAMP}@test.invalid`, isSuperuser: true }, select: { id: true } })).id;
  users.push(operatorId);
}, 60_000);
beforeEach(async () => {
  signedIn.as = null;
  await owner.caseFile.deleteMany({ where: { schoolId: college } });
  await owner.grievance.deleteMany({ where: { schoolId: college } });
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
  vi.useRealTimers();
  if (college) {
    await owner.auditLog.deleteMany({ where: { schoolId: college } });
    await owner.school.delete({ where: { id: college } });
  }
  await owner.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
  await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("an inquiry that has ended is late nowhere", () => {
  it("runs as the application's role, to which no case shows outside the case desk", async () => {
    await complaint();
    expect(ENV.appUser).not.toBeNull();
    expect(await forTenant({ ...NO_TENANT, schoolIds: [college] }, () => db.caseFile.count())).toBe(0);
  });

  it("harassment of 1 July 2026: not late on 29 September, late from the 30th on every page that counts it", async () => {
    await complaint();
    at("2026-09-29");
    expect([await home("IQAC"), await headPage(), await company()]).toEqual([{ open: 1, late: 0 }, { open: 1, late: 0 }, 0]);
    at("2026-09-30");
    expect([await home("IQAC"), await headPage(), await company()]).toEqual([{ open: 1, late: 1 }, { open: 1, late: 1 }, 1]);
  });

  it("the same complaint, its inquiry ended on 18 September, is late nowhere on 30 September, though it is still open", async () => {
    await complaint({ kind: "FEES", status: "RESOLVED", resolved: "2026-07-10" });
    await complaint({ steps: [ended("2026-09-18")] });
    at("2026-09-30");
    expect(await home("IQAC")).toEqual({ open: 1, late: 0 });
    expect(await headPage()).toEqual({ open: 1, late: 0 });
    expect(await company()).toBe(0);
    // One of one could be judged and was in time: the open one, half of all, is neither in time nor late.
    expect(await naac()).toBe(true);
  });

  it("ragging of 1 July: late from the 9th in the register and everywhere else, and nowhere once the inquiry ended on the 7th", async () => {
    const id = await complaint({ kind: "RAGGING" });
    at("2026-07-09");
    expect(await register("SQUAD")).toEqual({ open: 1, late: 1, listed: [[id, "2026-07-08", true]] });
    expect([(await home("IQAC")).late, (await headPage()).late, await company()]).toEqual([1, 1, 1]);
    await owner.caseStep.create({ data: { schoolId: college, caseId: (await owner.caseFile.findFirstOrThrow({ where: { grievanceId: id } })).id, ...ended("2026-07-07") } });
    expect(await register("SQUAD")).toEqual({ open: 1, late: 0, listed: [[id, "2026-07-08", false]] });
    expect([(await home("IQAC")).late, (await headPage()).late, await company()]).toEqual([0, 0, 0]);
  });

  it("an end that was struck out counts for nothing, and one dated ahead only from its day", async () => {
    await complaint({ steps: [ended("2026-09-18", "2026-09-19"), ended("2026-10-05")] });
    at("2026-10-04");
    expect([(await home("IQAC")).late, await company()]).toEqual([1, 1]);
    at("2026-10-05", "09:00");
    expect([(await home("IQAC")).late, await company()]).toEqual([0, 0]);
  });

  it("a complaint that has no case yet, and one of another kind, read as they did", async () => {
    await complaint({ noCase: true });
    await complaint({ kind: "FEES", dueOn: "2026-10-02" });
    at("2026-09-30");
    expect([await home("IQAC"), await company()]).toEqual([{ open: 2, late: 1 }, 1]);
    at("2026-10-03");
    expect([await home("IQAC"), await company()]).toEqual([{ open: 2, late: 2 }, 2]);
  });

  it("the doors of the phone give the same numbers", async () => {
    await complaint({ steps: [ended("2026-09-18")] });
    await complaint({ kind: "RAGGING", filed: "2026-09-01", named: { SQUAD: "WITNESS" } });
    at("2026-09-30");
    const body = async (who: Who, door: () => Promise<Response>) => {
      signedIn.as = ctx(who);
      const res = await as(who, door);
      expect(res.status).toBe(200);
      const json = (await res.json()) as Record<string, unknown>;
      return (json.data ?? json) as { counts: { openGrievances: number; overdueGrievances: number }; summary: { open: number; overdue: number } };
    };
    expect((await body("IQAC", () => homeDoor())).counts).toMatchObject({ openGrievances: 2, overdueGrievances: 1 });
    expect((await body("SQUAD", () => registerDoor())).summary).toMatchObject({ open: 0, overdue: 0 });
    expect((await body("SQUAD2", () => registerDoor())).summary).toMatchObject({ open: 1, overdue: 1 });
  });
});

describe("the rule itself", () => {
  const g = (more: object = {}) => ({ kind: "HARASSMENT", status: "ACKNOWLEDGED", filedAt: day("2026-07-01"), dueOn: "2026-07-18", resolvedAt: null, ...more });
  const file = (steps: { code: string; at: Date }[] = [], more: Partial<CaseForTimes> = {}): CaseForTimes => ({ receivedAt: day("2026-07-01"), closedAt: null, steps, ...more });
  const read = (gr: object, c: CaseForTimes | null, on: string) => { const t = complaintTimes(g(gr), c, day(on), TZ); return [t.dueOn, t.late, t.inTime]; };

  it("the ninety days are the inquiry's: ended in time and ordered in October is in time, ended on 5 October is not", () => {
    const order = { status: "RESOLVED", resolvedAt: day("2026-10-15") };
    expect(read(order, file([ended("2026-09-18")]), "2026-10-20")).toEqual(["2026-09-29", false, true]);
    expect(read(order, file([ended("2026-10-05")]), "2026-10-20")).toEqual(["2026-09-29", false, false]);
    // Not decided yet: the one that ended in time is left out, the one that ended late can no more be in time.
    expect(read({}, file([ended("2026-09-29")]), "2026-10-20")).toEqual(["2026-09-29", false, null]);
    expect(read({}, file([ended("2026-10-05")]), "2026-10-20")).toEqual(["2026-09-29", false, false]);
    // Decided without an inquiry on record: by the day of the decision, as before.
    expect(read(order, file(), "2026-10-20")).toEqual(["2026-09-29", false, false]);
    expect(read({ status: "ESCALATED", resolvedAt: day("2026-09-20") }, file(), "2026-10-20")).toEqual(["2026-09-29", false, true]);
  });

  it("settled by the two sides, there is no inquiry left to be late", () => {
    const settled = [{ code: "CONCILIATION_SETTLED", at: day("2026-07-20") }];
    expect(read({}, file(settled), "2026-10-20")).toEqual(["2026-09-29", false, null]);
    expect(read({ status: "RESOLVED", resolvedAt: day("2026-10-15") }, file(settled), "2026-10-20")).toEqual(["2026-09-29", false, true]);
  });

  it("a complaint on paper runs from the day it was received, and the college's own midnight decides the day", () => {
    expect(read({ filedAt: day("2026-07-05") }, file(), "2026-09-30")).toEqual(["2026-09-29", true, false]);
    const late = (now: Date) => complaintTimes(g({ kind: "RAGGING" }), file(), now, TZ).late;
    expect([late(day("2026-07-08", "23:59")), late(day("2026-07-09", "00:01"))]).toEqual([false, true]);
  });

  it("another kind keeps the fifteen working days stored with it, whatever is handed in beside it", () => {
    expect(read({ kind: "FEES" }, null, "2026-07-18")).toEqual(["2026-07-18", false, null]);
    expect(read({ kind: "FEES" }, file([ended("2026-07-02")]), "2026-07-19")).toEqual(["2026-07-18", true, false]);
  });
});

describe("whoever is named in a case never finds it in a number", () => {
  it("a named principal, under either post, a named member of the squad and a complainant see none of it; the others and the operator do", async () => {
    const harassment = await complaint({ named: { HEAD: "COMPLAINED_OF" } });
    const ragging = await complaint({ kind: "RAGGING", filed: "2026-09-01", by: "OTHER", named: { SQUAD: "WITNESS" } });
    const own = await complaint({ kind: "RAGGING", filed: "2026-09-02", by: "SQUAD2" });
    await complaint({ kind: "FEES", dueOn: "2026-07-18" });
    expect([harassment, ragging, own].every(Boolean)).toBe(true);
    at("2026-09-30");
    expect(await home("IQAC")).toEqual({ open: 4, late: 4 });
    expect(await home("OFFICE")).toEqual({ open: 4, late: 4 });
    expect(await home("HEAD")).toEqual({ open: 3, late: 3 });
    expect(await headPage()).toEqual({ open: 3, late: 3 });
    expect(await headPage("OFFICE")).toEqual({ open: 4, late: 4 });
    expect(await register("SQUAD")).toEqual({ open: 1, late: 1, listed: [[own, "2026-09-09", true]] });
    expect(await register("SQUAD2")).toEqual({ open: 1, late: 1, listed: [[ragging, "2026-09-08", true]] });
    expect((await register("OFFICE")).listed).toHaveLength(2);
    expect(await company()).toBe(4);
  });

  it("the principal's other post is named: the page of the principal still leaves it out, and so does the register of that post", async () => {
    await complaint({ kind: "RAGGING", filed: "2026-09-01", named: { HEAD2: "COMPLAINED_OF" } });
    at("2026-09-30");
    expect([await headPage(), await register("HEAD"), await register("HEAD2")]).toEqual([{ open: 0, late: 0 }, { open: 0, late: 0, listed: [] }, { open: 0, late: 0, listed: [] }]);
    expect((await register("SQUAD")).open).toBe(1);
  });

  it("NAAC's figure stays whole, also when the one who is named reads it", async () => {
    await complaint({ kind: "FEES", status: "RESOLVED", resolved: "2026-07-10" });
    await complaint({ named: { HEAD: "COMPLAINED_OF" } });
    at("2026-09-30");
    // One of two in time: with the named one left out it would have been one of one.
    expect(await as("HEAD", () => naac())).toBe(false);
  });

  it("NAAC's figure does not lose a complaint whose inquiry ended late while it waits for its decision", async () => {
    await complaint({ kind: "FEES", status: "RESOLVED", resolved: "2026-07-10" });
    await complaint({ steps: [ended("2026-10-05")] });
    at("2026-10-04");
    expect(await naac()).toBe(false);
    at("2026-10-20");
    expect(await naac()).toBe(false);
  });

  it("the college's log does not repeat the operator's count, in a new row or in an old one", async () => {
    await complaint({ named: { HEAD: "COMPLAINED_OF" } });
    await owner.auditLog.create({ data: { schoolId: college, actorUserId: operatorId, action: "operator.read.college", targetType: "School", targetId: college, meta: JSON.stringify({ students: 2, grievancesPastDue: 1 }) } as never });
    at("2026-09-30");
    expect(await company()).toBe(1);
    const rows = (await as("HEAD", (c) => listAudit(c, { action: "operator.read.college" }))).map((r) => Object.keys(r.meta));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.flat()).toContain("students");
    expect(rows.flat()).not.toContain("grievancesPastDue");
  });
});
