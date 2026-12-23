/**
 * THE ONE NOTICE THAT THE PREMIUM ADD-ON HAS ENDED (decision 0012, point 24): src/lib/premium-ended.ts tellPremiumEnded and
 * previewPremiumEnded, and the verdicts of its command (scripts/premium-ended-verdict.ts). Its scope is always this suite's
 * own schools, never every school: unscoped, it would tell every school whose premium is on in the database the owner
 * tests by hand, and mark each as told. The scope's own refusals are held apart, where no read can reach the database
 * (tests/premium-ended-scope.test.ts).
 *
 * As the database's owner (tests/setup.ts), on ZZ schools of the suite's own, each with an office (ADMIN) and a head
 * (PRINCIPAL), ZZ people on the default preferences, which take pushes, but where a case says otherwise. The four sends a
 * notice may make besides its in-app row are stood in for: the phone's push, the browser's push (web-push, with a key
 * pair and a live subscription of the suite's own), the realtime publish and the text. The notice's row writer is
 * wrapped so that a case can make one person's row fail. Everything the suite wrote is removed after it, by its own
 * schools and people.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";

const { sendExpoPush, publish, sendNotification, deliverToUser, failing } = vi.hoisted(() => ({
  sendExpoPush: vi.fn(async () => undefined),
  publish: vi.fn(),
  sendNotification: vi.fn(async () => ({ statusCode: 201 })),
  deliverToUser: vi.fn(async () => ({ status: "SKIPPED" })),
  /** The people whose notice the wrapped writers refuse to write. */
  failing: new Set<string>(),
}));
vi.mock("@/lib/expo-push", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/expo-push")>()), sendExpoPush }));
vi.mock("@/lib/realtime", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/realtime")>()), publish }));
vi.mock("@/lib/messaging", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/messaging")>()), deliverToUser }));
vi.mock("web-push", () => ({ default: { setVapidDetails: () => {}, sendNotification: (...a: unknown[]) => sendNotification(...(a as [])) } }));
vi.mock("@/lib/notify", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/notify")>();
  const refuse = (userId: string) => {
    if (failing.has(userId)) throw new Error("ZZ a notice write that fails");
  };
  return {
    ...real,
    notify: vi.fn(async (input: Parameters<typeof real.notify>[0]) => {
      refuse(input.userId);
      return real.notify(input);
    }),
    writeNotificationRow: vi.fn(async (client: Parameters<typeof real.writeNotificationRow>[0], input: Parameters<typeof real.writeNotificationRow>[1]) => {
      refuse(input.userId);
      return real.writeNotificationRow(client, input);
    }),
  };
});

import { notify } from "@/lib/notify";
import { EVERY_SCHOOL, PREMIUM_ENDED_TOLD, premiumEndedWhere, previewPremiumEnded, tellPremiumEnded, type PremiumEndedScope } from "@/lib/premium-ended";
import { actionKey } from "@/lib/safety-labels";
import { DICTIONARIES } from "@/lib/i18n/dictionary";
import { lookup } from "@/lib/i18n/core";
import { todayKey } from "@/lib/dates";
import { localDatabaseVerdict } from "../scripts/local-db-guard.mjs";
import { NOTICE_LINES, namedSchoolsVerdict, noticeDatabaseLocal, noticeVerdict, parseNoticeArgs } from "../scripts/premium-ended-verdict";

const db = new PrismaClient();
const STAMP = Date.now();
const PREFIX = `ZZ Premium Ended ${STAMP}`;
const NOW = new Date();
const schools: Record<string, { id: string; name: string; office: string; head: string }> = {};
const people: string[] = [];
/** A key pair of the push suite's (tests/ta-communication-push.test.ts), so that the browser's push is reached and stood in for. */
const VAPID = { NEXT_PUBLIC_VAPID_PUBLIC_KEY: "BKQNxEMs_lat-ElQkXtmpfQ5AZc9P0Ay8OkMNbMfKViOHOmcnYv2nFYGXf0vaRRz6XXyCvWJHMIFqydxqCHJn_M", VAPID_PRIVATE_KEY: "K-K-Hv9Sd51taFimuH_c9likC2Ks-Y4-c6S6S5Szh9I" };
const envBefore: Record<string, string | undefined> = {};

/** A ZZ school of the suite's own, with an office and a head unless `nobody`, the head's account disabled where `disabledHead`. */
async function makeSchool(tag: string, data: Partial<Prisma.SchoolUncheckedCreateInput> = {}, how: { nobody?: boolean; disabledHead?: boolean } = {}) {
  const n = Object.keys(schools).length;
  const name = `${PREFIX} ${tag}`;
  const { id } = await db.school.create({
    data: { name, slug: `zz-premium-ended-${tag.toLowerCase()}-${STAMP}`, code: `ZPE${n}${String(STAMP).slice(-5)}`, contactEmail: `zz-premium-ended-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, ...data },
    select: { id: true },
  });
  const made: Record<string, string> = {};
  if (!how.nobody) {
    for (const role of ["ADMIN", "PRINCIPAL"] as const) {
      const disabledAt = role === "PRINCIPAL" && how.disabledHead ? new Date() : null;
      const user = await db.user.create({ data: { name: `${PREFIX} ${tag} ${role}`, email: `zz-premium-ended-${tag.toLowerCase()}-${role.toLowerCase()}-${STAMP}@test.invalid`, isTestFixture: true, disabledAt }, select: { id: true } });
      await db.membership.create({ data: { userId: user.id, schoolId: id, role, status: "ACTIVE" } });
      people.push(user.id);
      made[role] = user.id;
    }
  }
  schools[tag] = { id, name, office: made.ADMIN ?? "", head: made.PRINCIPAL ?? "" };
  return schools[tag]!;
}

/** A named scope of the suite's own schools, test schools only, as the command passes it where the database answers as local. */
const scopeOf = (...tags: string[]): PremiumEndedScope => ({ schoolIds: tags.map((tag) => schools[tag]!.id), fixturesOnly: true });
/** The notices of the telling a person holds. */
const noticesOf = (userId: string) => db.notification.findMany({ where: { userId, titleKey: "notifTitle.premiumAddOnEnded" }, select: { title: true, body: true, url: true, bodyKey: true } });
const heldBy = async (school: { office: string; head: string }) => [(await noticesOf(school.office)).length, (await noticesOf(school.head)).length];
/** The rows of the telling, in either log, for a school. */
const toldRows = (schoolId: string) => db.auditLog.findMany({ where: { action: PREMIUM_ENDED_TOLD, targetId: schoolId }, select: { schoolId: true, actorUserId: true, targetType: true, meta: true } });

beforeAll(async () => {
  for (const [key, value] of Object.entries(VAPID)) {
    envBefore[key] = process.env[key];
    process.env[key] = value;
  }
  await makeSchool("On", { premiumStudents: true });
  await makeSchool("Teachers", { premiumTeachers: true });
  await makeSchool("Off");
  await makeSchool("Ended", { premiumStudents: true, subscriptionStatus: "ENDED" });
  await makeSchool("Removed", { premiumStudents: true, removedAt: new Date(Date.now() - 86_400_000) });
  await makeSchool("Race", { premiumStudents: true, premiumTeachers: true });
  await makeSchool("Fails", { premiumTeachers: true });
  await makeSchool("Quiet", { premiumStudents: true });
  await makeSchool("Nobody", { premiumStudents: true }, { nobody: true });
  await makeSchool("Disabled", { premiumStudents: true }, { disabledHead: true });
  await makeSchool("Preview", { premiumTeachers: true });
});

afterEach(() => {
  failing.clear();
  for (const stand of [sendExpoPush, publish, sendNotification, deliverToUser]) stand.mockClear();
  vi.mocked(notify).mockClear();
});

afterAll(async () => {
  const ids = Object.values(schools).map((s) => s.id);
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.pushSubscription.deleteMany({ where: { userId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ targetId: { in: ids } }, { schoolId: { in: ids } }] } });
  await db.membership.deleteMany({ where: { schoolId: { in: ids } } });
  await db.school.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
  for (const [key, value] of Object.entries(envBefore)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("who is told, once, and marked with it (decision 0012, point 24)", () => {
  it("a school whose premium is on is told once: its office and head each one notice in the app, saying the add-on has ended, at the school's card, and the school marked told; a second run tells nobody", async () => {
    const school = schools.On!;
    const first = await tellPremiumEnded(NOW, scopeOf("On"));
    expect(await toldRows(school.id)).toHaveLength(1);
    const said = { title: `${school.name}'s premium add-on has ended`, body: `The premium add-on has ended for ${school.name}. It is no longer on your bill, and nothing changes yet for your students and teachers.`, bodyKey: "notifBody.premiumAddOnEnded" };
    expect(await noticesOf(school.office)).toEqual([{ ...said, url: "/admin/settings#subscription" }]);
    expect(await noticesOf(school.head)).toEqual([{ ...said, url: "/admin/safety#subscription" }]);
    expect(first).toEqual([{ schoolId: school.id, name: school.name, kind: "told", people: 2 }]);
    const second = await tellPremiumEnded(NOW, scopeOf("On"));
    expect(await heldBy(school)).toEqual([1, 1]);
    expect(await toldRows(school.id)).toHaveLength(1);
    expect(second).toEqual([{ schoolId: school.id, name: school.name, kind: "before", toldAt: expect.any(Date) }]);
  });

  it("after the office and head clear their notices, a further run still tells nobody", async () => {
    const school = schools.On!;
    await db.notification.deleteMany({ where: { userId: { in: [school.office, school.head] }, titleKey: "notifTitle.premiumAddOnEnded" } });
    expect(await tellPremiumEnded(NOW, scopeOf("On"))).toEqual([{ schoolId: school.id, name: school.name, kind: "before", toldAt: expect.any(Date) }]);
    expect(await heldBy(school)).toEqual([0, 0]);
  });

  it("a named school whose premium is off is told nothing, with no row written, and answered as off; one on for teachers alone is told", async () => {
    const [off, teachers] = [schools.Off!, schools.Teachers!];
    const answered = await tellPremiumEnded(NOW, scopeOf("Off", "Teachers"));
    expect(await heldBy(off)).toEqual([0, 0]);
    expect(await toldRows(off.id)).toEqual([]);
    expect(await heldBy(teachers)).toEqual([1, 1]);
    expect(answered).toEqual([
      { schoolId: teachers.id, name: teachers.name, kind: "told", people: 2 },
      { schoolId: off.id, name: off.name, kind: "off" },
    ]);
  });

  it("a school that has ended is told, as the record names no exception; a removed one is not", async () => {
    const [ended, removed] = [schools.Ended!, schools.Removed!];
    const answered = await tellPremiumEnded(NOW, scopeOf("Ended", "Removed"));
    expect(await heldBy(removed)).toEqual([0, 0]);
    expect(await toldRows(removed.id)).toEqual([]);
    expect(await heldBy(ended)).toEqual([1, 1]);
    expect(answered).toEqual([{ schoolId: ended.id, name: ended.name, kind: "told", people: 2 }]);
  });

  it("the row of the telling is the operator's: in the operator's log, no person's act, naming the school, what its switches held and the people told; the school's own log has none, and the label reads in en, hi and mr", async () => {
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

describe("told and marked together, or neither", () => {
  it("a school whose notice cannot be written is left unmarked with no row of the telling and no notice, and a second run tells it once", async () => {
    const school = schools.Fails!;
    failing.add(school.office);
    const first = await tellPremiumEnded(NOW, scopeOf("Fails"));
    failing.clear();
    expect(await toldRows(school.id), "the row of the telling, after a telling that failed").toEqual([]);
    expect(await heldBy(school), "the notices, after a telling that failed").toEqual([0, 0]);
    expect(first).toEqual([{ schoolId: school.id, name: school.name, kind: "failed", reason: "ZZ a notice write that fails" }]);
    const second = await tellPremiumEnded(NOW, scopeOf("Fails"));
    expect(await toldRows(school.id)).toHaveLength(1);
    expect(await heldBy(school)).toEqual([1, 1]);
    expect(second).toEqual([{ schoolId: school.id, name: school.name, kind: "told", people: 2 }]);
  });

  it("a school where nobody holds its office or head is answered so, and no row of the telling is written", async () => {
    const school = schools.Nobody!;
    const answered = await tellPremiumEnded(NOW, scopeOf("Nobody"));
    expect(await toldRows(school.id), "the row of the telling, with nobody to tell").toEqual([]);
    expect(answered).toEqual([{ schoolId: school.id, name: school.name, kind: "nobody" }]);
  });

  it("an office member whose account is disabled is neither told nor counted", async () => {
    const school = schools.Disabled!;
    const answered = await tellPremiumEnded(NOW, scopeOf("Disabled"));
    const [row] = await toldRows(school.id);
    expect(JSON.parse(row!.meta).people, "the people the row of the telling counts").toBe(1);
    expect(await heldBy(school)).toEqual([1, 0]);
    expect(answered).toEqual([{ schoolId: school.id, name: school.name, kind: "told", people: 1 }]);
  });
});

describe("in the app alone", () => {
  it("each notice is the in-app row alone: no push to a phone or a browser, no realtime publish and no text, though the people take pushes; a plain notify to the same person reaches all four", async () => {
    const school = schools.Quiet!;
    // The office's browser, under a live sign-in, so that a browser's push is reached when anything sends one.
    const signIn = await db.session.create({ data: { userId: school.office, tokenHash: `zz-premium-ended-${STAMP}`, userAgent: "zz-walk", expiresAt: new Date(Date.now() + 3_600_000) }, select: { id: true } });
    await db.pushSubscription.create({ data: { userId: school.office, sessionId: signIn.id, endpoint: `https://fcm.googleapis.com/fcm/send/zz-premium-ended-${STAMP}`, p256dh: "p", auth: "a" } });
    const answered = await tellPremiumEnded(NOW, scopeOf("Quiet"));
    const sends = () => ({ phone: sendExpoPush.mock.calls.length, browser: sendNotification.mock.calls.length, publish: publish.mock.calls.length, text: deliverToUser.mock.calls.length });
    expect(sends(), "the sends of the telling").toEqual({ phone: 0, browser: 0, publish: 0, text: 0 });
    expect(await heldBy(school)).toEqual([1, 1]);
    // The same person, told by notify with a text: each of the four stand-ins sees its send.
    await notify({ userId: school.office, schoolId: school.id, kind: "SYSTEM", title: "ZZ a notice with its sends", meta: {}, text: { templateKey: "circular", vars: { title: "ZZ" }, purpose: "zz" } });
    expect(sends(), "the sends of a plain notify").toEqual({ phone: 1, browser: 1, publish: 1, text: 1 });
    await db.notification.deleteMany({ where: { userId: school.office, title: "ZZ a notice with its sends" } });
    expect(answered).toEqual([{ schoolId: school.id, name: school.name, kind: "told", people: 2 }]);
  });
});

describe("the scope's filters and the preview", () => {
  it("every school leaves the test fixtures out; a named list reads each school named, and only test schools among them where fixturesOnly (the filters themselves, read with no run)", () => {
    const on = { OR: [{ premiumStudents: true }, { premiumTeachers: true }] };
    expect(premiumEndedWhere({ schoolIds: ["s1"], fixturesOnly: true }), "named, test schools only").toEqual({ removedAt: null, id: { in: ["s1"] }, isTestFixture: true, ...on });
    expect(premiumEndedWhere({ schoolIds: ["s1", "s2"], fixturesOnly: false }), "named").toEqual({ removedAt: null, id: { in: ["s1", "s2"] }, ...on });
    expect(premiumEndedWhere(EVERY_SCHOOL), "every school").toEqual({ removedAt: null, isTestFixture: false, ...on });
  });

  it("a preview of a school not yet told reads what a run would do there, and writes no row of the telling and no notice", async () => {
    const school = schools.Preview!;
    const answered = await previewPremiumEnded(scopeOf("Preview"));
    expect(await toldRows(school.id), "the rows of the telling, after a preview").toEqual([]);
    expect(await heldBy(school), "the notices, after a preview").toEqual([0, 0]);
    expect(answered).toEqual([{ schoolId: school.id, name: school.name, kind: "would", people: 2 }]);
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
    expect(await toldRows(school.id)).toHaveLength(1);
    expect(await heldBy(school)).toEqual([1, 1]);
    expect(outcomes.map((o) => o.kind).sort()).toEqual(["before", "told"]);
  });
});

describe("the command's verdicts, before it reads a school (scripts/premium-ended-verdict.ts)", () => {
  const owner = { role: "zz_owner", superuser: false, bypassRls: true };
  const verdict = (argv: string[], name: string, local: boolean, role: { role: string; superuser: boolean; bypassRls: boolean } | null = owner) => noticeVerdict(parseNoticeArgs(argv), { name, local, role });
  /** The line a refusal prints, or "allowed". */
  const lineOf = (argv: string[], name: string, local: boolean, role?: { role: string; superuser: boolean; bypassRls: boolean } | null) => {
    const answered = verdict(argv, name, local, role === undefined ? owner : role);
    return answered.ok ? "allowed" : answered.line;
  };

  it("refuses every school where the database answers as local, by its address or by its name, and asks --all to name the database this connection reads", () => {
    expect(verdict(["--all", "--database", "edulink_dev"], "edulink_dev", noticeDatabaseLocal("127.0.0.1", "edulink_dev", false))).toEqual({ ok: false, line: NOTICE_LINES.allHereLocal("edulink_dev") });
    // edulink_dev reached on a container's address: not local by the address, local by the name this machine holds.
    expect(localDatabaseVerdict("172.17.0.2", { database: "edulink_dev" }).local, "by the address alone").toBe(false);
    const docker = noticeDatabaseLocal("172.17.0.2", "edulink_dev", false);
    expect(docker, "by the address or the name").toBe(true);
    expect(verdict(["--all", "--database", "edulink_dev"], "edulink_dev", docker)).toEqual({ ok: false, line: "edulink_dev answers as a local database: --all is refused here; name its test schools with --school. Nothing was told." });
    expect(namedSchoolsVerdict(["s-seed"], [{ id: "s-seed", name: "Riverside Primary School", removedAt: null, isTestFixture: false }], { name: "edulink_dev", local: docker })).toBe("Riverside Primary School is not a test school, and edulink_dev answers as a local database. Nothing was told.");
    expect(noticeDatabaseLocal("10.0.0.5", "edulink", false), "production's database, on another machine").toBe(false);
    expect(verdict(["--all"], "edulink", false)).toEqual({ ok: false, line: "--all needs --database <name>, the database you mean to tell. Nothing was told." });
    expect(verdict(["--all", "--database", ""], "edulink", false), "an empty --database").toEqual({ ok: false, line: NOTICE_LINES.allNeedsDatabase() });
    expect(verdict(["--all", "--database", "edulink_staging"], "edulink", false)).toEqual({ ok: false, line: "--database names edulink_staging, but this connection reads edulink. Nothing was told." });
    expect(verdict(["--all", "--database", "edulink", "--dry"], "edulink", false)).toEqual({ ok: true, scope: "all" });
  });

  it("refuses a database with no name, whatever the flags", () => {
    const noName = "This connection's database has no name the command can read. Nothing was told.";
    expect(lineOf(["--all", "--database", ""], "", false), "every school, an empty --database to match").toBe(noName);
    expect(lineOf(["--school", "s1"], "", true), "named schools").toBe(noName);
  });

  it("refuses a flag that is not the command's, by its name", () => {
    expect(lineOf(["--all", "--database", "edulink", "--dry-run"], "edulink", false)).toBe("Not a flag of this command, or a flag with no value after it: --dry-run. Nothing was told.");
    expect(lineOf(["--school", "s1", "--force", "--yes"], "edulink", false)).toBe("Not a flag of this command, or a flag with no value after it: --force, --yes. Nothing was told.");
  });

  it("refuses a flag of its own given with no value after it, by its name, in the line that names an unknown flag", () => {
    expect(lineOf(["--all", "--database", "--dry"], "edulink", false)).toBe("Not a flag of this command, or a flag with no value after it: --database. Nothing was told.");
  });

  it("refuses a role that row-level security holds, by its name, as db:release does; a superuser or a BYPASSRLS role passes", () => {
    expect(lineOf(["--all", "--database", "edulink"], "edulink", false, { role: "edulink_app", superuser: false, bypassRls: false })).toBe(
      "The role edulink_app is neither a superuser nor BYPASSRLS, so row-level security would hide schools from the run: connect as the database's owner. Nothing was told.",
    );
    expect(lineOf(["--all", "--database", "edulink"], "edulink", false, null), "a role not read").toBe(NOTICE_LINES.roleRefused("(unreadable)"));
    expect(verdict(["--all", "--database", "edulink"], "edulink", false, { role: "zz_superuser", superuser: true, bypassRls: false }), "a superuser").toEqual({ ok: true, scope: "all" });
  });

  it("named schools need no --database, but one given must be this connection's; one way at a time; a named school must be there, and a test school where local", () => {
    expect(verdict(["--school", "s1", "--school", "s2"], "edulink_dev", true)).toEqual({ ok: true, scope: "named" });
    expect(verdict(["--school", "s1", "--database", "edulink"], "edulink_dev", true)).toEqual({ ok: false, line: "--database names edulink, but this connection reads edulink_dev. Nothing was told." });
    const nameThem = { ok: false, line: NOTICE_LINES.nameThem() };
    for (const argv of [[], ["--school", "s1", "--all", "--database", "edulink"], ["--dry"]]) expect(verdict(argv, "edulink", false), argv.join(" ")).toEqual(nameThem);
    expect(NOTICE_LINES.nameThem()).toBe("Name the schools with --school <id> (one or more), or every school with --all --database <name>. Nothing was told.");
    expect(namedSchoolsVerdict(["s1"], [], { name: "edulink", local: false })).toBe("s1: no such school, or one removed. Nothing was told.");
    expect(namedSchoolsVerdict(["s1"], [{ id: "s1", name: "ZZ School", removedAt: new Date(), isTestFixture: true }], { name: "edulink", local: false })).toBe(NOTICE_LINES.noSuchSchool("s1"));
    expect(namedSchoolsVerdict(["s1"], [{ id: "s1", name: "ZZ School", removedAt: null, isTestFixture: true }], { name: "edulink_dev", local: true })).toBeNull();
  });
});

describe("the command's lines (scripts/premium-ended-verdict.ts)", () => {
  it("counts one person and one school as one, and any other count in the plural", () => {
    expect(NOTICE_LINES.dryWould("ZZ School", 1)).toBe("--dry: ZZ School would be told (1 person).");
    expect(NOTICE_LINES.told("ZZ School", 1)).toBe("ZZ School: told 1 person, and marked told.");
    expect(NOTICE_LINES.end(1, 1, 0, 0)).toBe("1 school told, 1 person; 0 told before; 0 not told.");
    expect(NOTICE_LINES.dryWould("ZZ School", 2)).toBe("--dry: ZZ School would be told (2 people).");
    expect(NOTICE_LINES.told("ZZ School", 2)).toBe("ZZ School: told 2 people, and marked told.");
    expect(NOTICE_LINES.end(2, 2, 0, 0)).toBe("2 schools told, 2 people; 0 told before; 0 not told.");
    expect(NOTICE_LINES.end(0, 0, 0, 0)).toBe("0 schools told, 0 people; 0 told before; 0 not told.");
  });

  it("says, after a run in which a school was not told, that not every school was told, and how the rest are told", () => {
    expect(NOTICE_LINES.someNotTold()).toBe(
      "Not every school was told. Run this again to tell those whose telling failed, and again once someone holds the office or head of those with nobody to tell: each school told is marked, and is not told again.",
    );
  });
});
