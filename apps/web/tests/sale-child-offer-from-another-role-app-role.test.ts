/**
 * A CHILD'S PLAN FROM ANOTHER ROLE'S SESSION, AS THE APPLICATION ROLE (decision 0012's amendment to point 32, clause
 * (c), and point 22). An account that is an active guardian of a pupil's place, working in another role (a class's
 * teacher or a member of the office standing in for the school, or a parent who works at a school), opens a link that
 * names the place and reads where the pupil's plan is shown; it switches to the guardian's entry, where the pupil's
 * offer stands at the pupil's school's price, and the offer the link names is drawn first. Nothing is drawn for a place
 * of which the account is no active guardian, while the Student plan is not asked for, or where the pupil's school is
 * not enabled for its students. The plans held, read for many accounts at once, are what the read for one gives.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts). Each product call
 * runs under a session's cookie, as its request would, a page under its route's own stamp; set-up, clean-up and every
 * read-back go through a second, owner client. Skipped where the configuration has one role. ZZ schools marked as test
 * fixtures and ZZ-named accounts of this suite's own, removed afterwards with their entitlements, sessions, notices and
 * log rows. The sale's company and our prices come from the sale's own seam, the plans asked for and the day the sale
 * for a child under eighteen opened from theirs; no platform row is written. The switch's action is taken by its path,
 * and the read for many by its name, so that the suite loads where either is absent.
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

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { formatPaise } from "@edulink/i18n";
import { schoolPlanPrices } from "@edulink/contracts";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import type { Role } from "@/lib/constants";
import { createSession } from "@/lib/session";
import * as sale from "@/lib/pass-orders";
import * as plans from "@/lib/person-plans";
import { setPlanSaleDaysForTests } from "@/lib/plan-sale-days";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import type { CompanyDetails } from "@/lib/gig-payments";
import YourPlanPage from "@/app/account/plan/page";

(globalThis as { React?: typeof React }).React = React;

/** The switch's action, taken by its path, so that the suite loads where the file is absent. */
const ACTION = fileURLToPath(new URL("../src/app/account/plan/actions.ts", import.meta.url));
type Action = { toGuardiansEntry?: (form: FormData) => Promise<void> };
const action = async (): Promise<Action | null> => (existsSync(ACTION) ? ((await import(/* @vite-ignore */ ACTION)) as Action) : null);
/** The read for many, taken by its name, so that the suite loads where it is absent. */
type ReadForMany = (userIds: readonly string[], plan: "STUDENT", now: Date) => Promise<Map<string, Date | null>>;
const readForMany = (plans as unknown as { planHeldUntilMany?: ReadForMany }).planHeldUntilMany;

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const PREFIX = `ZZ Sale Child Offer ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-salechildoffer-${who}-${STAMP}@test.invalid`;
const COMPANY: CompanyDetails = { legalName: "ZZ Shalaghar Child Offer Private Limited", gstin: "27AAACZ1234A1Z5", address: "ZZ 4 Test Road, Pune", stateCode: "27", sacCode: "998431", invoicePrefix: "ZC", gstPercent: 18, missing: [] };
const PRICES = { STUDENT: { monthly: 9_900, yearly: 99_900 }, TEACHER: { monthly: 19_900, yearly: 199_900 }, EXPERT: { monthly: 49_900, yearly: 499_900 } };
const SHUT = { firstOnSale: null, minorSaleOpened: null };
const OPEN = { firstOnSale: null, minorSaleOpened: new Date("2026-12-01T00:00:00.000Z") };
const PAGE_ROUTE = "GET /account/plan";
const DAY = 86_400_000;
const t = translator("en");
const money = (amount: number) => formatPaise(amount, "en", { always: true });

/** The suite's schools, each its own: the pupils' school, enabled for its students with a discount; a school where a
 * parent works; and one not enabled. */
type At = "home" | "work" | "shut";
const SCHOOL: Record<At, { tag: string; data: Record<string, unknown> }> = {
  home: { tag: "H", data: { studentPlanOpen: true, studentPlanDiscountBps: 5_000 } },
  work: { tag: "W", data: {} },
  shut: { tag: "X", data: {} },
};

