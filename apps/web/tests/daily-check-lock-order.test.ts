/**
 * THE DAILY CHECK OF THE MARK STORED ON AN ACCOUNT WRITES ONE ACCOUNT AT A TIME, IN THE ORDER OF THE ACCOUNTS' IDS
 * (src/lib/birthdate.ts refreshMinority). For the accounts with a date of birth, each direction of the check reads the
 * accounts it is to write, taking no row, and then writes each by a statement of its own, in the order of the accounts'
 * ids, the statement asking the direction's condition again. The check so holds one account's row at a time, and none
 * while it waits for another; and an account whose date of birth was written while the check waited on its row is left
 * as that write has it.
 *
 * As the database's owner (tests/setup.ts), on whose connection the daily job runs. Each wait is held by a real lock: a
 * transaction of the case's own holds one account's row until the case lets it go, by the lock a joining of two
 * accounts takes on it (FOR NO KEY UPDATE), and the check waits behind it. While the check still waits, the case reads
 * the accounts' marks as another session reads them; and before the holder lets go it takes for itself the other
 * accounts' rows the case names, skipping a row that is locked (FOR NO KEY UPDATE SKIP LOCKED), so that the case reads
 * which rows were free. The check ends only once the holder has let go, and no case passes by timing. The check is
 * asked with this suite's accounts as its scope, named out of their order. ZZ-named @test.invalid accounts of this
 * suite's own, marked as test fixtures, each with a date of birth and no place at any school, removed afterwards by
 * their ids.
 */
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { refreshMinority } from "@/lib/birthdate";

const db = new PrismaClient();
const STAMP = Date.now();
const PREFIX = `ZZ Daily Order ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-daily-order-${who}-${STAMP}@test.invalid`;
const people: string[] = [];
let made = 0;

/** A date of birth that many years before today, at UTC midnight as a date of birth is stored. */
function born(years: number): Date {
  const today = new Date();
  return new Date(Date.UTC(today.getUTCFullYear() - years, today.getUTCMonth(), today.getUTCDate()));
}

/** A dated account of this suite's own, with the mark as given and no place at any school. */
async function account(tag: string, isMinor: boolean, birthdate: Date): Promise<string> {
  made += 1;
  const id = (await db.user.create({ data: { name: `${PREFIX} ${tag}${made}`, email: MAIL(`${tag.toLowerCase()}${made}`), prefs: "{}", isTestFixture: true, birthdate, isMinor }, select: { id: true } })).id;
  people.push(id);
  return id;
}
/** Three such accounts, in the order of their ids' bytes. */
async function three(tag: string, isMinor: boolean, birthdate: Date): Promise<[string, string, string]> {
  const ids = [await account(tag, isMinor, birthdate), await account(tag, isMinor, birthdate), await account(tag, isMinor, birthdate)];
  ids.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  return [ids[0]!, ids[1]!, ids[2]!];
}
/** The marks of the accounts named, as a session other than the check's reads them now. */
async function marks(of: Record<string, string | undefined>): Promise<Record<string, boolean | undefined>> {
  const named = Object.entries(of).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  const rows = await db.user.findMany({ where: { id: { in: named.map(([, id]) => id) } }, select: { id: true, isMinor: true } });
  return Object.fromEntries(named.map(([name, id]) => [name, rows.find((row) => row.id === id)?.isMinor]));
}

