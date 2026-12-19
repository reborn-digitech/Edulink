import { describe, expect, it } from "vitest";
import { passCheckoutBodySchema, passOfferSchema } from "./v1/passes";

/**
 * THE SALE'S SIGN AND LINK IN THE PASSES' CONTRACT (decision 0012, point 17, and its amendment to point 32, clause
 * (e)): an offer carries whether the person's date of birth is on record, and the checkout's body may name a school
 * with its role, never beside a child.
 */
const OFFER = { plan: "STUDENT", holder: { userId: "czz0000000000000000pupil1", name: "ZZ Pupil", studentMembershipId: null, self: true }, holdsUntil: null, prices: [], buy: "NOT_ON_SALE" };
const AT = { schoolId: "czz000000000000000school1", role: "STUDENT" };

describe("the passes' contract: the sale's sign and link", () => {
  it("an offer keeps its sign through the parse", async () => {
    expect(passOfferSchema.parse({ ...OFFER, birthdateNotOnRecord: { college: false, afterCheck: false } }).birthdateNotOnRecord).toEqual({ college: false, afterCheck: false });
  });

  it("an offer with no sign parses", async () => {
    expect(passOfferSchema.safeParse(OFFER).success).toBe(true);
  });

  it("the checkout's body takes a school with its role, and refuses a school with no role", async () => {
    expect(passCheckoutBodySchema.safeParse({ plan: "STUDENT", period: "YEAR", at: AT }).success).toBe(true);
    expect(passCheckoutBodySchema.safeParse({ plan: "STUDENT", period: "YEAR", at: { schoolId: AT.schoolId } }).success).toBe(false);
  });

  it("the body refuses a school and a role beside a child", async () => {
    expect(passCheckoutBodySchema.safeParse({ plan: "STUDENT", period: "YEAR", studentMembershipId: "czz0000000000000000child1", at: AT }).success).toBe(false);
  });

  // What the plan gives there (decision 0012, decision 9): an offer carries it as feature codes, and the checkout's
  // body sends back what the checkout showed.
  it("an offer keeps what the plan gives there through the parse", async () => {
    const reading = { included: ["QUESTION_BANK", "COMPETITIONS"], notIncluded: ["ASSISTANT"] };
    const kept = (passOfferSchema.parse({ ...OFFER, buy: "PAY", features: reading }) as { features?: unknown }).features;
    expect(kept ? "kept" : "dropped", "the offer's reading").toBe("kept");
    expect(kept).toEqual(reading);
  });

  it("an offer that says nothing of what the plan gives still parses, as an older server sends it", async () => {
    const parsed = passOfferSchema.safeParse(OFFER);
    expect(parsed.success ? "parsed" : "refused", "an offer with no reading").toBe("parsed");
    expect(parsed.success ? (parsed.data as { features?: unknown }).features : "refused").toBeUndefined();
  });

  it("the checkout's body takes what the checkout showed, held to the features' codes, and refuses a code that is no feature", async () => {
    const shown = { included: ["QUESTION_BANK"], notIncluded: ["ASSISTANT"] };
    expect(passCheckoutBodySchema.safeParse({ plan: "STUDENT", period: "YEAR", shown }).success ? "taken" : "refused", "the body").toBe("taken");
    const unknown = { included: ["QUESTION_BANK"], notIncluded: ["NOT_A_FEATURE"] };
    expect(passCheckoutBodySchema.safeParse({ plan: "STUDENT", period: "YEAR", shown: unknown }).success ? "taken" : "refused", "a code that is no feature").toBe("refused");
  });
});
