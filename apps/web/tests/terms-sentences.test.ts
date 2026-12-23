/**
 * The operator's sentences for the subscription console (decision 0010; the brief's §2.1 to §2.4 and rule 12, "every
 * sentence is the server's"; the coordinating session's C2, C2a, C2b, C3 and C3a of 21 November 2026). Pure: each is worded
 * from a door's answer or the terms as read, so every branch is read here in English, and every key in Hindi and Marathi.
 *
 * The brief's own examples are held word for word where it gives them: the cells "₹80 · own 20 % off ₹100" and "₹100 ·
 * ours" (§2.1), and C2's payment preview "from the renewal on record" and "from today: no renewal is on record". No sentence
 * names premium's price or a bill's premium, as no bill carries it (decision 0012, point 27).
 */
import { describe, expect, it } from "vitest";
import type { OfferChange, PartFigure, PaymentAnswer, SchoolPlansOpen, SchoolTerms } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { translator } from "@/lib/i18n/dictionary";
import { bulkSentence, datesSentence, notCountedLine, offerChangeSentence, onboardSentence, partCell, partnerSentence, paymentSentence, planPricesSentence, plansOpenBulkSentence, premiumInfoLines, schoolTermsSentence, stateLabel, switchSentence, termsChangeSentence, type Fmt } from "@/lib/terms-sentences";

function fmtFor(locale: "en" | "hi" | "mr"): Fmt {
  return {
    t: translator(locale),
    money: (paise) => formatPaise(paise, locale),
    day: (key) => ({ "2027-05-21": "21 May 2027", "2028-05-21": "21 May 2028", "2026-11-21": "21 Nov 2026", "2026-11-01": "1 Nov 2026" })[key] ?? key,
    percent: (bps) => (bps / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 }),
  };
}
const f = fmtFor("en");

const OURS_SUB: PartFigure = { basePaise: 10_000, discountBps: 0, paysPaise: 10_000, source: "OURS", tierCode: null };
const OWN20_SUB: PartFigure = { basePaise: 10_000, discountBps: 2_000, paysPaise: 8_000, source: "OWN_DISCOUNT", tierCode: null };
const OWN_PRICE: PartFigure = { basePaise: 12_000, discountBps: 0, paysPaise: 12_000, source: "OWN_PRICE", tierCode: null };
const TIER: PartFigure = { basePaise: 19_900, discountBps: 0, paysPaise: 19_900, source: "OURS", tierCode: "college-affiliated" };
const FREE: PartFigure = { basePaise: 10_000, discountBps: 10_000, paysPaise: 0, source: "OWN_DISCOUNT", tierCode: null };

/** A terms view of ZZ Banyan School: own 20 % off ours, premium off, free until 21 May 2027, 412 pupils. */
function view(over: Partial<SchoolTerms> = {}): SchoolTerms {
  return {
    schoolId: "s1",
    name: "ZZ Banyan School",
    kind: "SCHOOL",
    planCode: null,
    termsSet: true,
    termsSetAt: "2026-11-21T06:00:00.000Z",
    subscription: { mode: "OWN_DISCOUNT", discountBps: 2_000 },
    subscriptionFigure: OWN20_SUB,
    premiumStudents: false,
    premiumTeachers: false,
    premium: { mode: "OURS" },
    note: null,
    status: "TRIAL",
    startsOn: "2026-11-21",
    renewsOn: "2027-05-21",
    paidOn: null,
    state: "FREE",
    stateDay: "2027-05-21",
    noTierChosen: false,
    pupils: 412,
    bill: { pupils: 412, lines: [{ part: "SUBSCRIPTION", perStudentPaise: 8_000, totalPaise: 3_296_000 }], totalPaise: 3_296_000 },
    ...over,
  };
}
/** Premium on for students, which no bill carries (decision 0012, point 27): the bill is the subscription's one line. */
const PREMIUM_ON: Partial<SchoolTerms> = { premiumStudents: true };

describe("the Schools tab's cells (§2.1)", () => {
  it("a part's price and how, short: ours, an own discount, an own price, a tier, free by agreement", () => {
    expect(partCell(f, OURS_SUB)).toBe("₹100 · ours");
    expect(partCell(f, OWN20_SUB)).toBe("₹80 · own 20 % off ₹100");
    expect(partCell(f, OWN_PRICE)).toBe("₹120 · own price");
    expect(partCell(f, TIER)).toBe("₹199 · tier (Affiliated college)");
    expect(partCell(f, FREE)).toBe("Free by agreement");
  });
});

