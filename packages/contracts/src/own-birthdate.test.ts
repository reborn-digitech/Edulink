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

  it("the two profile answers carry the coded reason, and an answer without it parses as before", () => {
    const lock = { reason: "STUDENT", college: false, afterCheck: true };
    expect(familyStudentProfileSchema.parse({ ...STUDENT_PROFILE, birthdateLock: lock })).toMatchObject({ birthdateLock: lock });
    expect(staffProfileSchema.parse({ ...STAFF_PROFILE, user: { ...STAFF_PROFILE.user, birthdateLock: lock } }).user).toMatchObject({ birthdateLock: lock });
    expect(familyStudentProfileSchema.parse(STUDENT_PROFILE)).not.toHaveProperty("birthdateLock");
    expect(staffProfileSchema.parse(STAFF_PROFILE).user).not.toHaveProperty("birthdateLock");
  });
});

/**
 * THAT A PERSON'S DATE OF BIRTH IS NOT ON RECORD, as a place's answer carries it (decision 0012's amendment to point 32,
 * clauses (e) and (h)): the one reading of it that gives the web and the phone their sentences, the field of the reason
 * above that carries it on a profile, and the field of each place's answer, which is optional everywhere.
 */
type Note = { college: boolean; afterCheck: boolean };
const NOTE: Note = { college: true, afterCheck: true };
/** Taken by name, so that a tree without them fails each case at its expectation. */
const named = contracts as unknown as Record<string, unknown>;
const noteWords = (note: Note): unknown => (named.birthdateNotOnRecordWords as ((note: Note) => string[]) | undefined)?.(note) ?? "no such reading";
type Parsed = { success: boolean; data?: unknown };
type Loose = { shape: Record<string, { isOptional: () => boolean } | undefined>; safeParse: (value: unknown) => Parsed; omit: (keys: Record<string, true>) => { safeParse: (value: unknown) => Parsed } };
const loose = (schema: unknown) => schema as Loose;
const RECORD = { cgpa: 7.5, liveBacklogs: 0, attendancePct: 85, programmeId: "p1", programmeName: "ZZ BSc Physics", batchYear: 2027, gender: null, category: null };

/** Each answer that carries the field: its shape, the key, and an answer without it. */
const ANSWERS: [string, unknown, string, Record<string, unknown>][] = [
  [
    "a family's sessions, for each pupil",
    (named.gigFamilySessionsSchema as { shape: { children: { element: unknown } } }).shape.children.element,
    "birthdateNotOnRecord",
    { id: "m1", name: "ZZ Pupil", schoolName: "ZZ School", timeZone: "Asia/Kolkata", allowance: { ONE_TO_ONE: { allowed: 2, used: 0, left: 2 }, WORKSHOP: { allowed: 2, used: 0, left: 2 } }, bookings: [], open: [] },
  ],
  ["a permission slip", named.slipViewSchema, "birthdateNotOnRecord", { question: "ZZ May your child go?", consentBy: null, open: true, children: [] }],
  [
    "a family's hostel",
    named.familyHostelSchema,
    "birthdateNotOnRecord",
    { child: { membershipId: "m1", name: "ZZ Pupil" }, allotment: null, tonight: { dateKey: "2026-10-04", slot: "NIGHT", status: "NOT_TAKEN" }, leave: [], menuToday: [], canRequestLeave: false, canConsent: false },
  ],
  [
    "a student's placement",
    named.studentPlacementSchema,
    "birthdateNotOnRecord",
    { batchYear: 2027, profile: { skills: [], certifications: [], projects: [], optedOut: false, dreamFlag: false, higherStudies: false, entrepreneur: false, consentAt: null }, record: RECORD, drives: [], offers: [], internships: [], internshipCredits: 0, prep: [], mentorSlots: [] },
  ],
  ["a student's guardians and grants", named.studentConsentSchema, "birthdateNotOnRecord", { applies: false, grants: [], guardians: [], claims: [] }],
  ["a competition entry", named.competitionEntrySchema, "birthdateNotOnRecord", { id: "e1", status: "REGISTERED", awaitingConsent: true, consentedAt: null, studentMembershipId: "m1", studentName: "ZZ Pupil", submissionUrl: null, scoreMilli: null, rank: null }],
  ["the answer to asking to enter a competition", named.competitionEnterResultSchema, "birthdateNotOnRecord", { entryId: "e1", awaitingConsent: true }],
  ["a former pupil's own entry in the alumni directory", named.alumniDirectoryMeSchema, "birthdateNotOnRecord", { listed: false, city: null, occupation: null, contactPref: "OFFICE", mentor: false }],
  ["the reason a person does not enter their own date of birth", named.ownBirthdateLockSchema, "notOnRecord", { reason: "SCHOOL_NOT_CHECKED", college: true, afterCheck: false }],
];

describe("a date of birth that is not on record: what a place's answer carries, and the sentences it reads as", () => {
  it("the answer reads as the sentence that the date of birth is not on the record and whom to ask, in a school's form or a college's, and after it, where the answer says so, the sentence that the office can do this once the school has been checked", () => {
    expect(noteWords({ college: false, afterCheck: false })).toEqual(["common.birthdateNotOnRecord"]);
    expect(noteWords({ college: true, afterCheck: false })).toEqual(["common.birthdateNotOnRecordCollege"]);
    expect(noteWords({ college: false, afterCheck: true })).toEqual(["common.birthdateNotOnRecord", "common.birthdateOfficeAfterCheck"]);
    expect(noteWords({ college: true, afterCheck: true })).toEqual(["common.birthdateNotOnRecordCollege", "common.birthdateOfficeAfterCheckCollege"]);
  });

  it("where the school has not been checked and the reason carries that the date is not on record, those sentences follow the reason's one sentence, each in its own form; with a date on record, or with nothing carried, the one sentence stands alone", () => {
    const lock = { reason: "SCHOOL_NOT_CHECKED" as const, college: true, afterCheck: false };
    expect(words({ ...lock, notOnRecord: { college: false, afterCheck: false } } as Lock, false)).toEqual(["common.birthdateNotUntilCheckedCollege", "common.birthdateNotOnRecord"]);
    expect(words({ ...lock, notOnRecord: NOTE } as Lock, false)).toEqual(["common.birthdateNotUntilCheckedCollege", "common.birthdateNotOnRecordCollege", "common.birthdateOfficeAfterCheckCollege"]);
    expect(words({ ...lock, notOnRecord: NOTE } as Lock, true)).toEqual(["common.birthdateNotUntilCheckedCollege"]);
    expect(words(lock, false)).toEqual(["common.birthdateNotUntilCheckedCollege"]);
  });

  for (const [name, schema, key, answer] of ANSWERS) {
    it(`${name}: the field is optional: an answer without it parses as before, an answer with it keeps it, and a reader whose shape lacks the field still parses that answer`, () => {
      const shape = loose(schema);
      expect(shape.shape[key]?.isOptional(), "the field is in the shape, and optional").toBe(true);
      expect(shape.safeParse(answer).success, "an answer without it").toBe(true);
      expect((shape.safeParse({ ...answer, [key]: NOTE }).data as Record<string, unknown> | undefined)?.[key], "an answer with it").toEqual(NOTE);
      const older = shape.omit({ [key]: true }).safeParse({ ...answer, [key]: NOTE });
      expect([older.success, Object.keys((older.data ?? {}) as object).includes(key)], "a reader whose shape lacks the field").toEqual([true, false]);
    });
  }
});
