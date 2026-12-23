/**
 * THE ONE NOTICE THAT THE PREMIUM ADD-ON HAS ENDED (decision 0012, point 24): src/lib/premium-ended.ts tellPremiumEnded,
 * and the verdict of its command (scripts/premium-ended-verdict.ts). Its scope is always this suite's own schools, never
 * every school: unscoped, it would tell every school whose premium is on in the database the owner tests by hand, and
 * mark each as told.
 *
 * As the database's owner (tests/setup.ts), on ZZ schools of the suite's own, each with an office (ADMIN) and a head
 * (PRINCIPAL), ZZ people on the default preferences, which take pushes. The push to a phone and the realtime publish are
 * stood in for, so that a case can hold that none goes; notify itself runs as it is, wrapped so that a case can make one
 * notice fail. Everything the suite wrote is removed after it, by its own schools and people.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";

const { sendExpoPush, publish } = vi.hoisted(() => ({ sendExpoPush: vi.fn(async () => undefined), publish: vi.fn() }));
vi.mock("@/lib/expo-push", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/expo-push")>()), sendExpoPush }));
vi.mock("@/lib/realtime", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/realtime")>()), publish }));
vi.mock("@/lib/notify", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/notify")>();
  return { ...real, notify: vi.fn(real.notify) };
});

import { notify } from "@/lib/notify";
import { EVERY_SCHOOL, PREMIUM_ENDED_TOLD, premiumEndedWhere, previewPremiumEnded, tellPremiumEnded, type PremiumEndedScope } from "@/lib/premium-ended";
import { actionKey } from "@/lib/safety-labels";
import { DICTIONARIES } from "@/lib/i18n/dictionary";
import { lookup } from "@/lib/i18n/core";
import { todayKey } from "@/lib/dates";
import { localDatabaseVerdict } from "../scripts/local-db-guard.mjs";
import { NOTICE_LINES, noticeVerdict, parseNoticeArgs } from "../scripts/premium-ended-verdict";

const db = new PrismaClient();
const STAMP = Date.now();
const PREFIX = `ZZ Premium Ended ${STAMP}`;
const NOW = new Date();
const schools: Record<string, { id: string; name: string; office: string; head: string }> = {};
const people: string[] = [];

/** A ZZ school of the suite's own with an office and a head. */
async function makeSchool(tag: string, data: Partial<Prisma.SchoolUncheckedCreateInput> = {}) {
  const n = Object.keys(schools).length;
  const name = `${PREFIX} ${tag}`;
  const { id } = await db.school.create({
    data: { name, slug: `zz-premium-ended-${tag.toLowerCase()}-${STAMP}`, code: `ZPE${n}${String(STAMP).slice(-5)}`, contactEmail: `zz-premium-ended-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, ...data },
    select: { id: true },
  });
  const made: Record<string, string> = {};
  for (const role of ["ADMIN", "PRINCIPAL"] as const) {
    const user = await db.user.create({ data: { name: `${PREFIX} ${tag} ${role}`, email: `zz-premium-ended-${tag.toLowerCase()}-${role.toLowerCase()}-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } });
    await db.membership.create({ data: { userId: user.id, schoolId: id, role, status: "ACTIVE" } });
    people.push(user.id);
    made[role] = user.id;
  }
  schools[tag] = { id, name, office: made.ADMIN!, head: made.PRINCIPAL! };
  return schools[tag]!;
}

const scopeOf = (...tags: string[]): PremiumEndedScope => ({ schoolIds: tags.map((tag) => schools[tag]!.id) });
/** The notices of the telling a person holds. */
const noticesOf = (userId: string) => db.notification.findMany({ where: { userId, titleKey: "notifTitle.premiumAddOnEnded" }, select: { title: true, body: true, url: true, bodyKey: true } });
/** The rows of the telling, in either log, for a school. */
const toldRows = (schoolId: string) => db.auditLog.findMany({ where: { action: PREMIUM_ENDED_TOLD, targetId: schoolId }, select: { schoolId: true, actorUserId: true, targetType: true, meta: true } });

beforeAll(async () => {
  await makeSchool("On", { premiumStudents: true });
  await makeSchool("Teachers", { premiumTeachers: true });
  await makeSchool("Off");
  await makeSchool("Ended", { premiumStudents: true, subscriptionStatus: "ENDED" });
  await makeSchool("Removed", { premiumStudents: true, removedAt: new Date(Date.now() - 86_400_000) });
  await makeSchool("Race", { premiumStudents: true, premiumTeachers: true });
  await makeSchool("Fails", { premiumTeachers: true });
  await makeSchool("Quiet", { premiumStudents: true });
});

