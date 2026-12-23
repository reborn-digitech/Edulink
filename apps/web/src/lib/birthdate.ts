import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { AccessError } from "./tenancy";
import { audit } from "./audit";
import { notify } from "./notify";
import { schoolMark, uncheckedSchoolRefusal } from "./unchecked-school";
import { isStudentAnywhere, studiesAtAnotherSchool } from "./student-place";
import { forSchool, forUser, isInTenantTransaction } from "./tenant-context";
import { isCollegeKind, ownBirthdateRefusal, type OwnBirthdateLock } from "@edulink/contracts";
import { parseDateOnly } from "./dates";
import { birthdateBeforeFloor } from "./birthdate-rules";
import { adultCutoff } from "./adulthood";
import { ownerRoleProblem, readRoleFlags } from "./db-role-check";
import { countsUnderEighteen, markOfDate, storedMarkFollows, undatedMarksChecked } from "./under-eighteen";
import { birthdateNotOnRecord } from "./birthdate-not-on-record";
import { accountsJoinedInto, writeUnlessJoinedSince } from "./joined-since";
import { consume, OFFICE_BIRTHDATE_SAVES } from "./rate-limit";
import { ownRecordPage } from "./own-pages";
import type { ActiveContext } from "./session";
import type { TranslationKey } from "./i18n/dictionary";

/**
 * Who may write a date of birth, and when.
 *
 * The date was only ever captured at sign-up, and a mistyped or missing one
 * could not be corrected by anybody — which mattered because a parent's claim
 * is the student code AND this date. Two writers now, deliberately narrow:
 *
 *   - the SCHOOL OFFICE, for a member of its school, audited with the old
 *     and the new value and told to the person it concerns. The office holds
 *     the admission form; it is the one party that can say what the date is.
 *     Once a person is a student at any school or college, only a school's
 *     office adds or changes their date of birth (decision 0012's amendment
 *     to point 32, clause (b)). While they are a student at another school
 *     or college, the office of a school they left does not add, change or
 *     clear it: the office where they study now adds or changes it
 *     (clause (h)).
 *   - the PERSON THEMSELVES, only where they are a STUDENT NOWHERE: a teacher,
 *     a head or a member of the office, in a session of their school. At a
 *     school or college the operator has not checked, a person who is or was
 *     at another school or college here, or who has a child at one, does not
 *     enter or change their own there either (decision 0013, rule 1).
 *
 * No writer sets a person's own date of birth where they are a student
 * anywhere. Clearing is allowed for the office only: a wrong date is worse
 * than none, and "none" is something only the office should decide on the
 * family's behalf.
 *
 * Each of the two writes its date only onto an account that has not been
 * joined into another (account-merge.ts): the condition stands in the
 * statement itself, and where it touches no row nothing is written and the
 * save is asked again. And only where no account has been joined into it
 * since the writer began to ask whether the date may be written
 * (joined-since.ts): the accounts joined into it are read before the first
 * answer and again in the statement's own transaction, and where they are
 * not the same nothing is written and the save is asked again.
 */

/** A save's answer. The office's refusal past its count for a day also carries how long until a save is taken again. */
export type BirthdateResult = { ok: true } | { ok: false; errorKey: TranslationKey; retryAfterSeconds?: number };

/**
 * A typed date of birth, as the office's writer, the person's own and the invitation's read it: blank is none; otherwise a
 * real date, not in the future and not before 1900 (birthdate-rules.ts), or the key that says why not.
 */
export function checkBirthdate(dateKey: string | null): { date: Date | null } | { errorKey: TranslationKey } {
  if (dateKey === null || dateKey.trim() === "") return { date: null };
  const date = parseDateOnly(dateKey);
  if (!date) return { errorKey: "invite.useRealDate" };
  if (date.getTime() > Date.now()) return { errorKey: "invite.dateInFuture" };
  if (birthdateBeforeFloor(date)) return { errorKey: "common.birthdateBefore1900" };
  return { date };
}

