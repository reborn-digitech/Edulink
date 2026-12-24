/**
 * THE SALE BY SCHOOL, AS THE APPLICATION ROLE (decision 0012, decision 3 and points 15, 17, 18, 19, 20 and 32). The
 * Student and Teacher plans are offered only at a school enabled for the holder's role, at the price at that school,
 * and to a holder who counts as under eighteen only once the sale for a child under eighteen has been opened; the
 * Expert plan at ours. Each order records how it was priced; a waiting order is handed back only where it was priced
 * alike at the same school; a price that moved while the checkout ran is refused with the price as it now is; the
 * pass's GST rate and service code are the order's and the invoice's where the company has them.
 * An order is paid at its own amount after our price and the school's own price have moved; a purchase writes no row
 * to the school's own log.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts). Each product
 * call runs under a session's cookie, as its request would; set-up, clean-up and every read-back go through a second,
 * owner client. Skipped where the configuration has one role. ZZ schools marked as test fixtures and ZZ-named accounts
 * of this suite's own, removed afterwards with their orders, invoices, entitlements, notices and log rows. The sale's
 * company and our prices come from the sale's own seam, the plans asked for and the day the sale for a child under
 * eighteen opened from theirs; no platform row is written. Orders go through the devbox gateway.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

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
/**
 * The stand-ins, each armed by one case, once, and let go in its finally: at the school's reading for the sale (after
 * the true read, its work runs), at the contracts' price of a school's setting (a year one rupee above, for one
 * discount), and at the gateway's transport (off while armed).
 */
const STAND = vi.hoisted(() => ({
  sale: null as null | { schoolId: string; after: () => Promise<void> },
  price: null as null | { discountBps: number },
  off: false,
}));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/person-plans", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const original = real.schoolForSale as ((schoolId: string) => Promise<unknown>) | undefined;
  if (!original) return real;
  return {
    ...real,
    schoolForSale: async (schoolId: string) => {
      const read = await original(schoolId);
      const armed = STAND.sale;
      if (armed && armed.schoolId === schoolId) {
        STAND.sale = null;
        await armed.after();
      }
      return read;
    },
  };
});
vi.mock("@edulink/contracts", async (importOriginal) => {
  const real = await importOriginal<typeof import("@edulink/contracts")>();
  return {
    ...real,
    schoolPlanPrices: (ours: Parameters<typeof real.schoolPlanPrices>[0], setting: Parameters<typeof real.schoolPlanPrices>[1]) => {
      const out = real.schoolPlanPrices(ours, setting);
      const armed = STAND.price;
      if (!armed || setting.discountBps !== armed.discountBps) return out;
      STAND.price = null;
      return { ...out, yearPaise: out.yearPaise + 100 };
    },
  };
});
vi.mock("@/lib/gig-gateway", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/gig-gateway")>();
  return { ...real, transport: () => (STAND.off ? "off" : real.transport()) };
});

import { PrismaClient } from "@prisma/client";
import { PLAN_FEATURES, type PassPeriod, type PlanCode } from "@edulink/contracts";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import type { Role } from "@/lib/constants";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import * as sale from "@/lib/pass-orders";
import { setActivePlansForTests } from "@/lib/person-plans";
import { setPlanSaleDaysForTests } from "@/lib/plan-sale-days";
import { setMemberBirthdate } from "@/lib/birthdate";
import { syncStandinGuardian } from "@/lib/standin-guardian";
import { askConfirmation } from "@/lib/plan-ask";
import { translator } from "@/lib/i18n/dictionary";
import type { CompanyDetails } from "@/lib/gig-payments";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const PREFIX = `ZZ Sale By School ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-salebyschool-${who}-${STAMP}@test.invalid`;
const TWENTY = "2006-06-01";
const SEVENTEEN = "2009-08-01";
const born = (key: string) => new Date(`${key}T00:00:00.000Z`);

/** The pass's own GST rate and service code beside the company's. */
const COMPANY: CompanyDetails = { legalName: "ZZ Shalaghar Sale Private Limited", gstin: "27AAACZ1234A1Z5", address: "ZZ 3 Test Road, Pune", stateCode: "27", sacCode: "998431", invoicePrefix: "ZY", gstPercent: 18, passGstPercent: 12, passSacCode: "9992", missing: [] };
/** The company with no rate or code of the pass's own. */
const COMPANY_PLAIN: CompanyDetails = { legalName: COMPANY.legalName, gstin: COMPANY.gstin, address: COMPANY.address, stateCode: COMPANY.stateCode, sacCode: COMPANY.sacCode, invoicePrefix: COMPANY.invoicePrefix, gstPercent: 18, missing: [] };
/** The text production's error format (db.ts, "minimal") gives for an insert whose figures the database refuses. */
const MINIMAL = "\nInvalid `prisma.passOrder.create()` invocation:\n\n\nError occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: \"23514\", message: \"new row for relation \\\"PassOrder\\\" violates check constraint \\\"PassOrder_pricing_check\\\"\", severity: \"ERROR\", detail: Some(\"Failing row contains (cmxtij1fv00010reapwpxpga3, cmxtij1ft00000rea7vzhd1is, cmxtij1ft00000rea7vzhd1is, STUDENT, MONTH, 9900, 1188, 11088, 12, pending_zzsalebyschool1797630067695, null, CREATED, null, null, null, null, null, null, 2026-12-18 21:41:07.723, null, 9900, null, null, null).\"), column: None, hint: None }), transient: false })";
const PRICES = { STUDENT: { monthly: 9_900, yearly: 99_900 }, TEACHER: { monthly: 19_900, yearly: 199_900 }, EXPERT: { monthly: 49_900, yearly: 499_900 } };
const SHUT = { firstOnSale: null, minorSaleOpened: null };
const OPEN = { firstOnSale: null, minorSaleOpened: new Date("2026-12-01T00:00:00.000Z") };

