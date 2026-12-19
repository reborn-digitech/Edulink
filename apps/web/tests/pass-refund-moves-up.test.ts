/**
 * A REFUND MOVES WAITING PLANS UP (decision 0012 point 30; src/lib/pass-orders.ts refundPassOrder and
 * markPassRefundFailed, src/lib/person-plans.ts moveUpAfterRefund and putBackPassEntitlements).
 *
 * After the refund's claim, every later unrevoked Student or Teacher plan of the holder, bought or given, moves up by
 * the time the refunded purchase had left, start and end alike, so none is shortened; a refund the gateway refuses, or
 * reports failed later, puts the purchase back after the holder's latest plan of that kind for that same time; the
 * claim and the put-backs take the holder's lock. An Expert refund stays as it was (point 16).
 *
 * The refund's log row (operator.pass.refund) says how many waiting plans moved up, and the row of a refund reported
 * failed later (pass.refund.failed) how many of the holder's plans the purchase was put back behind, where it was
 * placed anew. A refund the gateway refuses puts the pass back only where its own statement put the order back: the
 * case of that makes its state by a write of its own on its own order, through a stand-in at the gateway's refund
 * (its state from vi.hoisted, the real module handed through) that acts for the one armed payment, once, and is armed
 * in no other case.
 *
 * The move reckons the time left from the refunded purchase's unrevoked rows: the last group's cases revoke rows of
 * the purchase itself by hand, one or all, before a refund, and hold where the plans behind it then stand.
 *
 * Every case has a person of its own and fixed days in 2027, so each window can be held to the millisecond: one month
 * from 10 January is 31 days, from 10 February 28, from 10 March 31. Under the devbox gateway, as the database's owner
 * (tests/setup.ts). The sale's details and prices come from setPassSaleForTests, the invoice series is this file's own
 * prefix (Q and a letter, which no other suite's series uses), and every row is a ZZ row of this file's, removed after.
 */
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { PLATFORM_FEATURES } from "@edulink/contracts";
import { setFeaturesForTests } from "@/lib/platform-features";
import { grantPlan, revokeEntitlement, setActivePlansForTests } from "@/lib/person-plans";
import { confirmPassCheckout, markPassRefundFailed, openPassCheckout, refundPassOrder, setPassSaleForTests } from "@/lib/pass-orders";
import type { CompanyDetails } from "@/lib/gig-payments";
import { signSeatCheckout } from "@/lib/gig-gateway";
import type { ActiveContext } from "@/lib/session";

/**
 * The refund stood in for, one case's: its payment, what is done once before the gateway is asked for it, and how
 * often that was done. Armed by that case alone; every other refund goes to the real module untouched.
 */
const STOOD_IN = vi.hoisted(() => ({ payment: "", act: null as null | (() => Promise<unknown>), acted: 0 }));

vi.mock("@/lib/gig-gateway", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/gig-gateway")>();
  return {
    ...real,
    refundSeat: async (...args: Parameters<typeof real.refundSeat>) => {
      if (STOOD_IN.act && STOOD_IN.payment !== "" && args[0] === STOOD_IN.payment) {
        const act = STOOD_IN.act;
        STOOD_IN.payment = "";
        STOOD_IN.act = null;
        await act();
        STOOD_IN.acted += 1;
      }
      return real.refundSeat(...args);
    },
  };
});

const db = new PrismaClient();
const STAMP = Date.now();
const DAY = 86_400_000;
const PREFIX = String.fromCharCode(81, 65 + (STAMP % 26));
const COMPANY: CompanyDetails = { legalName: "ZZ Shalaghar Refund Test Private Limited", gstin: "27AAACZ1234A1Z5", address: "ZZ 3 Test Road, Pune", stateCode: "27", sacCode: "998431", invoicePrefix: PREFIX, gstPercent: 18, missing: [] };
const PRICES = { STUDENT: { monthly: 9_900, yearly: 99_900 }, TEACHER: { monthly: 19_900, yearly: 199_900 }, EXPERT: { monthly: 49_900, yearly: 499_900 } };

/** Noon in India on a day of 2027. */
const at = (monthDay: string) => new Date(`2027-${monthDay}T06:30:00.000Z`);
const JAN10 = at("01-10");
const JAN11 = at("01-11");
const JAN12 = at("01-12");

