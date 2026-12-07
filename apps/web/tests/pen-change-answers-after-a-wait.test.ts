/**
 * A CHANGE OF PEN ANSWERS WHAT IT FINDS AFTER A WAIT (src/lib/pen-changes.ts proposePenChange, withdrawPenChange). Where an
 * open ask is applied or settled while its replacement waits, the account's number is read again and judged again: the
 * new ask starts from the number the account then holds, and is refused where that number is the one asked for, where
 * the account holds none, and where another account has come to hold the one asked for. And a withdrawal, or a
 * replacement, whose write runs past its transaction's time limit is answered with the sentence to try again, a refusal
 * and not a fault, with nothing written.
 *
 * As the database's owner (tests/setup.ts). Each wait is a real one: a transaction of the case's own holds the ask's row,
 * as a decision on the ask holds it, until the case lets it go. In the first two cases it lets go at once, having written
 * the ask and the account as a decision leaves them. The third and fourth cases run under the office's own binding
 * of the school, where the app's client gives each statement the transaction that carries the time limit, Prisma's
 * default of five seconds in a run of the cases, and hold the row for longer than that. A ZZ school marked as a test
 * fixture and checked by the operator, and ZZ-named @test.invalid accounts of this suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { proposePenChange, withdrawPenChange } from "@/lib/pen-changes";
import type { ActiveContext } from "@/lib/session";
import { forTenant } from "@/lib/tenant-context";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Change Waited ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-change-waited-${who}-${STAMP}@test.invalid`;
/** An eleven-digit number of this run's own, in the form of a PEN. */
const PEN = (n: number) => `${TAIL}${String(n).padStart(2, "0")}`;
/** The time a product transaction may run in a run of the cases: Prisma's default. */
const LIMIT_MS = 5_000;
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const ask: Record<string, string> = {};
const people: string[] = [];
type Write = (tx: Prisma.TransactionClient) => Promise<unknown>;

const prefs = { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null };
const office = (): ActiveContext =>
  ({ sessionId: "test-session", membershipId: seat.Office!, schoolId: ids.school!, role: "ADMIN", user: { id: ids.Office!, name: `${PREFIX} Office`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs } }) as ActiveContext;
/** The office's own binding of the school, as a signed-in request carries it. */
const asTheOffice = <T>(work: () => Promise<T>) => forTenant({ schoolIds: [ids.school!], userId: ids.Office!, joinCode: null, isSuperuser: false }, work);