afterEach(() => {
  sendExpoPush.mockClear();
  publish.mockClear();
  vi.mocked(notify).mockClear();
});

afterAll(async () => {
  const ids = Object.values(schools).map((s) => s.id);
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ targetId: { in: ids } }, { schoolId: { in: ids } }] } });
  await db.membership.deleteMany({ where: { schoolId: { in: ids } } });
  await db.school.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("who is told, once (decision 0012, point 24)", () => {
  it("a school whose premium is on is told once: its office and head each one notice in the app, saying the add-on has ended, at the school's card; a second run tells nobody", async () => {
    const school = schools.On!;
    const first = await tellPremiumEnded(NOW, scopeOf("On"));
    expect(first).toEqual([{ schoolId: school.id, name: school.name, told: true, people: 2, failed: 0 }]);
    const said = { title: `${school.name}'s premium add-on has ended`, body: `The premium add-on has ended for ${school.name}. It is no longer on your bill, and nothing changes yet for your students and teachers.`, bodyKey: "notifBody.premiumAddOnEnded" };
    expect(await noticesOf(school.office)).toEqual([{ ...said, url: "/admin/settings#subscription" }]);
    expect(await noticesOf(school.head)).toEqual([{ ...said, url: "/admin/safety#subscription" }]);
    const second = await tellPremiumEnded(NOW, scopeOf("On"));
    expect(second).toEqual([{ schoolId: school.id, name: school.name, told: false, toldAt: expect.any(Date) }]);
    expect([(await noticesOf(school.office)).length, (await noticesOf(school.head)).length]).toEqual([1, 1]);
    expect(await toldRows(school.id)).toHaveLength(1);
  });

  it("after the office and head clear their notices, a further run still tells nobody", async () => {
    const school = schools.On!;
    await db.notification.deleteMany({ where: { userId: { in: [school.office, school.head] }, titleKey: "notifTitle.premiumAddOnEnded" } });
    expect(await tellPremiumEnded(NOW, scopeOf("On"))).toEqual([{ schoolId: school.id, name: school.name, told: false, toldAt: expect.any(Date) }]);
    expect([(await noticesOf(school.office)).length, (await noticesOf(school.head)).length]).toEqual([0, 0]);
  });

  it("a school whose premium is off is told nothing, and no row of the telling is written; premium on for teachers alone is told", async () => {
    expect(await tellPremiumEnded(NOW, scopeOf("Off", "Teachers"))).toEqual([{ schoolId: schools.Teachers!.id, name: schools.Teachers!.name, told: true, people: 2, failed: 0 }]);
    expect([(await noticesOf(schools.Off!.office)).length, (await noticesOf(schools.Off!.head)).length]).toEqual([0, 0]);
    expect(await toldRows(schools.Off!.id)).toEqual([]);
  });

  it("a school that has ended is told, as the record names no exception; a removed one is not", async () => {
    expect(await tellPremiumEnded(NOW, scopeOf("Ended", "Removed"))).toEqual([{ schoolId: schools.Ended!.id, name: schools.Ended!.name, told: true, people: 2, failed: 0 }]);
    expect([(await noticesOf(schools.Removed!.office)).length, (await noticesOf(schools.Removed!.head)).length]).toEqual([0, 0]);
    expect(await toldRows(schools.Removed!.id)).toEqual([]);
  });

  it("the row of the telling is the operator's: in the operator's log, no person's act, naming the school and what its switches held; the school's own log has none, and the label reads in en, hi and mr", async () => {
    const school = schools.Ended!;
    expect(await toldRows(school.id)).toEqual([{ schoolId: null, actorUserId: null, targetType: "School", meta: expect.any(String) }]);
    const [row] = await toldRows(school.id);
    expect(JSON.parse(row!.meta)).toEqual({ schoolId: school.id, name: school.name, premiumStudents: true, premiumTeachers: false, people: 2, day: todayKey("Asia/Kolkata", NOW) });
    expect(await db.auditLog.count({ where: { schoolId: school.id, action: PREMIUM_ENDED_TOLD } })).toBe(0);
    expect(actionKey(PREMIUM_ENDED_TOLD)).toBe("audit.superuserSchoolPremiumEndedTold");
    for (const lang of ["en", "hi", "mr"] as const) {
      expect(lookup(DICTIONARIES[lang], "audit.superuserSchoolPremiumEndedTold"), `${lang}: the label`).toEqual(expect.any(String));
      for (const key of ["notifTitle.premiumAddOnEnded", "notifBody.premiumAddOnEnded"]) expect(lookup(DICTIONARIES[lang], key), `${lang}: ${key}`).toMatch(/\{school\}/);
    }
  });
});

