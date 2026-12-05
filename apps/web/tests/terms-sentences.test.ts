/**
 * The operator's sentences for the subscription console (decision 0010; the brief's §2.1 to §2.4 and rule 12, "every
 * sentence is the server's"; the coordinating session's C2, C2a, C2b, C3 and C3a of 21 November 2026). Pure: each is worded
 * from a door's answer or the terms as read, so every branch is read here in English, and every key in Hindi and Marathi.
 *
 * The brief's own examples are held word for word where it gives them: the cells "₹80 · own 20 % off ₹100" and "₹100 ·
 * ours" (§2.1), the switch's toast "ZZ Banyan School gets premium for students now. It is billed from its renewal on 21 May
 * 2027: ₹50 more a student a year + GST (about ₹20,600 at last count), on top of its ₹80 subscription." (§2.1), the premium
 * column's "₹50 if on" and C2's "Premium on, not billed: terms not set", and C2's payment preview "from the renewal on record"
 * and "from today: no renewal is on record".
 */
import { describe, expect, it } from "vitest";
import type { OfferChange, PartFigure, PaymentAnswer, SchoolPlansOpen, SchoolTerms } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { translator } from "@/lib/i18n/dictionary";
import { bulkSentence, datesSentence, notCountedLine, offerChangeSentence, onboardSentence, partCell, partnerSentence, paymentSentence, planPricesSentence, plansOpenBulkSentence, premiumCell, premiumInfoLines, schoolTermsSentence, stateLabel, switchSentence, termsChangeSentence, type Fmt } from "@/lib/terms-sentences";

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
const OURS_PREMIUM: PartFigure = { basePaise: 5_000, discountBps: 0, paysPaise: 5_000, source: "OURS", tierCode: null };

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
    premiumFigure: OURS_PREMIUM,
    premiumBilled: false,
    premiumNotBilled: null,
    premiumWaitsFor: [],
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
const ON_BILLED: Partial<SchoolTerms> = {
  premiumStudents: true,
  premiumBilled: true,
  bill: { pupils: 412, lines: [{ part: "SUBSCRIPTION", perStudentPaise: 8_000, totalPaise: 3_296_000 }, { part: "PREMIUM", perStudentPaise: 5_000, totalPaise: 2_060_000 }], totalPaise: 5_356_000 },
};

describe("the Schools tab's cells (§2.1)", () => {
  it("a part's price and how, short: ours, an own discount, an own price, a tier, free by agreement", () => {
    expect(partCell(f, OURS_SUB)).toBe("₹100 · ours");
    expect(partCell(f, OWN20_SUB)).toBe("₹80 · own 20 % off ₹100");
    expect(partCell(f, OWN_PRICE)).toBe("₹120 · own price");
    expect(partCell(f, TIER)).toBe("₹199 · tier (Affiliated college)");
    expect(partCell(f, FREE)).toBe("Free by agreement");
  });

  it("the premium column: off, its price if on; on and billed, its price; on and not billed, why, the terms first (C2, C3, C3a)", () => {
    expect(premiumCell(f, view())).toBe("₹50 if on");
    expect(premiumCell(f, view(ON_BILLED))).toBe("₹50 · ours");
    // A college whose plan is asked for and whose tier is not chosen has no bill: the tier's reason in the price's place (the
    // review of bace327b, T1); the terms not set still come first.
    expect(premiumCell(f, view({ ...ON_BILLED, kind: "COLLEGE", noTierChosen: true, subscriptionFigure: null, bill: null }))).toBe("Premium on, not billed: no tier chosen");
    expect(premiumCell(f, view({ kind: "COLLEGE", subscriptionFigure: null, bill: null, termsSet: false, premiumStudents: true, premiumNotBilled: "TERMS_NOT_SET", premiumWaitsFor: [] }))).toBe("Premium on, not billed: terms not set");
    expect(premiumCell(f, view({ premiumStudents: true, premiumNotBilled: "TERMS_NOT_SET", premiumWaitsFor: ["STUDENT"] }))).toBe("Premium on, not billed: terms not set");
    expect(premiumCell(f, view({ premiumStudents: true, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["STUDENT"] }))).toBe("Premium on, not billed: the Student plan is not asked for");
    expect(premiumCell(f, view({ premiumStudents: true, premiumTeachers: true, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["STUDENT", "TEACHER"] }))).toBe(
      "Premium on, not billed: the Student and Teacher plans are not asked for",
    );
  });
});