/** The suite's schools, each its own: what each is enabled for and how it prices a plan. */
type At = "discount" | "own" | "plain" | "shut" | "college" | "split" | "tenth" | "hundredth" | "checked";
const SCHOOL: Record<At, { tag: string; data: Record<string, unknown> }> = {
  discount: { tag: "D", data: { studentPlanOpen: true, teacherPlanOpen: true, studentPlanDiscountBps: 5_000 } },
  own: { tag: "O", data: { studentPlanOpen: true, studentPlanMonthPaise: 7_000, studentPlanYearPaise: 70_000 } },
  plain: { tag: "P", data: { studentPlanOpen: true, teacherPlanOpen: true, verifiedAt: new Date() } },
  shut: { tag: "X", data: {} },
  college: { tag: "K", data: { kind: "COLLEGE", studentPlanOpen: true, teacherPlanOpen: true } },
  split: { tag: "L", data: { studentPlanOpen: true, studentPlanMonthPaise: 5_000, studentPlanYearPaise: 150_000 } },
  tenth: { tag: "T", data: { studentPlanOpen: true, studentPlanDiscountBps: 1_000 } },
  hundredth: { tag: "H", data: { teacherPlanOpen: true, teacherPlanDiscountBps: 100 } },
  checked: { tag: "C", data: { teacherPlanOpen: true, verifiedAt: new Date() } },
};

const at: Partial<Record<At, string>> = {};
const people: string[] = [];
const schools: string[] = [];
let seq = 0;

const where = (place: At) => at[place]!;

async function school(place: At): Promise<string> {
  const { tag, data } = SCHOOL[place];
  const id = (
    await owner.school.create({
      data: { isTestFixture: true, name: `${PREFIX} ${place}`, slug: `zz-salebyschool-${place}-${STAMP}`, code: `ZSB${tag}${TAIL}`, contactEmail: MAIL(`school-${place}`), timezone: "Asia/Kolkata", ...data },
      select: { id: true },
    })
  ).id;
  schools.push(id);
  return id;
}

