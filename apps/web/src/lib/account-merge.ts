import "server-only";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { db } from "./db";
import { audit } from "./audit";
import { fakePasswordWork, verifyPassword } from "./crypto";
import { toDisplayLoginName, toLoginEmail } from "./login-name";
import { loginIdentityKey } from "./passwords";
import { consume, LOGIN_ATTEMPTS } from "./rate-limit";
import { waitingCutoff } from "./request-expiry";
import { forTenant, forUser } from "./tenant-context";
import { storedMarkFollows } from "./under-eighteen";
import type { ActiveContext } from "./session";

/**
 * Joining two accounts that belong to the same person.
 *
 * WHY THIS EXISTS, and it is a consequence of the transfer feature rather than a
 * feature in its own right. A leaving certificate travels on `studentUserId` —
 * it has to, because the receiving school can never read the issuing school's
 * rows and the child's user id is the only thing both sides share. So the moment
 * a family arrives at their new school and creates a FRESH account instead of
 * signing in with the old one, the certificate is stranded on an account nobody
 * uses, and "their previous school, on their profile" silently shows nothing.
 * `joinAsStudent` mints a new User every time it runs, so this fork is the
 * DEFAULT outcome of a transfer, not an unlucky one.
 *
 * DIRECTION: the account you are signed in to is the one that survives. It is
 * the one whose password the child actually remembers, the one their school
 * emails, and the one they will use tomorrow morning. Bringing the old life
 * forward is also fewer rows than pushing the new one back.
 *
 * AUTHORISATION IS OWNERSHIP OF BOTH, and there is deliberately no other way in.
 * No admin can do this: a school admin who could merge accounts could absorb a
 * child's account from a school they cannot otherwise see, which is precisely
 * the boundary the rest of this codebase spends its effort holding. So the proof
 * is the old account's password: you have to be able to sign in to both.
 *
 * WHAT MOVES, of what is keyed to the PERSON: memberships (and therefore, for
 * free, every mark, register, report card and enrolment hanging off them),
 * leaving certificates, guardianships, and authorship of posts, comments,
 * reactions and remark messages; and (TA-039) conversations and their
 * messages, meeting bookings, placement applications' student, SSO
 * identities, requests about their own data and the privacy notices seen. A request to join a school that is still waiting follows once
 * the joining is made (`carryWaitingRequests`). A recruiter's account, session
 * earnings and a live plan are refused by name instead
 * (`refusal.mergeHeldByPerson`). Two accounts are joined only where their
 * legal name, date of birth and PEN match (decision 0013, rule 2;
 * `joinFactsRefusal`).
 *
 * WHAT DOES NOT MOVE, each for its own reason:
 *   - Credentials — password, sessions, tokens, push subscriptions. They are
 *     how you prove you are the OLD account, and the whole point is that it
 *     stops existing.
 *   - Audit log entries. A log of who did what at the time is not improved by
 *     rewriting who did it.
 *   - Safeguarding reports. `Report.reporterUserId` is closer to a signature
 *     than to a piece of profile data, and re-attributing one is not this
 *     feature's business.
 *   - Notifications. Alerts about a school the person has left, pointing at
 *     pages they can no longer open, are noise rather than history.
 *
 * AND THE OLD ACCOUNT IS CLOSED, NOT DELETED. `User` cascades to Post, Comment,
 * Reaction and more, so deleting it would take a child's three months of class
 * bulletin posts with it — the merge would destroy exactly the history it was
 * asked to preserve. `disabledAt` stops the login, `mergedIntoUserId` records
 * where the person went, and every row still pointing at the old id still
 * resolves to a name.
 */

/* -------------------------------------------------------------------------- */
/* Types                                                                       */
/* -------------------------------------------------------------------------- */

export type MergeInput = {
  /** Email, or the bare handle a pupil was given. */
  identifier: string;
  password: string;
};

export type OtherSchool = {
  schoolId: string;
  schoolName: string;
  role: string;
  leftAt: Date | null;
  /** The school's own clock, by which the day they left is read. */
  timeZone: string;
};

/** What the confirm screen shows before anything is written. */
export type OtherAccount = {
  userId: string;
  name: string;
  loginName: string;
  schools: OtherSchool[];
  certificates: number;
  children: number;
};

