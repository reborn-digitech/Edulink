"use server";

import { db } from "@/lib/db";
import { hashPassword, hashToken, passwordProblems } from "@/lib/crypto";
import { createSession, getSession, revokeAllAccess } from "@/lib/session";
import { signInWithPassword } from "@/lib/auth-login";
import { acceptInviteSchema, fieldErrors, type FieldErrors } from "@/lib/validation";
import { studentCode } from "@/lib/codes";
import { audit } from "@/lib/audit";
import { forJoinCode, forSchool } from "@/lib/tenant-context";
import { syncStandinGuardian } from "@/lib/standin-guardian";
import { tellAdultStudentOfNewGuardian } from "@/lib/guardianship";
import { markOfDate, markOfNewAccount, storedMarkFollows } from "@/lib/under-eighteen";
import { checkBirthdate, tellTypedBirthdateNotKept } from "@/lib/birthdate";
import { isStudentAnywhere } from "@/lib/student-place";
import { uncheckedSchoolLimitHolds } from "@/lib/unchecked-school";
import { accountsJoinedInto, sameAccounts } from "@/lib/joined-since";
import { writeJson } from "@/lib/json";
import { ROLE_HOME, type Role } from "@/lib/constants";
import { consumeByCaller, retryHintKey, INVITE_ACCEPTS } from "@/lib/rate-limit";
import { getT, getLocale } from "@/lib/i18n/server";
import { syncGradeLevel } from "@/lib/grade-level";
import { closeAlumnus } from "@/lib/alumni-membership";
import { closeLeavingRecord } from "@/lib/school-record";
import { cookies } from "next/headers";
import { twoFactorChallengeFor, twoFactorCookieOptions, TWO_FACTOR_COOKIE } from "@/lib/two-factor";

/** `twoFactor`: the invitation is accepted and the authenticator's code is asked next, at redirectTo (QA-21). */
export type AcceptState = { ok: boolean; errors: FieldErrors; redirectTo?: string; twoFactor?: boolean };

/**
 * A reclaimed account keeps nothing of whoever set it up before the mailbox
 * was proved — their second step included (QA-21, 24 Oct 2026): it would
 * otherwise stand between the address's real owner and the account, asking
 * for a code from somebody else's phone.
 */
const CLEAR_SECOND_STEP = { totpSecretEnc: null, totpPendingEnc: null, totpEnabledAt: null, totpRecoveryHashes: [], totpLastStep: null };

/**
 * THE SECOND STEP STANDS HERE TOO (QA-21, 24 Oct 2026). The holder's password
 * (or the reclaim) proves who is accepting, exactly as the login's first step
 * does — and an account with two-step sign-in on was then handed a session on
 * that alone, where the login, a sign-in link and SSO all stop for the code.
 * So the session is minted only after it: the invitation is accepted (that is
 * the owner's to do, and the password proved the owner), the account's last
 * context is pointed at the school or the family it just joined, and the
 * challenge rides the same five-minute cookie to /login/code, whose action
 * mints the session there. A person who arrived signed in as the holder
 * already passed the step for that session and is not asked again.
 */
async function sessionOrSecondStep(userId: string, context: { schoolId: string | null; role: Role }, alreadySignedIn: boolean): Promise<AcceptState> {
  if (!alreadySignedIn) {
    const challenge = await twoFactorChallengeFor(userId, "invite");
    if (challenge) {
      await db.user.update({ where: { id: userId }, data: { lastRole: context.role, lastSchoolId: context.schoolId } });
      (await cookies()).set(TWO_FACTOR_COOKIE, challenge, twoFactorCookieOptions());
      return { ok: true, errors: {}, redirectTo: "/login/code", twoFactor: true };
    }
  }
  await createSession(userId, { schoolId: context.schoolId, role: context.role });
  return { ok: true, errors: {}, redirectTo: ROLE_HOME[context.role] };
}

/**
 * Accepts an invitation and creates (or links) the account.
 *
 * The token is the only credential here, so it is checked the same way a
 * session is: looked up by hash, and re-validated for status and expiry inside
 * the same transaction that consumes it. Two people clicking the same link
 * cannot both get a membership.
 */
