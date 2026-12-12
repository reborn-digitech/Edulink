import { z } from "zod";

/**
 * WHY A PERSON DOES NOT ENTER OR CHANGE THEIR OWN DATE OF BIRTH, as the profile's answers carry it beside
 * `birthdateEditable` (decision 0012's amendment to point 32, clause (b); decision 0013, rule 1). Optional wherever it
 * is carried: an answer without it draws the date, or a dash, alone.
 *
 * `reason`: STUDENT where the person is a student at any school or college; SCHOOL_NOT_CHECKED where the operator has
 * not checked the session's school and the person is or was at another school or college here, or has a child at one.
 * `college`: the form of the sentences, a college's or a school's. `afterCheck`: the sentence that the office can do
 * this once Shalaghar has checked the school follows the first.
 */
export const ownBirthdateLockSchema = z.object({
  reason: z.enum(["STUDENT", "SCHOOL_NOT_CHECKED"]),
  college: z.boolean(),
  afterCheck: z.boolean(),
});
export type OwnBirthdateLock = z.infer<typeof ownBirthdateLockSchema>;

/** The sentence that answers a save sent anyway, as a dictionary key: the one drawn beside a date on record, alone. */
export function ownBirthdateRefusal(lock: OwnBirthdateLock) {
  if (lock.reason === "SCHOOL_NOT_CHECKED") return lock.college ? ("common.birthdateNotUntilCheckedCollege" as const) : ("common.birthdateNotUntilChecked" as const);
  return lock.college ? ("common.birthdateOfficeOnlyCollege" as const) : ("common.birthdateOfficeOnly" as const);
}

/**
 * The sentences drawn in place of the field, in their order, as dictionary keys: one reading for the web and the phone.
 * For a student: with a date on record, that only the office of their school or college can change it; with none, that
 * it is not on the record and whom to ask; then, where `afterCheck`, that the office can do this once the school has
 * been checked. Where the school has not been checked: the one sentence, with a date or none.
 */
export function ownBirthdateWords(lock: OwnBirthdateLock, hasDate: boolean) {
  if (lock.reason === "SCHOOL_NOT_CHECKED") return [ownBirthdateRefusal(lock)];
  const first = hasDate ? ownBirthdateRefusal(lock) : lock.college ? ("common.birthdateNotOnRecordCollege" as const) : ("common.birthdateNotOnRecord" as const);
  const after = lock.college ? ("common.birthdateOfficeAfterCheckCollege" as const) : ("common.birthdateOfficeAfterCheck" as const);
  return lock.afterCheck ? [first, after] : [first];
}
