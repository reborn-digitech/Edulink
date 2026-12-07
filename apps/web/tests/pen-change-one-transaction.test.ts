/**
 * A PEN CORRECTION IS APPLIED ONLY WHERE THE ACCOUNT STILL HOLDS THE NUMBER IT CORRECTS (src/lib/pen-changes.ts). The
 * decision and the change are one transaction: the ask is locked, then the account's row, and what was judged before is
 * judged again under the locks. At every yes, where the account's PEN has changed since the ask was made (or the ask names
 * no number it corrects), the ask is closed, WITHDRAWN and logged as pen.stale, and the office and the family are told; a
 * yes on an account joined into another is refused and closes nothing; and a last yes writes the number on the condition
 * that the account still holds the one corrected. A refusal inside the transaction saves no approval. A withdrawal, and a
 * proposal's replacement of an open ask, write only an ask still pending. A decision that waited while another's yes
 * closed the ask is told that it was closed, and nobody is told a second time; one that waited while the office took the
 * ask back is answered with the ask as it stands; and a guardian's decision whose link became the school's own
 * stand-in's while it waited is to be given again, and settles nothing.
 *
 * Each race is held by a real lock: a transaction of the case's own holds a row's lock, and the case counts the sessions
 * waiting behind it (pg_blocking_pids, followed through waiters behind waiters) before it lets go. The stale asks are made
 * by changing the account's number in the fixture. ZZ school and people of the suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { decidePenChange, proposePenChange, withdrawPenChange } from "@/lib/pen-changes";
import { assignPen } from "@/lib/pen";
import { RuleRefusal } from "@/lib/rule-refusal";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-8);
// In base 36, so that no name the notices carry holds a run of eleven digits.
const PREFIX = `ZZ PenTx ${STAMP.toString(36)}`;
const ids: Record<string, string> = {};
let counter = 0;
/** An eleven-digit number of the suite's own. */
const pen = () => `5${String((counter += 1)).padStart(2, "0")}${TAIL}`;

async function user(tag: string, extra: Record<string, unknown> = {}): Promise<string> {
  return (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-pentx-${tag.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, ...extra }, select: { id: true } })).id;
}

