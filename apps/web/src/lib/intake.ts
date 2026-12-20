import "server-only";
import { closeAlumnus } from "./alumni-membership";
import { db } from "./db";
import { pastItsTimeLimit } from "./db-transaction-options";
import { AccessError } from "./tenancy";
import { audit, type AuditTx } from "./audit";
import { RuleRefusal } from "./rule-refusal";
import { forSchool } from "./tenant-context";
import { studentCode } from "./codes";
import { HANDLE_DOMAIN } from "./login-name";
import { writeJson } from "./json";
import { ageInYears, parseDateOnly } from "./dates";
import { birthdateBeforeFloor, isFutureBirthdate } from "./birthdate-rules";
import { syncStandinGuardian } from "./standin-guardian";
import { markOfNewAccount, storedMarkFollows } from "./under-eighteen";
import { inviteParent } from "./parent-link";
import { issueFirstSignIn } from "./first-signin";
import { CONSENT_AGE } from "./constants";
import { assignPen, matchPen, mayBringOver, normalisePen } from "./pen";
import { schoolMark, uncheckedSchoolRefusal } from "./unchecked-school";
import { consume, INTAKE_LISTS, INTAKE_RUNS, INTAKE_MAX_LINKS } from "./rate-limit";
import type { IntakeRow } from "./csv";
import type { ActiveContext } from "./session";
import type { TranslationKey } from "./i18n/dictionary";
import { syncGradeLevel } from "./grade-level";
import { closeLeavingRecord } from "./school-record";

/**
 * Admissions intake: a school's list of new pupils becomes pupils.
 *
 * THE DOOR THAT DID NOT EXIST. A pupil could arrive two ways — by typing a
 * class code themselves, or by accepting an emailed invitation — and both
 * put the child in charge of the record: the date of birth was whatever
 * they typed, the guardian was whoever later claimed them, and a school
 * admitting twenty-five six-year-olds did it twenty-five times. An
 * admission list is the office's document: name, date of birth, class,
 * parent. This reads that document and does, per row, what the office
 * would have done by hand — and nothing it could not.
 *
 * WHAT A ROW BECOMES. A pupil account on a login handle (or on the pupil's
 * own address when the list has one), a STUDENT membership with a student
 * code, the date of birth on record, an enrolment in the named class, and
 * — when there is a guardian address — the SAME consent-based invitation
 * the directory's "Link a parent" sends, because the office typing the
 * address is not the parent agreeing to see the record. The guardianship
 * exists only when that person accepts.
 *
 * WHAT A ROW NEVER DOES. Overwrite. A child already on the roll with this
 * name and birthday is reported as already here, not admitted twice; an
 * address already holding an account is reported, not claimed; a class the
 * school does not have is reported, not invented. Every row gets a line in
 * the result, including the ones that went nowhere — a silent skip is how
 * a school finds out in September that a child was never on the roll.
 *
 * A PUPIL WITHOUT AN ADDRESS GETS A FIRST SIGN-IN CODE, not a password: the
 * office does not carry children's passwords around on a list, but it can
 * carry a one-time code that lets the child choose one (first-signin.ts).
 * The result page shows each child's handle, student code and sign-in code
 * once; the code goes home on a slip, the handle is what the child types.
 */

export type IntakeOutcome = {
  line: number;
  name: string;
  status: "admitted" | "skipped" | "failed";
  reasonKey?: TranslationKey;
  /** For an admitted pupil. */
  studentCode?: string;
  handle?: string;
  /** Issued with the handle, for the slip that goes home. Shown once — here. */
  firstSignInCode?: string;
  className?: string | null;
  guardian?: "invited" | "none" | "notSent";
  guardianReasonKey?: TranslationKey;
  /** The row carried a transfer code and attached to the existing account. */
  linked?: boolean;
  /**
   * Admitted, but into a class whose cohort a promotion has already moved
   * on — last year's room still standing. The admission is NOT refused
   * (repeaters legitimately live there); the office is told so a transfer
   * landing mid-year-turn is a decision, not an accident.
   */
  warnKey?: TranslationKey;
  /**
   * What became of the row's PEN where it was not written onto the account: it differs from the one on file, another
   * account holds it, or the school has not been checked (decision 0013, rule 1). A slot of its own, so that the class's
   * note does not hide it; `warnKey` carries it as before where no class note does, for a reader that knows no other.
   */
  penNoteKey?: TranslationKey;
};

