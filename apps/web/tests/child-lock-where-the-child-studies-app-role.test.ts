/**
 * A CHILD'S LOCK THROUGH A PLACE THE CHILD HAS LEFT, AS THE APPLICATION ROLE. The child's school decides what a
 * guardian meets (decision 0012, decision 3 and point 22). A guardian's reading of a child's practice (the Practice
 * page and GET /api/v1/family/practice) and a guardian's entry of a child in a competition of the marketplace ask the
 * child's lock of the place the guardian names (childLockState, src/lib/platform-features.ts). A place that stands is
 * judged at its own school. A place the child has left is judged at the school where the child studies now (the
 * child's place of role STUDENT, not left, on the roll or paused; of two, the one joined last), under that school's
 * own binding; and a child who studies nowhere is judged at no school, so that nothing is hidden. No school's premium
 * covers the child anywhere (decision 0012, decision 1): Covered's premium opens nothing, through a place left there or
 * through one that stands there.
 *
 * THE CARD'S SENTENCE (decision 0012, point 22). Through a place the child has left, where the guardian's entry marks
 * no offer for the child (a guardian linked to no place where the child studies now, and a child who studies nowhere),
 * the card draws a sentence in place of Subscribe; a guardian linked to the place of study too keeps Subscribe. The
 * card is drawn as the browser receives it, under the guardian's session.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts). The lock, the
 * two doors and the page are asked under a guardian's session cookie, as that guardian's request would ask them.
 * Set-up, clean-up and every read-back go through a second, owner client. Skipped where the configuration has one
 * role.
 *
 * THE FIXTURE. Four ZZ schools: Enabled and Second (each enabled for its students), Not (enabled for nobody) and
 * Covered (enabled for nobody, its premium for students on). Ten pupils, each with a guardian of their own. Every
 * place carries a joinedAt that the fixture sets, and a pupil's place left was joined before every place of that
 * pupil's that stands. Each guardian's one link is to the place the pupil left, but for the guardians of `stands` and
 * `family`, who are linked to both places, and of `atCover`, linked to the place that stands.
 *   toShut     left Enabled    studies at Not, the place paused
 *   toOpen     left Not        studies at Enabled
 *   fromCover  left Covered    studies at Enabled
 *   nowhere    left Not        studies nowhere, and holds the former pupil's row at Not that a leaving makes
 *   twice      left Enabled    studies at Second and, joined a day after it, at Not
 *   waiting    left Enabled    holds a row at Not that is neither on the roll nor paused (PENDING)
 *   stands     left nothing    studies at Not, joined first, and at Enabled
 *   holder     left Enabled    studies at Not, and holds the Student plan for the length of its case
 *   family     left Not        studies at Enabled
 *   atCover    left nothing    studies at Covered
 * The plan asked for is named in each case (setActivePlansForTests); the features are all on (tests/setup.ts). One
 * competition of the marketplace, of this suite's own, is asked for `toShut` alone, whom the lock refuses there: no
 * case makes an entry.
 *
 * ZZ schools marked as test fixtures, ZZ-named accounts and a ZZ competition of this suite's own, removed afterwards
 * by the lists of their ids.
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

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import { createSession } from "@/lib/session";
import { childLockState } from "@/lib/platform-features";
import { setActivePlansForTests } from "@/lib/person-plans";
import { setPassSaleForTests } from "@/lib/pass-orders";
import { setPlanSaleDaysForTests } from "@/lib/plan-sale-days";
import type { CompanyDetails } from "@/lib/gig-payments";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { PlanCard } from "@/components/plan-card";
import { ChildOnceSetsCard } from "@/components/practice/child-once-sets";
import ParentPracticePage from "@/app/(app)/parent/practice/page";
import { GET as practiceGet } from "@/app/api/v1/family/practice/route";
import { POST as enterPost } from "@/app/api/v1/shared/competitions/[competitionId]/enter/route";

(globalThis as { React?: typeof React }).React = React;
const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Child Lock ${STAMP.toString(36)}`;
// The sale as the guard of Subscribe opens it in its own body: a company, our prices and the sale for a child open.
const COMPANY: CompanyDetails = { legalName: "ZZ Shalaghar Child Lock Private Limited", gstin: "27AAACZ1234A1Z5", address: "ZZ 5 Test Road, Pune", stateCode: "27", sacCode: "998431", invoicePrefix: "ZK", gstPercent: 18, missing: [] };
const PRICES = { STUDENT: { monthly: 9_900, yearly: 99_900 }, TEACHER: { monthly: 19_900, yearly: 199_900 }, EXPERT: { monthly: 49_900, yearly: 499_900 } };
const OPEN = { firstOnSale: null, minorSaleOpened: new Date("2026-12-01T00:00:00.000Z") };
const MAIL = (who: string) => `zz-child-lock-${who}-${STAMP}@test.invalid`;
const DAY = 86_400_000;

/** The suite's schools: Enabled and Second, enabled for their students; Not, for nobody; Covered, its premium on. */
type At = "Enabled" | "Second" | "Not" | "Covered";
const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
const competitions: string[] = [];
const entitlements: string[] = [];
let seq = 0;