/** The office sets (or clears) a member's date of birth. */
export async function setMemberBirthdate(
  ctx: ActiveContext,
  membershipId: string,
  dateKey: string | null,
): Promise<BirthdateResult> {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) throw new AccessError("access.onlyTheOfficeSetsBirthdates");

  const parsed = checkBirthdate(dateKey);
  if ("errorKey" in parsed) return { ok: false, errorKey: parsed.errorKey };

  // The member's place at this school, not left and not removed (TA-175).
  const member = await db.membership.findFirst({
    // leftAt null (TA-175, TA-204): the date is on the shared account, and a place that has been left at this school does not reach it. A former pupil's place stays open, and clause (h), below, answers for it.
    where: { id: membershipId, schoolId: ctx.schoolId, status: { not: "REMOVED" }, leftAt: null },
    select: { id: true, role: true, userId: true, user: { select: { birthdate: true, isMinor: true } } },
  });
  if (!member) return { ok: false, errorKey: "refusal.notAMemberHere" };

  const before = member.user.birthdate?.toISOString().slice(0, 10) ?? null;
  const after = parsed.date?.toISOString().slice(0, 10) ?? null;
  if (before === after) return { ok: true };
  // The accounts joined into the member's account, read before the first of the answers below (joined-since.ts).
  const joinedBefore = await accountsJoinedInto(member.userId);
  // No writer sets a person's own date of birth where they are a student anywhere (decision 0012's amendment to point
  // 32, clause (b)): this writer neither, where the place is the acting member's own, whichever place of theirs at the
  // school it is. Asked after the answer to a save of the date on file, and before the limit below.
  if (member.userId === ctx.user.id && (await isStudentAnywhere(member.userId))) return { ok: false, errorKey: "refusal.notYourOwnBirthdate" };
  // A school the operator has not checked does not set, change or clear the date of birth of a person who is or was at
  // another school or college here, or who has a child at one (decision 0013, rule 1). Asked after the answer to a save
  // of the date on file and the answer for the acting member's own date, before clause (h)'s answer below and before
  // anything is written. Every person it names is answered in one pair of sentences, a school's or a college's, that
  // say the school, or the college, has not been checked yet and that this cannot be done here, and say nothing of the
  // person.
  const unchecked = await uncheckedSchoolRefusal(ctx.schoolId, member.userId);
  if (unchecked) return { ok: false, errorKey: unchecked === "refusal.collegeNotCheckedYet" ? "refusal.collegeNotCheckedNotHere" : "refusal.schoolNotCheckedNotHere" };
  // The office of a school a person has left does not add, change or clear their date of birth while they hold a
  // student's place at another school or college: the office where they study now does this (decision 0012's amendment
  // to point 32, clause (h)). Asked of a former pupil's row, after the answer to a save of the date on file, the answer
  // for the acting member's own date and rule 1's limit above.
  if (member.role === "ALUMNUS" && (await studiesAtAnotherSchool({ userId: member.userId, schoolId: ctx.schoolId }))) {
    const school = await schoolMark(ctx.schoolId);
    if (!school.checked) return { ok: false, errorKey: school.college ? "refusal.collegeNotCheckedNotHere" : "refusal.schoolNotCheckedNotHere" };
    return { ok: false, errorKey: school.college ? "refusal.birthdateWhereTheyStudyCollege" : "refusal.birthdateWhereTheyStudy" };
  }
  // One member of the office changes one person's date of birth only so many times in a day (OFFICE_BIRTHDATE_SAVES,
  // rate-limit.ts). Counted here, after every answer above, so only for a save that is about to write: a save of the
  // date on file and a save refused above are not counted. Past the count nothing is written, logged or told, and the
  // answer carries how long until a save is taken again.
  const taken = await consume(`birthdate-set:${ctx.user.id}:${member.userId}`, OFFICE_BIRTHDATE_SAVES.limit, OFFICE_BIRTHDATE_SAVES.windowMs);
  if (!taken.allowed) return { ok: false, errorKey: "refusal.tooManyRetry", retryAfterSeconds: taken.retryAfterSeconds };

  // The mark stored on the account is stated with the date, by the rule (under-eighteen.ts): from a date written, the
  // rule's first line; where the date is cleared, the rule's answer for the person with no date of birth on record,
  // read before the statement. The writer of the mark is called after this event's row all the same.
  const mark = parsed.date ? markOfDate(parsed.date) : await countsUnderEighteen({ id: member.userId, birthdate: null, isMinor: member.user.isMinor });
  // The date is written only onto an account that has not been joined into another (the statement's own condition),
  // and only where no account has been joined into it since the reading above (joined-since.ts). Otherwise nothing is
  // written, here or below, and the office is asked to try again; a save made again reads the place as it then stands
  // and asks every answer above afresh.
  const outcome = await writeUnlessJoinedSince(member.userId, joinedBefore, (tx) =>
    tx.user.updateMany({ where: { id: member.userId, mergedIntoUserId: null }, data: { birthdate: parsed.date, isMinor: mark } }),
  );
  if (outcome !== "written") return { ok: false, errorKey: "common.tryAgain" };

  await audit({
    schoolId: ctx.schoolId,
    actorUserId: ctx.user.id,
    action: "user.birthdate.set",
    targetType: "Membership",
    targetId: member.id,
    meta: { from: before, to: after },
  });
  await storedMarkFollows("user.birthdate.set", [member.userId]);

  // Told, because a date of birth is theirs and somebody else just wrote it.
  await notify({
    userId: member.userId,
    schoolId: ctx.schoolId,
    kind: "SYSTEM",
    titleKey: "notifTitle.birthdateSet",
    bodyKey: after ? "notifBody.birthdateSet" : "notifBody.birthdateCleared",
    url: ownRecordPage(member.role),
  }).catch(() => {});

  // Nothing the telling throws reaches the office's answer: the date is written, and a failure there is logged.
  await tellCheckedSchools(member.userId, ctx.schoolId).catch((error: unknown) => {
    console.error("[birthdate] the telling of other schools failed", { userId: member.userId, error: errorName(error) });
  });

  return { ok: true };
}

