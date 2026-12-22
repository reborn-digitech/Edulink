/**
 * The school's Shalaghar subscription and the premium add-on, phase 2 (decision 0010 parts 1 to 3; the brief of 21
 * November 2026, version 3): our offer, each school's terms and premium switches, the bulk change, a payment recorded,
 * and the office's read-only card, through their doors and their library (src/lib/school-terms.ts, recordPayment in
 * src/lib/subscriptions.ts). Nothing opens or closes here: no school's premium covers anyone (decision 0012, decision 1).
 *
 * This suite's own ZZ schools (named with its stamp), each with an office and a head and a newest count of pupils, and
 * a college; an operator and a teacher of its own. Our offer is one platform row: it is read before the suite and put
 * back after it (deleted if there was none), so an interrupted run is the only way to leave it changed. Every clean-up
 * is scoped to this suite's schools and people.
 *
 * Premium is billed only while its plan is asked for (the owner's "Not billed until then", C3 and C3a). No plan is asked
 * for in the suites unless a case names one (setActivePlansForTests), and each case's are dropped after it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { OFFER_START, PRICE_MAX_PAISE, bulkBodySchema, paysPaise, renewalFrom, type FreeMonths, type SubscriptionStatus } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies } from "../tests/stubs/next-headers";
import { listSubscriptions, readOffer, readSchoolTerms, setSchoolTerms, bulkTerms, updateOffer } from "@/lib/school-terms";
import { formatPaise } from "@edulink/i18n";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { createPartner, listPartners, recordPayment, setSubscription } from "@/lib/subscriptions";
import { setActivePlansForTests } from "@/lib/person-plans";
import { setFeaturesForTests } from "@/lib/platform-features";
import { PLATFORM_FEATURES } from "@edulink/contracts";
import { GET as offerGet, PUT as offerPut } from "@/app/api/v1/operator/offer/route";
import { GET as listGet } from "@/app/api/v1/operator/subscriptions/route";
import { POST as bulkPost } from "@/app/api/v1/operator/subscriptions/bulk/route";
import { GET as termsGet, PUT as termsPut } from "@/app/api/v1/operator/schools/[schoolId]/terms/route";
import { POST as paymentPost } from "@/app/api/v1/operator/schools/[schoolId]/payment/route";
import { POST as subscriptionPost } from "@/app/api/v1/operator/schools/[schoolId]/subscription/route";
import { GET as officeGet } from "@/app/api/v1/office/subscription/route";
import { holdOfferLock, removeLeftOffer, triedAndRolledBack } from "./suite-offer";

const db = new PrismaClient();
const STAMP = Date.now();
const PREFIX = `ZZ Premium ${STAMP}`;
const MONTH = new Date().toISOString().slice(0, 7);
// Days are the schools' own (C1b): every school here keeps Asia/Kolkata's day, so the suite reckons in it too.
const TODAY = todayKey("Asia/Kolkata", new Date());
const day = (offset: number) => addDaysToKey(TODAY, offset);
const at = (key: string) => new Date(`${key}T00:00:00.000Z`);
/**
 * Our offer is the platform's one row. The offer section works from the owner's starting values and writes that row, so
 * it runs only where there is none, and each case that writes it removes it again; where the platform has prices of its
 * own it is skipped, and says so. Every other case reckons its figures from the offer as it stands, so it runs either way.
 * A row a killed run of this suite left (saved by one of its own ZZ operators, no run holding the suites' lock) is removed
 * first, as tests/setup.ts removes it at the start of any run (tests/suite-offer.ts; the review's D-1 and D-2).
 */
await removeLeftOffer(db);
const platformOffer = await db.schoolOffer.findUnique({ where: { id: "offer" }, select: { updatedAt: true } });
if (platformOffer) console.warn("[api-v1-operator-subscriptions] the platform's offer is saved on this database: the offer section, which writes that row and assumes the starting values, is skipped");
const offerSection = platformOffer ? describe.skip : describe;
/** What a part pays at our price as it stands: the figures the cases below expect for a school that follows it. */
async function ours() {
  const offer = await readOffer();
  return { offer, subscription: paysPaise(offer.subscriptionPricePaise, offer.subscriptionDiscountBps), premium: paysPaise(offer.premiumPricePaise, offer.premiumDiscountBps) };
}
/** A write the database must refuse, tried in a transaction that always rolls back (the review's D-4): nothing of it can stay. */
async function refusedWithin(write: (tx: Prisma.TransactionClient) => Promise<unknown>, check: RegExp): Promise<void> {
  const outcome = await triedAndRolledBack(db, write);
  expect(outcome instanceof Error ? outcome.message : String(outcome)).toMatch(check);
}

/** The held transaction's own backend, so that only the call it blocks can let a race case go on (the review's D-6). */
async function pidOf(tx: Pick<PrismaClient, "$queryRaw">): Promise<number> {
  const [row] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
  return row!.pid;
}
/**
 * Resolves once a backend on this database waits on a lock the held transaction `pid` holds: the call under test is at its
 * write, behind that transaction. Another process's lock wait cannot pass for it (the suite's rows are its own, stamped).
 */