describe("a school's terms in sentences (§2.4)", () => {
  it("the whole school: its subscription and how, its year, and that figures are before GST", () => {
    expect(schoolTermsSentence(f, view({ ...PREMIUM_ON, subscriptionFigure: OWN_PRICE, subscription: { mode: "OWN_PRICE", pricePaise: 12_000 } }))).toBe(
      "ZZ Banyan School pays ₹120 a student a year for its Shalaghar subscription (its own price, fixed). Free until 21 May 2027, then it renews every year from that day. Figures are before GST.",
    );
  });

  it("free by agreement, and no tier", () => {
    expect(schoolTermsSentence(f, view({ subscriptionFigure: FREE }))).toContain("ZZ Banyan School's Shalaghar subscription is free by agreement.");
    expect(schoolTermsSentence(f, view({ subscriptionFigure: null, kind: "COLLEGE", noTierChosen: true }))).toContain("ZZ Banyan School has no tier chosen, so it has no Shalaghar price yet.");
  });

  it("no sentence of a school's terms names premium, its price or why it is not billed, premium on or off, terms set or not, at a college with no tier too (decision 0012, point 27)", () => {
    const states: Partial<SchoolTerms>[] = [{}, PREMIUM_ON, { premiumStudents: true, premiumTeachers: true }, { termsSet: false, termsSetAt: null, premiumStudents: true }, { ...PREMIUM_ON, kind: "COLLEGE", noTierChosen: true, subscriptionFigure: null, bill: null }];
    for (const over of states) {
      const label = JSON.stringify(over);
      expect(schoolTermsSentence(f, view(over)), label).not.toMatch(/premium/i);
      expect(termsChangeSentence(f, { after: view(over), changed: true, noteOnly: false, told: 0, preview: true }), label).not.toMatch(/premium/i);
      for (const on of [true, false]) expect(switchSentence(f, { role: "students", on, before: view(), after: view(over), told: 0 }), `${label}, on ${on}`).not.toMatch(/bill|₹|GST/i);
    }
  });

  it("terms not set: what it pays from before, no figure of ours and no GST line (rule 19)", () => {
    const notSet = view({ termsSet: false, termsSetAt: null });
    expect(schoolTermsSentence(f, notSet, 300_000)).toBe("ZZ Banyan School's terms are not set: it pays what was agreed before, ₹3,000 a month. Free until 21 May 2027, then it renews every year from that day.");
    expect(schoolTermsSentence(f, notSet)).toContain("is told of no price of ours");
    expect(schoolTermsSentence(f, notSet)).not.toContain("GST");
  });

  it("the year: free, paid, renewal passed, invoiced, no record, suspended from before", () => {
    expect(datesSentence(f, { state: "PAID", stateDay: "2027-05-21", renewsOn: "2027-05-21" })).toBe("Paid to 21 May 2027, when it renews.");
    expect(datesSentence(f, { state: "DUE_SINCE", stateDay: "2026-11-01", renewsOn: "2026-11-01" })).toBe("Its renewal on 1 Nov 2026 has passed with no payment recorded.");
    // C1c: Due with its day still ahead is owed from it, true of an early invoice and of a start still ahead alike.
    expect(datesSentence(f, { state: "INVOICED_UNPAID", stateDay: "2027-05-21", renewsOn: "2027-05-21" })).toBe("Owed from 21 May 2027.");
    expect(stateLabel(f, { state: "INVOICED_UNPAID", stateDay: "2027-05-21" })).toBe("Owed from 21 May 2027");
    expect(datesSentence(f, { state: "NO_RECORD", stateDay: null, renewsOn: null })).toBe("No renewal is on record.");
    // Until phase 13 a suspended school reads plain "Suspended" (the coordinator): "from before" is true only once a pause exists.
    expect(datesSentence(f, { state: "SUSPENDED_OPEN", stateDay: null, renewsOn: null })).toBe("Suspended.");
  });
});

describe("the switch's toast (§2.1)", () => {
  it("on: the switch and who is told, at one and at more, and nothing of a bill, whatever the terms or the other role (decision 0012, point 27)", () => {
    expect(switchSentence(f, { role: "students", on: true, before: view(), after: view(PREMIUM_ON), told: 0 })).toBe("ZZ Banyan School gets premium for students now.");
    expect(switchSentence(f, { role: "students", on: true, before: view(), after: view({ ...PREMIUM_ON, termsSet: false, termsSetAt: null }), told: 2 })).toBe("ZZ Banyan School gets premium for students now. 2 people at the school are told.");
    expect(switchSentence(f, { role: "teachers", on: true, before: view(), after: view({ premiumTeachers: true }), told: 1 })).toBe("ZZ Banyan School gets premium for teachers now. 1 person at the school is told.");
    expect(switchSentence(f, { role: "students", on: true, before: view({ premiumTeachers: true }), after: view({ ...PREMIUM_ON, premiumTeachers: true }), told: 0 })).toBe("ZZ Banyan School gets premium for students now.");
    expect(switchSentence(f, { role: "students", on: true, before: view(), after: view({ ...PREMIUM_ON, subscriptionFigure: FREE }), told: 0 })).toBe("ZZ Banyan School gets premium for students now.");
  });

  it("off: the switch and who is told, and nothing of a bill, whether the other role stays on or not", () => {
    expect(switchSentence(f, { role: "students", on: false, before: view({ ...PREMIUM_ON, premiumTeachers: true }), after: view({ premiumTeachers: true }), told: 0 })).toBe("ZZ Banyan School no longer has premium for students.");
    expect(switchSentence(f, { role: "students", on: false, before: view(PREMIUM_ON), after: view(), told: 0 })).toBe("ZZ Banyan School no longer has premium for students.");
    expect(switchSentence(f, { role: "teachers", on: false, before: view({ premiumTeachers: true }), after: view(), told: 2 })).toBe("ZZ Banyan School no longer has premium for teachers. 2 people at the school are told.");
  });

  it("C7b point 2 (E2): at a college with no tier chosen and its plan asked for, switching premium off says nothing of a bill, in either tense; the opening line and who is told as before", () => {
    const college: Partial<SchoolTerms> = { kind: "COLLEGE", planCode: null, noTierChosen: true, subscriptionFigure: null, bill: null };
    const before = view({ ...PREMIUM_ON, ...college });
    const after = view(college);
    expect(switchSentence(f, { role: "students", on: false, before, after, told: 2 })).toBe("ZZ Banyan School no longer has premium for students. 2 people at the school are told.");
    expect(switchSentence(f, { role: "students", on: false, before, after, told: 2, preview: true })).toBe("ZZ Banyan School will no longer have premium for students. 2 people at the school will be told.");
    expect(switchSentence(f, { role: "students", on: false, before, after, told: 2, ask: true })).toBe("ZZ Banyan School will no longer have premium for students. 2 people at the school will be told.");
    // The other role still on before and after: no "stays on its bill" line either (the read of part 6, S1).
    const bothBefore = view({ ...college, premiumStudents: true, premiumTeachers: true });
    const teachersAfter = view({ ...college, premiumTeachers: true });
    expect(switchSentence(f, { role: "students", on: false, before: bothBefore, after: teachersAfter, told: 2 })).toBe("ZZ Banyan School no longer has premium for students. 2 people at the school are told.");
    expect(switchSentence(f, { role: "students", on: false, before: bothBefore, after: teachersAfter, told: 2, preview: true })).toBe("ZZ Banyan School will no longer have premium for students. 2 people at the school will be told.");
    // Every other school alike: no bill carries premium, so none says it no longer does (decision 0012, point 27).
    expect(switchSentence(f, { role: "students", on: false, before: view(PREMIUM_ON), after: view(), told: 0 })).toBe("ZZ Banyan School no longer has premium for students.");
  });

  it("a note alone, previewed, will be saved; saved, is", () => {
    expect(termsChangeSentence(f, { after: view(), changed: true, noteOnly: true, told: 0, preview: true })).toBe("Your note will be saved. Only you see it.");
    expect(termsChangeSentence(f, { after: view(), changed: true, noteOnly: true, told: 0, preview: false })).toBe("Your note is saved. Only you see it.");
  });
});