/**
 * Decision 0013, rule 3: a school the operator has checked is told when another school or college changes the date of
 * birth of a pupil on its roll. The pupil's student places at other schools, not left, on the roll or paused, are read
 * under the pupil's own binding; each school is then read, and told, under its own binding: a school not checked is told
 * nothing; each of its admins is sent a notice that names the pupil and nothing of the school that made the change, and
 * its log gains one row with no actor and no address. A school that has been removed is told nothing. Best-effort and
 * never silent: a failure to read the pupil's places or name is logged and tells nobody; a failure for one school is
 * logged and stops none of the others; a failure for one of its admins is logged and stops neither the other admins nor
 * that school's row; nothing of it undoes the change. Each place is read again under its school's binding when that
 * school's turn comes: where it has by then been left or removed, or is neither on the roll nor paused, its school is
 * told nothing.
 */
async function tellCheckedSchools(userId: string, actingSchoolId: string): Promise<void> {
  let places: { id: string; schoolId: string }[];
  let name = "";
  try {
    places = await forUser(userId, () =>
      db.membership.findMany({ where: { userId, role: "STUDENT", leftAt: null, status: { in: ["ACTIVE", "SUSPENDED"] }, schoolId: { not: actingSchoolId } }, select: { id: true, schoolId: true } }),
    );
    if (places.length === 0) return;
    const person = await db.user.findUnique({ where: { id: userId }, select: { name: true, preferredName: true } });
    name = person ? (person.preferredName ?? person.name) : "";
  } catch (error) {
    console.error("[birthdate] the pupil's student places at other schools, or the pupil's name, could not be read for the telling", { userId, error: errorName(error) });
    return;
  }
  for (const place of places) {
    try {
      await forSchool(place.schoolId, async () => {
        // The place is read again now that its school's turn has come, under that school's binding and by the first
        // read's own conditions: where it is by now left or removed, or neither on the roll nor paused, its school is
        // told nothing.
        const still = await db.membership.findFirst({ where: { id: place.id, schoolId: place.schoolId, userId, role: "STUDENT", leftAt: null, status: { in: ["ACTIVE", "SUSPENDED"] } }, select: { id: true } });
        if (!still) return;
        const school = await db.school.findUnique({ where: { id: place.schoolId }, select: { verifiedAt: true, kind: true, removedAt: true } });
        if (!school?.verifiedAt || school.removedAt) return;
        const admins = await db.membership.findMany({ where: { schoolId: place.schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null }, select: { userId: true } });
        const bodyKey = isCollegeKind(school.kind) ? "notifBody.birthdateChangedElsewhereCollege" : "notifBody.birthdateChangedElsewhere";
        for (const admin of admins) {
          try {
            await notify({ userId: admin.userId, schoolId: place.schoolId, kind: "SYSTEM", titleKey: "notifTitle.birthdateChangedElsewhere", titleVars: { name }, bodyKey, url: `/admin/people?member=${place.id}` });
          } catch (error) {
            console.error("[birthdate] an admin of a checked school was not told of a changed date of birth", { schoolId: place.schoolId, adminUserId: admin.userId, error: errorName(error) });
          }
        }
        await audit({ schoolId: place.schoolId, actorUserId: null, action: "user.birthdate.changedElsewhere", targetType: "Membership", targetId: place.id, withoutAddress: true });
      });
    } catch (error) {
      console.error("[birthdate] a checked school was not told of a changed date of birth", { schoolId: place.schoolId, error: errorName(error) });
    }
  }
}