describe("in the app alone, and loud when a notice fails", () => {
  it("each notice is the in-app row alone, with no push to a phone or a browser and no realtime publish, though the people take pushes; notify without the option would push", async () => {
    const school = schools.Quiet!;
    expect(await tellPremiumEnded(NOW, scopeOf("Quiet"))).toEqual([{ schoolId: school.id, name: school.name, told: true, people: 2, failed: 0 }]);
    expect(vi.mocked(notify).mock.calls.map(([input]) => [input.userId, input.inAppOnly])).toEqual(expect.arrayContaining([[school.office, true], [school.head, true]]));
    expect({ pushes: sendExpoPush.mock.calls.length, published: publish.mock.calls.length }).toEqual({ pushes: 0, published: 0 });
    // The same person, told by notify without the option: a push and a publish, so that the stand-ins above can see one.
    await notify({ userId: school.office, schoolId: school.id, kind: "SYSTEM", title: "ZZ a notice with its push", meta: {} });
    expect({ pushes: sendExpoPush.mock.calls.length, published: publish.mock.calls.length }).toEqual({ pushes: 1, published: 1 });
    await db.notification.deleteMany({ where: { userId: school.office, title: "ZZ a notice with its push" } });
  });

  it("a notice that fails is caught and counted, the others go, the school is marked told, and the failed one is not sent again", async () => {
    const school = schools.Fails!;
    vi.mocked(notify).mockImplementationOnce(async () => {
      throw new Error("ZZ a notice that fails");
    });
    const [outcome] = await tellPremiumEnded(NOW, scopeOf("Fails"));
    expect(outcome).toEqual({ schoolId: school.id, name: school.name, told: true, people: 1, failed: 1 });
    const held = [(await noticesOf(school.office)).length, (await noticesOf(school.head)).length];
    expect(held.sort()).toEqual([0, 1]);
    expect(await tellPremiumEnded(NOW, scopeOf("Fails"))).toEqual([{ schoolId: school.id, name: school.name, told: false, toldAt: expect.any(Date) }]);
    expect([(await noticesOf(school.office)).length, (await noticesOf(school.head)).length].sort()).toEqual([0, 1]);
  });
});

describe("the scope", () => {
  it("is required: a missing scope, a list with no id, ids not given and an empty id each throw before anything is read, and nothing is written", async () => {
    const before = await db.notification.count({ where: { userId: { in: people } } });
    for (const scope of [undefined, null, {}, { schoolIds: [] }, { schoolIds: undefined }, { schoolIds: [""] }] as unknown as PremiumEndedScope[]) {
      await expect(tellPremiumEnded(NOW, scope), JSON.stringify(scope ?? null)).rejects.toThrow("tellPremiumEnded needs a scope");
      await expect(previewPremiumEnded(scope), JSON.stringify(scope ?? null)).rejects.toThrow("tellPremiumEnded needs a scope");
    }
    expect(await db.notification.count({ where: { userId: { in: people } } })).toBe(before);
  });

  it("every school leaves the test fixtures out; a named list reads each school named, a fixture too (the filters themselves, read with no run)", () => {
    expect(premiumEndedWhere(EVERY_SCHOOL)).toEqual({ removedAt: null, isTestFixture: false, OR: [{ premiumStudents: true }, { premiumTeachers: true }] });
    expect(premiumEndedWhere({ schoolIds: ["s1", "s2"] })).toEqual({ removedAt: null, id: { in: ["s1", "s2"] }, OR: [{ premiumStudents: true }, { premiumTeachers: true }] });
  });

  it("a preview reads what a run would do and writes nothing", async () => {
    const school = schools.Teachers!;
    const rows = await db.auditLog.count({ where: { targetId: school.id } });
    expect(await previewPremiumEnded(scopeOf("Teachers", "Off"))).toEqual([{ schoolId: school.id, name: school.name, people: 2, toldAt: expect.any(Date) }]);
    expect(await db.auditLog.count({ where: { targetId: school.id } })).toBe(rows);
  });
});