const at: Partial<Record<At, string>> = {};
const people: string[] = [];
const names = new Map<string, string>();
const schools: string[] = [];
let seq = 0;

const where = (place: At) => at[place]!;
const nameOf = (account: string) => names.get(account) ?? "none";

async function school(place: At): Promise<string> {
  const { tag, data } = SCHOOL[place];
  const id = (
    await owner.school.create({
      data: { isTestFixture: true, name: `${PREFIX} ${place}`, slug: `zz-salechildoffer-${place}-${STAMP}`, code: `ZSC${tag}${TAIL}`, contactEmail: MAIL(`school-${place}`), timezone: "Asia/Kolkata", ...data },
      select: { id: true },
    })
  ).id;
  schools.push(id);
  return id;
}

/** An account of this suite: no date of birth and the mark "not under eighteen". */
async function person(tag: string): Promise<string> {
  seq += 1;
  const name = `${PREFIX} ${tag}${seq}`;
  const id = (await owner.user.create({ data: { name, email: MAIL(`${tag}${seq}`.toLowerCase()), prefs: "{}", isTestFixture: true, birthdate: null, isMinor: false }, select: { id: true } })).id;
  people.push(id);
  names.set(id, name);
  return id;
}

/** A place of a role at one of the suite's schools, on the roll and active. */
async function seat(account: string, place: At, role: string): Promise<string> {
  seq += 1;
  const data = { userId: account, schoolId: where(place), role, status: "ACTIVE", joinedAt: new Date(Date.now() - 300 * DAY), ...(role === "STUDENT" ? { studentCode: `STU-ZSC${TAIL}-${seq}` } : {}) };
  return (await owner.membership.create({ data, select: { id: true } })).id;
}

/** A pupil with no date of birth at one of the suite's schools: the account and the place. */
async function pupilAt(place: At): Promise<{ pupil: string; place: string }> {
  const pupil = await person("Pupil");
  return { pupil, place: await seat(pupil, place, "STUDENT") };
}

/** An account's link to a pupil's place: a parent's, or the school standing in (relation SCHOOL). */
const linked = (account: string, place: At, membership: string, relation = "PARENT", status = "ACTIVE") =>
  owner.guardianship.create({ data: { parentUserId: account, studentMembershipId: membership, studentSchoolId: where(place), relation, status }, select: { id: true } });

/**
 * Work done as a person signed in at one of the suite's schools in a role, or with no school: under that session's
 * cookie, removed again.
 */
async function as<T>(account: string, place: At | null, role: string, work: () => Promise<T>): Promise<T> {
  __resetCookies();
  __setHeaders({});
  const own = await createSession(account, { schoolId: place ? where(place) : null, role: role as Role });
  try {
    return await work();
  } finally {
    __resetCookies();
    __setHeaders({});
    await owner.session.deleteMany({ where: { id: own } });
  }
}

/** The Plans page as the browser of the person it is drawn for receives it, under the session in hand. */
async function drawn(link: Record<string, string>): Promise<string> {
  __setHeaders({ "x-edulink-route": PAGE_ROUTE });
  const page = await YourPlanPage({ searchParams: Promise.resolve(link) });
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page)));
}

/** The switch pressed under the session in hand: the address its redirect leads to, or what it did. */
async function pressed(place: string): Promise<string> {
  const toGuardiansEntry = (await action())?.toGuardiansEntry;
  if (!toGuardiansEntry) return "no action";
  const form = new FormData();
  form.set("child", place);
  __setHeaders({});
  try {
    await toGuardiansEntry(form);
    return "no redirect";
  } catch (error) {
    const digest = String((error as { digest?: unknown }).digest ?? "");
    return digest.startsWith("NEXT_REDIRECT") ? (digest.split(";")[2] ?? digest) : "thrown";
  }
}