/** ⚠ `errorKey` + vars, not a sentence — translated at the action boundary. */
export type MergeRefusal = {
  ok: false;
  errorKey: TranslationKey;
  errorVars?: Record<string, string | number>;
  /** Set on a rate refusal: the boundary composes "{hint}" from it. */
  retryAfterSeconds?: number;
  /**
   * Set where the two accounts' facts do not match (decision 0013, rule 2): one sentence for each fact that does not,
   * in the order legal name, date of birth, PEN, then what can be done. `dateVars` names the vars that hold a day
   * (YYYY-MM-DD), which the boundary writes in the reader's form.
   */
  parts?: MergePart[];
};
export type MergePart = { key: TranslationKey; vars?: Record<string, string>; dateVars?: string[] };
export type MergePreview = { ok: true; other: OtherAccount } | MergeRefusal;

export type MergeCounts = {
  schools: number;
  certificates: number;
  children: number;
  posts: number;
};

export type MergeResult = { ok: true; counts: MergeCounts } | MergeRefusal;

/**
 * ONE MESSAGE FOR EVERY WAY THE CREDENTIALS CAN BE WRONG.
 *
 * This form is a password prompt for an arbitrary account, so it is an
 * enumeration oracle unless every failure looks identical — no account, no
 * password set, disabled, wrong password. It is no worse than `/login`, which
 * offers the same oracle to somebody with no session at all and takes the same
 * care; it must not be worse.
 */
const GENERIC = "refusal.mergeGeneric" as const;

/* -------------------------------------------------------------------------- */
/* The three facts (decision 0013, rule 2)                                     */
/* -------------------------------------------------------------------------- */

/** What rule 2 compares of each account: the legal name, the date of birth and the PEN. */
export type JoinFacts = { name: string; birthdate: Date | null; penNumber: string | null };

/**
 * A legal name as rule 2 compares it: its NFC form, runs of white space made one space, trimmed and lower-cased. So
 * capitals, extra spaces and how the same letters are encoded are set aside, and marks and accents are not. An empty name
 * matches nothing.
 */
function comparableName(name: string): string | null {
  const plain = name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
  return plain.length > 0 ? plain : null;
}

/** A date of birth as the office's writer compares it (birthdate.ts): its day. */
const dayOf = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);

/**
 * Two accounts are joined only where their legal names are the same, their dates of birth are the same or neither has
 * one, and neither holds a PEN (decision 0013, rule 2). Answers null where all three match, or the one refusal that says
 * each of them that does not, with what can be done where something can: where either account holds a PEN, the PEN's
 * sentence alone, since correcting the name or the date would not let the two be joined. Never a PEN's digits.
 */
export function joinFactsRefusal(kept: JoinFacts, other: JoinFacts): MergeRefusal | null {
  const parts: MergePart[] = [];
  const keptName = comparableName(kept.name);
  const namesDiffer = keptName === null || keptName !== comparableName(other.name);
  if (namesDiffer) parts.push({ key: "refusal.mergeNamesDiffer", vars: { kept: kept.name, other: other.name } });
  const keptDay = dayOf(kept.birthdate);
  const otherDay = dayOf(other.birthdate);
  const datesDiffer = keptDay !== otherDay;
  if (keptDay && otherDay && datesDiffer) parts.push({ key: "refusal.mergeDatesDiffer", vars: { kept: keptDay, other: otherDay }, dateVars: ["kept", "other"] });
  else if (keptDay && !otherDay) parts.push({ key: "refusal.mergeDateOnThisOnly", vars: { kept: keptDay }, dateVars: ["kept"] });
  else if (otherDay && !keptDay) parts.push({ key: "refusal.mergeDateOnOtherOnly", vars: { other: otherDay }, dateVars: ["other"] });
  const penHere = kept.penNumber !== null;
  const penThere = other.penNumber !== null;
  if (penHere && penThere) parts.push({ key: "refusal.mergePenOnBoth" });
  else if (penHere) parts.push({ key: "refusal.mergePenOnThis" });
  else if (penThere) parts.push({ key: "refusal.mergePenOnOther" });
  if (parts.length === 0) return null;
  if (penThere) parts.push({ key: "refusal.mergePenOtherBringOver" });
  else if (penHere) parts.push({ key: "refusal.mergePenNeverJoined" });
  else parts.push({ key: "refusal.mergeOfficeMayCorrect" });
  return { ok: false, errorKey: "refusal.mergeFactsDiffer", parts };
}

/* -------------------------------------------------------------------------- */
/* Authentication of the other side                                            */
/* -------------------------------------------------------------------------- */

type Authenticated =
  | { ok: true; other: OtherAccount; schoolIds: string[] }
  | MergeRefusal;

