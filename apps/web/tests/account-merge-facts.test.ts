/**
 * TWO ACCOUNTS ARE JOINED ONLY WHERE THEIR LEGAL NAME, THEIR DATE OF BIRTH AND THEIR PEN MATCH (decision 0013, rule 2;
 * src/lib/account-merge.ts). The legal names match where they are the same, capitals, extra spaces and the encoding of the
 * same letters aside; the dates where they are the same or neither account has one; the PENs only where neither holds
 * one. The test is made after every refusal that stands before it, so nothing of it is said before the other account is
 * proved by its password; each fact that does not match is said, with what can be done; and the joining judges the three
 * again under the two accounts' locks, so that a change made in between refuses it with nothing moved. A PEN, a date
 * of birth and a legal name are never written on an account joined into another.
 * A date of birth and a legal name are written only where no account has been joined into the account since their
 * writer began to ask. A save that has asked its last answer is held there by a stand-in of this suite's own for that
 * answer's function (uncheckedSchoolRefusal, src/lib/unchecked-school.ts), which calls the real function and returns
 * its answer unchanged; each case that arms it does so for one account, once.
 *
 * As the database's owner (tests/setup.ts). A save held by that stand-in aside, each wait is held by a real lock: a
 * transaction of the case's own holds a row until the case lets it go, well within the joining's own time limit,
 * Prisma's default of five seconds. ZZ schools marked as test fixtures and ZZ-named @test.invalid accounts of this
 * suite's own, removed afterwards; an empty legal name, which no ZZ-named person can hold, is asked of the test itself.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The stand-in's state: the account one case has armed it for, how that case hears that the save is held, and what lets
 * the save go.
 */
const HELD = vi.hoisted(() => ({ armed: null as { userId: string; reached: () => void; go: Promise<void> } | null }));
vi.mock("@/lib/unchecked-school", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/unchecked-school")>();
  // The real function is called with every argument it was handed, and its answer is returned unchanged. Where a case
  // has armed the stand-in for the account asked about, it is disarmed first, the case is told, and the answer is held
  // until the case lets it go.
  const uncheckedSchoolRefusal: typeof real.uncheckedSchoolRefusal = async (...args) => {
    const answer = await real.uncheckedSchoolRefusal(...args);
    const arming = HELD.armed;
    if (arming && arming.userId === args[1]) {
      HELD.armed = null;
      arming.reached();
      await arming.go;
    }
    return answer;
  };
  return { ...real, uncheckedSchoolRefusal };
});

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PrismaClient, type Prisma } from "@prisma/client";
import { hashPassword } from "@/lib/crypto";
import { joinFactsRefusal, mergeAccounts, previewMerge, type MergeRefusal } from "@/lib/account-merge";
import { setMemberBirthdate, setOwnBirthdate } from "@/lib/birthdate";
import { correctLegalName } from "@/lib/legal-name";
import { savePupilRecord } from "@/lib/pupil-records";
import type { ActiveContext } from "@/lib/session";
import { forTenant } from "@/lib/tenant-context";

const db = new PrismaClient();
const STAMP = Date.now();
const MAIL = (who: string) => `zz-merge-facts-${who}-${STAMP}@test.invalid`;
const PASSWORD = `Zz-merge-facts-${STAMP}-Egret`;
const NAME = "ZZ Facts Asha Rao";
let HASH = "";
let counter = 0;
const pen = () => `6${String((counter += 1)).padStart(2, "0")}${String(STAMP).slice(-8)}`;
const made: string[] = [];
const schools: string[] = [];

