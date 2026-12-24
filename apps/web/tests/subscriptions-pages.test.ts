/**
 * The subscription console's pages, rendered (decision 0010; the brief's §2.1 to §2.3, phase 5): the Schools tab, the Prices
 * tab and a school's "Subscription, and who may enroll" card, each as the operator reads it, with the words the server gives
 * them (the cells, the card's lines, the corrections' read-only payment). The pages
 * run as they do in the app, against ZZ schools of this suite's own, signed in as a ZZ operator; the client parts render as
 * the server first sends them. No plan is asked for (person-plans.ts under VITEST).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { translator } from "@/lib/i18n/dictionary";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/root/subscriptions",
  useSearchParams: () => new URLSearchParams(),
}));

import SubscriptionsPage from "@/app/root/subscriptions/page";
import PricesPage from "@/app/root/subscriptions/prices/page";
import SchoolPage from "@/app/root/[schoolId]/page";
import RootPage from "@/app/root/page";
import PartnersPage from "@/app/root/partners/page";
import OnboardPage from "@/app/root/onboard/page";
import { OnboardForm } from "@/app/root/onboard/onboard-form";
import { summaryWaitsKey } from "@/app/root/onboard/terms-fieldset";
import { setActivePlansForTests } from "@/lib/person-plans";
import { formatDateKey, todayKey } from "@/lib/dates";
import { paysPaise, renewalFrom } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { createPartner, operatorDashboard, recordPayment } from "@/lib/subscriptions";
import { billedYear, listSubscriptions, readOffer } from "@/lib/school-terms";
import { formatPaise } from "@edulink/i18n";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const DAY = 86_400_000;
const MONTH = new Date().toISOString().slice(0, 7);
const NAME = `ZZ Pages ${STAMP}`;
const email = (who: string) => `zz-sub-pages-${who}-${STAMP}@test.invalid`;
const school: Record<string, string> = {};
let operator = "";

/**
 * The page rendered whole, its async server parts (the header, the card) awaited: React 19's prerender waits for every
 * suspended part, where renderToStaticMarkup cannot.
 */
async function shell(child: React.ReactNode): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, child)));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8");
}
/** The markup's text, entities read back, so a sentence with an apostrophe is matched as written. */
const text = (html: string) => html.replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');

async function makeSchool(key: string, data: Record<string, unknown>, pupils: number) {
  const n = Object.keys(school).length;
  school[key] = (await db.school.create({
    data: {
      name: `${NAME} ${key}`,
      slug: `zz-sub-pages-${key.toLowerCase()}-${STAMP}`,
      code: `ZSP${n}${String(STAMP).slice(-5)}`,
      contactEmail: email(key.toLowerCase()),
      timezone: "Asia/Kolkata",
      isTestFixture: true,
      subscriptionStatus: "TRIAL",
      subscriptionStartsAt: new Date(Date.now() - 10 * DAY),
      subscriptionDueAt: new Date(`${new Date(Date.now() + 180 * DAY).toISOString().slice(0, 10)}T00:00:00.000Z`),
      ...data,
    },
    select: { id: true },
  })).id;
  await db.usageSample.create({ data: { schoolId: school[key]!, month: MONTH, pupils, messages: 0, storageMb: 0, activeUsers: 0 } });
}

beforeAll(async () => {
  operator = (await db.user.create({ data: { name: "ZZ Sub Pages Operator", email: email("operator"), isSuperuser: true, isTestFixture: true }, select: { id: true } })).id;
  await makeSchool("Banyan", { termsSetAt: new Date(Date.now() - 5 * DAY), subscriptionDiscountBps: 2_000, premiumStudents: true }, 412);
  await makeSchool("NotSet", { premiumStudents: true }, 120);
  await makeSchool("College", { kind: "COLLEGE", termsSetAt: new Date(Date.now() - 5 * DAY) }, 300);
  __resetCookies();
  __setHeaders({});
  await createSession(operator, {});
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const schools = Object.values(school);
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: operator }] } });
  await db.session.deleteMany({ where: { userId: operator } });
  await db.usageSample.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: operator } });
  await db.$disconnect();
});

