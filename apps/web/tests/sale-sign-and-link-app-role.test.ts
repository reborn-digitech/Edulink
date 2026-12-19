/**
 * THE SALE'S SIGN AND LINK, AS THE APPLICATION ROLE (decision 0012, decision 3 and points 17 and 22, and its amendment
 * to point 32, clause (e)). A pupil's own offer of the Student plan that reads not on sale or asks a guardian, while
 * they count as under eighteen, says, on the Plans page too, when their date of birth is not on record. A link or a
 * checkout's body may name a school and a role where that role's plan is asked for and the account holds its own place
 * at that school in that role: the person is then offered and charged that school's price, and a school and a role
 * that do not count are ignored on the page and refused at the checkout. Where their own plan, the Student or the
 * Teacher plan, is asked for and their school neither covers it nor is enabled for their role, a person reads no card
 * of the Student or Teacher plan; at an enabled school, where their own plan is asked for, their own plan's card names
 * the price there. A guardian's link to a place the child has left marks that child's offer where the child studies
 * now.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts). Each product
 * call runs under a session's cookie, as its request would, a door and a page under its route's own stamp; set-up,
 * clean-up and every read-back go through a second, owner client. Skipped where the configuration has one role. ZZ
 * schools marked as test fixtures and ZZ-named accounts of this suite's own, removed afterwards with their orders,
 * entitlements, notices, budgets and log rows. The sale's company and our prices come from the sale's own seam, the
 * plans asked for and the day the sale for a child under eighteen opened from theirs; no platform row is written.
 * Orders go through the devbox gateway.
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

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));
vi.mock("@/lib/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }) }));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { formatPaise } from "@edulink/i18n";
import { schoolPlanPrices, type PlanCode } from "@edulink/contracts";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import type { Role } from "@/lib/constants";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import * as sale from "@/lib/pass-orders";
import { planForCard, setActivePlansForTests } from "@/lib/person-plans";
import { setPlanSaleDaysForTests } from "@/lib/plan-sale-days";
import { setMemberBirthdate } from "@/lib/birthdate";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import type { CompanyDetails } from "@/lib/gig-payments";
import { BuyPass } from "@/app/account/plan/buy";
import YourPlanPage from "@/app/account/plan/page";
import { POST as checkoutPost } from "@/app/api/v1/account/pass/checkout/route";

(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const PREFIX = `ZZ Sale Sign Link ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-salesignlink-${who}-${STAMP}@test.invalid`;
const TWENTY = "2006-06-01";
const SEVENTEEN = "2009-08-01";
const born = (key: string) => new Date(`${key}T00:00:00.000Z`);
const LEFT = () => new Date(Date.now() - 30 * 86_400_000);
const COMPANY: CompanyDetails = { legalName: "ZZ Shalaghar Sign Private Limited", gstin: "27AAACZ1234A1Z5", address: "ZZ 3 Test Road, Pune", stateCode: "27", sacCode: "998431", invoicePrefix: "ZL", gstPercent: 18, missing: [] };
const PRICES = { STUDENT: { monthly: 9_900, yearly: 99_900 }, TEACHER: { monthly: 19_900, yearly: 199_900 }, EXPERT: { monthly: 49_900, yearly: 499_900 } };
const SHUT = { firstOnSale: null, minorSaleOpened: null };
const OPEN = { firstOnSale: null, minorSaleOpened: new Date("2026-12-01T00:00:00.000Z") };
const PAGE_ROUTE = "GET /account/plan";
const DOOR_ROUTE = "POST /api/v1/account/pass/checkout";
const t = translator("en");
const money = (paise: number) => formatPaise(paise, "en", { always: true });

/** The suite's schools, each its own: what each is enabled for and how it prices a plan. */
type At = "dear" | "cheap" | "shut" | "college" | "unchecked" | "hundredth" | "split" | "library" | "left" | "now";
const SCHOOL: Record<At, { tag: string; data: Record<string, unknown> }> = {
  dear: { tag: "D", data: { studentPlanOpen: true, teacherPlanOpen: true, verifiedAt: new Date() } },
  cheap: { tag: "C", data: { studentPlanOpen: true, teacherPlanOpen: true, studentPlanDiscountBps: 5_000, teacherPlanDiscountBps: 5_000 } },
  shut: { tag: "X", data: {} },
  college: { tag: "K", data: { kind: "COLLEGE", studentPlanOpen: true, teacherPlanOpen: true } },
  unchecked: { tag: "U", data: { studentPlanOpen: true } },
  hundredth: { tag: "H", data: { studentPlanOpen: true, studentPlanDiscountBps: 100 } },
  split: { tag: "L", data: { studentPlanOpen: true, studentPlanMonthPaise: 5_000, studentPlanYearPaise: 150_000 } },
  library: { tag: "B", data: {} },
  left: { tag: "F", data: { studentPlanOpen: true } },
  now: { tag: "N", data: { studentPlanOpen: true } },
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
      data: { isTestFixture: true, name: `${PREFIX} ${place}`, slug: `zz-salesignlink-${place}-${STAMP}`, code: `ZSL${tag}${TAIL}`, contactEmail: MAIL(`school-${place}`), timezone: "Asia/Kolkata", ...data },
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

/** A place of a role at one of the suite's schools, on the roll and active, or left where said. */
async function seat(account: string, place: At, role: string, more: Record<string, unknown> = {}): Promise<string> {
  seq += 1;
  const data = { userId: account, schoolId: where(place), role, status: "ACTIVE", joinedAt: new Date(Date.now() - 300 * 86_400_000), ...(role === "STUDENT" ? { studentCode: `STU-ZSL${TAIL}-${seq}` } : {}), ...more };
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
    __setHeaders({});
    await owner.session.deleteMany({ where: { id: own } });
  }
}