const ctx = (userId: string, over: Partial<ActiveContext> = {}): ActiveContext =>
  ({
    sessionId: "test-session", membershipId: null, schoolId: null, role: null,
    user: { id: userId, name: NAME, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
    ...over,
  }) as ActiveContext;

type Facts = { name?: string; birthdate?: Date | null; penNumber?: string | null };
const day = (key: string) => new Date(`${key}T00:00:00.000Z`);

async function account(who: string, facts: Facts, extra: Record<string, unknown> = {}): Promise<string> {
  const id = (await db.user.create({ data: { name: NAME, email: MAIL(who), passwordHash: HASH, prefs: "{}", isTestFixture: true, ...facts, ...extra }, select: { id: true } })).id;
  made.push(id);
  return id;
}

/** The account in use and the other one, each with the facts given; the other is proved by its login and password. */
async function pair(tag: string, kept: Facts, other: Facts, extraOther: Record<string, unknown> = {}) {
  const keptId = await account(`${tag}-kept`, kept);
  const otherId = await account(`${tag}-other`, other, extraOther);
  return { keptId, otherId, input: { identifier: MAIL(`${tag}-other`), password: PASSWORD } };
}

async function school(tag: string, checked = true): Promise<string> {
  const id = (await db.school.create({ data: { isTestFixture: true, name: `ZZ Merge Facts ${tag} ${STAMP.toString(36)}`, slug: `zz-merge-facts-${tag.toLowerCase()}-${STAMP}`, code: `ZMF${String(schools.length + 1).padStart(2, "0")}${String(STAMP).slice(-6)}`, contactEmail: MAIL(`school-${tag.toLowerCase()}`), timezone: "Asia/Kolkata", verifiedAt: checked ? new Date() : null }, select: { id: true } })).id;
  schools.push(id);
  return id;
}

const open = async (id: string) => db.user.findUniqueOrThrow({ where: { id }, select: { disabledAt: true, mergedIntoUserId: true } });
const facts = async (id: string) => db.user.findUniqueOrThrow({ where: { id }, select: { name: true, birthdate: true, penNumber: true } });

/** Refused at the check and again at the joining, with the same parts, and nothing moved. */
async function refusedBoth(p: Awaited<ReturnType<typeof pair>>): Promise<MergeRefusal> {
  const checked = (await previewMerge(ctx(p.keptId), p.input)) as MergeRefusal;
  const joined = (await mergeAccounts(ctx(p.keptId), p.input)) as MergeRefusal;
  expect(checked).toMatchObject({ ok: false, errorKey: "refusal.mergeFactsDiffer" });
  expect(joined).toEqual(checked);
  expect(await open(p.otherId)).toEqual({ disabledAt: null, mergedIntoUserId: null });
  return checked;
}
const keys = (r: MergeRefusal) => (r.parts ?? []).map((part) => part.key);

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
    const [row] = await db.$queryRaw<{ n: bigint }[]>`
      WITH RECURSIVE chain(pid) AS (
        SELECT a.pid FROM pg_stat_activity a WHERE ${pid}::int = ANY(pg_blocking_pids(a.pid))
        UNION
        SELECT a.pid FROM pg_stat_activity a JOIN chain c ON c.pid = ANY(pg_blocking_pids(a.pid))
      ) SELECT count(*) AS n FROM chain`;
    n = Number(row?.n ?? 0);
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

type Pair = Awaited<ReturnType<typeof pair>>;
/** A promise's outcome, held and not yet judged: what it answered, or what it threw. */
const settle = (p: Promise<unknown>): Promise<unknown> => p.then((answer) => answer, (thrown: unknown) => thrown);
/** An outcome in a word: a refusal's key, what a save did, or the code or the name of what was thrown. */
function word(outcome: unknown): string {
  if (outcome instanceof Error) return `threw ${(outcome as { code?: string }).code ?? outcome.name}`;
  const answer = outcome as { ok: boolean; errorKey?: string; changed?: boolean };
  if (!answer.ok) return String(answer.errorKey);
  return answer.changed === undefined ? "saved" : answer.changed ? "changed" : "no change";
}
/**
 * A save made under the binding a signed-in save has (forTenant, for the acting school and account): its statement is
 * then the one write of a transaction of the client's own (src/lib/db.ts).
 */
const signedIn = <T>(schoolId: string, userId: string, save: () => Promise<T>): Promise<T> => forTenant({ schoolIds: [schoolId], userId, joinCode: null, isSuperuser: false }, save);
/**
 * A real joining of the pair held at the place it moves, and a save started behind it: a transaction of the case's own
 * holds the place, the joining takes both accounts' rows and waits there, the save is started and waits behind the
 * joining, and the lock is let go. Both are settled before anything is read back; their outcomes are not yet judged.
 */
async function behindTheJoining(p: Pair, lockThePlace: (tx: Prisma.TransactionClient) => Promise<unknown>, save: () => Promise<unknown>): Promise<{ joined: unknown; saved: unknown }> {
  const lock = await hold(lockThePlace);
  let joining: Promise<unknown> = Promise.resolve();
  let saving: Promise<unknown> = Promise.resolve();
  try {
    joining = mergeAccounts(ctx(p.keptId), p.input);
    joining.catch(() => undefined);
    expect(await waitBehind(lock.pid, 1, watch(joining)), "the joining waits on the place").toBe(1);
    saving = save();
    saving.catch(() => undefined);
    expect(await waitBehind(lock.pid, 2, watch(saving)), "the save waits behind the joining").toBe(2);
  } finally {
    await lock.release();
  }
  return { joined: await settle(joining), saved: await settle(saving) };
}
const dayOf = (date: Date | null) => date?.toISOString().slice(0, 10) ?? "none";
/** The date of birth and the stored mark of the pair's other account, then the date of birth of its first. */
async function dates(p: Pair): Promise<string[]> {
  const other = await db.user.findUniqueOrThrow({ where: { id: p.otherId }, select: { birthdate: true, isMinor: true } });
  const first = await db.user.findUniqueOrThrow({ where: { id: p.keptId }, select: { birthdate: true } });
  return [dayOf(other.birthdate), other.isMinor ? "under 18" : "adult", dayOf(first.birthdate)];
}
const CORRECTED = "ZZ Facts Asha Rau";
/** The two accounts' legal names in a word each, the pair's other account first. */
async function names(p: Pair): Promise<string[]> {
  const rows = await db.user.findMany({ where: { id: { in: [p.otherId, p.keptId] } }, select: { id: true, name: true } });
  const name = (id: string) => rows.find((row) => row.id === id)?.name;
  return [p.otherId, p.keptId].map((id) => (name(id) === NAME ? "as it was" : name(id) === CORRECTED ? "changed" : String(name(id))));
}
/** A school's log rows of one action, each by whether its target is the place. */
const logged = async (schoolId: string, action: string, seat: string) =>
  (await db.auditLog.findMany({ where: { schoolId, action }, select: { targetId: true } })).map((row) => (row.targetId === seat ? "the place" : "another"));
/** How many notices of one title each account of the pair holds, its other account first. */
const notices = (p: Pair, titleKey: string) => Promise.all([p.otherId, p.keptId].map((userId) => db.notification.count({ where: { userId, titleKey } })));
/** The lock of a place, as a transaction of the case's own takes it. */
const placeLock = (seat: string) => (tx: Prisma.TransactionClient) => tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${seat} FOR UPDATE`;
/** A place at a school, on its roll. */
const place = async (userId: string, schoolId: string, role: "STUDENT" | "TEACHER" | "ADMIN") =>
  (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
/** The date of birth that both accounts of a dated pair hold, and the date that a save of the fifth group types. */
const BORN_ON = "2012-03-04";
const TYPED = "1990-05-06";
const FACT = "the account's date of birth with its mark";
/** A pair whose two accounts hold one date of birth, with its mark. */
async function dated(tag: string): Promise<Pair> {
  const p = await pair(tag, { birthdate: day(BORN_ON) }, { birthdate: day(BORN_ON) }, { isMinor: true });
  await db.user.update({ where: { id: p.keptId }, data: { isMinor: true } });
  return p;
}
/** The date of birth and the stored mark of the pair's first account, the one in use. */
async function own(p: Pair): Promise<string[]> {
  const first = await db.user.findUniqueOrThrow({ where: { id: p.keptId }, select: { birthdate: true, isMinor: true } });
  return [dayOf(first.birthdate), first.isMinor ? "under 18" : "adult"];
}
/** How many notices of one title an account holds. */
const told = (userId: string, titleKey: string) => db.notification.count({ where: { userId, titleKey } });
/**
 * A save that has asked its last answer, held there by the stand-in while the whole joining of the pair is made, and
 * then let go. Both are settled before anything is read back; their outcomes are not yet judged.
 */
async function afterItsLastAnswer(p: Pair, save: () => Promise<unknown>): Promise<{ joined: unknown; saved: unknown }> {
  let reached: () => void = () => undefined;
  let go: () => void = () => undefined;
  const there = new Promise<string>((resolve) => (reached = () => resolve("held")));
  HELD.armed = { userId: p.keptId, reached, go: new Promise<void>((resolve) => (go = resolve)) };
  let saving: Promise<unknown> = Promise.resolve();
  let joined: unknown = "not begun";
  try {
    saving = save();
    saving.catch(() => undefined);
    const first = await new Promise<string>((resolve) => {
      there.then(resolve);
      settle(saving).then(() => resolve("ended"));
    });
    expect(first, "the save, at its last answer").toBe("held");
    joined = await settle(mergeAccounts(ctx(p.keptId), p.input));
  } finally {
    // Whatever happened above, the stand-in is disarmed and the save is let go, so that none is left held.
    HELD.armed = null;
    go();
  }
  return { joined, saved: await settle(saving) };
}
/** The file that reads the accounts joined into an account, loaded where it stands. */
const JOINED_SINCE = fileURLToPath(new URL("../src/lib/joined-since.ts", import.meta.url));
type JoinedSince = typeof import("@/lib/joined-since");
const joinedSince = async (): Promise<JoinedSince | null> => (existsSync(JOINED_SINCE) ? ((await import(/* @vite-ignore */ JOINED_SINCE)) as JoinedSince) : null);

beforeAll(async () => {
  HASH = await hashPassword(PASSWORD);
});

afterAll(async () => {
  await db.rateLimit.deleteMany({ where: { OR: [{ bucket: { contains: `-${STAMP}@test.invalid` } }, ...made.map((id) => ({ bucket: `merge:${id}` }))] } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: made } }, { schoolId: { in: schools } }, { targetId: { in: made } }] } });
  await db.recruiterProfile.deleteMany({ where: { userId: { in: made } } });
  await db.expertProfile.deleteMany({ where: { userId: { in: made } } });
  await db.notification.deleteMany({ where: { userId: { in: made } } });
  await db.session.deleteMany({ where: { userId: { in: made } } });
  await db.authToken.deleteMany({ where: { userId: { in: made } } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { userId: { in: made } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.updateMany({ where: { id: { in: made } }, data: { mergedIntoUserId: null } });
  await db.user.deleteMany({ where: { id: { in: made } } });
  await db.$disconnect();
});

describe("two accounts are joined only where their legal name, date of birth and PEN match, and each that does not is said", () => {
  it("legal names that differ are refused at the check and at the joining, each account's name said, with what an office may correct", async () => {
    const r = await refusedBoth(await pair("names", { name: "ZZ Facts Asha Rao" }, { name: "ZZ Facts Asha Rau" }));
    expect(r.parts).toEqual([{ key: "refusal.mergeNamesDiffer", vars: { kept: "ZZ Facts Asha Rao", other: "ZZ Facts Asha Rau" } }, { key: "refusal.mergeOfficeMayCorrect" }]);
    // An empty legal name matches nothing, not even another empty one.
    expect(joinFactsRefusal({ name: "  ", birthdate: null, penNumber: null }, { name: " ", birthdate: null, penNumber: null })?.parts?.map((p) => p.key)).toEqual(["refusal.mergeNamesDiffer", "refusal.mergeOfficeMayCorrect"]);
  });

  it("dates of birth that differ, and a date on one account only, are refused, each account's date said", async () => {
    let r = await refusedBoth(await pair("dates", { birthdate: day("2013-03-13") }, { birthdate: day("2013-03-14") }));
    expect(r.parts).toEqual([{ key: "refusal.mergeDatesDiffer", vars: { kept: "2013-03-13", other: "2013-03-14" }, dateVars: ["kept", "other"] }, { key: "refusal.mergeOfficeMayCorrect" }]);
    r = await refusedBoth(await pair("date-here", { birthdate: day("2013-03-13") }, { birthdate: null }));
    expect(r.parts).toEqual([{ key: "refusal.mergeDateOnThisOnly", vars: { kept: "2013-03-13" }, dateVars: ["kept"] }, { key: "refusal.mergeOfficeMayCorrect" }]);
    r = await refusedBoth(await pair("date-there", { birthdate: null }, { birthdate: day("2013-03-14") }));
    expect(r.parts).toEqual([{ key: "refusal.mergeDateOnOtherOnly", vars: { other: "2013-03-14" }, dateVars: ["other"] }, { key: "refusal.mergeOfficeMayCorrect" }]);
  });

  it("a PEN on either account is refused, saying which holds one and never its digits", async () => {
    const [here, there, both1, both2] = [pen(), pen(), pen(), pen()];
    let r = await refusedBoth(await pair("pen-here", { penNumber: here }, {}));
    expect(keys(r)).toEqual(["refusal.mergePenOnThis", "refusal.mergePenNeverJoined"]);
    expect(JSON.stringify(r)).not.toContain(here);
    r = await refusedBoth(await pair("pen-there", {}, { penNumber: there }));
    expect(keys(r)).toEqual(["refusal.mergePenOnOther", "refusal.mergePenOtherBringOver"]);
    expect(JSON.stringify(r)).not.toContain(there);
    r = await refusedBoth(await pair("pen-both", { penNumber: both1 }, { penNumber: both2 }));
    expect(keys(r)).toEqual(["refusal.mergePenOnBoth", "refusal.mergePenOtherBringOver"]);
    expect(JSON.stringify(r)).not.toMatch(new RegExp(`${both1}|${both2}`));
  });

  it("two facts at once, and all three, are each said, in the order legal name, date of birth, PEN", async () => {
    let r = await refusedBoth(await pair("two", { name: "ZZ Facts Asha Rao", birthdate: day("2013-03-13") }, { name: "ZZ Facts Esha Rao", birthdate: day("2012-03-13") }));
    expect(keys(r)).toEqual(["refusal.mergeNamesDiffer", "refusal.mergeDatesDiffer", "refusal.mergeOfficeMayCorrect"]);
    const there = pen();
    r = await refusedBoth(await pair("three", { name: "ZZ Facts Asha Rao", birthdate: null }, { name: "ZZ Facts Esha Rao", birthdate: day("2012-03-13"), penNumber: there }));
    expect(keys(r)).toEqual(["refusal.mergeNamesDiffer", "refusal.mergeDateOnOtherOnly", "refusal.mergePenOnOther", "refusal.mergePenOtherBringOver"]);
    expect(JSON.stringify(r)).not.toContain(there);
  });

  it("joined: names that differ only in capitals and in spaces, the same name in NFC and in NFD form, two accounts with no date, and two with the same date; each row's facts as they were", async () => {
    const pairs = [
      await pair("caps", { name: "ZZ Facts  Asha   Rao" }, { name: "ZZ FACTS asha rao " }),
      await pair("forms", { name: "ZZ Facts Ashé Rao".normalize("NFC") }, { name: "ZZ Facts Ashé Rao".normalize("NFD") }),
      await pair("undated", { birthdate: null }, { birthdate: null }),
      await pair("dated", { birthdate: day("2013-03-13") }, { birthdate: day("2013-03-13") }),
    ];
    for (const p of pairs) {
      const before = { kept: await facts(p.keptId), other: await facts(p.otherId) };
      expect(await mergeAccounts(ctx(p.keptId), p.input)).toMatchObject({ ok: true });
      expect((await open(p.otherId)).mergedIntoUserId).toBe(p.keptId);
      expect({ kept: await facts(p.keptId), other: await facts(p.otherId) }).toEqual(before);
    }
  });
});

describe("nothing of the three facts is said before the other account is proved, and every refusal before them keeps its place", () => {
  it("a wrong password where the facts differ answers the one general refusal", async () => {
    const p = await pair("wrong", { name: "ZZ Facts Asha Rao" }, { name: "ZZ Facts Asha Rau" });
    expect(await previewMerge(ctx(p.keptId), { ...p.input, password: "not-the-password-at-all" })).toEqual({ ok: false, errorKey: "refusal.mergeGeneric", errorVars: undefined, retryAfterSeconds: undefined, parts: undefined });
  });

  it("an account with two-step sign-in on answers its own refusal where the facts differ too", async () => {
    const p = await pair("twostep", { name: "ZZ Facts Asha Rao" }, { name: "ZZ Facts Asha Rau" }, { totpEnabledAt: new Date(), totpSecretEnc: "sealed-in-test" });
    expect(await previewMerge(ctx(p.keptId), p.input)).toMatchObject({ ok: false, errorKey: "refusal.mergeTwoStep" });
  });

  it("the same-school, expert and held-by-person refusals answer their own keys where the facts differ too", async () => {
    const at = await school("Same");
    const same = await pair("same", { name: "ZZ Facts Asha Rao" }, { name: "ZZ Facts Asha Rau" });
    await db.membership.createMany({ data: [same.keptId, same.otherId].map((userId) => ({ userId, schoolId: at, role: "TEACHER", status: "ACTIVE" })) });
    expect(await previewMerge(ctx(same.keptId), same.input)).toMatchObject({ ok: false, errorKey: "refusal.mergeBothAtSchool" });
    const expert = await pair("expert", { name: "ZZ Facts Asha Rao" }, { name: "ZZ Facts Asha Rau" });
    await db.expertProfile.create({ data: { userId: expert.otherId, headline: "ZZ facts expert" } });
    expect(await previewMerge(ctx(expert.keptId), expert.input)).toMatchObject({ ok: false, errorKey: "refusal.mergeExpert" });
    const held = await pair("held", { name: "ZZ Facts Asha Rao" }, { name: "ZZ Facts Asha Rau" });
    await db.recruiterProfile.create({ data: { userId: held.otherId, companyName: `ZZ Facts Hiring ${STAMP}` } });
    expect(await previewMerge(ctx(held.keptId), held.input)).toMatchObject({ ok: false, errorKey: "refusal.mergeHeldByPerson" });
  });
});

describe("the three facts are judged again under the two accounts' locks when they are joined", () => {
  it("a legal name changed between the check and the joining refuses the joining, and nothing moves", async () => {
    const at = await school("Moved");
    const p = await pair("renamed", {}, {});
    await db.membership.create({ data: { userId: p.otherId, schoolId: at, role: "STUDENT", status: "ACTIVE" } });
    expect(await previewMerge(ctx(p.keptId), p.input)).toMatchObject({ ok: true });
    // The other account's name changed and not yet committed, its row held: the joining's own reads before its
    // transaction see the name as it was.
    const lock = await hold((tx) => tx.user.update({ where: { id: p.otherId }, data: { name: "ZZ Facts Asha Rau" } }));
    let joining: Promise<unknown> = Promise.resolve();
    try {
      joining = mergeAccounts(ctx(p.keptId), p.input);
      joining.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(joining)), "the joining waits on the other account's row").toBe(1);
    } finally {
      await lock.release();
    }
    const answered = (await joining) as MergeRefusal;
    expect(answered).toMatchObject({ ok: false, errorKey: "refusal.mergeFactsDiffer" });
    expect(keys(answered)[0]).toBe("refusal.mergeNamesDiffer");
    expect(await open(p.otherId)).toEqual({ disabledAt: null, mergedIntoUserId: null });
    expect(await db.membership.count({ where: { userId: p.otherId, schoolId: at } })).toBe(1);
  });

  it("the account in use joined into a third account between the check and the joining answers the general refusal, and nothing moves", async () => {
    const at = await school("Third");
    const p = await pair("kept-gone", {}, {});
    const third = await account("third", {});
    await db.membership.create({ data: { userId: p.otherId, schoolId: at, role: "STUDENT", status: "ACTIVE" } });
    const lock = await hold((tx) => tx.user.update({ where: { id: p.keptId }, data: { disabledAt: new Date(), mergedIntoUserId: third } }));
    let joining: Promise<unknown> = Promise.resolve();
    try {
      joining = mergeAccounts(ctx(p.keptId), p.input);
      joining.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(joining)), "the joining waits on the account in use").toBe(1);
    } finally {
      await lock.release();
    }
    expect(await joining).toMatchObject({ ok: false, errorKey: "refusal.mergeGeneric" });
    expect(await open(p.otherId)).toEqual({ disabledAt: null, mergedIntoUserId: null });
    expect(await db.membership.count({ where: { userId: p.otherId, schoolId: at } })).toBe(1);
  });

  it("a first PEN whose write waits on a joining is refused, and leaves no PEN on the account joined away", async () => {
    const at = await school("Pen");
    const office = await account("office", { name: "ZZ Facts Office" });
    const officeSeat = (await db.membership.create({ data: { userId: office, schoolId: at, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
    const p = await pair("pen-wait", {}, {});
    const seat = (await db.membership.create({ data: { userId: p.otherId, schoolId: at, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).id;
    // The joining moves the other account's places, and waits on this one's lock while it holds both accounts' rows.
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${seat} FOR UPDATE`);
    let joining: Promise<unknown> = Promise.resolve();
    let saving: Promise<unknown> = Promise.resolve();
    try {
      joining = mergeAccounts(ctx(p.keptId), p.input);
      joining.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1, watch(joining)), "the joining waits on the place").toBe(1);
      saving = savePupilRecord(ctx(office, { schoolId: at, role: "ADMIN", membershipId: officeSeat }), seat, { penNumber: pen() });
      saving.catch(() => undefined);
      expect(await waitBehind(lock.pid, 2, watch(saving)), "the save waits behind the joining").toBe(2);
    } finally {
      await lock.release();
    }
    expect(await joining).toMatchObject({ ok: true });
    await expect(saving).rejects.toMatchObject({ key: "pupilRecord.penAccountJoined", status: 409 });
    expect((await facts(p.otherId)).penNumber).toBeNull();
  });
});