let schoolId = "";
const id: Record<string, string> = {};
const member: Record<string, string> = {};
const email = (key: string) => `zz-passm-${key}-${STAMP}@test.invalid`;
const ctx = (key: string, role: ActiveContext["role"], school: string | null, flags: { isSuperuser?: boolean } = {}): ActiveContext =>
  ({ sessionId: "test", membershipId: member[key] ?? null, schoolId: school, role, user: { id: id[key]!, name: `ZZ ${key}`, preferredName: null, email: email(key), avatarKey: null, isMinor: false, isSuperuser: Boolean(flags.isSuperuser), isAppAdmin: false } }) as ActiveContext;
const teacher = (key: string) => ctx(key, "TEACHER", schoolId);
const expert = (key: string) => ctx(key, "EXPERT", null);
const operator = () => ctx("operator", null, null, { isSuperuser: true });
const TEACHERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen"] as const;
const EXPERTS = ["xone", "xtwo", "xthree", "xfour"] as const;
let seq = 0;

async function paidPass(who: ActiveContext, plan: "TEACHER" | "EXPERT", now: Date): Promise<string> {
  const opened = await openPassCheckout(who, { plan, period: "MONTH" }, now);
  if (!opened.ok) throw new Error(`checkout refused: ${opened.errorKey}`);
  const payment = `pay_zzpassm${STAMP}${(seq += 1)}`;
  const done = await confirmPassCheckout(who, { orderId: opened.order.id, gatewayPaymentId: payment, signature: signSeatCheckout(opened.checkout.orderId, payment) }, now);
  expect(done.outcome).toBe("settled");
  return opened.order.id;
}

const gift = async (key: string, now: Date) => grantPlan(operator(), { email: email(key), plan: "TEACHER", months: 1 }, now);

/** One plan's rows as windows: [start, end, revoked] for each row, sorted. */
async function rowsOf(where: { orderId: string } | { userId: string; source: "GRANT" }) {
  const rows = await db.entitlement.findMany({ where, orderBy: [{ validFrom: "asc" }, { feature: "asc" }] });
  return rows.map((r) => ({ id: r.id, from: r.validFrom.getTime(), to: r.validTo.getTime(), revoked: r.revokedAt !== null }));
}
/** The window a set of unrevoked rows shares, failing where they do not share one. */
function shared(rows: { from: number; to: number; revoked: boolean }[]): { from: number; to: number } {
  const open = rows.filter((r) => !r.revoked);
  expect(open.length).toBeGreaterThan(0);
  expect(new Set(open.map((r) => `${r.from}:${r.to}`)).size).toBe(1);
  return { from: open[0]!.from, to: open[0]!.to };
}

/** The meta of the one log row of `action` that each order has, in the orders' own order. */
async function metaOf(action: string, orders: string[]): Promise<Record<string, unknown>[]> {
  const rows = await db.auditLog.findMany({ where: { action, targetId: { in: orders } }, select: { targetId: true, meta: true } });
  expect(rows.map((row) => row.targetId).sort()).toEqual([...orders].sort());
  return orders.map((order) => JSON.parse(rows.find((row) => row.targetId === order)!.meta) as Record<string, unknown>);
}

/** The distinct windows of the unrevoked rows, as "MM-DD~MM-DD", sorted; each start and end must be noon in India. */
function spans(rows: { from: number; to: number; revoked: boolean }[]): string[] {
  const day = (ms: number) => {
    const iso = new Date(ms).toISOString();
    expect(iso.endsWith("T06:30:00.000Z"), iso).toBe(true);
    return iso.slice(5, 10);
  };
  return [...new Set(rows.filter((row) => !row.revoked).map((row) => `${day(row.from)}~${day(row.to)}`))].sort();
}

/** Makes the gateway refuse: a key id with no sealed secret (gig-gateway.ts platformAccount), as pass-orders-refusals.test.ts does. */
function gatewayDown(): () => void {
  vi.stubEnv("GATEWAY_PLATFORM_KEY_ID", "rzp_test_zzrefundhalfset");
  vi.stubEnv("GATEWAY_PLATFORM_SECRET_ENC", "");
  const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
  return () => {
    quiet.mockRestore();
    vi.unstubAllEnvs();
  };
}