/** Our offer before a change, as readOffer gives it: ₹100 and ₹50, no discounts. */
const OFFER_BEFORE = { subscriptionPricePaise: 10_000, subscriptionDiscountBps: 0, premiumPricePaise: 5_000, premiumDiscountBps: 0 };

describe("our offer's change (rule 9)", () => {
  it("followers and own discounts move by name; own prices and terms not set do not; the year's difference; who is told; nothing charged", () => {
    const change: OfferChange = {
      preview: true,
      offer: { subscription: { pricePaise: 12_000, discountBps: 0 }, premium: { pricePaise: 5_000, discountBps: 0 }, freeMonths: 6, studentsByDefault: true, teachersByDefault: false, updatedAt: null, starting: false },
      moves: [
        ...Array.from({ length: 27 }, (_, i) => ({ schoolId: `f${i}`, name: `F${i}`, part: "SUBSCRIPTION" as const, beforePaise: 10_000, afterPaise: 12_000, source: "OURS" as const })),
        { schoolId: "b", name: "ZZ Banyan", part: "SUBSCRIPTION", beforePaise: 8_000, afterPaise: 9_600, source: "OWN_DISCOUNT" },
        { schoolId: "c", name: "ZZ Cedar", part: "SUBSCRIPTION", beforePaise: 9_000, afterPaise: 10_800, source: "OWN_DISCOUNT" },
      ],
      unchanged: { ownPrice: 1, notSet: 3 },
      yearDeltaPaise: 21_000_000,
      told: 29,
    };
    expect(offerChangeSentence(f, change, { ...OFFER_BEFORE, freeMonths: 6, studentsByDefault: true, teachersByDefault: false })).toBe(
      "Shalaghar subscription, our price: ₹100 → ₹120 a student a year. Shalaghar subscription: 27 schools that follow it will pay ₹120 (was ₹100). Shalaghar subscription: 2 schools with their own discount move too: ZZ Banyan ₹96 (was ₹80), ZZ Cedar ₹108 (was ₹90). Not moving: on their own price, 1; with no terms set, 3. About ₹2,10,000 a year more at last count. 29 people at these schools will be told. Nothing is charged.",
    );
  });

  it("at one; no move at all; the free months and the onboarding ticks", () => {
    const one: OfferChange = {
      preview: true,
      offer: { subscription: { pricePaise: 10_000, discountBps: 0 }, premium: { pricePaise: 5_000, discountBps: 0 }, freeMonths: 3, studentsByDefault: false, teachersByDefault: false, updatedAt: null, starting: false },
      moves: [],
      unchanged: { ownPrice: 0, notSet: 0 },
      yearDeltaPaise: 0,
      told: 0,
    };
    expect(offerChangeSentence(f, one, { ...OFFER_BEFORE, freeMonths: 6, studentsByDefault: true, teachersByDefault: false })).toBe(
      "No school's figure moves. Free months for a new school: 3 (was 6). Onboarding starts with premium unticked. Nothing is charged.",
    );
    const single: OfferChange = { ...one, offer: { ...one.offer, premium: { pricePaise: 6_000, discountBps: 0 }, freeMonths: 6, studentsByDefault: true }, moves: [{ schoolId: "f", name: "F", part: "PREMIUM", beforePaise: 5_000, afterPaise: 6_000, source: "OURS" }], yearDeltaPaise: -100, told: 1 };
    expect(offerChangeSentence(f, single, { ...OFFER_BEFORE, freeMonths: 6, studentsByDefault: true, teachersByDefault: false })).toBe(
      "Premium add-on, our price: ₹50 → ₹60 more a student a year. Premium add-on: 1 school that follows it will pay ₹60 more a student a year (was ₹50). About ₹1 a year less at last count. 1 person at these schools will be told. Nothing is charged.",
    );
  });
});

describe("record payment's preview (§2.3; C2)", () => {
  const answer: PaymentAnswer = { preview: true, renewalBefore: "2027-05-21", renewalAfter: "2028-05-21", statusAfter: "ACTIVE", billPaise: 3_296_000, differencePaise: 0 };
  it("where the twelve months run from: the renewal on record, or today, or the day paid, when none is on record", () => {
    expect(paymentSentence(f, { answer, view: view(PREMIUM_ON), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 3_296_000 })).toBe(
      "Renewal moves from 21 May 2027 to 21 May 2028: the twelve months run from the renewal on record. Status becomes Paid.",
    );
    const none = { ...answer, renewalBefore: null, renewalAfter: "2027-11-21" };
    expect(paymentSentence(f, { answer: none, view: view(PREMIUM_ON), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 3_296_000 })).toContain("the twelve months run from today, since no renewal is on record.");
    expect(paymentSentence(f, { answer: { ...none, renewalAfter: "2027-11-01" }, view: view(PREMIUM_ON), paidOn: "2026-11-01", today: "2026-11-21", amountPaise: 3_296_000 })).toContain(
      "the twelve months run from the day it was paid, 1 Nov 2026, since no renewal is on record.",
    );
  });

  it("a renewal on record with no status on record: the year runs from the day paid, as the library reckons it (rule 5)", () => {
    const none = { ...answer, renewalBefore: "2027-05-21", renewalAfter: "2027-11-21" };
    expect(paymentSentence(f, { answer: none, view: view({ status: null }), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 3_296_000 })).toContain("the twelve months run from today, since no renewal is on record.");
  });

  it("an amount unlike the bill is named by line, more or less, the subscription its one line at a school whose premium is on (decision 0012, point 27); no bill is said so", () => {
    expect(paymentSentence(f, { answer: { ...answer, differencePaise: -1_000_000 }, view: view(PREMIUM_ON), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 2_296_000 })).toBe(
      "Renewal moves from 21 May 2027 to 21 May 2028: the twelve months run from the renewal on record. Status becomes Paid. The bill at today's prices, last count, before GST: Shalaghar subscription ₹32,960 for 412 students, ₹32,960 in all. The amount is ₹10,000 less than the bill before GST.",
    );
    expect(paymentSentence(f, { answer: { ...answer, billPaise: null, differencePaise: null }, view: view(), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 1 })).toContain("There is no bill to compare it with");
  });
});