/** The gate's answer: yes; or no, with the reason and the form of its sentences where there is a reason to give. */
export type OwnBirthdateGate = { editable: true } | { editable: false; lock?: OwnBirthdateLock };

/**
 * Whether this person may enter or change their own date of birth in this session, and where not, why, in a form the
 * profile's screens read (decision 0012's amendment to point 32, clause (b); decision 0013, rule 1).
 *
 *   - No, and no reason, with no place or no school, and in a session of a role that has no profile of its own.
 *   - No, reason STUDENT, in a student's session, and in a teacher's, a head's or an office member's where the person
 *     is a student at any school or college.
 *   - No, reason SCHOOL_NOT_CHECKED, where the operator has not checked the session's school and the person is or was
 *     at another school or college here, or has a child at one. A former pupil among them with no date of birth on
 *     record, who counts as under eighteen for that reason, is also told that it is not on record (clause (h)): the
 *     answer then carries `notOnRecord`, the form of that sentence (birthdate-not-on-record.ts).
 *   - Otherwise yes: a teacher, a head or a member of the office who is a student nowhere.
 *
 * Where both reasons hold, the first is the one answered. Where a read across schools fails, the answer is no in the
 * words for a student, in the form of the session's school, and the failure is logged.
 */
export async function mayEditOwnBirthdate(ctx: ActiveContext): Promise<OwnBirthdateGate> {
  if (!ctx.membershipId || !ctx.schoolId) return { editable: false };
  const schoolId = ctx.schoolId;
  try {
    if (ctx.role === "STUDENT") return { editable: false, lock: await ownBirthdateLock(ctx.user.id, schoolId) };
    if (ctx.role !== "TEACHER" && ctx.role !== "PRINCIPAL" && ctx.role !== "ADMIN") return { editable: false };
    if (await isStudentAnywhere(ctx.user.id)) return { editable: false, lock: await ownBirthdateLock(ctx.user.id, schoolId) };
    const unchecked = await uncheckedSchoolRefusal(schoolId, ctx.user.id);
    if (unchecked) {
      const notOnRecord = await birthdateNotOnRecord("a profile", ctx.user.id, schoolId);
      return { editable: false, lock: { reason: "SCHOOL_NOT_CHECKED", college: unchecked === "refusal.collegeNotCheckedYet", afterCheck: false, ...(notOnRecord ? { notOnRecord } : {}) } };
    }
    return { editable: true };
  } catch (error) {
    console.error("[birthdate] a person's places, or a school's mark, could not be read for their own date of birth", { userId: ctx.user.id, schoolId, error: errorName(error) });
    return { editable: false, lock: { reason: "STUDENT", college: await collegeForm(schoolId), afterCheck: false } };
  }
}

/** The gate's answer as the two profile reads and the two pages carry it: `birthdateEditable`, and the reason where there is one. */
export const ownBirthdateAnswer = (gate: OwnBirthdateGate): { birthdateEditable: boolean; birthdateLock?: OwnBirthdateLock } =>
  gate.editable ? { birthdateEditable: true } : gate.lock ? { birthdateEditable: false, birthdateLock: gate.lock } : { birthdateEditable: false };

/** The form of a school's sentences, a college's or a school's; a school's where its row cannot be read. */
async function collegeForm(schoolId: string): Promise<boolean> {
  try {
    return (await schoolMark(schoolId)).college;
  } catch {
    return false;
  }
}