describe("two runs at once", () => {
  /** The held transaction's own backend, so that only the runs it blocks let the case go on. */
  async function pidOf(tx: Pick<PrismaClient, "$queryRaw">): Promise<number> {
    const [row] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    return row!.pid;
  }
  /**
   * Waits until `count` backends wait behind `pid`, each directly or behind one that does: the second run to reach the
   * held row waits on the first, which holds the row's place in the queue, not on the holder itself.
   */
  async function waitingBehind(pid: number, count: number): Promise<void> {
    for (let i = 0; i < 200; i += 1) {
      const [row] = await db.$queryRaw<{ n: bigint }[]>`
        WITH RECURSIVE behind(pid) AS (
          SELECT a.pid FROM pg_stat_activity a WHERE a.datname = current_database() AND ${pid}::int = ANY (pg_blocking_pids(a.pid))
          UNION
          SELECT a.pid FROM pg_stat_activity a JOIN behind b ON b.pid = ANY (pg_blocking_pids(a.pid)) WHERE a.datname = current_database()
        ) SELECT count(*)::bigint AS n FROM behind`;
      if (Number(row?.n ?? 0) >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`fewer than ${count} runs waited behind backend ${pid} within five seconds`);
  }

  it("both wait on the school's row, one tells and the other reads its row: one row of the telling, and one notice for each person", { timeout: 30_000 }, async () => {
    const school = schools.Race!;
    let release!: () => void;
    let taken!: (pid: number) => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const holder = new Promise<number>((resolve) => (taken = resolve));
    // Another hand holds the school's row, so that both runs reach the lock before either reads the row of the telling.
    const other = db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "School" WHERE "id" = ${school.id} FOR UPDATE`;
        taken(await pidOf(tx));
        await held;
      },
      { timeout: 20_000 },
    );
    const pid = await Promise.race([holder, other.then(() => -1)]);
    if (pid < 0) throw new Error("the held transaction ended before it held the row");
    const runs = Promise.all([tellPremiumEnded(NOW, scopeOf("Race")), tellPremiumEnded(NOW, scopeOf("Race"))]);
    // The row let go whatever the wait meets, so that the runs and the clean-up after are never left behind it.
    try {
      await waitingBehind(pid, 2);
    } finally {
      release();
      await other;
    }
    const outcomes = (await runs).flat();
    expect(outcomes.map((o) => o.told).sort()).toEqual([false, true]);
    expect(await toldRows(school.id)).toHaveLength(1);
    expect([(await noticesOf(school.office)).length, (await noticesOf(school.head)).length]).toEqual([1, 1]);
  });
});

describe("the command's verdict, before it reads a school (scripts/premium-ended-verdict.ts)", () => {
  const verdict = (argv: string[], name: string, local: boolean) => noticeVerdict(parseNoticeArgs(argv), { name, local });

  it("refuses every school where the database answers as local, and asks --all to name the database this connection reads", () => {
    const here = { name: "edulink_dev", local: localDatabaseVerdict("127.0.0.1", { database: "edulink_dev" }).local };
    expect(here.local).toBe(true);
    expect(verdict(["--all", "--database", "edulink_dev"], here.name, here.local)).toEqual({ ok: false, line: "edulink_dev answers as a local database: --all is refused here; name its test schools with --school. Nothing was told." });
    expect(verdict(["--all"], "edulink", false)).toEqual({ ok: false, line: "--all needs --database <name>, the database you mean to tell. Nothing was told." });
    expect(verdict(["--all", "--database", "edulink_staging"], "edulink", false)).toEqual({ ok: false, line: "--database names edulink_staging, but this connection reads edulink. Nothing was told." });
    expect(verdict(["--all", "--database", "edulink", "--dry"], "edulink", false)).toEqual({ ok: true, scope: "all" });
  });

  it("named schools need no --database, but one given must be this connection's; one way at a time; anything else names the two ways", () => {
    expect(verdict(["--school", "s1", "--school", "s2"], "edulink_dev", true)).toEqual({ ok: true, scope: "named" });
    expect(verdict(["--school", "s1", "--database", "edulink"], "edulink_dev", true)).toEqual({ ok: false, line: "--database names edulink, but this connection reads edulink_dev. Nothing was told." });
    const nameThem = { ok: false, line: NOTICE_LINES.nameThem() };
    for (const argv of [[], ["--school", "s1", "--all", "--database", "edulink"], ["--dry"], ["--everything"], ["--school"]]) expect(verdict(argv, "edulink", false), argv.join(" ")).toEqual(nameThem);
    expect(NOTICE_LINES.nameThem()).toBe("Name the schools with --school <id> (one or more), or every school with --all --database <name>. Nothing was told.");
  });
});
