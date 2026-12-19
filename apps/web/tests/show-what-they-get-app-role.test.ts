/**
 * WHAT A PLAN GIVES ITS HOLDER THERE, AS THE APPLICATION ROLE (decision 0012, decision 9 and points 19, 21 and 31). A
 * Student or Teacher plan's offer that a plan card can stand behind says, feature by feature, what the plan gives the
 * holder at the holder's school: a feature the operator has switched off for everyone, the assistant where the school's
 * ASSISTANT module is off, and teacher sessions where the school does not let its teachers offer guidance are not
 * included. The plan card and the Plans page say the same, the card at the price at the holder's school, and the order
 * of a checkout records what the plan gives there; a checkout that sends back a reading the plan no longer gives there
 * is refused with nothing written, and a waiting order is handed back only where it records the same. A plan of which
 * nothing it gives is switched on for the holder is not on sale to them, the Expert plan judged by the platform's
 * switches alone, and the plan card says so in place of Subscribe.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts). Each product
 * call runs under a session's cookie, as its request would, a door and a page under its route's own stamp; set-up,
 * clean-up and every read-back go through a second, owner client. Skipped where the configuration has one role. ZZ
 * schools marked as test fixtures, two of them with their ASSISTANT module, and ZZ-named accounts of this suite's own,
 * removed afterwards with their orders, entitlements, notices, budgets and log rows. The sale's company and our prices
 * come from the sale's own seam, and the plans asked for, the day the sale for a child under eighteen opened and the
 * platform's switches from theirs; no platform row is written, and a plan's features are read from its row. Orders go
 * through the devbox gateway.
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
import { PLATFORM_FEATURES, type FeatureCode, type PlanCode } from "@edulink/contracts";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import type { Role } from "@/lib/constants";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import * as sale from "@/lib/pass-orders";
import { planForCard, setActivePlansForTests } from "@/lib/person-plans";
import { setPlanSaleDaysForTests } from "@/lib/plan-sale-days";
import { setFeaturesForTests } from "@/lib/platform-features";
import { featurePageLock } from "@/lib/feature-page";
import { FEATURE_META } from "@/lib/feature-meta";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { PlanCard } from "@/components/plan-card";
import type { CompanyDetails } from "@/lib/gig-payments";
import YourPlanPage from "@/app/account/plan/page";
import { GET as passGet } from "@/app/api/v1/account/pass/route";
import { POST as checkoutPost } from "@/app/api/v1/account/pass/checkout/route";

(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const PREFIX = `ZZ Show What ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-show-what-${who}-${STAMP}@test.invalid`;
const TWENTY = "2006-06-01";
const SEVENTEEN = "2009-08-01";
const born = (key: string) => new Date(`${key}T00:00:00.000Z`);
const COMPANY: CompanyDetails = { legalName: "ZZ Shalaghar Show Private Limited", gstin: "27AAACZ1234A1Z5", address: "ZZ 4 Test Road, Pune", stateCode: "27", sacCode: "998431", invoicePrefix: "ZW", gstPercent: 18, missing: [] };
const PRICES = { STUDENT: { monthly: 9_900, yearly: 99_900 }, TEACHER: { monthly: 19_900, yearly: 199_900 }, EXPERT: { monthly: 49_900, yearly: 499_900 } };
const SHUT = { firstOnSale: null, minorSaleOpened: null };
const ASKED: PlanCode[] = ["STUDENT", "TEACHER", "EXPERT"];
const PAGE_ROUTE = "GET /account/plan";
const PASS_ROUTE = "GET /api/v1/account/pass";
const CHECKOUT_ROUTE = "POST /api/v1/account/pass/checkout";
const t = translator("en");
const nameOf = (feature: FeatureCode) => t(FEATURE_META[feature].nameKey);

/** The suite's schools, each its own: what each is enabled for, whether it has its ASSISTANT module, and its price. */
type At = "open" | "noAssistant" | "noGuidance" | "moves";
const SCHOOL: Record<At, { tag: string; data: Record<string, unknown>; assistant: boolean }> = {
  open: { tag: "O", data: { studentPlanOpen: true, teacherPlanOpen: true, teacherGuidanceOn: true }, assistant: true },
  noAssistant: { tag: "A", data: { studentPlanOpen: true, teacherPlanOpen: true, teacherGuidanceOn: true, studentPlanDiscountBps: 5_000 }, assistant: false },
  noGuidance: { tag: "G", data: { studentPlanOpen: true, teacherPlanOpen: true, teacherGuidanceOn: false }, assistant: true },
  moves: { tag: "M", data: { studentPlanOpen: true }, assistant: false },
};