describe("a school's terms in sentences (§2.4)", () => {
  it("the whole school: its subscription and how, its premium, its year, and that figures are before GST", () => {
    expect(schoolTermsSentence(f, view({ ...ON_BILLED, subscriptionFigure: OWN_PRICE, subscription: { mode: "OWN_PRICE", pricePaise: 12_000 } }))).toBe(
      "ZZ Banyan School pays ₹120 a student a year for its Shalaghar subscription (its own price, fixed). Premium add-on for students: ₹50 more a student a year (ours; it moves with ours). Free until 21 May 2027, then it renews every year from that day. Figures are before GST.",
    );
  });

  it("free by agreement, no tier, premium off, premium on and not billed while the plan is not asked for", () => {
    expect(schoolTermsSentence(f, view({ subscriptionFigure: FREE }))).toContain("ZZ Banyan School's Shalaghar subscription is free by agreement.");
    expect(schoolTermsSentence(f, view({ subscriptionFigure: null, kind: "COLLEGE", noTierChosen: true }))).toContain("ZZ Banyan School has no tier chosen, so it has no Shalaghar price yet.");
    // C4a point 9 (i): the price being set always shows in a preview, and when it will be billed where it will not be yet.
    expect(schoolTermsSentence(f, view())).toContain("Premium add-on: off; if switched on, ₹50 more a student a year (ours; it moves with ours).");
    expect(schoolTermsSentence(f, view({ premiumStudents: true, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["STUDENT"] }))).toContain(
      "Premium add-on for students: ₹50 more a student a year (ours; it moves with ours), billed once the Student plan is asked for.",
    );
    expect(schoolTermsSentence(f, view({ premiumStudents: true, premiumTeachers: true, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["STUDENT", "TEACHER"] }))).toContain(
      "billed once the Student or the Teacher plan is asked for.",
    );
    expect(schoolTermsSentence(f, view({ termsSet: false, premiumStudents: true, premiumNotBilled: "TERMS_NOT_SET", premiumWaitsFor: [] }))).toContain("billed once terms are set.");
    // C7a point 2b: never one condition named as if it were enough; the sheet names every thing that stands, in order.
    expect(schoolTermsSentence(f, view({ termsSet: false, premiumStudents: true, premiumNotBilled: "TERMS_NOT_SET", premiumWaitsFor: ["STUDENT"] }))).toContain(
      "Premium add-on for students: ₹50 more a student a year (ours; it moves with ours). Not billed yet; still needed: terms set; the Student plan asked for.",
    );
    expect(schoolTermsSentence(f, view({ termsSet: false, premiumStudents: true, premiumNotBilled: "TERMS_NOT_SET", premiumWaitsFor: ["STUDENT"] }))).not.toContain("billed once");
    // At a college whose plan is asked for and whose tier is missing, the sheet no longer reads as billed.
    expect(schoolTermsSentence(f, view({ ...ON_BILLED, kind: "COLLEGE", noTierChosen: true, subscriptionFigure: null, bill: null }))).toContain(
      "Premium add-on for students: ₹50 more a student a year (ours; it moves with ours), billed once the college's tier is chosen.",
    );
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
  it("the brief's own sentence: when it is billed, the price, the amount at last count, the subscription beside it", () => {
    expect(switchSentence(f, { role: "students", on: true, before: view(), after: view(ON_BILLED), told: 0 })).toBe(
      "ZZ Banyan School gets premium for students now. It is billed from its renewal on 21 May 2027: ₹50 more a student a year + GST (about ₹20,600 at last count), on top of its ₹80 subscription.",
    );
  });

  it("not billed: the terms not set, or the plan not asked for (C3); free by agreement; who is told, at one and at more", () => {
    expect(switchSentence(f, { role: "students", on: true, before: view(), after: view({ premiumStudents: true, premiumNotBilled: "TERMS_NOT_SET", premiumWaitsFor: ["STUDENT"] }), told: 2 })).toBe(
      "ZZ Banyan School gets premium for students now. It is not billed: terms not set. 2 people at the school are told.",
    );
    expect(switchSentence(f, { role: "teachers", on: true, before: view(), after: view({ premiumTeachers: true, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["TEACHER"] }), told: 1 })).toBe(
      "ZZ Banyan School gets premium for teachers now. It is not billed: the Teacher plan is not asked for. 1 person at the school is told.",
    );
    expect(switchSentence(f, { role: "students", on: true, before: view(), after: view({ ...ON_BILLED, premiumFigure: { ...FREE } }), told: 0 })).toBe("ZZ Banyan School gets premium for students now. It is free by agreement.");
  });

  it("premium already billed through the other role: one figure, so the bill does not move (C3); no tier: its price beside the reason (C2b); off with the other role still on, named", () => {
    const teachersBilled = view({ premiumTeachers: true, premiumBilled: true });
    expect(switchSentence(f, { role: "students", on: true, before: teachersBilled, after: view({ ...ON_BILLED, premiumTeachers: true }), told: 0 })).toBe(
      "ZZ Banyan School gets premium for students now. Premium is already on its bill: one figure, whichever of its students and teachers have it.",
    );
    expect(switchSentence(f, { role: "students", on: true, before: view(), after: view({ ...ON_BILLED, subscriptionFigure: null, bill: null }), told: 0 })).toBe(
      "ZZ Banyan School gets premium for students now. It is billed once the college's tier is chosen: ₹50 more a student a year + GST.",
    );
    expect(switchSentence(f, { role: "students", on: false, before: view({ ...ON_BILLED, premiumTeachers: true }), after: teachersBilled, told: 0 })).toBe(
      "ZZ Banyan School no longer has premium for students. Premium stays on its bill for its teachers.",
    );
  });

  it("C7b point 2 (E2): at a college with no tier chosen and its plan asked for, switching premium off says nothing of a bill, in either tense; the opening line and who is told as before", () => {
    const college: Partial<SchoolTerms> = { kind: "COLLEGE", planCode: null, noTierChosen: true, subscriptionFigure: null, bill: null };
    const before = view({ ...ON_BILLED, ...college });
    const after = view(college);
    expect(switchSentence(f, { role: "students", on: false, before, after, told: 2 })).toBe("ZZ Banyan School no longer has premium for students. 2 people at the school are told.");
    expect(switchSentence(f, { role: "students", on: false, before, after, told: 2, preview: true })).toBe("ZZ Banyan School will no longer have premium for students. 2 people at the school will be told.");
    expect(switchSentence(f, { role: "students", on: false, before, after, told: 2, ask: true })).toBe("ZZ Banyan School will no longer have premium for students. 2 people at the school will be told.");
    // The other role still on and billed before and after: no "stays on its bill" line either (the read of part 6, S1).
    const bothBefore = view({ ...college, premiumStudents: true, premiumTeachers: true, premiumBilled: true });
    const teachersAfter = view({ ...college, premiumTeachers: true, premiumBilled: true });
    expect(switchSentence(f, { role: "students", on: false, before: bothBefore, after: teachersAfter, told: 2 })).toBe("ZZ Banyan School no longer has premium for students. 2 people at the school are told.");
    expect(switchSentence(f, { role: "students", on: false, before: bothBefore, after: teachersAfter, told: 2, preview: true })).toBe("ZZ Banyan School will no longer have premium for students. 2 people at the school will be told.");
    // Every other state as today: a school losing a billed premium is told its bill no longer carries it.
    expect(switchSentence(f, { role: "students", on: false, before: view(ON_BILLED), after: view(), told: 0 })).toBe("ZZ Banyan School no longer has premium for students. Its bill no longer carries premium's ₹50 a student a year.");
  });

  it("a note alone, previewed, will be saved; saved, is", () => {
    expect(termsChangeSentence(f, { after: view(), changed: true, noteOnly: true, told: 0, preview: true })).toBe("Your note will be saved. Only you see it.");
    expect(termsChangeSentence(f, { after: view(), changed: true, noteOnly: true, told: 0, preview: false })).toBe("Your note is saved. Only you see it.");
  });

  it("no count yet: the price without an amount; off: the bill loses premium's price", () => {
    expect(switchSentence(f, { role: "students", on: true, before: view(), after: view({ ...ON_BILLED, pupils: null, bill: null }), told: 0 })).toContain("on top of its ₹80 subscription; there is no count of students yet.");
    expect(switchSentence(f, { role: "students", on: false, before: view(ON_BILLED), after: view(), told: 0 })).toBe(
      "ZZ Banyan School no longer has premium for students. Its bill no longer carries premium's ₹50 a student a year.",
    );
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
      premiumNotBilled: 0,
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
      premiumNotBilled: 0,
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
  const answer: PaymentAnswer = { preview: true, renewalBefore: "2027-05-21", renewalAfter: "2028-05-21", statusAfter: "ACTIVE", billPaise: 5_356_000, differencePaise: 0 };
  it("where the twelve months run from: the renewal on record, or today, or the day paid, when none is on record", () => {
    expect(paymentSentence(f, { answer, view: view(ON_BILLED), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 5_356_000 })).toBe(
      "Renewal moves from 21 May 2027 to 21 May 2028: the twelve months run from the renewal on record. Status becomes Paid.",
    );
    const none = { ...answer, renewalBefore: null, renewalAfter: "2027-11-21" };
    expect(paymentSentence(f, { answer: none, view: view(ON_BILLED), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 5_356_000 })).toContain("the twelve months run from today, since no renewal is on record.");
    expect(paymentSentence(f, { answer: { ...none, renewalAfter: "2027-11-01" }, view: view(ON_BILLED), paidOn: "2026-11-01", today: "2026-11-21", amountPaise: 5_356_000 })).toContain(
      "the twelve months run from the day it was paid, 1 Nov 2026, since no renewal is on record.",
    );
  });

  it("a renewal on record with no status on record: the year runs from the day paid, as the library reckons it (rule 5)", () => {
    const none = { ...answer, renewalBefore: "2027-05-21", renewalAfter: "2027-11-21" };
    expect(paymentSentence(f, { answer: none, view: view({ status: null }), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 5_356_000 })).toContain("the twelve months run from today, since no renewal is on record.");
  });

  it("an amount unlike the bill is named by line, more or less; no bill is said so", () => {
    expect(paymentSentence(f, { answer: { ...answer, differencePaise: -1_000_000 }, view: view(ON_BILLED), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 4_356_000 })).toBe(
      "Renewal moves from 21 May 2027 to 21 May 2028: the twelve months run from the renewal on record. Status becomes Paid. The bill at today's prices, last count, before GST: Shalaghar subscription ₹32,960 and premium add-on ₹20,600 for 412 students, ₹53,560 in all. The amount is ₹10,000 less than the bill before GST.",
    );
    expect(paymentSentence(f, { answer: { ...answer, billPaise: null, differencePaise: null }, view: view(), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 1 })).toContain("There is no bill to compare it with");
  });
});

describe("a bulk change (§2.1)", () => {
  it("Put on our prices: each school's terms before; those already so; who is told", () => {
    const before = new Map([
      ["b", { subscription: OWN20_SUB, premium: OURS_PREMIUM, termsSet: true }],
      ["k", { subscription: OURS_SUB, premium: OURS_PREMIUM, termsSet: false }],
    ]);
    expect(bulkSentence(f, { action: "OUR_PRICES", answer: { preview: true, changed: [{ schoolId: "b", name: "ZZ Banyan" }, { schoolId: "k", name: "ZZ Kestrel" }], unchanged: 1, told: 4 }, before })).toBe(
      "2 schools will follow our prices for both parts, their terms set: ZZ Banyan, from ₹80 · own 20 % off ₹100 and premium ₹50 · ours; ZZ Kestrel, whose terms are not set. 1 school is already so and is left as it is. 4 people at these schools will be told.",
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
        schoolTermsSentence(g, view(ON_BILLED)),
        switchSentence(g, { role: "students", on: true, before: view(), after: view(ON_BILLED), told: 3 }),
        premiumCell(g, view({ premiumStudents: true, premiumNotBilled: "TERMS_NOT_SET", premiumWaitsFor: ["STUDENT"] })),
        paymentSentence(g, { answer: { preview: true, renewalBefore: "2027-05-21", renewalAfter: "2028-05-21", statusAfter: "ACTIVE", billPaise: 5_356_000, differencePaise: 100 }, view: view(ON_BILLED), paidOn: "2026-11-21", today: "2026-11-21", amountPaise: 1 }),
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
    premiumNotBilled: 0,
    yearDeltaPaise: 0,
    told: 0,
  };
  const BEFORE = { subscriptionPricePaise: 10_000, subscriptionDiscountBps: 0, premiumPricePaise: 5_000, premiumDiscountBps: 0, freeMonths: 6, studentsByDefault: true, teachersByDefault: false };

  it("A1: our premium price moved where no premium is billed says how many schools' price moves, not that no figure moves", () => {
    const sentence = offerChangeSentence(f, { ...BASE, premiumNotBilled: 29 }, BEFORE);
    expect(sentence).toContain("Premium add-on: the price moves with ours at 29 schools where it is not billed yet.");
    expect(sentence).not.toContain("No school's figure moves.");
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

  it("A8, B10: the switch on at a school whose subscription is free by agreement says so, never its ₹0 subscription", () => {
    const sentence = switchSentence(f, { role: "students", on: true, before: view(), after: view({ ...ON_BILLED, subscriptionFigure: FREE }), told: 0 });
    expect(sentence).toContain("its Shalaghar subscription is free by agreement.");
    expect(sentence).not.toContain("₹0");
  });

  it("A10: the off sheet's preview and its told are the future; the switch on's toast is its act", () => {
    expect(switchSentence(f, { role: "students", on: false, before: view(ON_BILLED), after: view(), told: 2, preview: true })).toBe(
      "ZZ Banyan School will no longer have premium for students. Its bill will no longer carry premium's ₹50 a student a year. 2 people at the school will be told.",
    );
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

describe("phase 6: the onboarding summary (§2.5; C2; C6)", () => {
  const base = { school: "ZZ School", subscription: OURS_SUB, premium: { students: true, teachers: false, figure: OURS_PREMIUM, billed: true, waitsFor: [] as string[] }, startsOn: "2026-11-21", renewsOn: "2027-05-21", status: "TRIAL" as const, impliedMonths: null };

  it("the brief's summary: what it pays and how it moves, premium's price where it is billed, free until the renewal, before GST", () => {
    expect(onboardSentence(f, base)).toBe(
      "ZZ School pays ₹100 a student a year for Shalaghar, our price: it moves when you change your price. Billed from 21 May 2027; free until then. Premium add-on for students: ₹50 more a student a year (ours; it moves with ours). Figures are before GST.",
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
    // A college with no tier has no bill at all, premium or not (C2a): nothing is said to be billed (the review of phase 6, 4).
    expect(onboardSentence(f, { ...base, subscription: null })).toBe(
      // C7a point 2b, in the one function: with no tier there is no bill, so premium is said with what still stands, never as billed.
      "ZZ School has no tier chosen, so it has no Shalaghar price yet. Nothing is billed; its renewal date is 21 May 2027. Premium add-on for students: ₹50 more a student a year (ours; it moves with ours), billed once the college's tier is chosen. Figures are before GST.",
    );
    expect(onboardSentence(f, { ...base, premium: { ...base.premium, figure: { ...OURS_PREMIUM, basePaise: 6_000, paysPaise: 6_000, source: "OWN_PRICE" } } })).toContain("Premium add-on for students: ₹60 more a student a year (its own price, fixed).");
  });

  it("C6: a ticked premium names the price chosen, in the sheet's own sentence, billed once its plan is asked for; none ticked names no premium price", () => {
    // The operator sets that price in this very step, so the server's sentence confirms it (C6, replacing C3 point 3).
    expect(onboardSentence(f, { ...base, premium: { ...base.premium, billed: false, waitsFor: ["STUDENT"] } })).toContain("Premium add-on for students: ₹50 more a student a year (ours; it moves with ours), billed once the Student plan is asked for.");
    expect(onboardSentence(f, { ...base, premium: { ...base.premium, students: false, teachers: true, billed: false, waitsFor: ["TEACHER"] } })).toContain("Premium add-on for teachers: ₹50 more a student a year (ours; it moves with ours), billed once the Teacher plan is asked for.");
    expect(onboardSentence(f, { ...base, premium: { ...base.premium, teachers: true, billed: false, waitsFor: ["STUDENT", "TEACHER"] } })).toContain("Premium add-on for students and teachers: ₹50 more a student a year (ours; it moves with ours), billed once the Student or the Teacher plan is asked for.");
    const off = onboardSentence(f, { ...base, premium: { ...base.premium, students: false } });
    expect(off).toContain("Premium add-on: off.");
    expect(off).not.toContain("₹50");
    // C7.4: premium's own price or discount chosen with no box ticked is saved, so the sheet's off sentence names it.
    expect(onboardSentence(f, { ...base, premium: { ...base.premium, students: false, figure: { ...OURS_PREMIUM, basePaise: 7_500, paysPaise: 7_500, source: "OWN_PRICE" } } })).toContain("Premium add-on: off; if switched on, ₹75 more a student a year (its own price, fixed).");
  });

  it("the dates: owed from its first day, owed now, a typed renewal's free months said back, and nothing billed", () => {
    expect(onboardSentence(f, { ...base, status: "DUE", renewsOn: "2026-11-21" })).toContain("Owed from its first day, 21 Nov 2026: send the invoice now.");
    expect(onboardSentence(f, { ...base, status: "DUE", startsOn: "2026-11-01", renewsOn: "2026-11-21" })).toContain("Owed now: its renewal, 21 Nov 2026, is today or earlier.");
    expect(onboardSentence(f, { ...base, impliedMonths: 8 })).toContain("Billed from 21 May 2027; free until then. Free months by the date you typed: 8.");
    const nothing = onboardSentence(f, { ...base, subscription: { ...OURS_SUB, discountBps: 10_000, paysPaise: 0, source: "OWN_DISCOUNT" }, premium: { ...base.premium, students: false }, status: "DUE", renewsOn: "2026-11-21" });
    expect(nothing).toBe("ZZ School's Shalaghar subscription is free by agreement. Nothing is billed; its renewal date is 21 Nov 2026. Premium add-on: off.");
  });

  it("in Hindi and Marathi every piece is filled and ends as its language ends", () => {
    for (const [locale, end] of [["hi", "।"], ["mr", "."]] as const) {
      const g = fmtFor(locale);
      for (const input of [base, { ...base, subscription: OWN_PRICE, impliedMonths: 8 }, { ...base, subscription: TIER, premium: { ...base.premium, billed: false, waitsFor: ["STUDENT"] } }, { ...base, status: "DUE" as const, renewsOn: "2026-11-21" }, { ...base, subscription: null }, { ...base, subscription: { ...OURS_SUB, discountBps: 10_000, paysPaise: 0, source: "OWN_DISCOUNT" as const }, premium: { ...base.premium, students: false } }]) {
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
    flat(dictionary).filter(([key]) => /^subs\.ob[A-Z]/.test(key) || ["root.onboardDone", "subs.sSubscription", "subs.sSubscriptionFree", "subs.sNoTier", "subs.sNotSet", "subs.sNotSetOld", "subs.howTier", "subs.howTierOwnDiscount", "subs.switchOnStudents", "subs.switchOnTeachers", "subs.switchOnStudentsWill", "subs.switchOnTeachersWill", "subs.switchOffBill", "subs.switchOffBillWill"].includes(key));

  it("Marathi: no case suffix after the name with a space, and no feminine pronoun standing for the institution", () => {
    const rows = named(mr as unknown as Record<string, unknown>);
    expect(rows.length).toBeGreaterThanOrEqual(25);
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
  const notSetStudents = { termsSet: false, termsSetAt: null, premiumStudents: true, premiumNotBilled: "TERMS_NOT_SET" as const };

  it("a switch ON opens in the future and says who will be told; billed, the billed line as the console says it; nobody told, nothing said", () => {
    expect(ask({ role: "students", on: true, before: view(), after: view(ON_BILLED), told: 2 })).toBe(
      "ZZ Banyan School will get premium for students. It is billed from its renewal on 21 May 2027: ₹50 more a student a year + GST (about ₹20,600 at last count), on top of its ₹80 subscription. 2 people at the school will be told.",
    );
    expect(ask({ role: "students", on: true, before: view(), after: view(ON_BILLED), told: 0 })).not.toMatch(/told/);
    // The console's toast is unchanged: written when the toast goes, it says the act as done.
    expect(switchSentence(f, { role: "students", on: true, before: view(), after: view({ ...notSetStudents, premiumWaitsFor: ["STUDENT"] }), told: 2 })).toBe(
      "ZZ Banyan School gets premium for students now. It is not billed: terms not set. 2 people at the school are told.",
    );
  });

  it("one thing standing: the price being set, as the premium sheet names it, with that one thing, then that figures are before GST", () => {
    expect(ask({ role: "students", on: true, before: view(), after: view({ premiumStudents: true, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["STUDENT"] }), told: 1 })).toBe(
      "ZZ Banyan School will get premium for students. Premium add-on for students: ₹50 more a student a year (ours; it moves with ours), billed once the Student plan is asked for. Figures are before GST. 1 person at the school will be told.",
    );
    expect(ask({ role: "students", on: true, before: view(), after: view({ ...notSetStudents, premiumWaitsFor: [] }), told: 0 })).toBe(
      "ZZ Banyan School will get premium for students. Premium add-on for students: ₹50 more a student a year (ours; it moves with ours), billed once terms are set. Figures are before GST.",
    );
    // At a college whose plan is asked for and whose tier alone is missing, the sentence that exists, which says "+ GST".
    expect(ask({ role: "students", on: true, before: view(), after: view({ ...ON_BILLED, kind: "COLLEGE", noTierChosen: true, subscriptionFigure: null, bill: null }), told: 0 })).toBe(
      "ZZ Banyan School will get premium for students. It is billed once the college's tier is chosen: ₹50 more a student a year + GST.",
    );
  });

  it("never one condition named as if it were enough: where more than one stands, every one, in order (terms, tier, plan)", () => {
    expect(ask({ role: "students", on: true, before: view(), after: view({ ...notSetStudents, premiumWaitsFor: ["STUDENT"] }), told: 0 })).toBe(
      "ZZ Banyan School will get premium for students. Premium add-on for students: ₹50 more a student a year (ours; it moves with ours). Not billed yet; still needed: terms set; the Student plan asked for. Figures are before GST.",
    );
    expect(ask({ role: "students", on: true, before: view(), after: view({ kind: "COLLEGE", noTierChosen: true, subscriptionFigure: null, bill: null, premiumStudents: true, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["STUDENT"] }), told: 0 })).toBe(
      "ZZ Banyan School will get premium for students. Premium add-on for students: ₹50 more a student a year (ours; it moves with ours). Not billed yet; still needed: the college's tier chosen; the Student plan asked for. Figures are before GST.",
    );
    expect(ask({ role: "students", on: true, before: view(), after: view({ ...notSetStudents, kind: "COLLEGE", planCode: null, subscriptionFigure: null, bill: null, premiumWaitsFor: ["STUDENT"] }), told: 0 })).toContain(
      "Not billed yet; still needed: terms set; the college's tier chosen; the Student plan asked for.",
    );
    expect(ask({ role: "teachers", on: true, before: view(), after: view({ premiumStudents: true, premiumTeachers: true, premiumNotBilled: "PLAN_NOT_ASKED", premiumWaitsFor: ["STUDENT", "TEACHER"] }), told: 0 })).toContain(
      "Premium add-on for students and teachers: ₹50 more a student a year (ours; it moves with ours), billed once the Student or the Teacher plan is asked for. Figures are before GST.",
    );
  });

  it("premium free by agreement is said as now, whatever else is missing, and with no GST line", () => {
    expect(ask({ role: "students", on: true, before: view(), after: view({ ...notSetStudents, premiumWaitsFor: ["STUDENT"], premiumFigure: { ...FREE } }), told: 0 })).toBe(
      "ZZ Banyan School will get premium for students. Premium add-on for students: free by agreement.",
    );
  });

  it("a switch OFF is the console's sheet's own sentence before the act, with nothing added", () => {
    const sheet = switchSentence(f, { role: "students", on: false, before: view(ON_BILLED), after: view(), told: 2, preview: true });
    expect(ask({ role: "students", on: false, before: view(ON_BILLED), after: view(), told: 2 })).toBe(sheet);
    expect(sheet).toBe("ZZ Banyan School will no longer have premium for students. Its bill will no longer carry premium's ₹50 a student a year. 2 people at the school will be told.");
  });

  it("Hindi and Marathi: the future opening with the name standing as C7.9 has it; the list after a colon", () => {
    const hiAsk = ask({ role: "students", on: true, before: view(), after: view({ ...notSetStudents, premiumWaitsFor: ["STUDENT"] }), told: 2 }, fmtFor("hi"));
    expect(hiAsk.startsWith("ZZ Banyan School को विद्यार्थियों के लिए प्रीमियम मिलेगा।")).toBe(true);
    expect(hiAsk).toContain("अभी बाकी: शर्तें तय होना; छात्र योजना का माँगा जाना।");
    const mrAsk = ask({ role: "students", on: true, before: view(), after: view({ ...notSetStudents, premiumWaitsFor: ["STUDENT"] }), told: 2 }, fmtFor("mr"));
    expect(mrAsk.startsWith("ZZ Banyan School: विद्यार्थ्यांसाठी प्रीमियम मिळेल.")).toBe(true);
    expect(mrAsk).toContain("अजून हवे: अटी ठरणे; विद्यार्थी योजना मागितली जाणे.");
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