export type IntakeResult = {
  outcomes: IntakeOutcome[];
  admitted: number;
  guardiansInvited: number;
  /**
   * The admitted rows that carried no admission date (R-61 Q1, the owner's decision of 10 Oct 2026). Such a row writes
   * NO admission date — not today's, which would turn on the mid-year instalment rule (fees.ts regenerateDemands moves
   * an instalment due before the admission date onto it) for a pupil who may have been here for years — and the office
   * fills it on the record. The summary says the count so the office knows what is left to fill.
   */
  withoutAdmissionDate: number;
};

export const INTAKE_MAX_ROWS = 500;

/**
 * Thrown when the school has sent more linking lists this hour than
 * `INTAKE_RUNS` allows. Carries the wait so the action can say it and the
 * API can answer 429 with Retry-After rather than a 422 that invites another
 * go. An AccessError, so every caller that already catches one still does.
 */
export class IntakeLimited extends AccessError {
  constructor(
    readonly retryAfterSeconds: number,
    /** Which limit: the linking lists' (INTAKE_RUNS), or every list's (INTAKE_LISTS, TA-180). */
    readonly limitKey: "intake.tooManyRuns" | "intake.tooManyLists" = "intake.tooManyRuns",
  ) {
    super(limitKey, "FORBIDDEN");
    this.name = "IntakeLimited";
  }
}

/** Thrown in a linking row's transaction where the account, read under its lock, is gone or has been joined into another. */
class LinkedAccountChanged extends Error {}

/** A row that would LINK an existing account rather than mint one. */
export function isLinkingRow(row: Pick<IntakeRow, "studentCode" | "pen">): boolean {
  // `pen` is false for a malformed number: still a linking row, refused later by name.
  return Boolean(row.studentCode) || Boolean(row.pen) || row.pen === false;
}

function requireAdmin(ctx: ActiveContext): string {
  if (ctx.role !== "ADMIN" || !ctx.schoolId || !ctx.membershipId) {
    throw new AccessError("access.onlyASchoolAdminCanAdmit");
  }
  return ctx.schoolId;
}

/** The login handle `joinAsStudent` mints, so an admitted pupil's looks like any other's. */
function handleFor(name: string, code: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) || "student";
  return `${base}.${code.slice(-4).toLowerCase()}`;
}

