import "server-only";
import { db } from "./db";
import { BIRTHDAY_ZONE, isMinorOn } from "./adulthood";
import { forUser, isInTenantTransaction } from "./tenant-context";
import { schoolMark, uncheckedSchoolRefusal } from "./unchecked-school";

/**
 * WHO COUNTS AS UNDER EIGHTEEN (decision 0012's amendment to point 32, clauses (a), (g) and (h); decision 0013, rule 1).
 * One function holds the rule, in the record's order:
 *   1. a date of birth on the account decides, for anyone;
 *   2. with none, a person who holds a staff post at any school or college, or has left one, is an adult, also where
 *      they are a student or a former pupil; a post at a school or college the operator has not checked does not count
 *      for a person who is or was at another school or college here, or who has a child at one;
 *   3. with none and no such post, a person who holds a student's place at any school or college, or is a former pupil,
 *      is under eighteen, whatever the mark stored on the account says;
 *   4. anyone else is read by the mark stored on the account.
 * The three facts of lines 2 and 3 are read for an account by one loader, across schools (ageFacts). A reader asks
 * countsUnderEighteen, or its form for a list or for an account known by its id, and works none of it out for itself.
 */

/** What the rule reads of the account itself: its date of birth, and the mark stored on it. */
export type AgePerson = { id: string; birthdate: Date | null; isMinor: boolean };

/** The three facts the rule reads where no date of birth is on record. */
export type AgeFacts = {
  /** A staff post that counts, held or left, at any school or college. */
  staffPost: boolean;
  /** A student's place at any school or college, on the roll or paused. */
  studentPlace: boolean;
  /** A former pupil's row that is open, at any school or college. */
  formerPupil: boolean;
};

/** The facts of a person whose date of birth decides: none is read, and none is asked. */
const NOT_READ: AgeFacts = { staffPost: false, studentPlace: false, formerPupil: false };

type SchoolMark = Awaited<ReturnType<typeof schoolMark>>;

/** The rule itself, and nothing else: under eighteen or not on `now`'s calendar day in `timeZone`, in the order above. */
export function underEighteen(person: { birthdate: Date | null; isMinor: boolean }, facts: AgeFacts, timeZone: string = BIRTHDAY_ZONE, now: Date = new Date()): boolean {
  if (person.birthdate) return isMinorOn(person.birthdate, now, timeZone);
  if (facts.staffPost) return false;
  if (facts.studentPlace || facts.formerPupil) return true;
  return person.isMinor;
}

/**
 * THE LOADER: the three facts for one account, from its places at every school and college, read under the account's own
 * binding (forUser), which the Membership policy answers with the account's own rows wherever they are.
 *   - A student's place is a STUDENT row that has not been left, on the roll or paused.
 *   - A former pupil is a person with an ALUMNUS row that is open, active or paused.
 *   - A staff post is a row whose role is one of SCHOOL_STAFF_ROLES (a support worker's among them), active or paused,
 *     held or left. A row that was never more than a request is no post.
 * Whether a post counts is asked of rule 1's limit, post by post and nowhere else (uncheckedSchoolRefusal): each school
 * of a post is judged by its own mark, read under that school's own binding (schoolMark) and once for a list where the
 * caller hands in `marks`. A post at a checked school counts; at one not checked it counts only for a person with no life
 * elsewhere. One post that counts is enough, and the others are then not asked.
 *
 * It takes no transaction client and refuses to be asked from inside a $tenantTransaction's work, as the functions it
 * asks refuse: a read through the app's client there does not join the transaction. A reader asks before any transaction
 * it opens and is handed the answer. A read that fails is thrown, and no reader guesses an age.
 */
export async function ageFacts(userId: string, marks: Map<string, SchoolMark> = new Map()): Promise<AgeFacts> {
  if (isInTenantTransaction()) throw new Error("ageFacts: asked from inside a tenant transaction's work, where its reads would run with nothing bound");
  const places = await forUser(userId, () =>
    db.membership.findMany({ where: { userId, status: { in: ["ACTIVE", "SUSPENDED"] } }, select: { schoolId: true, role: true, leftAt: true } }),
  );
  const studentPlace = places.some((place) => place.role === "STUDENT" && place.leftAt === null);
  const formerPupil = places.some((place) => place.role === "ALUMNUS" && place.leftAt === null);
  // The list of staff roles is asked for here and not at the top of the file: staff-records.ts reaches tenancy.ts, which asks this file.
  const { SCHOOL_STAFF_ROLES } = await import("./staff-records");
  const postsAt = new Set(places.filter((place) => (SCHOOL_STAFF_ROLES as readonly string[]).includes(place.role)).map((place) => place.schoolId));
  let staffPost = false;
  for (const schoolId of postsAt) {
    let mark = marks.get(schoolId);
    if (!mark) {
      mark = await schoolMark(schoolId);
      marks.set(schoolId, mark);
    }
    if ((await uncheckedSchoolRefusal(schoolId, userId, mark)) === null) {
      staffPost = true;
      break;
    }
  }
  return { staffPost, studentPlace, formerPupil };
}

/**
 * Whether a person counts as under eighteen on `now`'s calendar day in `timeZone`: the rule, with the loader asked only
 * where no date of birth is on record.
 */
export async function countsUnderEighteen(person: AgePerson, timeZone: string = BIRTHDAY_ZONE, now: Date = new Date()): Promise<boolean> {
  return underEighteen(person, person.birthdate ? NOT_READ : await ageFacts(person.id), timeZone, now);
}

/**
 * The same for a list, each person on the day of their own zone, answered in the list's order: one person at a time, an
 * account that stands twice in the list read once, and a school's mark read once for the whole list.
 */
export async function countsUnderEighteenMany(people: readonly (AgePerson & { timeZone: string })[], now: Date = new Date()): Promise<boolean[]> {
  const marks = new Map<string, SchoolMark>();
  const read = new Map<string, AgeFacts>();
  const answers: boolean[] = [];
  for (const person of people) {
    let facts = person.birthdate ? NOT_READ : read.get(person.id);
    if (!facts) {
      facts = await ageFacts(person.id, marks);
      read.set(person.id, facts);
    }
    answers.push(underEighteen(person, facts, person.timeZone, now));
  }
  return answers;
}

/**
 * The same for an account known by its id alone: its date of birth and the mark stored on it are read here (the User
 * table is outside the tenant fence). An account that cannot be read is a fault, thrown. Not asked from inside a tenant
 * transaction's work either.
 */
export async function countsUnderEighteenById(userId: string, timeZone: string = BIRTHDAY_ZONE, now: Date = new Date()): Promise<boolean> {
  if (isInTenantTransaction()) throw new Error("countsUnderEighteenById: asked from inside a tenant transaction's work, where its reads would run with nothing bound");
  const person = await db.user.findUnique({ where: { id: userId }, select: { id: true, birthdate: true, isMinor: true } });
  if (!person) throw new Error(`countsUnderEighteenById: the account ${userId} could not be read`);
  return countsUnderEighteen(person, timeZone, now);
}