describe("the Schools tab (§2.1)", () => {
  it("our offer's card, each school's cells as the server words them, the enrolment switches as switches under who may enroll, and no premium switch, filter or line (decision 0012, decision 1)", async () => {
    const html = text(await shell(await SubscriptionsPage({ searchParams: Promise.resolve({ q: NAME }) })));
    // No premium line above the list, no premium filter, and no premium column or switch.
    expect(html).not.toContain('data-testid="premium-lines"');
    expect(html).not.toMatch(/not asked for, so premium/);
    expect(html).not.toContain('aria-label="Premium"');
    expect(html).not.toContain('data-testid="premium-students-');
    expect(html).not.toContain("Premium for students at");
    // C5 point 7: the columns under their groups' names, and the filters named where they can be seen.
    expect(html).toContain(t("subs.colGroupSubscription"));
    expect(html).toContain(t("subs.colGroupPlansOpen"));
    expect(html).toContain(`>${t("subs.filterTerms")}<`);
    expect(html).toContain(t("subs.forAllSchools"));
    // Banyan: its own 20 % off ours, its premium columns on, which no column prices: no bill carries premium (decision 0012, point 27).
    expect(html).toMatch(/₹\d+ · own 20 % off ₹\d+/);
    expect(html).not.toContain("More a student a year");
    expect(html).not.toMatch(/not billed/);
    expect(html).not.toContain("?sheet=premium");
    // Terms not set: the badge and Set terms, which opens the school's subscription sheet.
    expect(html).toContain(`href="/root/${school.NotSet}?sheet=subscription#subscription"`);
    // A college with no tier: no price; its teachers hold no plan, so no Teachers switch.
    expect(html).toContain(t("operatorCollege.noTierChosen"));
    expect(html).toContain(`data-testid="plans-open-students-${school.College}"`);
    expect(html).not.toContain(`data-testid="plans-open-teachers-${school.College}"`);
    expect(html).toContain('role="switch"');
    expect(html).toContain(`aria-label="Students may enroll at ${NAME} Banyan"`);
  });

  it("a filter narrows the rows: terms not set alone", async () => {
    const html = text(await shell(await SubscriptionsPage({ searchParams: Promise.resolve({ q: NAME, terms: "notset" }) })));
    expect(html).toContain(`${NAME} NotSet`);
    expect(html).not.toContain(`${NAME} Banyan`);
  });
});

describe("the Prices tab (§2.2)", () => {
  it("the subscription and the free months for a new school, numbered 1 and 2, and no premium part or onboarding tick (decision 0012, points 27 and 29); Review change, who is asked, the schools on their own terms (ours among them) and the recent changes", async () => {
    const html = text(await shell(await PricesPage()));
    expect(html).toContain('data-testid="prices-form"');
    expect(html).toContain(t("subs.numbered", { n: 1, name: t("subs.partSubscription") }));
    expect(html).toContain(t("subs.numbered", { n: 2, name: t("subs.part3Title") }));
    expect(html).not.toContain(t("subs.numbered", { n: 3, name: t("subs.part3Title") }));
    for (const gone of ['data-testid="offer-premium-price"', 'data-testid="offer-premium-discount"', "Premium add-on", "Ticked at onboarding", 'type="checkbox"']) expect(html, gone).not.toContain(gone);
    expect(html).toContain(t("subs.reviewChange"));
    expect(html).toContain(t("subs.planNotAsked", { plan: t("plans.nameStudent") }));
    expect(html).toContain(t("subs.ownTermsTitle"));
    expect(html).toContain(`${NAME} Banyan`);
    // The schools on their own terms, each by its subscription alone (decision 0012, point 27).
    expect(html).not.toMatch(/Premium add-on: ₹/);
    expect(html).toContain(t("subs.recentTitle"));
  });
});