/**
 * THE WORDS FOR THE OWN DATE OF BIRTH OF A PERSON WHO IS A STUDENT ANYWHERE: which school's office the sentence names,
 * and whether the sentence that it can do this once Shalaghar has checked the school follows (decision 0012's amendment
 * to point 32, clauses (b) and (e)). One helper for every place that draws or tells those sentences; it is asked with
 * the reader and the school that the page, or the invitation, is of.
 *
 * The sentence names a school whose office can add or change the reader's date: one where the reader holds a place,
 * not left and not removed, of any role but a former pupil's; where rule 1's limit does not hold for the reader; and
 * whose only active member of the office is not the reader. Of those, a school where the reader studies comes
 * first, the page's own before another and then the place held longest; then the page's own school; then any other,
 * the place held longest first. Where there is none, it names the page's own school if the reader studies there, else
 * the school of the place of study held longest.
 *
 * A reader who studies nowhere and is a former pupil is answered first by the schools of their former pupil's rows, open
 * and active or paused, the row held longest first: the first of them at which rule 1's limit does not hold for the
 * reader is the school named, and no second sentence follows. Where there is none, the answer is as above.
 *
 * The second sentence follows only where no office can until a check: where the limit holds for the reader at every
 * school whose office could otherwise add or change the date, and the reader is not the only active member of the
 * office of the school named. Those are the schools at which the reader holds a place, not left and not removed, of any
 * role; a former pupil's place counts among them only while the reader is a student nowhere (clause (h)).
 *
 * The reader's places are read under their own binding, each school's mark and its office under that school's own. It
 * refuses to be asked from inside a tenant transaction's work, as the reads it rests on do.
 */
export async function ownBirthdateLock(userId: string, pageSchoolId: string): Promise<OwnBirthdateLock> {
  if (isInTenantTransaction()) throw new Error("ownBirthdateLock: asked from inside a tenant transaction's work, where its reads would run with nothing bound");
  // Every place of the reader's, not left and not removed, the one held longest first.
  const places = await forUser(userId, () =>
    db.membership.findMany({ where: { userId, leftAt: null, status: { not: "REMOVED" } }, select: { schoolId: true, role: true, status: true }, orderBy: [{ joinedAt: "asc" }, { id: "asc" }] }),
  );
  const schoolsOf = (pick: (place: (typeof places)[number]) => boolean) => [...new Set(places.filter(pick).map((place) => place.schoolId))];
  const pageFirst = (list: string[]) => [...list.filter((id) => id === pageSchoolId), ...list.filter((id) => id !== pageSchoolId)];
  const studied = pageFirst(schoolsOf((place) => place.role === "STUDENT" && (place.status === "ACTIVE" || place.status === "SUSPENDED")));
  const offices = schoolsOf((place) => place.role !== "ALUMNUS");
  const reached = schoolsOf((place) => place.role !== "ALUMNUS" || studied.length === 0);
  const marks = new Map<string, Awaited<ReturnType<typeof schoolMark>>>();
  const markOf = async (schoolId: string) => marks.get(schoolId) ?? marks.set(schoolId, await schoolMark(schoolId)).get(schoolId)!;
  const barred = async (schoolId: string) => (await uncheckedSchoolRefusal(schoolId, userId, await markOf(schoolId))) !== null;
  const onlyOffice = async (schoolId: string) =>
    places.some((place) => place.schoolId === schoolId && place.role === "ADMIN" && place.status === "ACTIVE") &&
    (await forSchool(schoolId, () => db.membership.count({ where: { schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null, userId: { not: userId } } }))) === 0;
  if (studied.length === 0) {
    for (const schoolId of schoolsOf((place) => place.role === "ALUMNUS" && (place.status === "ACTIVE" || place.status === "SUSPENDED"))) {
      if (!(await barred(schoolId))) return { reason: "STUDENT", college: (await markOf(schoolId)).college, afterCheck: false };
    }
  }
  for (const schoolId of [...new Set([...studied, ...pageFirst(offices)])]) {
    if (!(await barred(schoolId)) && !(await onlyOffice(schoolId))) return { reason: "STUDENT", college: (await markOf(schoolId)).college, afterCheck: false };
  }
  const named = studied[0] ?? pageSchoolId;
  let everyOfficeBarred = reached.length > 0;
  for (const schoolId of reached) everyOfficeBarred = everyOfficeBarred && (await barred(schoolId));
  return { reason: "STUDENT", college: (await markOf(named)).college, afterCheck: everyOfficeBarred && !(await onlyOffice(named)) };
}