/**
 * Holds the holder's lock (person-plans.ts lockHolderPlan's key) in a transaction of the test's own while `act` runs,
 * and reports whether `act` came to wait on it before `done` said it had finished; then lets the lock go and waits
 * for `act`.
 */
async function waitsForHolderLock<T>(userId: string, plan: string, act: () => Promise<T>, done: () => Promise<boolean>): Promise<{ waited: boolean; result: T }> {
  const key = `plan-window:${userId}:${plan}`;
  let running: Promise<T> | null = null;
  let waited = false;
  await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${key}))`;
      running = act();
      running.catch(() => undefined);
      for (let i = 0; i < 200; i += 1) {
        const rows = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND objsubid = 1 AND objid::bigint = (hashtext(${key})::bigint & 4294967295)`;
        if ((rows[0]?.n ?? 0) > 0) {
          waited = true;
          break;
        }
        if (await done()) break;
        await new Promise((r) => setTimeout(r, 50));
      }
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
  return { waited, result: await running! };
}

beforeAll(async () => {
  process.env.FEES_SECRET_KEY ??= randomBytes(32).toString("base64");
  setPassSaleForTests({ company: COMPANY, prices: PRICES });
  setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
  // Enabled for its teachers, as the sale asks (decision 0012, decision 3).
  schoolId = (await db.school.create({ data: { name: `ZZ PassM School ${STAMP}`, slug: `zz-passm-${STAMP}`, code: `ZPM${String(STAMP).slice(-6)}`, contactEmail: `zz-passm-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, teacherPlanOpen: true }, select: { id: true } })).id;
  const person = async (key: string, role: string | null, flags: Record<string, unknown> = {}) => {
    id[key] = (await db.user.create({ data: { name: `ZZ PassM ${key} ${STAMP}`, email: email(key), isTestFixture: true, ...flags }, select: { id: true } })).id;
    if (role) member[key] = (await db.membership.create({ data: { userId: id[key]!, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  };
  for (const key of TEACHERS) await person(key, "TEACHER");
  for (const key of EXPERTS) await person(key, null);
  await person("operator", null, { isSuperuser: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
  setPassSaleForTests({ company: COMPANY, prices: PRICES });
});

afterAll(async () => {
  setPassSaleForTests(null);
  setActivePlansForTests([]);
  const people = Object.values(id);
  const orders = (await db.passOrder.findMany({ where: { OR: [{ userId: { in: people } }, { payerUserId: { in: people } }] }, select: { id: true } })).map((o) => o.id);
  await db.passInvoice.deleteMany({ where: { passOrderId: { in: orders } } });
  await db.passOrder.deleteMany({ where: { id: { in: orders } } });
  await db.entitlement.deleteMany({ where: { userId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { targetId: { in: [...orders, ...people, ...Object.values(member)] } }] } });
  await db.school.deleteMany({ where: { id: schoolId } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a refund moves the plans waiting behind it up", () => {
  it("a purchase running, a second waiting and a gift behind it, the first refunded: the second starts at the refund, the gift follows, neither shorter, the gift keeping its 31 days across February", async () => {
    const first = await paidPass(teacher("one"), "TEACHER", JAN10);
    const second = await paidPass(teacher("one"), "TEACHER", JAN11);
    await gift("one", JAN11);
    expect(shared(await rowsOf({ orderId: second }))).toEqual({ from: at("02-10").getTime(), to: at("03-10").getTime() });
    expect(shared(await rowsOf({ userId: id.one!, source: "GRANT" }))).toEqual({ from: at("03-10").getTime(), to: at("04-10").getTime() });
    const r = await refundPassOrder(operator(), first, JAN12);
    if (!r.ok) throw new Error(r.errorKey);
    // The first had 29 days left (12 January to 10 February): the second moves up by them and keeps its 28 days...
    expect(shared(await rowsOf({ orderId: second }))).toEqual({ from: JAN12.getTime(), to: at("02-09").getTime() });
    // ...and the gift follows it with its 31 days, 9 February to 12 March, where a month reckoned again from 9 February would end on 9 March.
    expect(shared(await rowsOf({ userId: id.one!, source: "GRANT" }))).toEqual({ from: at("02-09").getTime(), to: at("03-12").getTime() });
    // The refunded purchase's own rows end at the refund, their days as they were.
    const own = await rowsOf({ orderId: first });
    expect(own.every((row) => row.revoked && row.from === JAN10.getTime() && row.to === at("02-10").getTime())).toBe(true);
  }, 30_000);

  it("the gateway refuses the refund: the first purchase is back after the gift, for the 29 days it had left, the order PAID", async () => {
    const first = await paidPass(teacher("two"), "TEACHER", JAN10);
    const second = await paidPass(teacher("two"), "TEACHER", JAN11);
    await gift("two", JAN11);
    const restore = gatewayDown();
    const r = await refundPassOrder(operator(), first, JAN12);
    restore();
    expect(r).toEqual({ ok: false, errorKey: "passes.refuseGatewayDown" });
    expect(await db.passOrder.findUniqueOrThrow({ where: { id: first } })).toMatchObject({ status: "PAID", refundedAt: null, refundedByUserId: null });
    expect(shared(await rowsOf({ orderId: second }))).toEqual({ from: JAN12.getTime(), to: at("02-09").getTime() });
    expect(shared(await rowsOf({ userId: id.two!, source: "GRANT" }))).toEqual({ from: at("02-09").getTime(), to: at("03-12").getTime() });
    const own = await rowsOf({ orderId: first });
    expect(own.every((row) => !row.revoked)).toBe(true);
    expect(shared(own)).toEqual({ from: at("03-12").getTime(), to: at("03-12").getTime() + 29 * DAY });
  }, 30_000);

  it("the gateway reports the refund failed later: the same, the order PAID again", async () => {
    const first = await paidPass(teacher("three"), "TEACHER", JAN10);
    const second = await paidPass(teacher("three"), "TEACHER", JAN11);
    await gift("three", JAN11);
    const r = await refundPassOrder(operator(), first, JAN12);
    if (!r.ok) throw new Error(r.errorKey);
    const refundId = (await db.passOrder.findUniqueOrThrow({ where: { id: first } })).gatewayRefundId!;
    expect(await markPassRefundFailed(refundId, `ZZ zzpassm${STAMP} bank refused`, at("01-14"))).toBe(true);
    expect(await db.passOrder.findUniqueOrThrow({ where: { id: first } })).toMatchObject({ status: "PAID", refundedAt: null, gatewayRefundId: null });
    expect(shared(await rowsOf({ orderId: second }))).toEqual({ from: JAN12.getTime(), to: at("02-09").getTime() });
    const own = await rowsOf({ orderId: first });
    expect(own.every((row) => !row.revoked)).toBe(true);
    expect(shared(own)).toEqual({ from: at("03-12").getTime(), to: at("03-12").getTime() + 29 * DAY });
  }, 30_000);

  it("a waiting plan one of whose rows was revoked moves only what is unrevoked", async () => {
    const first = await paidPass(teacher("four"), "TEACHER", JAN10);
    await gift("four", JAN11);
    const before = await rowsOf({ userId: id.four!, source: "GRANT" });
    expect(before.length).toBeGreaterThan(1);
    const cut = before[0]!;
    await revokeEntitlement(operator(), cut.id, JAN11);
    const r = await refundPassOrder(operator(), first, JAN12);
    if (!r.ok) throw new Error(r.errorKey);
    const after = await rowsOf({ userId: id.four!, source: "GRANT" });
    expect(after.find((row) => row.id === cut.id)).toMatchObject({ revoked: true, from: at("02-10").getTime(), to: at("03-10").getTime() });
    expect(after.filter((row) => row.id !== cut.id).every((row) => !row.revoked && row.from === JAN12.getTime() && row.to === at("02-09").getTime())).toBe(true);
  }, 30_000);

  it("a running plan, a waiting purchase refunded, a gift behind it: the gift starts where the running plan ends", async () => {
    await gift("five", JAN10);
    const waiting = await paidPass(teacher("five"), "TEACHER", JAN11);
    await gift("five", JAN11);
    const r = await refundPassOrder(operator(), waiting, JAN12);
    if (!r.ok) throw new Error(r.errorKey);
    const gifts = await rowsOf({ userId: id.five!, source: "GRANT" });
    const windows = [...new Set(gifts.map((row) => `${row.from}:${row.to}`))];
    // The running gift as it was; the later one moved up by the purchase's whole 28 days, keeping its 31.
    expect(windows).toEqual([`${JAN10.getTime()}:${at("02-10").getTime()}`, `${at("02-10").getTime()}:${at("03-13").getTime()}`]);
  }, 30_000);
});

describe("the holder's lock", () => {
  it("the refund's claim waits for the holder's lock", async () => {
    const order = await paidPass(teacher("six"), "TEACHER", JAN10);
    const status = async () => (await db.passOrder.findUniqueOrThrow({ where: { id: order } })).status;
    const seen: string[] = [];
    const { waited, result } = await waitsForHolderLock(
      id.six!,
      "TEACHER",
      async () => {
        const r = await refundPassOrder(operator(), order, JAN12);
        return r;
      },
      async () => {
        const s = await status();
        seen.push(s);
        return s !== "PAID";
      },
    );
    expect(waited).toBe(true);
    expect(seen.every((s) => s === "PAID")).toBe(true);
    expect(result.ok).toBe(true);
    expect(await status()).toBe("REFUNDED");
  }, 30_000);

  it("a refund reported failed later is put back under the holder's lock", async () => {
    const order = await paidPass(teacher("seven"), "TEACHER", JAN10);
    const r = await refundPassOrder(operator(), order, JAN12);
    if (!r.ok) throw new Error(r.errorKey);
    const refundId = (await db.passOrder.findUniqueOrThrow({ where: { id: order } })).gatewayRefundId!;
    const status = async () => (await db.passOrder.findUniqueOrThrow({ where: { id: order } })).status;
    const { waited, result } = await waitsForHolderLock(id.seven!, "TEACHER", () => markPassRefundFailed(refundId, `ZZ zzpassm${STAMP} bank refused`, at("01-14")), async () => (await status()) !== "REFUNDED");
    expect(waited).toBe(true);
    expect(result).toBe(true);
    expect(await status()).toBe("PAID");
  }, 30_000);
});

describe("what stays as it was", () => {
  it("a refund with nothing waiting revokes the purchase's rows, their days as they were", async () => {
    const order = await paidPass(teacher("eight"), "TEACHER", JAN10);
    const r = await refundPassOrder(operator(), order, JAN12);
    if (!r.ok) throw new Error(r.errorKey);
    const own = await rowsOf({ orderId: order });
    expect(r.revoked).toBe(own.length);
    expect(own.every((row) => row.revoked && row.from === JAN10.getTime() && row.to === at("02-10").getTime())).toBe(true);
    expect(await db.entitlement.count({ where: { userId: id.eight!, revokedAt: null } })).toBe(0);
  }, 30_000);

  it("an Expert refund leaves the Expert plan waiting behind it where it was", async () => {
    const first = await paidPass(expert("xone"), "EXPERT", JAN10);
    const second = await paidPass(expert("xone"), "EXPERT", JAN11);
    const r = await refundPassOrder(operator(), first, JAN12);
    if (!r.ok) throw new Error(r.errorKey);
    expect(shared(await rowsOf({ orderId: second }))).toEqual({ from: at("02-10").getTime(), to: at("03-10").getTime() });
  }, 30_000);

  it("an Expert refund the gateway refuses opens the purchase again with its own days", async () => {
    const first = await paidPass(expert("xtwo"), "EXPERT", JAN10);
    const second = await paidPass(expert("xtwo"), "EXPERT", JAN11);
    const restore = gatewayDown();
    const r = await refundPassOrder(operator(), first, JAN12);
    restore();
    expect(r).toEqual({ ok: false, errorKey: "passes.refuseGatewayDown" });
    expect(await db.passOrder.findUniqueOrThrow({ where: { id: first } })).toMatchObject({ status: "PAID" });
    const own = await rowsOf({ orderId: first });
    expect(own.every((row) => !row.revoked)).toBe(true);
    expect(shared(own)).toEqual({ from: JAN10.getTime(), to: at("02-10").getTime() });
    expect(shared(await rowsOf({ orderId: second }))).toEqual({ from: at("02-10").getTime(), to: at("03-10").getTime() });
  }, 30_000);
});

describe("what the log rows say", () => {
  it("the refund's log row says how many waiting plans moved up, and holds no date: two where a second purchase and a gift wait behind the first, none where nothing waits, none for an Expert refund", async () => {
    const first = await paidPass(teacher("nine"), "TEACHER", JAN10);
    const second = await paidPass(teacher("nine"), "TEACHER", JAN11);
    await gift("nine", JAN11);
    // A waiting plan is more than one row, so a count of the rows moved is not a count of the plans.
    expect((await rowsOf({ orderId: second })).length).toBeGreaterThan(1);
    const alone = await paidPass(teacher("ten"), "TEACHER", JAN10);
    const expertFirst = await paidPass(expert("xthree"), "EXPERT", JAN10);
    await paidPass(expert("xthree"), "EXPERT", JAN11);
    for (const order of [first, alone, expertFirst]) {
      const r = await refundPassOrder(operator(), order, JAN12);
      if (!r.ok) throw new Error(r.errorKey);
    }
    const meta = await metaOf("operator.pass.refund", [first, alone, expertFirst]);
    expect(meta.map((m) => m.movedUp), "moved up").toEqual([2, 0, 0]);
    // No date: each row holds these keys and no other.
    for (const m of meta) expect(Object.keys(m).sort()).toEqual(["holderUserId", "movedUp", "payerUserId", "plan", "revoked", "totalPaise"]);
  }, 30_000);

  it("the log row of a refund reported failed later says how many of the holder's plans the purchase was put back behind: two where a second purchase and a gift stand before it", async () => {
    const first = await paidPass(teacher("twelve"), "TEACHER", JAN10);
    const second = await paidPass(teacher("twelve"), "TEACHER", JAN11);
    await gift("twelve", JAN11);
    // A plan is more than one row, so a count of the rows before the purchase is not a count of the plans.
    expect((await rowsOf({ orderId: second })).length).toBeGreaterThan(1);
    const r = await refundPassOrder(operator(), first, JAN12);
    if (!r.ok) throw new Error(r.errorKey);
    const refundId = (await db.passOrder.findUniqueOrThrow({ where: { id: first } })).gatewayRefundId!;
    expect(await markPassRefundFailed(refundId, `ZZ zzpassm${STAMP} bank refused`, at("01-14"))).toBe(true);
    const [meta] = await metaOf("pass.refund.failed", [first]);
    expect([meta!.behind], "put back behind").toEqual([2]);
    expect(Object.keys(meta!).sort()).toEqual(["behind", "gatewayRefundId", "reason"]);
    // The purchase stands where the gift ends, for the 29 days it had left.
    expect(shared(await rowsOf({ orderId: first }))).toEqual({ from: at("03-12").getTime(), to: at("03-12").getTime() + 29 * DAY });
  }, 30_000);

  it("the log row of an Expert refund reported failed later holds no such figure, the pass open again as it was", async () => {
    const order = await paidPass(expert("xfour"), "EXPERT", JAN10);
    const r = await refundPassOrder(operator(), order, JAN12);
    if (!r.ok) throw new Error(r.errorKey);
    const refundId = (await db.passOrder.findUniqueOrThrow({ where: { id: order } })).gatewayRefundId!;
    expect(await markPassRefundFailed(refundId, `ZZ zzpassm${STAMP} bank refused`, at("01-14"))).toBe(true);
    const [meta] = await metaOf("pass.refund.failed", [order]);
    expect("behind" in meta!, "the key behind is on the row").toBe(false);
    expect(Object.keys(meta!).sort()).toEqual(["gatewayRefundId", "reason"]);
    const own = await rowsOf({ orderId: order });
    expect(own.every((row) => !row.revoked)).toBe(true);
    expect(shared(own)).toEqual({ from: JAN10.getTime(), to: at("02-10").getTime() });
  }, 30_000);
});

describe("a refused refund's put-back", () => {
  it("a refund the gateway refuses, on an order that is no longer REFUNDED when its answer comes, puts nothing back", async () => {
    const order = await paidPass(teacher("eleven"), "TEACHER", JAN10);
    const payment = (await db.passOrder.findUniqueOrThrow({ where: { id: order } })).gatewayPaymentId;
    if (!order || !payment) throw new Error("no order or payment of the case's own to stand in for");
    const before = STOOD_IN.acted;
    // When the gateway is asked for this payment's refund, the order is first set PAID by the case's own write, on its
    // own order's id: the state that the put-back's statement then meets is of the case's making.
    STOOD_IN.payment = payment;
    STOOD_IN.act = () => db.passOrder.update({ where: { id: order }, data: { status: "PAID" } });
    const restore = gatewayDown();
    let r: Awaited<ReturnType<typeof refundPassOrder>> | null = null;
    try {
      r = await refundPassOrder(operator(), order, JAN12);
    } finally {
      restore();
      STOOD_IN.payment = "";
      STOOD_IN.act = null;
    }
    const rows = await db.entitlement.findMany({ where: { orderId: order } });
    const ended = rows.length > 0 && rows.every((row) => row.revokedAt?.getTime() === JAN12.getTime());
    expect([STOOD_IN.acted - before, ended], "the stand-in acted; the pass's rows still ended").toEqual([1, true]);
    expect(r).toEqual({ ok: false, errorKey: "passes.refuseGatewayDown" });
    // The rows keep their days, and the order is as that write left it, the refund's claim still on it.
    expect(rows.every((row) => row.validFrom.getTime() === JAN10.getTime() && row.validTo.getTime() === at("02-10").getTime())).toBe(true);
    const after = await db.passOrder.findUniqueOrThrow({ where: { id: order } });
    expect([after.status, after.refundedAt?.getTime(), after.refundedByUserId]).toEqual(["PAID", JAN12.getTime(), id.operator]);
  }, 30_000);
});

describe("rows of the refunded purchase revoked by hand", () => {
  /**
   * A purchase on 10 January and a gift behind it; one row of the purchase revoked on its own; the purchase's refund
   * refused on 12 January, so that the gift has moved up and the purchase's other rows stand behind it; a second gift.
   */
  async function putBackWithARowRevoked(key: (typeof TEACHERS)[number]) {
    const purchase = await paidPass(teacher(key), "TEACHER", JAN10);
    await gift(key, JAN11);
    const cut = (await rowsOf({ orderId: purchase }))[0]!;
    await revokeEntitlement(operator(), cut.id, JAN11);
    const restore = gatewayDown();
    const refused = await refundPassOrder(operator(), purchase, JAN12);
    restore();
    expect(refused).toEqual({ ok: false, errorKey: "passes.refuseGatewayDown" });
    await gift(key, JAN12);
    expect(spans(await rowsOf({ orderId: purchase }))).toEqual(["02-09~03-10"]);
    expect(spans(await rowsOf({ userId: id[key]!, source: "GRANT" }))).toEqual(["01-12~02-09", "03-10~04-10"]);
    return { purchase, cut };
  }

  it("a purchase one of whose rows was revoked on its own, put back after a refund the gateway refused and refunded again: the plan given behind it moves up by the time the purchase has left", async () => {
    const { purchase, cut } = await putBackWithARowRevoked("thirteen");
    const r = await refundPassOrder(operator(), purchase, at("01-13"));
    if (!r.ok) throw new Error(r.errorKey);
    // The purchase had 29 days left (9 February to 10 March): the second gift moves up by them, after the first.
    expect(spans(await rowsOf({ userId: id.thirteen!, source: "GRANT" })), "the gifts after the second refund").toEqual(["01-12~02-09", "02-09~03-12"]);
    const own = await rowsOf({ orderId: purchase });
    expect(own.every((row) => row.revoked)).toBe(true);
    expect(own.find((row) => row.id === cut.id)).toMatchObject({ from: JAN10.getTime(), to: at("02-10").getTime() });
    expect(r.revoked).toBe(own.length - 1);
  }, 30_000);

  it("a second purchase one of whose rows was revoked on its own, moved up by the first's refund and then refunded: the plan behind it moves up to that refund", async () => {
    const first = await paidPass(teacher("fourteen"), "TEACHER", JAN10);
    const second = await paidPass(teacher("fourteen"), "TEACHER", JAN11);
    await gift("fourteen", JAN11);
    const cut = (await rowsOf({ orderId: second }))[0]!;
    await revokeEntitlement(operator(), cut.id, JAN11);
    const one = await refundPassOrder(operator(), first, JAN12);
    if (!one.ok) throw new Error(one.errorKey);
    // The second purchase's other rows moved up to the first's refund, the gift behind them.
    expect(spans(await rowsOf({ orderId: second }))).toEqual(["01-12~02-09"]);
    expect(spans(await rowsOf({ userId: id.fourteen!, source: "GRANT" }))).toEqual(["02-09~03-12"]);
    const two = await refundPassOrder(operator(), second, at("01-13"));
    if (!two.ok) throw new Error(two.errorKey);
    // The second purchase had 27 days left, 13 January to 9 February: the gift moves up by them.
    expect(spans(await rowsOf({ userId: id.fourteen!, source: "GRANT" })), "the gift after both refunds").toEqual(["01-13~02-13"]);
    const [meta] = await metaOf("operator.pass.refund", [second]);
    expect(meta!.movedUp).toBe(1);
  }, 30_000);

  it("a purchase every row of which was revoked by hand, then refunded: nothing moves, and the refund's log row says none moved", async () => {
    const purchase = await paidPass(teacher("fifteen"), "TEACHER", JAN10);
    for (const row of await rowsOf({ orderId: purchase })) await revokeEntitlement(operator(), row.id, JAN11);
    await gift("fifteen", JAN11);
    await gift("fifteen", JAN11);
    expect(spans(await rowsOf({ userId: id.fifteen!, source: "GRANT" }))).toEqual(["01-11~02-11", "02-11~03-11"]);
    const r = await refundPassOrder(operator(), purchase, JAN12);
    if (!r.ok) throw new Error(r.errorKey);
    expect(spans(await rowsOf({ userId: id.fifteen!, source: "GRANT" })), "the two gifts after the refund").toEqual(["01-11~02-11", "02-11~03-11"]);
    const [meta] = await metaOf("operator.pass.refund", [purchase]);
    expect([meta!.revoked, meta!.movedUp].join(" ")).toBe("0 0");
  }, 30_000);

  it("a purchase every row of which was revoked by hand, with two plans behind it: a refund the gateway refuses moves nothing, and neither does the refund pressed again", async () => {
    const purchase = await paidPass(teacher("sixteen"), "TEACHER", JAN10);
    await gift("sixteen", JAN11);
    await gift("sixteen", JAN11);
    for (const row of await rowsOf({ orderId: purchase })) await revokeEntitlement(operator(), row.id, JAN11);
    const restore = gatewayDown();
    const refused = await refundPassOrder(operator(), purchase, at("01-14"));
    restore();
    expect(spans(await rowsOf({ userId: id.sixteen!, source: "GRANT" })), "the two gifts after the refused refund").toEqual(["02-10~03-10", "03-10~04-10"]);
    expect(refused).toEqual({ ok: false, errorKey: "passes.refuseGatewayDown" });
    expect((await db.passOrder.findUniqueOrThrow({ where: { id: purchase } })).status).toBe("PAID");
    const again = await refundPassOrder(operator(), purchase, at("01-15"));
    if (!again.ok) throw new Error(again.errorKey);
    expect(spans(await rowsOf({ userId: id.sixteen!, source: "GRANT" })), "the two gifts after the second").toEqual(["02-10~03-10", "03-10~04-10"]);
    const [meta] = await metaOf("operator.pass.refund", [purchase]);
    expect([meta!.revoked, meta!.movedUp].join(" ")).toBe("0 0");
  }, 30_000);

  it("a purchase put back after a refused refund and then ended by hand, row by row, refunded again: nothing moves", async () => {
    const { purchase } = await putBackWithARowRevoked("seventeen");
    for (const row of await rowsOf({ orderId: purchase })) if (!row.revoked) await revokeEntitlement(operator(), row.id, JAN12);
    const r = await refundPassOrder(operator(), purchase, at("01-13"));
    if (!r.ok) throw new Error(r.errorKey);
    expect(spans(await rowsOf({ userId: id.seventeen!, source: "GRANT" })), "the gifts after the refund pressed again").toEqual(["01-12~02-09", "03-10~04-10"]);
    const [meta] = await metaOf("operator.pass.refund", [purchase]);
    expect([meta!.revoked, meta!.movedUp].join(" ")).toBe("0 0");
  }, 30_000);
});