describe("a bulk change (§2.1)", () => {
  it("Put on our prices: each school's terms before; those already so; who is told", () => {
    const before = new Map([
      ["b", { subscription: OWN20_SUB, termsSet: true }],
      ["k", { subscription: OURS_SUB, termsSet: false }],
    ]);
    expect(bulkSentence(f, { action: "OUR_PRICES", answer: { preview: true, changed: [{ schoolId: "b", name: "ZZ Banyan" }, { schoolId: "k", name: "ZZ Kestrel" }], unchanged: 1, told: 4 }, before })).toBe(
      "2 schools will follow our prices for both parts, their terms set: ZZ Banyan, from ₹80 · own 20 % off ₹100; ZZ Kestrel, whose terms are not set. 1 school is already so and is left as it is. 4 people at these schools will be told.",
    );
  });

  it("teachers' premium where it does not apply is left, said so; Put on our prices names each partner's month it touches (C4a point 9 (iii))", () => {
    expect(bulkSentence(f, { action: "TEACHERS_ON", answer: { preview: true, changed: [], unchanged: 2, told: 0 }, before: new Map() })).toContain(
      "2 schools are left as they are: they have premium for teachers already, or they are colleges, whose teachers hold no plan.",
    );
    const partners = [{ school: "ZZ Kestrel", partner: "ZZ Partner", today: { monthPaise: 300_000, earns: true, renewalReached: false, unpriced: false, freeByAgreement: false, notStarted: false, startsDay: null }, once: { monthPaise: null, earns: false, renewalReached: false, unpriced: false, freeByAgreement: false, notStarted: false, startsDay: null } }];
    expect(bulkSentence(f, { action: "OUR_PRICES", answer: { preview: true, changed: [{ schoolId: "k", name: "ZZ Kestrel" }], unchanged: 0, told: 0 }, before: new Map(), partners })).toContain(
      "At ZZ Kestrel: ZZ Partner's share is reckoned today on ₹3,000 a month from this school. Once these terms are set: on nothing until the school is paid up to date.",
    );
  });

  it("a switch over several schools, done; nothing to change", () => {
    expect(bulkSentence(f, { action: "STUDENTS_ON", answer: { preview: false, changed: [{ schoolId: "b", name: "ZZ Banyan" }], unchanged: 0, told: 0 }, before: new Map() })).toBe("1 school has premium for students now: ZZ Banyan.");
    expect(bulkSentence(f, { action: "TEACHERS_OFF", answer: { preview: true, changed: [], unchanged: 3, told: 0 }, before: new Map() })).toBe(
      "No school changes: every one chosen is already so. 3 schools are already so and are left as they are.",
    );
  });
});

describe("the partner's month in the terms sheet (C2b)", () => {
  const reading = (over: Partial<{ monthPaise: number | null; earns: boolean; renewalReached: boolean; unpriced: boolean; freeByAgreement: boolean; notStarted: boolean; startsDay: string | null }>) => ({
    monthPaise: null,
    earns: false,
    renewalReached: false,
    unpriced: false,
    freeByAgreement: false,
    notStarted: false,
    startsDay: null,
    ...over,
  });
  it("what the partner is reckoned on today and once these terms are set, nothing until paid up to date where so", () => {
    expect(partnerSentence(f, { partner: "ZZ Partner", today: reading({ monthPaise: 300_000, earns: true }), once: reading({ monthPaise: 274_667 }) })).toBe(
      "ZZ Partner's share is reckoned today on ₹3,000 a month from this school. Once these terms are set: on nothing until the school is paid up to date.",
    );
    expect(partnerSentence(f, { partner: "ZZ Partner", today: reading({ unpriced: true }), once: reading({ monthPaise: 274_667, earns: true }) })).toBe(
      "ZZ Partner's share is reckoned today on nothing from this school. Once these terms are set: on ₹2,746.67 a month.",
    );
  });
  it("a school paid up whose paid year has not started: on nothing until it starts, on its day (the share covers only the year paid for)", () => {
    expect(partnerSentence(f, { partner: "ZZ Partner", today: reading({ monthPaise: 300_000, earns: true }), once: reading({ monthPaise: 274_667, notStarted: true, startsDay: "2027-05-21" }) })).toBe(
      "ZZ Partner's share is reckoned today on ₹3,000 a month from this school. Once these terms are set: on nothing until its paid year starts on 21 May 2027.",
    );
  });
  it("with no figure as well, the line for no price still comes first (a guard)", () => {
    expect(partnerSentence(f, { partner: "ZZ Partner", today: reading({ monthPaise: 300_000, earns: true }), once: reading({ unpriced: true, notStarted: true, startsDay: "2027-05-21" }) })).toBe(
      "ZZ Partner's share is reckoned today on ₹3,000 a month from this school. Once these terms are set: on nothing until the school has a price and a count of students.",
    );
  });
});