describe("a date of birth and a legal name are written only onto an account that has not been joined into another", () => {
  const DATES = "the dates of birth, the account joined away first with its mark";
  const NAMES = "the legal names, the account joined away first";
  /** A checked school and a member of its office, with that member's context there. */
  async function office(tag: string) {
    const at = await school(tag);
    const officeId = await account(`${tag.toLowerCase()}-office`, { name: "ZZ Facts Office" });
    const acting = ctx(officeId, { schoolId: at, role: "ADMIN", membershipId: await place(officeId, at, "ADMIN") });
    return { at, officeId, acting };
  }

  it("a date of birth whose save by the office waits while the member's account is joined into another is refused, and neither account's date of birth is written; made again, it is written on the account the person now signs in with", async () => {
    const { at, officeId, acting } = await office("Date");
    const p = await pair("date-joined", {}, {});
    const seat = await place(p.otherId, at, "STUDENT");
    const save = () => signedIn(at, officeId, () => setMemberBirthdate(acting, seat, "2012-03-04"));
    const { joined, saved } = await behindTheJoining(p, placeLock(seat), save);
    expect(joined).toMatchObject({ ok: true });
    expect(await dates(p), DATES).toEqual(["none", "adult", "none"]);
    expect(word(saved), "the save's answer").toBe("common.tryAgain");
    expect(await logged(at, "user.birthdate.set", seat), "the school's log rows of a date of birth set").toEqual([]);
    expect(await notices(p, "notifTitle.birthdateSet"), "notices of a date of birth set, by account").toEqual([0, 0]);
    // Made again, the save reads the place as it then stands.
    expect(word(await settle(save())), "made again, the save's answer").toBe("saved");
    expect(await dates(p), `made again, ${DATES}`).toEqual(["none", "adult", "2012-03-04"]);
    expect(await logged(at, "user.birthdate.set", seat), "made again, the school's log rows of a date of birth set").toEqual(["the place"]);
    expect(await notices(p, "notifTitle.birthdateSet"), "made again, notices of a date of birth set, by account").toEqual([0, 1]);
  });

  it("a person's own date of birth whose save waits while their account is joined into another is refused, and neither account's date of birth is written; made again from that account, it is refused again", async () => {
    const at = await school("Own");
    const p = await pair("own-joined", {}, {});
    const seat = await place(p.otherId, at, "TEACHER");
    const save = () => signedIn(at, p.otherId, () => setOwnBirthdate(ctx(p.otherId, { schoolId: at, role: "TEACHER", membershipId: seat }), "1990-05-06"));
    const { joined, saved } = await behindTheJoining(p, placeLock(seat), save);
    expect(joined).toMatchObject({ ok: true });
    expect(await dates(p), DATES).toEqual(["none", "adult", "none"]);
    expect(word(saved), "the save's answer").toBe("common.tryAgain");
    expect(await logged(at, "user.birthdate.set", seat), "the school's log rows of a date of birth set").toEqual([]);
    // Made again from that account, whose place has moved.
    expect(word(await settle(save())), "made again, the save's answer").toBe("common.tryAgain");
    expect(await dates(p), `made again, ${DATES}`).toEqual(["none", "adult", "none"]);
    expect(await logged(at, "user.birthdate.set", seat), "made again, the school's log rows of a date of birth set").toEqual([]);
  });

  it("a legal name whose correction waits while the member's account is joined into another is refused, and neither account's legal name is written; made again, it is written on the account the person now signs in with", async () => {
    const { at, officeId, acting } = await office("Name");
    const p = await pair("name-joined", {}, {});
    const seat = await place(p.otherId, at, "STUDENT");
    const save = () => signedIn(at, officeId, () => correctLegalName(acting, seat, CORRECTED, "SPELLING"));
    const { joined, saved } = await behindTheJoining(p, placeLock(seat), save);
    expect(joined).toMatchObject({ ok: true });
    expect(await names(p), NAMES).toEqual(["as it was", "as it was"]);
    expect(word(saved), "the correction's answer").toBe("common.tryAgain");
    expect(await logged(at, "user.legalname.set", seat), "the school's log rows of a legal name set").toEqual([]);
    expect(await notices(p, "notifTitle.legalNameSet"), "notices of a legal name set, by account").toEqual([0, 0]);
    // Made again, the correction reads the place as it then stands.
    expect(word(await settle(save())), "made again, the correction's answer").toBe("changed");
    expect(await names(p), `made again, ${NAMES}`).toEqual(["as it was", "changed"]);
    expect(await logged(at, "user.legalname.set", seat), "made again, the school's log rows of a legal name set").toEqual(["the place"]);
    expect(await notices(p, "notifTitle.legalNameSet"), "made again, notices of a legal name set, by account").toEqual([0, 1]);
  });

  it("a date of birth whose save by the office waits while a joining of the member's account fails is written on the member's account", async () => {
    const { at, officeId, acting } = await office("Unjoined");
    const p = await pair("date-unjoined", {}, {});
    const seat = await place(p.otherId, at, "STUDENT");
    // The holder of the place's lock also gives the pair's first account a pupil's place at this school, which nobody
    // else reads until the lock is let go: the joining's move of the member's place then meets it, and the joining
    // fails whole.
    const lockAndBar = async (tx: Prisma.TransactionClient) => {
      await placeLock(seat)(tx);
      await tx.membership.create({ data: { userId: p.keptId, schoolId: at, role: "STUDENT", status: "ACTIVE" } });
    };
    const { joined, saved } = await behindTheJoining(p, lockAndBar, () => signedIn(at, officeId, () => setMemberBirthdate(acting, seat, "2012-03-04")));
    expect(word(joined), "the joining").toBe("threw P2002");
    expect(await open(p.otherId)).toEqual({ disabledAt: null, mergedIntoUserId: null });
    expect(await dates(p), "the member's date of birth and mark, then the other account's date").toEqual(["2012-03-04", "under 18", "none"]);
    expect(word(saved), "the save's answer").toBe("saved");
    expect(await logged(at, "user.birthdate.set", seat), "the school's log rows of a date of birth set").toEqual(["the place"]);
  });
});