export async function acceptInvite(input: unknown): Promise<AcceptState> {
  const t = await getT();
  // The language they accepted in. See the note in register/actions.ts.
  const locale = await getLocale();
  const parsed = acceptInviteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error, t) };

  const { token, name, password, title, bio, subjects, birthdate } = parsed.data;

  /**
   * NOT ABOUT GUESSING THE TOKEN — it is 32 random bytes, brute force is
   * infeasible, and a rate limit would not be what stopped it. It is about the
   * same thing the signup limits are: this endpoint creates accounts and joins
   * them to a school, and an endpoint that does that should not be free to call
   * in a loop.
   */
  const gate = await consumeByCaller("invite-accept", INVITE_ACCEPTS);
  if (!gate.allowed) {
    return {
      ok: false,
      errors: {
        _form: (() => {
          const h = retryHintKey(gate.retryAfterSeconds);
          return t("invite.tooManyAttempts", { when: t(h.key, h.vars) });
        })(),
      },
    };
  }

  // The token opens exactly its own invitation and nothing else — including
  // not the school it belongs to, whose row the token does not name. So the
  // school is read in a second pass, scoped by the id the invitation gives us.
  const invite = await forJoinCode(hashToken(token), () =>
    db.invite.findUnique({ where: { tokenHash: hashToken(token) } }),
  );

  if (!invite || invite.status !== "PENDING") {
    return { ok: false, errors: { _form: t("invite.noLongerValid") } };
  }
  if (invite.expiresAt.getTime() < Date.now()) {
    await db.invite.update({ where: { id: invite.id }, data: { status: "EXPIRED" } });
    return {
      ok: false,
      errors: { _form: t("invite.expired") },
    };
  }

  const school = await forSchool(invite.schoolId, () =>
    db.school.findUniqueOrThrow({ where: { id: invite.schoolId }, select: { name: true, removedAt: true } }),
  );
  // TA-174: a school the operator has removed takes nobody in, whatever invitation is still out. Removal revokes the
  // pending ones; this refuses one that escaped it, the same answer as a withdrawn invitation.
  if (school.removedAt) {
    return { ok: false, errors: { _form: t("invite.noLongerValid") } };
  }

  const email = invite.email?.toLowerCase() ?? null;
  if (!email) {
    return { ok: false, errors: { _form: t("invite.noEmailAttached") } };
  }

  /**
   * WHO ALREADY HOLDS THIS ADDRESS, which decides whether a password is wanted
   * at all — and is the difference between joining a school and TRANSFERRING to
   * one.
   *
   * `acceptInvite` has always attached a membership to an existing account
   * rather than minting a second one, which is what makes an invitation the
   * transfer path that does not fork: the leaving certificate is already on
   * this user id and there is nothing to merge. What was wrong was the
   * conversation around it — the form asked for a password and the code below
   * kept the existing one, so the answer went nowhere. Silently. A child found
   * out weeks later, when the session had gone.
   *
   * Telling the holder of the token that this address has an account is not an
   * enumeration oracle: the token was emailed to that address, so whoever is
   * reading it already controls the mailbox.
   */
  const holder = await db.user.findUnique({
    where: { email },
    select: { id: true, passwordHash: true, emailVerifiedAt: true },
  });

  /**
   * ⚠ AN ACCOUNT THAT NEVER PROVED ITS ADDRESS IS NOT YET ANYBODY'S. A parent's
   * sign-up and a school's registration create the row before the
   * verification mail is opened, so anyone can hold an account under any
   * address — a head teacher's, say — and wait. The invitation the school
   * then sends to that address used to land on the waiting account: the
   * membership attached to it, the password on it stayed, and whoever set
   * that password was now staff. So an invitation that meets an unverified
   * holder RECLAIMS it: the link proves the mailbox, which the password
   * never did. The old hash is discarded, every session, token and push
   * registration goes, a fresh password is required here, and the address is
   * marked verified. What was on the account — a child linked, a profile —
   * stays with the person who can read the mail.
   */
  const reclaims = holder !== null && holder.emailVerifiedAt === null;
  const keepsExistingPassword = Boolean(holder?.passwordHash) && !reclaims;
  // Whoever arrived signed in as the holder passed that session's second step already (QA-21).
  let signedInAsHolder = false;

  if (keepsExistingPassword) {
    /**
     * PROOF THAT THIS IS THE ACCOUNT'S OWNER, not merely the mailbox's reader.
     * Accepting used to sign the existing account in for a fortnight on the
     * strength of the emailed link alone — a link a mail scanner, a shared
     * inbox or a forwarded message also holds. The holder either arrived
     * signed in as themselves (the /join page's "open my invitation" does
     * exactly that) or types the password they already use, through the
     * login's own check with its own limit. Nothing about that password
     * changes; the field is a proof, not a choice.
     */
    const current = await getSession();
    signedInAsHolder = current !== null && current.user.id === holder!.id;
    if (!signedInAsHolder) {
      if (!password) {
        const words = t("invite.enterYourPassword");
        return { ok: false, errors: { _form: words, password: words } };
      }
      const check = await signInWithPassword(email, password);
      // A right password to an outside account the operator closed (G4-28) still proves the person: the invite
      // gives them a school, a way in of its own.
      if (!check.ok && check.reason !== "closed") {
        if (check.reason === "rate") {
          const h = retryHintKey(check.retryAfterSeconds);
          return { ok: false, errors: { _form: t("invite.tooManyAttempts", { when: t(h.key, h.vars) }) } };
        }
        const words = t("invite.wrongPassword");
        return { ok: false, errors: { _form: words, password: words } };
      }
    }
  }

  if (!keepsExistingPassword) {
    if (!password) {
      return { ok: false, errors: { password: (await getT())("invite.choosePassword") } };
    }
    const problems = passwordProblems(password, [name, invite.email ?? "", school.name]);
    if (problems.length > 0) return { ok: false, errors: { password: (await getT())(problems[0]!) } };
  }

  /**
   * The birthday, validated here rather than trusted or silently dropped.
   *
   * A date the person typed that we cannot read is refused — quietly storing
   * null would put them on no calendar and give a guardian nothing to claim
   * against, and they would never find out why. A date that can be read is
   * kept by a new account (a parent's invitation asks for none and writes
   * none). On an account the address already has, it is written only where
   * the two questions below let it be, and, where the address was proved
   * before, only where the account holds no date; where the questions stop a
   * date that would otherwise have been written, and it differs from the date
   * on the account, the person is told in the app.
   */
  let birthDate: Date | null = null;
  if (birthdate && birthdate.trim().length > 0) {
    // As the office's writer and the person's own read it (src/lib/birthdate.ts): a real date, not in the future, not before 1900.
    const checked = checkBirthdate(birthdate);
    if ("errorKey" in checked) return { ok: false, errors: { birthdate: (await getT())(checked.errorKey) } };
    birthDate = checked.date;
  }

  // A DATE TYPED FOR AN ACCOUNT THAT EXISTS IS KEPT ONLY WHERE THE PERSON MAY ENTER THEIR OWN. Once a person is a student
  // at any school or college, only a school's office adds or changes their date of birth (decision 0012's amendment to
  // point 32, clause (b)); and at a school or college the operator has not checked, a person who is or was at another
  // school or college here, or who has a child at one, does not enter their own, not even on the form on which they
  // accept its invitation (decision 0013, rule 1). Asked here, after the typed date is read and before the
  // transaction, of the account found at the address above: each question binds itself, and neither can be asked
  // inside the transaction. Where both hold, the first is the reason given.
  let notKept: "STUDENT" | "SCHOOL_NOT_CHECKED" | null = null;
  // The accounts joined into that account, read before the first of the two questions (joined-since.ts).
  let joinedBefore: string[] | null = null;
  if (birthDate && holder && invite.role !== "PARENT") {
    try {
      joinedBefore = await accountsJoinedInto(holder.id);
      if (await isStudentAnywhere(holder.id)) notKept = "STUDENT";
      else if (await uncheckedSchoolLimitHolds(invite.schoolId, holder.id)) notKept = "SCHOOL_NOT_CHECKED";
    } catch (error) {
      console.error("[acceptInvite] the questions on a typed date of birth could not be asked", error instanceof Error ? error.name : "unknown");
      return { ok: false, errors: { _form: t("invite.couldNotComplete") } };
    }
  }
  // The typed date as an account that exists may take it: none where it is not kept. A new account takes it, on any
  // invitation but a parent's, which writes none.
  const keptDate = notKept === null ? birthDate : null;

  // The mark this acceptance states for an account that exists, in its own transaction (under-eighteen.ts): from the
  // date the account takes, by the rule's first line; with none taken and none on record, an account given a pupil's
  // place is marked under eighteen, and no other such account's mark is stated. A date which is not kept states the
  // mark as an invitation with no date typed does. A new account states its mark where it is made, below. The writer
  // of the mark, called after the acceptance's row, then marks the account as the rule has it.
  const minorFromKept: boolean | null = keptDate ? markOfDate(keptDate) : null;
  const minorFlag = (storedBirthdate: Date | null): { isMinor?: boolean } =>
    minorFromKept !== null ? { isMinor: minorFromKept } : !storedBirthdate && invite.role === "STUDENT" ? { isMinor: true } : {};

  const role = invite.role as Role;
  // For a holder proving themselves the password is theirs already and is
  // never re-hashed; for a new or reclaimed account it is the one being set.
  const passwordHash = password && !keepsExistingPassword ? await hashPassword(password) : null;

  let userId: string;

  // A PARENT invitation links a family to a child: a guardianship, never a
  // membership. Accepting IS the consent — the office vouched, the parent
  // agreed — so the consents are stamped here the way a claim stamps them.
  if (role === "PARENT") {
    if (!invite.studentMembershipId) return { ok: false, errors: { _form: t("invite.invalidBody") } };
    try {
      userId = await forSchool(invite.schoolId, () =>
        db.$tenantTransaction(async (rawTx) => {
          const tx = rawTx as typeof db;
          const fresh = await tx.invite.findUnique({ where: { id: invite.id }, select: { status: true } });
          if (fresh?.status !== "PENDING") throw new Error("ALREADY_USED");

          const existing = await tx.user.findUnique({ where: { email }, select: { id: true, passwordHash: true, emailVerifiedAt: true } });
          let user = existing;
          if (!user) {
            if (!passwordHash) throw new Error("NEEDS_PASSWORD");
            user = await tx.user.create({
              data: { email, name, passwordHash, emailVerifiedAt: new Date(), prefs: writeJson({ theme: "system", locale }) },
              select: { id: true, passwordHash: true, emailVerifiedAt: true },
            });
          } else if (!user.emailVerifiedAt) {
            // The reclaim, re-decided inside the transaction. See above.
            if (!passwordHash) throw new Error("NEEDS_PASSWORD");
            await tx.user.update({ where: { id: user.id }, data: { passwordHash, emailVerifiedAt: new Date(), ...CLEAR_SECOND_STEP } });
            await revokeAllAccess(user.id, { tokens: true, client: tx });
          } else if (!user.passwordHash && passwordHash) {
            await tx.user.update({ where: { id: user.id }, data: { passwordHash, emailVerifiedAt: new Date() } });
          }

          const pupil = await tx.membership.findFirst({
            where: { id: invite.studentMembershipId!, schoolId: invite.schoolId, role: "STUDENT" },
            select: { id: true, schoolId: true },
          });
          if (!pupil) throw new Error("ALREADY_USED");

          await tx.guardianship.upsert({
            where: { parentUserId_studentMembershipId: { parentUserId: user.id, studentMembershipId: pupil.id } },
            create: {
              parentUserId: user.id,
              studentMembershipId: pupil.id,
              studentSchoolId: pupil.schoolId,
              relation: invite.relation ?? "PARENT",
              status: "ACTIVE",
              consentSharingAt: new Date(),
              consentNotificationsAt: new Date(),
            },
            update: { status: "ACTIVE", relation: invite.relation ?? "PARENT", consentSharingAt: new Date() },
          });

          await tx.invite.update({
            where: { id: invite.id },
            data: { status: "ACCEPTED", acceptedAt: new Date(), acceptedByUserId: user.id },
          });
          return user.id;
        }),
      );
    } catch (error) {
      if (error instanceof Error && error.message === "ALREADY_USED") {
        return { ok: false, errors: { _form: t("invite.alreadyUsed") } };
      }
      if (error instanceof Error && error.message === "NEEDS_PASSWORD") {
        return { ok: false, errors: { password: t("invite.choosePassword") } };
      }
      console.error("[acceptInvite parent]", error);
      return { ok: false, errors: { _form: t("invite.couldNotComplete") } };
    }

    await audit({
      schoolId: invite.schoolId,
      actorUserId: userId,
      action: "parent.link.accept",
      targetType: "Membership",
      targetId: invite.studentMembershipId,
      meta: { inviteId: invite.id, reclaimed: reclaims },
    });
    // The mark stored on the guardian's account follows the rule once the link stands (under-eighteen.ts).
    await storedMarkFollows("parent.link.accept", [userId]);
    // A real guardian now exists; the school's stand-in steps aside.
    await syncStandinGuardian({
      schoolId: invite.schoolId,
      studentMembershipId: invite.studentMembershipId,
      actorUserId: userId,
    }).catch((error) => console.error("[acceptInvite parent] standin sync failed", error));
    // An adult at a college is told of a guardian the office's invitation linked to them (TA-555): the guardian sees
    // nothing until the student shares it, and the student can end the link.
    await tellAdultStudentOfNewGuardian({ schoolId: invite.schoolId, studentMembershipId: invite.studentMembershipId, guardianUserId: userId }).catch((error) =>
      console.error("[acceptInvite parent] student notice failed", error),
    );

    return sessionOrSecondStep(userId, { schoolId: null, role: "PARENT" }, signedInAsHolder);
  }

  let typedDateNotKept = false;
  try {
    // Bound to the school the invitation is for, and through
    // `$tenantTransaction` — the callback of a plain `db.$transaction` gets a
    // raw client that sets no tenant, so the membership INSERT is refused. There
    // is no session yet; the invite is what names the school.
    const done = await forSchool(invite.schoolId, () =>
      db.$tenantTransaction(async (rawTx) => {
        const tx = rawTx as typeof db;
      // Re-read inside the transaction: between the checks above and here,
      // another tab may have consumed it.
      const fresh = await tx.invite.findUnique({
        where: { id: invite.id },
        select: { status: true },
      });
      if (fresh?.status !== "PENDING") throw new Error("ALREADY_USED");

      const existing = await tx.user.findUnique({
        where: { email },
        select: { id: true },
      });
      // A TYPED DATE IS WRITTEN ONLY ONTO THE ACCOUNT IT WAS ASKED ABOUT, OR ONTO AN ACCOUNT MADE HERE. Where a date
      // was typed and an account read here is not the one the questions above were asked of, nothing is written and
      // the person is asked to try again; the next try asks about the account the address then has. Where none is
      // read here, an account made below keeps the typed date.
      if (birthDate && existing && existing.id !== (holder?.id ?? null)) throw new Error("ACCOUNT_CHANGED");

      // THE ACCOUNT'S ROW FIRST, where the address already has an account: locked before the person's place is read or
      // written, as the approval of a request to join, an intake row, an admission, the undo of a leaving and a joining
      // of two accounts lock it. The lock holds off every other
      // writer of the account's row and every other such lock; it holds off no row that only names the account. An
      // account made here, below, takes no such lock. Under the lock the account is read again, and what follows
      // decides on that reading. An account that has been joined into another, or closed, is given no place: nothing
      // is written, and the invitation is answered as one no longer valid.
      let user: { id: string; passwordHash: string | null; emailVerifiedAt: Date | null } | null = null;
      // Whether a typed date was not written where it otherwise would have been, and differs from the date on the account.
      let dropped = false;
      // The person's place of the invited role at this school, as read under the account's lock.
      let place: { id: string; status: string; leftAt: Date | null } | null = null;
      if (existing) {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${existing.id} FOR NO KEY UPDATE`;
        const held = await tx.user.findUnique({
          where: { id: existing.id },
          select: { id: true, passwordHash: true, emailVerifiedAt: true, disabledAt: true, mergedIntoUserId: true },
        });
        if (!held) throw new Error("ACCOUNT_CHANGED");
        if (held.disabledAt || held.mergedIntoUserId) throw new Error("ACCOUNT_CLOSED");
        // A TYPED DATE IS KEPT ONLY WHERE NO ACCOUNT HAS BEEN JOINED INTO THE ACCOUNT SINCE THE QUESTIONS ABOVE WERE
        // ASKED: the accounts joined into it, read before the first question, are read again here under the account's
        // lock, which a joining takes before it moves a place. Where they are not the same nothing is written and the
        // person is asked to try again; the next try asks its questions of the account as it then stands.
        if (keptDate && (!joinedBefore || !sameAccounts(joinedBefore, await accountsJoinedInto(existing.id, tx)))) throw new Error("ACCOUNT_CHANGED");
        // A PAUSE STANDS UNTIL THE OFFICE LIFTS IT. A person whose access the school has paused, in the invited role or
        // in any other role they hold here and have not left, is refused before anything is written: lifting a pause is
        // the office's own act, with its own row in the school's log (membership.reinstate). The invitation stays
        // pending, and can be accepted once the office has restored the person's access. A place that has been left is
        // no pause on the roll: it is taken back below, whatever its status.
        const places = await tx.membership.findMany({
          where: { userId: existing.id, schoolId: invite.schoolId },
          select: { id: true, role: true, status: true, leftAt: true },
        });
        if (places.some((p) => p.status === "SUSPENDED" && p.leftAt === null)) throw new Error("PAUSED");
        place = places.find((p) => p.role === invite.role) ?? null;
        user = held;
      }

      if (!user) {
        // Re-checked inside the transaction, so a decision made a moment ago
        // outside it cannot leave us creating an account with a null hash.
        if (!passwordHash) throw new Error("NEEDS_PASSWORD");
        user = await tx.user.create({
          data: {
            email,
            name,
            passwordHash,
            // Clicking a link we emailed proves control of the address.
            emailVerifiedAt: new Date(),
            bio: bio || null,
            birthdate: birthDate,
            // The mark a new account states (under-eighteen.ts): the rule's answer for the invited role, from the date
            // where one is typed and, with none, under eighteen for a pupil and adult for anyone else.
            isMinor: markOfNewAccount(birthDate, invite.role === "STUDENT" ? "STUDENT" : "STAFF"),
            prefs: writeJson({ theme: "system", locale }),
          },
          select: { id: true, passwordHash: true, emailVerifiedAt: true },
        });
      } else if (!user.emailVerifiedAt) {
        // The reclaim, re-decided inside the transaction: whoever set the
        // password on this never-verified account is not known to be the
        // person reading the mail. Fresh password, everything else out.
        if (!passwordHash) throw new Error("NEEDS_PASSWORD");
        const dated = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { birthdate: true } });
        if (birthDate && !keptDate && dated.birthdate?.getTime() !== birthDate.getTime()) dropped = true;
        await tx.user.update({
          where: { id: user.id },
          data: { passwordHash, emailVerifiedAt: new Date(), ...CLEAR_SECOND_STEP, ...(keptDate ? { birthdate: keptDate } : {}), ...(bio ? { bio } : {}), ...minorFlag(dated.birthdate) },
        });
        await revokeAllAccess(user.id, { tokens: true, client: tx });
      } else {
        // An existing account. The page still ASKED for a date of birth and a
        // bio, and used to validate both and then write neither — every
        // transferring pupil's birthday was lost on the way in, and a parent
        // needs exactly that date to claim them. Fill what is empty; never
        // overwrite what the person already set elsewhere. A date this account
        // may not take (above) is not written; where the account holds no
        // date, the person is told that it was not kept.
        const profile = await tx.user.findUniqueOrThrow({
          where: { id: user.id },
          select: { birthdate: true, bio: true },
        });
        const data: { passwordHash?: string; emailVerifiedAt?: Date; birthdate?: Date; bio?: string; isMinor?: boolean } = {};
        if (!user.passwordHash && passwordHash) {
          // Account existed without a password (e.g. created by a parent
          // link). Setting one here is legitimate; overwriting an existing one
          // is not — and is refused above rather than skipped, so nobody
          // types one into a field that does nothing.
          data.passwordHash = passwordHash;
          data.emailVerifiedAt = new Date();
        }
        if (keptDate && !profile.birthdate) data.birthdate = keptDate;
        else if (birthDate && !profile.birthdate) dropped = true;
        if (bio && !profile.bio) data.bio = bio;
        // The mark follows a date written here, by the rule's first line; with no date anywhere a pupil's place marks
        // the account under eighteen here, and the writer of the mark is called after the acceptance's row.
        if (data.birthdate) data.isMinor = markOfDate(data.birthdate);
        else if (!profile.birthdate && invite.role === "STUDENT") data.isMinor = true;
        if (Object.keys(data).length > 0) {
          await tx.user.update({ where: { id: user.id }, data });
        }
      }

      if (!place) {
        await tx.membership.create({
          data: {
            userId: user.id,
            schoolId: invite.schoolId,
            role: invite.role,
            status: "ACTIVE",
            title: title || null,
            subjects: subjects.length > 0 ? JSON.stringify(subjects) : null,
            studentCode: invite.role === "STUDENT" ? studentCode() : null,
          },
        });
      } else {
        // A PLACE THE PERSON ALREADY HAS is written only as it was read: the status and the leaving read above stand in
        // the write's own condition, so that a pause or a leaving the office records meanwhile is not written over.
        // Where the place has changed, nothing is written and the person is asked to try again; the next try reads the
        // place as it then stands. A place that had been left is taken back whole: on the roll again, with no pause
        // left on it, and a pupil's with a new code, as the approval of a request to join, an intake row and an
        // admission give one.
        const taken = await tx.membership.updateMany({
          where: { id: place.id, schoolId: invite.schoolId, status: place.status, leftAt: place.leftAt },
          data: place.leftAt
            ? { status: "ACTIVE", leftAt: null, suspendedAt: null, suspendedReason: null, ...(invite.role === "STUDENT" ? { studentCode: studentCode() } : {}) }
            : { status: "ACTIVE", leftAt: null },
        });
        if (taken.count !== 1) throw new Error("PLACE_CHANGED");
      }
      // A PUPIL WHO HAD LEFT IS BACK ON THE ROLL, so, as on the three other ways back: the former-pupil place is closed
      // (alumni-membership.ts); the leaving record is closed, kept on the register with its serial and marked
      // readmitted (school-record.ts); and a leaving still scheduled for the place is removed. One order of a returning
      // pupil's rows, after the account's: the place, the former-pupil place, the leaving record, the scheduled
      // leaving, as an admission takes them, the undo of a leaving taking the first three in the same order. A member
      // of staff's place is taken up again with none of these.
      if (place && place.leftAt && invite.role === "STUDENT") {
        await closeAlumnus(tx as unknown as Parameters<typeof closeAlumnus>[0], user.id, invite.schoolId);
        await closeLeavingRecord(tx, invite.schoolId, place.id, "READMITTED");
        await tx.scheduledDeparture.deleteMany({ where: { membershipId: place.id, schoolId: invite.schoolId } });
      }

      // If the invite named a class, enrol or assign them to it now.
      if (invite.classId) {
        const membership = await tx.membership.findFirstOrThrow({
          where: { userId: user.id, schoolId: invite.schoolId, role: invite.role },
          select: { id: true },
        });

        if (invite.role === "STUDENT") {
          await tx.enrollment.upsert({
            where: {
              classId_studentMembershipId: {
                classId: invite.classId,
                studentMembershipId: membership.id,
              },
            },
            create: {
              classId: invite.classId,
              schoolId: invite.schoolId,
              studentMembershipId: membership.id,
            },
            update: { status: "ACTIVE", removedAt: null },
          });
          await syncGradeLevel(tx, [membership.id]);
        } else if (invite.role === "TEACHER" || invite.role === "FACULTY" || invite.role === "HOD") {
          // A college's faculty and HOD teach a class as a teacher does (4 Oct 2026).
          await tx.classTeacher.upsert({
            where: {
              classId_teacherMembershipId: {
                classId: invite.classId,
                teacherMembershipId: membership.id,
              },
            },
            create: {
              classId: invite.classId,
              schoolId: invite.schoolId,
              teacherMembershipId: membership.id,
              role: "LEAD",
            },
            update: {},
          });
        }
      }

      // The invitation is marked accepted only while it still waits: where it was revoked or used while this
      // acceptance waited, nothing is written, and it is answered as an invitation no longer waiting is.
      const accepted = await tx.invite.updateMany({
        where: { id: invite.id, status: "PENDING" },
        data: { status: "ACCEPTED", acceptedAt: new Date(), acceptedByUserId: user.id },
      });
      if (accepted.count !== 1) throw new Error("ALREADY_USED");

        return { id: user.id, dropped };
      }),
    );
    userId = done.id;
    typedDateNotKept = done.dropped;
  } catch (error) {
    if (error instanceof Error && error.message === "ALREADY_USED") {
      return { ok: false, errors: { _form: t("invite.alreadyUsed") } };
    }
    if (error instanceof Error && error.message === "NEEDS_PASSWORD") {
      return { ok: false, errors: { password: t("invite.choosePassword") } };
    }
    if (error instanceof Error && error.message === "PAUSED") {
      return { ok: false, errors: { _form: t("invite.pausedHere", { school: school.name }) } };
    }
    if (error instanceof Error && error.message === "ACCOUNT_CLOSED") {
      return { ok: false, errors: { _form: t("invite.noLongerValid") } };
    }
    if (error instanceof Error && (error.message === "PLACE_CHANGED" || error.message === "ACCOUNT_CHANGED")) {
      return { ok: false, errors: { _form: t("invite.couldNotComplete") } };
    }
    console.error("[acceptInvite]", error);
    return { ok: false, errors: { _form: t("invite.couldNotComplete") } };
  }

  await audit({
    schoolId: invite.schoolId,
    actorUserId: userId,
    action: "invite.accept",
    targetType: "Invite",
    targetId: invite.id,
    meta: { role: invite.role, reclaimed: reclaims },
  });

  // THE MARK STORED ON THE ACCOUNT FOLLOWS THE RULE once the place stands (under-eighteen.ts): the acceptance marks a
  // pupil with no date of birth under eighteen in its own transaction, and the writer of the mark, called here after the
  // acceptance's row, marks the account as the rule has it.
  await storedMarkFollows("invite.accept", [userId]);

  // A TYPED DATE THAT WAS NOT KEPT IS TOLD to the person it was typed for: one notice in the app, at the invitation's
  // school, once the acceptance is written. Nothing it throws reaches the acceptance's answer.
  if (typedDateNotKept && notKept) {
    await tellTypedBirthdateNotKept({ userId, schoolId: invite.schoolId, schoolName: school.name, role: invite.role, reason: notKept }).catch((error: unknown) =>
      console.error("[acceptInvite] the notice of a typed date of birth not kept failed", error instanceof Error ? error.name : "unknown"),
    );
  }

  // An invited pupil arrives with no parent on the app, exactly like one who
  // joined by code — so the class teacher (or an admin) stands in as guardian
  // until a parent claims them. See standin-guardian.ts.
  if (invite.role === "STUDENT") {
    const minted = await forSchool(invite.schoolId, () =>
      db.membership.findFirst({
        where: { userId, schoolId: invite.schoolId, role: "STUDENT" },
        select: { id: true },
      }),
    );
    if (minted) {
      await syncStandinGuardian({
        schoolId: invite.schoolId,
        studentMembershipId: minted.id,
        actorUserId: userId,
      }).catch((error) => console.error("[acceptInvite] standin sync failed", error));
    }
  }

  return sessionOrSecondStep(userId, { schoolId: invite.schoolId, role }, signedInAsHolder);
}
