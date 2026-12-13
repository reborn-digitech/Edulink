/**
 * TWO ACCOUNTS ARE JOINED ONLY WHERE THEIR LEGAL NAME, THEIR DATE OF BIRTH AND THEIR PEN MATCH (decision 0013, rule 2;
 * src/lib/account-merge.ts). The legal names match where they are the same, capitals, extra spaces and the encoding of the
 * same letters aside; the dates where they are the same or neither account has one; the PENs only where neither holds
 * one. The test is made after every refusal that stands before it, so nothing of it is said before the other account is
 * proved by its password; each fact that does not match is said, with what can be done; and the joining judges the three
 * again under the two accounts' locks, so that a change made in between refuses it with nothing moved. A PEN, a date
 * of birth and a legal name are never written on an account joined into another.
 *
 * As the database's owner (tests/setup.ts). Each race is held by a real lock: a transaction of the case's own holds a row
 * until the case lets it go, well within the joining's own time limit, Prisma's default of five seconds. ZZ schools
 * marked as test fixtures and ZZ-named @test.invalid accounts of this suite's own, removed afterwards; an empty legal
 * name, which no ZZ-named person can hold, is asked of the test itself.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

async function school(tag: string): Promise<string> {
  const id = (await db.school.create({ data: { isTestFixture: true, name: `ZZ Merge Facts ${tag} ${STAMP.toString(36)}`, slug: `zz-merge-facts-${tag.toLowerCase()}-${STAMP}`, code: `ZMF${tag.slice(0, 2).toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(`school-${tag.toLowerCase()}`), timezone: "Asia/Kolkata", verifiedAt: new Date() }, select: { id: true } })).id;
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
  const placeLock = (seat: string) => (tx: Prisma.TransactionClient) => tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${seat} FOR UPDATE`;
  const place = async (userId: string, schoolId: string, role: "STUDENT" | "TEACHER" | "ADMIN") =>
    (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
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