describe("Hindi and Marathi", () => {
  it("every subs key is in all three languages, Hindi ending with the danda where English ends a sentence, Marathi with a full stop, and Marathi saying शाळा", () => {
    const keys = Object.keys((en as unknown as { subs: Record<string, string> }).subs);
    expect(keys.length).toBeGreaterThan(50);
    const h = (hi as unknown as { subs: Record<string, string> }).subs;
    const m = (mr as unknown as { subs: Record<string, string> }).subs;
    for (const key of keys) {
      expect(h[key], `hi ${key}`).toBeTruthy();
      expect(m[key], `mr ${key}`).toBeTruthy();
      const english = (en as unknown as { subs: Record<string, string> }).subs[key]!;
      if (english.endsWith(".")) {
        expect(h[key]!.endsWith("।"), `hi ${key}`).toBe(true);
        expect(m[key]!.endsWith("."), `mr ${key}`).toBe(true);
      }
      expect(m[key]!.includes("स्कूल"), `mr ${key}`).toBe(false);
    }
  });

  it("a sentence worded in Hindi and Marathi leaves no key and no placeholder unfilled", () => {
    for (const locale of ["hi", "mr"] as const) {
      const g = fmtFor(locale);
      const all = [
        schoolTermsSentence(g, view(PREMIUM_ON)),
        switchSentence(g, { role: "students", on: true, before: view(), after: view(PREMIUM_ON), told: 3 }),
        paymentSentence(g, { answer: { preview: true, renewalBefore: "2027-05-21", renewalAfter: "2028-05-21", statusAfter: "ACTIVE", billPaise: 3_296_000, differencePaise: 100 }, view: view(PREMIUM_ON), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 1 }),
        bulkSentence(g, { action: "OUR_PRICES", answer: { preview: true, changed: [{ schoolId: "b", name: "ZZ Banyan" }], unchanged: 0, told: 2 }, before: new Map([["b", { subscription: OWN20_SUB, termsSet: true }]]) }),
      ];
      for (const s of all) {
        expect(s, `${locale}: ${s}`).not.toMatch(/subs\.|\{[a-z]+\}/i);
      }
    }
  });
});

describe("the review of phase 5 and C5 (22 November 2026)", () => {
  const BASE: OfferChange = {
    preview: true,
    offer: { subscription: { pricePaise: 10_000, discountBps: 0 }, premium: { pricePaise: 6_000, discountBps: 0 }, freeMonths: 6, studentsByDefault: true, teachersByDefault: false, updatedAt: null, starting: false },
    moves: [],
    unchanged: { ownPrice: 0, notSet: 0 },
    yearDeltaPaise: 0,
    told: 0,
  };
  const BEFORE = { subscriptionPricePaise: 10_000, subscriptionDiscountBps: 0, premiumPricePaise: 5_000, premiumDiscountBps: 0, freeMonths: 6, studentsByDefault: true, teachersByDefault: false };

  it("A1, as decision 0012 (point 27) leaves it: our premium price moved moves no school's figure, and a count of schools where premium is not billed, sent by an older server, is not read", () => {
    const sentence = offerChangeSentence(f, { ...BASE, premiumNotBilled: 29 } as OfferChange, BEFORE);
    expect(sentence).toContain("No school's figure moves.");
    expect(sentence).not.toContain("not billed");
  });

  it("C5 point 9 (B1): a box ticked while its plan is not asked for starts ticked once it is, unticked until then", () => {
    const ticked = { ...BASE, offer: { ...BASE.offer, premium: { pricePaise: 5_000, discountBps: 0 }, studentsByDefault: true, teachersByDefault: true } };
    const before = { ...BEFORE, studentsByDefault: false, teachersByDefault: false };
    expect(offerChangeSentence(f, ticked, before)).toContain("Onboarding will start with premium ticked for students once the Student plan is asked for; until then it starts unticked.");
    expect(offerChangeSentence(f, ticked, before, new Set(["STUDENT"]))).toContain("Onboarding starts with premium ticked for students.");
    expect(offerChangeSentence(f, ticked, before, new Set(["STUDENT"]))).toContain("once the Teacher plan is asked for");
  });

  it("A4: a running status with no renewal on record names none, with no hole", () => {
    expect(datesSentence(f, { state: "FREE", stateDay: null, renewsOn: null })).toBe("Free, with no renewal on record.");
    expect(datesSentence(f, { state: "PAID", stateDay: null, renewsOn: null })).toBe("Paid, with no renewal on record.");
    expect(datesSentence(f, { state: "INVOICED_UNPAID", stateDay: null, renewsOn: null })).toBe("Owed, with no renewal on record.");
    expect(stateLabel(f, { state: "INVOICED_UNPAID", stateDay: null })).toBe("Owed");
  });

  it("A6: a payment whose moved renewal has still passed does not say Paid alone", () => {
    const passed: PaymentAnswer = { preview: true, renewalBefore: "2024-05-21", renewalAfter: "2025-05-21", statusAfter: "ACTIVE", billPaise: null, differencePaise: null };
    expect(paymentSentence(f, { answer: passed, view: view(), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 1 })).toContain("has passed already, so it reads Renewal passed.");
  });

  it("A8, B10, as decision 0012 (point 27) leaves them: the switch on at a school whose subscription is free by agreement names no subscription and never ₹0", () => {
    const sentence = switchSentence(f, { role: "students", on: true, before: view(), after: view({ ...PREMIUM_ON, subscriptionFigure: FREE }), told: 0 });
    expect(sentence).toBe("ZZ Banyan School gets premium for students now.");
    expect(sentence).not.toContain("₹0");
  });

  it("A10: the off sheet's preview and its told are the future; the switch on's toast is its act", () => {
    expect(switchSentence(f, { role: "students", on: false, before: view(PREMIUM_ON), after: view(), told: 2, preview: true })).toBe("ZZ Banyan School will no longer have premium for students. 2 people at the school will be told.");
    expect(termsChangeSentence(f, { after: view(), changed: true, noteOnly: false, told: 1, preview: true })).toContain("1 person at the school will be told.");
  });

  it("B7: premium for teachers over colleges alone says one thing", () => {
    const sentence = bulkSentence(f, { action: "TEACHERS_ON", answer: { preview: true, changed: [], unchanged: 2, told: 0 }, before: new Map() });
    expect(sentence).not.toContain("No school changes");
    expect(sentence).toContain("they are colleges, whose teachers hold no plan.");
  });

  it("A9, C5 point 5: not counted names a count with no renewal as that, and the test schools", () => {
    const line = notCountedLine(f, { notCounted: { notSet: 0, noTier: 0, noCount: 0, notRunning: 0, noRenewal: 1, test: 2 } });
    expect(line).toBe("Not counted: no renewal on record, 1; test schools, 2.");
  });

  it("C5 point 6: two lines at most, the plans' line true while features are off; the card's features line only with premium on", () => {
    const both = premiumInfoLines(f, { notAsked: ["STUDENT", "TEACHER"], offForAll: ["Question bank practice", "Vidura (assistant)"] });
    expect(both).toEqual([
      "The Student and Teacher plans are not asked for, so premium makes no difference yet: their features are open to everyone wherever they are switched on.",
      "Switched off for everyone, so premium does not open them: Question bank practice, Vidura (assistant).",
    ]);
    expect(premiumInfoLines(f, { notAsked: ["STUDENT", "TEACHER"], offForAll: ["Vidura (assistant)"], college: true, premiumOn: false })).toEqual([
      "The Student plan is not asked for, so premium for students makes no difference yet: its features are open to every student wherever they are switched on.",
    ]);
    expect(premiumInfoLines(f, { notAsked: [], offForAll: [] })).toEqual([]);
  });
});

