/**
 * AN INTAKE ROW THAT LINKS AN ACCOUNT THAT EXISTS TAKES THAT ACCOUNT'S ROW BEFORE THE PUPIL'S PLACE, AS A JOINING OF TWO
 * ACCOUNTS DOES, AND DOES NOT TAKE IN AN ACCOUNT JOINED INTO ANOTHER (src/lib/intake.ts, src/lib/account-merge.ts). The
 * joining locks the two accounts' rows and then moves the other account's places; the row's transaction locks the
 * account's row first, and only then takes the pupil's old place up again, so the two wait on each other in one order,
 * never in a circle that the database ends by cancelling one of them. Read under that lock, an account that has been
 * joined into another fails the row, with nothing written, and the row says that the account changed while it was being
 * taken in; so does a row whose transaction runs past its time limit while it waits for the account's row.
 *
 * As the database's owner (tests/setup.ts). The first case is held by a real lock: a transaction of the case's own holds
 * the pupil's place until the case lets it go, well within each transaction's own time limit, Prisma's default of five
 * seconds. The second case joins the account into another through a stand-in for mayBringOver (src/lib/pen.ts), the
 * function answering as it would. The third holds the account's row for longer than that limit. A ZZ school
 * marked as a test fixture and checked by the operator, and ZZ-named @test.invalid accounts of this suite's own, removed
 * afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { hashPassword } from "@/lib/crypto";
import { mergeAccounts, type MergeRefusal } from "@/lib/account-merge";
import { admitPupils } from "@/lib/intake";
import type { IntakeRow } from "@/lib/csv";
import type { ActiveContext } from "@/lib/session";

const SEAM = vi.hoisted(() => ({ afterBringOver: null as null | (() => Promise<void>) }));
vi.mock("@/lib/pen", async (importOriginal) => {
  const original = (await importOriginal()) as typeof import("@/lib/pen");
  return {
    ...original,
    mayBringOver: async (...args: Parameters<typeof original.mayBringOver>) => {
      const answer = await original.mayBringOver(...args);
      const step = SEAM.afterBringOver;
      SEAM.afterBringOver = null;
      if (step) await step();
      return answer;
    },
  };
});

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Lock Order ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-lock-order-${who}-${STAMP}@test.invalid`;
const PASSWORD = `Zz-lock-order-${STAMP}-Heron`;
const NAME = `${PREFIX} Office`;
/** Each pair its own legal name, so that one pupil back on the roll is never taken for the other. */
const NAMES = { first: `${PREFIX} First`, second: `${PREFIX} Second`, third: `${PREFIX} Third` };
/** The time a product transaction may run in a run of the cases: Prisma's default. */
const LIMIT_MS = 5_000;
const BORN = "2013-03-13";
const PEN = `93${TAIL}`;
const CODE = { first: `STU-ZLF${TAIL.slice(-6)}`, second: `STU-ZLS${TAIL.slice(-6)}`, third: `STU-ZLT${TAIL.slice(-6)}` };
const ids: Record<string, string> = {};
const people: string[] = [];
let className = "";