describe("a school's card (§2.3)", () => {
  it("the subscription and how it is priced, no premium line, the year, the corrections with the payment read-only, Plan and limits; a sheet opened from the list", async () => {
    const html = text(await shell(await SchoolPage({ params: Promise.resolve({ schoolId: school.Banyan! }), searchParams: Promise.resolve({ sheet: "payment" }) })));
    expect(html).toContain(t("subs.cardTitle"));
    expect(html).toMatch(/₹\d+ a student a year \+ GST \(its own 20 % off our ₹\d+\)/);
    // Its premium on, and no line prices it or says why it is not billed: no bill carries premium (decision 0012, point 27).
    expect(html).not.toMatch(/Premium add-on<\/span> ·/);
    expect(html).not.toMatch(/not billed/);
    expect(html).toContain(t("subs.correctionsTitle"));
    expect(html).toContain(t("subs.notPaidYet"));
    expect(html).toContain(t("root.planTitle"));
    expect(html).toContain('data-testid="payment-sheet"');
    expect(html).toMatch(/About ₹[\d,]+ a year for 412 students/);
  });

  it("the card draws the enrolment switches and no premium switch, sheet or button, and an address asking for ?sheet=premium opens no sheet (decision 0012, decision 1)", async () => {
    const html = text(await shell(await SchoolPage({ params: Promise.resolve({ schoolId: school.Banyan! }), searchParams: Promise.resolve({ sheet: "premium" }) })));
    expect(html).toContain('data-testid="card-plans-open-students"');
    for (const id of ["card-premium-students", "card-premium-teachers", "change-premium", "premium-sheet", "subscription-sheet", "payment-sheet"]) expect(html, id).not.toContain(`data-testid="${id}"`);
  });

  it("C7b point 2 (E7), as decision 0012 (point 27) leaves it: at a college with no tier chosen, its premium on and its plan asked for, the card says no tier is chosen and draws no premium line", async () => {
    setActivePlansForTests(["STUDENT"]);
    await db.school.update({ where: { id: school.College! }, data: { premiumStudents: true } });
    try {
      const html = text(await shell(await SchoolPage({ params: Promise.resolve({ schoolId: school.College! }), searchParams: Promise.resolve({}) })));
      expect(html).toContain(t("operatorCollege.noTierChosen"));
      expect(html).not.toMatch(/Premium add-on<\/span> ·/);
      expect(html).not.toMatch(/not billed/);
    } finally {
      await db.school.update({ where: { id: school.College! }, data: { premiumStudents: false } });
      setActivePlansForTests([]);
    }
  });

  it("terms not set: what it pays from before, Set terms, no estimate; one badge for one standing (C5 point 8)", async () => {
    const html = text(await shell(await SchoolPage({ params: Promise.resolve({ schoolId: school.NotSet! }), searchParams: Promise.resolve({}) })));
    expect(html).toContain(`${NAME} NotSet's terms are not set: it pays what was agreed before`);
    expect(html).not.toMatch(/About ₹[\d,]+ a year for/);
    // The card offers Set terms where the terms are not set (§2.3; the review, D4).
    expect(html).toContain(`>${t("subs.setTermsCard")}<`);
    // The corrections' old status badge and its UTC "Overdue by" line are gone, and its explainer no longer says a payment's dates are recorded there.
    expect(html).not.toMatch(/days overdue|Overdue by/);
    expect(html).toContain(t("subs.correctionsExplainer"));
    expect(html).not.toContain(t("root.subscriptionExplainer"));
    expect(html).toContain(t("subs.reasonSchoolReads"));
  });
});

describe("what the operator's check decides, on a school's card (decision 0013, rule 1)", () => {
  it("the card of a school not checked says what waits for the check, and a checked school's card what the check opens, each in the rule's words", async () => {
    const was = (await db.school.findUniqueOrThrow({ where: { id: school.NotSet! }, select: { verifiedAt: true } })).verifiedAt;
    try {
      await db.school.update({ where: { id: school.NotSet! }, data: { verifiedAt: null } });
      const waiting = text(await shell(await SchoolPage({ params: Promise.resolve({ schoolId: school.NotSet! }), searchParams: Promise.resolve({}) })));
      expect(waiting).toContain("Nobody has checked this school yet. Until somebody does, it cannot bring over a pupil who already has an account from another school, by PEN and date of birth, nor set, change or remove the date of birth, the legal name or the PEN of a person who is or was at another school or college here, or who has a child at one. Make sure the school exists and that its contact is who they say before you approve it.");
      await db.school.update({ where: { id: school.NotSet! }, data: { verifiedAt: new Date() } });
      const checked = text(await shell(await SchoolPage({ params: Promise.resolve({ schoolId: school.NotSet! }), searchParams: Promise.resolve({}) })));
      expect(checked).toContain("This school has been checked. It may bring over a pupil who has an account from another school, by PEN with the date of birth, and set, change or remove the date of birth, the legal name or the PEN of a person who is or was at another school or college here, or who has a child at one.");
    } finally {
      await db.school.update({ where: { id: school.NotSet! }, data: { verifiedAt: was } });
    }
  });
});

