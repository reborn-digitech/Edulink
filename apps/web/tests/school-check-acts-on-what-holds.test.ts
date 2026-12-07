/**
 * THE CHECK'S WRITE AND ITS MOVE ACT ON WHAT STILL HOLDS (decision 0013; src/lib/superuser.ts setSchoolVerified and
 * moveKeptPens). The mark is written only on a school that has not been removed, on that condition in the write itself;
 * the move of the numbers a school kept on its own records reads the mark again before anything else and moves nothing
 * where it is no longer set; and each pupil's place is read again just before that pupil's number is written, so that a
 * pupil who has left the roll since the records were read is kept back as left.
 *
 * As the database's owner (tests/setup.ts). Each case holds its moment by a real lock: a transaction of the case's own holds
 * a row until the case lets it go, the check waits behind it, and the case changes what the check has read already, in the
 * holding transaction or through the suite's own connection while the check waits, before it lets go. Each wait is short
 * beside the limits of the statements that wait on an ordinary run, and no case passes by timing. ZZ schools marked as test
 * fixtures and not checked, a ZZ operator and ZZ pupils of this suite's own, each pupil with a PEN on the school's record
 * and none on the account, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { setSchoolVerified } from "@/lib/superuser";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Check Holds ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-check-holds-${who}-${STAMP}@test.invalid`;
/** An eleven-digit number of this run's own, in the form of a PEN. */
const PEN = (n: number) => `${TAIL}${String(n).padStart(2, "0")}`;
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];

