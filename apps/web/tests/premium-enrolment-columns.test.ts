/**
 * PREMIUM BY ENROLMENT, THE DATABASE (decision 0012; prisma/migrations/20261205090000_premium_by_enrolment):
 * the CHECKs that hold a school's price for each plan and each purchase's pricing, the two switches' default, and the
 * offer's new default. Written in SQL, apart from the one file that writes these columns (src/lib/school-terms.ts: setSchoolPlansOpen, and at a restore takeOffPlanPricesAtRestore): what is held
 * here is the database's second line, which a writer's refusal must always answer first.
 *
 * The cases that expect a CHECK by its name read it through refusedBy, which gives for a refused statement the name of
 * the CHECK that the database says refused it, and each sets refused values beside values that are taken.
 *
 * As the database's owner (tests/setup.ts). A ZZ school and a ZZ person of the suite's own, and orders named by the
 * suite's stamp, removed after.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const STAMP = Date.now();
let schoolId = "";
let userId = "";
let seq = 0;

/** "taken", or the database's SQLSTATE for a refused statement (23514 a CHECK, 42703 a column that is not there). */
async function outcome(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return "taken";
  } catch (e) {
    const err = e as { code?: string; meta?: { code?: string } };
    return err.meta?.code ?? err.code ?? String(e);
  }
}

/**
 * "taken", or the CHECK the database names for a refused statement (it takes a table's CHECKs in the order of their
 * names and names the first that fails).
 */
async function refusedBy(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return "taken";
  } catch (e) {
    const err = e as { code?: string; message?: string; meta?: { code?: string; message?: string } };
    const named = /violates check constraint "([^"]+)"/.exec(`${err.meta?.message ?? ""} ${err.message ?? ""}`);
    return named ? named[1]! : (err.meta?.code ?? err.code ?? String(e));
  }
}

/** How a statement's outcome is read: its SQLSTATE (outcome), or the name of the CHECK that refused it (refusedBy). */
type Reader = (run: () => Promise<unknown>) => Promise<string>;

/** The CHECKs that the cases expect by name, as the database names them. */
const CHECK = {
  student: "School_student_plan_price_check",
  teacher: "School_teacher_plan_price_check",
  legacy: "PassOrder_legacy_check",
  money: "PassOrder_money_check",
  pricing: "PassOrder_pricing_check",
} as const;

type Plan = "student" | "teacher";
/** Sets one plan's price columns on the suite's school: a discount in basis points, or a monthly and a yearly price in paise. */
function price(
  plan: Plan,
  bps: number | null,
  month: number | null,
  year: number | null,
  read: Reader = outcome,
): Promise<string> {
  return read(() =>
    plan === "student"
      ? db.$executeRaw`UPDATE "School" SET "studentPlanDiscountBps" = ${bps}, "studentPlanMonthPaise" = ${month}, "studentPlanYearPaise" = ${year} WHERE "id" = ${schoolId}`
      : db.$executeRaw`UPDATE "School" SET "teacherPlanDiscountBps" = ${bps}, "teacherPlanMonthPaise" = ${month}, "teacherPlanYearPaise" = ${year} WHERE "id" = ${schoolId}`,
  );
}

/** A purchase as the checkout will write it: the price paid, our price, the school and its discount or own price. */
function order(
  o: {
    plan: "STUDENT" | "TEACHER" | "EXPERT";
    amount: number;
    list: number | null;
    school: string | null;
    bps?: number | null;
    own?: number | null;
  },
  read: Reader = outcome,
): Promise<string> {
  const id = `zz-r11-${STAMP}-${(seq += 1)}`;
  const gst = Math.round(o.amount * 0.18);
  return read(
    () =>
      db.$executeRaw`INSERT INTO "PassOrder" ("id", "userId", "payerUserId", "planCode", "period", "amountPaise", "gstPaise", "totalPaise", "gstPercent", "gatewayOrderId", "status", "listPricePaise", "pricedAtSchoolId", "schoolDiscountBps", "schoolOwnPricePaise")
        VALUES (${id}, ${userId}, ${userId}, ${o.plan}, 'MONTH', ${o.amount}, ${gst}, ${o.amount + gst}, 18, ${`pending_${id}`}, 'CREATED', ${o.list}, ${o.school}, ${o.bps ?? null}, ${o.own ?? null})`,
  );
}