const ctx = (userId: string, over: Partial<ActiveContext> = {}): ActiveContext =>
  ({
    sessionId: "test-session", membershipId: null, schoolId: null, role: null,
    user: { id: userId, name: NAME, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
    ...over,
  }) as ActiveContext;
const office = () => ctx(ids.office!, { schoolId: ids.school!, role: "ADMIN", membershipId: ids.officeSeat! });
const row = (tag: keyof typeof CODE, pen: string | null): IntakeRow =>
  ({ line: 2, name: NAMES[tag], birthdateKey: BORN, className, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: CODE[tag], pen, admissionDateKey: null }) as IntakeRow;

async function person(who: string, data: Record<string, unknown> = {}): Promise<string> {
  const id = (await db.user.create({ data: { name: NAME, email: MAIL(who), prefs: "{}", isTestFixture: true, ...data }, select: { id: true } })).id;
  people.push(id);
  return id;
}

/** A pupil who left the school, back by the code it gave them, and a second account of the same person, the same legal
 * name and date of birth and no PEN, into which the first is joined; the place's id comes back too. */
async function leaverAndSecond(tag: keyof typeof CODE, hash: string): Promise<{ pupil: string; place: string; kept: string }> {
  const pupil = await person(`${tag}-pupil`, { name: NAMES[tag], passwordHash: hash, birthdate: new Date(`${BORN}T00:00:00.000Z`) });
  const place = (await db.membership.create({ data: { userId: pupil, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE", studentCode: CODE[tag], leftAt: new Date("2026-04-30T00:00:00.000Z") }, select: { id: true } })).id;
  const kept = await person(`${tag}-kept`, { name: NAMES[tag], passwordHash: hash, birthdate: new Date(`${BORN}T00:00:00.000Z`) });
  return { pupil, place, kept };
}
const join = (tag: keyof typeof CODE, keptId: string) => mergeAccounts(ctx(keptId), { identifier: MAIL(`${tag}-pupil`), password: PASSWORD });

/** A transaction of the case's own holding a lock until the case lets it go, and its backend's pid. */
async function hold(lock: (tx: Prisma.TransactionClient) => Promise<unknown>): Promise<{ pid: number; release: () => Promise<void> }> {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  let held: (pid: number) => void = () => undefined;
  const holding = new Promise<number>((resolve) => (held = resolve));
  const done = db.$transaction(
    async (tx) => {
      const [me] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await lock(tx);
      held(Number(me!.pid));
      await released;
    },
    { maxWait: 10_000, timeout: 60_000 },
  );
  const pid = await holding;
  return { pid, release: async () => (release(), await done) };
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

let first: Awaited<ReturnType<typeof leaverAndSecond>>;
let second: Awaited<ReturnType<typeof leaverAndSecond>>;
let third: Awaited<ReturnType<typeof leaverAndSecond>>;

beforeAll(async () => {
  const hash = await hashPassword(PASSWORD);
  // A school the operator has checked, so that a row's first PEN goes onto the account.
  ids.school = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} School`, slug: `zz-lock-order-${STAMP}`, code: `ZLO${TAIL}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata", verifiedAt: new Date() }, select: { id: true } })).id;
  ids.office = await person("office");
  ids.officeSeat = (await db.membership.create({ data: { userId: ids.office, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  className = `${PREFIX} 6A`;
  await db.class.create({ data: { schoolId: ids.school, name: className, gradeLevel: "6", joinCode: `ZLO-${TAIL.slice(-6)}` } });
  first = await leaverAndSecond("first", hash);
  second = await leaverAndSecond("second", hash);
  third = await leaverAndSecond("third", hash);
});

afterAll(async () => {
  SEAM.afterBringOver = null;
  const schools = [ids.school].filter((id): id is string => Boolean(id));
  await db.rateLimit.deleteMany({ where: { OR: [{ bucket: { contains: `-${STAMP}@test.invalid` } }, ...people.map((id) => ({ bucket: `merge:${id}` })), ...schools.flatMap((s) => [{ bucket: `intake:links:${s}` }, { bucket: `intake:lists:${s}` }])] } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.authToken.deleteMany({ where: { userId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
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

describe("an intake row that links an account takes the account's row before the pupil's place, as a joining does, and does not take in an account joined into another", () => {
  it("a row with a first PEN waiting on the pupil's place, and a joining of that account waiting behind it: the row is taken in with its number, and the joining is refused by the PEN it finds", async () => {
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${first.place} FOR UPDATE`);
    let intake: ReturnType<typeof admitPupils> = Promise.resolve({ outcomes: [] } as never);
    let joining: Promise<unknown> = Promise.resolve();
    try {
      intake = admitPupils(office(), [row("first", PEN)]);
      intake.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(intake)), "the row waits on the pupil's place").toBe(1);
      joining = join("first", first.kept);
      joining.catch(() => undefined);
      expect(await waitBehind(lock.pid, 2, watch(joining)), "the joining waits behind them").toBe(2);
    } finally {
      await lock.release();
    }
    const joined = await joining.then(
      (answer) => answer as { ok: boolean; errorKey?: string; parts?: MergeRefusal["parts"] },
      () => null,
    );
    const admitted = await intake;
    // Each ends as the rule has it, and neither is cancelled by the database: a joining so cancelled would be null here,
    // a row so cancelled "failed".
    expect({ row: admitted.outcomes[0]?.status, joining: joined === null ? null : joined.ok ? "joined" : joined.errorKey }, "the row and the joining, each as it ended").toEqual({
      row: "admitted",
      joining: "refusal.mergeFactsDiffer",
    });
    expect((joined?.parts ?? []).map((part) => part.key)).toContain("refusal.mergePenOnOther");
    expect(await db.user.findUniqueOrThrow({ where: { id: first.pupil }, select: { penNumber: true, mergedIntoUserId: true } })).toEqual({ penNumber: PEN, mergedIntoUserId: null });
  }, 30_000);

  it("a row with no PEN to write, whose account has been joined into another, is not taken in and says that the account changed while the row was being taken in, and the account joined away has no place at the school", async () => {
    let joined: unknown = null;
    SEAM.afterBringOver = async () => {
      joined = await join("second", second.kept);
    };
    const res = await admitPupils(office(), [row("second", null)]);
    expect({ status: res.outcomes[0]?.status, reasonKey: res.outcomes[0]?.reasonKey }).toEqual({ status: "failed", reasonKey: "intake.accountChangedMeanwhile" });
    expect(joined, "the joining went through").toMatchObject({ ok: true });
    expect(await db.membership.count({ where: { userId: second.pupil, schoolId: ids.school! } }), "places of the account joined away at the school").toBe(0);
  });

  it("a row whose transaction runs past its time limit while it waits for the account's row is not taken in and says the same, and the pupil's place stays as it was", async () => {
    // The account's row is held, as a decision on a change of PEN holds it, for longer than the row's transaction may run.
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${third.pupil} FOR UPDATE`);
    let intake: ReturnType<typeof admitPupils> = Promise.resolve({ outcomes: [] } as never);
    let waited = 0;
    try {
      intake = admitPupils(office(), [row("third", null)]);
      intake.catch(() => undefined);
      waited = await waitBehind(lock.pid, 1, watch(intake));
      await new Promise((resolve) => setTimeout(resolve, LIMIT_MS + 700));
    } finally {
      await lock.release();
    }
    expect(waited, "the row waits on the account's row").toBe(1);
    const res = await intake;
    expect({ status: res.outcomes[0]?.status, reasonKey: res.outcomes[0]?.reasonKey }).toEqual({ status: "failed", reasonKey: "intake.accountChangedMeanwhile" });
    const place = await db.membership.findUniqueOrThrow({ where: { id: third.place }, select: { leftAt: true, studentCode: true } });
    expect({ left: place.leftAt !== null, code: place.studentCode }, "the pupil's place, as it was").toEqual({ left: true, code: CODE.third });
  }, 30_000);
});