/**
 * A DATE OF BIRTH TYPED ON AN INVITATION AND NOT KEPT IS TOLD TO THE PERSON (decision 0013, rule 1: "the person is told
 * that it was not kept"): one notice in the app at the invitation's school, written under that school's binding, which
 * a notice's row needs. For a person who is a student anywhere it says that only their school's office can add or
 * change the date, in the form and with the second sentence that the words for their own date of birth give
 * (ownBirthdateLock, asked with the invitation's school, as the account stands once the acceptance is written); where
 * those cannot be read, the first sentence alone, in the inviting school's form. For a person rule 1's limit names, it
 * names the inviting school by its own name. Its link is the profile of the invited role, where that role has one.
 */
export async function tellTypedBirthdateNotKept(input: { userId: string; schoolId: string; schoolName: string; role: string; reason: "STUDENT" | "SCHOOL_NOT_CHECKED" }): Promise<void> {
  let bodyKey: TranslationKey = "notifBody.birthdateNotKeptNotChecked";
  if (input.reason === "STUDENT") {
    let lock: OwnBirthdateLock;
    try {
      lock = await ownBirthdateLock(input.userId, input.schoolId);
    } catch (error) {
      console.error("[birthdate] the words for a typed date of birth not kept could not be read", { userId: input.userId, schoolId: input.schoolId, error: errorName(error) });
      lock = { reason: "STUDENT", college: await collegeForm(input.schoolId), afterCheck: false };
    }
    bodyKey = lock.afterCheck
      ? lock.college ? "notifBody.birthdateNotKeptAfterCheckCollege" : "notifBody.birthdateNotKeptAfterCheck"
      : lock.college ? "notifBody.birthdateNotKeptCollege" : "notifBody.birthdateNotKept";
  }
  const notice = { userId: input.userId, schoolId: input.schoolId, kind: "SYSTEM" as const, titleKey: "notifTitle.birthdateNotKept" as const, bodyKey, ...(input.reason === "SCHOOL_NOT_CHECKED" ? { bodyVars: { school: input.schoolName } } : {}) };
  await forSchool(input.schoolId, () =>
    input.role === "STUDENT" ? notify({ ...notice, url: "/student/profile" }) : input.role === "TEACHER" ? notify({ ...notice, url: "/teacher/profile" }) : notify(notice),
  );
}

/** A person sets their own date of birth, within the rule above: refused by the gate before anything is written. */
export async function setOwnBirthdate(ctx: ActiveContext, dateKey: string): Promise<BirthdateResult> {
  // Read first, before the gate asks anything: the accounts joined into the person's account (joined-since.ts).
  const joinedBefore = await accountsJoinedInto(ctx.user.id);
  const gate = await mayEditOwnBirthdate(ctx);
  if (!gate.editable) return { ok: false, errorKey: ownBirthdateRefusal(gate.lock ?? { reason: "STUDENT", college: ctx.schoolId ? await collegeForm(ctx.schoolId) : false, afterCheck: false }) };
  const parsed = checkBirthdate(dateKey);
  if ("errorKey" in parsed) return { ok: false, errorKey: parsed.errorKey };
  if (!parsed.date) return { ok: false, errorKey: "invite.useRealDate" };

  const current = await db.user.findUniqueOrThrow({ where: { id: ctx.user.id }, select: { id: true, birthdate: true } });
  const before = current.birthdate?.toISOString().slice(0, 10) ?? null;
  const after = parsed.date.toISOString().slice(0, 10);
  if (before === after) return { ok: true };

  // As the office's writer above: only onto an account that has not been joined into another, and only where no
  // account has been joined into it since the reading before the gate. Otherwise nothing is written and the person is
  // asked to try again.
  const mark = markOfDate(parsed.date);
  const outcome = await writeUnlessJoinedSince(current.id, joinedBefore, (tx) =>
    tx.user.updateMany({
      where: { id: current.id, mergedIntoUserId: null },
      data: {
        birthdate: parsed.date,
        isMinor: mark,
      },
    }),
  );
  if (outcome !== "written") return { ok: false, errorKey: "common.tryAgain" };
  await audit({
    schoolId: ctx.schoolId,
    actorUserId: ctx.user.id,
    action: "user.birthdate.set",
    targetType: "Membership",
    targetId: ctx.membershipId ?? undefined,
    meta: { from: before, to: after, own: true },
  });
  await storedMarkFollows("user.birthdate.set", [ctx.user.id]);
  return { ok: true };
}