const at: Partial<Record<At, string>> = {};
const people: string[] = [];
const schools: string[] = [];
let seq = 0;

const where = (place: At) => at[place]!;

async function school(place: At): Promise<string> {
  const { tag, data, assistant } = SCHOOL[place];
  const id = (
    await owner.school.create({
      data: { isTestFixture: true, name: `${PREFIX} ${place}`, slug: `zz-show-what-${tag.toLowerCase()}-${STAMP}`, code: `ZSW${tag}${TAIL}`, contactEmail: MAIL(`school-${tag.toLowerCase()}`), timezone: "Asia/Kolkata", ...data },
      select: { id: true },
    })
  ).id;
  schools.push(id);
  // The school's own ASSISTANT module, where it has one; it goes with the school.
  if (assistant) await owner.schoolModule.create({ data: { schoolId: id, module: "ASSISTANT" } });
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
  const data = { userId: account, schoolId: where(place), role, status: "ACTIVE", joinedAt: new Date(Date.now() - 300 * 86_400_000), ...(role === "STUDENT" ? { studentCode: `STU-ZSW${TAIL}-${seq}` } : {}) };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}

/** A parent's link to a pupil's place. */
const linked = (parent: string, place: At, membership: string) =>
  owner.guardianship.create({ data: { parentUserId: parent, studentMembershipId: membership, studentSchoolId: where(place), relation: "PARENT", status: "ACTIVE" }, select: { id: true } });