/** A Student order at the suite's school, with a discount or an own price where given, read by its CHECK's name. */
function student(amount: number, list: number | null, more: { bps?: number; own?: number } = {}): Promise<string> {
  return order({ plan: "STUDENT", amount, list, school: schoolId, ...more }, refusedBy);
}

beforeAll(async () => {
  schoolId = (await db.school.create({ data: { name: `ZZ Enrolment Columns ${STAMP}`, slug: `zz-enrol-cols-${STAMP}`, code: `ZEC${String(STAMP).slice(-6)}`, contactEmail: `zz-enrol-cols-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
  userId = (await db.user.create({ data: { name: `ZZ Enrolment Columns ${STAMP}`, email: `zz-enrol-cols-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } })).id;
});

afterAll(async () => {
  await db.passOrder.deleteMany({ where: { id: { startsWith: `zz-r11-${STAMP}-` } } });
  await db.school.deleteMany({ where: { id: schoolId } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.$disconnect();
});

describe("a school's switches and its price for each plan", () => {
  it("a school made without them has both switches off and no plan price", async () => {
    const rows = await outcome(async () => {
      const [r] = await db.$queryRaw<Record<string, unknown>[]>`SELECT "studentPlanOpen", "teacherPlanOpen", "studentPlanDiscountBps", "studentPlanMonthPaise", "studentPlanYearPaise", "teacherPlanDiscountBps", "teacherPlanMonthPaise", "teacherPlanYearPaise", "plansOpenToldAt", "minorSaleToldAt" FROM "School" WHERE "id" = ${schoolId}`;
      expect(r).toEqual({ studentPlanOpen: false, teacherPlanOpen: false, studentPlanDiscountBps: null, studentPlanMonthPaise: null, studentPlanYearPaise: null, teacherPlanDiscountBps: null, teacherPlanMonthPaise: null, teacherPlanYearPaise: null, plansOpenToldAt: null, minorSaleToldAt: null });
    });
    expect(rows).toBe("taken");
  });

  it("a discount and own prices together are refused, for each plan", async () => {
    expect(await price("student", 1000, 10_000, 100_000)).toBe("23514");
    expect(await price("teacher", 1000, 10_000, 100_000)).toBe("23514");
  });

  it("a monthly price without a yearly one is refused, and a yearly one without a monthly", async () => {
    expect(await price("student", null, 10_000, null)).toBe("23514");
    expect(await price("student", null, null, 100_000)).toBe("23514");
  });

  it("a discount of 0, of 100 % and of 12.5 % is refused, and 1 % and 99 % are taken", async () => {
    expect([await price("student", 0, null, null), await price("student", 10_000, null, null), await price("student", 1250, null, null)]).toEqual(["23514", "23514", "23514"]);
    expect([await price("student", 100, null, null), await price("student", 9900, null, null)]).toEqual(["taken", "taken"]);
  });

  it("a price of ₹0.50, of ₹1.50 or of ₹1,00,001 is refused, and ₹1 and ₹1,00,000 are taken", async () => {
    expect([await price("student", null, 50, 50), await price("student", null, 150, 150), await price("student", null, 10_000_100, 10_000_100)]).toEqual(["23514", "23514", "23514"]);
    expect([await price("student", null, 100, 100), await price("student", null, 10_000_000, 10_000_000)]).toEqual(["taken", "taken"]);
  });

  it("the Teacher plan's price is held the same way, apart from the Student plan's", async () => {
    expect(await price("teacher", null, 19_900, null)).toBe("23514");
    expect(await price("teacher", 5000, null, null)).toBe("taken");
    expect(await price("student", null, 9_900, 99_900)).toBe("taken");
  });

  it("the Teacher plan's discount of 0, of 100 % and of 12.5 % is refused, and 1 % and 99 % are taken", async () => {
    const at = (bps: number) => price("teacher", bps, null, null, refusedBy);
    expect([await at(0), await at(10_000), await at(1250)]).toEqual([CHECK.teacher, CHECK.teacher, CHECK.teacher]);
    expect([await at(100), await at(9900)]).toEqual(["taken", "taken"]);
  });

  it("the Teacher plan's price of ₹0.50, of ₹1.50 or of ₹1,00,001 is refused, and ₹1 and ₹1,00,000 are taken; a yearly price without a monthly one is refused", async () => {
    const at = (month: number | null, year: number | null) => price("teacher", null, month, year, refusedBy);
    const refused = [await at(50, 50), await at(150, 150), await at(10_000_100, 10_000_100)];
    expect(refused).toEqual([CHECK.teacher, CHECK.teacher, CHECK.teacher]);
    expect([await at(100, 100), await at(10_000_000, 10_000_000)]).toEqual(["taken", "taken"]);
    expect(await at(null, 199_000)).toBe(CHECK.teacher);
  });

  it("each plan's monthly price and its yearly price are held apart: with the other in range, ₹0, ₹1.50 and ₹1,00,001 are refused", async () => {
    for (const plan of ["student", "teacher"] as const) {
      const at = (month: number, year: number) => price(plan, null, month, year, refusedBy);
      const monthly = [await at(0, 100_000), await at(150, 100_000), await at(10_000_100, 100_000)];
      const yearly = [await at(10_000, 0), await at(10_000, 150), await at(10_000, 10_000_100)];
      expect([plan, ...monthly, ...yearly]).toEqual([plan, ...Array<string>(6).fill(CHECK[plan])]);
      expect([plan, await at(10_000, 100_000)]).toEqual([plan, "taken"]);
    }
  });
});

describe("each purchase's pricing", () => {
  it("a Student order that records our price and no school is refused, and an Expert order that names a school", async () => {
    expect(await order({ plan: "STUDENT", amount: 9_900, list: 9_900, school: null })).toBe("23514");
    expect(await order({ plan: "EXPERT", amount: 49_900, list: 49_900, school: schoolId })).toBe("23514");
    expect(await order({ plan: "STUDENT", amount: 9_900, list: 9_900, school: schoolId })).toBe("taken");
    expect(await order({ plan: "EXPERT", amount: 49_900, list: 49_900, school: null })).toBe("taken");
  });

  it("an order with both a discount and an own price is refused", async () => {
    expect(await order({ plan: "TEACHER", amount: 10_000, list: 19_900, school: schoolId, bps: 5000, own: 10_000 })).toBe("23514");
  });

  it("₹999 at 50 % must be ₹500: 49950 paise is refused and 50000 taken", async () => {
    expect(await order({ plan: "STUDENT", amount: 49_950, list: 99_900, school: schoolId, bps: 5000 })).toBe("23514");
    expect(await order({ plan: "STUDENT", amount: 50_000, list: 99_900, school: schoolId, bps: 5000 })).toBe("taken");
  });

  it("an own price above our price is refused, and one under it taken", async () => {
    expect(await order({ plan: "STUDENT", amount: 10_000, list: 9_900, school: schoolId, own: 10_000 })).toBe("23514");
    expect(await order({ plan: "STUDENT", amount: 5_000, list: 9_900, school: schoolId, own: 5_000 })).toBe("taken");
  });

  it("an order with none of the new figures is taken, as a row from before this release, and one with a school's figure and no price of ours is refused", async () => {
    expect(await order({ plan: "STUDENT", amount: 9_900, list: null, school: null })).toBe("taken");
    expect(await order({ plan: "STUDENT", amount: 9_900, list: null, school: schoolId })).toBe("23514");
  });

  it("with neither a discount nor an own price an order is paid our price: ₹98 against ₹99 is refused, for a Student order and for an Expert one", async () => {
    const expert = (amount: number) => order({ plan: "EXPERT", amount, list: 9_900, school: null }, refusedBy);
    expect([await student(9_800, 9_900), await expert(9_800)]).toEqual([CHECK.pricing, CHECK.pricing]);
    expect([await student(9_900, 9_900), await expert(9_900)]).toEqual(["taken", "taken"]);
  });

  it("our price on an order is from ₹1 to ₹1,00,000", async () => {
    const edges = [
      await student(10_000_100, 10_000_100),
      await student(10_000_000, 10_000_000),
      await student(100, 100),
    ];
    expect(edges).toEqual([CHECK.pricing, "taken", "taken"]);
    // Paid ₹0.50 against our ₹0.50, an order is refused by the CHECK on its money (a price paid of ₹1 or more), which
    // the database asks before the one on its pricing; paid ₹1 against our ₹0.50, by the one on its pricing.
    expect([await student(50, 50), await student(100, 50)]).toEqual([CHECK.money, CHECK.pricing]);
    // Our ₹0.99 at a discount of 1 % comes to ₹1 once rounded, so an order paid ₹1 passes the CHECK on its money and is
    // refused for our price alone; our ₹1 at 1 % comes to ₹1 as well, and is taken.
    const rounded = [await student(100, 99, { bps: 100 }), await student(100, 100, { bps: 100 })];
    expect(rounded).toEqual([CHECK.pricing, "taken"]);
  });

  it("an order's discount of 0 and of 12.5 % is refused where the price paid is what it would give, and 100 %; 1 % and 99 % are taken, and our highest price at 1 %", async () => {
    // Our ₹99 at a discount of 0 is ₹99 and at 12.5 % ₹87: each of the two is refused for its discount alone. At 100 %
    // it is ₹0, and the order paid ₹1 is refused for the price paid as well.
    const refused = [
      await student(9_900, 9_900, { bps: 0 }),
      await student(8_700, 9_900, { bps: 1250 }),
      await student(100, 9_900, { bps: 10_000 }),
    ];
    expect(refused).toEqual([CHECK.pricing, CHECK.pricing, CHECK.pricing]);
    const taken = [await student(9_800, 9_900, { bps: 100 }), await student(100, 9_900, { bps: 9900 })];
    expect(taken).toEqual(["taken", "taken"]);
    // ₹1,00,000 in paise times 9,900 overflows a 4-byte integer: taken because the CHECK works the price as a bigint.
    expect(await student(9_900_000, 10_000_000, { bps: 100 })).toBe("taken");
  });

  it("an order's own price of ₹50.50 is refused, and one of ₹0; and a price paid that is not the own price", async () => {
    // Against our ₹99: an own price of ₹50.50 paid in full, one of ₹0 with ₹1 paid, and one of ₹50 with ₹99 paid.
    const refused = [
      await student(5_050, 9_900, { own: 5_050 }),
      await student(100, 9_900, { own: 0 }),
      await student(9_900, 9_900, { own: 5_000 }),
    ];
    expect(refused).toEqual([CHECK.pricing, CHECK.pricing, CHECK.pricing]);
    expect(await student(5_000, 9_900, { own: 5_000 })).toBe("taken");
  });

  it("a Teacher order that records our price and no school is refused; an order that records a discount or an own price and no price of ours is refused", async () => {
    const teacher = (school: string | null) =>
      order({ plan: "TEACHER", amount: 19_900, list: 19_900, school }, refusedBy);
    expect([await teacher(null), await teacher(schoolId)]).toEqual([CHECK.pricing, "taken"]);
    const older = (more: { bps?: number; own?: number }) =>
      order({ plan: "STUDENT", amount: 9_900, list: null, school: null, ...more }, refusedBy);
    const figures = [await older({ bps: 5000 }), await older({ own: 5_000 }), await older({})];
    expect(figures).toEqual([CHECK.legacy, CHECK.legacy, "taken"]);
  });
});

describe("the settings row and our offer", () => {
  it("our offer's premium price has a default of 5000 paise, and the platform's four new settings may be empty", async () => {
    const [offer] = await db.$queryRaw<{ d: string | null }[]>`SELECT "column_default" AS d FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'SchoolOffer' AND column_name = 'premiumPricePaise'`;
    expect(offer?.d).toBe("5000");
    const settings = await db.$queryRaw<{ c: string; n: string }[]>`SELECT column_name AS c, is_nullable AS n FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'GigSettings' AND column_name IN ('plansFirstOnSaleAt', 'minorSaleOpenedAt', 'passSacCode', 'passGstPercent') ORDER BY column_name`;
    expect(settings).toEqual([
      { c: "minorSaleOpenedAt", n: "YES" },
      { c: "passGstPercent", n: "YES" },
      { c: "passSacCode", n: "YES" },
      { c: "plansFirstOnSaleAt", n: "YES" },
    ]);
  });
});
