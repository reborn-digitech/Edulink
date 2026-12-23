import "server-only";
import type { BirthdateNotOnRecord } from "@edulink/contracts";
import { db } from "./db";
import { ageFacts } from "./under-eighteen";
import { schoolMark } from "./unchecked-school";
import type { TranslationKey } from "./i18n/dictionary";

/**
 * THAT A PERSON'S DATE OF BIRTH IS NOT ON RECORD, told to the person where the app makes them wait for a guardian, or
 * refuses them, because they count as under eighteen (decision 0012's amendment to point 32, clauses (e) and (h)).
 *
 * One helper for nine such places: a seat at a session, a permission slip, hostel leave, a placement, the end of
 * a guardian's link, a competition entry, a mentorship, joining the alumni directory and a plan's offer; and for the profile of a
 * person who reads there that nobody at their school can enter the date until the school has been checked. Each place
 * asks it for the person's own session alone, with the person and the school the page is of.
 *
 * It answers only for a person with no date of birth on the account who counts as under eighteen for that reason: one
 * who holds a student's place or is a former pupil, and whom no staff post that counts makes an adult (the rule's third
 * line, under-eighteen.ts). For anyone else it answers nothing: a person with a date of birth on record, a person a
 * staff post makes an adult, and a person who is neither a student nor a former pupil.
 *
 * The answer is the form of the sentence, a school's or a college's, and whether the sentence that the office can do
 * this once Shalaghar has checked the school follows it. Both come from the words for a person's own date of birth
 * (ownBirthdateLock, birthdate.ts), so that every place names the same school's office.
 *
 * Where a read fails it answers nothing, and the failure is logged with the place's name and the account's id: a page
 * then draws no sentence, and a refusal answers the place's own words. It is not asked from inside a tenant
 * transaction's work, as the reads it rests on are not.
 */

/** The places that ask, as the log names them. */
export type NotOnRecordPlace =
  | "a seat at a session"
  | "a permission slip"
  | "hostel leave"
  | "a placement"
  | "the end of a guardian's link"
  | "a competition entry"
  | "a mentorship"
  | "the alumni directory"
  | "a profile"
  | "a plan's offer";

export async function birthdateNotOnRecord(place: NotOnRecordPlace, userId: string, pageSchoolId: string, opts: { collegeOnly?: boolean } = {}): Promise<BirthdateNotOnRecord | null> {
  try {
    const account = await db.user.findUnique({ where: { id: userId }, select: { birthdate: true } });
    if (!account) throw new Error(`the account ${userId} could not be read`);
    if (account.birthdate) return null;
    // A place that turns on age at a college alone asks for a college alone: at a school it reads no age, and says nothing of it.
    if (opts.collegeOnly && !(await schoolMark(pageSchoolId)).college) return null;
    const facts = await ageFacts(userId);
    if (facts.staffPost) return null;
    if (!facts.studentPlace && !facts.formerPupil) return null;
    // Asked for here and not at the top of the file: birthdate.ts reaches tenancy.ts and notify.ts, which ask the files that ask this one.
    const { ownBirthdateLock } = await import("./birthdate");
    const lock = await ownBirthdateLock(userId, pageSchoolId);
    return { college: lock.college, afterCheck: lock.afterCheck };
  } catch (error) {
    console.error("[birthdate] whether a person's date of birth is on record could not be read for a place that tells them", { place, userId, error: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}

/**
 * The sentence as ONE dictionary key, for a refusal, which answers one sentence: that the date of birth is not on
 * record and whom to ask; and where the second sentence follows, the key that holds the two, one after the other.
 */
export function birthdateNotOnRecordRefusal(note: BirthdateNotOnRecord): TranslationKey {
  if (note.afterCheck) return note.college ? "common.birthdateNotOnRecordAfterCheckCollege" : "common.birthdateNotOnRecordAfterCheck";
  return note.college ? "common.birthdateNotOnRecordCollege" : "common.birthdateNotOnRecord";
}

/**
 * What a place's refusal answers to the person it refuses because they count as under eighteen: the sentence above
 * where it is theirs to read, in place of the place's own words; the place's own words for anyone else, and where the
 * read fails.
 */
export async function refusalOrNotOnRecord(place: NotOnRecordPlace, userId: string, pageSchoolId: string, own: TranslationKey, opts: { collegeOnly?: boolean } = {}): Promise<TranslationKey> {
  const note = await birthdateNotOnRecord(place, userId, pageSchoolId, opts);
  return note ? birthdateNotOnRecordRefusal(note) : own;
}