/** The day a row was joined or left, counted back from the suite's start. */
const daysAgo = (days: number) => new Date(STAMP - days * DAY);

async function school(at: At, data: Record<string, unknown>): Promise<string> {
  const id = (
    await owner.school.create({
      data: { isTestFixture: true, name: `${PREFIX} School ${at}`, slug: `zz-child-lock-${at.toLowerCase()}-${STAMP}`, code: `ZCL${schools.length}${TAIL}`, contactEmail: MAIL(`school-${at.toLowerCase()}`), timezone: "Asia/Kolkata", ...data },
      select: { id: true },
    })
  ).id;
  schools.push(id);
  return id;
}
/** An account of this suite: its address proved and no date of birth. */
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, emailVerifiedAt: new Date(), birthdate: null, isMinor: false, ...data }, select: { id: true } })).id;
  people.push(id);
  return id;
}
/** A row at one of the suite's schools, joined so many days ago: a student's place on the roll, or as `data` says. */
async function place(account: string, at: At, joined: number, data: Record<string, unknown> = {}): Promise<string> {
  seq += 1;
  const student = (data.role ?? "STUDENT") === "STUDENT";
  return (await owner.membership.create({ data: { userId: account, schoolId: ids[at]!, role: "STUDENT", status: "ACTIVE", joinedAt: daysAgo(joined), ...(student ? { studentCode: `ZCL${TAIL.slice(-6)}-${seq}` } : {}), ...data }, select: { id: true } })).id;
}
/**
 * A pupil with a guardian of their own. `left` is the school of the place left (joined 400 days ago, left 100 days ago,
 * its status as a leaving keeps it), or null; `held` are the pupil's other rows, each with its days since joining.
 * The guardian is linked to the place left alone, or, where `both` is set, to every place of the pupil.
 */
async function pupil(tag: string, left: At | null, held: [at: At, joined: number, data?: Record<string, unknown>][], both = false): Promise<void> {
  ids[tag] = await person(tag, { isMinor: true });
  const links: [place: string, at: At][] = [];
  if (left) {
    ids[`${tag}Left`] = await place(ids[tag]!, left, 400, { leftAt: daysAgo(100) });
    links.push([ids[`${tag}Left`]!, left]);
  }
  for (const [at, joined, data] of held) {
    ids[`${tag}At${at}`] = await place(ids[tag]!, at, joined, data);
    if (both) links.push([ids[`${tag}At${at}`]!, at]);
  }
  ids[`${tag}Guardian`] = await person(`${tag}Guardian`);
  for (const [linked, at] of links) await owner.guardianship.create({ data: { parentUserId: ids[`${tag}Guardian`]!, studentMembershipId: linked, studentSchoolId: ids[at]!, status: "ACTIVE" } });
}

/** Work done as a guardian: under that guardian's session cookie, the session removed again by its id. */
async function signedIn<T>(guardian: string, work: () => Promise<T>): Promise<T> {
  __resetCookies();
  __setHeaders({});
  const own = await createSession(guardian, { role: "PARENT" });
  try {
    return await work();
  } finally {
    __resetCookies();
    await owner.session.deleteMany({ where: { id: own } });
  }
}