describe("phase 6: the onboarding summary (§2.5; C2; decision 0012, point 29)", () => {
  const base = { school: "ZZ School", subscription: OURS_SUB, plansOpen: { students: true, teachers: false }, startsOn: "2026-11-21", renewsOn: "2027-05-21", status: "TRIAL" as const, impliedMonths: null };

  it("the brief's summary: what it pays and how it moves, free until the renewal, who may enroll, before GST", () => {
    expect(onboardSentence(f, base)).toBe(
      "ZZ School pays ₹100 a student a year for Shalaghar, our price: it moves when you change your price. Billed from 21 May 2027; free until then. At ZZ School, students may then enroll. Figures are before GST.",
    );
  });

  it("C2: an own price is held whatever ours does; an own discount moves with ours; a college's tier; no tier", () => {
    expect(onboardSentence(f, { ...base, subscription: OWN_PRICE })).toContain("ZZ School pays ₹120 a student a year for Shalaghar, held at ₹120 whatever your price does.");
    expect(onboardSentence(f, { ...base, subscription: OWN20_SUB })).toContain("ZZ School pays ₹80 a student a year for Shalaghar, its own 20 % off ours: it moves when you change your price.");
    // Our discount may stand between the tier's price and what the college pays, so the tier is named, not called its price (the review of phase 6, 6).
    expect(onboardSentence(f, { ...base, subscription: { ...TIER, discountBps: 1_000, paysPaise: 17_900 } })).toContain("ZZ School pays ₹179 a student a year for Shalaghar, on the Affiliated college tier at our discount: it moves when you change your discount.");
    // Our discount at nothing: the full tier price, with no word of a discount (the second review's W-4).
    expect(onboardSentence(f, { ...base, subscription: TIER })).toContain("ZZ School pays ₹199 a student a year for Shalaghar, on the Affiliated college tier: it moves when you change your discount.");
    expect(onboardSentence(f, { ...base, subscription: { ...TIER, discountBps: 1_000, paysPaise: 17_900, source: "OWN_DISCOUNT" } })).toContain("ZZ School pays ₹179 a student a year for Shalaghar, on the Affiliated college tier less its own 10 %: held whatever your discount does.");
    // A college with no tier has no bill at all (C2a): nothing is said to be billed (the review of phase 6, 4).
    expect(onboardSentence(f, { ...base, subscription: null })).toBe(
      "ZZ School has no tier chosen, so it has no Shalaghar price yet. Nothing is billed; its renewal date is 21 May 2027. At ZZ School, students may then enroll.",
    );
  });

  it("who may enroll is said as ticked, in the console's own words for the switch, and nothing of premium", () => {
    const said = (plansOpen: { students: boolean; teachers: boolean }) => onboardSentence(f, { ...base, plansOpen });
    expect(said({ students: true, teachers: false })).toContain("At ZZ School, students may then enroll.");
    expect(said({ students: false, teachers: true })).toContain("At ZZ School, teachers may then enroll.");
    expect(said({ students: true, teachers: true })).toContain("At ZZ School, students and teachers may then enroll.");
    expect(said({ students: false, teachers: false })).toContain("At ZZ School, nobody may then enroll.");
    for (const plansOpen of [{ students: true, teachers: true }, { students: false, teachers: false }]) expect(said(plansOpen)).not.toMatch(/premium/i);
  });

  it("the dates: owed from its first day, owed now, a typed renewal's free months said back, and nothing billed", () => {
    expect(onboardSentence(f, { ...base, status: "DUE", renewsOn: "2026-11-21" })).toContain("Owed from its first day, 21 Nov 2026: send the invoice now.");
    expect(onboardSentence(f, { ...base, status: "DUE", startsOn: "2026-11-01", renewsOn: "2026-11-21" })).toContain("Owed now: its renewal, 21 Nov 2026, is today or earlier.");
    expect(onboardSentence(f, { ...base, impliedMonths: 8 })).toContain("Billed from 21 May 2027; free until then. Free months by the date you typed: 8.");
    const nothing = onboardSentence(f, { ...base, subscription: { ...OURS_SUB, discountBps: 10_000, paysPaise: 0, source: "OWN_DISCOUNT" }, plansOpen: { students: false, teachers: false }, status: "DUE", renewsOn: "2026-11-21" });
    expect(nothing).toBe("ZZ School's Shalaghar subscription is free by agreement. Nothing is billed; its renewal date is 21 Nov 2026. At ZZ School, nobody may then enroll.");
  });

  it("in Hindi and Marathi every piece is filled and ends as its language ends", () => {
    for (const [locale, end] of [["hi", "।"], ["mr", "."]] as const) {
      const g = fmtFor(locale);
      for (const input of [base, { ...base, subscription: OWN_PRICE, impliedMonths: 8 }, { ...base, subscription: TIER, plansOpen: { students: true, teachers: true } }, { ...base, plansOpen: { students: false, teachers: true } }, { ...base, status: "DUE" as const, renewsOn: "2026-11-21" }, { ...base, subscription: null }, { ...base, subscription: { ...OURS_SUB, discountBps: 10_000, paysPaise: 0, source: "OWN_DISCOUNT" as const }, plansOpen: { students: false, teachers: false } }]) {
        const said = onboardSentence(g, input);
        expect(said).not.toMatch(/[{}]|subs\./);
        expect(said.endsWith(end)).toBe(true);
        // Every sentence of the passage ends as its language ends, not the last alone (the review of phase 6, 8).
        if (locale === "hi") expect(said).not.toMatch(/\.(\s|$)/);
        if (locale === "mr") expect(said).not.toContain("।");
        if (locale === "mr") expect(said).not.toContain("स्कूल");
      }
    }
    // No verb or pronoun takes the name's gender, and no postposition follows the name (the second review's B6, B8).
    expect(onboardSentence(fmtFor("hi"), base)).toContain("शालाघर के लिए ZZ School का शुल्क प्रति विद्यार्थी प्रति वर्ष ₹100 है");
    expect(onboardSentence(fmtFor("mr"), base)).toContain("ZZ School: शाळाघरसाठी प्रति विद्यार्थी वर्षाला ₹100");
    for (const input of [{ ...base, subscription: { ...TIER, discountBps: 1_000, paysPaise: 17_900, source: "OWN_DISCOUNT" as const } }, { ...base, subscription: null }, { ...base, status: "DUE" as const, startsOn: "2026-11-01", renewsOn: "2026-11-21" }]) {
      expect(onboardSentence(fmtFor("mr"), input)).not.toMatch(/तिची|तिचे|तिच्या/);
    }
    // The day in brackets where Hindi and Marathi cannot set it off with commas (the review of phase 6, 6).
    expect(onboardSentence(fmtFor("hi"), { ...base, status: "DUE", renewsOn: "2026-11-21" })).toContain("पहले दिन (21 Nov 2026) से बकाया");
    expect(onboardSentence(fmtFor("mr"), { ...base, status: "DUE", renewsOn: "2026-11-21" })).toContain("पहिल्या दिवसापासून (21 Nov 2026) थकबाकी");
  });
});