/** Whether the card that offers the switch is drawn. */
const card = (html: string) => (html.includes('data-testid="child-offer-elsewhere"') ? "drawn" : "absent");
/** A page's words, its markup taken out. */
const words = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** Whose offer is drawn first, by the name its card says. */
function firstOffer(html: string, named: string, other: string): string {
  const from = html.indexOf('data-testid="pass-offer-');
  if (from < 0) return "none";
  const next = html.indexOf('data-testid="pass-offer-', from + 10);
  const part = words(html.slice(from, next < 0 ? undefined : next));
  return part.includes(named) ? "the pupil named" : part.includes(other) ? "another pupil" : "neither";
}
/** The year's line of the Student plan at the pupils' school, as the buying form writes the period it starts on. */
function yearAtHome(): string {
  const year = schoolPlanPrices({ monthPaise: PRICES.STUDENT.monthly, yearPaise: PRICES.STUDENT.yearly }, { discountBps: 5_000, monthPaise: null, yearPaise: null }).yearPaise;
  const f = sale.passFigures("YEAR", year, COMPANY.gstPercent);
  return t("passes.priceLine", { amount: money(f.amountPaise), gst: money(f.gstPaise), total: money(f.totalPaise) });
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
 * The road of the first three cases after the connection's: in the session of another role, the card that says where
 * the pupil's plan is shown; the switch pressed; then, in the guardian's entry, no card and the pupil's offer at the
 * pupil's school's price.
 */
async function switchRoad(account: string, place: At, role: string, pupil: string, membership: string): Promise<void> {
  const link = { plan: "STUDENT", child: membership };
  await childSaleOpen(() =>
    as(account, place, role, async () => {
      const page = await drawn(link);
      expect(card(page), "the card").toBe("drawn");
      expect(words(page).includes(t("passes.childOfferElsewhere", { name: nameOf(pupil) })) ? "said" : "not said", "the sentence").toBe("said");
      expect(await pressed(membership), "the switch").toBe(`/account/plan?plan=STUDENT&child=${membership}`);
      const entry = await drawn(link);
      expect(card(entry), "the card in the guardian's entry").toBe("absent");
      expect(words(entry).includes(yearAtHome()) ? "the school's price" : "another", "the offer").toBe("the school's price");
    }),
  );
}

beforeAll(async () => {
  if (!ENV.appUser) return;
  sale.setPassSaleForTests({ company: COMPANY, prices: PRICES });
  plans.setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
  setPlanSaleDaysForTests(SHUT);
  for (const place of Object.keys(SCHOOL) as At[]) at[place] = await school(place);
}, 120_000);

afterEach(() => {
  if (!ENV.appUser) return;
  sale.setPassSaleForTests({ company: COMPANY, prices: PRICES });
  plans.setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
  setPlanSaleDaysForTests(SHUT);
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (ENV.appUser) {
    sale.setPassSaleForTests(null);
    plans.setActivePlansForTests([]);
    setPlanSaleDaysForTests(null);
  }
  if (schools.length > 0 || people.length > 0) {
    await owner.entitlement.deleteMany({ where: { userId: { in: people } } });
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: people } } });
    await owner.session.deleteMany({ where: { userId: { in: people } } });
    await owner.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    // The schools' own rows go with them: places, classes, enrolments.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
  }
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("a child's plan from another role's session, as the application role", () => {
  it("the suite's connection is the application's role, neither a superuser nor BYPASSRLS", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(`${who?.name === ENV.appUser} ${who?.bypass} ${who?.superuser}`, "the role").toBe("true false false");
  });

  it("the school's stand-in, the class's teacher, who opens the ask's link in their teacher's session reads where the pupil's plan is shown, switches to the guardian's entry, and reads the pupil's offer at the pupil's school's price", async () => {
    const { pupil, place } = await pupilAt("home");
    const teacher = await person("Teacher");
    await seat(teacher, "home", "TEACHER");
    await linked(teacher, "home", place, "SCHOOL");
    await switchRoad(teacher, "home", "TEACHER", pupil, place);
  });

  it("the same for the member of the office", async () => {
    const { pupil, place } = await pupilAt("home");
    const office = await person("Office");
    await seat(office, "home", "ADMIN");
    await linked(office, "home", place, "SCHOOL");
    await switchRoad(office, "home", "ADMIN", pupil, place);
  });

  it("a parent who works at a school, in their teacher's session at another school, the same for their own child", async () => {
    const { pupil, place } = await pupilAt("home");
    const parent = await person("Parent");
    await seat(parent, "work", "TEACHER");
    await linked(parent, "home", place);
    await switchRoad(parent, "work", "TEACHER", pupil, place);
  });

  it("a link naming a child of whom the account is no active guardian draws nothing of that child", async () => {
    const { pupil, place } = await pupilAt("home");
    const revoked = await person("Teacher");
    await seat(revoked, "home", "TEACHER");
    await linked(revoked, "home", place, "SCHOOL", "REVOKED");
    const stranger = await person("Teacher");
    await seat(stranger, "home", "TEACHER");
    for (const account of [revoked, stranger]) {
      const page = await childSaleOpen(() => as(account, "home", "TEACHER", () => drawn({ plan: "STUDENT", child: place })));
      expect(card(page), "the card").toBe("absent");
      expect(words(page).includes(nameOf(pupil)) ? "named" : "not named", "the pupil").toBe("not named");
    }
  });

  it("while the Student plan is not asked for, such a link draws nothing new", async () => {
    const { place } = await pupilAt("home");
    const teacher = await person("Teacher");
    await seat(teacher, "home", "TEACHER");
    await linked(teacher, "home", place, "SCHOOL");
    plans.setActivePlansForTests(["TEACHER", "EXPERT"]);
    const page = await childSaleOpen(() => as(teacher, "home", "TEACHER", () => drawn({ plan: "STUDENT", child: place })));
    expect(card(page), "the card").toBe("absent");
  });

  it("where the child's school is not enabled for its students, nothing is drawn", async () => {
    const { place } = await pupilAt("shut");
    const teacher = await person("Teacher");
    await seat(teacher, "shut", "TEACHER");
    await linked(teacher, "shut", place, "SCHOOL");
    const page = await childSaleOpen(() => as(teacher, "shut", "TEACHER", () => drawn({ plan: "STUDENT", child: place })));
    expect(card(page), "the card").toBe("absent");
  });

  it("in the guardian's entry the offer the link names is drawn first", async () => {
    const parent = await person("Parent");
    const other = await person("Other");
    const named = await person("Named");
    await linked(parent, "home", await seat(other, "home", "STUDENT"));
    const place = await seat(named, "home", "STUDENT");
    await linked(parent, "home", place);
    const page = await as(parent, null, "PARENT", () => drawn({ plan: "STUDENT", child: place }));
    expect(firstOffer(page, nameOf(named), nameOf(other)), "the first offer").toBe("the pupil named");
  });

  it("the plans held, read for many at once, are each what the read for one gives", async () => {
    const now = new Date();
    const held = await person("Held");
    const revoked = await person("Revoked");
    const none = await person("None");
    const window = (account: string, days: number, revokedAt: Date | null) =>
      owner.entitlement.create({ data: { userId: account, feature: "QUESTION_BANK", source: "GRANT", planCode: "STUDENT", validFrom: new Date(now.getTime() - DAY), validTo: new Date(now.getTime() + days * DAY), revokedAt } });
    await window(held, 30, null);
    await window(revoked, 10, null);
    // A second window of the same account, ending after the first and revoked: neither read takes it.
    await window(revoked, 60, new Date(now.getTime() - 60_000));
    expect(typeof readForMany === "function" ? "present" : "absent", "the read for many").toBe("present");
    const many = await readForMany!([held, revoked, none], "STUDENT", now);
    const each = await Promise.all(
      [held, revoked, none].map(async (account) => ((many.get(account)?.toISOString() ?? "none") === ((await plans.planHeldUntil(account, "STUDENT", now))?.toISOString() ?? "none") ? "same" : "differs")),
    );
    expect(each.join(", "), "the reads").toBe("same, same, same");
  });
  it("a link that names its child twice draws the Plans page without the card that says where that child's plan is shown", async () => {
    const { place } = await pupilAt("home");
    const teacher = await person("Teacher");
    await seat(teacher, "home", "TEACHER");
    await linked(teacher, "home", place, "SCHOOL");
    const page = await childSaleOpen(() => as(teacher, "home", "TEACHER", () => drawn({ plan: "STUDENT", child: [place, place] } as unknown as Record<string, string>).catch(() => "thrown")));
    expect(page === "thrown" ? "thrown" : card(page), "the page").toBe("absent");
  });
});