async function person(tag: string, role: string, pen?: number): Promise<void> {
  ids[tag] = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, penNumber: pen ? PEN(pen) : null }, select: { id: true } })).id;
  people.push(ids[tag]!);
  seat[tag] = (await db.membership.create({ data: { userId: ids[tag]!, schoolId: ids.school!, role, status: "ACTIVE" }, select: { id: true } })).id;
}
/** A transaction of the case's own holding a lock until the case lets it go, doing first what `release` is given; its pid. */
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
  const pid = await Promise.race([holding, done.then(() => { throw new Error("the holder ended before it held its lock"); })]);
  return { pid, release: async (first?: Write) => (release(first), await done) };
}
/** How many sessions wait behind the holder until `want` do, `over()` or ten seconds. */
async function waitBehind(pid: number, want: number, over: () => boolean = () => false): Promise<number> {
  let n = 0;
  for (let i = 0; i < 200; i += 1) {
    const [found] = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_stat_activity a WHERE ${pid}::int = ANY(pg_blocking_pids(a.pid))`;
    n = Number(found?.n ?? 0);
    if (n >= want || over()) return n;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return n;
}
function watch(p: Promise<unknown>): () => boolean {
  let settled = false;
  p.then(() => (settled = true), () => (settled = true));
  return () => settled;
}
/** What the holder writes before it lets go: the ask closed as `status`, and the account holding `pen`. */
const leaving = (tag: string, status: "APPLIED" | "WITHDRAWN", pen: string | null): Write => async (tx) => {
  await tx.user.update({ where: { id: ids[tag]! }, data: { penNumber: pen } });
  await tx.penChangeRequest.update({ where: { id: ask[tag]! }, data: status === "APPLIED" ? { status, appliedAt: new Date(), principalDecidedAt: new Date(), principalUserId: ids.Head!, principalApproved: true } : { status } });
};
/** An ask of the office's for `tag`, begun while a transaction of the case's own holds the open ask's row, which lets go having done `first`. */
async function askedWhileHeld(tag: string, toPen: string, first: Write) {
  const lock = await holdTheAsk(tag);
  let asking: ReturnType<typeof proposePenChange> = Promise.reject(new Error("not begun"));
  asking.catch(() => undefined);
  let waited = 0;
  try {
    asking = proposePenChange(office(), seat[tag]!, { toPen, reason: "ZZ another slip" });
    asking.catch(() => undefined);
    waited = await waitBehind(lock.pid, 1, watch(asking));
  } finally {
    await lock.release(first);
  }
  return { waited, answer: await asking.then((made) => ({ made }), (error: unknown) => ({ refused: (error as { key?: string }).key ?? String(error) })) };
}
const asksOf = (tag: string) => db.penChangeRequest.findMany({ where: { studentMembershipId: seat[tag]! }, select: { status: true, fromPen: true, toPen: true }, orderBy: { createdAt: "asc" } });
const holdTheAsk = (tag: string) => hold((tx) => tx.$queryRaw`SELECT id FROM "PenChangeRequest" WHERE id = ${ask[tag]!} FOR UPDATE`);
/** What stands for a pupil: the asks made for them, by status, the rows of the school's log by action, and the account's PEN. */
async function standsFor(tag: string) {
  const asks = (await db.penChangeRequest.findMany({ where: { studentMembershipId: seat[tag]! }, select: { status: true }, orderBy: { createdAt: "asc" } })).map((r) => r.status);
  const logged = (await db.auditLog.findMany({ where: { schoolId: ids.school!, OR: [{ targetId: seat[tag]! }, { targetId: ask[tag]! }] }, select: { action: true }, orderBy: { createdAt: "asc" } })).map((r) => r.action);
  return { asks, logged, pen: (await db.user.findUniqueOrThrow({ where: { id: ids[tag]! }, select: { penNumber: true } })).penNumber };
}

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} School`, slug: `zz-change-waited-${STAMP}`, code: `ZCW${TAIL}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata", verifiedAt: new Date() }, select: { id: true } })).id;
  await person("Office", "ADMIN");
  await person("Head", "PRINCIPAL");
  // Pupils with a PEN on the account, each with an ask of the office's open, and no guardian; one's ask is to remove the
  // number. And an account that holds no PEN.
  for (const [tag, n] of [["Applied", 61], ["Withdrawn", 63], ["Replaced", 65], ["Same", 71], ["Removed", 73], ["Taken", 75]] as const) {
    await person(tag, "STUDENT", n);
    ask[tag] = (await proposePenChange(office(), seat[tag]!, { toPen: tag === "Removed" ? null : PEN(n + 1), reason: "ZZ a typing slip" })).id;
  }
  await person("Holder", "STUDENT");
});

afterAll(async () => {
  const schools = [ids.school].filter((id): id is string => Boolean(id));
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: people } }, { schoolId: { in: schools } }] } });
  await db.penChangeRequest.deleteMany({ where: { schoolId: { in: schools } } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a change of PEN answers what it finds after a wait", () => {
  it("an ask made while the one before it is applied starts from the number the account then holds", async () => {
    const { waited, answer } = await askedWhileHeld("Applied", PEN(69), leaving("Applied", "APPLIED", PEN(62)));
    expect(waited, "the replacement waits on the ask's row").toBe(1);
    expect("made" in answer && { another: answer.made.id !== ask.Applied, status: answer.made.status }).toEqual({ another: true, status: "PENDING" });
    expect(await asksOf("Applied")).toEqual([
      { status: "APPLIED", fromPen: PEN(61), toPen: PEN(62) },
      { status: "PENDING", fromPen: PEN(62), toPen: PEN(69) },
    ]);
  }, 30_000);

  it("what was judged of the number before the wait is judged again after it: an ask is refused where the account has come to hold the number asked for, where it has come to hold none, and where another account has come to hold the number asked for, and no new ask is made", async () => {
    // The open ask is taken back while the account comes to hold the number the new ask names.
    const same = await askedWhileHeld("Same", PEN(77), leaving("Same", "WITHDRAWN", PEN(77)));
    // The open ask, a removal, is applied: the account holds none.
    const removed = await askedWhileHeld("Removed", PEN(78), leaving("Removed", "APPLIED", null));
    // The open ask is applied, and another account comes to hold the number the new ask names.
    const taken = await askedWhileHeld("Taken", PEN(79), async (tx) => {
      await leaving("Taken", "APPLIED", PEN(76))(tx);
      await tx.user.update({ where: { id: ids.Holder! }, data: { penNumber: PEN(79) } });
    });
    expect([same, removed, taken].map((r) => ({ waited: r.waited, ...r.answer }))).toEqual([
      { waited: 1, refused: "pupilRecord.penChangeSame" },
      { waited: 1, refused: "pupilRecord.penChangeNotNeeded" },
      { waited: 1, refused: "pupilRecord.penTaken" },
    ]);
    expect([(await asksOf("Same")).length, (await asksOf("Removed")).length, (await asksOf("Taken")).length], "asks made for each").toEqual([1, 1, 1]);
  }, 30_000);

  it("a withdrawal whose write runs past its time limit is answered with the sentence to try again, and nothing is written", async () => {
    const lock = await holdTheAsk("Withdrawn");
    let withdrawing: Promise<unknown> = Promise.resolve();
    let waited = 0;
    try {
      withdrawing = asTheOffice(() => withdrawPenChange(office(), ask.Withdrawn!));
      withdrawing.catch(() => undefined);
      waited = await waitBehind(lock.pid, 1, watch(withdrawing));
      await new Promise((resolve) => setTimeout(resolve, LIMIT_MS + 700));
    } finally {
      await lock.release();
    }
    expect(waited, "the withdrawal waits on the ask's row").toBe(1);
    await expect(withdrawing).rejects.toMatchObject({ key: "common.tryAgain", status: 409 });
    expect(await standsFor("Withdrawn")).toEqual({ asks: ["PENDING"], logged: ["pen.propose"], pen: PEN(63) });
  }, 30_000);

  it("a replacement whose write runs past its time limit is answered the same: the open ask stays as it was and no new ask is made", async () => {
    const lock = await holdTheAsk("Replaced");
    let asking: Promise<unknown> = Promise.resolve();
    let waited = 0;
    try {
      asking = asTheOffice(() => proposePenChange(office(), seat.Replaced!, { toPen: PEN(68), reason: "ZZ another slip" }));
      asking.catch(() => undefined);
      waited = await waitBehind(lock.pid, 1, watch(asking));
      await new Promise((resolve) => setTimeout(resolve, LIMIT_MS + 700));
    } finally {
      await lock.release();
    }
    expect(waited, "the replacement waits on the ask's row").toBe(1);
    await expect(asking).rejects.toMatchObject({ key: "common.tryAgain", status: 409 });
    expect(await standsFor("Replaced")).toEqual({ asks: ["PENDING"], logged: ["pen.propose"], pen: PEN(65) });
  }, 30_000);
});