/** An account of this suite: no date of birth and the mark "not under eighteen", unless said otherwise. */
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  seq += 1;
  const label = `${tag}${seq}`;
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${label}`, email: MAIL(label.toLowerCase()), prefs: "{}", isTestFixture: true, birthdate: null, isMinor: false, ...data }, select: { id: true } })).id;
  people.push(id);
  return id;
}

/** A place of a role at one of the suite's schools, on the roll and active. */
async function seat(account: string, place: At, role: string): Promise<string> {
  seq += 1;
  const data = { userId: account, schoolId: where(place), role, status: "ACTIVE", joinedAt: new Date(Date.now() - 300 * 86_400_000), ...(role === "STUDENT" ? { studentCode: `STU-ZSB${TAIL}-${seq}` } : {}) };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}

/** A parent's link to a pupil's place. */
const linked = (parent: string, place: At, membership: string) =>
  owner.guardianship.create({ data: { parentUserId: parent, studentMembershipId: membership, studentSchoolId: where(place), relation: "PARENT", status: "ACTIVE" }, select: { id: true } });

/** A pupil of seventeen at one of the suite's schools, with a parent linked. */
async function family(place: At): Promise<{ pupil: string; membership: string; parent: string }> {
  const pupil = await person("Pupil", { birthdate: born(SEVENTEEN) });
  const membership = await seat(pupil, place, "STUDENT");
  const parent = await person("Parent");
  await linked(parent, place, membership);
  return { pupil, membership, parent };
}

/**
 * Work done as a person signed in at one of the suite's schools in a role, or in a role with no school: under that
 * session's cookie, removed again.
 */
async function as<T>(account: string, place: At | null, role: string, work: (ctx: ActiveContext) => Promise<T>): Promise<T> {
  __resetCookies();
  __setHeaders({});
  const own = await createSession(account, { schoolId: place ? where(place) : null, role: role as Role });
  try {
    const ctx = await getSession();
    if (!ctx) throw new Error(`no session for ${role}`);
    return await work(ctx);
  } finally {
    __resetCookies();
    await owner.session.deleteMany({ where: { id: own } });
  }
}

/** The offers in a word each: "<plan> <state>", or "none". */
const offersOf = (o: { offers: { plan: string; buy: string }[] }) => (o.offers.length ? o.offers.map((x) => `${x.plan} ${x.buy}`).join(", ") : "none");
/** One plan's state among the offers, or "none". */
const stateOf = (o: { offers: { plan: string; buy: string }[] }, plan: PlanCode) => o.offers.find((x) => x.plan === plan)?.buy ?? "none";
/** A plan's periods offered, each "<period> <amount>". */
const periodsOf = (o: { offers: { plan: string; prices: { period: string; amountPaise: number }[] }[] }, plan: PlanCode) =>
  o.offers.find((x) => x.plan === plan)?.prices.map((p) => `${p.period} ${p.amountPaise}`).join(" ") ?? "none";

type Bought = { said: string; orderId: string | null; vars: Record<string, string | number> };
/** A checkout in a word: "opened" with its order, the refusal's key with the amount it names, or the error's key. */
async function checkout(account: string, place: At | null, role: string, input: { plan: PlanCode; period: PassPeriod; studentMembershipId?: string }): Promise<Bought> {
  try {
    const r = await as(account, place, role, (ctx) => sale.openPassCheckout(ctx, input));
    if (r.ok) return { said: "opened", orderId: r.order.id, vars: {} };
    return { said: r.vars?.amount !== undefined ? `${r.errorKey} ${r.vars.amount}` : r.errorKey, orderId: null, vars: r.vars ?? {} };
  } catch (error) {
    return { said: (error as { key?: string }).key ?? "thrown", orderId: null, vars: {} };
  }
}

/** The ask of a parent in a word: how many guardians it reached, as the ask answers it, or the refusal's key. */
async function ask(pupil: string, place: At): Promise<string> {
  try {
    return `told ${(await as(pupil, place, "STUDENT", (ctx) => sale.askGuardianForPass(ctx, "STUDENT"))).told}`;
  } catch (error) {
    return (error as { key?: string }).key ?? "thrown";
  }
}

const orders = (account: string) => owner.passOrder.count({ where: { payerUserId: account } });
const asks = (account: string) => owner.notification.count({ where: { userId: account, titleKey: "passes.notifAsk" } });
const amountOf = async (b: Bought) => (b.orderId ? String((await owner.passOrder.findUniqueOrThrow({ where: { id: b.orderId }, select: { amountPaise: true } })).amountPaise) : b.said);

/** How an order was priced, a word each: the school, our price, the discount, the own price ("none" where not set). */
async function recordOf(b: Bought): Promise<string> {
  if (!b.orderId) return b.said;
  const o = await owner.passOrder.findUniqueOrThrow({ where: { id: b.orderId }, select: { pricedAtSchoolId: true, listPricePaise: true, schoolDiscountBps: true, schoolOwnPricePaise: true } });
  const named = (Object.keys(at) as At[]).find((place) => at[place] === o.pricedAtSchoolId);
  return [o.pricedAtSchoolId ? (named ?? "another") : "none", o.listPricePaise ?? "none", o.schoolDiscountBps ?? "none", o.schoolOwnPricePaise ?? "none"].join("|");
}

/** Work with the sale for a child under eighteen open, shut again after it. */
async function childSaleOpen<T>(work: () => Promise<T>): Promise<T> {
  setPlanSaleDaysForTests(OPEN);
  try {
    return await work();
  } finally {
    setPlanSaleDaysForTests(SHUT);
  }
}

/**
 * A pupil of seventeen whose only guardian is the school's stand-in: in a class whose LEAD is the teacher, or in none,
 * where the office's member stands in. The stand-in is read back as the link was written.
 */
async function standIn(place: At, lead: boolean): Promise<{ pupil: string; membership: string; standin: string }> {
  const office = await person("Office");
  await seat(office, place, "ADMIN");
  const pupil = await person("Pupil", { birthdate: born(SEVENTEEN) });
  const membership = await seat(pupil, place, "STUDENT");
  let standin = office;
  if (lead) {
    standin = await person("ClassTeacher");
    const teacherPlace = await seat(standin, place, "TEACHER");
    seq += 1;
    const klass = await owner.class.create({ data: { schoolId: where(place), name: `${PREFIX} class ${seq}`, joinCode: `ZB${TAIL}${seq}` }, select: { id: true } });
    await owner.classTeacher.create({ data: { classId: klass.id, schoolId: where(place), teacherMembershipId: teacherPlace, role: "LEAD" } });
    await owner.enrollment.create({ data: { classId: klass.id, schoolId: where(place), studentMembershipId: membership, status: "ACTIVE" } });
  }
  await as(office, place, "ADMIN", () => syncStandinGuardian({ schoolId: where(place), studentMembershipId: membership, actorUserId: office }));
  const link = await owner.guardianship.findFirst({ where: { studentMembershipId: membership, status: "ACTIVE" }, select: { parentUserId: true } });
  return { pupil, membership, standin: link?.parentUserId ?? standin };
}

beforeAll(async () => {
  if (!ENV.appUser) return;
  setPassSaleForTests();
  setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
  setPlanSaleDaysForTests(SHUT);
  for (const place of Object.keys(SCHOOL) as At[]) at[place] = await school(place);
}, 120_000);

afterEach(() => {
  STAND.sale = null;
  STAND.price = null;
  STAND.off = false;
  if (!ENV.appUser) return;
  setPassSaleForTests();
  setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
  setPlanSaleDaysForTests(SHUT);
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (ENV.appUser) {
    sale.setPassSaleForTests(null);
    setActivePlansForTests([]);
    setPlanSaleDaysForTests(null);
  }
  if (schools.length > 0 || people.length > 0) {
    const made = (await owner.passOrder.findMany({ where: { OR: [{ userId: { in: people } }, { payerUserId: { in: people } }] }, select: { id: true } })).map((o) => o.id);
    await owner.passInvoice.deleteMany({ where: { passOrderId: { in: made } } });
    await owner.passOrder.deleteMany({ where: { id: { in: made } } });
    await owner.entitlement.deleteMany({ where: { userId: { in: people } } });
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: [...people, ...made] } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: people } } });
    await owner.session.deleteMany({ where: { userId: { in: people } } });
    // The office's day's count of date-of-birth saves, by this suite's own accounts.
    for (const account of people) await owner.rateLimit.deleteMany({ where: { bucket: { startsWith: "birthdate-set:", contains: account } } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    await owner.expertProfile.deleteMany({ where: { userId: { in: people } } });
    // The schools' own rows go with them: places, classes, enrolments.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
  }
  await owner.$disconnect();
});

/** The suite's company and our prices through the sale's own seam. */
function setPassSaleForTests(company: CompanyDetails = COMPANY, prices: typeof PRICES = PRICES): void {
  sale.setPassSaleForTests({ company, prices });
}

describe.skipIf(!ENV.appUser)("the sale by school, as the application role", () => {
  it("the suite's connection is the application's role, neither a superuser nor BYPASSRLS", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(`${who?.name === ENV.appUser} ${who?.bypass} ${who?.superuser}`, "the role").toBe("true false false");
  });

  it("a student who is eighteen or over at a school not enabled for its students is offered no plan, and a checkout there is refused as a plan not on sale is, with no order written", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "shut", "STUDENT");
    expect(offersOf(await as(student, "shut", "STUDENT", (ctx) => sale.passOverview(ctx))), "the offers").toBe("none");
    expect((await checkout(student, "shut", "STUDENT", { plan: "STUDENT", period: "YEAR" })).said, "the checkout").toBe("passes.refuseNotOnSale");
    expect(await orders(student), "the orders").toBe(0);
  });

  it("a teacher at a school not enabled for its teachers is offered no plan, and a checkout there is refused the same way", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "own", "TEACHER");
    expect(offersOf(await as(teacher, "own", "TEACHER", (ctx) => sale.passOverview(ctx))), "the offers").toBe("none");
    expect((await checkout(teacher, "own", "TEACHER", { plan: "TEACHER", period: "YEAR" })).said, "the checkout").toBe("passes.refuseNotOnSale");
    expect(await orders(teacher), "the orders").toBe(0);
  });

  it("a college's teacher is offered no plan, its switch for teachers on", async () => {
    const teacher = await person("CollegeTeacher");
    await seat(teacher, "college", "TEACHER");
    expect(offersOf(await as(teacher, "college", "TEACHER", (ctx) => sale.passOverview(ctx))), "the offers").toBe("none");
    expect((await checkout(teacher, "college", "TEACHER", { plan: "TEACHER", period: "YEAR" })).said, "the checkout").toBe("passes.refuseNotOnSale");
  });

  it("at a school with a discount the order's amount is our price less the discount, to the whole rupee, and the order records the school, our price and the discount", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "discount", "STUDENT");
    const bought = await checkout(student, "discount", "STUDENT", { plan: "STUDENT", period: "YEAR" });
    expect(await amountOf(bought), "the amount").toBe("50000");
    expect(await recordOf(bought), "the record").toBe("discount|99900|5000|none");
  });

  it("at a school with its own prices the order's amount is the school's price, and the order records it", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "own", "STUDENT");
    const bought = await checkout(student, "own", "STUDENT", { plan: "STUDENT", period: "YEAR" });
    expect(await amountOf(bought), "the amount").toBe("70000");
    expect(await recordOf(bought), "the record").toBe("own|99900|none|70000");
  });

  it("at a school with no setting the order records the school and our price", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "plain", "TEACHER");
    const bought = await checkout(teacher, "plain", "TEACHER", { plan: "TEACHER", period: "YEAR" });
    expect(await recordOf(bought), "the record").toBe("plain|199900|none|none");
    expect(await amountOf(bought), "the amount").toBe("199900");
  });

  it("a purchase of the Expert plan records our price and no school", async () => {
    const expert = await person("Expert");
    await owner.expertProfile.create({ data: { userId: expert, headline: `${PREFIX} expert` } });
    const bought = await checkout(expert, null, "EXPERT", { plan: "EXPERT", period: "MONTH" });
    expect(await recordOf(bought), "the record").toBe("none|49900|none|none");
  });

  it("a guardian with one child at a school with a discount and one at a school not enabled is offered one plan, at that child's school's price (the sale for a child open)", async () => {
    const parent = await person("Parent");
    const first = await person("First", { birthdate: born(SEVENTEEN) });
    const second = await person("Second", { birthdate: born(SEVENTEEN) });
    await linked(parent, "discount", await seat(first, "discount", "STUDENT"));
    await linked(parent, "shut", await seat(second, "shut", "STUDENT"));
    const word = (userId: string) => (userId === first ? "first" : userId === second ? "second" : "another");
    await childSaleOpen(async () => {
      const seen = await as(parent, null, "PARENT", (ctx) => sale.passOverview(ctx));
      const month = seen.offers.map((o) => `${word(o.holder.userId)} ${o.prices.find((p) => p.period === "MONTH")?.amountPaise ?? "none"}`).join(", ");
      expect(month, "the offers").toBe("first 5000");
      expect(stateOf(seen, "STUDENT"), "the state").toBe("PAY");
    });
  });

  it("a person at two schools is judged at the one they are working in: an offer at one, none at the other", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "plain", "STUDENT");
    await seat(student, "shut", "STUDENT");
    expect(offersOf(await as(student, "shut", "STUDENT", (ctx) => sale.passOverview(ctx))), "at the school not enabled").toBe("none");
    expect(offersOf(await as(student, "plain", "STUDENT", (ctx) => sale.passOverview(ctx))), "at the school enabled").toBe("STUDENT PAY");
  });

  it("while the sale for a child under eighteen is shut, a pupil under eighteen reads not on sale, the ask is refused and no guardian receives a notice, a guardian's offer is not on sale and its checkout refused with no order, and a student who is eighteen or over at the same school pays", async () => {
    const { pupil, membership, parent } = await family("plain");
    expect(stateOf(await as(pupil, "plain", "STUDENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "the pupil's own offer").toBe("NOT_ON_SALE");
    expect(await ask(pupil, "plain"), "the ask").toBe("passes.refuseNotOnSale");
    expect(await asks(parent), "the notices").toBe(0);
    expect(stateOf(await as(parent, null, "PARENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "the guardian's offer").toBe("NOT_ON_SALE");
    expect((await checkout(parent, null, "PARENT", { plan: "STUDENT", period: "MONTH", studentMembershipId: membership })).said, "the guardian's checkout").toBe("passes.refuseNotOnSale");
    expect(await orders(parent), "the orders").toBe(0);
    const adult = await person("Adult", { birthdate: born(TWENTY) });
    await seat(adult, "plain", "STUDENT");
    expect(stateOf(await as(adult, "plain", "STUDENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "the student of twenty").toBe("PAY");
  });

  it("once that sale is open the pupil asks and the guardian pays", async () => {
    const { pupil, membership, parent } = await family("plain");
    await childSaleOpen(async () => {
      expect(stateOf(await as(pupil, "plain", "STUDENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "the pupil's own offer").toBe("ASK_GUARDIAN");
      expect(await ask(pupil, "plain"), "the ask").toBe("told 1");
      expect(stateOf(await as(parent, null, "PARENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "the guardian's offer").toBe("PAY");
      expect((await checkout(parent, null, "PARENT", { plan: "STUDENT", period: "MONTH", studentMembershipId: membership })).said, "the guardian's checkout").toBe("opened");
    });
  });

  it("a student with no date of birth on record, at a school and at a college, reads not on sale while that sale is shut and a checkout is refused with no order; once it is open they ask a parent and never pay", async () => {
    const atSchool = await person("Undated");
    await seat(atSchool, "plain", "STUDENT");
    const atCollege = await person("Undated");
    await seat(atCollege, "college", "STUDENT");
    expect(stateOf(await as(atSchool, "plain", "STUDENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "at the school").toBe("NOT_ON_SALE");
    expect(stateOf(await as(atCollege, "college", "STUDENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "at the college").toBe("NOT_ON_SALE");
    expect((await checkout(atSchool, "plain", "STUDENT", { plan: "STUDENT", period: "YEAR" })).said, "the checkout").toBe("passes.refuseNotOnSale");
    expect((await orders(atSchool)) + (await orders(atCollege)), "the orders").toBe(0);
    await childSaleOpen(async () => {
      expect(stateOf(await as(atSchool, "plain", "STUDENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "at the school, open").toBe("ASK_GUARDIAN");
      expect(stateOf(await as(atCollege, "college", "STUDENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "at the college, open").toBe("ASK_GUARDIAN");
      expect((await checkout(atSchool, "plain", "STUDENT", { plan: "STUDENT", period: "YEAR" })).said, "the checkout, open").toBe("passes.refuseAskGuardian");
    });
  });

  it("once the office sets a date of birth that shows eighteen or over, through its own writer, that student pays", async () => {
    const office = await person("Office");
    await seat(office, "plain", "ADMIN");
    const student = await person("Undated");
    const membership = await seat(student, "plain", "STUDENT");
    const saved = await as(office, "plain", "ADMIN", (ctx) => setMemberBirthdate(ctx, membership, TWENTY));
    expect(stateOf(await as(student, "plain", "STUDENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "the offer").toBe("PAY");
    expect(saved.ok, "the save").toBe(true);
  });

  it("a guardian's child with no date of birth on record follows that sale and is never offered to buy their own", async () => {
    const parent = await person("Parent");
    const child = await person("Undated");
    await linked(parent, "plain", await seat(child, "plain", "STUDENT"));
    expect(stateOf(await as(parent, null, "PARENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "while it is shut").toBe("NOT_ON_SALE");
    await childSaleOpen(async () => {
      expect(stateOf(await as(parent, null, "PARENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "once it is open").toBe("PAY");
    });
  });

  it("a teacher with no date of birth on record pays for the Teacher plan while that sale is shut, and so does one who is also a student at another school, the teacher's school being one the operator has checked", async () => {
    const teacher = await person("Undated");
    await seat(teacher, "plain", "TEACHER");
    expect(stateOf(await as(teacher, "plain", "TEACHER", (ctx) => sale.passOverview(ctx)), "TEACHER"), "the teacher").toBe("PAY");
    const also = await person("Undated");
    await seat(also, "checked", "TEACHER");
    await seat(also, "shut", "STUDENT");
    expect(stateOf(await as(also, "checked", "TEACHER", (ctx) => sale.passOverview(ctx)), "TEACHER"), "the teacher who studies").toBe("PAY");
  });

  it("the Expert plan's offer does not wait for the sale for a child under eighteen", async () => {
    const expert = await person("Undated");
    await owner.expertProfile.create({ data: { userId: expert, headline: `${PREFIX} expert` } });
    await seat(expert, "plain", "STUDENT");
    expect(stateOf(await as(expert, null, "EXPERT", (ctx) => sale.passOverview(ctx)), "EXPERT"), "the Expert offer").toBe("ASK_GUARDIAN");
  });

  it("the ask is refused while the gateway is off, and no guardian receives a notice", async () => {
    const { pupil, parent } = await family("plain");
    await childSaleOpen(async () => {
      STAND.off = true;
      try {
        expect(await ask(pupil, "plain"), "the ask").toBe("passes.refuseNotOnSale");
      } finally {
        STAND.off = false;
      }
    });
    expect(await asks(parent), "the notices").toBe(0);
  });

  it("the ask is refused at a school not enabled for its students, and no guardian receives a notice", async () => {
    const { pupil, parent } = await family("shut");
    await childSaleOpen(async () => {
      expect(await ask(pupil, "shut"), "the ask").toBe("passes.refuseNotOnSale");
    });
    expect(await asks(parent), "the notices").toBe(0);
  });

  it("a pupil whose only guardian is the school's stand-in, the class's teacher, with that sale open: the ask's notice reaches the stand-in once that day, and in the guardian's entry the stand-in is offered the pupil's plan at the pupil's school's price and the checkout opens", async () => {
    const { pupil, membership, standin } = await standIn("discount", true);
    await childSaleOpen(async () => {
      expect(await ask(pupil, "discount"), "the ask").toBe("told 1");
      expect(await asks(standin), "the stand-in's notices").toBe(1);
      const seen = await as(standin, null, "PARENT", (ctx) => sale.passOverview(ctx));
      const month = seen.offers.find((o) => o.holder.studentMembershipId === membership)?.prices.find((p) => p.period === "MONTH")?.amountPaise;
      expect(String(month ?? "none"), "the price").toBe("5000");
      expect((await checkout(standin, null, "PARENT", { plan: "STUDENT", period: "MONTH", studentMembershipId: membership })).said, "the checkout").toBe("opened");
    });
  });

  it("the same where the stand-in is the member of the office", async () => {
    const { pupil, membership, standin } = await standIn("discount", false);
    await childSaleOpen(async () => {
      expect(await ask(pupil, "discount"), "the ask").toBe("told 1");
      expect(await asks(standin), "the stand-in's notices").toBe(1);
      const seen = await as(standin, null, "PARENT", (ctx) => sale.passOverview(ctx));
      const month = seen.offers.find((o) => o.holder.studentMembershipId === membership)?.prices.find((p) => p.period === "MONTH")?.amountPaise;
      expect(String(month ?? "none"), "the price").toBe("5000");
      expect((await checkout(standin, null, "PARENT", { plan: "STUDENT", period: "MONTH", studentMembershipId: membership })).said, "the checkout").toBe("opened");
    });
  });

  it("with that sale shut the stand-in's offer is not on sale, and the ask is refused with no notice sent", async () => {
    const { pupil, membership, standin } = await standIn("discount", true);
    const seen = await as(standin, null, "PARENT", (ctx) => sale.passOverview(ctx));
    expect(seen.offers.find((o) => o.holder.studentMembershipId === membership)?.buy ?? "none", "the stand-in's offer").toBe("NOT_ON_SALE");
    expect(await ask(pupil, "discount"), "the ask").toBe("passes.refuseNotOnSale");
    expect(await asks(standin), "the notices").toBe(0);
  });

  it("once a parent is linked the stand-in is released: the next ask's notice reaches the parent alone, and the former stand-in is offered nothing for the pupil and refused at the checkout", async () => {
    const { pupil, membership, standin } = await standIn("discount", true);
    const parent = await person("Parent");
    await linked(parent, "discount", membership);
    const office = await person("Office");
    await seat(office, "discount", "ADMIN");
    await as(office, "discount", "ADMIN", () => syncStandinGuardian({ schoolId: where("discount"), studentMembershipId: membership, actorUserId: office }));
    await childSaleOpen(async () => {
      expect(await ask(pupil, "discount"), "the ask").toBe("told 1");
      expect(`${await asks(parent)} ${await asks(standin)}`, "the notices").toBe("1 0");
      expect(offersOf(await as(standin, null, "PARENT", (ctx) => sale.passOverview(ctx))), "the former stand-in").toBe("none");
      expect((await checkout(standin, null, "PARENT", { plan: "STUDENT", period: "MONTH", studentMembershipId: membership })).said, "the checkout").toBe("access.notYourChild");
    });
  });

  it("a waiting order is handed back only at the school it was priced at: a second checkout at another school with the same total makes a new one", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "plain", "TEACHER");
    await seat(teacher, "discount", "TEACHER");
    const first = await checkout(teacher, "plain", "TEACHER", { plan: "TEACHER", period: "MONTH" });
    const second = await checkout(teacher, "discount", "TEACHER", { plan: "TEACHER", period: "MONTH" });
    expect(second.orderId === first.orderId ? "the first" : "a new one", "the second order").toBe("a new one");
    expect(`${first.said} ${second.said}`, "the checkouts").toBe("opened opened");
  });

  it("a waiting order with no recorded price is not handed back", async () => {
    const expert = await person("Expert");
    await owner.expertProfile.create({ data: { userId: expert, headline: `${PREFIX} expert` } });
    const seen = await as(expert, null, "EXPERT", (ctx) => sale.passOverview(ctx));
    const month = seen.offers.find((o) => o.plan === "EXPERT")?.prices.find((p) => p.period === "MONTH");
    if (!month) throw new Error("no Expert month offered");
    // A waiting Expert order with none of the four figures, its total as the checkout will reckon it.
    const old = await owner.passOrder.create({
      data: { userId: expert, payerUserId: expert, planCode: "EXPERT", period: "MONTH", amountPaise: month.amountPaise, gstPaise: month.gstPaise, totalPaise: month.totalPaise, gstPercent: seen.gstPercent, gatewayOrderId: `order_zzsalebyschool${STAMP}old`, status: "CREATED" },
      select: { id: true },
    });
    const bought = await checkout(expert, null, "EXPERT", { plan: "EXPERT", period: "MONTH" });
    expect(bought.orderId === old.id ? "the old row" : "a new one", "the order").toBe("a new one");
  });

  it("a waiting order priced alike at the same school is handed back", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "plain", "TEACHER");
    const first = await checkout(teacher, "plain", "TEACHER", { plan: "TEACHER", period: "MONTH" });
    const second = await checkout(teacher, "plain", "TEACHER", { plan: "TEACHER", period: "MONTH" });
    expect(second.orderId !== null && second.orderId === first.orderId ? "the first" : "a new one", "the second order").toBe("the first");
  });

  it("a price that moved while the checkout ran is refused with the price as it now is, and nothing is written", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "own", "STUDENT");
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    STAND.sale = {
      schoolId: where("own"),
      after: async () => {
        await owner.school.update({ where: { id: where("own") }, data: { studentPlanMonthPaise: 5_000, studentPlanYearPaise: 50_000 } });
        setPassSaleForTests(COMPANY, { ...PRICES, STUDENT: { monthly: 6_000, yearly: 60_000 } });
      },
    };
    try {
      const bought = await checkout(student, "own", "STUDENT", { plan: "STUDENT", period: "YEAR" });
      expect(bought.said, "the answer").toBe("passes.refusePriceChanged 50000");
      expect(`${bought.vars.amount} ${bought.vars.total}`, "the total").toBe("50000 56000");
      expect(logged.mock.calls.filter((c) => String(c[0]).startsWith("[pass-orders]")).length, "the lines logged").toBe(0);
      expect(await orders(student), "the orders").toBe(0);
    } finally {
      STAND.sale = null;
      logged.mockRestore();
      setPassSaleForTests();
      await owner.school.update({ where: { id: where("own") }, data: { studentPlanMonthPaise: 7_000, studentPlanYearPaise: 70_000 } });
    }
  });

  it("an order that the database's check of its figures refuses is answered by the same refusal, and one line names the check", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "discount", "STUDENT");
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    STAND.price = { discountBps: 5_000 };
    try {
      const bought = await checkout(student, "discount", "STUDENT", { plan: "STUDENT", period: "YEAR" });
      expect(bought.said, "the answer").toBe("passes.refusePriceChanged 50000");
      const lines = logged.mock.calls.map((c) => String(c[0])).filter((line) => line.startsWith("[pass-orders]"));
      expect(lines.join(" / "), "the line logged").toBe("[pass-orders] the database refused an order's figures: PassOrder_pricing_check");
      expect(await orders(student), "the orders").toBe(0);
      // The text production's error format gives for such an insert (db.ts, "minimal"): the check's name read from it.
      expect(sale.orderCheckRefusal(new Error(MINIMAL)), "the minimal format").toBe("PassOrder_pricing_check");
    } finally {
      STAND.price = null;
      logged.mockRestore();
    }
  });

  it("a school's setting that cannot stand against our price offers no period there, and a checkout is refused as a plan not on sale is", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "split", "STUDENT");
    expect(stateOf(await as(student, "split", "STUDENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "the offer").toBe("NOT_ON_SALE");
    expect((await checkout(student, "split", "STUDENT", { plan: "STUDENT", period: "MONTH" })).said, "the checkout").toBe("passes.refuseNotOnSale");
    expect(await orders(student), "the orders").toBe(0);
  });

  it("the pass's GST rate and service code, where the company has them, are the order's and the invoice's", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "plain", "TEACHER");
    const seen = await as(teacher, "plain", "TEACHER", (ctx) => sale.passOverview(ctx));
    const opened = await as(teacher, "plain", "TEACHER", (ctx) => sale.openPassCheckout(ctx, { plan: "TEACHER", period: "MONTH" }));
    if (!opened.ok) throw new Error(`the checkout: ${opened.errorKey}`);
    const paid = await as(teacher, "plain", "TEACHER", () => sale.markPassPaid({ orderId: opened.checkout.orderId, gatewayPaymentId: `pay_zzsalebyschool${STAMP}r`, amountPaise: opened.checkout.amountPaise }));
    const order = await owner.passOrder.findUniqueOrThrow({ where: { id: opened.order.id }, select: { gstPercent: true, totalPaise: true, invoiceId: true } });
    const invoice = order.invoiceId ? await owner.passInvoice.findUnique({ where: { id: order.invoiceId }, select: { sacCode: true } }) : null;
    expect(`${order.gstPercent}|${invoice?.sacCode ?? "none"}`, "the rate and the code").toBe("12|9992");
    expect(paid.outcome, "the payment").toBe("settled");
    expect(seen.gstPercent, "the overview's rate").toBe(order.gstPercent);
    expect(seen.offers.find((o) => o.plan === "TEACHER")?.prices.find((p) => p.period === "MONTH")?.totalPaise, "the offer's total").toBe(order.totalPaise);
  });

  it("a waiting order is paid after its school's switch is turned off, and the plan opens", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "checked", "TEACHER");
    const opened = await as(teacher, "checked", "TEACHER", (ctx) => sale.openPassCheckout(ctx, { plan: "TEACHER", period: "MONTH" }));
    if (!opened.ok) throw new Error(`the checkout: ${opened.errorKey}`);
    await owner.school.update({ where: { id: where("checked") }, data: { teacherPlanOpen: false } });
    try {
      const paid = await as(teacher, "checked", "TEACHER", () => sale.markPassPaid({ orderId: opened.checkout.orderId, gatewayPaymentId: `pay_zzsalebyschool${STAMP}s`, amountPaise: opened.checkout.amountPaise }));
      const held = (await as(teacher, "checked", "TEACHER", (ctx) => sale.passOverview(ctx))).held.map((h) => h.plan).join(" ");
      expect(`${paid.outcome} ${held}`, "the plan").toBe("settled TEACHER");
    } finally {
      await owner.school.update({ where: { id: where("checked") }, data: { teacherPlanOpen: true } });
    }
  });

  it("an order opened at Pay is paid at its own amount after our price and the school's own price have both moved, and the plan opens", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "own", "STUDENT");
    const opened = await as(student, "own", "STUDENT", (ctx) => sale.openPassCheckout(ctx, { plan: "STUDENT", period: "MONTH" }));
    if (!opened.ok) throw new Error(`the checkout: ${opened.errorKey}`);
    await owner.school.update({ where: { id: where("own") }, data: { studentPlanMonthPaise: 6_000, studentPlanYearPaise: 60_000 } });
    setPassSaleForTests(COMPANY, { ...PRICES, STUDENT: { monthly: 8_900, yearly: 89_900 } });
    try {
      const paid = await as(student, "own", "STUDENT", () => sale.markPassPaid({ orderId: opened.checkout.orderId, gatewayPaymentId: `pay_zzsalebyschool${STAMP}t`, amountPaise: opened.checkout.amountPaise }));
      const order = await owner.passOrder.findUniqueOrThrow({ where: { id: opened.order.id }, select: { status: true, amountPaise: true } });
      const held = (await as(student, "own", "STUDENT", (ctx) => sale.passOverview(ctx))).held.map((h) => h.plan).join(" ");
      expect(`${paid.outcome} ${order.status} ${order.amountPaise} ${held || "none"}`, "paid after the prices moved").toBe("settled PAID 7000 STUDENT");
    } finally {
      setPassSaleForTests();
      await owner.school.update({ where: { id: where("own") }, data: { studentPlanMonthPaise: 7_000, studentPlanYearPaise: 70_000 } });
    }
  });

  it("a purchase writes no row to the school's own log: the order's two rows are in no school's", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "plain", "TEACHER");
    const schoolRows = () => owner.auditLog.count({ where: { schoolId: where("plain") } });
    const rowsBefore = await schoolRows();
    const opened = await as(teacher, "plain", "TEACHER", (ctx) => sale.openPassCheckout(ctx, { plan: "TEACHER", period: "MONTH" }));
    if (!opened.ok) throw new Error(`the checkout: ${opened.errorKey}`);
    const paid = await as(teacher, "plain", "TEACHER", () => sale.markPassPaid({ orderId: opened.checkout.orderId, gatewayPaymentId: `pay_zzsalebyschool${STAMP}u`, amountPaise: opened.checkout.amountPaise }));
    const rowsAdded = (await schoolRows()) - rowsBefore;
    const ofNoSchool = await owner.auditLog.count({ where: { schoolId: null, targetId: opened.order.id } });
    expect(`${paid.outcome} ${rowsAdded} ${ofNoSchool}`, "the school's log, no school's").toBe("settled 0 2");
  });

  it("with no plan asked for, every state, price and field of the overview is as before, at the school with a discount and at the school not enabled alike", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "discount", "STUDENT");
    await seat(student, "shut", "STUDENT");
    setPassSaleForTests(COMPANY_PLAIN);
    setActivePlansForTests([]);
    try {
      for (const place of ["discount", "shut"] as const) {
        const seen = await as(student, place, "STUDENT", (ctx) => sale.passOverview(ctx));
        expect(seen, `as before at ${place}`).toEqual({
          held: [],
          gstPercent: 18,
          offers: [
            {
              plan: "STUDENT",
              holder: { userId: student, name: expect.any(String), studentMembershipId: null, self: true },
              holdsUntil: null,
              prices: [
                { period: "MONTH", amountPaise: 9_900, gstPaise: 1_782, totalPaise: 11_682 },
                { period: "YEAR", amountPaise: 99_900, gstPaise: 17_982, totalPaise: 117_882 },
              ],
              buy: "NOT_ASKED",
            },
          ],
        });
      }
    } finally {
      setPassSaleForTests();
      setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
    }
  });

  it("at a school not enabled for its students, a student whose school's premium is on is offered nothing, as anyone there", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "shut", "STUDENT");
    await owner.school.update({ where: { id: where("shut") }, data: { premiumStudents: true } });
    try {
      expect(offersOf(await as(student, "shut", "STUDENT", (ctx) => sale.passOverview(ctx))), "the offers").toBe("none");
    } finally {
      await owner.school.update({ where: { id: where("shut") }, data: { premiumStudents: false } });
    }
  });

  it("a period is offered only where our price and the price at the school are each at least ₹1, and the school's is not above ours", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "tenth", "STUDENT");
    const teacher = await person("Teacher");
    await seat(teacher, "hundredth", "TEACHER");
    setPassSaleForTests(COMPANY, { ...PRICES, STUDENT: { monthly: 99, yearly: 99_900 }, TEACHER: { monthly: 199, yearly: 199_900 } });
    try {
      expect(periodsOf(await as(student, "tenth", "STUDENT", (ctx) => sale.passOverview(ctx)), "STUDENT"), "at least ₹1 and not above ours").toBe("YEAR 89900");
      expect(periodsOf(await as(teacher, "hundredth", "TEACHER", (ctx) => sale.passOverview(ctx)), "TEACHER"), "the ceiling").toBe("YEAR 197900");
    } finally {
      setPassSaleForTests();
    }
  });

  it("at a school not enabled for its students, a person holding the Student plan still reads it held, and is offered nothing", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "shut", "STUDENT");
    const now = Date.now();
    await owner.entitlement.createMany({
      data: PLAN_FEATURES.STUDENT.map((feature) => ({ userId: student, feature, source: "GRANT", planCode: "STUDENT", validFrom: new Date(now - 86_400_000), validTo: new Date(now + 30 * 86_400_000) })),
    });
    const seen = await as(student, "shut", "STUDENT", (ctx) => sale.passOverview(ctx));
    expect(seen.held.map((h) => h.plan).join(" "), "the plans held").toBe("STUDENT");
    expect(offersOf(seen), "the offers").toBe("none");
  });

  it("the operator's confirmation of asking the Student or the Teacher plan says, in a sentence of each plan's own, that it is sold only at a school where its holders may enroll, at that school's price or else ours", async () => {
    const t = translator("en");
    const price = { monthlyPaise: 9_900, yearlyPaise: 99_900 };
    const said = (plan: PlanCode) => askConfirmation(t, plan, true, { move: { holders: 0, onSale: true, price, schools: null } }, "en");
    const own: Record<PlanCode, string> = { STUDENT: "It is sold only at a school where students may enroll: with that school's discount or at its own price where it has one, else for ₹99 a month or ₹999 a year. A pupil under eighteen asks a guardian to buy it, once the sale to pupils under eighteen is opened.", TEACHER: "It is sold only at a school where teachers may enroll: with that school's discount or at its own price where it has one, else for ₹99 a month or ₹999 a year.", EXPERT: "A person can buy it here for ₹99 a month or ₹999 a year." };
    const saleOf = (text: string, plan: PlanCode) => (text.includes(own[plan]) ? "its own" : text.includes(own.EXPERT) ? "as the Expert plan" : "none");
    expect(saleOf(await said("TEACHER"), "TEACHER"), "the Teacher plan's sale").toBe("its own");
    expect(saleOf(await said("STUDENT"), "STUDENT"), "the Student plan's sale").toBe("its own");
    expect(saleOf(await said("EXPERT"), "EXPERT"), "the Expert plan's sale").toBe("its own");
  });
});