async function blockedBy(pid: number): Promise<void> {
  if (pid < 0) throw new Error("the held transaction ended before it held anything");
  for (let i = 0; i < 200; i += 1) {
    const [row] = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE datname = current_database() AND ${pid}::int = ANY (pg_blocking_pids(pid))`;
    if (Number(row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`nothing waited behind backend ${pid} within five seconds`);
}

const ids = { operator: "", teacher: "", follow: "", discount: "", ownPrice: "", notSet: "", college: "", paused: "", trial: "", due: "", receipted: "", again: "", clock: "", gone: "", zone: "", window: "", pStudents: "", pTeachers: "", pBoth: "", pNotSet: "", pCollege: "", race: "", bulk: "", stale: "", hoopoe: "", ibis: "", jacana: "", kite: "", lark: "", heron: "", egret: "", myna: "", nightjar: "", osprey: "" };
const office: Record<string, string[]> = {};
/** The suite's own schools: our offer's moves and notices are kept to them (updateOffer's scope), never the database's. */
const scope = () => ({ schoolIds: Object.values(ids).filter((id, i) => i >= 2 && id) });

const P = "http://localhost/api/v1";
const get = (path: string) => new Request(`${P}${path}`);
const send = (method: "POST" | "PUT", path: string, body: unknown) => new Request(`${P}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (schoolId: string) => ({ params: Promise.resolve({ schoolId }) });

async function as(who: "OPERATOR" | "TEACHER" | "OFFICE", schoolId?: string): Promise<ActiveContext> {
  __resetCookies();
  if (who === "OPERATOR") await createSession(ids.operator);
  else if (who === "TEACHER") await createSession(ids.teacher, { schoolId: ids.follow, role: "TEACHER" });
  else await createSession(office[schoolId!]![0]!, { schoolId: schoolId!, role: "ADMIN" });
  return (await getSession())!;
}

async function school(tag: string, data: Record<string, unknown> = {}, pupils = 412) {
  const suffix = `${STAMP}`.slice(-6) + tag.slice(0, 2).toUpperCase();
  const row = await db.school.create({
    data: { name: `${PREFIX} ${tag}`, slug: `zz-premium-${tag.toLowerCase()}-${STAMP}`, code: `ZP${suffix}`, contactEmail: `zz-premium-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", ...data },
    select: { id: true },
  });
  await db.usageSample.create({ data: { schoolId: row.id, month: MONTH, pupils, messages: 0, storageMb: 0, activeUsers: 0 } });
  const people: string[] = [];
  for (const role of ["ADMIN", "PRINCIPAL"] as const) {
    const user = await db.user.create({ data: { name: `${PREFIX} ${tag} ${role}`, email: `zz-premium-${tag.toLowerCase()}-${role.toLowerCase()}-${STAMP}@test.invalid` }, select: { id: true } });
    await db.membership.create({ data: { userId: user.id, schoolId: row.id, role, status: "ACTIVE" } });
    people.push(user.id);
  }
  office[row.id] = people;
  return row.id;
}

beforeAll(async () => {
  ids.operator = (await db.user.create({ data: { name: `${PREFIX} Operator`, email: `zz-premium-operator-${STAMP}@test.invalid`, isSuperuser: true }, select: { id: true } })).id;
  const set = { termsSetAt: new Date(), subscriptionStatus: "TRIAL", subscriptionStartsAt: at(day(-10)), subscriptionDueAt: at(day(170)) };
  ids.follow = await school("Follow", { ...set, premiumStudents: true });
  ids.discount = await school("Discount", { ...set, subscriptionDiscountBps: 2_000 });
  ids.ownPrice = await school("OwnPrice", { ...set, subscriptionPricePaise: 12_000 });
  ids.notSet = await school("NotSet", { subscriptionStatus: "ACTIVE", subscriptionStartsAt: at(day(-300)), subscriptionDueAt: at(day(65)) });
  ids.college = await school("College", { ...set, kind: "COLLEGE" }, 900);
  ids.paused = await school("Paused", { ...set, subscriptionStatus: "SUSPENDED" });
  // The correction of a mistaken onboarding (C1): two schools with nothing recorded as paid, as tests/subscriptions.test.ts
  // :187 has one (a trial renewing twenty days on), and two that have paid before.
  ids.trial = await school("Trial", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at(day(-10)), subscriptionDueAt: at(day(20)) });
  ids.due = await school("Due", { subscriptionStatus: "DUE", subscriptionStartsAt: at(day(-40)), subscriptionDueAt: at(day(-3)) });
  ids.receipted = await school("Receipted", { subscriptionStatus: "DUE", subscriptionStartsAt: at(day(-400)), subscriptionDueAt: at(day(-5)), subscriptionPaidAt: at(day(-370)) });
  ids.again = await school("Again", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at(day(-400)), subscriptionDueAt: at(day(30)), subscriptionPaidAt: at(day(-370)) });
  ids.clock = await school("Clock", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at(day(-10)), subscriptionDueAt: at(day(20)) });
  // A school that left, its terms set and following our price: its figure moves, but it is neither told nor counted.
  ids.gone = await school("Gone", { ...set, subscriptionStatus: "ENDED" });
  // C1b's school, on fixed days either side of midnight in Kolkata.
  ids.zone = await school("Zone", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at("2026-11-01"), subscriptionDueAt: at("2027-05-01") });
  // C1c's renewal filters: thirty days from 22 November in Kolkata reach 22 December.
  ids.window = await school("Window", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at("2026-11-01"), subscriptionDueAt: at("2026-12-22") });
  // C3's schools, premium on and billed only while its plan is asked for; their own ₹120, so our subscription's moves pass them by.
  ids.pStudents = await school("PStudents", { ...set, subscriptionPricePaise: 12_000, premiumStudents: true });
  ids.pTeachers = await school("PTeachers", { ...set, subscriptionPricePaise: 12_000, premiumTeachers: true });
  ids.pBoth = await school("PBoth", { ...set, subscriptionPricePaise: 12_000, premiumStudents: true, premiumTeachers: true });
  // Premium on and terms not set: no bill at all, and that reason first (C3a).
  ids.pNotSet = await school("PNotSet", { subscriptionStatus: "ACTIVE", subscriptionStartsAt: at(day(-300)), subscriptionDueAt: at(day(65)), premiumStudents: true });
  // A college with Students premium on and no tier chosen: no subscription figure, so no bill, and not in the totals.
  ids.pCollege = await school("PCollege", { ...set, kind: "COLLEGE", premiumStudents: true }, 900);
  // B-1 of the review of 21 November 2026: an unpaid trial whose renewal has passed, corrected while a payment is recorded.
  ids.race = await school("Race", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at(day(-10)), subscriptionDueAt: at(day(-1)) });
  // B-2: terms not set, every part ours, for the bulk "our prices" that sets them the first time.
  ids.bulk = await school("Bulk", { subscriptionStatus: "ACTIVE", subscriptionStartsAt: at(day(-300)), subscriptionDueAt: at(day(65)) });
  // A correction drawn before a payment and sent after it: an unpaid trial that no other case pays.
  ids.stale = await school("Stale", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at(day(-10)), subscriptionDueAt: at(day(170)) });
  ids.teacher = (await db.user.create({ data: { name: `${PREFIX} Teacher`, email: `zz-premium-teacher-${STAMP}@test.invalid` }, select: { id: true } })).id;
  await db.membership.create({ data: { userId: ids.teacher, schoolId: ids.follow, role: "TEACHER", status: "ACTIVE" } });
});

// No plan asked for unless a case names one, as in every suite (person-plans.ts setActivePlansForTests).
afterEach(() => setActivePlansForTests([]));

afterAll(async () => {
  __resetCookies();
  const schools = Object.values(ids).filter((id, i) => i >= 2 && id);
  const users = [ids.operator, ids.teacher, ...Object.values(office).flat()].filter(Boolean);
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { targetId: { in: schools } }, { actorUserId: { in: users } }] } });
  // The row this suite wrote, and only that: a row another hand saved meanwhile is the platform's. Before the operator goes,
  // so that a run killed here leaves a row tests/setup.ts can still tell for this suite's.
  await db.schoolOffer.deleteMany({ where: { id: "offer", updatedByUserId: ids.operator } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

const expectFrom = (t: { termsSetAt: string | null; premiumStudents: boolean; premiumTeachers: boolean; subscription: unknown; premium: unknown; note: string | null }) =>
  ({ termsSetAt: t.termsSetAt, premiumStudents: t.premiumStudents, premiumTeachers: t.premiumTeachers, subscription: t.subscription, premium: t.premium, note: t.note }) as never;

/** A school's standing as a corrections form reads it, the corrections body's expect: the status, the start, the renewal and the paid day. */
async function standingOf(id: string): Promise<{ status: SubscriptionStatus | null; startsAt: string | null; dueAt: string | null; paidAt: string | null }> {
  const row = await db.school.findUniqueOrThrow({ where: { id }, select: { subscriptionStatus: true, subscriptionStartsAt: true, subscriptionDueAt: true, subscriptionPaidAt: true } });
  const dayOf = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;
  return { status: row.subscriptionStatus as SubscriptionStatus | null, startsAt: dayOf(row.subscriptionStartsAt), dueAt: dayOf(row.subscriptionDueAt), paidAt: dayOf(row.subscriptionPaidAt) };
}

describe("the doors are the operator's, and the office's card its own", () => {
  it("a teacher meets no door of the operator's; signed out, none", async () => {
    await as("TEACHER");
    for (const res of [await offerGet(), await listGet(get("/operator/subscriptions")), await termsGet(get(`/operator/schools/${ids.follow}/terms`), params(ids.follow))]) expect(res.status, "a teacher").toBeGreaterThanOrEqual(400);
    __resetCookies();
    expect((await offerGet()).status).toBe(401);
  });
  it("the office reads its own card: both parts, free until, renews on, recording open", async () => {
    setActivePlansForTests(["STUDENT"]);
    await as("OFFICE", ids.follow);
    const res = await officeGet();
    expect(res.status).toBe(200);
    const card = await res.json();
    const now = await ours();
    expect(card).toMatchObject({ termsSet: true, subscriptionFigure: { paysPaise: now.subscription, source: "OURS" }, premium: { students: true, teachers: false, figure: { paysPaise: now.premium }, billed: true, notBilled: null }, freeUntil: day(170), renewsOn: day(170), state: "FREE", recording: { paused: false, since: null } });
  });
});

offerSection("our offer: the owner's starting values until the first save", () => {
  // Our offer's row across processes (the review's D-1): this section writes it, so it runs only while it holds the suites'
  // advisory lock; beside another run's offer section it skips, touching nothing (tests/suite-offer.ts).
  let holds = false;
  let lock: ReturnType<typeof holdOfferLock> | null = null;
  beforeAll(async () => {
    lock = holdOfferLock(db);
    holds = await lock.taken;
    // Loudly (the coordinating session's remark on D-1): a skipped offer section is not a verified one, and the verify stops on it.
    if (!holds) console.warn("\n!!! [api-v1-operator-subscriptions] OFFER SECTION SKIPPED: another run is in its offer section on this database. Its five cases are NOT verified by this run.\n");
  });
  afterAll(async () => {
    await lock?.release();
  });
  it("GET answers the starting values, ₹100 and ₹50, six months free", async (c) => {
    if (!holds) c.skip();
    await as("OPERATOR");
    const res = await offerGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.offer).toMatchObject({ subscription: { pricePaise: OFFER_START.subscriptionPricePaise, discountBps: 0 }, premium: { pricePaise: OFFER_START.premiumPricePaise, discountBps: 0 }, freeMonths: 6, starting: true, updatedAt: null });
  });
  it("a preview of ₹120 moves the school that follows and the one on its own discount, not the one on its own price or with terms not set, and writes nothing", async (c) => {
    if (!holds) c.skip();
    const ctx = await as("OPERATOR");
    const body = { subscription: { pricePaise: 12_000, discountBps: 0 }, premium: { pricePaise: 5_000, discountBps: 0 }, freeMonths: 6, studentsByDefault: true, teachersByDefault: false, reason: "ZZ preview", expect: { updatedAt: null }, preview: true };
    const result = await updateOffer(ctx, body, new Date(), scope());
    if ("ok" in result) throw new Error(result.errorKey);
    const mine = result.moves.map((m) => [m.schoolId, m.part, m.beforePaise, m.afterPaise]);
    expect(mine).toEqual(expect.arrayContaining([[ids.follow, "SUBSCRIPTION", 10_000, 12_000], [ids.discount, "SUBSCRIPTION", 8_000, 9_600]]));
    for (const id of [ids.ownPrice, ids.notSet, ids.college]) expect(mine.map((m) => m[0])).not.toContain(id);
    // The scope holds: no school but the suite's is in the answer.
    expect(result.moves.every((m) => scope().schoolIds.includes(m.schoolId))).toBe(true);
    // The paused school's and the ended one's figures move too, but the year's difference counts what the totals count
    // (rule 8: live, terms set, Trial, Active or Due), and an ended school is not told: the office and head of three.
    expect(mine.map((m) => m[0])).toEqual(expect.arrayContaining([ids.paused, ids.gone]));
    expect(result.yearDeltaPaise).toBe(412 * 2_000 + 412 * 1_600);
    expect(result.told).toBe(6);
    expect(await db.schoolOffer.findUnique({ where: { id: "offer" } })).toBeNull();
    expect(await db.auditLog.count({ where: { action: "operator.offer.update", actorUserId: ids.operator } })).toBe(0);
  });
  it("the door's preview answers 200 and writes nothing", async (c) => {
    if (!holds) c.skip();
    await as("OPERATOR");
    const body = { subscription: { pricePaise: 12_000, discountBps: 0 }, premium: { pricePaise: 5_000, discountBps: 0 }, freeMonths: 6, studentsByDefault: true, teachersByDefault: false, reason: "ZZ preview", expect: { updatedAt: null }, preview: true };
    const res = await offerPut(send("PUT", "/operator/offer", body));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ preview: true, offer: { subscription: { pricePaise: 12_000 } } });
    expect(await db.schoolOffer.findUnique({ where: { id: "offer" } })).toBeNull();
  });
  it("two first saves at once: one is saved, the other refused by name, never overwritten", async (c) => {
    if (!holds) c.skip();
    const ctx = await as("OPERATOR");
    const body = { subscription: { pricePaise: 12_000, discountBps: 0 }, premium: { pricePaise: 5_000, discountBps: 0 }, freeMonths: 6, studentsByDefault: true, teachersByDefault: false, reason: `ZZ second hand ${STAMP}`, expect: { updatedAt: null } };
    try {
      // The other hand's save, held open: the row exists, uncommitted, while this save reaches its write.
      let release!: () => void;
      let taken!: (pid: number) => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const holder = new Promise<number>((resolve) => (taken = resolve));
      const other = db.$transaction(async (tx) => {
        await tx.schoolOffer.create({ data: { id: "offer", subscriptionPricePaise: 11_000, premiumPricePaise: 5_000, updatedByUserId: ids.operator } });
        taken(await pidOf(tx));
        await held;
      }, { timeout: 20_000 });
      const pid = await Promise.race([holder, other.then(() => -1)]);
      const saving = updateOffer(ctx, body, new Date(), scope());
      // Released only once the save is waiting at its write behind this very transaction (D-6), so the case tests the
      // write's own comparison.
      await blockedBy(pid);
      release();
      await other;
      expect(await saving).toEqual({ ok: false, errorKey: "root.offerChangedMeanwhile" });
      expect((await db.schoolOffer.findUniqueOrThrow({ where: { id: "offer" } })).subscriptionPricePaise).toBe(11_000);
    } finally {
      await db.schoolOffer.deleteMany({ where: { id: "offer", updatedByUserId: ids.operator } });
    }
  });
  it("a stale offer is refused by name; the save writes the row, one audit row, and tells the moved schools' office and head, not an ended school's; GET answers it among the last changes; a save against the version another hand is saving is refused when that one commits", async (c) => {
    if (!holds) c.skip();
    const ctx = await as("OPERATOR");
    const body = { subscription: { pricePaise: 12_000, discountBps: 0 }, premium: { pricePaise: 5_000, discountBps: 0 }, freeMonths: 6, studentsByDefault: true, teachersByDefault: false, reason: `ZZ new prices ${STAMP}` };
    // The suite's prices stand for this case alone (the review's D-2): the row is removed after it, as there was none before.
    try {
      expect(await updateOffer(ctx, { ...body, expect: { updatedAt: "2026-01-01T00:00:00.000Z" } }, new Date(), scope())).toEqual({ ok: false, errorKey: "root.offerChangedMeanwhile" });
      const saved = await updateOffer(ctx, { ...body, expect: { updatedAt: null } }, new Date(), scope());
      expect(saved).toMatchObject({ preview: false, told: 6 });
      expect((await readOffer()).subscriptionPricePaise).toBe(12_000);
      expect(await db.auditLog.count({ where: { action: "operator.offer.update", actorUserId: ids.operator, schoolId: null } })).toBe(1);
      const told = async (id: string) => db.notification.count({ where: { userId: { in: office[id] }, titleKey: "notifTitle.schoolTermsChanged" } });
      expect([await told(ids.follow), await told(ids.discount), await told(ids.paused)]).toEqual([2, 2, 2]);
      expect([await told(ids.ownPrice), await told(ids.notSet), await told(ids.gone)]).toEqual([0, 0, 0]);

      // GET answers the last changes, newest first, with the reason and what the prices became. Counted by this run's own
      // reasons (D-3): another run's rows may be among the last ten.
      await as("OPERATOR");
      const res = await offerGet();
      expect(res.status).toBe(200);
      const answer = await res.json();
      expect(answer.offer).toMatchObject({ subscription: { pricePaise: 12_000 }, starting: false });
      const mine = (answer.recent as { reason: string }[]).filter((r) => r.reason.endsWith(` ${STAMP}`));
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({ reason: `ZZ new prices ${STAMP}`, before: { subscription: { pricePaise: 10_000 } }, after: { subscription: { pricePaise: 12_000 } } });

      // A save made against the offer another hand is saving is refused when that one commits, never written over it.
      const read = await readOffer();
      const back = { ...body, subscription: { pricePaise: 10_000, discountBps: 0 }, reason: `ZZ back ${STAMP}`, expect: { updatedAt: read.updatedAt!.toISOString() } };
      let release!: () => void;
      let taken!: (pid: number) => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const holder = new Promise<number>((resolve) => (taken = resolve));
      const other = db.$transaction(async (tx) => {
        await tx.schoolOffer.update({ where: { id: "offer" }, data: { freeMonths: 3, updatedByUserId: ids.operator } });
        taken(await pidOf(tx));
        await held;
      }, { timeout: 20_000 });
      const pid = await Promise.race([holder, other.then(() => -1)]);
      const saving = updateOffer(await as("OPERATOR"), back, new Date(), scope());
      await blockedBy(pid);
      release();
      await other;
      expect(await saving).toEqual({ ok: false, errorKey: "root.offerChangedMeanwhile" });
      expect(await db.schoolOffer.findUniqueOrThrow({ where: { id: "offer" }, select: { subscriptionPricePaise: true, freeMonths: true } })).toEqual({ subscriptionPricePaise: 12_000, freeMonths: 3 });
    } finally {
      await db.schoolOffer.deleteMany({ where: { id: "offer", updatedByUserId: ids.operator } });
    }
    expect(await readOffer()).toMatchObject({ subscriptionPricePaise: OFFER_START.subscriptionPricePaise, freeMonths: OFFER_START.freeMonths, starting: true });
  });
});

describe("a school's terms", () => {
  it("GET works the figures out on read: our ₹100, an own 20 % off is ₹80, an own price ₹120; the bill at the newest count", async () => {
    setActivePlansForTests(["STUDENT"]);
    await as("OPERATOR");
    const follow = await (await termsGet(get(`/operator/schools/${ids.follow}/terms`), params(ids.follow))).json();
    const now = await ours();
    const ownTwenty = paysPaise(now.offer.subscriptionPricePaise, 2_000);
    expect(follow).toMatchObject({ termsSet: true, subscription: { mode: "OURS" }, subscriptionFigure: { paysPaise: now.subscription }, premiumStudents: true, premiumFigure: { paysPaise: now.premium }, premiumBilled: true, premiumNotBilled: null, premiumWaitsFor: [], pupils: 412, bill: { totalPaise: 412 * (now.subscription + now.premium) }, state: "FREE" });
    const discount = await (await termsGet(get(`/operator/schools/${ids.discount}/terms`), params(ids.discount))).json();
    expect(discount).toMatchObject({ subscription: { mode: "OWN_DISCOUNT", discountBps: 2_000 }, subscriptionFigure: { paysPaise: ownTwenty }, bill: { totalPaise: 412 * ownTwenty } });
    const notSet = await (await termsGet(get(`/operator/schools/${ids.notSet}/terms`), params(ids.notSet))).json();
    expect(notSet).toMatchObject({ termsSet: false, bill: null, state: "PAID" });
    const college = await (await termsGet(get(`/operator/schools/${ids.college}/terms`), params(ids.college))).json();
    expect(college).toMatchObject({ subscriptionFigure: null, noTierChosen: true, bill: null });
  });
  it("a preview writes nothing; a save sets the terms, writes an audit row in each log and tells the office and the head", async () => {
    const ctx = await as("OPERATOR");
    const before = await readSchoolTerms(ctx, ids.discount);
    if ("ok" in before) throw new Error(before.errorKey);
    const body = { subscription: { mode: "OWN_DISCOUNT" as const, discountBps: 2_500 }, reason: "ZZ agreed 25 %", expect: expectFrom(before) };
    const toldBefore = await db.notification.count({ where: { userId: { in: office[ids.discount] }, titleKey: "notifTitle.schoolTermsChanged" } });
    const preview = await (await termsPut(send("PUT", `/operator/schools/${ids.discount}/terms`, { ...body, preview: true }), params(ids.discount))).json();
    expect(preview).toMatchObject({ preview: true, changed: true, terms: { subscriptionFigure: { paysPaise: paysPaise((await readOffer()).subscriptionPricePaise, 2_500) } }, told: 2 });
    expect((await db.school.findUniqueOrThrow({ where: { id: ids.discount }, select: { subscriptionDiscountBps: true } })).subscriptionDiscountBps).toBe(2_000);
    const res = await termsPut(send("PUT", `/operator/schools/${ids.discount}/terms`, body), params(ids.discount));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ preview: false, changed: true, terms: { subscription: { mode: "OWN_DISCOUNT", discountBps: 2_500 } }, told: 2 });
    expect(await db.auditLog.count({ where: { action: "superuser.school.terms", targetId: ids.discount, schoolId: null } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "superuser.school.terms", schoolId: ids.discount } })).toBe(1);
    expect(await db.notification.count({ where: { userId: { in: office[ids.discount] }, titleKey: "notifTitle.schoolTermsChanged" } })).toBe(toldBefore + 2);
    // The same body again: what it read is gone.
    expect(await setSchoolTerms(ctx, ids.discount, body)).toEqual({ ok: false, errorKey: "root.termsChangedMeanwhile" });
  });
  it("the school's own log reads the parts that moved and the reason, never the note; a save that keeps what was there writes nothing and tells nobody", async () => {
    const ctx = await as("OPERATOR");
    const read = async () => {
      const terms = await readSchoolTerms(ctx, ids.discount);
      if ("ok" in terms) throw new Error(terms.errorKey);
      return terms;
    };
    const schoolRows = () => db.auditLog.findMany({ where: { action: "superuser.school.terms", schoolId: ids.discount }, select: { meta: true }, orderBy: { createdAt: "asc" } });
    const told = () => db.notification.count({ where: { userId: { in: office[ids.discount] }, titleKey: "notifTitle.schoolTermsChanged" } });
    const [rowsBefore, toldBefore] = [(await schoolRows()).length, await told()];
    const saved = await setSchoolTerms(ctx, ids.discount, { subscription: { mode: "OWN_DISCOUNT", discountBps: 3_000 }, note: "ZZ private note Q7", reason: "ZZ agreed 30 %", expect: expectFrom(await read()) });
    expect(saved).toMatchObject({ changed: true });
    const rows = await schoolRows();
    expect(rows).toHaveLength(rowsBefore + 1);
    expect(rows.at(-1)!.meta).toContain("ZZ agreed 30 %");
    expect(rows.at(-1)!.meta).not.toContain("ZZ private note Q7");
    // The same part saved again as it stands: nothing changes, so no row in the school's log and nobody told.
    const again = await setSchoolTerms(ctx, ids.discount, { subscription: { mode: "OWN_DISCOUNT", discountBps: 3_000 }, reason: "ZZ the same", expect: expectFrom(await read()) });
    expect(again).toMatchObject({ changed: false, told: 0 });
    expect(await schoolRows()).toHaveLength(rowsBefore + 1);
    expect(await told()).toBe(toldBefore + 2);
  });
  it("premium switched on at a school whose terms are not set leaves them not set, and is audited as premium", async () => {
    const ctx = await as("OPERATOR");
    const before = await readSchoolTerms(ctx, ids.notSet);
    if ("ok" in before) throw new Error(before.errorKey);
    const result = await setSchoolTerms(ctx, ids.notSet, { premium: { students: true }, expect: expectFrom(before) });
    expect(result).toMatchObject({ changed: true, terms: { premiumStudents: true, termsSet: false } });
    expect(await db.auditLog.count({ where: { action: "superuser.school.premium", schoolId: ids.notSet } })).toBe(1);
  });
  it("the office of a school whose terms are not set reads no figure for either part (§2.6: not recorded yet)", async () => {
    await as("OFFICE", ids.notSet);
    const card = await (await officeGet()).json();
    expect(card).toMatchObject({ termsSet: false, subscriptionFigure: null, premium: { students: true, figure: null } });
  });
  it("a college has no own price and no teachers' premium", async () => {
    const ctx = await as("OPERATOR");
    const before = await readSchoolTerms(ctx, ids.college);
    if ("ok" in before) throw new Error(before.errorKey);
    expect(await setSchoolTerms(ctx, ids.college, { subscription: { mode: "OWN_PRICE", pricePaise: 15_000 }, expect: expectFrom(before) })).toEqual({ ok: false, errorKey: "root.termsOwnPriceAtCollege" });
    expect(await setSchoolTerms(ctx, ids.college, { premium: { teachers: true }, expect: expectFrom(before) })).toEqual({ ok: false, errorKey: "root.termsTeachersAtCollege" });
  });
});

describe("C2's lines beside the premium switches, answered by the terms door on GET and on PUT alike (C7 point 7d)", () => {
  // The web card's lines (terms-card.tsx): the plans not asked for; the plans' features switched off for everyone, while the
  // school has premium on; Vidura not switched on at a school with premium on. The suites open every feature (tests/setup.ts).
  afterEach(() => setFeaturesForTests([...PLATFORM_FEATURES]));
  const PLANS_BOTH = "The Student and Teacher plans are not asked for, so premium makes no difference yet: their features are open to everyone wherever they are switched on.";
  const PLANS_TEACHER = "The Teacher plan is not asked for, so premium for teachers makes no difference yet: its features are open to every teacher wherever they are switched on.";
  const PLANS_STUDENT = "The Student plan is not asked for, so premium for students makes no difference yet: its features are open to every student wherever they are switched on.";
  const OFF_TWO = "Switched off for everyone, so premium does not open them: Competition marketplace, Job board.";
  const VIDURA = "Vidura is not switched on for this school, so its premium does not include Vidura until it is.";
  const lines = async (id: string) => ((await (await termsGet(get(`/operator/schools/${id}/terms`), params(id))).json()) as { lines?: unknown }).lines;

  it("GET: at a school with both switches on, the plans, the features off for everyone and Vidura; with a plan asked for, its line goes; at a school with premium off, the plans alone; at a college, the Student plan alone", async () => {
    await as("OPERATOR");
    setFeaturesForTests(PLATFORM_FEATURES.filter((code) => code !== "COMPETITIONS" && code !== "JOB_BOARD"));
    expect(await lines(ids.pBoth)).toEqual([PLANS_BOTH, OFF_TWO, VIDURA]);
    setActivePlansForTests(["STUDENT"]);
    expect(await lines(ids.pBoth)).toEqual([PLANS_TEACHER, OFF_TWO, VIDURA]);
    setActivePlansForTests(["STUDENT", "TEACHER"]);
    setFeaturesForTests([...PLATFORM_FEATURES]);
    expect(await lines(ids.pBoth)).toEqual([VIDURA]);
    setActivePlansForTests([]);
    setFeaturesForTests(PLATFORM_FEATURES.filter((code) => code !== "COMPETITIONS" && code !== "JOB_BOARD"));
    // Premium off: the features switched off and Vidura are not this school's to read (C5 point 6).
    expect(await lines(ids.ownPrice)).toEqual([PLANS_BOTH]);
    // A college has no teachers' premium, so the Teacher plan is not its line.
    const college = (await lines(ids.pCollege)) as string[];
    expect(college[0]).toBe(PLANS_STUDENT);
    expect(college).not.toContain(PLANS_BOTH);
  });

  it("PUT: a preview's terms carry the lines as they would stand after the switch, and the save's terms the lines as they stand, so that the card keeps them", async () => {
    const ctx = await as("OPERATOR");
    setFeaturesForTests(PLATFORM_FEATURES.filter((code) => code !== "COMPETITIONS" && code !== "JOB_BOARD"));
    const before = await readSchoolTerms(ctx, ids.pTeachers);
    if ("ok" in before) throw new Error(before.errorKey);
    expect(await lines(ids.pTeachers)).toEqual([PLANS_BOTH, OFF_TWO, VIDURA]);
    const off = { premium: { teachers: false }, expect: expectFrom(before) };
    const preview = (await (await termsPut(send("PUT", `/operator/schools/${ids.pTeachers}/terms`, { ...off, preview: true }), params(ids.pTeachers))).json()) as { terms: { lines?: unknown } };
    expect(preview.terms.lines).toEqual([PLANS_BOTH]);
    const saved = (await (await termsPut(send("PUT", `/operator/schools/${ids.pTeachers}/terms`, off), params(ids.pTeachers))).json()) as { terms: { lines?: unknown; premiumTeachers: boolean } };
    expect(saved.terms).toMatchObject({ premiumTeachers: false, lines: [PLANS_BOTH] });
    // Put back as it was, through the same door.
    const now = await readSchoolTerms(ctx, ids.pTeachers);
    if ("ok" in now) throw new Error(now.errorKey);
    const on = (await (await termsPut(send("PUT", `/operator/schools/${ids.pTeachers}/terms`, { premium: { teachers: true }, expect: expectFrom(now) }), params(ids.pTeachers))).json()) as { terms: { lines?: unknown } };
    expect(on.terms.lines).toEqual([PLANS_BOTH, OFF_TWO, VIDURA]);
  });
});

describe("the sentence under the phone's question (C7 point 7c, as C7a point 2 settles it)", () => {
  it("a preview of one premium switch answers what it will do, worded for the question: ON with every thing that still stands, OFF as the console's sheet says it; two switches, or a switch with a note, answer none; nothing is written", async () => {
    const ctx = await as("OPERATOR");
    const before = await readSchoolTerms(ctx, ids.pNotSet);
    if ("ok" in before) throw new Error(before.errorKey);
    const price = formatPaise((await ours()).premium, "en");
    const put = async (body: Record<string, unknown>) =>
      (await (await termsPut(send("PUT", `/operator/schools/${ids.pNotSet}/terms`, { expect: expectFrom(before), preview: true, ...body }), params(ids.pNotSet))).json()) as { sentence?: string };
    // Terms not set and neither plan asked for (the suites ask for none): both named, in order.
    expect((await put({ premium: { teachers: true } })).sentence).toBe(
      `${PREFIX} PNotSet will get premium for teachers. Premium add-on for students and teachers: ${price} more a student a year (ours; it moves with ours). Not billed yet; still needed: terms set; the Student or the Teacher plan asked for. Figures are before GST. 2 people at the school will be told.`,
    );
    expect((await put({ premium: { students: false } })).sentence).toBe(`${PREFIX} PNotSet will no longer have premium for students. 2 people at the school will be told.`);
    expect((await put({ premium: { students: false, teachers: true } })).sentence).toBeUndefined();
    // A switch already where the body puts it moves nothing, and is told nothing (the review of bace327b, S1).
    expect((await put({ premium: { students: true } })).sentence).toBeUndefined();
    expect((await put({ premium: { teachers: true }, note: "ZZ a note" })).sentence).toBeUndefined();
    expect(await db.school.findUniqueOrThrow({ where: { id: ids.pNotSet }, select: { premiumStudents: true, premiumTeachers: true, termsNote: true } })).toEqual({ premiumStudents: true, premiumTeachers: false, termsNote: null });
  });
});

describe("the operator's note is compared too (the review's B-3)", () => {
  it("a form still showing the note as it was is refused once another hand has saved a newer one, and the newer note stands", async () => {
    const ctx = await as("OPERATOR");
    const before = await readSchoolTerms(ctx, ids.follow);
    if ("ok" in before) throw new Error(before.errorKey);
    expect(await setSchoolTerms(ctx, ids.follow, { note: "ZZ agreed until March", expect: expectFrom(before) })).toMatchObject({ changed: true });
    expect(await setSchoolTerms(ctx, ids.follow, { note: "ZZ call after Diwali", expect: expectFrom(before) })).toEqual({ ok: false, errorKey: "root.termsChangedMeanwhile" });
    expect((await db.school.findUniqueOrThrow({ where: { id: ids.follow }, select: { termsNote: true } })).termsNote).toBe("ZZ agreed until March");
    // The door asks for the note as read like the rest of the terms.
    await as("OPERATOR");
    const withoutNote = Object.fromEntries(Object.entries(expectFrom(before) as Record<string, unknown>).filter(([key]) => key !== "note"));
    const res = await termsPut(send("PUT", `/operator/schools/${ids.follow}/terms`, { note: "ZZ no expectation of the note", expect: withoutNote }), params(ids.follow));
    expect(res.status).toBe(422);
  });
});

describe("one change over many schools", () => {
  it("at most a hundred schools; a school missing refuses the whole change", async () => {
    expect(bulkBodySchema.safeParse({ schoolIds: Array.from({ length: 101 }, (_, i) => `s${i}`), action: "STUDENTS_ON" }).success).toBe(false);
    await as("OPERATOR");
    expect((await bulkPost(send("POST", "/operator/subscriptions/bulk", { schoolIds: Array.from({ length: 101 }, (_, i) => `s${i}`), action: "STUDENTS_ON" }))).status).toBe(422);
    const ctx = await as("OPERATOR");
    expect(await bulkTerms(ctx, { schoolIds: [ids.follow, "zz-no-such-school"], action: "STUDENTS_ON" })).toEqual({ ok: false, errorKey: "root.bulkSchoolMissing" });
  });
  it("students on over a school that has it and one that does not changes only the second; our prices sets each school's terms", async () => {
    const ctx = await as("OPERATOR");
    const preview = await bulkTerms(ctx, { schoolIds: [ids.follow, ids.ownPrice], action: "STUDENTS_ON", preview: true });
    expect(preview).toMatchObject({ preview: true, changed: [{ schoolId: ids.ownPrice }], unchanged: 1 });
    const ours = await bulkTerms(ctx, { schoolIds: [ids.ownPrice, ids.discount, ids.bulk], action: "OUR_PRICES", reason: "ZZ back on ours" });
    expect(ours).toMatchObject({ preview: false, unchanged: 0 });
    const rows = await db.school.findMany({ where: { id: { in: [ids.ownPrice, ids.discount, ids.bulk] } }, select: { subscriptionPricePaise: true, subscriptionDiscountBps: true, termsSetAt: true } });
    for (const row of rows) expect(row).toMatchObject({ subscriptionPricePaise: null, subscriptionDiscountBps: null, termsSetAt: expect.any(Date) });
    // The school's own log reads what a terms save writes there (decision 17; the review's B-2): the parts that moved, that
    // its terms were set only the first time, and the reason only when one was typed.
    const schoolLog = async (action: string, id: string) =>
      JSON.parse(String((await db.auditLog.findFirstOrThrow({ where: { action, schoolId: id }, orderBy: { createdAt: "desc" }, select: { meta: true } })).meta));
    expect(await schoolLog("superuser.school.terms", ids.ownPrice)).toEqual({ subscription: { before: { mode: "OWN_PRICE", pricePaise: 12_000 }, after: { mode: "OURS" } }, reason: "ZZ back on ours" });
    expect(await schoolLog("superuser.school.terms", ids.bulk)).toEqual({ termsSet: true, reason: "ZZ back on ours" });
    expect(await bulkTerms(ctx, { schoolIds: [ids.bulk], action: "STUDENTS_ON" })).toMatchObject({ preview: false, changed: [{ schoolId: ids.bulk }] });
    expect(await schoolLog("superuser.school.premium", ids.bulk)).toEqual({ premiumStudents: true });
    // Off again, so the premium cases below meet this school as they meet the others without it.
    expect(await bulkTerms(ctx, { schoolIds: [ids.bulk], action: "STUDENTS_OFF" })).toMatchObject({ preview: false });
  });
});

describe("premium billed only while its plan is asked for (the owner's \"Not billed until then\", C3 and C3a)", () => {
  const terms = async (ctx: ActiveContext, id: string) => {
    const read = await readSchoolTerms(ctx, id);
    if ("ok" in read) throw new Error(read.errorKey);
    return read;
  };
  it("Students premium on and the Student plan not asked for: no premium line, and why; asked for: the line", async () => {
    const ctx = await as("OPERATOR");
    const now = await ours();
    const off = await terms(ctx, ids.pStudents);
    expect(off).toMatchObject({ premiumStudents: true, premiumBilled: false, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["STUDENT"], bill: { totalPaise: 412 * 12_000 } });
    expect(off.bill!.lines.map((l) => l.part)).toEqual(["SUBSCRIPTION"]);
    setActivePlansForTests(["STUDENT"]);
    const on = await terms(ctx, ids.pStudents);
    expect(on).toMatchObject({ premiumBilled: true, premiumNotBilled: null, premiumWaitsFor: [], bill: { totalPaise: 412 * (12_000 + now.premium) } });
  });
  it("Teachers premium alone, with only the Student plan asked for: no line, the Teacher plan named; both switches with one plan: the line, once", async () => {
    const ctx = await as("OPERATOR");
    const now = await ours();
    setActivePlansForTests(["STUDENT"]);
    expect(await terms(ctx, ids.pTeachers)).toMatchObject({ premiumTeachers: true, premiumBilled: false, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["TEACHER"], bill: { totalPaise: 412 * 12_000 } });
    setActivePlansForTests(["TEACHER"]);
    const both = await terms(ctx, ids.pBoth);
    expect(both.bill!.lines.filter((l) => l.part === "PREMIUM")).toHaveLength(1);
    expect(both).toMatchObject({ premiumBilled: true, bill: { totalPaise: 412 * (12_000 + now.premium) } });
    setActivePlansForTests([]);
    expect(await terms(ctx, ids.pBoth)).toMatchObject({ premiumBilled: false, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["STUDENT", "TEACHER"] });
  });
  it("premium on with its terms not set: no bill, and \"terms not set\" is the reason first, to the operator and on the office's card, whatever is asked for (C3a)", async () => {
    const ctx = await as("OPERATOR");
    setActivePlansForTests(["STUDENT"]);
    expect(await terms(ctx, ids.pNotSet)).toMatchObject({ termsSet: false, premiumStudents: true, premiumBilled: false, premiumNotBilled: "TERMS_NOT_SET", premiumWaitsFor: [], bill: null });
    await as("OFFICE", ids.pNotSet);
    expect(await (await officeGet()).json()).toMatchObject({ termsSet: false, premium: { students: true, figure: null, billed: false, notBilled: "TERMS_NOT_SET" } });
  });
  it("the Schools tab's rows and the office's card read it the same way", async () => {
    const ctx = await as("OPERATOR");
    const now = await ours();
    const rows = async () => new Map((await listSubscriptions(ctx, {})).rows.map((r) => [r.schoolId, r]));
    const before = await rows();
    expect([before.get(ids.pStudents), before.get(ids.pTeachers)].map((r) => [r?.premiumBilled, r?.billedYearPaise])).toEqual([[false, 412 * 12_000], [false, 412 * 12_000]]);
    await as("OFFICE", ids.pStudents);
    expect(await (await officeGet()).json()).toMatchObject({ termsSet: true, premium: { students: true, figure: null, billed: false, notBilled: "PLAN_NOT_ASKED" } });
    setActivePlansForTests(["STUDENT"]);
    await as("OPERATOR");
    const after = await rows();
    expect([after.get(ids.pStudents), after.get(ids.pTeachers)].map((r) => [r?.premiumBilled, r?.billedYearPaise])).toEqual([[true, 412 * (12_000 + now.premium)], [false, 412 * 12_000]]);
    await as("OFFICE", ids.pStudents);
    expect(await (await officeGet()).json()).toMatchObject({ premium: { students: true, figure: { paysPaise: now.premium }, billed: true, notBilled: null } });
  });
  it("a change of our premium price moves, counts and tells only where premium is billed, and the year's difference counts what the totals count (C3a; rule 8)", async () => {
    const ctx = await as("OPERATOR");
    // A preview from our offer as it stands, which writes nothing, so the case runs where the platform's offer is saved
    // too: the subscription as it is, premium ₹10 more a student (₹10 less at the top of the range).
    const offer = await readOffer();
    const premiumPrice = offer.premiumPricePaise + (offer.premiumPricePaise + 1_000 <= PRICE_MAX_PAISE ? 1_000 : -1_000);
    const step = paysPaise(premiumPrice, offer.premiumDiscountBps) - paysPaise(offer.premiumPricePaise, offer.premiumDiscountBps);
    const body = {
      subscription: { pricePaise: offer.subscriptionPricePaise, discountBps: offer.subscriptionDiscountBps },
      premium: { pricePaise: premiumPrice, discountBps: offer.premiumDiscountBps },
      freeMonths: offer.freeMonths as FreeMonths,
      studentsByDefault: offer.studentsByDefault,
      teachersByDefault: offer.teachersByDefault,
      reason: "ZZ premium preview",
      expect: { updatedAt: offer.updatedAt?.toISOString() ?? null },
      preview: true,
    };
    const premiumMoves = (result: Awaited<ReturnType<typeof updateOffer>>) => {
      if ("ok" in result) throw new Error(result.errorKey);
      return result.moves.filter((m) => m.part === "PREMIUM").map((m) => m.schoolId).sort();
    };
    // No plan asked for: premium is on no bill, so its price moves nobody's bill, counts nothing and tells nobody.
    const none = await updateOffer(ctx, body, new Date(), scope());
    expect(premiumMoves(none)).toEqual([]);
    expect(none).toMatchObject({ yearDeltaPaise: 0, told: 0 });
    // The Student plan asked for: the schools with Students on move and are told (two each), Teachers alone does not. The
    // college with no tier moves too (its premium is billed, and the figure its office reads moves), but it has no bill,
    // so the year's difference leaves it out, as the totals do: three schools of 412.
    setActivePlansForTests(["STUDENT"]);
    const students = await updateOffer(ctx, body, new Date(), scope());
    expect(premiumMoves(students)).toEqual([ids.follow, ids.pStudents, ids.pBoth, ids.pCollege].sort());
    expect(students).toMatchObject({ yearDeltaPaise: 3 * 412 * step, told: 8 });
    expect(step).not.toBe(0);
  });
  it("a payment's bill follows the same reading: the amount that matched without premium is unlike the bill once it is billed", async () => {
    const ctx = await as("OPERATOR");
    const now = await ours();
    const from = { fromStatus: "TRIAL" as const, fromDueAt: day(170), paidOn: day(0), preview: true };
    const preview = async (amountPaise: number) => (await paymentPost(send("POST", `/operator/schools/${ids.pStudents}/payment`, { ...from, amountPaise }), params(ids.pStudents))).json();
    expect(await preview(412 * 12_000)).toMatchObject({ preview: true, billPaise: 412 * 12_000, differencePaise: 0 });
    setActivePlansForTests(["STUDENT"]);
    expect(await recordPayment(ctx, ids.pStudents, { ...from, amountPaise: 412 * 12_000 })).toEqual({ ok: false, errorKey: "root.paymentDiffers" });
    expect(await preview(412 * (12_000 + now.premium))).toMatchObject({ billPaise: 412 * (12_000 + now.premium), differencePaise: 0 });
  });
});

describe("a payment recorded", () => {
  it("refused while suspended; an amount unlike the bill needs the tick; the renewal moves twelve months once; the same payment twice is refused by name", async () => {
    setActivePlansForTests(["STUDENT"]);
    const ctx = await as("OPERATOR");
    expect(await recordPayment(ctx, ids.paused, { fromStatus: "SUSPENDED", fromDueAt: day(170), paidOn: day(0), amountPaise: 1 })).toEqual({ ok: false, errorKey: "root.paymentStatusFirst" });
    const terms = await readSchoolTerms(ctx, ids.follow);
    if ("ok" in terms) throw new Error(terms.errorKey);
    const bill = terms.bill!.totalPaise;
    // The bill carries premium, the Student plan being asked for (C3a: this case names it).
    expect(terms.bill!.lines.map((l) => l.part)).toEqual(["SUBSCRIPTION", "PREMIUM"]);
    const from = { fromStatus: "TRIAL" as const, fromDueAt: day(170), paidOn: day(0) };
    expect(await recordPayment(ctx, ids.follow, { ...from, amountPaise: bill - 100_000 })).toEqual({ ok: false, errorKey: "root.paymentDiffers" });
    const preview = await (await paymentPost(send("POST", `/operator/schools/${ids.follow}/payment`, { ...from, amountPaise: bill, preview: true }), params(ids.follow))).json();
    expect(preview).toMatchObject({ preview: true, renewalBefore: day(170), renewalAfter: renewalFrom(day(170), 12), statusAfter: "ACTIVE", billPaise: bill, differencePaise: 0 });
    const res = await paymentPost(send("POST", `/operator/schools/${ids.follow}/payment`, { ...from, amountPaise: bill - 100_000, acceptDifference: true, ref: "ZZ NEFT 1" }), params(ids.follow));
    expect(res.status).toBe(200);
    const row = await db.school.findUniqueOrThrow({ where: { id: ids.follow }, select: { subscriptionStatus: true, subscriptionDueAt: true, subscriptionPaidAt: true, subscriptionPaidRef: true } });
    expect({ status: row.subscriptionStatus, due: row.subscriptionDueAt?.toISOString().slice(0, 10), paid: row.subscriptionPaidAt?.toISOString().slice(0, 10), ref: row.subscriptionPaidRef }).toEqual({ status: "ACTIVE", due: renewalFrom(day(170), 12), paid: day(0), ref: "ZZ NEFT 1" });
    expect(await recordPayment(ctx, ids.follow, { ...from, amountPaise: bill })).toEqual({ ok: false, errorKey: "root.paymentAlreadyRecorded" });
    expect(await db.auditLog.count({ where: { action: "superuser.school.subscription", schoolId: ids.follow } })).toBe(1);
    // The operator's own row holds the money (the review's D-9): the amount, the bill and the difference, beside the status
    // and the renewal; the school's holds the status and the renewal alone.
    const operatorRow = await db.auditLog.findFirstOrThrow({ where: { action: "superuser.school.subscription", schoolId: null, targetId: ids.follow }, orderBy: { createdAt: "desc" }, select: { meta: true } });
    expect(JSON.parse(String(operatorRow.meta))).toMatchObject({ kind: "payment", amountPaise: bill - 100_000, billPaise: bill, differencePaise: -100_000, ref: "ZZ NEFT 1", statusBefore: "TRIAL", renewalBefore: day(170), renewalAfter: renewalFrom(day(170), 12) });
    const schoolRow = await db.auditLog.findFirstOrThrow({ where: { action: "superuser.school.subscription", schoolId: ids.follow }, select: { meta: true } });
    expect(JSON.parse(String(schoolRow.meta))).toEqual({ status: "ACTIVE", dueAt: renewalFrom(day(170), 12) });
  });
});

describe("a payment sent twice at once", () => {
  it("the second, meeting the first's write, is refused as already recorded, not as a change to look at again", async () => {
    const ctx = await as("OPERATOR");
    expect(await db.school.findUniqueOrThrow({ where: { id: ids.discount }, select: { subscriptionStatus: true } })).toEqual({ subscriptionStatus: "TRIAL" });
    const payment = { fromStatus: "TRIAL" as const, fromDueAt: day(170), paidOn: day(0), amountPaise: 1, acceptDifference: true };
    // The first request's write, held open: its payment is in the row, uncommitted, while the second reaches its own write.
    let release!: () => void;
    let taken!: (pid: number) => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const holder = new Promise<number>((resolve) => (taken = resolve));
    const first = db.$transaction(async (tx) => {
      await tx.school.update({ where: { id: ids.discount }, data: { subscriptionStatus: "ACTIVE", subscriptionDueAt: at(renewalFrom(day(170), 12)), subscriptionPaidAt: at(day(0)) } });
      taken(await pidOf(tx));
      await held;
    }, { timeout: 20_000 });
    const pid = await Promise.race([holder, first.then(() => -1)]);
    const second = recordPayment(ctx, ids.discount, payment);
    await blockedBy(pid);
    release();
    await first;
    expect(await second).toEqual({ ok: false, errorKey: "root.paymentAlreadyRecorded" });
  });
});

describe("a correction sent while a payment is recorded (the review's B-1)", () => {
  it("is refused by name when the payment commits first, never written over it: the school stays paid", async () => {
    const ctx = await as("OPERATOR");
    const noon = new Date(`${TODAY}T06:30:00.000Z`);
    // The payment's write, held open: ACTIVE, the renewal a year on, paid today, uncommitted while the correction (judged on
    // the unpaid trial it read, so allowed by C1) reaches its own write.
    let release!: () => void;
    let taken!: (pid: number) => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const holder = new Promise<number>((resolve) => (taken = resolve));
    const paid = { subscriptionStatus: "ACTIVE", subscriptionDueAt: at(renewalFrom(day(-1), 12)), subscriptionPaidAt: at(day(0)) };
    const payment = db.$transaction(async (tx) => {
      await tx.school.update({ where: { id: ids.race }, data: paid });
      taken(await pidOf(tx));
      await held;
    }, { timeout: 20_000 });
    const pid = await Promise.race([holder, payment.then(() => -1)]);
    // The standing as the form read it, the payment held and not yet committed: the unpaid trial, so the correction passes
    // the standing's check and the case still turns on the write's own compare-and-set.
    const drawn = await standingOf(ids.race);
    const correcting = setSubscription(ctx, ids.race, { status: "DUE", reason: "ZZ correction meeting a payment", expect: drawn }, noon);
    await blockedBy(pid);
    release();
    await payment;
    expect(await correcting).toEqual({ ok: false, errorKey: "root.subscriptionChangedMeanwhile" });
    expect(await db.school.findUniqueOrThrow({ where: { id: ids.race }, select: { subscriptionStatus: true, subscriptionDueAt: true, subscriptionPaidAt: true } })).toEqual(paid);
    // Nothing of the refused correction is in either log.
    expect(await db.auditLog.count({ where: { action: "superuser.school.subscription", targetId: ids.race } })).toBe(0);
  });
});

describe("a correction carries the standing its form was drawn from", () => {
  const rows = () => db.auditLog.count({ where: { action: "superuser.school.subscription", targetId: ids.stale } });
  it("drawn before a payment and sent after it, it is refused by name: the renewal stays a year on, and the log holds the payment's two rows alone", async () => {
    const ctx = await as("OPERATOR");
    const drawn = await standingOf(ids.stale);
    expect(drawn).toEqual({ status: "TRIAL", startsAt: day(-10), dueAt: day(170), paidAt: null });
    const paid = await recordPayment(ctx, ids.stale, { fromStatus: "TRIAL", fromDueAt: day(170), paidOn: day(0), amountPaise: 1, acceptDifference: true });
    expect(paid).toMatchObject({ preview: false, renewalAfter: renewalFrom(day(170), 12), statusAfter: "ACTIVE" });
    // A payment writes two rows under the same action, the operator's and the school's, both naming the school.
    expect(await rows()).toBe(2);
    expect(await setSubscription(ctx, ids.stale, { dueAt: day(60), reason: "ZZ a correction drawn before the payment", expect: drawn })).toEqual({ ok: false, errorKey: "root.subscriptionChangedMeanwhile" });
    expect(await standingOf(ids.stale)).toEqual({ status: "ACTIVE", startsAt: day(-10), dueAt: renewalFrom(day(170), 12), paidAt: day(0) });
    expect(await rows()).toBe(2);
  });
  it("against the standing read afresh, an earlier renewal is the operator's own change, and is written", async () => {
    const ctx = await as("OPERATOR");
    const fresh = await standingOf(ids.stale);
    const earlier = addDaysToKey(fresh.dueAt!, -30);
    expect(await setSubscription(ctx, ids.stale, { dueAt: earlier, reason: "ZZ a correction against the record as it stands", expect: fresh })).toEqual({ ok: true });
    expect((await standingOf(ids.stale)).dueAt).toBe(earlier);
  });
  it("the door refuses a body with no standing as invalid, naming the field, and writes nothing", async () => {
    await as("OPERATOR");
    const before = await standingOf(ids.stale);
    const logged = await rows();
    const res = await subscriptionPost(send("POST", `/operator/schools/${ids.stale}/subscription`, { dueAt: day(45), reason: "ZZ a body with no standing" }), params(ids.stale));
    expect(res.status).toBe(422);
    const answer = (await res.json()) as { code: string; issues?: Record<string, string> };
    expect(answer.code).toBe("BAD_REQUEST");
    expect(Object.keys(answer.issues ?? {})).toContain("expect");
    expect(await standingOf(ids.stale)).toEqual(before);
    expect(await rows()).toBe(logged);
  });
});

describe("an unpaid school's status corrected with its renewal (rule 5, the coordinator's C1 of 21 November 2026)", () => {
  const reason = "ZZ correction of a mistaken onboarding";
  // Judged on TODAY, fixed when the suite loaded (the review's D-7): a run crossing midnight in Kolkata still asks of the
  // same day.
  const noon = new Date(`${TODAY}T06:30:00.000Z`);
  const refused = { ok: false, errorKey: "root.subscriptionMoveRefused" };
  const standing = async (id: string) => {
    const row = await db.school.findUniqueOrThrow({ where: { id }, select: { subscriptionStatus: true, subscriptionDueAt: true } });
    return { status: row.subscriptionStatus, due: row.subscriptionDueAt?.toISOString().slice(0, 10) ?? null };
  };
  it("TRIAL to DUE only when the renewal as it will stand is today or before, the date and the status in one audited write", async () => {
    const ctx = await as("OPERATOR");
    // The renewal twenty days on: DUE alone is refused, as tests/subscriptions.test.ts:187 holds; so is a renewal tomorrow.
    expect(await setSubscription(ctx, ids.trial, { status: "DUE", reason, expect: await standingOf(ids.trial) }, noon)).toEqual(refused);
    expect(await setSubscription(ctx, ids.trial, { status: "DUE", dueAt: day(1), reason, expect: await standingOf(ids.trial) }, noon)).toEqual(refused);
    expect(await standing(ids.trial)).toEqual({ status: "TRIAL", due: day(20) });
    expect(await setSubscription(ctx, ids.trial, { status: "DUE", dueAt: day(0), reason, expect: await standingOf(ids.trial) }, noon)).toEqual({ ok: true });
    expect(await standing(ids.trial)).toEqual({ status: "DUE", due: day(0) });
    const rows = await db.auditLog.findMany({ where: { action: "superuser.school.subscription", targetId: ids.trial }, select: { schoolId: true, meta: true } });
    expect(rows.map((r) => r.schoolId).sort()).toEqual([ids.trial, null].sort());
    for (const r of rows) expect(JSON.parse(String(r.meta))).toMatchObject({ status: "DUE", dueAt: day(0), reason });
  });
  it("DUE to TRIAL only when the renewal as it will stand is after today", async () => {
    const ctx = await as("OPERATOR");
    expect(await setSubscription(ctx, ids.due, { status: "TRIAL", reason, expect: await standingOf(ids.due) }, noon)).toEqual(refused);
    expect(await setSubscription(ctx, ids.due, { status: "TRIAL", dueAt: day(0), reason, expect: await standingOf(ids.due) }, noon)).toEqual(refused);
    expect(await setSubscription(ctx, ids.due, { status: "TRIAL", dueAt: day(90), reason, expect: await standingOf(ids.due) }, noon)).toEqual({ ok: true });
    expect(await standing(ids.due)).toEqual({ status: "TRIAL", due: day(90) });
  });
  it("once a payment is recorded the list alone rules: neither move, nor one in the write that records a payment", async () => {
    const ctx = await as("OPERATOR");
    expect(await setSubscription(ctx, ids.receipted, { status: "TRIAL", dueAt: day(90), reason, expect: await standingOf(ids.receipted) }, noon)).toEqual(refused);
    expect(await setSubscription(ctx, ids.again, { status: "DUE", dueAt: day(0), reason, expect: await standingOf(ids.again) }, noon)).toEqual(refused);
    expect(await setSubscription(ctx, ids.due, { status: "DUE", dueAt: day(0), paidAt: day(0), reason, expect: await standingOf(ids.due) }, noon)).toEqual(refused);
    // C1a: nor one in the write that clears a payment; taking a payment back is its own act.
    expect(await setSubscription(ctx, ids.receipted, { status: "TRIAL", dueAt: day(90), paidAt: null, reason, expect: await standingOf(ids.receipted) }, noon)).toEqual(refused);
    expect([await standing(ids.receipted), await standing(ids.again), await standing(ids.due)]).toEqual([
      { status: "DUE", due: day(-5) },
      { status: "TRIAL", due: day(30) },
      { status: "TRIAL", due: day(90) },
    ]);
  });
  it("today is the day the function is given, and a renewal on the start day is owed from the first day (C1a)", async () => {
    const ctx = await as("OPERATOR");
    expect(await setSubscription(ctx, ids.clock, { status: "DUE", reason, expect: await standingOf(ids.clock) }, at(day(19)))).toEqual(refused);
    expect(await setSubscription(ctx, ids.clock, { status: "DUE", reason, expect: await standingOf(ids.clock) }, at(day(20)))).toEqual({ ok: true });
    expect(await standing(ids.clock)).toEqual({ status: "DUE", due: day(20) });
    // A start and a renewal on the same day ahead: owed from that first day, so it stays DUE.
    expect(await setSubscription(ctx, ids.clock, { status: "TRIAL", startsAt: day(30), dueAt: day(30), reason, expect: await standingOf(ids.clock) })).toEqual(refused);
  });
  it("a date changed with no status moves no status", async () => {
    const ctx = await as("OPERATOR");
    expect(await setSubscription(ctx, ids.due, { dueAt: day(-1), reason, expect: await standingOf(ids.due) })).toEqual({ ok: true });
    expect(await standing(ids.due)).toEqual({ status: "TRIAL", due: day(-1) });
  });
  it("the day is the school's own (C1b): at 02:00 on 22 November in Kolkata, still the 21st in UTC, a renewal of the 22nd is reached", async () => {
    const ctx = await as("OPERATOR");
    const lateOn21st = new Date("2026-11-21T18:00:00.000Z"); // 23:30 on the 21st in Kolkata
    const earlyOn22nd = new Date("2026-11-21T20:30:00.000Z"); // 02:00 on the 22nd in Kolkata, the 21st in UTC
    expect(await setSubscription(ctx, ids.zone, { dueAt: "2026-11-22", reason, expect: await standingOf(ids.zone) }, lateOn21st)).toEqual({ ok: true });
    const badge = async (now: Date) => {
      const terms = await readSchoolTerms(ctx, ids.zone, now);
      if ("ok" in terms) throw new Error(terms.errorKey);
      return terms.state;
    };
    expect([await badge(lateOn21st), await badge(earlyOn22nd)]).toEqual(["FREE", "FREE_ENDED"]);
    expect(await setSubscription(ctx, ids.zone, { status: "DUE", reason, expect: await standingOf(ids.zone) }, lateOn21st)).toEqual(refused);
    expect(await setSubscription(ctx, ids.zone, { status: "DUE", reason, expect: await standingOf(ids.zone) }, earlyOn22nd)).toEqual({ ok: true });
    expect(await standing(ids.zone)).toEqual({ status: "DUE", due: "2026-11-22" });
    expect(await badge(earlyOn22nd)).toBe("DUE_SINCE");
  });
});

describe("the Schools tab's renewal filters, on the school's own day at both ends (C1c)", () => {
  it("at 02:00 on 22 November in Kolkata, a renewal of the 22nd has passed and one of 22 December is within thirty days", async () => {
    const ctx = await as("OPERATOR");
    const earlyOn22nd = new Date("2026-11-21T20:30:00.000Z");
    const listed = async (renewal: "passed" | "30") => (await listSubscriptions(ctx, { renewal }, earlyOn22nd)).rows.map((r) => r.schoolId);
    // The zone school is Due with its renewal on the 22nd (the case before); the window school renews on 22 December.
    const [passed, within] = [await listed("passed"), await listed("30")];
    expect(passed).toContain(ids.zone);
    expect(within).not.toContain(ids.zone);
    expect(within).toContain(ids.window);
    expect(passed).not.toContain(ids.window);
  });
});

describe("the database holds the shape the owner approved (the migration's CHECKs)", () => {
  it("our offer: one row, prices in whole rupees from ₹1 to ₹10,000, discounts to 100 %, the free months from the list", async () => {
    const good = { subscriptionPricePaise: 10_000, premiumPricePaise: 5_000 };
    // Each write is tried inside a transaction that always rolls back (the review's D-4): where a CHECK is missing the write
    // lands, the case fails, and still nothing of it stays in the platform's row.
    await refusedWithin((tx) => tx.schoolOffer.create({ data: { id: "zz-second", ...good } }), /SchoolOffer_one_row_check/);
    const bad = [
      [{ subscriptionPricePaise: 10_050 }, /SchoolOffer_prices_check/],
      [{ premiumPricePaise: 1_000_100 }, /SchoolOffer_prices_check/],
      [{ subscriptionDiscountBps: 10_001 }, /SchoolOffer_discounts_check/],
      [{ freeMonths: 2 }, /SchoolOffer_free_months_check/],
    ] as const;
    for (const [data, check] of bad) await refusedWithin((tx) => tx.schoolOffer.upsert({ where: { id: "offer" }, create: { ...good, ...data }, update: data }), check);
  });
  it("a school's own terms: a price or a discount for each part, never both, within the same bounds", async () => {
    const bad = [
      [{ subscriptionPricePaise: 12_000, subscriptionDiscountBps: 1_000 }, /School_subscription_terms_check/],
      [{ subscriptionPricePaise: 12_050 }, /School_subscription_terms_check/],
      [{ premiumPricePaise: 6_000, premiumDiscountBps: 500 }, /School_premium_terms_check/],
      [{ premiumDiscountBps: -1 }, /School_premium_terms_check/],
    ] as const;
    for (const [data, check] of bad) await expect(db.school.update({ where: { id: ids.notSet }, data })).rejects.toThrow(check);
  });
  it("recording is closed only while SUSPENDED or ENDED: not with another status, and not with none", async () => {
    await expect(db.school.update({ where: { id: ids.notSet }, data: { recordingClosedAt: new Date() } })).rejects.toThrow(/School_recording_closed_check/);
    await expect(db.school.update({ where: { id: ids.notSet }, data: { subscriptionStatus: null, recordingClosedAt: new Date() } })).rejects.toThrow(/School_recording_closed_check/);
    expect(await db.school.findUniqueOrThrow({ where: { id: ids.notSet }, select: { subscriptionStatus: true, recordingClosedAt: true } })).toEqual({ subscriptionStatus: "ACTIVE", recordingClosedAt: null });
    await db.school.update({ where: { id: ids.paused }, data: { recordingClosedAt: new Date() } });
    await db.school.update({ where: { id: ids.paused }, data: { recordingClosedAt: null } });
  });
});

describe("the day the paid period starts, which a partner's share counts from (the owner's ruling of 26 November 2026, \"Yes, the paid year only\")", () => {
  let partnerId = "";
  const TERMS = { termsSetAt: new Date(), subscriptionPricePaise: 10_000 };
  const noonOn = (key: string) => new Date(`${key}T06:30:00.000Z`);
  const paidFromOf = async (id: string) => {
    const row = await db.school.findUniqueOrThrow({ where: { id }, select: { subscriptionPaidFromAt: true } });
    return row.subscriptionPaidFromAt?.toISOString().slice(0, 10) ?? null;
  };
  /** A payment recorded on a day, against the standing as it stands. */
  const pay = async (id: string, key: string) => {
    const ctx = await as("OPERATOR");
    const now = await standingOf(id);
    return recordPayment(ctx, id, { fromStatus: now.status, fromDueAt: now.dueAt, paidOn: key, amountPaise: 1, acceptDifference: true }, noonOn(key));
  };
  /** A hand correction on a day, against the standing as it stands. */
  const correct = async (id: string, key: string, change: Record<string, unknown>) => {
    const ctx = await as("OPERATOR");
    return setSubscription(ctx, id, { reason: "ZZ a hand correction", ...change, expect: await standingOf(id) } as never, noonOn(key));
  };
  /** The partner's reading of one school on a day: whether it earns, is renewal-reached, and is named as not started. */
  const reading = async (id: string, key: string) => {
    const ctx = await as("OPERATOR");
    const partner = (await listPartners(ctx, noonOn(key))).find((x) => x.id === partnerId)!;
    const row = partner.schools.find((x) => x.id === id)!;
    const named = ((partner as { notStartedSchools?: { id: string }[] }).notStartedSchools ?? []).some((x) => x.id === id);
    return { earns: row.earns, renewalReached: row.renewalReached, named };
  };
  beforeAll(async () => {
    const made = await createPartner(await as("OPERATOR"), { name: `${PREFIX} Partner`, percentTenths: 100 });
    if (!made.ok) throw new Error(made.errorKey);
    partnerId = made.partnerId;
  });
  afterAll(async () => {
    await db.school.updateMany({ where: { commissionPartnerId: partnerId }, data: { commissionPartnerId: null } });
    await db.auditLog.deleteMany({ where: { targetId: partnerId } });
    await db.commissionPartner.deleteMany({ where: { id: partnerId } });
  });

  it("with no status on record, the paid-from day is the day paid", async () => {
    ids.hoopoe = await school("Hoopoe", {});
    expect(await pay(ids.hoopoe, day(0))).toMatchObject({ statusAfter: "ACTIVE", renewalAfter: renewalFrom(day(0), 12) });
    expect(await paidFromOf(ids.hoopoe)).toBe(day(0));
  });
  it("paid twice in a row while its first paid year has not started, the paid-from day is still the first renewal", async () => {
    ids.ibis = await school("Ibis", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at(day(-10)), subscriptionDueAt: at(day(170)) });
    await pay(ids.ibis, day(0));
    expect(await pay(ids.ibis, day(0))).toMatchObject({ renewalAfter: renewalFrom(day(170), 24) });
    expect(await paidFromOf(ids.ibis)).toBe(day(170));
  });
  it("paid after its renewal has passed, the paid-from day is the renewal that passed", async () => {
    ids.jacana = await school("Jacana", { subscriptionStatus: "DUE", subscriptionStartsAt: at(day(-60)), subscriptionDueAt: at(day(-30)) });
    expect(await pay(ids.jacana, day(0))).toMatchObject({ renewalAfter: renewalFrom(day(-30), 12) });
    expect(await paidFromOf(ids.jacana)).toBe(day(-30));
  });
  it("a correction that moves the renewal leaves the paid-from day; one that clears the paid day clears it", async () => {
    ids.kite = await school("Kite", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at(day(-10)), subscriptionDueAt: at(day(170)) });
    await pay(ids.kite, day(0));
    expect(await correct(ids.kite, day(0), { dueAt: day(100) })).toEqual({ ok: true });
    expect(await paidFromOf(ids.kite)).toBe(day(170));
    expect(await correct(ids.kite, day(0), { paidAt: null })).toEqual({ ok: true });
    expect(await paidFromOf(ids.kite)).toBeNull();
  });
  it("(iv) the operator's payment row names the paid-from day it left, paidFromAfter", async () => {
    const id = ids.ibis || (ids.ibis = await school("Ibis", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at(day(-10)), subscriptionDueAt: at(day(170)) }));
    if ((await standingOf(id)).status !== "ACTIVE") await pay(id, day(0));
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "superuser.school.subscription", schoolId: null, targetId: id }, orderBy: { createdAt: "asc" }, select: { meta: true } });
    expect(JSON.parse(String(row.meta))).toMatchObject({ kind: "payment", paidFromAfter: day(170) });
  });
  it("(iv) the school's own row names no paid-from day (a guard)", async () => {
    const id = ids.ibis || (ids.ibis = await school("Ibis", { subscriptionStatus: "TRIAL", subscriptionStartsAt: at(day(-10)), subscriptionDueAt: at(day(170)) }));
    if ((await standingOf(id)).status !== "ACTIVE") await pay(id, day(0));
    const rows = await db.auditLog.findMany({ where: { action: "superuser.school.subscription", schoolId: id }, select: { meta: true } });
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(JSON.parse(String(r.meta))).not.toHaveProperty("paidFromAfter");
  });
  it("(v) the compare-and-set holds the paid-from day as read: a write of it committed meanwhile refuses the payment by name", async () => {
    ids.lark = await school("Lark", { subscriptionStatus: "ACTIVE", subscriptionStartsAt: at(day(-200)), subscriptionDueAt: at(day(170)) });
    const ctx = await as("OPERATOR");
    let release!: () => void;
    let taken!: (pid: number) => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const holder = new Promise<number>((resolve) => (taken = resolve));
    const other = db.$transaction(async (tx) => {
      await tx.school.update({ where: { id: ids.lark }, data: { subscriptionPaidFromAt: at(day(-200)) } });
      taken(await pidOf(tx));
      await held;
    }, { timeout: 20_000 });
    const pid = await Promise.race([holder, other.then(() => -1)]);
    const paying = recordPayment(ctx, ids.lark, { fromStatus: "ACTIVE", fromDueAt: day(170), paidOn: day(0), amountPaise: 1, acceptDifference: true });
    await blockedBy(pid);
    release();
    await other;
    expect(await paying).toEqual({ ok: false, errorKey: "root.paymentChangedMeanwhile" });
    expect(await standingOf(ids.lark)).toMatchObject({ status: "ACTIVE", dueAt: day(170) });
  });

  it("(h) paid in its free months, suspended and set Active by hand before its paid year starts: nothing until it starts, named, then earns", async () => {
    ids.heron = await school("Heron", { ...TERMS, commissionPartnerId: partnerId, subscriptionStatus: "TRIAL", subscriptionStartsAt: at("2026-12-01"), subscriptionDueAt: at("2027-06-01") });
    expect(await pay(ids.heron, "2026-12-10")).toMatchObject({ renewalAfter: "2028-06-01" });
    expect(await correct(ids.heron, "2026-12-20", { status: "SUSPENDED" })).toEqual({ ok: true });
    expect(await correct(ids.heron, "2027-02-01", { status: "ACTIVE" })).toEqual({ ok: true });
    expect(await standingOf(ids.heron)).toMatchObject({ status: "ACTIVE", dueAt: "2028-06-01" });
    expect(await reading(ids.heron, "2027-02-15")).toMatchObject({ earns: false, named: true });
    expect(await reading(ids.heron, "2027-06-15")).toMatchObject({ earns: true });
    expect(await paidFromOf(ids.heron)).toBe("2027-06-01");
  });
  it("(h) paid, suspended and set Active by hand after its paid year started: earns, nothing while suspended, then earns again (a guard)", async () => {
    ids.egret = await school("Egret", { ...TERMS, commissionPartnerId: partnerId, subscriptionStatus: "DUE", subscriptionStartsAt: at("2025-10-01"), subscriptionDueAt: at("2026-10-01") });
    expect(await pay(ids.egret, "2026-11-26")).toMatchObject({ renewalAfter: "2027-10-01" });
    expect(await reading(ids.egret, "2027-01-05")).toMatchObject({ earns: true, renewalReached: false });
    expect(await correct(ids.egret, "2027-01-10", { status: "SUSPENDED" })).toEqual({ ok: true });
    expect(await reading(ids.egret, "2027-02-01")).toMatchObject({ earns: false, renewalReached: false });
    expect(await correct(ids.egret, "2027-03-01", { status: "ACTIVE" })).toEqual({ ok: true });
    expect(await reading(ids.egret, "2027-03-15")).toMatchObject({ earns: true, renewalReached: false });
    expect(await standingOf(ids.egret)).toMatchObject({ status: "ACTIVE", dueAt: "2027-10-01" });
  });
  it("(h) the paid-from day the guard's school keeps through the hand corrections", async () => {
    expect(ids.egret).not.toBe("");
    expect(await paidFromOf(ids.egret)).toBe("2026-10-01");
  });
  it("(m) paid in its free months, set Due by hand, paid again: earns until Due, then nothing and named until the year it paid for starts at its renewal", async () => {
    ids.myna = await school("Myna", { ...TERMS, commissionPartnerId: partnerId, subscriptionStatus: "TRIAL", subscriptionStartsAt: at("2026-12-01"), subscriptionDueAt: at("2027-06-01") });
    expect(await pay(ids.myna, "2026-12-10")).toMatchObject({ renewalAfter: "2028-06-01" });
    expect(await reading(ids.myna, "2027-07-01")).toMatchObject({ earns: true });
    expect(await correct(ids.myna, "2027-09-01", { status: "DUE" })).toEqual({ ok: true });
    expect(await reading(ids.myna, "2027-09-15")).toMatchObject({ earns: false });
    expect(await pay(ids.myna, "2027-10-01")).toMatchObject({ renewalAfter: "2029-06-01" });
    expect(await standingOf(ids.myna)).toMatchObject({ status: "ACTIVE", dueAt: "2029-06-01" });
    expect(await reading(ids.myna, "2027-10-15")).toMatchObject({ earns: false, named: true });
    expect(await reading(ids.myna, "2028-06-15")).toMatchObject({ earns: true });
    expect(await paidFromOf(ids.myna)).toBe("2028-06-01");
  });
  it("(n) paid in its free months, suspended, set to Trial by hand, paid again: nothing and named until the year it paid for starts at its renewal", async () => {
    ids.nightjar = await school("Nightjar", { ...TERMS, commissionPartnerId: partnerId, subscriptionStatus: "TRIAL", subscriptionStartsAt: at("2026-12-01"), subscriptionDueAt: at("2027-06-01") });
    await pay(ids.nightjar, "2026-12-10");
    expect(await correct(ids.nightjar, "2027-09-01", { status: "SUSPENDED" })).toEqual({ ok: true });
    expect(await correct(ids.nightjar, "2027-10-01", { status: "TRIAL" })).toEqual({ ok: true });
    expect(await pay(ids.nightjar, "2027-11-01")).toMatchObject({ renewalAfter: "2029-06-01" });
    expect(await standingOf(ids.nightjar)).toMatchObject({ status: "ACTIVE", dueAt: "2029-06-01" });
    expect(await reading(ids.nightjar, "2027-11-15")).toMatchObject({ earns: false, named: true });
    expect(await reading(ids.nightjar, "2028-06-15")).toMatchObject({ earns: true });
    expect(await paidFromOf(ids.nightjar)).toBe("2028-06-01");
  });
  it("(o) paid, ended, given a new trial with a later renewal by hand and paid: nothing and named until that renewal, then twelve months", async () => {
    ids.osprey = await school("Osprey", { ...TERMS, commissionPartnerId: partnerId, subscriptionStatus: "TRIAL", subscriptionStartsAt: at("2026-12-01"), subscriptionDueAt: at("2027-06-01") });
    await pay(ids.osprey, "2026-12-10");
    expect(await correct(ids.osprey, "2027-09-01", { status: "ENDED" })).toEqual({ ok: true });
    expect(await correct(ids.osprey, "2029-03-01", { status: "TRIAL", dueAt: "2029-09-01" })).toEqual({ ok: true });
    expect(await pay(ids.osprey, "2029-03-10")).toMatchObject({ renewalAfter: "2030-09-01" });
    expect(await standingOf(ids.osprey)).toMatchObject({ status: "ACTIVE", dueAt: "2030-09-01" });
    expect(await reading(ids.osprey, "2029-03-15")).toMatchObject({ earns: false, named: true });
    expect(await reading(ids.osprey, "2029-09-15")).toMatchObject({ earns: true });
    expect(await paidFromOf(ids.osprey)).toBe("2029-09-01");
  });
});

describe("the migration's fill of the paid-from day for the rows that exist, scoped to one ZZ school at a time", () => {
  const FILE = join(process.cwd(), "prisma", "migrations", "20261126090100_school_paid_from_day_fill", "migration.sql");
  /** The fill as shipped: the one UPDATE of the migration, whose top-level WHERE is its last line to begin with WHERE. */
  function shipped(): string {
    const sql = readFileSync(FILE, "utf8");
    const start = sql.indexOf('UPDATE "School"');
    if (start === -1) throw new Error("no UPDATE of School in the migration");
    const end = sql.indexOf(";", sql.lastIndexOf("\nWHERE "));
    return sql.slice(start, end);
  }
  /** The shipped fill with its WHERE in parentheses and this school's id added after it; refused unless it differs and names the id once. */
  function scoped(id: string): string {
    const statement = shipped();
    const at = statement.lastIndexOf("\nWHERE ");
    const out = `${statement.slice(0, at)}\nWHERE (${statement.slice(at + "\nWHERE ".length)}) AND "School"."id" = '${id}'`;
    if (out === statement || out.split(id).length !== 2 || /\bOR\b/.test(statement.slice(at)) || /--/.test(statement.slice(at))) throw new Error("the scoped fill does not stand scoped to one school");
    return out;
  }
  /** One payment row as recordPayment writes it, on a day of our choosing. */
  const paymentRow = (id: string, createdAt: string, meta: { paidOn: string; statusBefore: string | null; renewalBefore: string | null; renewalAfter: string }) =>
    db.auditLog.create({ data: { schoolId: null, actorUserId: ids.operator, action: "superuser.school.subscription", targetType: "School", targetId: id, createdAt: new Date(createdAt), meta: JSON.stringify({ schoolId: id, name: "ZZ", kind: "payment", ref: null, amountPaise: 1, billPaise: null, differencePaise: null, ...meta }) } });
  /** One correction row as setSubscription writes it: only what changed, with the reason. */
  const correctionRow = (id: string, createdAt: string, changes: Record<string, unknown>) =>
    db.auditLog.create({ data: { schoolId: null, actorUserId: ids.operator, action: "superuser.school.subscription", targetType: "School", targetId: id, createdAt: new Date(createdAt), meta: JSON.stringify({ schoolId: id, name: "ZZ", ...changes, reason: "ZZ a hand correction" }) } });
  /** The scoped fill run for one school, rolled back if it reached more than that one; then the day it left. */
  async function fill(id: string): Promise<string | null> {
    await db.$transaction(async (tx) => {
      const n = await tx.$executeRawUnsafe(scoped(id));
      if (n > 1) throw new Error(`fill touched ${n} schools`);
    });
    const row = await db.school.findUniqueOrThrow({ where: { id }, select: { subscriptionPaidFromAt: true } });
    return row.subscriptionPaidFromAt?.toISOString().slice(0, 10) ?? null;
  }
  /** A school of the case's own, removed with its rows and its office whatever the case does. */
  async function withSchool(tag: string, data: Record<string, unknown>, run: (id: string) => Promise<void>) {
    const id = await school(tag, { subscriptionPaidAt: at("2026-12-10"), ...data });
    try {
      await run(id);
    } finally {
      await db.auditLog.deleteMany({ where: { targetId: id } });
      await db.school.deleteMany({ where: { id } });
      await db.user.deleteMany({ where: { id: { in: office[id] ?? [] } } });
    }
  }
  const FREE = { subscriptionStatus: "ACTIVE", subscriptionStartsAt: at("2026-12-01"), subscriptionDueAt: at("2028-06-01") };

  it("paid twice in a row in its free months: the first renewal", async () => {
    await withSchool("Finch", { ...FREE, subscriptionDueAt: at("2029-06-01") }, async (id) => {
      await paymentRow(id, "2026-12-10T06:00:00.000Z", { paidOn: "2026-12-10", statusBefore: "TRIAL", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      await paymentRow(id, "2026-12-10T07:00:00.000Z", { paidOn: "2026-12-10", statusBefore: "ACTIVE", renewalBefore: "2028-06-01", renewalAfter: "2029-06-01" });
      expect(await fill(id)).toBe("2027-06-01");
    });
  });
  it("paid once in its free months: that payment's renewal before", async () => {
    await withSchool("Gull", FREE, async (id) => {
      await paymentRow(id, "2026-12-10T06:00:00.000Z", { paidOn: "2026-12-10", statusBefore: "TRIAL", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      expect(await fill(id)).toBe("2027-06-01");
    });
  });
  it("a paid day on record and no payment row: left null", async () => {
    await withSchool("Hawk", FREE, async (id) => {
      expect(await fill(id)).toBeNull();
    });
  });
  it("paid once in its free months, then a correction of its invoice reference only: that payment's renewal before", async () => {
    await withSchool("Junco", FREE, async (id) => {
      await paymentRow(id, "2026-12-10T06:00:00.000Z", { paidOn: "2026-12-10", statusBefore: "TRIAL", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      await correctionRow(id, "2026-12-11T06:00:00.000Z", { invoiceRef: "ZZ-INV-1" });
      expect(await fill(id)).toBe("2027-06-01");
    });
  });
  it("paid once in its free months, then corrections of its renewal only and of its status only (to Suspended): that payment's renewal before", async () => {
    await withSchool("Loon", { ...FREE, subscriptionStatus: "SUSPENDED", subscriptionDueAt: at("2028-08-01") }, async (id) => {
      await paymentRow(id, "2026-12-10T06:00:00.000Z", { paidOn: "2026-12-10", statusBefore: "TRIAL", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      await correctionRow(id, "2026-12-11T06:00:00.000Z", { dueAt: "2028-08-01" });
      await correctionRow(id, "2026-12-12T06:00:00.000Z", { status: "SUSPENDED" });
      expect(await fill(id)).toBe("2027-06-01");
    });
  });
  it("paid once in its free months, its paid day cleared by a correction while Active, then paid again before its renewal: null", async () => {
    await withSchool("Macaw", { ...FREE, subscriptionDueAt: at("2029-06-01"), subscriptionPaidAt: at("2027-01-10") }, async (id) => {
      await paymentRow(id, "2026-12-10T06:00:00.000Z", { paidOn: "2026-12-10", statusBefore: "TRIAL", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      await correctionRow(id, "2026-12-20T06:00:00.000Z", { paidAt: null });
      await paymentRow(id, "2027-01-10T06:00:00.000Z", { paidOn: "2027-01-10", statusBefore: "ACTIVE", renewalBefore: "2028-06-01", renewalAfter: "2029-06-01" });
      expect(await fill(id)).toBeNull();
    });
  });
  it("paid in its free months, set Due by a correction, then paid again: the second payment's renewal before", async () => {
    await withSchool("Quail", { ...FREE, subscriptionDueAt: at("2029-06-01"), subscriptionPaidAt: at("2027-10-01") }, async (id) => {
      await paymentRow(id, "2026-12-10T06:00:00.000Z", { paidOn: "2026-12-10", statusBefore: "TRIAL", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      await correctionRow(id, "2027-09-01T06:00:00.000Z", { status: "DUE" });
      await paymentRow(id, "2027-10-01T06:00:00.000Z", { paidOn: "2027-10-01", statusBefore: "DUE", renewalBefore: "2028-06-01", renewalAfter: "2029-06-01" });
      expect(await fill(id)).toBe("2028-06-01");
    });
  });
  it("paid with no status on record and a renewal after the payment's day, a renewal a correction set: the paid-on day, by the rule's first bullet", async () => {
    await withSchool("Robin", { subscriptionStatus: null, subscriptionDueAt: at("2027-12-10") }, async (id) => {
      await paymentRow(id, "2026-12-10T06:00:00.000Z", { paidOn: "2026-12-10", statusBefore: null, renewalBefore: "2027-06-01", renewalAfter: "2027-12-10" });
      expect(await fill(id)).toBe("2026-12-10");
    });
  });
  it("paid with no status and no renewal on record: the paid-on day", async () => {
    await withSchool("Swift", { subscriptionStatus: null, subscriptionDueAt: at("2027-12-10") }, async (id) => {
      await paymentRow(id, "2026-12-10T06:00:00.000Z", { paidOn: "2026-12-10", statusBefore: null, renewalBefore: null, renewalAfter: "2027-12-10" });
      expect(await fill(id)).toBe("2026-12-10");
    });
  });
  it("paid while Active on its renewal's own day, on the school's clock: the renewal, its year having come", async () => {
    await withSchool("Tern", { ...FREE, subscriptionDueAt: at("2028-06-01") }, async (id) => {
      await paymentRow(id, "2027-06-01T06:00:00.000Z", { paidOn: "2027-06-01", statusBefore: "ACTIVE", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      expect(await fill(id)).toBe("2027-06-01");
    });
  });
  it("paid while Due, its renewal before the payment's day: the renewal", async () => {
    await withSchool("Vireo", { ...FREE, subscriptionDueAt: at("2028-06-01"), subscriptionPaidAt: at("2027-07-15") }, async (id) => {
      await paymentRow(id, "2027-07-15T06:00:00.000Z", { paidOn: "2027-07-15", statusBefore: "DUE", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      expect(await fill(id)).toBe("2027-06-01");
    });
  });
  it("paid in its free months, then a correction that sets a paid day: that payment's renewal before stands", async () => {
    await withSchool("Wren", FREE, async (id) => {
      await paymentRow(id, "2026-12-10T06:00:00.000Z", { paidOn: "2026-12-10", statusBefore: "TRIAL", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      await correctionRow(id, "2026-12-11T06:00:00.000Z", { paidAt: "2026-12-09" });
      expect(await fill(id)).toBe("2027-06-01");
    });
  });
  it("paid while Active at 19:00 UTC on 31 May 2027 at a school on Asia/Kolkata, its renewal on 1 June 2027: the renewal, since it is already 1 June there", async () => {
    await withSchool("Kestrel", { ...FREE, timezone: "Asia/Kolkata", subscriptionDueAt: at("2028-06-01") }, async (id) => {
      await paymentRow(id, "2027-05-31T19:00:00.000Z", { paidOn: "2027-06-01", statusBefore: "ACTIVE", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      expect(await fill(id)).toBe("2027-06-01");
    });
  });
  it("the school's timezone matched in any case: at 19:00 UTC on 31 May 2027 a school on america/new_york is still on 31 May, before its renewal, so that payment keeps the day, here none", async () => {
    await withSchool("Avocet", { ...FREE, timezone: "america/new_york", subscriptionDueAt: at("2028-06-01") }, async (id) => {
      await paymentRow(id, "2027-05-31T19:00:00.000Z", { paidOn: "2027-05-31", statusBefore: "ACTIVE", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      expect(await fill(id)).toBeNull();
    });
  });
  it("a correction whose reason holds a NUL and a lone surrogate, escaped in the log's text, does not fail the fill: the payment's renewal before", async () => {
    await withSchool("Puffin", FREE, async (id) => {
      await paymentRow(id, "2026-12-10T06:00:00.000Z", { paidOn: "2026-12-10", statusBefore: "TRIAL", renewalBefore: "2027-06-01", renewalAfter: "2028-06-01" });
      // JSON.stringify writes the NUL as the six characters \u0000 and the lone surrogate as \ud800: the text column keeps both, jsonb refuses both.
      const meta = JSON.stringify({ schoolId: id, name: "ZZ", invoiceRef: "ZZ-INV-1", reason: "ZZ a reason with a NUL \u0000 and a lone \ud800 in it" });
      expect(meta).toContain("\\u0000");
      expect(meta).toContain("\\ud800");
      await db.auditLog.create({ data: { schoolId: null, actorUserId: ids.operator, action: "superuser.school.subscription", targetType: "School", targetId: id, createdAt: new Date("2026-12-11T06:00:00.000Z"), meta } });
      expect(await fill(id)).toBe("2027-06-01");
    });
  });
});