type Lock = Awaited<ReturnType<typeof childLockState>>;
/** A lock in a word: "open" where there is none, "hidden", or "card" where the plan is lacked and nothing is hidden. */
const word = (lock: Lock) => (lock === null ? "open" : lock.hidden ? "hidden" : "card");
/** A door's answer: its status, and the code of a refusal. */
const answered = async (res: Response) => ({ status: res.status, code: res.status === 200 ? null : (((await res.json()) as { code?: string }).code ?? null) });
/** Asked under the session in hand, through a place: the lock for the practice, and the practice door's answer. */
const practiceThrough = async (through: string) => ({
  lock: await childLockState("QUESTION_BANK", through),
  practice: await answered(await practiceGet(new Request(`http://localhost/api/v1/family/practice?childId=${through}`))),
});
type Part = React.ReactElement<{ hidden?: boolean; studentMembershipId?: string; plan?: string; feature?: string; childId?: string }>;
/** …what the Practice page draws for it: "card", "sets" (the assigned sets alone, marked hidden) or "practice". */
const pageThrough = async (through: string) => {
  const drawn = (await ParentPracticePage({ searchParams: Promise.resolve({ child: through }) })) as React.ReactElement<{ children: React.ReactNode }>;
  const parts = React.Children.toArray(drawn.props.children) as Part[];
  const card = parts.find((part) => part.type === PlanCard) ?? null;
  const sets = parts.find((part) => part.type === ChildOnceSetsCard) ?? null;
  return { drawn: card ? "card" : sets?.props.hidden === true ? "sets" : "practice", card, sets };
};
const t = translator("en");
/** What the card holds in Subscribe's place, drawn as the browser receives it, with its words. */
async function button(card: Part | null): Promise<{ button: string; html: string }> {
  if (!card) return { button: "no card", html: "" };
  const drawn = await PlanCard(card.props as unknown as Parameters<typeof PlanCard>[0]);
  const html = renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], drawn));
  const subscribe = html.includes('data-testid="plan-card-subscribe"');
  const sentence = html.includes('data-testid="plan-card-not-here"');
  return { button: subscribe ? (sentence ? "both" : "Subscribe") : sentence ? "the sentence" : "neither", html };
}
/** Which of the card's two sentences its words hold for the child named. */
const form = (html: string, name: string) =>
  html.includes(t("plans.cardChildLeft", { name })) ? "school form" : html.includes(t("plans.cardChildLeftCollege", { name })) ? "college form" : "neither";
/** …and the answer of the enter door of the suite's competition for it. */
const enterThrough = async (through: string) =>
  answered(
    await enterPost(new Request(`http://localhost/api/v1/shared/competitions/${ids.competition}/enter`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ studentMembershipId: through }) }), {
      params: Promise.resolve({ competitionId: ids.competition! }),
    }),
  );

beforeAll(async () => {
  if (!ENV.appUser) return;
  ids.Enabled = await school("Enabled", { studentPlanOpen: true });
  ids.Second = await school("Second", { studentPlanOpen: true });
  ids.Not = await school("Not", {});
  ids.Covered = await school("Covered", { premiumStudents: true });
  await pupil("toShut", "Enabled", [["Not", 90, { status: "SUSPENDED" }]]);
  await pupil("toOpen", "Not", [["Enabled", 90]]);
  await pupil("fromCover", "Covered", [["Enabled", 90]]);
  await pupil("nowhere", "Not", [["Not", 100, { role: "ALUMNUS" }]]);
  await pupil("twice", "Enabled", [["Second", 90], ["Not", 89]]);
  await pupil("waiting", "Enabled", [["Not", 90, { status: "PENDING" }]]);
  await pupil("stands", null, [["Not", 400], ["Enabled", 90]], true);
  await pupil("holder", "Enabled", [["Not", 90]]);
  await pupil("family", "Not", [["Enabled", 90]], true);
  await pupil("atCover", null, [["Covered", 90]], true);
  // A competition of the marketplace: no organiser school, published, its enrolment open.
  ids.competition = (await owner.competition.create({ data: { organizerSchoolId: null, organizerName: `${PREFIX} Trust`, title: `${PREFIX} Olympiad`, summary: "ZZ", status: "PUBLISHED", requiresParentConsent: false, enrolmentOpen: true }, select: { id: true } })).id;
  competitions.push(ids.competition);
}, 60_000);

afterEach(() => {
  setActivePlansForTests([]);
});

