/**
 * AT THE CHECK, A SCHOOL'S KEPT PENS GO ONTO ITS PUPILS' ACCOUNTS WHERE THEY MAY, AND THE REST ARE LISTED (decision
 * 0013's added words; src/lib/superuser.ts setSchoolVerified and moveKeptPens), AS THE APPLICATION ROLE. A number moves
 * where its pupil is still on the roll, the account holds no PEN, no other account holds it and no other record of the
 * school holds it, with one log row at the school with no actor and no address; every other is left where it is and
 * named, by the pupil's name and code and why, never by the number. The school's admins are told where any was left out;
 * the office's list and the operator's page name them, the operator's read recorded as a visit. Withdrawing takes
 * nothing back; and the write goes onto an account only where, at the write itself, the account still holds no PEN and
 * no other account holds the number.
 *
 * Most suites connect as the OWNER (tests/setup.ts), where the unbound read of a school's pupils passes. Here src/lib/db.ts
 * connects as the app role (DATABASE_URL put back to it before anything imports db.ts); fixtures are written and read back
 * through a second, owner client. Skipped where the configuration has one role. Each case that reads the first school's
 * check gives that check itself where it has not been given, so that it runs alone too; the two cases of a write that
 * meets another's wait until pg_blocking_pids names a backend waiting on the other's, or three seconds at most. ZZ
 * schools and people of this suite's own, removed afterwards.
 */
import { inspect } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  let appUser: string | null = null;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) appUser = new URL(app).username;
  } catch {
    appUser = null;
  }
  if (appUser) process.env.DATABASE_URL = app;
  return { appUser, admin };
});