describe("C7.9: Hindi and Marathi sentences that carry a school's or a college's name", () => {
  /** The keys C7.9 names, the whole of what phases 6 and 8 are asked to change (C7a point 3). */
  const flat = (node: Record<string, unknown>, prefix = ""): [string, string][] =>
    Object.entries(node).flatMap(([key, value]) => (typeof value === "string" ? [[`${prefix}${key}`, value] as [string, string]] : flat(value as Record<string, unknown>, `${prefix}${key}.`)));
  const named = (dictionary: Record<string, unknown>) =>
    flat(dictionary).filter(([key]) => /^subs\.ob[A-Z]/.test(key) || ["root.onboardDone", "subs.sSubscription", "subs.sSubscriptionFree", "subs.sNoTier", "subs.sNotSet", "subs.sNotSetOld", "subs.howTier", "subs.howTierOwnDiscount", "subs.switchOnStudents", "subs.switchOnTeachers", "subs.switchOnStudentsWill", "subs.switchOnTeachersWill"].includes(key));

  it("Marathi: no case suffix after the name with a space, and no feminine pronoun standing for the institution", () => {
    const rows = named(mr as unknown as Record<string, unknown>);
    // Two fewer since the switch's bill lines went (decision 0012, point 27).
    expect(rows.length).toBeGreaterThanOrEqual(24);
    for (const [key, value] of rows) {
      expect(value, key).not.toMatch(/\{(school|name)\} (ची|चे|च्या|चा|ला|साठी)(?![ऀ-ॿ])/);
      expect(value, key).not.toMatch(/(^|[\s(,;:])(तिच्या|तिचा|तिची|तिचे|तिला)(?![ऀ-ॿ])/);
    }
    // The walk's own finds, by key.
    for (const key of ["subs.sNotSet", "subs.sNotSetOld"]) expect(Object.fromEntries(rows)[key], key).not.toMatch(/(^|\s)ती\s/);
    expect(Object.fromEntries(rows)["root.onboardDone"]).not.toMatch(/\{name\} जोडली/);
  });

  it("Hindi: no verb or pronoun agreeing with the name (\"वह … देता है\", \"{name} जुड़ गया\"); its postpositions after a name stay", () => {
    const rows = Object.fromEntries(named(hi as unknown as Record<string, unknown>));
    for (const key of ["subs.sNotSet", "subs.sNotSetOld"]) {
      expect(rows[key], key).not.toMatch(/(^|[\s:])वह\s/);
      expect(rows[key], key).not.toMatch(/देता है/);
    }
    expect(rows["root.onboardDone"]).not.toMatch(/\{name\} जुड़ गया/);
    expect(rows["subs.sSubscription"]).toMatch(/\{school\} का/);
  });
});

describe("the sentence under the phone's question (C7 point 7c, as C7a point 2 settles it)", () => {
  const ask = (input: Omit<Parameters<typeof switchSentence>[1], "ask">, g: Fmt = f) => switchSentence(g, { ...input, ask: true });
  const notSetStudents: Partial<SchoolTerms> = { termsSet: false, termsSetAt: null, premiumStudents: true };

  it("a switch ON opens in the future and says who will be told, and nothing of a bill, terms set or not, at a college with no tier too (decision 0012, point 27); nobody told, nothing said", () => {
    expect(ask({ role: "students", on: true, before: view(), after: view(PREMIUM_ON), told: 2 })).toBe("ZZ Banyan School will get premium for students. 2 people at the school will be told.");
    expect(ask({ role: "students", on: true, before: view(), after: view(notSetStudents), told: 1 })).toBe("ZZ Banyan School will get premium for students. 1 person at the school will be told.");
    expect(ask({ role: "students", on: true, before: view(), after: view({ ...PREMIUM_ON, kind: "COLLEGE", noTierChosen: true, subscriptionFigure: null, bill: null }), told: 0 })).toBe("ZZ Banyan School will get premium for students.");
    expect(ask({ role: "teachers", on: true, before: view(), after: view({ premiumStudents: true, premiumTeachers: true }), told: 0 })).toBe("ZZ Banyan School will get premium for teachers.");
    // The console's toast is unchanged: written when the toast goes, it says the act as done.
    expect(switchSentence(f, { role: "students", on: true, before: view(), after: view(notSetStudents), told: 2 })).toBe("ZZ Banyan School gets premium for students now. 2 people at the school are told.");
  });

  it("a switch OFF is the console's sheet's own sentence before the act, with nothing added", () => {
    const sheet = switchSentence(f, { role: "students", on: false, before: view(PREMIUM_ON), after: view(), told: 2, preview: true });
    expect(ask({ role: "students", on: false, before: view(PREMIUM_ON), after: view(), told: 2 })).toBe(sheet);
    expect(sheet).toBe("ZZ Banyan School will no longer have premium for students. 2 people at the school will be told.");
  });

  it("Hindi and Marathi: the future opening with the name standing as C7.9 has it, and nothing of a bill", () => {
    const hiAsk = ask({ role: "students", on: true, before: view(), after: view(notSetStudents), told: 2 }, fmtFor("hi"));
    expect(hiAsk.startsWith("ZZ Banyan School को विद्यार्थियों के लिए प्रीमियम मिलेगा।")).toBe(true);
    expect(hiAsk).not.toMatch(/₹|GST/);
    const mrAsk = ask({ role: "students", on: true, before: view(), after: view(notSetStudents), told: 2 }, fmtFor("mr"));
    expect(mrAsk.startsWith("ZZ Banyan School: विद्यार्थ्यांसाठी प्रीमियम मिळेल.")).toBe(true);
    expect(mrAsk).not.toMatch(/₹|GST/);
  });
});

/** Who may enroll at a school and its plan prices (decision 0012, decisions 2 and 6): ZZ Premium School, its Student plan at 50 % off ours. */
const PLANS_OPEN: SchoolPlansOpen = {
  schoolId: "s1",
  name: "ZZ Premium School",
  college: false,
  students: true,
  teachers: false,
  studentPrice: { setting: { discountBps: 5_000, monthPaise: null, yearPaise: null }, monthPaise: 5_000, yearPaise: 50_000 },
  teacherPrice: { setting: { discountBps: null, monthPaise: null, yearPaise: null }, monthPaise: 9_900, yearPaise: 99_900 },
};

describe("who may enroll, in plain words (decision 0012, decisions 2 and 6)", () => {
  it("the plan prices sheet's sentence: each plan's price there for a month and for a year before GST, then that nobody is told; at a college the Student plan alone", () => {
    expect(planPricesSentence(f, PLANS_OPEN)).toBe("The Student plan there costs ₹50 a month or ₹500 a year, before GST. The Teacher plan there costs ₹99 a month or ₹999 a year, before GST. Nobody is told.");
    expect(planPricesSentence(f, { ...PLANS_OPEN, college: true, teacherPrice: null })).toBe("The Student plan there costs ₹50 a month or ₹500 a year, before GST. Nobody is told.");
  });

  it("a bulk act's sentence: each action in its own words, for one school and for many; the schools skipped, for one and for many; nobody told where anything changes", () => {
    expect(plansOpenBulkSentence(f, { action: "STUDENTS_ON", changed: 1, skipped: 0 })).toBe("At 1 school, students may then enroll. Nobody is told.");
    expect(plansOpenBulkSentence(f, { action: "STUDENTS_OFF", changed: 3, skipped: 0 })).toBe("At 3 schools, students may then no longer enroll. Nobody is told.");
    expect(plansOpenBulkSentence(f, { action: "TEACHERS_ON", changed: 2, skipped: 1 })).toBe("At 2 schools, teachers may then enroll. 1 school is skipped: a college has no Teachers switch, or the school was removed. Nobody is told.");
    expect(plansOpenBulkSentence(f, { action: "TEACHERS_OFF", changed: 1, skipped: 2 })).toBe("At 1 school, teachers may then no longer enroll. 2 schools are skipped: a college has no Teachers switch, or the school was removed. Nobody is told.");
    expect(plansOpenBulkSentence(f, { action: "TEACHERS_ON", changed: 0, skipped: 1 })).toBe("Nothing changes: each chosen school is already so. 1 school is skipped: a college has no Teachers switch, or the school was removed.");
  });

  it("Hindi and Marathi: every sentence in the language's own words, none of them a key, each ending as the language ends it", () => {
    for (const locale of ["hi", "mr"] as const) {
      const g = fmtFor(locale);
      const end = locale === "hi" ? "।" : ".";
      const said = [planPricesSentence(g, PLANS_OPEN), ...(["STUDENTS_ON", "STUDENTS_OFF", "TEACHERS_ON", "TEACHERS_OFF"] as const).flatMap((action) => [plansOpenBulkSentence(g, { action, changed: 1, skipped: 1 }), plansOpenBulkSentence(g, { action, changed: 4, skipped: 2 })])];
      for (const sentence of said) {
        expect(sentence, sentence).not.toMatch(/\b(root|subs)\.[a-zA-Z]/);
        expect(sentence.endsWith(end), sentence).toBe(true);
        expect(sentence, sentence).not.toMatch(/[A-Za-z]{4,}/);
      }
    }
  });
});