afterAll(async () => {
  setActivePlansForTests([]);
  __resetCookies();
  __setHeaders({});
  if (schools.length > 0 || people.length > 0) {
    // The competition with its entries, and the one plan row: each by the list of this suite's own ids.
    if (competitions.length > 0) {
      await owner.competitionEntry.deleteMany({ where: { competitionId: { in: competitions } } });
      await owner.competition.deleteMany({ where: { id: { in: competitions } } });
    }
    if (entitlements.length > 0) await owner.entitlement.deleteMany({ where: { id: { in: entitlements } } });
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: people } } });
    await owner.session.deleteMany({ where: { userId: { in: people } } });
    // The schools' own rows go with them: every place, and each guardian's link to one.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
  }
  await owner.$disconnect();
}, 60_000);

describe.skipIf(!ENV.appUser)("a child's lock through a place the child has left, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("through a place the child has left, a school that is not enabled where the child studies now hides the practice: no card, the assigned sets alone, and no entry in a competition of the marketplace", async () => {
    setActivePlansForTests(["STUDENT"]);
    const through = ids.toShutLeft!;
    const met = await signedIn(ids.toShutGuardian!, async () => ({ ...(await practiceThrough(through)), page: await pageThrough(through), enter: await enterThrough(through) }));
    expect([word(met.lock), met.practice.status, met.page.drawn, met.enter.status], "the lock, the practice door, the page, the enter door").toEqual(["hidden", 404, "sets", 404]);
    expect([met.lock?.plan, met.practice.code, met.enter.code], "the plan lacked, and each door's code").toEqual(["STUDENT", "FEATURE_OFF", "FEATURE_OFF"]);
    expect([met.page.card === null, met.page.sets?.props.studentMembershipId === through], "no card, and the sets of this place").toEqual([true, true]);
    expect(await owner.competitionEntry.count({ where: { competitionId: { in: competitions } } }), "entries in the competition").toBe(0);
  });

  it("through a place the child has left, a school that is enabled where the child studies now draws the card", async () => {
    setActivePlansForTests(["STUDENT"]);
    const through = ids.toOpenLeft!;
    const met = await signedIn(ids.toOpenGuardian!, async () => ({ ...(await practiceThrough(through)), page: await pageThrough(through) }));
    expect([word(met.lock), met.practice.status, met.page.drawn], "the lock, the practice door, the page").toEqual(["card", 402, "card"]);
    expect([met.lock, met.practice.code], "the lock whole, and the door's code").toEqual([{ plan: "STUDENT", hidden: false }, "PLAN_REQUIRED"]);
    expect(met.page.card?.props, "the card").toMatchObject({ plan: "STUDENT", feature: "QUESTION_BANK", childId: through });
    expect(met.page.sets?.props.hidden ?? false, "the sets beside the card are not marked hidden").toBe(false);
  });

  it("through a place the child has left, the premium of the school left does not open the practice: the school where the child studies now decides", async () => {
    setActivePlansForTests(["STUDENT"]);
    const met = await signedIn(ids.fromCoverGuardian!, () => practiceThrough(ids.fromCoverLeft!));
    expect([word(met.lock), met.practice.status], "the cover: the lock and the practice door").toEqual(["card", 402]);
    expect([met.lock, met.practice.code], "the lock whole, and the door's code").toEqual([{ plan: "STUDENT", hidden: false }, "PLAN_REQUIRED"]);
  });

  it("a child who studies nowhere is judged at no school: the card, and nothing hidden", async () => {
    setActivePlansForTests(["STUDENT"]);
    const met = await signedIn(ids.nowhereGuardian!, () => practiceThrough(ids.nowhereLeft!));
    expect([word(met.lock), met.practice.status], "studying nowhere: the lock and the practice door").toEqual(["card", 402]);
    expect([met.lock, met.practice.code], "the lock whole, and the door's code").toEqual([{ plan: "STUDENT", hidden: false }, "PLAN_REQUIRED"]);
  });

  it("of two schools where the child studies now, the one joined last decides", async () => {
    setActivePlansForTests(["STUDENT"]);
    const met = await signedIn(ids.twiceGuardian!, () => practiceThrough(ids.twiceLeft!));
    expect([word(met.lock), met.practice.status], "of two schools: the lock and the practice door").toEqual(["hidden", 404]);
    expect([met.lock?.plan, met.practice.code], "the plan lacked, and the door's code").toEqual(["STUDENT", "FEATURE_OFF"]);
  });

  it("a row that is neither on the roll nor paused is no place of study (a guard)", async () => {
    setActivePlansForTests(["STUDENT"]);
    const met = await signedIn(ids.waitingGuardian!, () => practiceThrough(ids.waitingLeft!));
    expect([word(met.lock), met.practice.status], "a row not on the roll: the lock and the practice door").toEqual(["card", 402]);
  });

  it("a place that stands at a school enabled for nobody whose premium is on is hidden as at any such school: the premium opens nothing", async () => {
    setActivePlansForTests(["STUDENT"]);
    const met = await signedIn(ids.atCoverGuardian!, () => practiceThrough(ids.atCoverAtCovered!));
    expect([met.lock, met.practice.status, met.practice.code], "the lock whole, the practice door and its code").toEqual([{ plan: "STUDENT", hidden: true }, 404, "FEATURE_OFF"]);
  });

  it("a place that stands is judged at its own school, whatever other place the child holds (a guard)", async () => {
    setActivePlansForTests(["STUDENT"]);
    const met = await signedIn(ids.standsGuardian!, async () => ({ atNot: await practiceThrough(ids.standsAtNot!), atEnabled: await practiceThrough(ids.standsAtEnabled!) }));
    expect([word(met.atNot.lock), met.atNot.practice.status, word(met.atEnabled.lock), met.atEnabled.practice.status], "each place that stands: the lock and the practice door").toEqual(["hidden", 404, "card", 402]);
  });

  it("a child who holds the plan is open through a place left, where the school of study is not enabled (a guard)", async () => {
    setActivePlansForTests(["STUDENT"]);
    // The Student plan, held by one row of this suite's own for the practice: made here, and removed by its id.
    const given = await owner.entitlement.create({ data: { userId: ids.holder!, feature: "QUESTION_BANK", source: "GRANT", planCode: "STUDENT", validFrom: new Date(Date.now() - DAY), validTo: new Date(Date.now() + DAY) }, select: { id: true } });
    entitlements.push(given.id);
    try {
      const met = await signedIn(ids.holderGuardian!, () => practiceThrough(ids.holderLeft!));
      expect([word(met.lock), met.practice.status], "holding the plan: the lock and the practice door").toEqual(["open", 200]);
    } finally {
      await owner.entitlement.delete({ where: { id: given.id } });
    }
  });

  it("a guardian linked to the place left and to the place of study meets, through the place left, what the school of study decides", async () => {
    setActivePlansForTests(["STUDENT"]);
    const met = await signedIn(ids.familyGuardian!, () => practiceThrough(ids.familyLeft!));
    expect([word(met.lock), met.practice.status], "linked to both places: the lock and the practice door").toEqual(["card", 402]);
    expect([met.lock, met.practice.code], "the lock whole, and the door's code").toEqual([{ plan: "STUDENT", hidden: false }, "PLAN_REQUIRED"]);
  });

  it("through a place the child has left, a guardian linked to no place where the child studies now meets a sentence in place of Subscribe", async () => {
    setActivePlansForTests(["STUDENT"]);
    const met = await signedIn(ids.toOpenGuardian!, async () => button((await pageThrough(ids.toOpenLeft!)).card));
    expect(met.button, "the card's button").toBe("the sentence");
    expect(form(met.html, `${PREFIX} toOpen`), "the sentence").toBe("school form");
  });

  it("a child who studies nowhere: the card's sentence in place of Subscribe", async () => {
    setActivePlansForTests(["STUDENT"]);
    const met = await signedIn(ids.nowhereGuardian!, async () => button((await pageThrough(ids.nowhereLeft!)).card));
    expect(met.button, "the card's button").toBe("the sentence");
    expect(form(met.html, `${PREFIX} nowhere`), "the sentence").toBe("school form");
  });

  it("a guardian linked to the place of study too keeps Subscribe through the place left (a guard)", async () => {
    setActivePlansForTests(["STUDENT"]);
    // The child counts as under eighteen: the plan is on sale to the child only with a company, our prices and the sale
    // for a child open, which this case alone opens and puts back.
    setPassSaleForTests({ company: COMPANY, prices: PRICES });
    setPlanSaleDaysForTests(OPEN);
    try {
      const met = await signedIn(ids.familyGuardian!, async () => button((await pageThrough(ids.familyLeft!)).card));
      expect(met.button, "the card's button").toBe("Subscribe");
    } finally {
      setPassSaleForTests(null);
      setPlanSaleDaysForTests(null);
    }
  });
});
