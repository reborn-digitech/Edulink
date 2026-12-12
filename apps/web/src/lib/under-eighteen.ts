import "server-only";
import { db } from "./db";
import { BIRTHDAY_ZONE, isMinorOn } from "./adulthood";
import { forSchool, forUser, isInTenantTransaction } from "./tenant-context";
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

/* -------------------------------------------------------------------------- */
/* The mark stored on an account                                              */
/* -------------------------------------------------------------------------- */

/**
 * THE MARK STORED ON AN ACCOUNT (User.isMinor; decision 0012's amendment to point 32, clauses (j) and (k)) is a copy of
 * the rule's answer, kept for the readers that know an account alone. It is written again whenever what decides it
 * changes: a date of birth added, changed or cleared; a student's place or a staff post begun; two accounts joined; a
 * school's check given or withdrawn; a person coming to be at another school or college here, or to have a child at
 * one; and a place or a guardian's link that made them so taken off the record.
 *
 * ONE WRITER writes it for an account that exists: storedMarkFollows, called after the event's transaction has
 * committed and after the event's own row in the log, never inside the transaction. It asks the rule and the loader
 * above on India's day (BIRTHDAY_ZONE, the day the daily check turns on) and writes only where the answer is not the
 * mark, on the condition that the mark and the date of birth still stand as it read them. After a write it reads the
 * account and its facts once more and writes again where the answer is no longer the mark, two passes at most. Where a
 * write fails the event stands and the failure is logged. The restoring of a school alone calls it before its own row
 * in the log: after the transaction that reopens the places and before the last one, which writes the restore's row.
 *
 * A STATEMENT THAT ITSELF FIXES THE ANSWER STATES THE MARK BY THE SAME RULE: the create of a new account
 * (markOfNewAccount) and a statement that writes a date of birth (markOfDate). An event that gives an account with no
 * date of birth a student's place marks it under eighteen in its own transaction, and the writer, called after it, marks
 * the account as the rule has it.
 */

/** The mark a create of an account states: the rule's answer for a person who holds nothing but what the create gives them. */
export function markOfNewAccount(birthdate: Date | null, holds: "STUDENT" | "STAFF" | "NONE", now: Date = new Date()): boolean {
  return underEighteen({ birthdate, isMinor: false }, { staffPost: holds === "STAFF", studentPlace: holds === "STUDENT", formerPupil: false }, BIRTHDAY_ZONE, now);
}

/** The mark a statement that writes a date of birth states with it: the rule's first line, on India's day. */
export function markOfDate(birthdate: Date, now: Date = new Date()): boolean {
  return isMinorOn(birthdate, now, BIRTHDAY_ZONE);
}

/**
 * What stands in for a failure in the suites: called with "write" and the account's id before a write of the mark, and
 * with "staff" and the school's id before the read of a school's staff. For the test suites alone: its setter refuses
 * outside the test runner, and a running server never reads it.
 */
type StoredMarkFault = (at: "write" | "staff", id: string) => void | Promise<void>;
const FAULT_KEY = "__edulinkStoredMarkFaultForTests";
export function setStoredMarkFaultForTests(fault: StoredMarkFault | null): void {
  if (!process.env.VITEST) throw new Error("setStoredMarkFaultForTests is for the test suites alone");
  (globalThis as Record<string, unknown>)[FAULT_KEY] = fault;
}
function faultForTests(): StoredMarkFault | null {
  if (!process.env.VITEST) return null;
  return ((globalThis as Record<string, unknown>)[FAULT_KEY] as StoredMarkFault | undefined) ?? null;
}

/** What a failure's line in the log carries of an error: its name and, for a database error, its code; never its message. */
function errorName(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? `${error.name} ${code}` : error.name;
}

/**
 * One account's mark, written as the rule has it. Answers the mark it left written, or null where it wrote none; `kept`
 * is true where `only` said that this account's mark is not to be written, and it then stands as it was.
 */
async function writeStoredMark(userId: string, now: Date, only?: (userId: string) => Promise<boolean>): Promise<{ wrote: boolean | null; kept: boolean }> {
  if (isInTenantTransaction()) throw new Error("writeStoredMark: asked from inside a tenant transaction's work, where its reads would run with nothing bound");
  let wrote: boolean | null = null;
  for (let pass = 0; pass < 2; pass += 1) {
    const person = await db.user.findUnique({ where: { id: userId }, select: { id: true, birthdate: true, isMinor: true } });
    if (!person) break;
    const answer = await countsUnderEighteen(person, BIRTHDAY_ZONE, now);
    if (answer === person.isMinor) break;
    if (only && !(await only(userId))) return { wrote, kept: true };
    await faultForTests()?.("write", userId);
    // Written on the condition that the mark and the date of birth still stand as read: a date or a mark written since
    // is its own event's to follow.
    const { count } = await db.user.updateMany({ where: { id: userId, isMinor: person.isMinor, birthdate: person.birthdate }, data: { isMinor: answer } });
    if (count !== 1) break;
    wrote = answer;
  }
  return { wrote, kept: false };
}

