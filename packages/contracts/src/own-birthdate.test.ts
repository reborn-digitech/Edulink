import { describe, expect, it } from "vitest";
import * as contracts from "./index";
import { familyStudentProfileSchema, staffProfileSchema } from "./index";

/**
 * A PERSON'S OWN DATE OF BIRTH, WHERE THEY DO NOT ENTER OR CHANGE IT (decision 0012's amendment to point 32, clause (b);
 * decision 0013, rule 1): the coded answer the two profile reads carry, and the one reading of it that gives the web and
 * the phone their sentences.
 */

type Lock = { reason: "STUDENT" | "SCHOOL_NOT_CHECKED"; college: boolean; afterCheck: boolean };
/** The two readings, taken by name so that a tree without them fails each case at its expectation. */
const words = (lock: Lock, hasDate: boolean): unknown => (contracts as unknown as { ownBirthdateWords?: (lock: Lock, hasDate: boolean) => string[] }).ownBirthdateWords?.(lock, hasDate) ?? "no such reading";
const refusal = (lock: Lock): unknown => (contracts as unknown as { ownBirthdateRefusal?: (lock: Lock) => string }).ownBirthdateRefusal?.(lock) ?? "no such reading";

const STUDENT_PROFILE = {
  name: "ZZ Pupil", preferredName: null, bio: null, avatarKey: null, birthdate: null, birthdateEditable: false, handle: null, studentCode: null,
  schoolName: "ZZ School", className: null, previousSchools: [], practice: { topicsPractised: 0, topicsCompleted: 0 }, competitions: [], badges: [],
};
const STAFF_PROFILE = {
  schoolName: "ZZ School", title: null, classes: [], pupilsTaught: 0, sinceYear: 2026, subjects: [],
  user: { name: "ZZ Teacher", preferredName: null, bio: null, avatarKey: null, email: null, birthdate: null, birthdateEditable: false },
  reviews: { responseCount: 0, byQuestion: {}, overall: null }, record: null, balance: { entitlement: null, used: 0, pending: 0, remaining: null, yearName: null },
};

describe("a person's own date of birth: the sentences drawn in place of the field", () => {
  it("a person who is a student anywhere reads that only the office of their school can change the date; with no date on record, that it is not on the record and whom to ask; a college's form says college", () => {
    expect(words({ reason: "STUDENT", college: false, afterCheck: false }, true)).toEqual(["common.birthdateOfficeOnly"]);
    expect(words({ reason: "STUDENT", college: true, afterCheck: false }, true)).toEqual(["common.birthdateOfficeOnlyCollege"]);
    expect(words({ reason: "STUDENT", college: false, afterCheck: false }, false)).toEqual(["common.birthdateNotOnRecord"]);
    expect(words({ reason: "STUDENT", college: true, afterCheck: false }, false)).toEqual(["common.birthdateNotOnRecordCollege"]);
  });

  it("where that office can do it only once Shalaghar has checked the school, the sentence that says so follows the first", () => {
    expect(words({ reason: "STUDENT", college: false, afterCheck: true }, true)).toEqual(["common.birthdateOfficeOnly", "common.birthdateOfficeAfterCheck"]);
    expect(words({ reason: "STUDENT", college: false, afterCheck: true }, false)).toEqual(["common.birthdateNotOnRecord", "common.birthdateOfficeAfterCheck"]);
    expect(words({ reason: "STUDENT", college: true, afterCheck: true }, true)).toEqual(["common.birthdateOfficeOnlyCollege", "common.birthdateOfficeAfterCheckCollege"]);
    expect(words({ reason: "STUDENT", college: true, afterCheck: true }, false)).toEqual(["common.birthdateNotOnRecordCollege", "common.birthdateOfficeAfterCheckCollege"]);
  });

  it("at a school the operator has not checked, a person who is or was at another school or college here, or who has a child at one, reads one sentence, with a date on record or none", () => {
    for (const hasDate of [true, false]) {
      expect(words({ reason: "SCHOOL_NOT_CHECKED", college: false, afterCheck: false }, hasDate)).toEqual(["common.birthdateNotUntilChecked"]);
      expect(words({ reason: "SCHOOL_NOT_CHECKED", college: true, afterCheck: false }, hasDate)).toEqual(["common.birthdateNotUntilCheckedCollege"]);
    }
  });

  it("a save sent anyway is answered with the sentence drawn beside a date on record, alone", () => {
    expect(refusal({ reason: "STUDENT", college: false, afterCheck: true })).toBe("common.birthdateOfficeOnly");
    expect(refusal({ reason: "STUDENT", college: true, afterCheck: true })).toBe("common.birthdateOfficeOnlyCollege");
    expect(refusal({ reason: "SCHOOL_NOT_CHECKED", college: false, afterCheck: false })).toBe("common.birthdateNotUntilChecked");
    expect(refusal({ reason: "SCHOOL_NOT_CHECKED", college: true, afterCheck: false })).toBe("common.birthdateNotUntilCheckedCollege");
  });

  it("the two profile answers carry the coded reason, and an answer without it parses as before (a guard)", () => {
    const lock = { reason: "STUDENT", college: false, afterCheck: true };
    expect(familyStudentProfileSchema.parse({ ...STUDENT_PROFILE, birthdateLock: lock })).toMatchObject({ birthdateLock: lock });
    expect(staffProfileSchema.parse({ ...STAFF_PROFILE, user: { ...STAFF_PROFILE.user, birthdateLock: lock } }).user).toMatchObject({ birthdateLock: lock });
    expect(familyStudentProfileSchema.parse(STUDENT_PROFILE)).not.toHaveProperty("birthdateLock");
    expect(staffProfileSchema.parse(STAFF_PROFILE).user).not.toHaveProperty("birthdateLock");
  });
});