const ctxOf = (userId: string, role: "ADMIN" | "PRINCIPAL" | "PARENT"): ActiveContext => ({
  sessionId: "test", membershipId: null, schoolId: role === "PARENT" ? null : ids.school!, role,
  user: { id: userId, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
    prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
}) as unknown as ActiveContext;

let admin: ActiveContext;
let head: ActiveContext;
let parent: ActiveContext;

/** A pupil of the school with an account holding `held`, a record holding it too, and the suite's guardian. */
async function pupil(tag: string, held: string | null): Promise<{ userId: string; membershipId: string }> {
  const userId = await user(`Pupil ${tag}`, { penNumber: held });
  const membershipId = (await db.membership.create({ data: { userId, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE", studentCode: `ZPX${TAIL}${tag}` }, select: { id: true } })).id;
  await db.guardianship.create({ data: { parentUserId: ids.parent!, studentMembershipId: membershipId, studentSchoolId: ids.school!, status: "ACTIVE" } });
  await db.pupilRecord.create({ data: { schoolId: ids.school!, studentMembershipId: membershipId, penNumber: held } });
  return { userId, membershipId };
}

/** An ask proposed by the suite's admin, the head's yes already given where `headSaidYes`. */
async function ask(membershipId: string, fromPen: string | null, toPen: string | null, headSaidYes = false): Promise<string> {
  return (await db.penChangeRequest.create({ data: { schoolId: ids.school!, studentMembershipId: membershipId, fromPen, toPen, reason: "ZZ digits swapped", requestedByUserId: ids.admin!, ...(headSaidYes ? { principalDecidedAt: new Date(), principalUserId: ids.head!, principalApproved: true } : {}) }, select: { id: true } })).id;
}

/** The log rows on an ask (its decisions, its withdrawal, its closing); a change applied is logged on the pupil's place. */
const rows = (targetId: string) => db.auditLog.findMany({ where: { targetId }, select: { action: true, actorUserId: true, meta: true } });
const applies = (membershipId: string) => db.auditLog.count({ where: { action: "pen.apply", targetId: membershipId } });
const notices = (userId: string, titleKey: string) => db.notification.findMany({ where: { userId, titleKey }, select: { title: true, body: true, titleKey: true, titleVars: true, bodyKey: true, bodyVars: true, meta: true, url: true } });
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (error) {
    return error;
  }
  return null;
};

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

/**
 * How many sessions wait behind the holder, directly or behind another waiter, read again every 50 ms until `want` do,
 * `over()` says the waiting is over, or ten seconds pass.
 */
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

/** Whether a promise has settled, read without waiting for it. */
function watch(p: Promise<unknown>): () => boolean {
  let settled = false;
  p.then(() => (settled = true), () => (settled = true));
  return () => settled;
}

const ELEVEN_DIGITS = /\d{11}/;

beforeAll(async () => {
  // Checked by the operator, so that decision 0013's limit is not what any case meets.
  ids.school = (await db.school.create({ data: { name: `${PREFIX} School`, slug: `zz-pentx-${STAMP}`, code: `ZPX${TAIL.slice(-6)}`, contactEmail: `zz-pentx-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", verifiedAt: new Date(), isTestFixture: true }, select: { id: true } })).id;
  ids.admin = await user("Admin");
  ids.head = await user("Head");
  ids.parent = await user("Parent");
  ids.other = await user("Other Holder");
  await db.membership.create({ data: { userId: ids.admin, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" } });
  await db.membership.create({ data: { userId: ids.head, schoolId: ids.school, role: "PRINCIPAL", status: "ACTIVE" } });
  admin = ctxOf(ids.admin, "ADMIN");
  head = ctxOf(ids.head, "PRINCIPAL");
  parent = ctxOf(ids.parent, "PARENT");
});

afterAll(async () => {
  if (ids.school) await db.school.deleteMany({ where: { id: ids.school } });
  await db.user.deleteMany({ where: { email: { contains: `-${STAMP}@test.invalid` }, name: { startsWith: PREFIX } } });
  await db.$disconnect();
});

describe("a PEN correction is applied only where the account still holds the number it corrects; one whose number has changed is closed, and the office and the family are told", () => {
  it("a first yes on a correction whose account's PEN has changed since the ask was made closes it: withdrawn, logged, the office and the family told, and no PEN in any of it", async () => {
    const [a, b, c] = [pen(), pen(), pen()];
    const p = await pupil("S1", a);
    const id = await ask(p.membershipId, a, b);
    await db.user.update({ where: { id: p.userId }, data: { penNumber: c } });
    const error = await refusal(decidePenChange(head, id, { approve: true }));
    expect(error).toBeInstanceOf(RuleRefusal);
    expect(error).toMatchObject({ key: "pupilRecord.penChangeStale", status: 409 });
    expect((error as RuleRefusal).field).toBeUndefined();
    expect(await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true, principalDecidedAt: true, decisionReason: true } })).toEqual({ status: "WITHDRAWN", principalDecidedAt: null, decisionReason: null });
    const log = await rows(id);
    expect(log.map((r) => r.action)).toEqual(["pen.stale"]);
    expect(log[0]!.actorUserId).toBe(ids.head);
    expect(JSON.parse(log[0]!.meta)).toEqual({ as: "principal", requestId: id });
    expect(await applies(p.membershipId)).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: p.userId }, select: { penNumber: true } })).penNumber).toBe(c);
    expect((await db.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId: p.membershipId }, select: { penNumber: true } })).penNumber).toBe(a);
    for (const who of [ids.admin!, ids.parent!]) {
      const told = await notices(who, "pupilRecord.notifPenStale");
      expect(told, `${who === ids.admin ? "the proposer" : "the guardian"} is told once`).toHaveLength(1);
      expect(told[0]).toMatchObject({ bodyKey: "pupilRecord.notifPenStaleBody" });
      expect(JSON.parse(told[0]!.titleVars)).toEqual({ name: `${PREFIX} Pupil S1` });
      expect(JSON.parse(told[0]!.bodyVars)).toEqual({ name: `${PREFIX} Pupil S1` });
      expect(JSON.stringify(told[0])).not.toMatch(ELEVEN_DIGITS);
      expect(told[0]!.body).not.toContain("ZZ digits swapped");
    }
  });

  it("a correction whose account's PEN has changed is closed as such even where another account holds the number it would give", async () => {
    const [a, x, c] = [pen(), pen(), pen()];
    await db.user.update({ where: { id: ids.other! }, data: { penNumber: x } });
    try {
      const p = await pupil("S2", a);
      const id = await ask(p.membershipId, a, x, true);
      await db.user.update({ where: { id: p.userId }, data: { penNumber: c } });
      const error = await refusal(decidePenChange(parent, id, { approve: true }));
      expect(error).toMatchObject({ key: "pupilRecord.penChangeStale", status: 409 });
      expect((await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true } })).status).toBe("WITHDRAWN");
      expect((await rows(id)).map((r) => r.action)).toEqual(["pen.stale"]);
    } finally {
      await db.user.update({ where: { id: ids.other! }, data: { penNumber: null } });
    }
  });

  it("a correction that names no number it corrects is never applied, and is closed at a yes", async () => {
    const b = pen();
    const p = await pupil("S3", null);
    const id = await ask(p.membershipId, null, b);
    const error = await refusal(decidePenChange(parent, id, { approve: true }));
    expect(error).toMatchObject({ key: "pupilRecord.penChangeStale", status: 409 });
    expect((await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true, guardianDecidedAt: true } }))).toEqual({ status: "WITHDRAWN", guardianDecidedAt: null });
    expect((await db.user.findUniqueOrThrow({ where: { id: p.userId }, select: { penNumber: true } })).penNumber).toBeNull();
    expect((await rows(id)).map((r) => JSON.parse(r.meta))).toEqual([{ as: "guardian", requestId: id }]);
  });

  it("a no on a correction whose account's PEN has changed settles it as rejected (a guard)", async () => {
    const [a, b, c] = [pen(), pen(), pen()];
    const p = await pupil("S4", a);
    const id = await ask(p.membershipId, a, b);
    await db.user.update({ where: { id: p.userId }, data: { penNumber: c } });
    const answered = await decidePenChange(head, id, { approve: false, reason: "ZZ not this one" });
    expect(answered.status).toBe("REJECTED");
    expect((await rows(id)).map((r) => r.action)).toEqual(["pen.decide"]);
    expect(await notices(ids.admin!, "pupilRecord.notifPenRejected")).not.toHaveLength(0);
  });

  it("a yes on a correction whose account has been joined into another is refused with the general sentence, and nothing is closed or saved", async () => {
    const [a, b] = [pen(), pen()];
    const p = await pupil("S5", a);
    const keeper = await user("Keeper S5");
    await db.user.update({ where: { id: p.userId }, data: { mergedIntoUserId: keeper } });
    const id = await ask(p.membershipId, a, b, true);
    const error = await refusal(decidePenChange(parent, id, { approve: true }));
    expect(error).toMatchObject({ key: "common.tryAgain", status: 409 });
    expect(await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true, guardianDecidedAt: true } })).toEqual({ status: "PENDING", guardianDecidedAt: null });
    expect(await rows(id)).toEqual([]);
    expect(await applies(p.membershipId)).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: p.userId }, select: { penNumber: true } })).penNumber).toBe(a);
  });

  it("a last yes whose new number another account holds is refused as taken on no field, and saves no approval", async () => {
    const [a, x] = [pen(), pen()];
    await db.user.update({ where: { id: ids.other! }, data: { penNumber: x } });
    try {
      const p = await pupil("T1", a);
      const id = await ask(p.membershipId, a, x, true);
      const error = await refusal(decidePenChange(parent, id, { approve: true }));
      expect(error).toMatchObject({ key: "pupilRecord.penTaken", status: 409 });
      expect((error as RuleRefusal).field).toBeUndefined();
      expect(await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true, principalApproved: true, guardianDecidedAt: true } })).toEqual({ status: "PENDING", principalApproved: true, guardianDecidedAt: null });
      expect(await rows(id)).toEqual([]);
      expect(await applies(p.membershipId)).toBe(0);
    } finally {
      await db.user.update({ where: { id: ids.other! }, data: { penNumber: null } });
    }
  });

  it("proposing again while an open correction's account's PEN has changed replaces that correction with one from the number the account holds", async () => {
    const [a, b, c] = [pen(), pen(), pen()];
    const p = await pupil("S6", a);
    const first = await proposePenChange(admin, p.membershipId, { toPen: b, reason: "ZZ first" });
    await db.user.update({ where: { id: p.userId }, data: { penNumber: c } });
    const again = await proposePenChange(admin, p.membershipId, { toPen: b, reason: "ZZ again" });
    expect(again.id).not.toBe(first.id);
    expect(again).toMatchObject({ fromPen: c, toPen: b, status: "PENDING" });
    expect((await db.penChangeRequest.findUniqueOrThrow({ where: { id: first.id }, select: { status: true } })).status).toBe("WITHDRAWN");
  });
});

describe("the account's PEN is written on the condition that it holds the number named", () => {
  it("a number is written only where the account holds the number named, none where none is named, and a refusal says which condition failed", async () => {
    const [z, y, x] = [pen(), pen(), pen()];
    const holder = await user("Condition", { penNumber: z });
    const now = async () => (await db.user.findUniqueOrThrow({ where: { id: holder }, select: { penNumber: true } })).penNumber;
    expect(await refusal(assignPen(holder, x, { holds: y }))).toMatchObject({ key: "pupilRecord.penChangedMeanwhile", status: 409 });
    expect(await now()).toBe(z);
    expect(await refusal(assignPen(holder, x, { holds: null }))).toMatchObject({ key: "pupilRecord.penChangedMeanwhile", status: 409 });
    expect(await now()).toBe(z);
    await assignPen(holder, x, { holds: z });
    expect(await now()).toBe(x);
    await assignPen(holder, null, {});
    expect(await now()).toBeNull();
    await assignPen(holder, y, { holds: null });
    expect(await now()).toBe(y);
    const missing = await refusal(assignPen(`zz-pentx-missing-${STAMP}`, x, { holds: null }));
    expect(missing).not.toBeInstanceOf(RuleRefusal);
    expect(String(missing)).toContain("assignPen: there is no account");
  });
});

describe("decisions, withdrawals and proposals at the same moment", () => {
  it("the same side's last yes sent twice at once applies the correction once, with one log row and one notice to each person", async () => {
    const [a, b] = [pen(), pen()];
    const p = await pupil("D", a);
    const id = await ask(p.membershipId, a, b, true);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "PenChangeRequest" WHERE id = ${id} FOR UPDATE`);
    let one: Promise<unknown> = Promise.resolve();
    let two: Promise<unknown> = Promise.resolve();
    try {
      one = decidePenChange(parent, id, { approve: true });
      two = decidePenChange(parent, id, { approve: true });
      one.catch(() => undefined);
      two.catch(() => undefined);
      expect(await waitBehind(lock.pid, 2), "both yeses wait on the ask").toBe(2);
    } finally {
      await lock.release();
    }
    const answers = (await Promise.all([one, two])) as { status: string }[];
    expect(answers.map((x) => x.status)).toEqual(["APPLIED", "APPLIED"]);
    expect(await applies(p.membershipId)).toBe(1);
    expect(await notices(ids.admin!, "pupilRecord.notifPenApplied").then((n) => n.filter((x) => x.url?.endsWith(p.membershipId)))).toHaveLength(1);
    expect(await notices(ids.parent!, "pupilRecord.notifPenApplied").then((n) => n.filter((x) => x.url?.endsWith(p.membershipId)))).toHaveLength(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: p.userId }, select: { penNumber: true } })).penNumber).toBe(b);
  });

  it("the head's yes and the guardian's at the same moment apply the correction once (a guard)", async () => {
    const [a, b] = [pen(), pen()];
    const p = await pupil("H", a);
    const id = await ask(p.membershipId, a, b);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "PenChangeRequest" WHERE id = ${id} FOR UPDATE`);
    let one: Promise<unknown> = Promise.resolve();
    let two: Promise<unknown> = Promise.resolve();
    try {
      one = decidePenChange(head, id, { approve: true });
      two = decidePenChange(parent, id, { approve: true });
      one.catch(() => undefined);
      two.catch(() => undefined);
      expect(await waitBehind(lock.pid, 2), "both yeses wait on the ask").toBe(2);
    } finally {
      await lock.release();
    }
    await Promise.all([one, two]);
    expect((await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true } })).status).toBe("APPLIED");
    expect(await applies(p.membershipId)).toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: p.userId }, select: { penNumber: true } })).penNumber).toBe(b);
  });

  it("a withdrawal sent while the last yes is applying leaves the correction applied, answers it as applied and writes no withdrawal", async () => {
    const [a, b] = [pen(), pen()];
    const p = await pupil("W", a);
    const id = await ask(p.membershipId, a, b, true);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${p.userId} FOR UPDATE`);
    let deciding: Promise<unknown> = Promise.resolve();
    let withdrawing: Promise<unknown> = Promise.resolve();
    let waited = 0;
    try {
      deciding = decidePenChange(parent, id, { approve: true });
      deciding.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1), "the last yes waits on the account").toBe(1);
      withdrawing = withdrawPenChange(admin, id);
      withdrawing.catch(() => undefined);
      waited = await waitBehind(lock.pid, 2, watch(withdrawing));
    } finally {
      await lock.release();
    }
    expect(((await deciding) as { status: string }).status).toBe("APPLIED");
    expect(((await withdrawing) as { status: string }).status).toBe("APPLIED");
    expect((await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true } })).status).toBe("APPLIED");
    expect((await rows(id)).map((r) => r.action)).not.toContain("pen.withdraw");
    expect(waited, "the withdrawal waited behind the last yes").toBe(2);
  });

  it("two corrections of one account's PEN decided at the same moment: one applies, and the other, whose number the account then no longer holds, is closed and its people told", async () => {
    const [a, b, c] = [pen(), pen(), pen()];
    const p = await pupil("R", a);
    // Two asks open at once for one pupil, written straight into the fixture.
    const first = await ask(p.membershipId, a, b, true);
    const second = await ask(p.membershipId, a, c, true);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${p.userId} FOR UPDATE`);
    let one: Promise<unknown> = Promise.resolve();
    let two: Promise<unknown> = Promise.resolve();
    try {
      one = decidePenChange(parent, first, { approve: true });
      two = decidePenChange(parent, second, { approve: true });
      one.catch(() => undefined);
      two.catch(() => undefined);
      expect(await waitBehind(lock.pid, 2), "both last yeses wait on the account").toBe(2);
    } finally {
      await lock.release();
    }
    const outcomes = await Promise.allSettled([one, two]);
    const applied = outcomes.flatMap((o, i) => (o.status === "fulfilled" && (o.value as { status: string }).status === "APPLIED" ? [i] : []));
    expect(applied, "one correction applies").toHaveLength(1);
    const closed = 1 - applied[0]!;
    expect((outcomes[closed] as PromiseRejectedResult).reason).toMatchObject({ key: "pupilRecord.penChangeStale", status: 409 });
    const [appliedId, closedId] = applied[0] === 0 ? [first, second] : [second, first];
    expect((await db.user.findUniqueOrThrow({ where: { id: p.userId }, select: { penNumber: true } })).penNumber).toBe(applied[0] === 0 ? b : c);
    expect((await db.penChangeRequest.findUniqueOrThrow({ where: { id: appliedId }, select: { status: true } })).status).toBe("APPLIED");
    expect((await db.penChangeRequest.findUniqueOrThrow({ where: { id: closedId }, select: { status: true } })).status).toBe("WITHDRAWN");
    expect((await rows(closedId)).map((r) => r.action)).toEqual(["pen.stale"]);
    expect(await applies(p.membershipId)).toBe(1);
    expect((await notices(ids.admin!, "pupilRecord.notifPenStale")).filter((n) => n.url?.endsWith(p.membershipId))).toHaveLength(1);
  });

  it("a proposal sent while the last yes is applying leaves that correction applied and replaces nothing", async () => {
    const [a, b, d] = [pen(), pen(), pen()];
    const p = await pupil("Q", a);
    const id = await ask(p.membershipId, a, b, true);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${p.userId} FOR UPDATE`);
    let deciding: Promise<unknown> = Promise.resolve();
    let proposing: Promise<unknown> = Promise.resolve();
    let waited = 0;
    try {
      deciding = decidePenChange(parent, id, { approve: true });
      deciding.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1), "the last yes waits on the account").toBe(1);
      proposing = proposePenChange(admin, p.membershipId, { toPen: d, reason: "ZZ another" });
      proposing.catch(() => undefined);
      waited = await waitBehind(lock.pid, 2, watch(proposing));
    } finally {
      await lock.release();
    }
    expect(((await deciding) as { status: string }).status).toBe("APPLIED");
    const proposed = (await proposing) as { id: string };
    expect((await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true } })).status).toBe("APPLIED");
    const logged = await db.auditLog.findFirstOrThrow({ where: { action: "pen.propose", targetId: p.membershipId }, select: { meta: true } });
    expect(JSON.parse(logged.meta)).toMatchObject({ requestId: proposed.id, replaced: null });
    expect(waited, "the proposal waited behind the last yes").toBe(2);
  });

  it("a correction whose new number another correction puts on another account at the same moment is refused as taken on no field, and saves no approval", async () => {
    const [a1, a2, x] = [pen(), pen(), pen()];
    const p1 = await pupil("P1", a1);
    const p2 = await pupil("P2", a2);
    const first = await ask(p1.membershipId, a1, x, true);
    const second = await ask(p2.membershipId, a2, x, true);
    // The first correction's write of the record waits on this lock, its number written on the first account and not
    // yet committed; the second, judged meanwhile, finds the number on no account and writes it.
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "PupilRecord" WHERE "studentMembershipId" = ${p1.membershipId} FOR UPDATE`);
    let one: Promise<unknown> = Promise.resolve();
    let two: Promise<unknown> = Promise.resolve();
    let waited = 0;
    try {
      one = decidePenChange(parent, first, { approve: true });
      one.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1), "the first correction waits on the record").toBe(1);
      two = decidePenChange(parent, second, { approve: true });
      two.catch(() => undefined);
      waited = await waitBehind(lock.pid, 2, watch(two));
    } finally {
      await lock.release();
    }
    expect(((await one) as { status: string }).status).toBe("APPLIED");
    const error = await refusal(two);
    expect(error).toMatchObject({ key: "pupilRecord.penTaken", status: 409 });
    expect((error as RuleRefusal).field).toBeUndefined();
    expect(await db.penChangeRequest.findUniqueOrThrow({ where: { id: second }, select: { status: true, guardianDecidedAt: true } })).toEqual({ status: "PENDING", guardianDecidedAt: null });
    expect((await db.user.findUniqueOrThrow({ where: { id: p2.userId }, select: { penNumber: true } })).penNumber).toBe(a2);
    expect(await rows(second)).toEqual([]);
    expect(await applies(p2.membershipId)).toBe(0);
    expect(waited, "the second correction waited on the first's number").toBe(2);
  });

  it("a yes waiting on the correction while the pupil leaves is refused as the pupil having left, and saves no approval", async () => {
    const [a, b] = [pen(), pen()];
    const p = await pupil("L", a);
    const id = await ask(p.membershipId, a, b, true);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "PenChangeRequest" WHERE id = ${id} FOR UPDATE`);
    let deciding: Promise<unknown> = Promise.resolve();
    try {
      deciding = decidePenChange(parent, id, { approve: true });
      deciding.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1), "the yes waits on the correction").toBe(1);
      await db.membership.update({ where: { id: p.membershipId }, data: { leftAt: new Date() } });
    } finally {
      await lock.release();
    }
    expect(await refusal(deciding)).toMatchObject({ key: "pupilRecord.penChangePupilLeft", status: 409 });
    expect(await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true, guardianDecidedAt: true } })).toEqual({ status: "PENDING", guardianDecidedAt: null });
    expect(await rows(id)).toEqual([]);
    expect((await db.user.findUniqueOrThrow({ where: { id: p.userId }, select: { penNumber: true } })).penNumber).toBe(a);
  });

  it("a guardian's yes waiting on the correction while the guardian's link ends is refused, and saves no approval", async () => {
    const [a, b] = [pen(), pen()];
    const p = await pupil("E", a);
    const id = await ask(p.membershipId, a, b, true);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "PenChangeRequest" WHERE id = ${id} FOR UPDATE`);
    let deciding: Promise<unknown> = Promise.resolve();
    try {
      deciding = decidePenChange(parent, id, { approve: true });
      deciding.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1), "the yes waits on the correction").toBe(1);
      await db.guardianship.updateMany({ where: { parentUserId: ids.parent!, studentMembershipId: p.membershipId }, data: { status: "REVOKED" } });
    } finally {
      await lock.release();
    }
    expect(await refusal(deciding)).toMatchObject({ key: "pupilRecord.penChangeNotFound" });
    expect(await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true, guardianDecidedAt: true } })).toEqual({ status: "PENDING", guardianDecidedAt: null });
    expect(await rows(id)).toEqual([]);
    expect((await db.user.findUniqueOrThrow({ where: { id: p.userId }, select: { penNumber: true } })).penNumber).toBe(a);
  });

  it("a yes waiting on a correction that the other side's yes closes, its number no longer the account's, is told that it was closed, and nobody is told a second time", async () => {
    const [a, b, c] = [pen(), pen(), pen()];
    const p = await pupil("C1", a);
    const id = await ask(p.membershipId, a, b);
    // The account's PEN has changed since the ask was made.
    await db.user.update({ where: { id: p.userId }, data: { penNumber: c } });
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "User" WHERE id = ${p.userId} FOR UPDATE`);
    let first: Promise<unknown> = Promise.resolve();
    let second: Promise<unknown> = Promise.resolve();
    let waited = 0;
    try {
      first = decidePenChange(head, id, { approve: true });
      first.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1), "the head's yes waits on the account").toBe(1);
      second = decidePenChange(parent, id, { approve: true });
      second.catch(() => undefined);
      waited = await waitBehind(lock.pid, 2, watch(second));
    } finally {
      await lock.release();
    }
    expect([await refusal(first), await refusal(second)]).toMatchObject([{ key: "pupilRecord.penChangeStale", status: 409 }, { key: "pupilRecord.penChangeStale", status: 409 }]);
    expect(waited, "the guardian's yes waited behind the head's").toBe(2);
    expect((await rows(id)).map((r) => r.action)).toEqual(["pen.stale"]);
    expect((await notices(ids.admin!, "pupilRecord.notifPenStale")).filter((n) => n.url?.endsWith(p.membershipId))).toHaveLength(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: p.userId }, select: { penNumber: true } })).penNumber).toBe(c);
  });

  it("a yes waiting on a correction that the office takes back is answered with the correction as it stands (a guard)", async () => {
    const [a, b] = [pen(), pen()];
    const p = await pupil("C2", a);
    const id = await ask(p.membershipId, a, b);
    // The holder takes the ask back in its own transaction, and holds the ask's row until the case lets it go.
    const lock = await hold((tx) => tx.penChangeRequest.update({ where: { id }, data: { status: "WITHDRAWN" } }));
    let deciding: Promise<unknown> = Promise.resolve();
    try {
      deciding = decidePenChange(head, id, { approve: true });
      deciding.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1), "the yes waits on the correction").toBe(1);
    } finally {
      await lock.release();
    }
    expect(((await deciding) as { status: string }).status).toBe("WITHDRAWN");
    expect(await rows(id)).toEqual([]);
  });

  it("a guardian's no waiting on the correction while the guardian's link becomes the school's own stand-in's is to be given again, and settles nothing", async () => {
    const [a, b] = [pen(), pen()];
    const p = await pupil("C3", a);
    const id = await ask(p.membershipId, a, b);
    const lock = await hold((tx) => tx.$queryRaw`SELECT id FROM "PenChangeRequest" WHERE id = ${id} FOR UPDATE`);
    let deciding: Promise<unknown> = Promise.resolve();
    try {
      deciding = decidePenChange(parent, id, { approve: false, reason: "ZZ no" });
      deciding.catch(() => undefined);
      expect(await waitBehind(lock.pid, 1), "the no waits on the correction").toBe(1);
      await db.guardianship.updateMany({ where: { parentUserId: ids.parent!, studentMembershipId: p.membershipId }, data: { relation: "SCHOOL" } });
    } finally {
      await lock.release();
    }
    expect(await refusal(deciding)).toMatchObject({ key: "common.tryAgain", status: 409 });
    expect(await db.penChangeRequest.findUniqueOrThrow({ where: { id }, select: { status: true, guardianDecidedAt: true } })).toEqual({ status: "PENDING", guardianDecidedAt: null });
    expect(await rows(id)).toEqual([]);
  });
});