describe("a date of birth and a legal name are written only where no account has been joined into the account since their writer began to ask", () => {
  const SET = "the school's log rows of a date of birth set";
  const ELSEWHERE = "the log rows, at the school of the place that came with the joining, of a date of birth changed at another school";
  /**
   * How a case has the joining of its pair and its save meet: the save started behind the joining, or the joining made
   * once the save has asked its last answer.
   */
  type Seam = (p: Pair, pupil: string, save: () => Promise<unknown>) => Promise<{ joined: unknown; saved: unknown }>;
  const behind: Seam = (p, pupil, save) => behindTheJoining(p, placeLock(pupil), save);
  const asked: Seam = (p, _pupil, save) => afterItsLastAnswer(p, save);

  /**
   * A person's own save: the pair's account in use holds a teacher's place at a checked school and is a student
   * nowhere, and the other account is a pupil at another checked school.
   */
  async function ownSave(tag: string, seam: Seam) {
    const [s, r] = [await school(`${tag}-s`), await school(`${tag}-r`)];
    const p = await dated(tag);
    const seat = await place(p.keptId, s, "TEACHER");
    const pupil = await place(p.otherId, r, "STUDENT");
    const save = () => signedIn(s, p.keptId, () => setOwnBirthdate(ctx(p.keptId, { schoolId: s, role: "TEACHER", membershipId: seat }), TYPED));
    const { joined, saved } = await seam(p, pupil, save);
    expect(joined, "the joining").toMatchObject({ ok: true });
    expect(await own(p), FACT).toEqual([BORN_ON, "under 18"]);
    expect(word(saved), "the save's answer").toBe("common.tryAgain");
    expect(await logged(s, "user.birthdate.set", seat), SET).toEqual([]);
    // Made again, every answer is asked of the account as it then stands.
    expect(word(await settle(save())), "made again, the save's answer").toBe("common.birthdateOfficeOnly");
    expect(await own(p), `made again, ${FACT}`).toEqual([BORN_ON, "under 18"]);
    expect(await logged(s, "user.birthdate.set", seat), `made again, ${SET}`).toEqual([]);
  }
  /**
   * A member of the office's own date, saved by the office's writer through their own place: the pair's account in use
   * is of the office of a checked school, and the other account is a pupil at another checked school.
   */
  async function officeSave(tag: string, seam: Seam) {
    const [s, r] = [await school(`${tag}-s`), await school(`${tag}-r`)];
    const p = await dated(tag);
    const seat = await place(p.keptId, s, "ADMIN");
    const pupil = await place(p.otherId, r, "STUDENT");
    const save = () => signedIn(s, p.keptId, () => setMemberBirthdate(ctx(p.keptId, { schoolId: s, role: "ADMIN", membershipId: seat }), seat, TYPED));
    const { joined, saved } = await seam(p, pupil, save);
    expect(joined, "the joining").toMatchObject({ ok: true });
    expect(await own(p), FACT).toEqual([BORN_ON, "under 18"]);
    expect(word(saved), "the save's answer").toBe("common.tryAgain");
    expect(await logged(s, "user.birthdate.set", seat), SET).toEqual([]);
    expect(await logged(r, "user.birthdate.changedElsewhere", pupil), ELSEWHERE).toEqual([]);
    expect(await told(p.keptId, "notifTitle.birthdateSet"), "notices of a date of birth set").toBe(0);
    // Made again, every answer is asked of the account as it then stands.
    expect(word(await settle(save())), "made again, the save's answer").toBe("refusal.notYourOwnBirthdate");
    expect(await own(p), `made again, ${FACT}`).toEqual([BORN_ON, "under 18"]);
    expect(await logged(s, "user.birthdate.set", seat), `made again, ${SET}`).toEqual([]);
    expect(await logged(r, "user.birthdate.changedElsewhere", pupil), `made again, ${ELSEWHERE}`).toEqual([]);
    expect(await told(p.keptId, "notifTitle.birthdateSet"), "made again, notices of a date of birth set").toBe(0);
  }
  /**
   * A legal name corrected by the office of a school the operator has not checked: the pair's account in use is of that
   * office and holds no other place, and the other account is a pupil at a checked school.
   */
  async function correction(tag: string, seam: Seam) {
    const [u, r] = [await school(`${tag}-u`, false), await school(`${tag}-r`)];
    const p = await dated(tag);
    const seat = await place(p.keptId, u, "ADMIN");
    const pupil = await place(p.otherId, r, "STUDENT");
    const save = () => signedIn(u, p.keptId, () => correctLegalName(ctx(p.keptId, { schoolId: u, role: "ADMIN", membershipId: seat }), seat, CORRECTED, "SPELLING"));
    const { joined, saved } = await seam(p, pupil, save);
    expect(joined, "the joining").toMatchObject({ ok: true });
    expect((await names(p))[1], "the account's legal name").toBe("as it was");
    expect(word(saved), "the correction's answer").toBe("common.tryAgain");
    expect(await logged(u, "user.legalname.set", seat), "the school's log rows of a legal name set").toEqual([]);
    expect(await told(p.keptId, "notifTitle.legalNameSet"), "notices of a legal name set").toBe(0);
    // Made again, every answer is asked of the account as it then stands.
    expect(word(await settle(save())), "made again, the correction's answer").toBe("refusal.schoolNotCheckedYet");
    expect((await names(p))[1], "made again, the account's legal name").toBe("as it was");
    expect(await logged(u, "user.legalname.set", seat), "made again, the school's log rows of a legal name set").toEqual([]);
    expect(await told(p.keptId, "notifTitle.legalNameSet"), "made again, notices of a legal name set").toBe(0);
  }

  it("a person's own date of birth whose save waits while another account is joined into theirs is to be tried again, and writes nothing; made again, they are told that only their school's office can change it", () => ownSave("own-behind", behind), 30_000);

  it("a person's own date of birth whose save had asked its last answer when another account was joined into theirs is to be tried again, and writes nothing; made again, they are told that only their school's office can change it", () => ownSave("own-asked", asked), 30_000);

  it("a member of the office's own date of birth, saved by the office's writer through their own place, whose save waits while another account is joined into theirs is to be tried again, and writes nothing; made again, it is refused as their own", () => officeSave("office-behind", behind), 30_000);

  it("a member of the office's own date of birth, saved by the office's writer through their own place, whose save had asked its last answer when another account was joined into theirs is to be tried again, and writes nothing; made again, it is refused as their own", () => officeSave("office-asked", asked), 30_000);

  it("a legal name whose correction by the office of a school the operator has not checked waits while another account is joined into the member's is to be tried again, and writes nothing; made again, it is refused until the school is checked", () => correction("name-behind", behind), 30_000);

  it("a legal name whose correction by the office of a school the operator has not checked had asked its last answer when another account was joined into the member's is to be tried again, and writes nothing; made again, it is refused until the school is checked", () => correction("name-asked", asked), 30_000);

  it("a person's own date of birth whose save waits while a joining of another account into theirs fails is written", async () => {
    const [s, r, b] = [await school("own-fails-s"), await school("own-fails-r"), await school("own-fails-b")];
    const p = await dated("own-fails");
    const seat = await place(p.keptId, s, "TEACHER");
    await place(p.otherId, r, "STUDENT");
    const second = await place(p.otherId, b, "TEACHER");
    // The joining fails whole.
    const lockAndBar = async (tx: Prisma.TransactionClient) => {
      await placeLock(second)(tx);
      await tx.membership.create({ data: { userId: p.keptId, schoolId: b, role: "TEACHER", status: "ACTIVE" } });
    };
    const save = () => signedIn(s, p.keptId, () => setOwnBirthdate(ctx(p.keptId, { schoolId: s, role: "TEACHER", membershipId: seat }), TYPED));
    const { joined, saved } = await behindTheJoining(p, lockAndBar, save);
    expect(word(joined), "the joining").toBe("threw P2002");
    expect(await open(p.otherId)).toEqual({ disabledAt: null, mergedIntoUserId: null });
    expect(await own(p), FACT).toEqual([TYPED, "adult"]);
    expect(word(saved), "the save's answer").toBe("saved");
    expect(await logged(s, "user.birthdate.set", seat), SET).toEqual(["the place"]);
    expect(await db.membership.count({ where: { userId: p.keptId, role: "STUDENT" } }), "the account's places of study").toBe(0);
  }, 30_000);

  it("a person who is a student nowhere, into whose account another account was joined earlier, saves their own date of birth: it is written, with its row in the school's log (a guard)", async () => {
    const [s, r] = [await school("own-earlier-s"), await school("own-earlier-r")];
    const p = await dated("own-earlier");
    const seat = await place(p.keptId, s, "TEACHER");
    await place(p.otherId, r, "TEACHER");
    expect(await mergeAccounts(ctx(p.keptId), p.input), "the joining").toMatchObject({ ok: true });
    const saved = await settle(signedIn(s, p.keptId, () => setOwnBirthdate(ctx(p.keptId, { schoolId: s, role: "TEACHER", membershipId: seat }), TYPED)));
    expect(word(saved), "the save's answer").toBe("saved");
    expect(await own(p), FACT).toEqual([TYPED, "adult"]);
    expect(await logged(s, "user.birthdate.set", seat), SET).toEqual(["the place"]);
  }, 30_000);
});

