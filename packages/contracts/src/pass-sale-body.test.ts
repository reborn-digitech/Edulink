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
});