type Write = (tx: Prisma.TransactionClient) => Promise<unknown>;
/** One account's row locked in a transaction, and how many rows that was: one, or none where the lock skips a row that is locked. */
const take = async (tx: Prisma.TransactionClient, id: string, how: "FOR NO KEY UPDATE" | "FOR NO KEY UPDATE SKIP LOCKED") =>
  (await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "User" WHERE id = $1 ${how}`, id)).length;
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

type Rows = { before?: string; held: string; after?: string };
type Answer = { adults: number; minors: number };
/**
 * The daily check, asked for `scope` while a transaction of the case's own holds `rows.held`'s row: how many sessions waited
 * behind the holder; the marks of the accounts named, as another session read them while the check still waited; which of
 * the other accounts' rows the holder took for itself before it let go, a row that the waiting check holds being locked and
 * not taken; and how the check ended once the holder had let go, its answer or the error that ended it. What `first` writes
 * is written by the holder, under its lock, just before it lets go.
 */
async function whileHeld(rows: Rows, scope: string[], first?: Write): Promise<{ waited: number; seen: Record<string, boolean | undefined>; free: Record<string, boolean>; ended: Answer | string }> {
  const lock = await hold((tx) => take(tx, rows.held, "FOR NO KEY UPDATE"));
  const others = Object.entries({ before: rows.before, after: rows.after }).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  const free: Record<string, boolean> = {};
  let seen: Record<string, boolean | undefined> = {};
  let work: Promise<Answer | string> = Promise.resolve("not begun");
  let waited = 0;
  try {
    work = refreshMinority(new Date(), { userIds: scope }).catch((error: unknown) => `ended by an error: ${error instanceof Error ? error.message : String(error)}`);
    waited = await waitBehind(lock.pid, 1, watch(work));
    seen = await marks({ before: rows.before, held: rows.held, after: rows.after });
  } finally {
    // Whatever happened above, the holder lets go and the check ends before the case leaves, so that none of it writes afterwards.
    await lock
      .release(async (tx) => {
        for (const [name, id] of others) free[name] = (await take(tx, id, "FOR NO KEY UPDATE SKIP LOCKED")) === 1;
        if (first) await first(tx);
      })
      .finally(() => work);
  }
  return { waited, seen, free, ended: await work };
}

afterAll(async () => {
  // This suite's own accounts alone, by their ids: they hold no place, and the daily check writes no row of the log.
  if (people.length > 0) await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("the daily check of the mark stored on an account writes one account at a time, in the order of the accounts' ids", () => {
  it("while another holds the row of one account the check is to mark adult, the check waits on it: the account before it is written and its row free, the account after it not yet written", async () => {
    const [before, held, after] = await three("Grown", true, born(20));
    // A fourth such account outside the scope, which the check must leave as it is.
    const outside = await account("Outside", true, born(20));
    const out = await whileHeld({ before, held, after }, [after, before, held]);
    expect(out.seen, "the marks as another session read them while the check waited").toEqual({ before: false, held: true, after: true });
    expect(out.waited, "the sessions waiting behind the holder").toBe(1);
    expect(out.free, "the rows the holder took while the check waited").toEqual({ before: true, after: true });
    expect(out.ended, "the check's answer once the holder had let go").toEqual({ adults: 3, minors: 0 });
    expect(await marks({ before, held, after }), "the three accounts' marks afterwards").toEqual({ before: false, held: false, after: false });
    expect(await marks({ outside }), "the account outside the scope").toEqual({ outside: true });
  });

  it("while another holds the row of one account the check is to mark under eighteen, the check waits on it: the account before it is written and its row free, the account after it not yet written", async () => {
    const [before, held, after] = await three("Young", false, born(10));
    const out = await whileHeld({ before, held, after }, [held, after, before]);
    expect(out.seen, "the marks as another session read them while the check waited").toEqual({ before: true, held: false, after: false });
    expect(out.waited, "the sessions waiting behind the holder").toBe(1);
    expect(out.free, "the rows the holder took while the check waited").toEqual({ before: true, after: true });
    expect(out.ended, "the check's answer once the holder had let go").toEqual({ adults: 0, minors: 3 });
    expect(await marks({ before, held, after }), "the three accounts' marks afterwards").toEqual({ before: true, held: true, after: true });
  });

  it("an account whose date of birth was written while the check waited on its row is left as that write has it", async () => {
    const held = await account("Corrected", true, born(20));
    // Under its lock the holder writes a date of birth that makes the account under eighteen, which its mark already says.
    const out = await whileHeld({ held }, [held], (tx) => tx.user.update({ where: { id: held }, data: { birthdate: born(10) } }));
    expect(out.waited, "the sessions waiting behind the holder").toBe(1);
    expect(out.ended, "the check's answer once the holder had let go").toEqual({ adults: 0, minors: 0 });
    expect(await marks({ held }), "the account's mark afterwards").toEqual({ held: true });
  });
});
