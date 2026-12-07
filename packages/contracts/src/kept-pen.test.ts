/**
 * A number kept back at a school's check (decision 0013): the reasons the check's answer may give, and the mark the list
 * of numbers kept back carries for a place that is not on the roll though it has not been left.
 */
import { describe, expect, it } from "vitest";
import { keptBackPupilSchema } from "./v1/certificates";
import { keptPenLineSchema, keptPenReasonSchema } from "./v1/operator";

describe("a number kept back at a school's check: its reasons, and the mark of a place not on the roll", () => {
  it("the reasons name a place that is not on the roll beside one that has been left, and no other word is a reason", () => {
    expect(keptPenReasonSchema.options).toEqual(["LEFT", "NOT_ON_ROLL", "ACCOUNT_HOLDS_ANOTHER", "HELD_ELSEWHERE", "SHARED_HERE", "COULD_NOT_WRITE"]);
    const line = { membershipId: "m1", name: "ZZ Asha", studentCode: null, left: false };
    expect(keptPenLineSchema.safeParse({ ...line, reason: "NOT_ON_ROLL" }).success).toBe(true);
    expect(keptPenLineSchema.safeParse({ ...line, reason: "REMOVED" }).success).toBe(false);
  });

  it("a row of the list says whether the place is not on the roll, and a row without the mark, as an older server sends it, is taken as on the roll", () => {
    const row = { studentMembershipId: "m1", studentName: "ZZ Asha", className: null, left: false };
    expect(keptBackPupilSchema.parse({ ...row, notOnRoll: true }).notOnRoll).toBe(true);
    expect(keptBackPupilSchema.parse(row)).toEqual({ ...row, notOnRoll: false });
  });
});