describe("the reading of the accounts joined into an account, and the statement handed with it (src/lib/joined-since.ts)", () => {
  const THERE = "src/lib/joined-since.ts";

  it("asked for no account, or for an empty one, the reading of the accounts joined into an account is refused before anything is read; asked for an account, it reads once", async () => {
    const helper = await joinedSince();
    expect(helper === null ? "not there" : "there", THERE).toBe("there");
    let reads = 0;
    const client = { user: { findMany: async () => ((reads += 1), []) } } as unknown as Parameters<JoinedSince["accountsJoinedInto"]>[1];
    const asked = async (id: unknown) => ((await settle(helper!.accountsJoinedInto(id as string, client))) instanceof Error ? "refused" : "read");
    expect([await asked(undefined), await asked(""), reads], "asked for no account, then for an empty one, and the reads made").toEqual(["refused", "refused", 0]);
    expect([await asked("zz-facts-an-account"), reads], "asked for an account, and the reads made").toEqual(["read", 1]);
  });

  it("two readings that name the same accounts are the same in whatever order each lists them, and two that do not are not", async () => {
    const helper = await joinedSince();
    expect(helper === null ? "not there" : "there", THERE).toBe("there");
    const same = (a: string[], b: string[]) => helper!.sameAccounts(a, b);
    expect([same(["a", "b"], ["b", "a"]), same([], []), same(["a"], ["a", "b"]), same(["a", "b"], ["a", "c"])], "two orders of the same accounts, none and none, one more, and another").toEqual([true, true, false, false]);
  });

  it("a statement that touches more than one row is refused inside its transaction, which is undone: neither row is written", async () => {
    const helper = await joinedSince();
    expect(helper === null ? "not there" : "there", THERE).toBe("there");
    const p = await pair("two-rows", {}, {});
    const both = { id: { in: [p.keptId, p.otherId] } };
    const outcome = await settle(helper!.writeUnlessJoinedSince(p.keptId, [], (tx) => tx.user.updateMany({ where: both, data: { bio: "ZZ Facts" } })));
    const held = (await db.user.findMany({ where: both, select: { bio: true } })).map((row) => row.bio ?? "none");
    expect([outcome instanceof Error ? "threw" : String(outcome), ...held], "the statement's outcome, then what each account holds").toEqual(["threw", "none", "none"]);
  });
});