/**
 * THE DAILY CHECK OF THE MARK STORED ON AN ACCOUNT (`User.isMinor`), run by the daily `accounts:tidy` job. The mark is a
 * copy of the rule's answer (under-eighteen.ts), kept for the readers that know an account alone. Every event that
 * changes what decides it writes it again; the calendar moves it too, and this check follows the calendar.
 *
 * For an account with a date of birth on record the date decides, in both directions: a pupil who has turned eighteen
 * stops counting as a child, and a dated account under eighteen whose mark says adult is marked under eighteen. Each
 * direction is read and then written one account at a time (writeDatedMarks below), on India's day.
 *
 * For an account with no date of birth the rule's other lines decide (decision 0012's amendment to point 32, clause
 * (k)): a student or a former pupil whose mark says adult is marked under eighteen, unless a staff post that counts
 * makes them an adult; a person whom such a post, held or left, makes an adult and whose mark says under eighteen is
 * marked adult. Each is decided by the rule's own function and loader and written by the one writer of the mark
 * (undatedMarksChecked). No date of birth is written and nobody else is changed; a second run changes nothing. This
 * part reads each person's places at every school, so it runs only on a connection whose role reads every school's
 * rows, the owner's, on which the jobs run (db-role-check.ts); on any other it throws UndatedMarksNotChecked, which
 * carries the counts of the dated accounts written above.
 *
 * The answer counts each direction, the accounts with no date of birth among them. The data audit's `user-minor` check
 * is exact against the rule, allowing the job's two days for a birthday.
 *
 * `scope.userIds` narrows the check to the accounts named: a test or a script hands in its own, and a run of the job
 * narrowed to schools or to accounts hands in theirs (jobs.ts); the cron checks the whole server. It stands in both
 * directions and in the read of the accounts with no date of birth.
 */
export async function refreshMinority(now: Date = new Date(), scope: { userIds?: string[] } = {}): Promise<{ adults: number; minors: number }> {
  const cutoff = adultCutoff(now);
  const only = scope.userIds ? { id: { in: scope.userIds } } : {};
  const adults = await writeDatedMarks({ ...only, isMinor: true, birthdate: { not: null, lte: cutoff } }, { isMinor: false });
  const minors = await writeDatedMarks({ ...only, isMinor: false, birthdate: { not: null, gt: cutoff } }, { isMinor: true });
  const dated = { adults, minors };
  if (ownerRoleProblem(await readRoleFlags(db)) !== null) throw new UndatedMarksNotChecked(dated);
  const undated = await undatedMarksChecked(now, scope);
  return { adults: dated.adults + undated.adults, minors: dated.minors + undated.minors };
}

/**
 * One direction of the daily check for dated accounts. The accounts the condition names are read first, taking no row;
 * each is then written by a statement of its own, in the order of the accounts' ids, which asks the condition again, so
 * that an account whose date or mark was written in between is left to that write. The check so holds one account's row
 * at a time, and none while it waits for another. The order is the one in which a joining of two accounts
 * (account-merge.ts) and the restoring of a removed school (superuser.ts) take the accounts' rows. The writes follow
 * one another, each ended before the next begins; no binding and no transaction stands around them. Answers how many
 * accounts it wrote.
 */
async function writeDatedMarks(due: Prisma.UserWhereInput, mark: { isMinor: boolean }): Promise<number> {
  const ids = (await db.user.findMany({ where: due, select: { id: true } })).map((account) => account.id).sort();
  let written = 0;
  for (const id of ids) written += (await db.user.updateMany({ where: { AND: [due, { id }] }, data: mark })).count;
  return written;
}

/**
 * Thrown by the daily check where the connection it runs on is not one whose role reads every school's rows: the part
 * for accounts with no date of birth was not run. `dated` holds the counts of the dated accounts written, which were
 * checked.
 */
export class UndatedMarksNotChecked extends Error {
  constructor(readonly dated: { adults: number; minors: number }) {
    super("refreshMinority: the connection's role is neither a superuser nor BYPASSRLS, so the accounts with no date of birth were not checked");
    this.name = "UndatedMarksNotChecked";
  }
}

/**
 * What a failure's line in the log carries of an error: its name and, for a database error, its code; never its message,
 * which can hold the call's arguments, such as a notice's title with the pupil's name.
 */
function errorName(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? `${error.name} ${code}` : error.name;
}