export async function admitPupils(
  ctx: ActiveContext,
  rows: IntakeRow[],
  // Defaulted, so a programmatic caller who forgets it gets English pupils
  // rather than a TypeError dressed as "could not admit".
  opts: { locale: string } = { locale: "en" },
): Promise<IntakeResult> {
  const schoolId = requireAdmin(ctx);
  if (rows.length > INTAKE_MAX_ROWS) throw new AccessError("access.tooManyPupilsAtOnce", "FORBIDDEN", { max: INTAKE_MAX_ROWS });
  // The school's mark, read once for the list, before its first write and any transaction (decision 0013), and handed to
  // each row's limit: at a school the operator has not checked, a first PEN stays on the school's own record of the pupil
  // until the check.
  const mark = await schoolMark(schoolId);
  const keptNote: TranslationKey = mark.college ? "intake.penKeptOnRecordCollege" : "intake.penKeptOnRecord";
  const heldNote: TranslationKey = mark.college ? "intake.penTakenAdmittedCollege" : "intake.penTakenAdmitted";

  /**
   * ⚠ LINKING ROWS ARE COUNTED BEFORE ANY ROW IS READ. A row carrying a
   * student code or a PEN is a guess at an existing child's birthday until
   * proved otherwise, and a list is a batch of them: fifty at most, and ten
   * such lists an hour for the school, refused as a whole rather than
   * trimmed — a trimmed list would be a rate limit with a loophole the size
   * of the trim. Both refusals name the rule; neither names a pupil. See
   * INTAKE_RUNS in rate-limit.ts.
   */
  const linking = rows.filter(isLinkingRow).length;
  if (linking > INTAKE_MAX_LINKS) throw new AccessError("intake.tooManyLinks", "FORBIDDEN", { max: INTAKE_MAX_LINKS });
  if (linking > 0) {
    const gate = await consume(`intake:links:${schoolId}`, INTAKE_RUNS.limit, INTAKE_RUNS.windowMs);
    if (!gate.allowed) throw new IntakeLimited(gate.retryAfterSeconds);
  }
  // Every list, linking or not (TA-180): a list of plain newcomers mints an account a row and may mail a guardian a row.
  const lists = await consume(`intake:lists:${schoolId}`, INTAKE_LISTS.limit, INTAKE_LISTS.windowMs);
  if (!lists.allowed) throw new IntakeLimited(lists.retryAfterSeconds, "intake.tooManyLists");

  // Classes by name, case-blind, live ones only — a list that names an
  // archived class is naming a class the school no longer runs.
  const classes = await db.class.findMany({
    where: { schoolId, archivedAt: null },
    select: { id: true, name: true, promotedAt: true },
  });
  const classByName = new Map(classes.map((c) => [c.name.trim().toLowerCase(), c]));

  const outcomes: IntakeOutcome[] = [];
  let admitted = 0;
  let guardiansInvited = 0;
  let withoutAdmissionDate = 0;
  // R-61 Q1: the record's admission date is the row's own or nothing; never today's.
  const admissionDateOf = (row: IntakeRow) => (row.admissionDateKey ? new Date(`${row.admissionDateKey}T00:00:00Z`) : null);

  for (const row of rows) {
    const klass = row.className ? classByName.get(row.className.toLowerCase()) : null;
    if (row.className && !klass) {
      outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.unknownClass" });
      continue;
    }

    const birthdate = row.birthdateKey ? parseDateOnly(row.birthdateKey) : null;
    // A birthdate that is PRESENT but unreadable is named as such — the CSV
    // parser normalises real uploads, but a programmatic caller handing this
    // function raw rows used to get "code needs a birthdate" for a format
    // problem, which sent the fix hunting in the wrong place.
    if (row.birthdateKey && !birthdate) {
      outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.badBirthdate" });
      continue;
    }
    // A date of birth in the future is refused here as the CSV parser refuses it, for a caller that hands rows in directly (A3-journeys-5).
    if (birthdate && isFutureBirthdate(birthdate)) {
      outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.dateInFuture" });
      continue;
    }
    // A date of birth before 1900 is refused here as the CSV parser refuses it.
    if (birthdate && birthdateBeforeFloor(birthdate)) {
      outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "common.birthdateBefore1900" });
      continue;
    }
    // An admission date before 1900 is refused here as the CSV parser refuses it, by the date of birth's own floor.
    const typedAdmission = admissionDateOf(row);
    if (typedAdmission && birthdateBeforeFloor(typedAdmission)) {
      outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.admissionDateBefore1900" });
      continue;
    }

    // Already on the roll: same name and birthday, here, active. Without a
    // birthday a name alone is not enough to refuse — two children called
    // Aarav Patel is a Tuesday — so a dateless row is admitted and the
    // office is left to notice a double in the directory, where it can.
    if (birthdate) {
      const twin = await db.membership.findFirst({
        where: {
          schoolId,
          role: "STUDENT",
          status: { in: ["ACTIVE", "PENDING"] },
          leftAt: null,
          user: { birthdate, name: { equals: row.name, mode: "insensitive" } },
        },
        select: { id: true },
      });
      if (twin) {
        outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.alreadyOnRoll" });
        continue;
      }
    }

    if (row.pupilEmail) {
      const holder = await db.user.findUnique({ where: { email: row.pupilEmail }, select: { id: true } });
      if (holder) {
        const here = await db.membership.findFirst({
          where: { userId: holder.id, schoolId, role: "STUDENT", status: { in: ["ACTIVE", "PENDING"] } },
          select: { id: true },
        });
        outcomes.push({
          line: row.line,
          name: row.name,
          status: "skipped",
          reasonKey: here ? "intake.alreadyOnRoll" : "intake.emailHasAccount",
        });
        continue;
      }
    }

    /**
     * ⚠ A TRANSFER LINKS; IT NEVER MINTS. A row carrying the pupil's PEN and
     * date of birth attaches the new membership to the child's EXISTING
     * account, so the leaving certificate — which follows the person — is
     * readable to this school the moment the child is on its roll, and the
     * child keeps the login they already know.
     *
     * THE STUDENT CODE NO LONGER DOES THIS. It did: the code was printed on
     * the leaving certificate beside the date of birth, and a row carrying
     * the pair linked the account. A certificate is a paper that changes
     * hands, the pair on it never expired and could be used again and again,
     * and the same pair is what a guardian's claim asks for. The certificate
     * now prints the school's own register number, and a row that carries
     * another school's student code is refused with a sentence that says
     * what to send instead. A child with no PEN arriving from elsewhere is
     * admitted as a new pupil; the PEN is how an account follows a child
     * between schools. A code THIS school gave still names its own former
     * pupil, from its own books, and brings them back.
     *
     * ⚠ AND THE PEN WITH THE DATE IS NOT ENOUGH EITHER. Anybody could register
     * a school and be its admin within the minute. A link also needs the
     * handshake in `mayBringOver`: the child is on no other school's roll
     * (the holding school records the departure first) and this school is
     * verified by the operator. Every way the match can fail — wrong date,
     * child still elsewhere, school not verified — reads the ONE key
     * `intake.identityRefused`, so a wrong guess learns nothing about which
     * half was wrong.
     */
    if (row.pen === false) {
      outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.penFormat" });
      continue;
    }
    // A PEN with the date of birth names an account the same way a transfer
    // code does; a PEN nobody on Shalaghar holds goes on the new account below, or, at a school the operator has not
    // checked, on the school's record of the pupil alone (decision 0013). A PEN that stands on the school's own record of
    // a pupil of its own and on no open account, with the date of birth on that pupil's account, names that pupil too, at a
    // school checked or not (matchPen, handed the list's mark): a pupil who has left is taken back on the place they had.
    let previous: { userId: string } | null = null;
    if (row.studentCode) {
      // ONLY A CODE THIS SCHOOL GAVE. Read with this school bound, so the
      // lookup cannot see another school's membership at all: a code from
      // anywhere else, real or invented, finds nothing and is told the same
      // sentence. What is left is a pupil coming back to a school that
      // already knew them, named by a number from that school's own books.
      const ownCode = row.studentCode.trim().toUpperCase();
      const own = await forSchool(schoolId, () =>
        db.membership.findFirst({
          where: { studentCode: ownCode, schoolId, role: "STUDENT" },
          select: { userId: true, user: { select: { birthdate: true } } },
        }),
      );
      if (!own) {
        outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.codeNoLongerLinks" });
        continue;
      }
      if (!birthdate) {
        outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.codeNeedsBirthdate" });
        continue;
      }
      const known = own.user.birthdate;
      if (!known || known.toISOString().slice(0, 10) !== birthdate.toISOString().slice(0, 10)) {
        outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.identityRefused" });
        continue;
      }
      previous = { userId: own.userId };
    } else if (row.pen) {
      const byPen = await matchPen(row.pen, birthdate, mark);
      if (byPen && "reasonKey" in byPen) {
        outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: byPen.reasonKey });
        continue;
      }
      if (byPen) previous = { userId: byPen.userId };
    }
    if (previous) {
      const here = await db.membership.findFirst({
        where: { userId: previous.userId, schoolId, role: "STUDENT", status: { in: ["ACTIVE", "PENDING"] }, leftAt: null },
        select: { id: true },
      });
      if (here) {
        outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.alreadyOnRoll" });
        continue;
      }
      if (!(await mayBringOver(schoolId, previous.userId))) {
        outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.identityRefused" });
        continue;
      }

      const newCode = studentCode();
      // A transfer row that carries the PEN puts it on the account it links (at a
      // school the operator has not checked, on the school's record of the pupil
      // instead) — only where the account has none: a different number on file is a
      // correction, which needs the head and the family; a number already on
      // another pupil's account is refused. Either way the row SAYS SO: this
      // used to swallow both, and the office read "admitted" over a PEN the
      // sheet had quietly dropped.
      let penWarn: TranslationKey | undefined;
      // The first PEN is written in the row's own transaction below, with the row or not at all: on the account at a
      // checked school, on the school's own record at one not checked.
      let penToWrite: string | null = null;
      let penForRecord: string | null = null;
      if (row.pen) {
        const onFile = (await db.user.findUnique({ where: { id: previous.userId }, select: { penNumber: true } }))?.penNumber ?? null;
        if (onFile && onFile !== normalisePen(row.pen)) penWarn = "intake.penDiffers";
        else if (!onFile) {
          // A school the operator has not checked does not enter a first PEN for a person who is or was at another school
          // or college here, or who has a child at one (decision 0013, rule 1): the PEN is left off, the pupil is taken in,
          // and the row says so.
          const unchecked = await uncheckedSchoolRefusal(schoolId, previous.userId, mark);
          if (unchecked) penWarn = unchecked === "refusal.collegeNotCheckedYet" ? "intake.penNotCheckedCollege" : "intake.penNotChecked";
          else if (mark.checked) penToWrite = normalisePen(row.pen);
          else {
            // Kept on the school's own record of the pupil, not on the account; a number another account holds is read
            // before the row's transaction, not written on the record, and the row says so as before.
            const wanted = normalisePen(row.pen);
            const other = wanted ? await db.user.findUnique({ where: { penNumber: wanted }, select: { id: true } }) : null;
            if (other && other.id !== previous.userId) penWarn = "intake.penTaken";
            else if (wanted) {
              penForRecord = wanted;
              penWarn = keptNote;
            }
          }
        }
      }
      let linkedMembershipId: string;
      try {
        const created = await forSchool(schoolId, () =>
          db.$tenantTransaction(async (rawTx) => {
            const tx = rawTx as typeof db;
            // The account the row links is locked before the pupil's place is read or touched: the order in which a joining
            // of two accounts and the approval of a request to join take them (account-merge.ts, join-requests.ts), so that
            // none of them waits on another in a circle. The lock holds off every other writer of the account's row and every
            // other such lock; it holds off no row that only names the account. Read under that lock, an account that has been
            // joined into another is not taken in: the row fails with nothing written, and says that the account changed.
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${previous.userId} FOR NO KEY UPDATE`;
            const linked = await tx.user.findUnique({ where: { id: previous.userId }, select: { mergedIntoUserId: true } });
            if (!linked || linked.mergedIntoUserId) throw new LinkedAccountChanged("the account this row links is gone or has been joined into another");
            // A pupil who once left this school takes their old membership up again: one row per person and school.
            const prior = await tx.membership.findUnique({ where: { userId_schoolId_role: { userId: previous.userId, schoolId, role: "STUDENT" } }, select: { id: true } });
            // Back on the roll: the departure record is closed (kept on the TC register, LIFECYCLE-7) and its scheduled leaving goes, so no certificate prints the old leaving date.
            if (prior) {
              await closeLeavingRecord(tx, schoolId, prior.id, "READMITTED");
              await tx.scheduledDeparture.deleteMany({ where: { membershipId: prior.id, schoolId } });
              // Back on the roll, so no longer an alumnus here (alumni-membership.ts).
              await closeAlumnus(tx as unknown as Parameters<typeof closeAlumnus>[0], previous.userId, schoolId);
            }
            const membership = prior
              ? await tx.membership.update({ where: { id: prior.id }, data: { status: "ACTIVE", leftAt: null, suspendedAt: null, suspendedReason: null, studentCode: newCode, joinedAt: new Date() }, select: { id: true } })
              : await tx.membership.create({
                  data: { userId: previous.userId, schoolId, role: "STUDENT", status: "ACTIVE", studentCode: newCode },
                  select: { id: true },
                });
            // The row's first PEN goes onto the account with the row, and only where the account still holds none as the
            // row is taken in; the school's log says so as the record's save does (pen.set). A number another account is
            // found to hold is left off and the row says so; a number the account itself has come to hold is left as it
            // is, and the row says so where it differs from the row's; one that another account comes to hold while the
            // row is taken in fails the row, as anything else that fails here does, and the number with it.
            if (penToWrite) {
              try {
                await assignPen(previous.userId, penToWrite, { client: tx, holds: null });
                await audit({ schoolId, actorUserId: ctx.user.id, action: "pen.set", targetType: "Membership", targetId: membership.id }, tx as AuditTx);
              } catch (error) {
                // The two refusals kept, a number another account holds and a number the account has come to hold, are
                // thrown before any statement fails, so the row's transaction goes on without the number; every other
                // failure fails the row.
                if (!(error instanceof RuleRefusal && (error.key === "pupilRecord.penTaken" || error.key === "pupilRecord.penChangedMeanwhile"))) throw error;
                if (error.key === "pupilRecord.penTaken") penWarn = "intake.penTaken";
                else if ((await tx.user.findUnique({ where: { id: previous.userId }, select: { penNumber: true } }))?.penNumber !== penToWrite) penWarn = "intake.penDiffers";
              }
            }
            if (klass) {
              // Upsert, not create: a pupil back on the roll may have sat in this class before, and the unique index is on (classId, studentMembershipId).
              await tx.enrollment.upsert({
                where: { classId_studentMembershipId: { classId: klass.id, studentMembershipId: membership.id } },
                create: { classId: klass.id, schoolId, studentMembershipId: membership.id, status: "ACTIVE" },
                update: { status: "ACTIVE", removedAt: null, enrolledAt: new Date() },
              });
              await syncGradeLevel(tx, [membership.id]);
            }
            // R-61 Q1: a dated row puts the day on the record a pupil brought back or over; an undated one writes nothing.
            const admittedOn = admissionDateOf(row);
            // A number kept on the school's own record goes onto it in the same write, the record made where there is none.
            if (admittedOn || penForRecord) {
              const written = { ...(admittedOn ? { admissionDate: admittedOn } : {}), ...(penForRecord ? { penNumber: penForRecord } : {}), updatedByUserId: ctx.user.id };
              await tx.pupilRecord.upsert({ where: { studentMembershipId: membership.id }, create: { schoolId, studentMembershipId: membership.id, ...written }, update: written });
            }
            return { membershipId: membership.id };
          }),
        );
        linkedMembershipId = created.membershipId;
        if (!row.admissionDateKey) withoutAdmissionDate++;
      } catch (error) {
        console.error("[admitPupils] transfer link failed for line", row.line, error);
        // A row whose account was found joined into another, and one whose transaction ran past its time limit, say that
        // the account changed while the row was being taken in, and that the row may be sent again; any other failure
        // says only that the row could not be admitted.
        const changed = error instanceof LinkedAccountChanged || pastItsTimeLimit(error);
        outcomes.push({ line: row.line, name: row.name, status: "failed", reasonKey: changed ? "intake.accountChangedMeanwhile" : "intake.couldNotAdmit" });
        continue;
      }

      admitted++;
      await audit({
        schoolId,
        actorUserId: ctx.user.id,
        action: "student.admit",
        targetType: "Membership",
        targetId: linkedMembershipId,
        meta: { line: row.line, classId: klass?.id ?? null, hasBirthdate: true, ownAddress: false, linkedByCode: true, ...(penForRecord ? { penKeptOnRecord: true } : {}) },
      });
      // The mark stored on the linked account follows the rule once the place stands (under-eighteen.ts).
      await storedMarkFollows("student.admit", [previous.userId]);
      await syncStandinGuardian({ schoolId, studentMembershipId: linkedMembershipId, actorUserId: ctx.user.id }).catch(
        (error) => console.error("[admitPupils] standin sync failed", error),
      );

      const promotedWarn = klass?.promotedAt ? ("intake.classWasPromoted" as const) : undefined;
      const linkedOutcome: IntakeOutcome = {
        warnKey: promotedWarn ?? penWarn,
        ...(penWarn ? { penNoteKey: penWarn } : {}),
        line: row.line,
        name: row.name,
        status: "admitted",
        studentCode: newCode,
        // NO new first sign-in and no handle on the slip: the child keeps the
        // login they already use, which is the point of linking.
        className: klass?.name ?? null,
        guardian: "none",
        linked: true,
      };
      if (row.guardianEmail) {
        try {
          const link = await inviteParent(ctx, linkedMembershipId, {
            email: row.guardianEmail,
            name: row.guardianName ?? undefined,
            relation: row.relation,
          });
          if (link.ok) { linkedOutcome.guardian = "invited"; guardiansInvited++; }
          else { linkedOutcome.guardian = "notSent"; linkedOutcome.guardianReasonKey = link.errorKey; }
        } catch (error) {
          console.error("[admitPupils] guardian invite failed for line", row.line, error);
          linkedOutcome.guardian = "notSent";
          linkedOutcome.guardianReasonKey = "invites.couldNotSendRow";
        }
      }
      outcomes.push(linkedOutcome);
      continue;
    }

    const age = birthdate ? ageInYears(birthdate) : null;
    const isMinor = markOfNewAccount(birthdate, "STUDENT");
    const code = studentCode();
    const handle = handleFor(row.name, code);
    // A number another account holds, open or not, cannot go onto the new account. At a checked school it stays on the
    // school's own record, and the row says so; at a school the operator has not checked the row is refused before
    // anything is written, as the record's save refuses such a number (decision 0013, rule 1).
    const anyHolds = row.pen ? (await db.user.findUnique({ where: { penNumber: row.pen }, select: { id: true } })) !== null : false;
    if (anyHolds && !mark.checked) {
      outcomes.push({ line: row.line, name: row.name, status: "skipped", reasonKey: "intake.identityRefused" });
      continue;
    }
    const penHeld = mark.checked && anyHolds;

    let membershipId: string;
    try {
      const created = await forSchool(schoolId, () =>
        db.$tenantTransaction(async (rawTx) => {
          const tx = rawTx as typeof db;
          const user = await tx.user.create({
            data: {
              name: row.name,
              // A preferred name is the child's to choose, not the office's to
              // guess from a list; until they do, the directory shows the full name.
              preferredName: null,
              email: row.pupilEmail ?? `${handle}@${HANDLE_DOMAIN}`,
              // No password yet, deliberately — see the note above. With a real
              // address the pupil sets one through "Forgot password".
              passwordHash: null,
              birthdate,
              isMinor,
              // At a school the operator has not checked, the row's PEN stays on the school's record alone (decision 0013).
              penNumber: mark.checked && !penHeld ? row.pen || null : null,
              prefs: writeJson({ theme: "system", locale: opts.locale }),
            },
            select: { id: true },
          });
          const membership = await tx.membership.create({
            data: { userId: user.id, schoolId, role: "STUDENT", status: "ACTIVE", studentCode: code },
            select: { id: true },
          });
          // The record holds the row's PEN, which the account carries too at a checked school (at a school the operator has
          // not checked, the record alone: decision 0013), and the admission date the row carried (R-61 Q1: a row with none
          // writes no date, and no record at all unless it has a PEN).
          const admittedOn = admissionDateOf(row);
          if (row.pen || admittedOn) await tx.pupilRecord.create({ data: { schoolId, studentMembershipId: membership.id, penNumber: row.pen || null, admissionDate: admittedOn, updatedByUserId: ctx.user.id } });
          if (klass) {
            await tx.enrollment.create({
              data: { classId: klass.id, schoolId, studentMembershipId: membership.id, status: "ACTIVE" },
            });
            await syncGradeLevel(tx, [membership.id]);
          }
          return { membershipId: membership.id };
        }),
      );
      membershipId = created.membershipId;
    } catch (error) {
      console.error("[admitPupils] failed for line", row.line, error);
      outcomes.push({ line: row.line, name: row.name, status: "failed", reasonKey: "intake.couldNotAdmit" });
      continue;
    }

    admitted++;
    if (!row.admissionDateKey) withoutAdmissionDate++;
    await audit({
      schoolId,
      actorUserId: ctx.user.id,
      action: "student.admit",
      targetType: "Membership",
      targetId: membershipId,
      meta: {
        line: row.line,
        classId: klass?.id ?? null,
        hasBirthdate: birthdate !== null,
        ownAddress: row.pupilEmail !== null,
        needsConsent: age !== null && age < CONSENT_AGE,
        ...((!mark.checked && row.pen) || penHeld ? { penKeptOnRecord: true } : {}),
      },
    });

    // The class teacher stands in as guardian until a parent accepts — the
    // same as for a child who joined with a code.
    await syncStandinGuardian({ schoolId, studentMembershipId: membershipId, actorUserId: ctx.user.id }).catch(
      (error) => console.error("[admitPupils] standin sync failed", error),
    );

    const outcome: IntakeOutcome = {
      warnKey: klass?.promotedAt ? "intake.classWasPromoted" : !mark.checked && row.pen ? keptNote : penHeld ? heldNote : undefined,
      ...(!mark.checked && row.pen ? { penNoteKey: keptNote } : penHeld ? { penNoteKey: heldNote } : {}),
      line: row.line,
      name: row.name,
      status: "admitted",
      studentCode: code,
      handle: row.pupilEmail ? undefined : handle,
      className: klass?.name ?? null,
      guardian: "none",
    };

    if (!row.pupilEmail) {
      // One code per handle pupil, minted with the account so the list the
      // office prints is the whole of what the child needs.
      const issued = await issueFirstSignIn(ctx, membershipId).catch((error) => {
        console.error("[admitPupils] first sign-in not issued for line", row.line, error);
        return null;
      });
      if (issued?.ok) outcome.firstSignInCode = issued.issued.code;
    }

    if (row.guardianEmail) {
      try {
        const link = await inviteParent(ctx, membershipId, {
          email: row.guardianEmail,
          name: row.guardianName ?? undefined,
          relation: row.relation,
        });
        if (link.ok) {
          outcome.guardian = "invited";
          guardiansInvited++;
        } else {
          outcome.guardian = "notSent";
          outcome.guardianReasonKey = link.errorKey;
        }
      } catch (error) {
        console.error("[admitPupils] guardian invite failed for line", row.line, error);
        outcome.guardian = "notSent";
        outcome.guardianReasonKey = "invites.couldNotSendRow";
      }
    }
    outcomes.push(outcome);
  }

  await audit({
    schoolId,
    actorUserId: ctx.user.id,
    action: "intake.run",
    meta: { rows: rows.length, admitted, guardiansInvited, skipped: outcomes.length - admitted, withoutAdmissionDate },
  });

  return { outcomes, admitted, guardiansInvited, withoutAdmissionDate };
}