import { PrismaClient, type Prisma } from "@prisma/client";
import { __setHeaders } from "../tests/stubs/next-headers";
import { forTenant } from "@/lib/tenant-context";
import { keptBackAt, setSchoolVerified } from "@/lib/superuser";
import { officeRecords, savePupilRecord } from "@/lib/pupil-records";
import type { ActiveContext } from "@/lib/session";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Move ${TAG}`;
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const users: string[] = [];
const schools: string[] = [];
let counter = 0;
const pen = () => `8${String((counter += 1)).padStart(2, "0")}${String(STAMP).slice(-8)}`;
const P: Record<string, string> = {};

async function school(tag: string, data: Record<string, unknown> = {}) {
  ids[tag] = (await owner.school.create({ data: { name: `${PREFIX} ${tag}`, slug: `zz-move-${tag.toLowerCase()}-${STAMP}`, code: `ZMV${tag}${String(STAMP).slice(-6)}`, contactEmail: `zz-move-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", ...data }, select: { id: true } })).id;
  schools.push(ids[tag]!);
}
async function person(tag: string, data: Record<string, unknown> = {}) {
  ids[tag] = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-move-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, ...data }, select: { id: true } })).id;
  users.push(ids[tag]!);
}
async function place(tag: string, at: string, role = "STUDENT", data: Record<string, unknown> = {}) {
  seat[tag] = (await owner.membership.create({ data: { userId: ids[tag]!, schoolId: ids[at]!, role, status: "ACTIVE", studentCode: role === "STUDENT" ? `ZMV-${tag}-${String(STAMP).slice(-5)}` : null, ...data }, select: { id: true } })).id;
}
/** A pupil of `at` whose record holds `number`, the account holding `onAccount`. */
async function kept(tag: string, at: string, number: string, data: { onAccount?: string; left?: boolean } = {}) {
  await person(tag, { penNumber: data.onAccount ?? null });
  await place(tag, at, "STUDENT", data.left ? { leftAt: new Date() } : {});
  await owner.pupilRecord.create({ data: { schoolId: ids[at]!, studentMembershipId: seat[tag]!, penNumber: number } });
}
const ctxOf = (tag: string, at: string | null, role: string | null, superuser = false): ActiveContext => ({
  sessionId: "test", membershipId: at ? (seat[tag] ?? null) : null, schoolId: at ? ids[at]! : null, role: role as ActiveContext["role"],
  user: { id: ids[tag]!, name: tag, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: superuser, isAppAdmin: false,
    prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
}) as ActiveContext;
const operator = () => ctxOf("Operator", null, null, true);
const asOperator = <T>(work: () => Promise<T>) => forTenant({ schoolIds: [], userId: ids.Operator!, joinCode: null, isSuperuser: true }, work);
const check = (at: string, on: boolean) => asOperator(() => setSchoolVerified(operator(), ids[at]!, on));
const asOffice = <T>(at: string, office: string, work: () => Promise<T>) => forTenant({ schoolIds: [ids[at]!], userId: ids[office]!, joinCode: null, isSuperuser: false }, work);
const accountPen = async (tag: string) => (await owner.user.findUniqueOrThrow({ where: { id: ids[tag]! }, select: { penNumber: true } })).penNumber;
/** The school checked, by this check where no case has given it yet: a case that reads a check runs alone too. */
const checked = async (at: string) => {
  if (!(await owner.school.findUniqueOrThrow({ where: { id: ids[at]! }, select: { verifiedAt: true } })).verifiedAt) await check(at, true);
};
/** The backend of a transaction, read inside it. */
const backendOf = async (tx: Prisma.TransactionClient) => (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]!.pid;
/**
 * Until pg_blocking_pids names a backend waiting on `pid`, the other's (the move's write behind the other's row), or three
 * seconds at most: then the case goes on and its own checks say what the move did, so that where no write waits (as where
 * no move is made) it fails at them, and never passes for a write that did not meet the other's.
 */
async function waitsOnLock(pid: number): Promise<void> {
  const until = Date.now() + 3_000;
  while (Date.now() < until) {
    const [seen] = await owner.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE ${pid} = ANY(pg_blocking_pids(pid))`;
    if ((seen?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

beforeAll(async () => {
  if (!ENV.appUser) return;
  await school("U");
  await school("V");
  await person("Operator", { isSuperuser: true });
  for (const [tag, at, role] of [["AdminU", "U", "ADMIN"], ["AdminU2", "U", "ADMIN"], ["HeadU", "U", "PRINCIPAL"], ["AdminV", "V", "ADMIN"]] as const) {
    await person(tag);
    await place(tag, at, role);
  }
  [P.onRoll, P.left, P.holds, P.other, P.shared, P.held, P.mixed, P.v] = [pen(), pen(), pen(), pen(), pen(), pen(), pen(), pen()];
  await kept("OnRoll", "U", P.onRoll!);
  await kept("Left", "U", P.left!, { left: true });
  await kept("Holds", "U", P.holds!, { onAccount: P.other! });
  await kept("ShareA", "U", P.shared!);
  await kept("ShareB", "U", P.shared!);
  await person("Elsewhere", { penNumber: P.held! });
  await kept("Held", "U", P.held!);
  await kept("RollShared", "U", P.mixed!);
  await kept("LeftShared", "U", P.mixed!, { left: true });
  await kept("OnlyV", "V", P.v!);
});

afterAll(async () => {
  if (schools.length) {
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await owner.operatorAccess.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.membership.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("at the check, a school's kept PENs go onto its pupils' accounts where they may, and the rest are listed, as the application role", () => {
  it("one number moves, with one log row with no actor and no address; seven are left out, each named with its reason and no number; the admins are told, the head is not", async () => {
    // The operator's own address, which the move's rows at the school do not carry.
    __setHeaders({ "x-forwarded-for": "2001:db8:7a:7c::1" });
    const answer = await check("U", true);
    __setHeaders({});
    expect(answer).toMatchObject({ ok: true, moved: 1 });
    const reasons = Object.fromEntries((answer.leftOut ?? []).map((l) => [l.name.replace(`${PREFIX} `, ""), l.reason]));
    expect(reasons).toEqual({ Left: "LEFT", Holds: "ACCOUNT_HOLDS_ANOTHER", ShareA: "SHARED_HERE", ShareB: "SHARED_HERE", Held: "HELD_ELSEWHERE", RollShared: "SHARED_HERE", LeftShared: "LEFT" });
    expect((answer.leftOut ?? []).every((l) => typeof l.studentCode === "string")).toBe(true);
    expect(JSON.stringify(answer)).not.toMatch(/\d{11}/);
    expect(await accountPen("OnRoll")).toBe(P.onRoll);
    expect([await accountPen("Left"), await accountPen("Holds"), await accountPen("ShareA"), await accountPen("Held"), await accountPen("RollShared")]).toEqual([null, P.other, null, null, null]);
    expect(await owner.auditLog.findMany({ where: { schoolId: ids.U!, action: "pen.movedAtCheck" }, select: { actorUserId: true, ip: true, targetId: true, meta: true } })).toEqual([{ actorUserId: null, ip: null, targetId: seat.OnRoll, meta: "{}" }]);
    for (const admin of ["AdminU", "AdminU2"]) {
      const told = await owner.notification.findMany({ where: { userId: ids[admin]!, titleKey: "notifTitle.pensKeptBack" }, select: { schoolId: true, bodyKey: true, bodyVars: true, url: true } });
      expect(told).toEqual([{ schoolId: ids.U, bodyKey: "notifBody.pensKeptBack", bodyVars: JSON.stringify({ count: 7 }), url: "/admin/records?keptBack=1" }]);
      expect(await owner.notification.count({ where: { userId: ids[admin]!, titleKey: "notifTitle.schoolVerified" } })).toBe(1);
    }
    expect(await owner.notification.count({ where: { userId: ids.HeadU!, titleKey: "notifTitle.pensKeptBack" } })).toBe(0);
    expect(await owner.notification.count({ where: { userId: ids.HeadU!, titleKey: "notifTitle.schoolVerified" } })).toBe(1);
  });

  it("the office's list names the seven left out, the two who have left among them, and its records list marks the five on the roll; the operator's page lists the same seven, its read recorded as a visit", async () => {
    await checked("U");
    const office = await asOffice("U", "AdminU", () => officeRecords(ctxOf("AdminU", "U", "ADMIN"), false, { keptBack: true }));
    expect(office.keptBack?.length ?? "no list").toBe(7);
    expect(office.keptBack!.filter((p) => p.left)).toHaveLength(2);
    expect(office.rows.filter((r) => r.penKeptBack)).toHaveLength(5);
    const visitsBefore = await owner.operatorAccess.count({ where: { schoolId: ids.U!, userId: ids.Operator! } });
    await owner.operatorAccess.deleteMany({ where: { schoolId: ids.U!, userId: ids.Operator! } });
    const listed = await asOperator(() => keptBackAt(operator(), ids.U!, true));
    expect(listed.map((p) => p.studentMembershipId).sort()).toEqual(office.keptBack!.map((p) => p.studentMembershipId).sort());
    expect(await owner.operatorAccess.count({ where: { schoolId: ids.U!, userId: ids.Operator! } })).toBe(1);
    expect(visitsBefore).toBeGreaterThan(0);
  });

  it("after the check, a record whose number another record here holds, saved for another field, keeps its number, the account holding none and no pen.set row written", async () => {
    await checked("U");
    await asOffice("U", "AdminU", () => savePupilRecord(ctxOf("AdminU", "U", "ADMIN"), seat.ShareA!, { penNumber: P.shared!, fatherName: "ZZ Ravi" }));
    const record = await owner.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId: seat.ShareA! }, select: { penNumber: true, fatherName: true } });
    expect([await accountPen("ShareA"), record.penNumber, record.fatherName]).toEqual([null, P.shared, "ZZ Ravi"]);
    expect(await owner.auditLog.count({ where: { action: "pen.set", targetId: seat.ShareA! } })).toBe(0);
  });

  it("a school whose only number moves tells its admins nothing of a number left out", async () => {
    // A school's answer says nothing of a college.
    expect(await check("V", true)).toEqual({ ok: true, moved: 1, leftOut: [] });
    expect(await owner.notification.count({ where: { userId: ids.AdminV!, titleKey: "notifTitle.pensKeptBack" } })).toBe(0);
  });

  it("at a college the check's answer says so, so that its words name the college and its students", async () => {
    await school("Z", { kind: "COLLEGE" });
    const z = pen();
    await kept("Collegian", "Z", z);
    expect(await check("Z", true)).toEqual({ ok: true, moved: 1, leftOut: [], atCollege: true });
    expect(await accountPen("Collegian")).toBe(z);
  });

  it("a check given to a school already checked leaves its mark as it stands (a guard)", async () => {
    await checked("U");
    const stamped = (await owner.school.findUniqueOrThrow({ where: { id: ids.U! }, select: { verifiedAt: true } })).verifiedAt;
    const before = await owner.auditLog.count({ where: { schoolId: ids.U!, action: "pen.movedAtCheck" } });
    expect(await check("U", true)).toEqual({ ok: true });
    expect((await owner.school.findUniqueOrThrow({ where: { id: ids.U! }, select: { verifiedAt: true } })).verifiedAt).toEqual(stamped);
    expect(await owner.auditLog.count({ where: { schoolId: ids.U!, action: "pen.movedAtCheck" } })).toBe(before);
  });

  it("at the check each number on the record of a pupil still on the roll moves where the check's conditions hold", async () => {
    await school("Y");
    const y = pen();
    await kept("Rolled", "Y", y);
    await place("Rolled", "V", "STUDENT", { leftAt: new Date(), studentCode: `ZMV-RolledV-${String(STAMP).slice(-5)}` });
    expect(await check("Y", true)).toEqual({ ok: true, moved: 1, leftOut: [] });
    expect(await accountPen("Rolled")).toBe(y);
  });

  it("withdrawn, the account keeps its number and a first PEN is kept on the record alone again; given again, that number moves", async () => {
    await school("T");
    await person("AdminT");
    await place("AdminT", "T", "ADMIN");
    const [mine, later] = [pen(), pen()];
    await kept("MovedT", "T", mine);
    await person("LaterT");
    await place("LaterT", "T");
    expect(await check("T", true)).toEqual({ ok: true, moved: 1, leftOut: [] });
    expect(await check("T", false)).toEqual({ ok: true });
    expect(await accountPen("MovedT")).toBe(mine);
    await asOffice("T", "AdminT", () => savePupilRecord(ctxOf("AdminT", "T", "ADMIN"), seat.LaterT!, { penNumber: later }));
    expect(await accountPen("LaterT")).toBeNull();
    expect(await check("T", true)).toEqual({ ok: true, moved: 1, leftOut: [] });
    expect(await accountPen("LaterT")).toBe(later);
  });

  it("at the check a number goes onto an account only where the account still holds no PEN and no other account holds it: another account comes to hold the number as the move writes it", async () => {
    await school("W");
    const x = pen();
    await kept("Raced", "W", x);
    const second = pen();
    await kept("Second", "W", second);
    await person("Racer");
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    let held: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => (held = resolve));
    // Another account takes the number, not yet committed: the move's read does not see it, and its write waits on it.
    let racerPid = 0;
    const racer = owner.$transaction(async (tx: Prisma.TransactionClient) => {
      racerPid = await backendOf(tx);
      await tx.user.update({ where: { id: ids.Racer! }, data: { penNumber: x } });
      held();
      await released;
    }, { maxWait: 10_000, timeout: 60_000 });
    await holding;
    // The lines are copied before the spies are restored.
    const spies = { error: vi.spyOn(console, "error").mockImplementation(() => undefined), warn: vi.spyOn(console, "warn").mockImplementation(() => undefined), log: vi.spyOn(console, "log").mockImplementation(() => undefined) };
    let errors: string[] = [];
    let lines: string[] = [];
    let answer: Awaited<ReturnType<typeof check>>;
    try {
      const checking = check("W", true);
      try {
        await waitsOnLock(racerPid);
      } finally {
        release();
      }
      await racer;
      answer = await checking;
    } finally {
      const copied = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((call) => inspect(call, { depth: 5 }));
      errors = copied(spies.error);
      lines = [...errors, ...copied(spies.warn), ...copied(spies.log)];
      for (const spy of Object.values(spies)) spy.mockRestore();
    }
    expect(answer).toMatchObject({ ok: true, moved: 1 });
    expect(answer.leftOut?.map((l) => l.reason)).toEqual(["COULD_NOT_WRITE"]);
    expect(await accountPen("Raced")).toBeNull();
    expect(await accountPen("Racer")).toBe(x);
    expect(await accountPen("Second")).toBe(second);
    expect(errors.filter((line) => line.includes(seat.Raced!))).toHaveLength(1);
    expect(lines.filter((line) => line.includes(x))).toEqual([]);
    expect(lines.filter((line) => line.includes(second))).toEqual([]);
  });

  it("at the check a number goes onto an account only where the account still holds no PEN and no other account holds it: the account comes to hold a PEN as the move writes it", async () => {
    await school("X");
    const [x, y] = [pen(), pen()];
    await kept("Overtaken", "X", x);
    let release: () => void = () => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    let held: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => (held = resolve));
    // Another school puts a PEN on the account, not yet committed: the move reads the account holding none, and its
    // write, on the condition that it still holds none, waits on that row.
    let otherPid = 0;
    const other = owner.$transaction(async (tx: Prisma.TransactionClient) => {
      otherPid = await backendOf(tx);
      await tx.user.update({ where: { id: ids.Overtaken! }, data: { penNumber: y } });
      held();
      await released;
    }, { maxWait: 10_000, timeout: 60_000 });
    await holding;
    const checking = check("X", true);
    try {
      await waitsOnLock(otherPid);
    } finally {
      release();
    }
    await other;
    const answer = await checking;
    expect(answer).toMatchObject({ ok: true, moved: 0 });
    expect(answer.leftOut?.map((l) => l.reason)).toEqual(["COULD_NOT_WRITE"]);
    expect(await accountPen("Overtaken")).toBe(y);
  });
});