/**
 * THE ONE WRITER, for the accounts an event names: each distinct account's mark written as the rule has it, one account
 * at a time. A failure is logged with the event's name, the account's id and the error's name, and stops neither the
 * other accounts nor the event: it never throws. Answers how many accounts it marked adult and how many under eighteen.
 */
export async function storedMarkFollows(event: string, userIds: readonly string[], now: Date = new Date()): Promise<{ adults: number; minors: number }> {
  const counts = { adults: 0, minors: 0 };
  for (const userId of new Set(userIds)) {
    try {
      const { wrote } = await writeStoredMark(userId, now);
      if (wrote === false) counts.adults += 1;
      else if (wrote === true) counts.minors += 1;
    } catch (error) {
      console.error("[under-eighteen] the stored mark was not written", { event, userId, error: errorName(error) });
    }
  }
  return counts;
}

/**
 * THE MARKS OF A SCHOOL'S STAFF, written again when the operator's check of the school is given or withdrawn, which
 * decides whether a staff post there counts (clause (g)): every account that holds or has left a staff post at the
 * school and has no date of birth on record, read under the school's own binding (forSchool), then the writer for each.
 * It shows the operator nothing of the school and records no visit. It never throws: where the read of the staff fails,
 * or a write, the failure is logged with the school's id and the error's name, and the caller goes on.
 *
 * `only`, where given, is asked before an account's mark would be written: where it answers false that mark is not
 * written, and the account is named in `kept`. The fixtures' script hands it in, so that it writes no account that is
 * not a fixture.
 */
export async function marksOfStaffAt(schoolId: string, only?: (userId: string) => Promise<boolean>, now: Date = new Date()): Promise<{ read: boolean; written: number; failed: number; kept: string[] }> {
  const out = { read: false, written: 0, failed: 0, kept: [] as string[] };
  let accounts: string[];
  try {
    await faultForTests()?.("staff", schoolId);
    // Asked for here and not at the top of the file, as in the loader above.
    const { SCHOOL_STAFF_ROLES } = await import("./staff-records");
    const posts = await forSchool(schoolId, () =>
      db.membership.findMany({ where: { schoolId, role: { in: [...SCHOOL_STAFF_ROLES] }, status: { in: ["ACTIVE", "SUSPENDED"] }, user: { birthdate: null } }, select: { userId: true } }),
    );
    accounts = [...new Set(posts.map((post) => post.userId))].sort();
    out.read = true;
  } catch (error) {
    console.error("[under-eighteen] the staff of a school could not be read, and their stored marks were not written", { schoolId, error: errorName(error) });
    return out;
  }
  for (const userId of accounts) {
    try {
      const { wrote, kept } = await writeStoredMark(userId, now, only);
      if (kept) out.kept.push(userId);
      else if (wrote !== null) out.written += 1;
    } catch (error) {
      out.failed += 1;
      console.error("[under-eighteen] the stored mark was not written", { event: "school.check", schoolId, userId, error: errorName(error) });
    }
  }
  return out;
}

/**
 * THE DAILY CHECK'S PART FOR ACCOUNTS WITH NO DATE OF BIRTH (clause (k)), asked by refreshMinority (birthdate.ts): the
 * accounts with no date of birth, within `scope.userIds` where given, whose mark says adult while they hold a student's
 * place or an open former pupil's row, or says under eighteen while they hold or have left a staff post, read in one
 * query in the order of their ids; then the writer for each, so that the same function and loader decide and no other
 * place writes the mark. It writes no date of birth and changes nobody else, and a second run changes nothing.
 */
export async function undatedMarksChecked(now: Date = new Date(), scope: { userIds?: string[] } = {}): Promise<{ adults: number; minors: number }> {
  const { SCHOOL_STAFF_ROLES } = await import("./staff-records");
  const standing = { status: { in: ["ACTIVE", "SUSPENDED"] } };
  const candidates = await db.user.findMany({
    where: {
      ...(scope.userIds ? { id: { in: scope.userIds } } : {}),
      birthdate: null,
      OR: [
        { isMinor: false, memberships: { some: { ...standing, leftAt: null, role: { in: ["STUDENT", "ALUMNUS"] } } } },
        { isMinor: true, memberships: { some: { ...standing, role: { in: [...SCHOOL_STAFF_ROLES] } } } },
      ],
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  return storedMarkFollows("accounts.check", candidates.map((candidate) => candidate.id), now);
}