describe("the dashboard (§2.6)", () => {
  it("no school's premium is badged, as no bill carries it (decision 0012, point 27), and the year billed as the Schools tab totals it", async () => {
    const html = text(await shell(await RootPage({ searchParams: Promise.resolve({ q: NAME, state: "test" }) })));
    // Banyan's premium is on for students: neither the list nor its row names it.
    expect(html).not.toContain("Premium: students");
    expect(html).not.toContain("Premium: teachers");
    expect(html).toContain(t("subs.tileBilled"));
    const ctx = (await getSession()) as ActiveContext;
    const d = await operatorDashboard(ctx, { q: NAME, state: "test" });
    for (const id of [school.Banyan, school.College]) expect(Object.keys(d.rows.find((r) => r.id === id)!)).not.toContain("premium");
    expect(d.tiles.billedYearPaise).toBe((await billedYear(ctx)).billedYearPaise);
    // The tile's figure is the Schools tab's year billed, drawn as such (the review, D5).
    const { totals } = await listSubscriptions(ctx, {});
    expect(d.tiles.billedYearPaise).toBe(totals.billedYearPaise);
    expect(html).toContain(formatPaise(totals.billedYearPaise, "en"));
  });
});

describe("onboarding's terms (§2.5; phase 6)", () => {
  afterEach(() => setActivePlansForTests([]));
  /** The checked boxes in the page: onboarding's form has no other box than the two ticks of who may enroll once the trial box is gone. */
  const checked = (html: string) => (html.match(/<input(?=[^>]*type="checkbox")(?=[^>]*\schecked="")[^>]*>/g) ?? []).length;
  /** Whether the box labelled so is ticked: its input stands just before its label's text in the same label element. */
  const ticked = (html: string, label: string) => {
    const at = html.indexOf(`>${label}</span>`);
    if (at < 0) throw new Error(`no box labelled ${label}`);
    const input = html.slice(html.lastIndexOf("<input", at), html.indexOf(">", html.lastIndexOf("<input", at)) + 1);
    return /\schecked=""/.test(input);
  };

  it("fieldset 2 is \"Subscription, and who may enroll\": the subscription's line from our offer, the two ticks of who may enroll each starting unticked whatever plans are asked for, the optional plan, and no trial box", async () => {
    const offer = await readOffer();
    setActivePlansForTests([]);
    const html = text(await shell(await OnboardPage()));
    expect(html).toContain(t("root.obLegend"));
    const ours = formatPaise(paysPaise(offer.subscriptionPricePaise, offer.subscriptionDiscountBps), "en");
    const months = offer.freeMonths === 0 ? t("root.obMonthsFreeNone") : offer.freeMonths === 1 ? t("root.obMonthsFreeOne") : t("root.obMonthsFree", { count: offer.freeMonths });
    const renews = formatDateKey(renewalFrom(todayKey("Asia/Kolkata"), offer.freeMonths), { day: "numeric", month: "short", year: "numeric" }, "en");
    expect(html).toContain(`${ours} a student a year + GST (ours) · ${months} · renews on ${renews}`);
    expect(html).toContain(t("root.obPlansOpenHelp"));
    expect(html).toContain(t("root.obPlanOptional"));
    expect(html).not.toContain("30-day trial");
    expect(html).not.toContain("more a student a year + GST if switched on");
    // The button names what it still waits for (the second review's C3, W-5 and the streams).
    expect(html).toContain("Still needed before onboarding: Name, Contact email, First administrator");
    // Each tick read on its own, so that one started ticked is seen for Teachers as for Students: unticked with no plan asked
    // for, and unticked with both asked for (decision 0012, point 29).
    const ticks = (page: string) => ({ students: ticked(page, t("subs.colPlansOpenStudents")), teachers: ticked(page, t("subs.colPlansOpenTeachers")) });
    expect(ticks(html), "no plan asked for").toEqual({ students: false, teachers: false });
    expect(checked(html)).toBe(0);
    setActivePlansForTests(["STUDENT", "TEACHER"]);
    const asked = text(await shell(await OnboardPage()));
    expect(ticks(asked), "both plans asked for").toEqual({ students: false, teachers: false });
    expect(checked(asked)).toBe(0);
    // No name typed yet: the summary says it waits for one, and no stand-in is worded.
    expect(html).toContain(t("root.obSummaryWaitsName"));
  });

  it("what the summary waits for names both the figures and the dates where both are missing (the review of 07d594f3, R3)", () => {
    expect(t(summaryWaitsKey({ figures: true, dates: true }))).toBe("The summary waits for the figures and dates above.");
    expect(t(summaryWaitsKey({ figures: true, dates: false }))).toBe("The summary waits for the figures above.");
    expect(t(summaryWaitsKey({ figures: false, dates: true }))).toBe("The summary waits for the dates above.");
  });
});