type Offers = { offers: { plan: string; buy: string; holder: { self: boolean }; birthdateNotOnRecord?: { college: boolean; afterCheck: boolean } }[] };
/** The person's own Student offer's state, or "none". */
const stateOf = (o: Offers) => o.offers.find((x) => x.plan === "STUDENT" && x.holder.self)?.buy ?? "none";
/** The sign on the person's own Student offer in words: "none", or its form, and whether a second sentence follows. */
const signOf = (o: Offers) => {
  const n = o.offers.find((x) => x.plan === "STUDENT" && x.holder.self)?.birthdateNotOnRecord;
  return n ? `${n.college ? "college" : "school"}${n.afterCheck ? ", after the check" : ""}` : "none";
};
/** Whether any offer carries the sign. */
const anySign = (o: Offers) => (o.offers.some((x) => x.birthdateNotOnRecord) ? "some" : "none");
const overviewOf = (account: string, place: At | null, role: string) => as(account, place, role, (ctx) => sale.passOverview(ctx));

/** The Plans page as the browser of the person it is drawn for receives it, the link's words as its query. */
async function pageOf(account: string, place: At | null, role: string, link: Record<string, string> = {}): Promise<string> {
  return as(account, place, role, async () => {
    __setHeaders({ "x-edulink-route": PAGE_ROUTE });
    const page = await YourPlanPage({ searchParams: Promise.resolve(link) });
    return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page)));
  });
}
/** The page's elements as the page answers them, not drawn. */
async function treeOf(account: string, place: At | null, role: string): Promise<unknown> {
  return as(account, place, role, async () => {
    __setHeaders({ "x-edulink-route": PAGE_ROUTE });
    return YourPlanPage({ searchParams: Promise.resolve({}) });
  });
}
/** The keys the page gives its buying forms, in their order. */
function buyKeys(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) for (const part of node) buyKeys(part, out);
  else if (node && typeof node === "object" && "props" in node) {
    const element = node as { type: unknown; key: string | null; props: { children?: unknown } };
    if (element.type === BuyPass) out.push(String(element.key));
    buyKeys(element.props.children, out);
  }
  return out;
}
/** A page's words, its markup taken out. */
const words = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** The words that stand straight after a place's own words on a page, as many as the sentence expected there has. */
const after = (page: string, own: string, sentence: string) => (page.includes(own) ? page.slice(page.indexOf(own) + own.length).trim().slice(0, sentence.length) : "");
/** The plans' cards drawn, in their order. */
const cardsOf = (html: string) => [...html.matchAll(/data-testid="plan-(STUDENT|TEACHER|EXPERT)"/g)].map((m) => m[1]).join(" ") || "none";
/** One plan's card, as markup. */
function cardOf(html: string, plan: PlanCode): string {
  const from = html.indexOf(`data-testid="plan-${plan}"`);
  if (from < 0) return "";
  // Up to the next plan's card: a card holds ids of its own that begin "plan-" (what the plan gives there).
  const next = html.slice(from + 10).search(/data-testid="plan-(STUDENT|TEACHER|EXPERT)"/);
  return html.slice(from, next < 0 ? undefined : from + 10 + next);
}
/** The offers drawn, "<plan> <state>" each. */
const offerTags = (html: string) => [...html.matchAll(/<[^>]*data-testid="pass-offer-\w+"[^>]*>/g)].map((m) => m[0]);
const offersDrawn = (html: string) => offerTags(html).map((tag) => `${/pass-offer-(\w+)/.exec(tag)?.[1]} ${/data-buy="(\w+)"/.exec(tag)?.[1]}`).join(", ") || "none";
/** Whether the one offer drawn is marked. */
const markedOf = (html: string) => {
  const tags = offerTags(html);
  if (tags.length !== 1) return `${tags.length} offers`;
  return tags[0]!.includes("border-accent") ? "the place that stands" : "none";
};
/** A card's price at our prices, as the page writes it (planForCard, read in a session of the suite's own). */
async function ours(account: string, place: At, role: string, plan: PlanCode): Promise<string> {
  const c = await as(account, place, role, () => planForCard(plan));
  return c.pricePaise > 0 || c.yearlyPricePaise > 0 ? t("plans.pricesNow", { monthly: formatPaise(c.pricePaise, "en"), yearly: formatPaise(c.yearlyPricePaise, "en") }) : t("plans.priceNotSet");
}
/** The price at a school with a discount, for our two prices. */
const discounted = (plan: PlanCode, bps: number, prices = PRICES) => schoolPlanPrices({ monthPaise: prices[plan].monthly, yearPaise: prices[plan].yearly }, { discountBps: bps, monthPaise: null, yearPaise: null });