/** An adult student at one of the suite's schools. */
async function adultAt(place: At): Promise<string> {
  const adult = await person("Adult", { birthdate: born(TWENTY) });
  await seat(adult, place, "STUDENT");
  return adult;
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

/** The features a plan's row names, in its order, read in a session of the suite's own. */
const rowOf = async (account: string, place: At, role: string, plan: PlanCode) => (await as(account, place, role, () => planForCard(plan))).features;

type Reading = { included: string[]; notIncluded: string[] };
type Offer = { plan: string; buy: string; holder: { self: boolean; studentMembershipId: string | null }; features?: Reading };
/** The offers of GET /api/v1/account/pass as a browser receives them, under the door's own stamp. */
async function offersAt(account: string, place: At | null, role: string): Promise<Offer[]> {
  return as(account, place, role, async () => {
    __setHeaders({ "x-edulink-route": PASS_ROUTE });
    const res = await passGet();
    return ((await res.json()) as { offers?: Offer[] }).offers ?? [];
  });
}
/** The person's own offer of a plan. */
const ownOffer = (offers: Offer[], plan: PlanCode) => offers.find((o) => o.plan === plan && o.holder.self);
/** What an offer says the plan gives, in a word: "none" where it says nothing, else what it leaves out or "nothing". */
const out = (offer: Offer | undefined) => (offer?.features ? offer.features.notIncluded.join(" ") || "nothing" : "none");
/** A reading as two sets, so that two readings compare whatever their order. */
const asSets = (r: Reading | null | undefined) => (r ? `${[...r.included].sort().join(" ")} | ${[...r.notIncluded].sort().join(" ")}` : "none");

type Answer = { word: string; order: string | null };
/** The checkout's door as a browser posts to it, under the door's own stamp: its answer in a word, and its order. */
async function checkout(account: string, place: At | null, role: string, body: unknown): Promise<Answer> {
  return as(account, place, role, async () => {
    __setHeaders({ "x-edulink-route": CHECKOUT_ROUTE });
    const res = await checkoutPost(new Request("http://localhost/api/v1/account/pass/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    const json = (await res.json().catch(() => null)) as { order?: { id?: string }; error?: string; issues?: unknown } | null;
    const said = json?.error === t("passes.refuseIncludedChanged");
    const word = res.status === 200 ? "an order opened" : res.status === 422 && said ? "what it includes" : res.status === 422 && json?.error === t("passes.refuseNotOnSale") ? "not on sale" : res.status === 422 && json?.issues ? "the form" : String(res.status);
    return { word, order: json?.order?.id ?? null };
  });
}
/** What an order records of what the plan gives, read back by the owner. */
const recordOf = async (order: string | null) => (order ? ((await owner.passOrder.findUniqueOrThrow({ where: { id: order }, select: { featuresShown: true } })).featuresShown as Reading | null) : null);
const orders = (account: string) => owner.passOrder.count({ where: { payerUserId: account } });

/** A plan card for practice, drawn under the person's session as the browser receives it. */
async function card(account: string, place: At | null, role: string, child: { child?: string; childId?: string } = {}): Promise<string> {
  return as(account, place, role, async () => renderToStaticMarkup(await PlanCard({ plan: "STUDENT", feature: "QUESTION_BANK", ...child })));
}
/** The Plans page as the browser of the person it is drawn for receives it, the link's words as its query. */
async function pageOf(account: string, place: At | null, role: string, link: Record<string, string> = {}): Promise<string> {
  return as(account, place, role, async () => {
    __setHeaders({ "x-edulink-route": PAGE_ROUTE });
    const page = await YourPlanPage({ searchParams: Promise.resolve(link) });
    return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page)));
  });
}
/** Whether the markup draws the element of this test id. */
const drawn = (html: string, id: string) => (html.includes(`data-testid="${id}"`) ? "drawn" : "absent");
/** The names a group of this test id draws, in their order, or "absent". */
function groupOf(html: string, id: string): string {
  const from = html.indexOf(`data-testid="${id}"`);
  if (from < 0) return "absent";
  const items = [...html.slice(from, html.indexOf("</ul>", from)).matchAll(/<li[^>]*>(.*?)<\/li>/g)];
  return items.map((m) => m[1]!.replace(/<[^>]*>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").trim()).join(", ") || "empty";
}
/** The card's price for a period, as its price line writes it, or "none". */
function priceOn(html: string, period: "a month" | "a year"): string {
  const from = html.indexOf('data-testid="plan-card-prices"');
  if (from < 0) return "none";
  return new RegExp(`₹[\\d,]+(?:\\.\\d+)? ${period}`).exec(html.slice(from, html.indexOf("</p>", from)))?.[0] ?? "none";
}

/** Work with every feature but those named switched on for everyone; every feature on again after it. */
async function switchedOff<T>(off: readonly FeatureCode[], work: () => Promise<T>): Promise<T> {
  setFeaturesForTests(PLATFORM_FEATURES.filter((f) => !off.includes(f)));
  try {
    return await work();
  } finally {
    setFeaturesForTests([...PLATFORM_FEATURES]);
  }
}

beforeAll(async () => {
  if (!ENV.appUser) return;
  sale.setPassSaleForTests({ company: COMPANY, prices: PRICES });
  setActivePlansForTests(ASKED);
  setPlanSaleDaysForTests(SHUT);
  for (const place of Object.keys(SCHOOL) as At[]) at[place] = await school(place);
}, 120_000);

afterEach(() => {
  if (!ENV.appUser) return;
  sale.setPassSaleForTests({ company: COMPANY, prices: PRICES });
  setActivePlansForTests(ASKED);
  setPlanSaleDaysForTests(SHUT);
  setFeaturesForTests([...PLATFORM_FEATURES]);
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (ENV.appUser) {
    sale.setPassSaleForTests(null);
    setActivePlansForTests([]);
    setPlanSaleDaysForTests(null);
    setFeaturesForTests([...PLATFORM_FEATURES]);
  }
  // Each removal by this suite's own ids, every id a string that is not empty; a removal with none is not made.
  const accounts = people.filter((id) => typeof id === "string" && id.length > 0);
  const places = schools.filter((id) => typeof id === "string" && id.length > 0);
  if (accounts.length > 0) {
    const made = (await owner.passOrder.findMany({ where: { OR: [{ userId: { in: accounts } }, { payerUserId: { in: accounts } }] }, select: { id: true } })).map((o) => o.id).filter((id) => id.length > 0);
    if (made.length > 0) {
      await owner.passInvoice.deleteMany({ where: { passOrderId: { in: made } } });
      // The rows "pass.order.start" of this suite's own orders.
      await owner.auditLog.deleteMany({ where: { targetId: { in: made } } });
      await owner.passOrder.deleteMany({ where: { id: { in: made } } });
    }
    await owner.entitlement.deleteMany({ where: { userId: { in: accounts } } });
    await owner.notification.deleteMany({ where: { userId: { in: accounts } } });
    await owner.session.deleteMany({ where: { userId: { in: accounts } } });
    // The checkout's budget, by this suite's own accounts.
    await owner.rateLimit.deleteMany({ where: { bucket: { in: accounts.map((account) => `pass-checkout:${account}`) } } });
    await owner.expertProfile.deleteMany({ where: { userId: { in: accounts } } });
  }
  if (places.length > 0) {
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: places } } });
    // The schools' own rows go with them: their places and their module rows.
    await owner.school.deleteMany({ where: { id: { in: places } } });
  }
  if (accounts.length > 0) await owner.user.deleteMany({ where: { id: { in: accounts } } });
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("what a plan gives its holder there, as the application role", () => {
  it("the suite asks as the application's role, neither a superuser nor bypassing row-level security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(`${who?.name === ENV.appUser} ${who?.bypass} ${who?.superuser}`, "the role").toBe("true false false");
  });

  it("a pupil's offer at a school whose assistant module is off names the assistant as not included, and the plan's other features as included", async () => {
    const adult = await adultAt("noAssistant");
    const offer = ownOffer(await offersAt(adult, "noAssistant", "STUDENT"), "STUDENT");
    expect(out(offer), "the offer").toBe("ASSISTANT");
    const row = await rowOf(adult, "noAssistant", "STUDENT", "STUDENT");
    expect(offer?.features?.included.join(" ")).toBe(row.filter((f) => f !== "ASSISTANT").join(" "));
  });

  it("with the job board switched off for everyone, a teacher's offer names the job board as not included", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "open", "TEACHER");
    const offers = await switchedOff(["JOB_BOARD"], () => offersAt(teacher, "open", "TEACHER"));
    expect(out(ownOffer(offers, "TEACHER")), "the offer").toBe("JOB_BOARD");
  });

  it("at a school that does not let its teachers offer guidance, a teacher's offer names teacher sessions as not included", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "noGuidance", "TEACHER");
    expect(out(ownOffer(await offersAt(teacher, "noGuidance", "TEACHER"), "TEACHER")), "the offer").toBe("TEACHER_SESSIONS");
  });

  it("at a school where every feature is on, a teacher's offer names every feature of the plan as included", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "open", "TEACHER");
    const offer = ownOffer(await offersAt(teacher, "open", "TEACHER"), "TEACHER");
    expect(out(offer), "the offer").toBe("nothing");
    expect(offer?.features?.included.join(" ")).toBe((await rowOf(teacher, "open", "TEACHER", "TEACHER")).join(" "));
  });

  it("the Expert plan's offer says nothing of what the plan gives, and its order records nothing of it, as before", async () => {
    const expert = await person("Expert");
    await owner.expertProfile.create({ data: { userId: expert, headline: `${PREFIX} expert` } });
    expect(out(ownOffer(await offersAt(expert, null, "EXPERT"), "EXPERT")), "the offer").toBe("none");
    const bought = await checkout(expert, null, "EXPERT", { plan: "EXPERT", period: "MONTH" });
    expect(bought.word, "the Expert plan's checkout").toBe("an order opened");
    expect(asSets(await recordOf(bought.order)), "its record").toBe("none");
  });

  it("an order records what its checkout showed as included and not included, as the overview gave it", async () => {
    const adult = await adultAt("noAssistant");
    const shown = ownOffer(await offersAt(adult, "noAssistant", "STUDENT"), "STUDENT")?.features;
    const month = await checkout(adult, "noAssistant", "STUDENT", { plan: "STUDENT", period: "MONTH" });
    const first = await recordOf(month.order);
    expect(first ? "written" : "none", "the record").toBe("written");
    expect(asSets(first)).toBe(asSets(shown));
    const year = await checkout(adult, "noAssistant", "STUDENT", { plan: "STUDENT", period: "YEAR", shown });
    expect(year.word, "the year's checkout").toBe("an order opened");
    expect(asSets(await recordOf(year.order))).toBe(asSets(shown));
  });

  it("a checkout that sends back what was shown, where the plan no longer gives that at the school, is refused and writes no order", async () => {
    const adult = await adultAt("noAssistant");
    const row = await rowOf(adult, "noAssistant", "STUDENT", "STUDENT");
    const before = await orders(adult);
    const answer = await checkout(adult, "noAssistant", "STUDENT", { plan: "STUDENT", period: "MONTH", shown: { included: row, notIncluded: [] } });
    expect(answer.word, "the answer").toBe("what it includes");
    expect(await orders(adult), "the orders after it").toBe(before);
  });

  it("a waiting order is handed back only where it records what the checkout shows now", async () => {
    const adult = await adultAt("moves");
    const row = await rowOf(adult, "moves", "STUDENT", "STUDENT");
    const first = await checkout(adult, "moves", "STUDENT", { plan: "STUDENT", period: "MONTH" });
    // What the plan gives there changes by the platform's switch: the first feature its row names but the assistant.
    const second = await switchedOff([row.find((f) => f !== "ASSISTANT")!], () => checkout(adult, "moves", "STUDENT", { plan: "STUDENT", period: "MONTH" }));
    expect(second.order === first.order ? "the first" : "a new one", "the second order").toBe("a new one");
    expect(`${first.word}, ${second.word}`, "the two checkouts").toBe("an order opened, an order opened");
  });

  it("a waiting order that records what the checkout shows now is handed back, as before", async () => {
    const adult = await adultAt("noAssistant");
    const first = await checkout(adult, "noAssistant", "STUDENT", { plan: "STUDENT", period: "YEAR" });
    const second = await checkout(adult, "noAssistant", "STUDENT", { plan: "STUDENT", period: "YEAR" });
    expect(second.order === first.order ? "the first" : "a new one", "the second order").toBe("the first");
    expect(first.word, "the first checkout").toBe("an order opened");
  });

  it("the plan card shows a pupil what the plan gives at the pupil's school, and the price there", async () => {
    const adult = await adultAt("noAssistant");
    const html = await card(adult, "noAssistant", "STUDENT");
    expect(priceOn(html, "a month"), "the card's price").toBe("₹50 a month");
    expect(priceOn(html, "a year"), "the card's year").toBe("₹500 a year");
    expect(groupOf(html, "plan-card-features-not-included"), "what the card leaves out").toBe(nameOf("ASSISTANT"));
  });

  it("a guardian's plan card is for the child's school: two children at two schools, each card with that child's features and price", async () => {
    const first = await person("Pupil", { birthdate: born(SEVENTEEN) });
    const firstPlace = await seat(first, "noAssistant", "STUDENT");
    const second = await person("Pupil", { birthdate: born(SEVENTEEN) });
    const secondPlace = await seat(second, "open", "STUDENT");
    const guardian = await person("Parent");
    await linked(guardian, "noAssistant", firstPlace);
    await linked(guardian, "open", secondPlace);
    const one = await card(guardian, null, "PARENT", { child: `${PREFIX} first`, childId: firstPlace });
    const two = await card(guardian, null, "PARENT", { child: `${PREFIX} second`, childId: secondPlace });
    expect(drawn(one, "plan-card-features-not-included"), "the first child's card").toBe("drawn");
    expect(groupOf(one, "plan-card-features-not-included"), "what it leaves out").toBe(nameOf("ASSISTANT"));
    expect(priceOn(one, "a month"), "the first child's price").toBe("₹50 a month");
    expect(drawn(two, "plan-card-features-not-included"), "the second child's card").toBe("absent");
    expect(priceOn(two, "a month"), "the second child's price").toBe("₹99 a month");
  });

  it("the Plans page names what is not included at the school on the offer", async () => {
    const adult = await adultAt("noAssistant");
    const page = await pageOf(adult, "noAssistant", "STUDENT");
    expect(drawn(page, "pass-offer-STUDENT-features-not-included"), "the offer's card").toBe("drawn");
    expect(groupOf(page, "pass-offer-STUDENT-features-not-included"), "what the offer leaves out").toBe(nameOf("ASSISTANT"));
  });

  it("while no plan is asked for, no offer says what a plan gives and the pupil meets no card", async () => {
    const adult = await adultAt("noAssistant");
    setActivePlansForTests([]);
    try {
      const offers = await offersAt(adult, "noAssistant", "STUDENT");
      expect(offers.some((o) => o.features) ? "a reading" : "none", "the offer while not asked for").toBe("none");
      expect(await as(adult, "noAssistant", "STUDENT", () => featurePageLock("QUESTION_BANK")), "the card").toBeNull();
    } finally {
      setActivePlansForTests(ASKED);
    }
  });

  it("a person at two schools is shown what the plan gives at the school the phone's link names, whatever the school of the session", async () => {
    const student = await adultAt("noAssistant");
    await seat(student, "open", "STUDENT");
    // The page as the phone's link opens it, naming the other school and the role: the offer is judged there, under
    // that school's own binding.
    const page = await pageOf(student, "noAssistant", "STUDENT", { school: where("open"), role: "STUDENT" });
    expect(drawn(page, "pass-offer-STUDENT-features"), "the offer at the school named").toBe("drawn");
    expect(groupOf(page, "pass-offer-STUDENT-features").includes(nameOf("ASSISTANT")) ? "included" : "not included", "the assistant at the school named").toBe("included");
    expect(drawn(page, "pass-offer-STUDENT-features-not-included"), "what that school leaves out").toBe("absent");
  });

  it("a reading that includes nothing is drawn as what is not included alone, and that teacher's plan is not on sale", async () => {
    const teacher = await person("Teacher");
    await seat(teacher, "open", "TEACHER");
    const row = await rowOf(teacher, "open", "TEACHER", "TEACHER");
    await switchedOff(row, async () => {
      const offer = ownOffer(await offersAt(teacher, "open", "TEACHER"), "TEACHER");
      const all = offer?.features?.included.length === 0 && offer.features.notIncluded.join(" ") === row.join(" ");
      expect(all ? "all" : out(offer), "the offer").toBe("all");
      const page = await pageOf(teacher, "open", "TEACHER");
      expect(`${drawn(page, "pass-offer-TEACHER-features")} ${drawn(page, "pass-offer-TEACHER-features-not-included")}`, "the groups drawn").toBe("absent drawn");
      expect(offer?.buy, "the teacher's offer, nothing given").toBe("NOT_ON_SALE");
    });
  });

  it("with signing up with an expert switched off for everyone, a pupil's offer names it as not included", async () => {
    const adult = await adultAt("open");
    const offers = await switchedOff(["EXPERT_SESSIONS"], () => offersAt(adult, "open", "STUDENT"));
    expect(out(ownOffer(offers, "STUDENT")), "the offer").toBe("EXPERT_SESSIONS");
  });

  it("the Plans page names what is not included at the school on the person's own plan's card", async () => {
    const adult = await adultAt("noAssistant");
    const page = await pageOf(adult, "noAssistant", "STUDENT");
    expect(drawn(page, "plan-STUDENT-features-not-included"), "the plan's own card").toBe("drawn");
    expect(groupOf(page, "plan-STUDENT-features-not-included"), "what that card leaves out").toBe(nameOf("ASSISTANT"));
  });

  it("a pupil's plan that gives nothing at the pupil's school is not on sale: the Plans page says so, the offer says so and its checkout is refused, with no order written", async () => {
    const adult = await adultAt("noAssistant");
    const row = await rowOf(adult, "noAssistant", "STUDENT", "STUDENT");
    // The school has no assistant module, and every other feature of the plan is switched off for everyone.
    await switchedOff(row.filter((f) => f !== "ASSISTANT"), async () => {
      expect(ownOffer(await offersAt(adult, "noAssistant", "STUDENT"), "STUDENT")?.buy, "the pupil's offer").toBe("NOT_ON_SALE");
      const page = await pageOf(adult, "noAssistant", "STUDENT");
      expect(page.includes(t("passes.notOnSale")) ? "said" : "not said", "the Plans page").toBe("said");
      const before = await orders(adult);
      expect((await checkout(adult, "noAssistant", "STUDENT", { plan: "STUDENT", period: "MONTH" })).word, "its checkout").toBe("not on sale");
      expect(await orders(adult), "the pupil's orders after it").toBe(before);
    });
  });

  it("the Expert plan is not on sale while expert sessions are switched off for everyone, and its checkout is refused", async () => {
    const expert = await person("Expert");
    await owner.expertProfile.create({ data: { userId: expert, headline: `${PREFIX} expert` } });
    const row = (await as(expert, null, "EXPERT", () => planForCard("EXPERT"))).features;
    const before = await orders(expert);
    await switchedOff(row, async () => {
      expect(ownOffer(await offersAt(expert, null, "EXPERT"), "EXPERT")?.buy, "the Expert plan's offer").toBe("NOT_ON_SALE");
      expect((await checkout(expert, null, "EXPERT", { plan: "EXPERT", period: "MONTH" })).word, "the Expert checkout").toBe("not on sale");
    });
    expect(await orders(expert), "the expert's orders after it").toBe(before);
  });

  it("a plan that gives one thing at the pupil's school is still sold", async () => {
    const adult = await adultAt("noAssistant");
    const row = await rowOf(adult, "noAssistant", "STUDENT", "STUDENT");
    // The school has no assistant module; every other feature of the plan but its last is switched off for everyone.
    await switchedOff(row.filter((f) => f !== "ASSISTANT").slice(0, -1), async () => {
      expect(ownOffer(await offersAt(adult, "noAssistant", "STUDENT"), "STUDENT")?.buy, "one thing given: the offer").toBe("PAY");
      expect((await checkout(adult, "noAssistant", "STUDENT", { plan: "STUDENT", period: "MONTH" })).word, "one thing given: the checkout").toBe("an order opened");
    });
  });

  it("a plan card whose offer is not on sale says so in place of Subscribe, its price line kept", async () => {
    const adult = await adultAt("noAssistant");
    const row = await rowOf(adult, "noAssistant", "STUDENT", "STUDENT");
    await switchedOff(row.filter((f) => f !== "ASSISTANT"), async () => {
      const html = await card(adult, "noAssistant", "STUDENT");
      expect(drawn(html, "plan-card-not-on-sale"), "the card's sentence").toBe("drawn");
      expect(drawn(html, "plan-card-subscribe"), "the card's Subscribe").toBe("absent");
      expect(priceOn(html, "a month"), "the card's month").toBe("₹50 a month");
    });
  });
});