describe("onboarding's partner", () => {
  /** The form as the page serves it, given these partners on record (this suite makes no partner row: the form alone is drawn). */
  async function form(partners: { id: string; name: string; percentTenths: number }[]): Promise<string> {
    const offer = await readOffer();
    return text(await shell(React.createElement(OnboardForm, {
      plans: [],
      partners,
      offer: {
        subscriptionPricePaise: offer.subscriptionPricePaise,
        subscriptionDiscountBps: offer.subscriptionDiscountBps,
        freeMonths: offer.freeMonths,
      },
      servedAt: new Date().toISOString(),
    })));
  }

  it("starts on None whether or not a partner is on record (the owner's answer of 22 November 2026, 18:28 IST: \"Start on None\"): Existing partner offered, no Partners list drawn, so no partner is chosen for the operator", async () => {
    const html = await form([
      { id: "zz-partner-a", name: "ZZ Partner A", percentTenths: 125 },
      { id: "zz-partner-b", name: "ZZ Partner B", percentTenths: 100 },
    ]);
    // On None, read through the option React's prerender marks as chosen; a text check for either label holds either way.
    expect(html).toContain(`<option value="none" selected="">${t("root.commissionNoneOption")}</option>`);
    expect(html).not.toContain(`<option value="existing" selected="">`);
    expect(html).toContain(`<option value="existing">${t("root.commissionPickPartner")}</option>`);
    expect(html).not.toContain(`>${t("root.partners")}<`);
    expect(html).not.toContain("ZZ Partner A");
    // No partner on record: None, and no Existing partner to offer, as before.
    const none = await form([]);
    expect(none).toContain(`<option value="none" selected="">${t("root.commissionNoneOption")}</option>`);
    expect(none).not.toContain(`<option value="existing"`);
  });
});

describe("a partner's school paid up whose paid year has not started (the paid year only)", () => {
  let partnerId = "";
  const renewal = new Date(Date.now() + 180 * DAY).toISOString().slice(0, 10);
  const today = todayKey("Asia/Kolkata", new Date());
  /** A trial at its own ₹100 with a count and this suite's partner, paid today: its paid year starts at its renewal. */
  async function payAhead(key: string) {
    await makeSchool(key, { termsSetAt: new Date(Date.now() - 5 * DAY), subscriptionPricePaise: 10_000, commissionPartnerId: partnerId }, 120);
    const ctx = (await getSession()) as ActiveContext;
    expect(await recordPayment(ctx, school[key]!, { fromStatus: "TRIAL", fromDueAt: renewal, paidOn: today, amountPaise: 1, acceptDifference: true })).toMatchObject({ statusAfter: "ACTIVE" });
  }
  /** The partners card's not-started line for the count the dashboard reads now (another suite's school may be among them). */
  async function notStartedLine() {
    const ctx = (await getSession()) as ActiveContext;
    const n = (await operatorDashboard(ctx, {})).partners.reduce((sum, p) => sum + p.notStartedSchools, 0);
    return { n, line: n === 1 ? t("root.partnerNotStartedOne") : t("root.partnerNotStartedMany", { count: n }) };
  }
  beforeAll(async () => {
    const ctx = (await getSession()) as ActiveContext;
    const made = await createPartner(ctx, { name: `ZZ Pages Partner ${STAMP}`, percentTenths: 100 });
    if (!made.ok) throw new Error(made.errorKey);
    partnerId = made.partnerId;
  });
  afterAll(async () => {
    await db.school.updateMany({ where: { commissionPartnerId: partnerId, id: { in: Object.values(school) } }, data: { commissionPartnerId: null } });
    await db.auditLog.deleteMany({ where: { targetId: partnerId } });
    await db.commissionPartner.deleteMany({ where: { id: partnerId } });
  });

  it("the Partners page names it as not counted yet, with the day its paid year starts; the dashboard's card says one, then many", async () => {
    await payAhead("PaidAhead");
    const partners = text(await shell(await PartnersPage()));
    expect(partners).toContain(t("root.partnerNotStartedNamed", { schools: `${NAME} PaidAhead (${formatDateKey(renewal, { day: "numeric", month: "short", year: "numeric" }, "en")})` }));
    const one = text(await shell(await RootPage({ searchParams: Promise.resolve({}) })));
    const first = await notStartedLine();
    expect(first.n).toBeGreaterThanOrEqual(1);
    expect(one).toContain(first.line);
    await payAhead("PaidAheadToo");
    const many = text(await shell(await RootPage({ searchParams: Promise.resolve({}) })));
    const second = await notStartedLine();
    expect(second.n).toBeGreaterThanOrEqual(2);
    expect(many).toContain(second.line);
  });
});