type Door = { status: string; order: string | null };
/** The checkout's door as a browser posts to it, under the door's own stamp: its status, and the order it opened. */
async function door(account: string, place: At | null, role: string, body: unknown): Promise<Door> {
  return as(account, place, role, async () => {
    __setHeaders({ "x-edulink-route": DOOR_ROUTE });
    const res = await checkoutPost(new Request("http://localhost/api/v1/account/pass/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    const json = (await res.json().catch(() => null)) as { order?: { id?: string } } | null;
    return { status: String(res.status), order: json?.order?.id ?? null };
  });
}
const amountOf = async (d: Door) => (d.order ? String((await owner.passOrder.findUniqueOrThrow({ where: { id: d.order }, select: { amountPaise: true } })).amountPaise) : "none");
const orders = (account: string) => owner.passOrder.count({ where: { payerUserId: account } });

/** The ask of a parent in a word: how many guardians it reached, as the ask answers it, or the refusal's key. */
async function ask(pupil: string, place: At): Promise<string> {
  try {
    return `reached ${(await as(pupil, place, "STUDENT", (ctx) => sale.askGuardianForPass(ctx, "STUDENT"))).told}`;
  } catch (error) {
    return (error as { key?: string }).key ?? "thrown";
  }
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

/** The suite's company and our prices through the sale's own seam. */
function setPassSaleForTests(company: CompanyDetails = COMPANY, prices: typeof PRICES = PRICES): void {
  sale.setPassSaleForTests({ company, prices });
}

beforeAll(async () => {
  if (!ENV.appUser) return;
  setPassSaleForTests();
  setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
  setPlanSaleDaysForTests(SHUT);
  for (const place of Object.keys(SCHOOL) as At[]) at[place] = await school(place);
}, 120_000);

afterEach(() => {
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
    // The checkout's budget and the office's day's count of date-of-birth saves, by this suite's own accounts.
    await owner.rateLimit.deleteMany({ where: { bucket: { in: people.map((account) => `pass-checkout:${account}`) } } });
    for (const account of people) await owner.rateLimit.deleteMany({ where: { bucket: { startsWith: "birthdate-set:", contains: account } } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    // The schools' own rows go with them: places, classes, enrolments.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
  }
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("the sale's sign and link, as the application role", () => {
  it("the suite's connection is the application's role, neither a superuser nor BYPASSRLS", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(`${who?.name === ENV.appUser} ${who?.bypass} ${who?.superuser}`, "the role").toBe("true false false");
  });

  it("a student with no date of birth on record reads on their own offer that it is not on record, while the sale for a child under eighteen is shut and once it is open, and at a college in the college's form", async () => {
    const pupil = await person("Undated");
    await seat(pupil, "dear", "STUDENT");
    expect(signOf(await overviewOf(pupil, "dear", "STUDENT")), "the sign").toBe("school");
    expect(stateOf(await overviewOf(pupil, "dear", "STUDENT")), "the offer").toBe("NOT_ON_SALE");
    const open = await childSaleOpen(() => overviewOf(pupil, "dear", "STUDENT"));
    expect(`${stateOf(open)} ${signOf(open)}`, "with the sale open").toBe("ASK_GUARDIAN school");
    const student = await person("Undated");
    await seat(student, "college", "STUDENT");
    expect(signOf(await overviewOf(student, "college", "STUDENT")), "at a college").toBe("college");
  });

  it("a student with a date of birth never reads it, nor does a teacher with none on the Teacher offer, nor a student once the office has set a date that shows eighteen or over; nobody reads it while the plan is not asked for; a guardian's offer for a child carries none", async () => {
    const dated = await person("Dated", { birthdate: born(SEVENTEEN), isMinor: true });
    await seat(dated, "dear", "STUDENT");
    const teacher = await person("Teacher");
    await seat(teacher, "dear", "TEACHER");
    const office = await person("Office");
    await seat(office, "dear", "ADMIN");
    const undated = await person("Undated");
    const place = await seat(undated, "dear", "STUDENT");
    const saved = await as(office, "dear", "ADMIN", (ctx) => setMemberBirthdate(ctx, place, TWENTY));
    expect(saved.ok, "the save").toBe(true);
    const signs = [anySign(await overviewOf(dated, "dear", "STUDENT")), anySign(await overviewOf(teacher, "dear", "TEACHER")), anySign(await overviewOf(undated, "dear", "STUDENT"))];
    expect(signs.join(" "), "the signs").toBe("none none none");
    const child = await person("Undated");
    const parent = await person("Parent");
    await linked(parent, "dear", await seat(child, "dear", "STUDENT"));
    expect(anySign(await overviewOf(parent, null, "PARENT")), "the guardian's").toBe("none");
    setActivePlansForTests(["TEACHER", "EXPERT"]);
    expect(anySign(await overviewOf(child, "dear", "STUDENT")), "not asked for").toBe("none");
  });

  it("a student on the roll of a school the operator has not checked, with a place left at another, reads the sentence that follows the first, and not once the operator has checked the school", async () => {
    const office = await person("Office");
    await seat(office, "unchecked", "ADMIN");
    const pupil = await person("Undated");
    await seat(pupil, "unchecked", "STUDENT");
    await seat(pupil, "dear", "STUDENT", { leftAt: LEFT() });
    expect(signOf(await overviewOf(pupil, "unchecked", "STUDENT")), "the sign").toBe("school, after the check");
    await owner.school.update({ where: { id: where("unchecked") }, data: { verifiedAt: new Date() } });
    try {
      expect(signOf(await overviewOf(pupil, "unchecked", "STUDENT")), "once checked").toBe("school");
    } finally {
      await owner.school.update({ where: { id: where("unchecked") }, data: { verifiedAt: null } });
    }
  });

  it("the Plans page draws the sentence after the offer's own words", async () => {
    const pupil = await person("Undated");
    await seat(pupil, "dear", "STUDENT");
    const sentence = t("common.birthdateNotOnRecord");
    const page = words(await pageOf(pupil, "dear", "STUDENT"));
    expect(after(page, t("passes.notOnSale"), sentence) === sentence ? "drawn" : "absent", "the line").toBe("drawn");
  });

  it("a person at two schools enabled at different prices, the link naming the school their session is not on, is offered that school's price on the page and charged it at the checkout's door", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "dear", "TEACHER");
    await seat(teacher, "cheap", "TEACHER");
    const year = discounted("TEACHER", 5_000).yearPaise;
    const bought = await door(teacher, "dear", "TEACHER", { plan: "TEACHER", period: "YEAR", at: { schoolId: where("cheap"), role: "TEACHER" } });
    expect(bought.status, "the door").toBe("200");
    expect(await amountOf(bought), "the amount").toBe(String(year));
    const page = words(await pageOf(teacher, "dear", "TEACHER", { plan: "TEACHER", school: where("cheap"), role: "TEACHER" }));
    expect(page.includes(money(year)) ? "the school named" : page.includes(money(PRICES.TEACHER.yearly)) ? "the session's" : "other", "the page").toBe("the school named");
  });

  it("a school and a role the account holds no place in are ignored on the page and refused at the checkout, with no order written", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "dear", "TEACHER");
    const first = await door(teacher, "dear", "TEACHER", { plan: "TEACHER", period: "YEAR", at: { schoolId: where("cheap"), role: "TEACHER" } });
    expect(first.status, "the door").toBe("403");
    const second = await door(teacher, "dear", "TEACHER", { plan: "TEACHER", period: "YEAR", at: { schoolId: `zz${STAMP}none`, role: "TEACHER" } });
    expect(second.status, "a second pair with no place").toBe("403");
    const page = words(await pageOf(teacher, "dear", "TEACHER", { plan: "TEACHER", school: where("cheap"), role: "TEACHER" }));
    expect(page.includes(money(PRICES.TEACHER.yearly)) ? "the session's" : "other", "the page").toBe("the session's");
    expect(await orders(teacher), "the orders").toBe(0);
  });

  it("a body that names no school is judged by the session, and a role the door refuses is answered so before its body is judged", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "dear", "STUDENT");
    const bought = await door(student, "dear", "STUDENT", { plan: "STUDENT", period: "YEAR" });
    const office = await person("Office");
    await seat(office, "dear", "ADMIN");
    const refused = await door(office, "dear", "ADMIN", {});
    expect(`${bought.status} ${refused.status}`, "the doors").toBe("200 403");
  });

  it("at a school not enabled for their role a student reads neither the Student plan's card nor the Teacher plan's, and still the Expert plan's; a teacher the same", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "shut", "STUDENT");
    const teacher = await person("Teacher");
    await seat(teacher, "shut", "TEACHER");
    expect(cardsOf(await pageOf(student, "shut", "STUDENT")), "the cards").toBe("EXPERT");
    expect(cardsOf(await pageOf(teacher, "shut", "TEACHER")), "a teacher's").toBe("EXPERT");
  });

  it("at an enabled school with a discount a student reads their own plan's card at their school's price, and the other two at ours; where their school offers one period, the card names that period alone, and where it offers none, that the price has not been set", async () => {
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "cheap", "STUDENT");
    const page = await pageOf(student, "cheap", "STUDENT");
    const half = discounted("STUDENT", 5_000);
    const school = t("plans.pricesNow", { monthly: formatPaise(half.monthPaise, "en"), yearly: formatPaise(half.yearPaise, "en") });
    const card = cardOf(page, "STUDENT");
    expect(card.includes(school) ? "the school" : card.includes(await ours(student, "cheap", "STUDENT", "STUDENT")) ? "ours" : "other", "the Student card's price").toBe("the school");
    const others = [cardOf(page, "TEACHER").includes(await ours(student, "cheap", "STUDENT", "TEACHER")), cardOf(page, "EXPERT").includes(await ours(student, "cheap", "STUDENT", "EXPERT"))];
    expect(others.join(" "), "the other two at ours").toBe("true true");
    // One period: a one-percent discount of our ₹1.99 a month rounds above ours, so the year alone is offered there.
    const paise = { ...PRICES, STUDENT: { monthly: 199, yearly: 199_900 } };
    setPassSaleForTests(COMPANY, paise);
    const one = await person("Adult", { birthdate: born(TWENTY) });
    await seat(one, "hundredth", "STUDENT");
    const fig = discounted("STUDENT", 100, paise);
    const both = t("plans.pricesNow", { monthly: formatPaise(fig.monthPaise, "en"), yearly: formatPaise(fig.yearPaise, "en") });
    const yearAlone = t("plans.priceYearly", { amount: formatPaise(fig.yearPaise, "en") });
    const onCard = cardOf(await pageOf(one, "hundredth", "STUDENT"), "STUDENT");
    expect(onCard.includes(both) ? "both" : onCard.includes(yearAlone) ? "the year alone" : "other", "the one period").toBe("the year alone");
    setPassSaleForTests();
    const none = await person("Adult", { birthdate: born(TWENTY) });
    await seat(none, "split", "STUDENT");
    expect(cardOf(await pageOf(none, "split", "STUDENT"), "STUDENT").includes(t("plans.priceNotSet")) ? "not set" : "other", "no period").toBe("not set");
  });

  it("a guardian reads the plans' cards as before, and so does anyone while their own plan is not asked for, a link naming a school and a role changing nothing then", async () => {
    const parent = await person("Parent");
    const child = await person("Pupil", { birthdate: born(SEVENTEEN) });
    await linked(parent, "dear", await seat(child, "dear", "STUDENT"));
    expect(cardsOf(await pageOf(parent, null, "PARENT")), "the guardian's cards").toBe("STUDENT TEACHER EXPERT");
    const both = await person("Adult", { birthdate: born(TWENTY) });
    await seat(both, "dear", "TEACHER");
    await seat(both, "cheap", "STUDENT");
    setActivePlansForTests(["TEACHER", "EXPERT"]);
    const page = await pageOf(both, "dear", "TEACHER", { school: where("cheap"), role: "STUDENT" });
    expect(offersDrawn(page), "the offers").toBe("TEACHER PAY");
    expect(cardsOf(page), "the cards").toBe("STUDENT TEACHER EXPERT");
    const student = await person("Adult", { birthdate: born(TWENTY) });
    await seat(student, "shut", "STUDENT");
    expect(cardsOf(await pageOf(student, "shut", "STUDENT")), "not asked for").toBe("STUDENT TEACHER EXPERT");
  });

  it("a session in a limited role's entry opens the checkout through a school and a role it holds a place in", async () => {
    const librarian = await person("Librarian");
    await seat(librarian, "library", "LIBRARIAN");
    await seat(librarian, "dear", "TEACHER");
    const bought = await door(librarian, "library", "LIBRARIAN", { plan: "TEACHER", period: "YEAR", at: { schoolId: where("dear"), role: "TEACHER" } });
    expect(bought.status, "the door").toBe("200");
    expect(await amountOf(bought), "the amount").toBe(String(PRICES.TEACHER.yearly));
  });

  it("a link naming a place the child has left marks that child's offer at the place that stands, the guardian being linked to both", async () => {
    const parent = await person("Parent");
    const child = await person("Pupil", { birthdate: born(SEVENTEEN) });
    const gone = await seat(child, "left", "STUDENT", { leftAt: LEFT() });
    const stands = await seat(child, "now", "STUDENT");
    await linked(parent, "left", gone);
    await linked(parent, "now", stands);
    expect(markedOf(await pageOf(parent, null, "PARENT", { plan: "STUDENT", child: gone })), "the marked offer").toBe("the place that stands");
  });

  it("a checkout naming a place the child has left is not found, as before", async () => {
    const parent = await person("Parent");
    const child = await person("Pupil", { birthdate: born(SEVENTEEN) });
    const gone = await seat(child, "left", "STUDENT", { leftAt: LEFT() });
    await linked(parent, "left", gone);
    await linked(parent, "now", await seat(child, "now", "STUDENT"));
    const refused = await childSaleOpen(() => door(parent, null, "PARENT", { plan: "STUDENT", period: "YEAR", studentMembershipId: gone }));
    expect(refused.status, "the door").toBe("404");
    expect(await orders(parent), "the orders").toBe(0);
  });

  it("with the sale for a child open, a pupil under eighteen whose link names the school and role of their own session asks a parent from the Plans page", async () => {
    const { pupil } = await family("dear");
    const page = words(await childSaleOpen(() => pageOf(pupil, "dear", "STUDENT", { plan: "STUDENT", school: where("dear"), role: "STUDENT" })));
    expect(page.includes(t("passes.askButton")) ? "drawn" : "absent", "the ask").toBe("drawn");
    expect(await childSaleOpen(() => ask(pupil, "dear")), "the asking").toBe("reached 1");
  });

  it("each offer keeps a choice of period of its own, and the page gives its buying form no key of its prices", async () => {
    const parent = await person("Parent");
    const child = await person("Pupil", { birthdate: born(SEVENTEEN) });
    await linked(parent, "dear", await seat(child, "dear", "STUDENT"));
    await linked(parent, "cheap", await seat(child, "cheap", "STUDENT"));
    const html = await childSaleOpen(() => pageOf(parent, null, "PARENT"));
    const groups = new Set([...html.matchAll(/name="(period-STUDENT-[^"]*)"/g)].map((m) => m[1]));
    expect(groups.size === 2 ? "two" : groups.size === 1 ? "one" : String(groups.size), "the choices").toBe("two");
    const keys = async () => buyKeys(await childSaleOpen(() => treeOf(parent, null, "PARENT"))).join(" | ");
    const before = await keys();
    expect(before, "the forms read").toBe("null | null");
    await owner.school.update({ where: { id: where("cheap") }, data: { studentPlanDiscountBps: 2_500 } });
    try {
      expect(before === (await keys()) ? "the same" : "changes", "the key").toBe("the same");
    } finally {
      await owner.school.update({ where: { id: where("cheap") }, data: { studentPlanDiscountBps: 5_000 } });
    }
  });
});
