/**
 * A REQUEST TO JOIN THAT IS STILL WAITING FOLLOWS A JOINING OF TWO ACCOUNTS (src/lib/account-merge.ts mergeAccounts and
 * carryWaitingRequests; src/lib/join-requests.ts decideJoin and admit), AS THE APPLICATION ROLE. Once a joining is made,
 * the other account's waiting requests are carried to the account kept, each in the school it asks, where the other
 * account need hold no place; where the account kept waits for the same school and class, its own request stands and the
 * other's is removed, unless its own is past its thirty days and the other's is not; a request already decided, or marked
 * as expired, stays where it is; and the joining's own log rows and counts are as they were. An approval that finds its
 * request's account joined into another admits nobody: the request passes, waiting again, to the account the person now
 * signs in with, the decider is asked to try again, and a second approval of the same request is judged on that account.
 *
 * Most suites connect as the OWNER (tests/setup.ts), which reads and writes every school's rows whatever is bound. Here
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts), so a request is
 * written only where the work is bound to its school, and read only there or where the work is bound to its account.
 * Each piece of work runs under the binding its request would have: the person's own, with no school, for a joining, as
 * for a person whose session names no school; the office's school for a decision; and the session's own, from its
 * cookie, at the door and in the page's action. Set-up, clean-up and every read-back go through a second, owner client.
 * Skipped where the configuration has one role.
 *
 * Where a case has work wait, the wait is held by a real lock: a transaction of the case's own, as the owner, holds a
 * row until the case lets it go, and may write in it first. Each wait is short beside the product transactions' own time
 * limit, Prisma's default of five seconds, on an ordinary run; a run slow enough to pass that limit fails the case, and
 * no case passes by timing. Two ZZ schools marked as test fixtures and ZZ-named @test.invalid accounts of this suite's
 * own, removed afterwards; one of them, the bystander, asks both schools and is no part of any joining or decision.
 */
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

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { PrismaClient, type Prisma } from "@prisma/client";
import { __resetCookies } from "../tests/stubs/next-headers";
import { hashPassword } from "@/lib/crypto";
import { db } from "@/lib/db";
import { mergeAccounts } from "@/lib/account-merge";
import { decideJoin, requestToJoin } from "@/lib/join-requests";
import { createSession, type ActiveContext } from "@/lib/session";
import { forTenant } from "@/lib/tenant-context";
import { POST as decidePost } from "@/app/api/v1/shared/joins/[requestId]/decide/route";
import { decideJoinRequest } from "@/app/(app)/joins/actions";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Join Follows ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-join-follows-${who}-${STAMP}@test.invalid`;
const PASSWORD = `Zz-join-follows-${STAMP}-Ibis`;
const BORN = "2012-02-12";
const TRY_AGAIN = "Something went wrong. Please try again.";
type At = "one" | "two";
const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
/** Each account's name in this suite, by its id: what a case's expectations print in place of an id. */
const names = new Map<string, string>();
let hash = "";
/** The bystander's three requests, which no joining and no decision of this suite may touch. */
let bystanding: string[] = [];

const ctx = (userId: string, over: Partial<ActiveContext> = {}): ActiveContext =>
  ({
    sessionId: "test-session", membershipId: null, schoolId: null, role: null,
    user: { id: userId, name: `${PREFIX} Office`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
    ...over,
  }) as ActiveContext;
const office = (at: At) => ctx(ids.office!, { schoolId: ids[at]!, role: "ADMIN", membershipId: ids[`officeSeat-${at}`]! });
/** The work as a signed-in person's request runs it: bound to that person, and to no school. */
const asPerson = <T>(userId: string, work: () => Promise<T>) => forTenant({ schoolIds: [], userId, joinCode: null, isSuperuser: false }, work);
/** The work as the office's request runs it: bound to its school, and to the office's account. */
const asOffice = <T>(at: At, work: () => Promise<T>) => forTenant({ schoolIds: [ids[at]!], userId: ids.office!, joinCode: null, isSuperuser: false }, work);
const approve = (requestId: string, at: At = "one") => asOffice(at, () => decideJoin(office(at), requestId, "APPROVE"));

async function school(tag: At): Promise<string> {
  const id = (await owner.school.create({ data: { isTestFixture: true, name: `${PREFIX} School ${tag}`, slug: `zz-join-follows-${tag}-${STAMP}`, code: `ZJF${tag.slice(0, 1).toUpperCase()}${TAIL}`, contactEmail: MAIL(`school-${tag}`), timezone: "Asia/Kolkata", verifiedAt: new Date() }, select: { id: true } })).id;
  schools.push(id);
  return id;
}
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, passwordHash: hash, birthdate: new Date(`${BORN}T00:00:00.000Z`), ...data }, select: { id: true } })).id;
  people.push(id);
  names.set(id, tag);
  return id;
}
/**
 * Two accounts of one person, of one legal name and one date of birth: the other, which a joining closes, and the one
 * kept; and their joining, the kept account signed in and the other proved by its password.
 */
async function pair(tag: string) {
  const other = await person(`${tag}Other`, { name: `${PREFIX} ${tag}` });
  const kept = await person(`${tag}Kept`, { name: `${PREFIX} ${tag}` });
  const join = () => asPerson(kept, () => mergeAccounts(ctx(kept), { identifier: MAIL(`${tag.toLowerCase()}other`), password: PASSWORD }));
  return { other, kept, join };
}
/** Two accounts as a joining leaves them, written by the owner: the other closed and marked as joined into the one kept. */
async function joined(tag: string): Promise<{ other: string; kept: string }> {
  const other = await person(`${tag}Other`);
  const kept = await person(`${tag}Kept`);
  await joinedAway(other, kept);
  return { other, kept };
}
const joinedAway = (id: string, into: string) => owner.user.update({ where: { id }, data: { mergedIntoUserId: into, mergedAt: new Date(), disabledAt: new Date() }, select: { id: true } });
const daysBack = (days: number) => new Date(Date.now() - days * 86_400_000);
/** A request to join, by a school's own code or by a class's: at the first school and waiting, unless said otherwise. */
const ask = async (userId: string, how: { at?: At; classId?: string; data?: Record<string, unknown> } = {}) =>
  (await owner.joinRequest.create({ data: { schoolId: ids[how.at ?? "one"]!, userId, classId: how.classId ?? null, via: how.classId ? "CLASS" : "SCHOOL", ...how.data }, select: { id: true } })).id;
/** A request as it stands: its status and the account it is on, by that account's name in this suite; "gone" where it is no more. */
async function standing(id: string): Promise<string> {
  const row = await owner.joinRequest.findUnique({ where: { id }, select: { status: true, userId: true } });
  return row ? `${row.status} on ${names.get(row.userId) ?? "an account not of this suite"}` : "gone";
}
const allStanding = (requests: string[]) => Promise.all(requests.map(standing));
/** The places these accounts hold at a school, each as "<account>: <role> <status>". */
async function places(accounts: string[], at: At = "one"): Promise<string[]> {
  const rows = await owner.membership.findMany({ where: { userId: { in: accounts }, schoolId: ids[at]! }, select: { userId: true, role: true, status: true } });
  return rows.map((row) => `${names.get(row.userId)}: ${row.role} ${row.status}`).sort();
}
const admissionsLogged = (accounts: string[]) => owner.auditLog.count({ where: { action: "student.join", actorUserId: { in: accounts } } });
const BYSTANDER_UNTOUCHED = ["PENDING on Bystander", "PENDING on Bystander", "PENDING on Bystander"];

type Write = (tx: Prisma.TransactionClient) => Promise<unknown>;
/** A transaction of the case's own, as the owner, holding a lock until the case lets it go, writing first what `release` is given; its pid. */
async function hold(lock: Write): Promise<{ pid: number; release: (first?: Write) => Promise<void> }> {
  let release: (first?: Write) => void = () => undefined;
  const released = new Promise<Write | undefined>((resolve) => (release = resolve));
  let held: (pid: number) => void = () => undefined;
  const holding = new Promise<number>((resolve) => (held = resolve));
  const done = owner.$transaction(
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
    const [found] = await owner.$queryRaw<{ n: bigint }[]>`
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
  let over = false;
  p.then(() => (over = true), () => (over = true));
  return () => over;
}
/** How a piece of work ended, or "still waiting" where it has not ended within three seconds. */
const endedWithin = (p: Promise<unknown>) =>
  Promise.race([p.then(() => "ended", (error: unknown) => `refused: ${error instanceof Error ? error.message : "an error"}`), new Promise<string>((resolve) => setTimeout(() => resolve("still waiting"), 3000))]);

