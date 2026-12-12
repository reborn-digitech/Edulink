/**
 * THE ACCOUNT'S ROW IS TAKEN FIRST, AND BY A LOCK THAT HOLDS OFF NO ROW THAT ONLY NAMES THE ACCOUNT (src/lib/join-requests.ts
 * admit, src/lib/account-merge.ts mergeAccounts, src/lib/intake.ts admitPupils). The approval of a request to join locks
 * the account's row before it reads or touches the pupil's place, as a joining of two accounts and an intake row that
 * links an account do, so that an approval and an intake row for the same pupil wait on each other in one order; under
 * that lock it reads the account's date of birth and whether the account has been joined into another, and an account so
 * joined is not admitted. And the three locks hold off every other writer of the account's row, but not an insert that
 * only names the account, such as a notice.
 *
 * As the database's owner (tests/setup.ts). Each wait is held by a real lock: a transaction of the case's own holds a row
 * until the case lets it go, and may write in it first; each wait is short beside the product transactions' own time limit,
 * Prisma's default of five seconds, on an ordinary run; a run slow enough to pass that limit fails the case, and no case
 * passes by timing. An insert that names an account is made through the suite's own connection while the lock is held. A
 * ZZ school marked as a test fixture and checked by the operator, and ZZ-named @test.invalid accounts of this suite's own,
 * removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { hashPassword } from "@/lib/crypto";
import { mergeAccounts } from "@/lib/account-merge";
import { admitPupils } from "@/lib/intake";
import { decideJoin } from "@/lib/join-requests";
import type { IntakeRow } from "@/lib/csv";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Row Lock ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-row-lock-${who}-${STAMP}@test.invalid`;
const PASSWORD = `Zz-row-lock-${STAMP}-Ibis`;
const BORN = "2012-02-12";
const ids: Record<string, string> = {};
const people: string[] = [];
let className = "";
let hash = "";

const ctx = (userId: string, over: Partial<ActiveContext> = {}): ActiveContext =>
  ({
    sessionId: "test-session", membershipId: null, schoolId: null, role: null,
    user: { id: userId, name: `${PREFIX} Office`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
    ...over,
  }) as ActiveContext;
const office = () => ctx(ids.office!, { schoolId: ids.school!, role: "ADMIN", membershipId: ids.officeSeat! });
const code = (tag: string) => `STU-ZRL${tag.slice(0, 2).toUpperCase()}${TAIL.slice(-5)}`;
const row = (tag: string): IntakeRow =>
  ({ line: 2, name: `${PREFIX} ${tag}`, birthdateKey: BORN, className, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: code(tag), pen: null, admissionDateKey: null }) as IntakeRow;

async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const id = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, passwordHash: hash, birthdate: new Date(`${BORN}T00:00:00.000Z`), ...data }, select: { id: true } })).id;
  people.push(id);
  return id;
}
/** A pupil who left the school, back by the code it gave them and their date of birth; the place's id. */
async function leaver(tag: string): Promise<{ userId: string; place: string }> {
  const userId = await person(tag);
  const place = (await db.membership.create({ data: { userId, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE", studentCode: code(tag), leftAt: new Date("2026-04-30T00:00:00.000Z") }, select: { id: true } })).id;
  return { userId, place };
}
const request = async (userId: string, classId: string | null) =>
  (await db.joinRequest.create({ data: { schoolId: ids.school!, userId, classId, via: classId ? "CLASS" : "SCHOOL" }, select: { id: true } })).id;
const notice = (userId: string) => db.notification.create({ data: { userId, schoolId: ids.school!, kind: "SYSTEM", title: `${PREFIX} a notice while the account's row is held` }, select: { id: true } });
/** Whether a promise settles within three seconds: "done", or "waited" if it is still waiting then. */
const within = (p: Promise<unknown>) => Promise.race([p.then(() => "done"), new Promise<string>((resolve) => setTimeout(() => resolve("waited"), 3000))]);

type Write = (tx: Prisma.TransactionClient) => Promise<unknown>;
/** A transaction of the case's own holding a lock until the case lets it go, writing first what `release` is given; its pid. */
async function hold(lock: Write): Promise<{ pid: number; release: (first?: Write) => Promise<void> }> {
  let release: (first?: Write) => void = () => undefined;
  const released = new Promise<Write | undefined>((resolve) => (release = resolve));
  let held: (pid: number) => void = () => undefined;
  const holding = new Promise<number>((resolve) => (held = resolve));
  const done = db.$transaction(
    async (tx) => {
      const [me] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await lock(tx);
      held(Number(me!.pid));
      const first = await released;
      if (first) await first(tx);
    },
    { maxWait: 10_000, timeout: 60_000 },
  );
  // A holder that ends before it holds its lock fails the case at once.
  const pid = await Promise.race([holding, done.then(() => { throw new Error("the holder ended before it held its lock"); })]);
  return { pid, release: async (first?: Write) => (release(first), await done) };
}

/** How many sessions wait behind the holder, directly or behind another waiter, until `want` do, `over()` or ten seconds. */
async function waitBehind(pid: number, want: number, over: () => boolean = () => false): Promise<number> {
  let n = 0;
  for (let i = 0; i < 200; i += 1) {
    const [found] = await db.$queryRaw<{ n: bigint }[]>`
      WITH RECURSIVE chain(pid) AS (
        SELECT a.pid FROM pg_stat_activity a WHERE ${pid}::int = ANY(pg_blocking_pids(a.pid))
        UNION
        SELECT a.pid FROM pg_stat_activity a JOIN chain c ON c.pid = ANY(pg_blocking_pids(a.pid))
      ) SELECT count(*) AS n FROM chain`;
    n = Number(found?.n ?? 0);
    if (n >= want || over()) return n;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return n;
}
/** Waits for each piece of work to end, either way, so that none of it writes after its case has left. */
const settled = (...work: Promise<unknown>[]) => Promise.allSettled(work).then(() => undefined);
function watch(p: Promise<unknown>): () => boolean {
  let settled = false;
  p.then(() => (settled = true), () => (settled = true));
  return () => settled;
}

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
  ids.school = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} School`, slug: `zz-row-lock-${STAMP}`, code: `ZRL${TAIL}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata", verifiedAt: new Date() }, select: { id: true } })).id;
  ids.office = await person("Office");
  ids.officeSeat = (await db.membership.create({ data: { userId: ids.office, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  className = `${PREFIX} 7A`;
  ids.class = (await db.class.create({ data: { schoolId: ids.school, name: className, gradeLevel: "7", joinCode: `ZRL-${TAIL.slice(-6)}` }, select: { id: true } })).id;
});

afterAll(async () => {
  const schools = [ids.school].filter((id): id is string => Boolean(id));
  await db.rateLimit.deleteMany({ where: { OR: [{ bucket: { contains: `-${STAMP}@test.invalid` } }, ...people.map((id) => ({ bucket: `merge:${id}` })), ...schools.flatMap((s) => [{ bucket: `intake:links:${s}` }, { bucket: `intake:lists:${s}` }])] } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.authToken.deleteMany({ where: { userId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.joinRequest.deleteMany({ where: { schoolId: { in: schools } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: schools } } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.class.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { userId: { in: people } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.updateMany({ where: { id: { in: people } }, data: { mergedIntoUserId: null } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("the account's row is taken first, and by a lock that holds off no row that only names the account", () => {
  it("an approval of a request to join and an intake row for the same pupil, the approval waiting on the class and the row behind it: each ends as the rule has it, neither ended by the database", async () => {
    const pupil = await leaver("Approved");
    const asked = await request(pupil.userId, ids.class!);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "Class" WHERE id = ${ids.class!} FOR UPDATE`);
    let approval: Promise<unknown> = Promise.resolve();
    let intake: ReturnType<typeof admitPupils> = Promise.resolve({ outcomes: [] } as never);
    try {
      approval = decideJoin(office(), asked, "APPROVE");
      approval.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(approval)), "the approval waits on the class").toBe(1);
      intake = admitPupils(office(), [row("Approved")]);
      intake.catch(() => undefined);
      expect(await waitBehind(lock.pid, 2, watch(intake)), "the row waits behind it").toBe(2);
    } finally {
      await lock.release().finally(() => settled(approval, intake));
    }
    const approved = await approval.then(() => "approved", () => "ended");
    const admitted = await intake.then((res) => res.outcomes[0]?.status, () => "ended");
    expect({ approval: approved, row: admitted }, "the approval and the row, each as it ended").toEqual({ approval: "approved", row: "admitted" });
  }, 30_000);

  it("a request waiting on an account that is then joined into another is carried to the account kept, and its approval puts that account on the roll", async () => {
    const asker = await person("Refused");
    const kept = await person("RefusedKept", { name: `${PREFIX} Refused` });
    const asked = await request(asker, null);
    expect(await mergeAccounts(ctx(kept), { identifier: MAIL("refused"), password: PASSWORD })).toMatchObject({ ok: true });
    await decideJoin(office(), asked, "APPROVE");
    const carried = await db.joinRequest.findUniqueOrThrow({ where: { id: asked }, select: { status: true, userId: true } });
    expect({ status: carried.status, on: carried.userId === kept ? "the account kept" : carried.userId === asker ? "the account joined away" : "another account" }, "the request").toEqual({ status: "APPROVED", on: "the account kept" });
    const made = await db.membership.findMany({ where: { userId: { in: [asker, kept] }, schoolId: ids.school! }, select: { userId: true, role: true, status: true } });
    expect(made.map((place) => `${place.userId === kept ? "the account kept" : "the account joined away"}: ${place.role} ${place.status}`), "places at the school").toEqual(["the account kept: STUDENT ACTIVE"]);
    expect([await db.auditLog.count({ where: { action: "student.join", actorUserId: kept } }), await db.auditLog.count({ where: { action: "student.join", actorUserId: asker } })], "admissions logged for the account kept, and for the account joined away").toEqual([1, 0]);
  }, 30_000);

  it("the approval of a request to join reads under the account's lock whether the account has been joined into another: the request then waits again on the account kept, and a second approval puts that account on the roll", async () => {
    const asker = await person("Held");
    const kept = await person("HeldKept");
    const asked = await request(asker, null);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${asker} FOR NO KEY UPDATE`);
    let approval: Promise<unknown> = Promise.resolve();
    let released = false;
    try {
      approval = decideJoin(office(), asked, "APPROVE");
      approval.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(approval)), "the approval waits on the account").toBe(1);
      await lock.release((tx) => tx.user.update({ where: { id: asker }, data: { mergedIntoUserId: kept, disabledAt: new Date() } }));
      released = true;
    } finally {
      if (!released) await lock.release().finally(() => settled(approval));
      else await settled(approval);
    }
    await expect(approval, "the approval is to be made again").rejects.toThrow("common.tryAgain");
    expect(await db.membership.count({ where: { userId: { in: [asker, kept] }, schoolId: ids.school! } }), "places of either account at the school").toBe(0);
    const passed = await db.joinRequest.findUniqueOrThrow({ where: { id: asked }, select: { status: true, userId: true, decidedAt: true, decidedByMembershipId: true, declineReason: true } });
    expect({ ...passed, userId: passed.userId === kept ? "the account kept" : "another account" }, "the request").toEqual({ status: "PENDING", userId: "the account kept", decidedAt: null, decidedByMembershipId: null, declineReason: null });
    expect(await db.auditLog.count({ where: { action: "student.join", actorUserId: { in: [asker, kept] } } }), "admissions logged").toBe(0);
    await decideJoin(office(), asked, "APPROVE");
    expect(await db.membership.count({ where: { userId: kept, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE" } }), "the kept account's place, after the second approval").toBe(1);
  }, 30_000);

  it("the approval of a request to join reads the account's date of birth under its lock", async () => {
    // A first date ten years back from this year, so that a date read before the lock makes the account a minor.
    const asker = await person("Grown", { birthdate: new Date(Date.UTC(new Date().getUTCFullYear() - 10, 1, 12)) });
    const asked = await request(asker, null);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${asker} FOR NO KEY UPDATE`);
    let approval: Promise<unknown> = Promise.resolve();
    let released = false;
    try {
      approval = decideJoin(office(), asked, "APPROVE");
      approval.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(approval)), "the approval waits on the account").toBe(1);
      // A date of birth more than eighteen years back, written while the approval waits.
      await lock.release((tx) => tx.user.update({ where: { id: asker }, data: { birthdate: new Date("2000-02-12T00:00:00.000Z") } }));
      released = true;
    } finally {
      if (!released) await lock.release().finally(() => settled(approval));
      else await settled(approval);
    }
    await approval;
    expect(await db.membership.count({ where: { userId: asker, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE" } }), "the place made").toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: asker }, select: { isMinor: true } })).isMinor, "whether a minor, by the date read").toBe(false);
  }, 30_000);

  it("while a joining holds its two accounts' rows, a notice to one of them is written at once", async () => {
    const other = await person("Joined");
    const kept = await person("JoinedKept", { name: `${PREFIX} Joined` });
    const place = (await db.membership.create({ data: { userId: other, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).id;
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${place} FOR UPDATE`);
    let joining: Promise<unknown> = Promise.resolve();
    let written = "";
    try {
      joining = mergeAccounts(ctx(kept), { identifier: MAIL("joined"), password: PASSWORD });
      joining.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(joining)), "the joining waits on the place, holding both accounts' rows").toBe(1);
      written = await within(notice(other));
    } finally {
      await lock.release().finally(() => settled(joining));
    }
    expect(written, "the notice, while the joining holds the account's row").toBe("done");
    expect(await joining).toMatchObject({ ok: true });
  }, 30_000);

  it("while an intake row holds the account it links, a notice to that account is written at once", async () => {
    const pupil = await leaver("Linked");
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${pupil.place} FOR UPDATE`);
    let intake: ReturnType<typeof admitPupils> = Promise.resolve({ outcomes: [] } as never);
    let written = "";
    try {
      intake = admitPupils(office(), [row("Linked")]);
      intake.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(intake)), "the row waits on the place, holding the account's row").toBe(1);
      written = await within(notice(pupil.userId));
    } finally {
      await lock.release().finally(() => settled(intake));
    }
    expect(written, "the notice, while the row holds the account's row").toBe("done");
    expect((await intake).outcomes[0]).toMatchObject({ status: "admitted" });
  }, 30_000);
});