/**
 * Verifies the old account's credentials and works out what merging would move.
 *
 * Shared by the preview and the commit, and called AGAIN by the commit rather
 * than trusting anything the preview returned. The preview hands back no token
 * and no id the caller could replay: if the password stopped being right between
 * the two screens — because somebody changed it, or because the preview was left
 * open on a shared laptop — the merge does not happen.
 */
async function authenticate(ctx: ActiveContext, input: MergeInput): Promise<Authenticated> {
  const email = toLoginEmail(input.identifier ?? "");
  if (email.length === 0 || (input.password ?? "").length === 0) {
    await fakePasswordWork();
    return { ok: false, errorKey: GENERIC };
  }

  /**
   * ⚠ A PASSWORD PROMPT FOR ANY ACCOUNT, and it had no limit at all: the login
   * form's ten-in-fifteen never saw a guess made here. Two buckets, and both
   * are charged before the lookup so an account that does not exist costs
   * exactly what one that does costs:
   *
   *   THE LOGIN'S OWN, shared with `signInWithPassword` and keyed the same
   *   way, so guesses here and guesses at the front door draw on one count.
   *
   *   THE CALLER'S, keyed on the signed-in account, so one session cannot
   *   walk a list of other people's logins ten guesses at a time.
   */
  const perLogin = await consume(`login:${loginIdentityKey(input.identifier ?? "")}`, LOGIN_ATTEMPTS.limit, LOGIN_ATTEMPTS.windowMs);
  const perCaller = await consume(`merge:${ctx.user.id}`, LOGIN_ATTEMPTS.limit, LOGIN_ATTEMPTS.windowMs);
  if (!perLogin.allowed || !perCaller.allowed) {
    return {
      ok: false,
      errorKey: "refusal.tooManyRetry",
      retryAfterSeconds: Math.max(perLogin.retryAfterSeconds, perCaller.retryAfterSeconds),
    };
  }

  const other = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      name: true,
      preferredName: true,
      email: true,
      passwordHash: true,
      disabledAt: true,
      mergedIntoUserId: true,
      isSuperuser: true,
      totpEnabledAt: true,
      birthdate: true,
      penNumber: true,
    },
  });

  // Every one of these costs a password verification's worth of time and says
  // the same thing. See GENERIC.
  if (!other?.passwordHash || other.disabledAt || other.mergedIntoUserId) {
    await fakePasswordWork();
    return { ok: false, errorKey: GENERIC };
  }

  if (!(await verifyPassword(other.passwordHash, input.password))) {
    await audit({
      actorUserId: ctx.user.id,
      action: "account.merge.failed",
      targetType: "User",
      targetId: other.id,
    });
    return { ok: false, errorKey: GENERIC };
  }

  /* -- From here the caller has PROVED they hold the other account, so the
     -- messages below can be specific: they tell somebody about an account they
     -- have just demonstrated is theirs. ------------------------------------ */

  if (other.id === ctx.user.id) {
    return {
      ok: false,
      errorKey: "refusal.mergeSameAccount",
    };
  }

  // Whoever runs the server is not a school membership and must not be absorbed
  // into one, in either direction. An operator with two accounts is a database
  // job, not a self-service form.
  if (other.isSuperuser || ctx.user.isSuperuser) {
    return { ok: false, errorKey: "refusal.mergeServerAccounts" };
  }

  // TA-034: a password alone signs in nowhere on an account with two-step sign-in, so it must not move that
  // account's roles either. Refused before anything about the account is read or said; the holder turns the
  // second step off first, which takes the code.
  if (other.totpEnabledAt) {
    return { ok: false, errorKey: "refusal.mergeTwoStep" };
  }

  /**
   * A's rows, read while bound to A.
   *
   * `forUser` is exactly the right tool and this is exactly its case: the
   * Membership policy answers "which schools does this user belong to" from
   * `app.user_id` with no school bound, which is the one question a
   * school-scoped policy cannot answer. Binding somebody else's id is
   * legitimate here and nowhere else, because the line above proved we hold
   * their password. It is a read-only binding — `app.user_id` appears in no
   * WITH CHECK in the whole schema.
   */
  const memberships = await forUser(other.id, () =>
    db.membership.findMany({
      where: { userId: other.id },
      select: { id: true, schoolId: true, role: true, leftAt: true },
    }),
  );

  const schoolIds = [...new Set(memberships.map((m) => m.schoolId))];

  const names = new Map<string, string>();
  const zones = new Map<string, string>();
  if (schoolIds.length > 0) {
    const schools = await forTenant(
      { schoolIds, userId: other.id, joinCode: null, isSuperuser: false },
      () => db.school.findMany({ where: { id: { in: schoolIds } }, select: { id: true, name: true, timezone: true } }),
    );
    for (const school of schools) zones.set(school.id, school.timezone);
    for (const school of schools) names.set(school.id, school.name);
  }

  const certificates = await forUser(other.id, () =>
    db.schoolRecord.count({ where: { studentUserId: other.id } }),
  );

  // Guardianship carries no policy — it is deliberately cross-school, see the
  // note on `studentSchoolId` in the schema — so this needs no binding.
  const children = await db.guardianship.count({
    where: { parentUserId: other.id, status: { not: "REVOKED" } },
  });

  /* -- Refusals that are about the SHAPE of the two accounts, not the
     -- credentials. Each one is a case where merging would have to guess. --- */

  const mine = await db.membership.findMany({
    where: { userId: ctx.user.id },
    select: { schoolId: true, role: true },
  });
  const mineKeys = new Set(mine.map((m) => `${m.schoolId}:${m.role}`));
  const clash = memberships.find((m) => mineKeys.has(`${m.schoolId}:${m.role}`));
  if (clash) {
    // `@@unique([userId, schoolId, role])` would refuse the move anyway; this
    // says so in words instead of as a constraint violation. It also happens to
    // be the guarantee every other move in this file leans on — two accounts
    // that share no school cannot collide on any school-scoped unique key.
    return {
      ok: false,
      errorKey: "refusal.mergeBothAtSchool",
      // `role` travels as the ENUM; the boundary swaps in the reader's role
      // label, and "the same school" is itself a key resolved there.
      errorVars: { school: names.get(clash.schoolId) ?? "", role: clash.role },
    };
  }

  // ExpertProfile is `userId @unique`, and an expert's bookings, slots and
  // mentorships are a working relationship with schools rather than a
  // membership. Moving them means deciding what happens to a booked session,
  // which is a different feature. Refuse out loud rather than half-do it.
  const expertProfiles = await db.expertProfile.count({
    where: { userId: { in: [ctx.user.id, other.id] } },
  });
  if (expertProfiles > 0) {
    return {
      ok: false,
      errorKey: "refusal.mergeExpert",
    };
  }

  /**
   * TA-039: the old account's other person-keyed rows that cannot simply follow it, refused out loud as the expert
   * profile is rather than left behind on a closed account. A recruiter's account (`userId @unique`), a payee and
   * its session earnings (money records the payouts read by person), and a paid or granted plan, whose move
   * decision 0006 lists as not built (the plan's entitlements have one writer, person-plans.ts). Everything else
   * keyed to the person moves in `mergeAccounts`.
   */
  const now = new Date();
  const [recruiter, payee, earnings, plans, passes] = await Promise.all([
    db.recruiterProfile.count({ where: { userId: other.id } }),
    db.gigPayee.count({ where: { userId: other.id } }),
    db.gigEarning.count({ where: { userId: other.id } }),
    db.entitlement.count({ where: { userId: other.id, revokedAt: null, validTo: { gt: now } } }),
    // Held by the person; the payer's side is a record of who paid, like an audit row, and stays.
    db.passOrder.count({ where: { userId: other.id } }),
  ]);
  if (recruiter + payee + earnings + plans + passes > 0) {
    return { ok: false, errorKey: "refusal.mergeHeldByPerson" };
  }

  // Decision 0013, rule 2: last, after every refusal above and so after the proof, the three facts of the two rows as
  // the database holds them; the account in use is read by its id, never from the session's copy, which holds no date
  // and no PEN.
  const kept = await db.user.findUnique({ where: { id: ctx.user.id }, select: { name: true, birthdate: true, penNumber: true } });
  if (!kept) return { ok: false, errorKey: GENERIC };
  const differ = joinFactsRefusal(kept, other);
  if (differ) return differ;

  return {
    ok: true,
    schoolIds,
    other: {
      userId: other.id,
      name: other.preferredName ?? other.name,
      loginName: toDisplayLoginName(other.email),
      certificates,
      children,
      // An ALUMNUS row rides with the pupil's own (left) membership at the same
      // school (alumni-membership.ts): one school, said once.
      schools: memberships.filter((m) => m.role !== "ALUMNUS" || !memberships.some((o) => o.schoolId === m.schoolId && o.role === "STUDENT")).map((m) => ({
        schoolId: m.schoolId,
        schoolName: names.get(m.schoolId) ?? "A school",
        role: m.role,
        leftAt: m.leftAt,
        timeZone: zones.get(m.schoolId) ?? "UTC",
      })),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Preview                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Says what a merge would do, and writes nothing.
 *
 * A CONFIRM STEP RATHER THAN ONE BUTTON, because this is the only action in the
 * app that ends an account, and because the thing most likely to go wrong is not
 * a bug — it is a parent typing the wrong child's login name. Naming the person,
 * their schools and their dates back to the reader is what catches that, and it
 * catches it before anything has moved rather than after.
 */
export async function previewMerge(ctx: ActiveContext, input: MergeInput): Promise<MergePreview> {
  const result = await authenticate(ctx, input);
  if (!result.ok) {
    return { ok: false, errorKey: result.errorKey, errorVars: result.errorVars, retryAfterSeconds: result.retryAfterSeconds, parts: result.parts };
  }
  return { ok: true, other: result.other };
}

/* -------------------------------------------------------------------------- */
/* The merge                                                                   */
/* -------------------------------------------------------------------------- */

type MergeTx = {
  membership: { updateMany(args: unknown): Promise<{ count: number }>; findMany(args: unknown): Promise<{ schoolId: string; role: string; status: string; leftAt: Date | null }[]> };
  schoolRecord: { updateMany(args: unknown): Promise<{ count: number }> };
  guardianship: {
    findMany(args: unknown): Promise<{ id: string; studentMembershipId: string }[]>;
    updateMany(args: unknown): Promise<{ count: number }>;
    deleteMany(args: unknown): Promise<{ count: number }>;
  };
  post: { updateMany(args: unknown): Promise<{ count: number }> };
  comment: { updateMany(args: unknown): Promise<{ count: number }> };
  reaction: { updateMany(args: unknown): Promise<{ count: number }> };
  remarkMessage: { updateMany(args: unknown): Promise<{ count: number }> };
  conversation: { updateMany(args: unknown): Promise<{ count: number }> };
  conversationParticipant: {
    findMany(args: unknown): Promise<{ conversationId: string }[]>;
    updateMany(args: unknown): Promise<{ count: number }>;
    deleteMany(args: unknown): Promise<{ count: number }>;
  };
  conversationMessage: { updateMany(args: unknown): Promise<{ count: number }> };
  meetingBooking: { updateMany(args: unknown): Promise<{ count: number }> };
  driveApplication: { updateMany(args: unknown): Promise<{ count: number }> };
  ssoIdentity: { updateMany(args: unknown): Promise<{ count: number }> };
  noticeSeen: {
    findMany(args: unknown): Promise<{ schoolId: string; version: string }[]>;
    updateMany(args: unknown): Promise<{ count: number }>;
    deleteMany(args: unknown): Promise<{ count: number }>;
  };
  dataRequest: {
    findMany(args: unknown): Promise<{ id: string; userId: string; schoolId: string; kind: string; aboutMembershipId: string | null; words: string; status: string }[]>;
    updateMany(args: unknown): Promise<{ count: number }>;
  };
  session: { updateMany(args: unknown): Promise<{ count: number }> };
  authToken: { deleteMany(args: unknown): Promise<{ count: number }> };
  user: {
    update(args: unknown): Promise<unknown>;
    findMany(args: unknown): Promise<(JoinFacts & { id: string; disabledAt: Date | null; mergedIntoUserId: string | null })[]>;
  };
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
};

/** Thrown inside the joining's transaction where what is read under the lock refuses it: nothing has moved. */
class JoinRefusedUnderLock extends Error {
  constructor(readonly refusal: MergeRefusal) {
    super(refusal.errorKey);
  }
}

/**
 * Does it. One transaction, bound to every school either account touches.
 *
 * ATOMIC OR NOTHING, and this one genuinely cannot be half-done. A run that
 * moved the memberships and failed before the certificates leaves a child whose
 * history is split across two accounts, one of which can no longer be signed in
 * to — strictly worse than the problem this fixes, and not something a person
 * could repair from the UI.
 *
 * `$tenantTransaction` inside `forTenant` is what makes that possible across
 * schools: the plain helper binds whatever the session says, which is ONE
 * school, and a merge is a cross-school act by definition. The ids handed to
 * `forTenant` come out of Membership and SchoolRecord rows Postgres already
 * agreed to return — never from the form — which is the documented rule for
 * using it at all.
 */
export async function mergeAccounts(ctx: ActiveContext, input: MergeInput): Promise<MergeResult> {
  const auth = await authenticate(ctx, input);
  if (!auth.ok) {
    return { ok: false, errorKey: auth.errorKey, errorVars: auth.errorVars, retryAfterSeconds: auth.retryAfterSeconds, parts: auth.parts };
  }

  const { other, schoolIds } = auth;
  const keeperId = ctx.user.id;
  const now = new Date();

  // Certificates can be issued by a school the pupil is no longer a member of —
  // that is the normal case, since a departure is what creates one — so their
  // issuing schools are read separately rather than assumed to be a subset.
  const recordSchoolIds = await forUser(other.userId, () =>
    db.schoolRecord
      .findMany({ where: { studentUserId: other.userId }, select: { schoolId: true } })
      .then((rows) => rows.map((row) => row.schoolId)),
  );

  // A guardian's conversations and meeting bookings are at the children's schools, where the guardian holds no
  // membership (TA-039): those schools are bound too. Guardianship carries no policy, so the read needs no binding.
  const guardianSchoolIds = (await db.guardianship.findMany({ where: { parentUserId: other.userId }, select: { studentSchoolId: true } })).map((row) => row.studentSchoolId);

  const bound = [...new Set([...schoolIds, ...recordSchoolIds, ...guardianSchoolIds])];

  let counts: MergeCounts;
  try {
    counts = await forTenant(
      { schoolIds: bound, userId: keeperId, joinCode: null, isSuperuser: false },
      () =>
        db.$tenantTransaction(async (rawTx) => {
          const tx = rawTx as MergeTx;

          // Judged again under the lock (decision 0013, rule 2): the two User rows are locked in the order of their ids and
          // read again. Both must still be open (the account in use may have been joined into a third in another tab), and
          // the three facts must still match; otherwise nothing moves. The lock holds off every other writer of either row
          // and every other such lock, so that no writer of a legal name, a date of birth or a PEN gets past it; it does not
          // hold off a row that only names an account, such as a notice.
          for (const id of [keeperId, other.userId].sort()) await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id} FOR NO KEY UPDATE`;
          const rows = await tx.user.findMany({ where: { id: { in: [keeperId, other.userId] } }, select: { id: true, name: true, birthdate: true, penNumber: true, disabledAt: true, mergedIntoUserId: true } });
          const keptRow = rows.find((row) => row.id === keeperId);
          const otherRow = rows.find((row) => row.id === other.userId);
          if (!keptRow || !otherRow || keptRow.disabledAt || keptRow.mergedIntoUserId || otherRow.disabledAt || otherRow.mergedIntoUserId) throw new JoinRefusedUnderLock({ ok: false, errorKey: GENERIC });
          const differ = joinFactsRefusal(keptRow, otherRow);
          if (differ) throw new JoinRefusedUnderLock(differ);

          // Counted by school, not by row: a former pupil's STUDENT and ALUMNUS memberships are one school.
          const movedRows = await tx.membership.findMany({ where: { userId: other.userId }, select: { schoolId: true, role: true, status: true, leftAt: true } });
          const movedSchools = new Set(movedRows.map((m) => m.schoolId));
          const moved = await tx.membership.updateMany({
            where: { userId: other.userId },
            data: { userId: keeperId },
          });
          const schools = { count: moved.count > 0 ? movedSchools.size : 0 };
          // The kept account's mark, stated with the move under both accounts' locks: where it holds no date of birth
          // and a student's place or an open former pupil's row comes to it, it is marked under eighteen. The writer of
          // the mark, called after the joining's rows, marks the account as the rule has it (under-eighteen.ts).
          if (!keptRow.birthdate && movedRows.some((m) => (m.role === "STUDENT" || m.role === "ALUMNUS") && m.leftAt === null && (m.status === "ACTIVE" || m.status === "SUSPENDED"))) {
            await tx.user.update({ where: { id: keeperId }, data: { isMinor: true } });
          }

          const certificates = await tx.schoolRecord.updateMany({
            where: { studentUserId: other.userId },
            data: { studentUserId: keeperId },
          });

          /**
           * Guardianships, minus the ones that would collide.
           *
           * `@@unique([parentUserId, studentMembershipId])`, and a parent who
           * linked to the same child from both of their accounts is the ordinary
           * way this happens rather than a strange one. The duplicate is dropped
           * instead of moved: after the merge it would be the same person linked
           * to the same child twice, which is a row with no meaning.
           */
          const existing = await tx.guardianship.findMany({
            where: { parentUserId: keeperId },
            select: { id: true, studentMembershipId: true },
          });
          const held = existing.map((row) => row.studentMembershipId);
          if (held.length > 0) {
            await tx.guardianship.deleteMany({
              where: { parentUserId: other.userId, studentMembershipId: { in: held } },
            });
          }
          const children = await tx.guardianship.updateMany({
            where: { parentUserId: other.userId },
            data: { parentUserId: keeperId },
          });

          /**
           * Authorship. Bulletin decides "is this mine?" on `authorUserId`, so
           * without this a child's own posts stop being theirs the day they merge
           * — they could not edit or delete their own work, and the app would
           * quietly disagree with itself about who wrote it.
           *
           * Safe from unique collisions because `authenticate` has already
           * refused any pair of accounts sharing a school, and every unique key
           * here (`Reaction`'s postId+userId+kind) is school-scoped.
           */
          const posts = await tx.post.updateMany({
            where: { authorUserId: other.userId },
            data: { authorUserId: keeperId },
          });
          await tx.comment.updateMany({
            where: { authorUserId: other.userId },
            data: { authorUserId: keeperId },
          });
          await tx.reaction.updateMany({
            where: { userId: other.userId },
            data: { userId: keeperId },
          });
          await tx.remarkMessage.updateMany({
            where: { authorUserId: other.userId },
            data: { authorUserId: keeperId },
          });

          /**
           * TA-039: the rest of what is keyed to the PERSON. Left on the closed account, a parent's conversations
           * vanished from the kept account's list and a teacher's reply reached nobody, a meeting booked was
           * nobody's, a college student's placement notices went to a closed id, and a Google sign-in on the old
           * account was refused as disabled.
           *
           * Conversations: a room both accounts are in keeps the kept account's place; the rest move. Their pair
           * key names the old id, so it is cleared and the room is keyed again, with the kept id, the first time
           * it is opened (conversations.ts keys an unkeyed room on the way past).
           */
          const shared = (await tx.conversationParticipant.findMany({ where: { userId: keeperId }, select: { conversationId: true } })).map((row) => row.conversationId);
          if (shared.length > 0) {
            await tx.conversationParticipant.deleteMany({ where: { userId: other.userId, conversationId: { in: shared } } });
          }
          await tx.conversation.updateMany({ where: { pairKey: { not: null }, participants: { some: { userId: other.userId } } }, data: { pairKey: null } });
          await tx.conversationParticipant.updateMany({ where: { userId: other.userId }, data: { userId: keeperId } });
          await tx.conversationMessage.updateMany({ where: { authorUserId: other.userId }, data: { authorUserId: keeperId } });
          await tx.meetingBooking.updateMany({ where: { parentUserId: other.userId }, data: { parentUserId: keeperId } });
          // The application itself rides on the membership, which has moved; the person it notifies follows.
          await tx.driveApplication.updateMany({ where: { studentUserId: other.userId }, data: { studentUserId: keeperId } });
          await tx.ssoIdentity.updateMany({ where: { userId: other.userId }, data: { userId: keeperId } });
          // Which privacy notice they saw, and what they asked about their own data (26 Dec 2026). Two accounts of one guardian
          // can be at one college without a membership there, so both can collide: a notice both saw is one notice, and an open
          // request that the kept account has open in the same words stays on the closed account, where the office still answers it.
          const seen = await tx.noticeSeen.findMany({ where: { userId: keeperId }, select: { schoolId: true, version: true } });
          if (seen.length > 0) await tx.noticeSeen.deleteMany({ where: { userId: other.userId, OR: seen } });
          await tx.noticeSeen.updateMany({ where: { userId: other.userId }, data: { userId: keeperId } });
          const asked = await tx.dataRequest.findMany({ where: { userId: { in: [keeperId, other.userId] } }, select: { id: true, userId: true, schoolId: true, kind: true, aboutMembershipId: true, words: true, status: true } });
          const open = (r: { schoolId: string; kind: string; aboutMembershipId: string | null; words: string }) => `${r.schoolId}:${r.kind}:${r.aboutMembershipId ?? ""}:${r.words}`;
          const openAlready = new Set(asked.filter((r) => r.userId === keeperId && r.status === "OPEN").map(open));
          await tx.dataRequest.updateMany({ where: { id: { in: asked.filter((r) => r.userId === other.userId && !(r.status === "OPEN" && openAlready.has(open(r)))).map((r) => r.id) } }, data: { userId: keeperId } });

          // The old account stops being a way in, in the same breath as it stops
          // being a person. Sessions revoked and tokens destroyed, so a magic
          // link already sitting in an inbox is dead too.
          await tx.session.updateMany({
            where: { userId: other.userId, revokedAt: null },
            data: { revokedAt: now },
          });
          await tx.authToken.deleteMany({ where: { userId: other.userId } });

          await tx.user.update({
            where: { id: other.userId },
            data: { disabledAt: now, mergedIntoUserId: keeperId, mergedAt: now },
          });

          return {
            schools: schools.count,
            certificates: certificates.count,
            children: children.count,
            posts: posts.count,
          };
        }),
    );
  } catch (error) {
    if (error instanceof JoinRefusedUnderLock) return error.refusal;
    throw error;
  }

  /**
   * Audited once per school, and once with none.
   *
   * A merge is the only ordinary action that reaches into more than one school
   * at a time, and each of those schools has a Safety Centre whose whole job is
   * to show what happened to its own people. An entry filed under no school
   * would be invisible to every one of them.
   */
  for (const schoolId of bound) {
    await audit({
      schoolId,
      actorUserId: keeperId,
      action: "account.merge",
      targetType: "User",
      targetId: other.userId,
      meta: { mergedFrom: other.loginName, counts },
    });
  }
  await audit({
    actorUserId: keeperId,
    action: "account.merge",
    targetType: "User",
    targetId: other.userId,
    meta: { counts },
  });

  // The mark stored on the kept account follows the rule once the places have moved (under-eighteen.ts).
  await storedMarkFollows("account.merge", [keeperId]);

  // The joining is made. The other account's requests to join that are still waiting follow it, in a transaction of
  // their own (below). Where that cannot be done the joining stands and answers as made, and such a request is passed on
  // when it is approved (join-requests.ts, admit).
  await carryWaitingRequests(other.userId, keeperId).catch((error) => console.error("[mergeAccounts] the waiting requests to join were not carried", error));

  return { ok: true, counts };
}

/**
 * Carries the other account's requests to join that are still waiting to the
 * account kept, once the joining has been made.
 *
 * A TRANSACTION OF ITS OWN, AFTER THE JOINING'S. A request is filed in the
 * school it asks, where the account that asked need hold no place. The
 * joining's own transaction is bound to the other account's schools and to no
 * other, and what it moves by the account alone rests on that. So the
 * requests' schools are bound here, for these statements alone: read out of
 * the other account's own JoinRequest rows while bound to it, as the joining
 * reads its places, they are ids the database returned and never the form's.
 *
 * ONE REQUEST WAITS FOR A PERSON, A SCHOOL AND A CLASS (the index
 * JoinRequest_one_pending of the table's migration; the model in
 * schema.prisma does not list it), whatever its age. A person who asked the
 * same school and class from both accounts has asked once: the kept account's
 * own request stands and the other account's is removed. One exception: where
 * the kept account's own is past its thirty days and the other account's is
 * not, its own stops waiting, as it would at a new ask (join-requests.ts,
 * requestToJoin), and the other's is carried.
 *
 * ONLY A REQUEST STILL WAITING. One already decided, or marked as expired,
 * stays where it is; and each write asks again, in the statement itself, that
 * its request is still waiting, so that one a decision takes while this runs
 * is left to that decision.
 */
async function carryWaitingRequests(otherId: string, keeperId: string): Promise<void> {
  const asked = await forUser(otherId, () =>
    db.joinRequest.findMany({ where: { userId: otherId, status: "PENDING" }, select: { schoolId: true } }),
  );
  const schoolIds = [...new Set(asked.map((row) => row.schoolId))];
  if (schoolIds.length === 0) return;
  const now = new Date();
  const cutoff = waitingCutoff(now);
  await forTenant({ schoolIds, userId: keeperId, joinCode: null, isSuperuser: false }, () =>
    db.$tenantTransaction(async (rawTx) => {
      const tx = rawTx as typeof db;
      const select = { id: true, schoolId: true, classId: true, createdAt: true } as const;
      const theirs = await tx.joinRequest.findMany({ where: { userId: otherId, status: "PENDING" }, select });
      const own = await tx.joinRequest.findMany({ where: { userId: keeperId, status: "PENDING", schoolId: { in: schoolIds } }, select });
      for (const request of theirs) {
        const mine = own.find((row) => row.schoolId === request.schoolId && row.classId === request.classId);
        if (!mine) continue;
        if (mine.createdAt < cutoff && request.createdAt >= cutoff) {
          await tx.joinRequest.updateMany({ where: { id: mine.id, status: "PENDING" }, data: { status: "EXPIRED", decidedAt: now } });
        } else {
          await tx.joinRequest.deleteMany({ where: { id: request.id, status: "PENDING" } });
        }
      }
      await tx.joinRequest.updateMany({ where: { userId: otherId, status: "PENDING" }, data: { userId: keeperId } });
    }),
  );
}