beforeAll(async () => {
  if (!ENV.appUser) return;
  hash = await hashPassword(PASSWORD);
  ids.one = await school("one");
  ids.two = await school("two");
  ids.office = await person("Office");
  for (const at of ["one", "two"] as const) ids[`officeSeat-${at}`] = (await owner.membership.create({ data: { userId: ids.office!, schoolId: ids[at]!, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  ids.classA = (await owner.class.create({ data: { schoolId: ids.one!, name: `${PREFIX} 7A`, gradeLevel: "7", joinCode: `ZJFA-${TAIL.slice(-6)}` }, select: { id: true } })).id;
  ids.classB = (await owner.class.create({ data: { schoolId: ids.one!, name: `${PREFIX} 7B`, gradeLevel: "7", joinCode: `ZJFB-${TAIL.slice(-6)}` }, select: { id: true } })).id;
  ids.bystander = await person("Bystander");
  bystanding = [await ask(ids.bystander!), await ask(ids.bystander!, { classId: ids.classA }), await ask(ids.bystander!, { at: "two" })];
});

afterAll(async () => {
  __resetCookies();
  if (schools.length > 0) {
    await owner.rateLimit.deleteMany({ where: { OR: [{ bucket: { contains: `-${STAMP}@test.invalid` } }, ...people.map((id) => ({ bucket: `merge:${id}` }))] } });
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: people } } });
    await owner.authToken.deleteMany({ where: { userId: { in: people } } });
    await owner.session.deleteMany({ where: { userId: { in: people } } });
    await owner.joinRequest.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    await owner.enrollment.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.class.deleteMany({ where: { schoolId: { in: schools } } });
    await owner.membership.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { userId: { in: people } }] } });
    await owner.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (people.length > 0) {
    await owner.user.updateMany({ where: { id: { in: people } }, data: { mergedIntoUserId: null } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
  }
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("a request to join that is still waiting follows a joining of two accounts, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("a joining carries the other account's waiting request to the account kept, in a school where the other account holds no place; asked again it is the same request, and its approval puts the account kept on the roll", async () => {
    const { other, kept, join } = await pair("Carried");
    await owner.membership.create({ data: { userId: other, schoolId: ids.one!, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZJFC${TAIL.slice(-5)}`, leftAt: new Date("2026-04-30T00:00:00.000Z") }, select: { id: true } });
    const asked = await ask(other, { at: "two" });
    expect(await join(), "the joining").toMatchObject({ ok: true });
    expect(await standing(asked), "the request after the joining").toBe("PENDING on CarriedKept");
    expect(await asPerson(kept, () => requestToJoin(kept, { kind: "school", schoolId: ids.two! })), "the account kept asking the same school again").toEqual({ requestId: asked, schoolId: ids.two, alreadyWaiting: true });
    await approve(asked, "two");
    expect(await standing(asked), "the request after its approval").toBe("APPROVED on CarriedKept");
    expect(await places([other, kept], "two"), "places at the school asked").toEqual(["CarriedKept: STUDENT ACTIVE"]);
    expect([await admissionsLogged([kept]), await admissionsLogged([other])], "admissions logged for the account kept, and for the other").toEqual([1, 0]);
  }, 30_000);

  it("a joining's log rows are written at the schools they were written at before, and its counts are as they were, where the other account also has a request waiting (a guard)", async () => {
    const { other, kept, join } = await pair("Logged");
    await owner.membership.create({ data: { userId: other, schoolId: ids.one!, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZJFL${TAIL.slice(-5)}`, leftAt: new Date("2026-04-30T00:00:00.000Z") }, select: { id: true } });
    await ask(other, { at: "two" });
    expect(await join(), "the joining and its counts").toEqual({ ok: true, counts: { schools: 1, certificates: 0, children: 0, posts: 0 } });
    const rows = await owner.auditLog.findMany({ where: { action: "account.merge", actorUserId: kept }, select: { schoolId: true } });
    const at = (schoolId: string | null) => (schoolId === null ? "no school" : schoolId === ids.one ? "the school of the place" : schoolId === ids.two ? "the school asked" : "another school");
    expect(rows.map((row) => at(row.schoolId)).sort(), "the joining's rows, by the school each is written at").toEqual(["no school", "the school of the place"]);
  }, 30_000);

  it("where the account kept waits for the same school and class, its own request stands and the other account's is removed: for a class's request, and for a school's with no class; another person's requests for the same are untouched", async () => {
    const { other, kept, join } = await pair("Twice");
    const theirs = [await ask(other, { classId: ids.classA }), await ask(other, { at: "two" })];
    const own = [await ask(kept, { classId: ids.classA }), await ask(kept, { at: "two" })];
    expect(await join(), "the joining").toMatchObject({ ok: true });
    expect(await allStanding(theirs), "the other account's two requests").toEqual(["gone", "gone"]);
    expect(await allStanding(own), "the kept account's own two").toEqual(["PENDING on TwiceKept", "PENDING on TwiceKept"]);
    expect(await allStanding(bystanding), "the bystander's three requests").toEqual(BYSTANDER_UNTOUCHED);
  }, 30_000);

  it("a request for another class of the same school, or for the school with no class, is no request for the same: both are carried, and the kept account's own stands", async () => {
    const { other, kept, join } = await pair("Apart");
    const own = await ask(kept, { classId: ids.classA });
    const theirs = [await ask(other, { classId: ids.classB }), await ask(other)];
    expect(await join(), "the joining").toMatchObject({ ok: true });
    expect(await allStanding([...theirs, own])).toEqual(["PENDING on ApartKept", "PENDING on ApartKept", "PENDING on ApartKept"]);
  }, 30_000);

  it("a request already decided, or marked as expired, stays on the account it was made on (a guard)", async () => {
    const { other, join } = await pair("Decided");
    // One request still waiting, so that the carry is bound to the school the others are filed in.
    await ask(other);
    const at = new Date();
    const decided = [await ask(other, { classId: ids.classA, data: { status: "DECLINED", decidedAt: at } }), await ask(other, { classId: ids.classB, data: { status: "EXPIRED", decidedAt: at } }), await ask(other, { classId: ids.classA, data: { status: "APPROVED", decidedAt: at } })];
    expect(await join(), "the joining").toMatchObject({ ok: true });
    expect(await allStanding(decided)).toEqual(["DECLINED on DecidedOther", "EXPIRED on DecidedOther", "APPROVED on DecidedOther"]);
  }, 30_000);

  it("where the kept account's own request for the same school and class is past its thirty days and the other account's is not, its own stops waiting and the other's is carried; where both are past them, its own stands and the other's is removed", async () => {
    const stale = await pair("Stale");
    const staleOwn = await ask(stale.kept, { classId: ids.classA, data: { createdAt: daysBack(31) } });
    const fresh = await ask(stale.other, { classId: ids.classA });
    const both = await pair("BothStale");
    const bothOwn = await ask(both.kept, { classId: ids.classA, data: { createdAt: daysBack(32) } });
    const bothTheirs = await ask(both.other, { classId: ids.classA, data: { createdAt: daysBack(31) } });
    expect(await stale.join(), "the first joining").toMatchObject({ ok: true });
    expect(await both.join(), "the second joining").toMatchObject({ ok: true });
    expect(await allStanding([staleOwn, fresh]), "its own past its days, the other's not").toEqual(["EXPIRED on StaleKept", "PENDING on StaleKept"]);
    expect((await owner.joinRequest.findUniqueOrThrow({ where: { id: staleOwn }, select: { decidedAt: true } })).decidedAt, "when its own stopped waiting").toBeInstanceOf(Date);
    expect(await allStanding([bothOwn, bothTheirs]), "both past their days").toEqual(["PENDING on BothStaleKept", "gone"]);
  }, 30_000);

  it("a request that a decision takes while the carry is at work is left to that decision, neither removed nor carried", async () => {
    const { other, kept, join } = await pair("Taken");
    const theirs = await ask(other);
    const own = await ask(kept);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "JoinRequest" WHERE id = ${theirs} FOR UPDATE`);
    let joining: Promise<unknown> = Promise.resolve();
    let released = false;
    try {
      joining = join();
      joining.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(joining)), "the carry waits on the request").toBe(1);
      // What a decision leaves on the request when it takes it, written while the carry waits.
      await lock.release((tx) => tx.joinRequest.update({ where: { id: theirs }, data: { status: "APPROVED", decidedAt: new Date() }, select: { id: true } }));
      released = true;
    } finally {
      if (!released) await lock.release().finally(() => settled(joining));
      else await settled(joining);
    }
    expect(await joining, "the joining").toMatchObject({ ok: true });
    expect(await allStanding([theirs, own])).toEqual(["APPROVED on TakenOther", "PENDING on TakenKept"]);
  }, 30_000);

  it("an approval that meets a joining of its request's account admits nobody: the request waits again on the account kept, and a second approval of it puts that account on the roll", async () => {
    const { other, kept, join } = await pair("Raced");
    const asked = await ask(other);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${other} FOR NO KEY UPDATE`);
    let joining: Promise<unknown> = Promise.resolve();
    let approval: Promise<unknown> = Promise.resolve();
    try {
      joining = join();
      joining.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(joining)), "the joining waits on the other account's row").toBe(1);
      // The approval takes the request, and then waits for the account's row behind the joining.
      approval = approve(asked);
      approval.catch(() => undefined);
      expect(await waitBehind(lock.pid, 2, watch(approval)), "the approval waits behind the joining").toBe(2);
    } finally {
      await lock.release().finally(() => settled(joining, approval));
    }
    expect(await joining, "the joining").toMatchObject({ ok: true });
    await expect(approval, "the approval is to be made again").rejects.toThrow("common.tryAgain");
    expect(await standing(asked), "the request after the first approval").toBe("PENDING on RacedKept");
    expect(await places([other, kept]), "places at the school asked, before the second approval").toEqual([]);
    await approve(asked);
    expect(await places([other, kept]), "places at the school asked").toEqual(["RacedKept: STUDENT ACTIVE"]);
  }, 30_000);

  it("an approval whose request names an account joined into another admits nobody and logs no admission: the request waits again on the account kept, its decision's marks cleared, and a second approval of the same request puts that account on the roll", async () => {
    const { other, kept } = await joined("Passed");
    const asked = await ask(other);
    await expect(approve(asked), "the approval is to be made again").rejects.toThrow("common.tryAgain");
    expect(await places([other, kept]), "places at the school asked, before the second approval").toEqual([]);
    expect(await admissionsLogged([other, kept]), "admissions logged").toBe(0);
    const now = await owner.joinRequest.findUniqueOrThrow({ where: { id: asked }, select: { status: true, userId: true, decidedAt: true, decidedByMembershipId: true, declineReason: true } });
    expect({ ...now, userId: names.get(now.userId) }, "the request after the first approval").toEqual({ status: "PENDING", userId: "PassedKept", decidedAt: null, decidedByMembershipId: null, declineReason: null });
    await approve(asked);
    expect(await standing(asked), "the request after the second approval").toBe("APPROVED on PassedKept");
    expect(await places([other, kept]), "places at the school asked").toEqual(["PassedKept: STUDENT ACTIVE"]);
    expect([await admissionsLogged([kept]), await admissionsLogged([other])], "admissions logged for the account kept, and for the other").toEqual([1, 0]);
  }, 30_000);

  it("where the account a request names was joined into one that has since been joined into another, the request passes to the last of them, and a second approval of it puts that account on the roll", async () => {
    const first = await person("ChainFirst");
    const second = await person("ChainSecond");
    const last = await person("ChainKept");
    await joinedAway(first, second);
    await joinedAway(second, last);
    const asked = await ask(first);
    await expect(approve(asked), "the approval is to be made again").rejects.toThrow("common.tryAgain");
    expect(await standing(asked), "the request after the first approval").toBe("PENDING on ChainKept");
    await approve(asked);
    expect(await places([first, second, last]), "places at the school asked").toEqual(["ChainKept: STUDENT ACTIVE"]);
  }, 30_000);

  it("where the account the person now signs in with has a request waiting for the same school and class, that one gives way to the request being decided; its requests for another class and at another school, its declined request for the same, and another person's requests stay as they are", async () => {
    const { other, kept } = await joined("Place");
    const decided = await ask(other);
    const same = await ask(kept);
    const stay = [await ask(kept, { classId: ids.classA }), await ask(kept, { at: "two" }), await ask(kept, { data: { status: "DECLINED", decidedAt: new Date() } })];
    await expect(approve(decided), "the approval is to be made again").rejects.toThrow("common.tryAgain");
    expect(await allStanding([decided, same]), "the request being decided, and the one that gives way").toEqual(["PENDING on PlaceKept", "gone"]);
    expect(await allStanding(stay), "the kept account's other three").toEqual(["PENDING on PlaceKept", "PENDING on PlaceKept", "DECLINED on PlaceKept"]);
    expect(await allStanding(bystanding), "the bystander's three requests").toEqual(BYSTANDER_UNTOUCHED);
    await approve(decided);
    expect(await places([other, kept]), "places at the school asked").toEqual(["PlaceKept: STUDENT ACTIVE"]);
  }, 30_000);

  it("a request of that account's own that is past its thirty days gives way to the request being decided as one within them does", async () => {
    const { other, kept } = await joined("PlaceStale");
    const decided = await ask(other);
    const own = await ask(kept, { data: { createdAt: daysBack(31) } });
    await expect(approve(decided), "the approval is to be made again").rejects.toThrow("common.tryAgain");
    expect(await allStanding([decided, own])).toEqual(["PENDING on PlaceStaleKept", "gone"]);
  }, 30_000);

  it("the second approval is judged on the account the person now signs in with: where that account is a guardian's, it is refused as a parent's account and nobody is admitted", async () => {
    const { other, kept } = await joined("Parent");
    const child = await person("ParentChild");
    const childPlace = (await owner.membership.create({ data: { userId: child, schoolId: ids.one!, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZJFP${TAIL.slice(-5)}` }, select: { id: true } })).id;
    const linked = new Date();
    await owner.guardianship.create({ data: { parentUserId: kept, studentMembershipId: childPlace, studentSchoolId: ids.one!, relation: "PARENT", status: "ACTIVE", consentSharingAt: linked, consentNotificationsAt: linked }, select: { id: true } });
    const asked = await ask(other);
    await expect(approve(asked), "the first approval is to be made again").rejects.toThrow("common.tryAgain");
    await expect(approve(asked), "the second approval").rejects.toThrow("join.thisIsAParentsAccount");
    expect(await standing(asked), "the request").toBe("PENDING on ParentKept");
    expect(await places([other, kept]), "places at the school asked").toEqual([]);
  }, 30_000);

  it("at the door and in the page's action the decider reads the sentence to try again, not a failure of the server", async () => {
    const door = await joined("Door");
    const page = await joined("Page");
    const atDoor = await ask(door.other);
    const onPage = await ask(page.other);
    __resetCookies();
    try {
      await createSession(ids.office!, { schoolId: ids.one!, role: "ADMIN" });
      const answer = await decidePost(new Request("http://localhost/api/v1/shared/joins/x/decide", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision: "APPROVE" }) }), { params: Promise.resolve({ requestId: atDoor }) });
      const body = (await answer.json()) as { error?: string; code?: string };
      expect({ status: answer.status, error: body.error, code: body.code }, "the door's answer").toEqual({ status: 403, error: TRY_AGAIN, code: "FORBIDDEN" });
      expect(await decideJoinRequest(onPage, "APPROVE"), "the action's answer").toEqual({ ok: false, error: TRY_AGAIN });
    } finally {
      __resetCookies();
    }
    expect(await allStanding([atDoor, onPage]), "the two requests").toEqual(["PENDING on DoorKept", "PENDING on PageKept"]);
  }, 30_000);

  it("a request that the carry moved between an approval's reading of it and its taking of it is passed by its own id: the approval is to be made again, and made again it puts the account kept on the roll", async () => {
    const other = await person("MovedOther");
    const kept = await person("MovedKept");
    const asked = await ask(other);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "JoinRequest" WHERE id = ${asked} FOR UPDATE`);
    let approval: Promise<unknown> = Promise.resolve();
    let released = false;
    try {
      // The approval reads the request on the other account, and its taking of it then waits on the request's row.
      approval = approve(asked);
      approval.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(approval)), "the approval waits on the request").toBe(1);
      // What a joining and its carry leave, written while the approval waits: the account closed and joined into the one kept, the request moved to it.
      await lock.release(async (tx) => {
        await tx.user.update({ where: { id: other }, data: { mergedIntoUserId: kept, mergedAt: new Date(), disabledAt: new Date() }, select: { id: true } });
        await tx.joinRequest.update({ where: { id: asked }, data: { userId: kept }, select: { id: true } });
      });
      released = true;
    } finally {
      if (!released) await lock.release().finally(() => settled(approval));
      else await settled(approval);
    }
    await expect(approval, "the approval is to be made again").rejects.toThrow("common.tryAgain");
    expect(await standing(asked), "the request after the first approval").toBe("PENDING on MovedKept");
    expect(await places([other, kept]), "places at the school asked, before the second approval").toEqual([]);
    await approve(asked);
    expect(await places([other, kept]), "places at the school asked").toEqual(["MovedKept: STUDENT ACTIVE"]);
  }, 30_000);

  it("the request is passed without waiting for the row of the account it passes to: held by another, that row does not hold the approval's answer back", async () => {
    const { other, kept } = await joined("Unheld");
    const asked = await ask(other);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${kept} FOR NO KEY UPDATE`);
    let approval: Promise<unknown> = Promise.resolve();
    let ended = "";
    try {
      approval = approve(asked);
      approval.catch(() => undefined);
      ended = await endedWithin(approval);
    } finally {
      await lock.release().finally(() => settled(approval));
    }
    expect(ended, "the approval, while the kept account's row is held").toBe("refused: common.tryAgain");
    expect(await standing(asked), "the request").toBe("PENDING on UnheldKept");
  }, 30_000);
});