const operator = (): ActiveContext =>
  ({
    sessionId: "test-session", membershipId: null, schoolId: null, role: null,
    user: { id: ids.operator!, name: `${PREFIX} Operator`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: true, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  }) as ActiveContext;

/** A school of the suite's own that the operator has not checked. */
async function school(tag: string): Promise<string> {
  const id = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} ${tag}`, slug: `zz-check-holds-${tag.toLowerCase()}-${STAMP}`, code: `ZCH${TAIL.slice(-6)}${tag}`, contactEmail: MAIL(`school-${tag.toLowerCase()}`), timezone: "Asia/Kolkata" }, select: { id: true } })).id;
  schools.push(id);
  ids[tag] = id;
  return id;
}
/** A pupil on that school's roll whose PEN stands on the school's record and not on the account. */
async function pupil(tag: string, schoolTag: string, n: number): Promise<{ userId: string; place: string; name: string; code: string }> {
  const name = `${PREFIX} ${tag}`;
  const userId = (await db.user.create({ data: { name, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true }, select: { id: true } })).id;
  people.push(userId);
  const code = `STU-ZCH${n}${TAIL.slice(-5)}`;
  const place = (await db.membership.create({ data: { userId, schoolId: ids[schoolTag]!, role: "STUDENT", status: "ACTIVE", studentCode: code }, select: { id: true } })).id;
  await db.pupilRecord.create({ data: { schoolId: ids[schoolTag]!, studentMembershipId: place, penNumber: PEN(n) } });
  ids[tag] = userId;
  seat[tag] = place;
  return { userId, place, name, code };
}
const accountPen = (userId: string) => db.user.findUniqueOrThrow({ where: { id: userId }, select: { penNumber: true } }).then((u) => u.penNumber);
const mark = (schoolId: string) => db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { verifiedAt: true } }).then((s) => s.verifiedAt !== null);
const rows = (action: string, targetId: string) => db.auditLog.count({ where: { action, targetId } });

type Write = (tx: Prisma.TransactionClient) => Promise<unknown>;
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
function watch(p: Promise<unknown>): () => boolean {
  let settled = false;
  p.then(() => (settled = true), () => (settled = true));
  return () => settled;
}

/**
 * The check of `schoolId`, begun while a transaction of the case's own holds what `lock` takes: how many sessions waited
 * behind the holder, what `meanwhile` read or wrote through the suite's own connection while the check waited, and the
 * check's answer once the holder, having done `first` in its own transaction, had let go.
 */
async function checkWhileHeld<M>(schoolId: string, lock: Write, steps: { meanwhile?: () => Promise<M>; first?: Write }) {
  const held = await hold(lock);
  let work: Promise<Awaited<ReturnType<typeof setSchoolVerified>> | string> = Promise.resolve("not begun");
  let waited = 0;
  let seen: M | undefined;
  try {
    work = setSchoolVerified(operator(), schoolId, true).catch((error: unknown) => `ended by an error: ${error instanceof Error ? error.message : String(error)}`);
    waited = await waitBehind(held.pid, 1, watch(work));
    if (steps.meanwhile) seen = await steps.meanwhile();
  } finally {
    // Whatever happened above, the holder lets go and the check ends before the case leaves, so that none of it writes afterwards.
    await held.release(steps.first).finally(() => work);
  }
  return { waited, seen, answer: await work };
}

beforeAll(async () => {
  ids.operator = (await db.user.create({ data: { name: `${PREFIX} Operator`, email: MAIL("operator"), prefs: "{}", isTestFixture: true, isSuperuser: true }, select: { id: true } })).id;
  people.push(ids.operator);
});

afterAll(async () => {
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { schoolId: { in: schools } }, { targetId: { in: [...schools, ...Object.values(seat)] } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.operatorAccess.deleteMany({ where: { OR: [{ userId: { in: people } }, { schoolId: { in: schools } }] } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("the check's write and its move act on what still holds", () => {
  it("a school removed before the mark is written is given no mark, the check is refused, and none of its numbers moves", async () => {
    const at = await school("R");
    const one = await pupil("Removed", "R", 81);
    // The mark's write waits on the school's row; the row is given its removal while it waits.
    const seen = await checkWhileHeld(at, (tx) => tx.$queryRaw`SELECT id FROM "School" WHERE id = ${at} FOR NO KEY UPDATE`, { first: (tx) => tx.school.update({ where: { id: at }, data: { removedAt: new Date() } }) });
    expect(seen.waited, "sessions waiting behind the holder of the school's row").toBe(1);
    expect(seen.answer).toEqual({ ok: false, errorKey: "root.schoolWasRemoved" });
    expect({ marked: await mark(at), pen: await accountPen(one.userId), checkRows: await rows("superuser.school.verify", at), moveRows: await rows("pen.movedAtCheck", one.place) }).toEqual({ marked: false, pen: null, checkRows: 0, moveRows: 0 });
  }, 30_000);

  it("a mark withdrawn before the move reads moves no number", async () => {
    const at = await school("W");
    const one = await pupil("Withdrawn", "W", 82);
    // The check writes the mark and then waits to record the operator's visit, which names the operator's account; the
    // mark is withdrawn through the suite's own connection while it waits.
    const seen = await checkWhileHeld(at, (tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${ids.operator!} FOR UPDATE`, {
      meanwhile: async () => {
        const markedBefore = await mark(at);
        await db.school.update({ where: { id: at }, data: { verifiedAt: null } });
        return markedBefore;
      },
    });
    expect(seen.waited, "sessions waiting behind the holder of the operator's row").toBe(1);
    expect(seen.seen, "the mark, written before the check waited").toBe(true);
    expect(seen.answer).toEqual({ ok: true, moved: 0, leftOut: [] });
    expect({ marked: await mark(at), pen: await accountPen(one.userId), moveRows: await rows("pen.movedAtCheck", one.place) }).toEqual({ marked: false, pen: null, moveRows: 0 });
  }, 30_000);

  it("a pupil who has left the roll before their number is written is not given it, and is kept back as left", async () => {
    const at = await school("L");
    // By name the first pupil's number is written first; the second leaves while that write waits.
    const first = await pupil("LeavingA", "L", 83);
    const second = await pupil("LeavingB", "L", 84);
    const seen = await checkWhileHeld(at, (tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${first.userId} FOR NO KEY UPDATE`, {
      meanwhile: () => db.membership.update({ where: { id: second.place }, data: { leftAt: new Date() } }),
    });
    expect(seen.waited, "sessions waiting behind the holder of the first pupil's row").toBe(1);
    expect(seen.answer).toEqual({ ok: true, moved: 1, leftOut: [{ membershipId: second.place, name: second.name, studentCode: second.code, left: true, reason: "LEFT" }] });
    expect({ first: await accountPen(first.userId), second: await accountPen(second.userId), moveRows: await rows("pen.movedAtCheck", second.place) }).toEqual({ first: PEN(83), second: null, moveRows: 0 });
  }, 30_000);

  it("a pupil whose place is no longer on the roll before their number is written, though it has not been left, is not given it, and is kept back as not on the roll", async () => {
    const at = await school("P");
    // By name the first pupil's number is written first; the second's place is taken off the roll, with no leaving, while that write waits.
    const first = await pupil("WaitingA", "P", 85);
    const second = await pupil("WaitingB", "P", 86);
    const seen = await checkWhileHeld(at, (tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${first.userId} FOR NO KEY UPDATE`, {
      meanwhile: () => db.membership.update({ where: { id: second.place }, data: { status: "PENDING" } }),
    });
    expect(seen.waited, "sessions waiting behind the holder of the first pupil's row").toBe(1);
    expect(seen.answer).toEqual({ ok: true, moved: 1, leftOut: [{ membershipId: second.place, name: second.name, studentCode: second.code, left: false, reason: "NOT_ON_ROLL" }] });
    expect({ first: await accountPen(first.userId), second: await accountPen(second.userId) }).toEqual({ first: PEN(85), second: null });
  }, 30_000);
});
