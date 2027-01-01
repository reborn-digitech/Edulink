import "server-only";
import { isCollegeKind } from "@edulink/contracts";
import { studentsGuardianMaySee } from "./student-consent";
import { closeAlumnus, openAlumnus } from "./alumni-membership";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { db } from "./db";
import { forOwnSchools, forSchool } from "./tenant-context";
import { audit } from "./audit";
import { addDaysToKey, dateKeyInZone, isDateKey, momentOfDay, todayKey } from "./dates";
import { zonesOf } from "./school-zone";
import { readJson } from "./json";
import { notifyGuardians } from "./notify";
import { onAnotherRoll } from "./pen";
import { AccessError } from "./tenancy";
import { SCHOOL_STAFF_ROLES } from "./staff-records";
import { blankTextsOfLeavers, familyGuardiansOfPupil } from "./text-retention";
import { storedMarkFollows } from "./under-eighteen";
import type { ActiveContext } from "./session";

/**
 * A pupil leaving a school, and the certificate that goes with them.
 *
 * LEAVING IS NOT PAUSING, and keeping the two apart is most of this file.
 * `membership.ts` suspends: a statement that somebody may not sign in *for now*,
 * reversible in one click, with the expectation they come back. This is the
 * other thing — the child has gone to another school — and conflating them
 * would leave a school unable to say which of its two hundred paused pupils are
 * coming back in September.
 *
 * NOTHING IS DELETED, exactly as in `membership.ts`. The marks stay marked and
 * the registers stay taken, because a school is required to hold them long after
 * the child has gone and because a transfer is very often reversed within a
 * fortnight. What changes is `Membership.leftAt`, and that is enough: every
 * query in this codebase that resolves who somebody is filters `leftAt: null`,
 * so the moment this commits the database stops handing that school's rows to
 * that pupil. The revocation is Postgres's, not this file's — the same property
 * `npm run sweep` demonstrates for suspension.
 *
 * THE CERTIFICATE IS A DOCUMENT, NOT A QUERY, and that is forced rather than
 * chosen. Oakfield can never read a Riverside row; that boundary is the point of
 * this schema. So "their previous school" has to be something Riverside WROTE,
 * frozen at the moment of writing, carrying the school's name as it was — the
 * same argument report-cards.ts makes, and the same shape.
 *
 * AND IT IS A SUMMARY. Grade reached, the dates, days marked and days present,
 * how many report cards were issued. Not the marks. A new school that wants the
 * detail asks the family for the report cards the family already has, which is
 * how it works on paper and is the right amount of disclosure: enough to place a
 * child in the right class, not enough to precede them with a file.
 */

/**
 * The shape `$tenantTransaction` hands back, narrowed to what this file uses.
 *
 * It is typed `unknown` on purpose — see db.ts — so each caller declares the
 * delegates it actually touches rather than casting to the whole client and
 * quietly gaining the ability to reach anything.
 */
type TenantTx = {
  schoolRecord: {
    create(args: unknown): Promise<{ id: string }>;
    updateMany(args: unknown): Promise<{ count: number }>;
    findFirst(args: unknown): Promise<{ serial: string | null } | null>;
  };
  issuedCertificate: { findFirst(args: unknown): Promise<{ serial: string; number?: number } | null> };
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
  membership: { update(args: unknown): Promise<unknown>; findFirst(args: unknown): Promise<{ userId: string } | null> };
  user: { updateMany(args: unknown): Promise<{ count: number }> };
  enrollment: { updateMany(args: unknown): Promise<unknown> };
  guardianship: { updateMany(args: unknown): Promise<unknown> };
  feeDemand: { updateMany(args: unknown): Promise<{ count: number }> };
  leavingSettlement: {
    findUnique(args: unknown): Promise<{ id: string; linesJson: string } | null>;
    delete(args: unknown): Promise<unknown>;
  };
  courseRegistration: {
    findMany(args: unknown): Promise<{ id: string }[]>;
    updateMany(args: unknown): Promise<{ count: number }>;
  };
  transportAllotment: {
    findMany(args: unknown): Promise<{ id: string; fromDateKey: string; toDateKey: string | null }[]>;
    update(args: unknown): Promise<unknown>;
    updateMany(args: unknown): Promise<{ count: number }>;
  };
  auditLog: { findMany(args: unknown): Promise<{ meta: string }[]> };
  programmeEnrolment: {
    findMany(args: unknown): Promise<{ id: string; programmeId: string; status: string }[]>;
    updateMany(args: unknown): Promise<{ count: number }>;
  };
  studentProgramme: { findUnique(args: unknown): Promise<{ programmeId: string } | null> };
};

export const LEAVING_REASONS = ["TRANSFERRED", "GRADUATED", "LEFT"] as const;
export type LeavingReason = (typeof LEAVING_REASONS)[number];

/** The one word a transfer certificate carries about conduct. */
export const CONDUCTS = ["EXCELLENT", "GOOD", "SATISFACTORY"] as const;
export type Conduct = (typeof CONDUCTS)[number];

/** A bus seat a leaving ended: the last day it wrote, and the last day that stood before (null: none). */
type EndedSeat = { id: string; to: string; was: string | null };

export type DepartureInput = {
  reason: LeavingReason;
  /** Printed on the certificate; omitted, the line reads "—". */
  conduct?: Conduct | null;
  /** Where they went, if the school knows. Very often not on this server. */
  destination?: string | null;
  note?: string | null;
  /** Defaults to today. A school records a departure a week late all the time. */
  leftOn?: Date;
};

/** ⚠ `errorKey`, not a sentence — translated at the boundary (the leave.ts pattern). */
export type DepartureResult =
  | { ok: true; recordId: string }
  | { ok: false; errorKey: TranslationKey };

/**
 * The certificate as anybody reads it.
 *
 * `issuedHere` is the one field the UI needs that is not on the row: the same
 * record means "what we certified" to the school that wrote it and "where they
 * came from" to the school that has the child now, and the page says something
 * different in each case.
 */
export type SchoolRecordView = {
  id: string;
  schoolName: string;
  gradeLevel: string | null;
  joinedAt: Date;
  leftAt: Date;
  reason: LeavingReason;
  destination: string | null;
  note: string | null;
  attendanceMarked: number;
  attendancePresent: number;
  attendancePercent: number | null;
  reportCardCount: number;
  /** A college's record: the attendance is counted in lectures, and `reportCardCount` in grade cards. */
  college: boolean;
  issuedHere: boolean;
  /** The issuing school's own clock, by which its days are read. */
  timeZone: string;
};

/* -------------------------------------------------------------------------- */
/* Recording a departure                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Records that a pupil has left, and issues their certificate.
 *
 * ONE TRANSACTION, because the two halves are the same fact. A `leftAt` with no
 * certificate is a child who has vanished from the roll with nothing to show for
 * their three years; a certificate with no `leftAt` is a child certified as gone
 * who is still on tomorrow's register. Either one alone is worse than neither.
 *
 * The membership id arrives from the client and is re-queried WITH the session's
 * schoolId rather than trusted — assert, don't accept. An id from another school
 * is "not in this school", never somebody else's child.
 */
export async function recordDeparture(
  ctx: ActiveContext,
  membershipId: string,
  input: DepartureInput,
): Promise<DepartureResult> {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) {
    throw new AccessError("access.onlyAnAdminCanRecordAPupil");
  }
  if (!LEAVING_REASONS.includes(input.reason)) {
    return { ok: false, errorKey: "refusal.sayTransferReason" };
  }

  const schoolId = ctx.schoolId;
  const leftAt = input.leftOn ?? new Date();
  if (Number.isNaN(leftAt.getTime())) {
    return { ok: false, errorKey: "refusal.leaveDateInvalid" };
  }

  const membership = await db.membership.findFirst({
    where: { id: membershipId, schoolId },
    select: {
      id: true,
      role: true,
      status: true,
      userId: true,
      gradeLevel: true,
      joinedAt: true,
      leftAt: true,
      user: { select: { name: true, birthdate: true } },
      pupilRecord: { select: { admissionDate: true, admissionNumber: true } },
      // The class line on the certificate. ACTIVE first; failing that, the
      // most recently CLOSED one — promotion closes a graduate's enrolment
      // inside its transaction and writes the certificate after it, and a
      // battery found every graduate's "Class at leaving" blank because of it.
      enrollments: {
        orderBy: [{ status: "asc" }, { removedAt: "desc" }, { enrolledAt: "desc" }],
        select: { status: true, removedAt: true, enrolledAt: true, class: { select: { name: true, section: true } } },
      },
    },
  });
  if (!membership) return { ok: false, errorKey: "refusal.pupilNotHere" };
  if (input.conduct && !CONDUCTS.includes(input.conduct)) return { ok: false, errorKey: "refusal.sayTransferReason" };

  // PUPILS ONLY, and this is a real guard rather than a type narrowing. Staff
  // leave schools too, and when they do the school owes them a payslip and a
  // reference, not a leaving certificate describing their attendance. Recording
  // a departure for a teacher would produce a document that reads like nonsense
  // and would put their `leftAt` in a code path nothing else expects.
  if (membership.role !== "STUDENT") {
    return { ok: false, errorKey: "refusal.onlyPupilLeaves" };
  }
  if (membership.leftAt) return { ok: false, errorKey: "refusal.alreadyLeft" };

  const school = await db.school.findUniqueOrThrow({
    where: { id: schoolId },
    select: { name: true, timezone: true, kind: true },
  });
  // Compared as days in the school's zone: leaving on the day one joined is a
  // real (if short) stay, and a leaving day typed as a date arrives at noon UTC
  // while the joining is an instant that afternoon.
  if (dateKeyInZone(leftAt, school.timezone) < dateKeyInZone(membership.joinedAt, school.timezone)) {
    // A certificate saying somebody left before they arrived is the kind of
    // thing nobody notices until a receiving school asks about it.
    return { ok: false, errorKey: "refusal.leaveBeforeJoin" };
  }
  // The leaving DAY is the instant read in the school's zone: a departure
  // recorded at 21:00 UTC is the next day in Kolkata, and that is the day
  // the certificate prints and the register stops at.
  const leftOnKey = dateKeyInZone(leftAt, school.timezone);

  /**
   * The snapshot. COUNTS, taken now, never recomputed: the whole stay up to
   * the leaving day, so a backdated departure leaves the marks after it out.
   * `stayAttendance` is the one definition; the certificate template's
   * [[record.attendance]] reads the same figure.
   */
  const college = isCollegeKind(school.kind);
  const [{ marked: counted, present }, reportCardCount] = await Promise.all([
    stayAttendance(schoolId, membership.id, leftOnKey, { joinedAt: membership.joinedAt, admissionDate: membership.pupilRecord?.admissionDate ?? null, timezone: school.timezone, college }),
    college
      ? gradeCardCounts([membership.id]).then((counts) => counts.get(membership.id) ?? 0)
      : db.reportCard.count({
          where: { schoolId, studentMembershipId: membership.id, status: "PUBLISHED" },
        }),
  ]);

  const destination = input.destination?.trim().slice(0, 200) || null;
  const note = input.note?.trim().slice(0, 1000) || null;
  const lastEnrolment =
    membership.enrollments.find((e) => e.status === "ACTIVE") ??
    [...membership.enrollments].sort((a, b) => (b.removedAt ?? b.enrolledAt).getTime() - (a.removedAt ?? a.enrolledAt).getTime())[0] ??
    null;
  const klass = lastEnrolment?.class ?? null;
  const className = klass
    ? klass.section && !klass.name.toLowerCase().endsWith(klass.section.toLowerCase())
      ? `${klass.name} ${klass.section}`
      : klass.name
    : null;
  const serialYearName = (await serialYear(schoolId, leftAt)).name;

  // `$tenantTransaction`, never `$transaction`. The plain form opens a
  // transaction that nothing has bound `app.school_ids` on, so every statement
  // inside it is refused by the policy — and refused in the silent direction,
  // as zero rows rather than an error. See db.ts.
  let cancelledDemands = 0;
  let textsBlanked = 0;
  let droppedRegistrationIds: string[] = [];
  const endedSeats: EndedSeat[] = [];
  const record = await db.$tenantTransaction(async (tx: unknown) => {
    const t = tx as TenantTx;
    // A live record from an earlier stay — one written before readmission
    // closed records — is closed, not deleted: its serial stays on the
    // register (LIFECYCLE-7). This one covers the whole stay (joinedAt is the
    // first day, the counts are cumulative).
    await closeLeavingRecord(t, schoolId, membership.id, "RERECORDED");
    // The number comes from the one TC register, under its lock (LIFECYCLE-6):
    // the TC certificate already issued for this departure lends its serial,
    // otherwise the next number of the year across both papers.
    const serial = await registerSerialFor(t, schoolId, membership.id, serialYearName);
    const created = await t.schoolRecord.create({
      data: {
        schoolId,
        studentUserId: membership.userId,
        studentMembershipId: membership.id,
        schoolName: school.name,
        gradeLevel: membership.gradeLevel,
        joinedAt: membership.joinedAt,
        leftAt,
        // The document's own lines, frozen now — a renamed class or a
        // corrected birthday later does not rewrite a certificate already
        // handed to another school.
        serial,
        studentName: membership.user.name,
        // The school's register number, never the platform's student code:
        // the certificate also prints the date of birth, and the pair is
        // what a claim asks for.
        admissionNumber: membership.pupilRecord?.admissionNumber ?? null,
        birthdate: membership.user.birthdate,
        className,
        conduct: input.conduct ?? null,
        reason: input.reason,
        destination,
        note,
        attendanceMarked: counted,
        attendancePresent: present,
        reportCardCount,
        issuedByMembershipId: ctx.membershipId,
      },
      select: { id: true },
    });

    await t.membership.update({
      where: { id: membership.id },
      data: { leftAt },
    });

    // The pupil stays connected to the school as an ALUMNUS: a second
    // membership, opened in the same transaction as the leaving (3 Oct 2026).
    await openAlumnus(t as unknown as Parameters<typeof openAlumnus>[0], membership.userId, schoolId, leftAt);

    // Their enrolments end with them, on their last day. REMOVED rather than
    // deleted, exactly as `cohort.ts` does it, so last term's marks still have
    // a class to belong to.
    await t.enrollment.updateMany({
      where: { studentMembershipId: membership.id, schoolId, status: "ACTIVE" },
      data: { status: "REMOVED", removedAt: leftAt },
    });

    // A COLLEGE STUDENT'S COURSES (TA-003, testing analysis of 13 November 2026). The registrations of a term that
    // runs on past the last day are DROPPED with the leaving, so no lecture sheet, mark sheet, homework count or exam
    // roll of that term carries them; a term that ended by the last day keeps them (the student finished it). The
    // seat's status is not written here (R-20: no new writer of it); the readers hold seats and registrations to
    // leftAt through studyingOn in academics.ts. A school has no registrations and this writes nothing. The ids dropped
    // go into the leaving's audit row, so an undone leaving puts back these and no course the student dropped themselves.
    droppedRegistrationIds = (
      await t.courseRegistration.findMany({
        where: { schoolId, studentMembershipId: membership.id, status: "REGISTERED", term: { endsOn: { gt: leftOnKey } } },
        select: { id: true },
      })
    ).map((r) => r.id);
    if (droppedRegistrationIds.length > 0) {
      await t.courseRegistration.updateMany({
        where: { id: { in: droppedRegistrationIds }, schoolId, studentMembershipId: membership.id, status: "REGISTERED" },
        data: { status: "DROPPED" },
      });
    }

    // THE BUS SEAT ENDS ON THE LAST DAY (EXTRA-C11), at a college: the row stays, as the office's own ending leaves it,
    // so the trips ridden keep their rider. A seat booked to begin later never begins. What each seat's end was goes
    // into the leaving's audit row, so an undone leaving gives back these seats and none the office had ended itself.
    if (college) {
      const seats = await t.transportAllotment.findMany({
        where: { schoolId, studentMembershipId: membership.id, OR: [{ toDateKey: null }, { toDateKey: { gt: leftOnKey } }] },
        select: { id: true, fromDateKey: true, toDateKey: true },
      });
      for (const seat of seats) {
        const to = seat.fromDateKey > leftOnKey ? addDaysToKey(seat.fromDateKey, -1) : leftOnKey;
        if (seat.toDateKey !== null && seat.toDateKey <= to) continue;
        await t.transportAllotment.update({ where: { id: seat.id }, data: { toDateKey: to } });
        endedSeats.push({ id: seat.id, to, was: seat.toDateKey });
      }
    }

    // FEES AFTER THE LAST DAY (A3-journeys-15, audit of 5 October 2026). An instalment falling due after the pupil's
    // last day, with nothing paid against it, is CANCELLED: the row stays on the ledger (the office can see what was
    // demanded and when it stopped), the dues list, the reminders and the family's "outstanding" stop chasing it.
    // One with money against it (PART) is the office's to settle by refund or concession, and is left as it stands.
    // Its count goes in the audit row below.
    const afterLastDay = await t.feeDemand.updateMany({
      where: { schoolId, studentMembershipId: membership.id, status: "OPEN", paidPaise: 0, dueDate: { gt: new Date(`${leftOnKey}T00:00:00.000Z`) }, allocations: { none: {} } },
      data: { status: "CANCELLED" },
    });
    cancelledDemands = afterLastDay.count;

    // The school's stand-in guardianship (see standin-guardian.ts) ends with
    // the membership: a teacher holds guardian rights over a pupil they teach,
    // never over an alumnus. A REAL parent's guardianship is deliberately NOT
    // touched — it is what keeps the child's record reachable to the family
    // after the school is gone.
    await t.guardianship.updateMany({
      where: { studentMembershipId: membership.id, relation: "SCHOOL", status: "ACTIVE" },
      data: { status: "REVOKED" },
    });

    // TA-457 (decision 0002): the pupil leaves, and so does each family guardian with no other pupil on the roll here;
    // the number and the words of every text to them at this school are blanked, a STOP reply keeping its number.
    textsBlanked = await blankTextsOfLeavers(tx, schoolId, [membership.userId, ...(await familyGuardiansOfPupil(tx, membership.id))]);

    return created;
  });

  await audit({
    schoolId,
    actorUserId: ctx.user.id,
    action: "student.leave",
    targetType: "Membership",
    targetId: membership.id,
    // The reason is one of LEAVING_REASONS; the destination is free text the
    // office typed and stays on the record, not in the log the whole office reads.
    meta: { recordId: record.id, reason: input.reason, hasDestination: destination !== null, cancelledDemands, droppedRegistrations: droppedRegistrationIds.length, droppedRegistrationIds, textsBlanked, ...(endedSeats.length ? { endedSeats } : {}) },
  });

  /**
   * The family is told, and told what they now hold.
   *
   * A child disappearing from an app with no explanation is alarming, and the
   * certificate is the family's — they are the ones who hand it to the next
   * school. Deliberately NOT sent to the pupil: their access to this school ends
   * with the same transaction, so a notification carrying this school's id is
   * one they could never open.
   */
  await notifyGuardians(membership.id, (childName) => ({
    schoolId,
    kind: "SYSTEM",
    titleKey: "notifTitle.childRecordedLeaving",
    titleVars: { name: childName, school: school.name },
    bodyKey: "notifBody.recordHere",
    // The progress report, because that is the page the record is ON. Pointing
    // at /parent would have been a notification that lands one click short of
    // the thing it is about — the exact failure the last release spent a
    // commit fixing for report cards.
    url: `/reports/${membership.id}`,
  }));

  return { ok: true, recordId: record.id };
}

/* -------------------------------------------------------------------------- */
/* Scheduling a departure ahead of its day                                     */
/* -------------------------------------------------------------------------- */

/**
 * A LAST DAY IN THE FUTURE SCHEDULES; IT DOES NOT EXECUTE. The first
 * functional test typed 31/08 into the leaving panel and the pupil lost
 * access on the 23rd — the date was written on the certificate and ignored
 * by everything else. Now the office's intent is stored whole (date,
 * reason, destination, conduct), the pupil keeps every bit of access
 * through their last day, and the daily job runs the real departure the
 * MORNING AFTER it — same certificate, same roll-closing, same
 * notifications, same audit trail as if the office had pressed the button
 * that day. Cancelling before the day deletes the intent and nothing else
 * ever knows; re-scheduling corrects the one row.
 */

export type ScheduleInput = DepartureInput & { leaveOnKey: string };

export type ScheduledView = {
  membershipId: string;
  leaveOnKey: string;
  reason: LeavingReason;
  destination: string | null;
  note: string | null;
  conduct: Conduct | null;
};

export async function scheduleDeparture(
  ctx: ActiveContext,
  membershipId: string,
  input: ScheduleInput,
): Promise<{ ok: true; leaveOnKey: string } | { ok: false; errorKey: TranslationKey }> {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) throw new AccessError("access.onlyAnAdminCanRecordAPupil");
  const schoolId = ctx.schoolId;
  if (!LEAVING_REASONS.includes(input.reason)) return { ok: false, errorKey: "refusal.sayTransferReason" };
  if (input.conduct && !CONDUCTS.includes(input.conduct)) return { ok: false, errorKey: "refusal.sayTransferReason" };
  // A day on the calendar, not only its shape (TA-601): 2026-13-01 was kept, and the night job later dropped it.
  if (!isDateKey(input.leaveOnKey)) return { ok: false, errorKey: "refusal.leaveDateInvalid" };

  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  if (input.leaveOnKey <= todayKey(school.timezone)) {
    // Today or the past is not a schedule — the caller should record it now.
    return { ok: false, errorKey: "refusal.leaveDateNotFuture" };
  }

  const membership = await db.membership.findFirst({
    where: { id: membershipId, schoolId },
    select: { id: true, role: true, leftAt: true },
  });
  if (!membership) return { ok: false, errorKey: "refusal.pupilNotHere" };
  if (membership.role !== "STUDENT") return { ok: false, errorKey: "refusal.onlyPupilLeaves" };
  if (membership.leftAt) return { ok: false, errorKey: "refusal.alreadyLeft" };

  const data = {
    leaveOnKey: input.leaveOnKey,
    reason: input.reason,
    destination: input.destination?.trim().slice(0, 200) || null,
    note: input.note?.trim().slice(0, 1000) || null,
    conduct: input.conduct ?? null,
    scheduledByMembershipId: ctx.membershipId,
  };
  await db.scheduledDeparture.upsert({
    where: { membershipId: membership.id },
    create: { schoolId, membershipId: membership.id, ...data },
    update: data,
  });

  await audit({
    schoolId,
    actorUserId: ctx.user.id,
    action: "student.leave.schedule",
    targetType: "Membership",
    targetId: membership.id,
    meta: { leaveOn: input.leaveOnKey, reason: input.reason },
  });
  return { ok: true, leaveOnKey: input.leaveOnKey };
}

export async function cancelScheduledDeparture(
  ctx: ActiveContext,
  membershipId: string,
): Promise<{ ok: true } | { ok: false; errorKey: TranslationKey }> {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) throw new AccessError("access.onlyAnAdminCanRecordAPupil");
  // TA-046: a member of staff's kept last working day is given up by the same door, and audited as theirs.
  const whose = await db.membership.findFirst({ where: { id: membershipId, schoolId: ctx.schoolId }, select: { role: true } });
  const removed = await db.scheduledDeparture.deleteMany({ where: { membershipId, schoolId: ctx.schoolId } });
  if (removed.count === 0) return { ok: false, errorKey: "refusal.nothingScheduled" };
  await audit({
    schoolId: ctx.schoolId,
    actorUserId: ctx.user.id,
    action: whose && (SCHOOL_STAFF_ROLES as readonly string[]).includes(whose.role) ? "staff.leave.unschedule" : "student.leave.unschedule",
    targetType: "Membership",
    targetId: membershipId,
  });
  return { ok: true };
}

/**
 * Executes every scheduled departure whose last day has PASSED in its
 * school's own timezone — the morning after, not the morning of, because a
 * child attends their last day. Runs as the daily job; each departure goes
 * through `recordDeparture` under the scheduling admin's identity (or any
 * active admin's, if they have gone), so the certificate, audit row and
 * notifications are indistinguishable from a hand-recorded one. A row whose
 * pupil already left by hand in the meantime is dropped as stale.
 */
export async function runDueDepartures(now: Date = new Date(), scope: { schoolIds?: string[] } = {}): Promise<{
  executed: number;
  skippedStale: number;
  /** Due, but nobody to act: the school has no active admin. The row STAYS and is retried nightly — and counted here, per school, so /root/jobs/schools can say which school is silently accumulating a leaver nobody executes. It used to be a console.error and nothing else. */
  stuck: number;
  /** Due, and its execution threw: the row stays and is retried the next night (TA-203). */
  failed: number;
  perSchool: Record<string, { executed?: number; stale?: number; stuck?: number; failed?: number }>;
}> {
  // A test passes its own schools: with a far-future clock and no scope the
  // job once executed the demo schools' scheduled leavers (3 Oct 2026). Now
  // refused, as the retention sweep refuses one (LIFECYCLE-10): a clock more
  // than a day ahead runs only on the schools it names.
  if (!scope.schoolIds && now.getTime() - Date.now() > 86_400_000) {
    throw new Error(`departures: refusing an unscoped run with a clock ${Math.round((now.getTime() - Date.now()) / 86_400_000)} days in the future`);
  }
  const due = await db.scheduledDeparture.findMany({
    where: scope.schoolIds ? { schoolId: { in: scope.schoolIds } } : undefined,
    include: { school: { select: { id: true, timezone: true, kind: true } }, membership: { select: { role: true } } },
    orderBy: { leaveOnKey: "asc" },
  });
  let executed = 0;
  let skippedStale = 0;
  let stuck = 0;
  let failed = 0;
  const perSchool: Record<string, { executed?: number; stale?: number; stuck?: number; failed?: number }> = {};
  const add = (schoolId: string, key: "executed" | "stale" | "stuck" | "failed") => {
    const row = (perSchool[schoolId] ??= {});
    row[key] = (row[key] ?? 0) + 1;
  };
  for (const row of due) {
    if (row.leaveOnKey >= todayKey(row.school.timezone, now)) continue; // not yet past
    const actorMembership =
      (row.scheduledByMembershipId
        ? await db.membership.findFirst({
            where: { id: row.scheduledByMembershipId, schoolId: row.schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null },
            select: { id: true, userId: true },
          })
        : null) ??
      (await db.membership.findFirst({
        where: { schoolId: row.schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null },
        select: { id: true, userId: true },
      }));
    if (!actorMembership) {
      console.error("[departures] no active admin to act for school", row.schoolId);
      stuck++;
      add(row.schoolId, "stuck");
      continue;
    }
    const ctx: ActiveContext = {
      sessionId: "scheduled-departure",
      membershipId: actorMembership.id,
      schoolId: row.schoolId,
      role: "ADMIN",
      user: {
        id: actorMembership.userId, name: "", preferredName: null, email: null, avatarKey: null,
        isMinor: false, isSuperuser: false, isAppAdmin: false,
        prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null },
      },
    };
    const result = await forSchool(row.schoolId, async (): Promise<DepartureResult> => {
      // TA-046: a member of staff's kept last working day writes their leftAt through the one writer, under the
      // scheduling admin's identity; no certificate. Imported here, not at the top, as college-records is.
      if ((SCHOOL_STAFF_ROLES as readonly string[]).includes(row.membership.role)) {
        const { writeStaffLeaving } = await import("./staff-leaving");
        const done = await writeStaffLeaving({ schoolId: row.schoolId, membershipId: row.membershipId, lastDay: row.leaveOnKey, reason: row.reason as Parameters<typeof writeStaffLeaving>[0]["reason"], actorUserId: ctx.user.id, via: "scheduled" });
        return done.ok ? { ok: true, recordId: "" } : { ok: false, errorKey: done.errorKey };
      }
      // At a college the kept day is carried out as the college's leaving (TA-268): the clearance, the programme
      // enrolment and the caution return with it. Imported here, not at the top: college-records imports this file.
      if (isCollegeKind(row.school.kind)) {
        const { leaveCollege } = await import("./college-records");
        try {
          await leaveCollege(ctx, row.membershipId, { leftOn: row.leaveOnKey, reason: row.reason as LeavingReason, conduct: (row.conduct as Conduct | null) ?? null, destination: row.destination, note: row.note }, now);
        } catch (error) {
          // A line open on the clearance is not a stale intent: thrown on, so the row stays for the next night.
          if (error instanceof AccessError && error.key !== "collegeOffice.refuseNoDuesOpen") return { ok: false, errorKey: error.key };
          throw error;
        }
        const written = await db.schoolRecord.findFirst({ where: { schoolId: row.schoolId, studentMembershipId: row.membershipId }, select: { id: true } });
        return { ok: true, recordId: written?.id ?? "" };
      }
      return recordDeparture(ctx, row.membershipId, {
        reason: row.reason as LeavingReason,
        destination: row.destination,
        note: row.note,
        conduct: (row.conduct as Conduct | null) ?? null,
        leftOn: momentOfDay(row.leaveOnKey),
      });
    }).catch((error) => {
      console.error("[departures] failed for", row.membershipId, error);
      return null;
    });
    if (result === null) {
      // THREW (TA-203): a dropped connection, the transaction's limit, a serial clash. Nothing about the intent is
      // stale, so the row STAYS and the next night tries again; counted per school as failed, like `stuck`.
      failed++;
      add(row.schoolId, "failed");
      continue;
    }
    if (result.ok) {
      executed++;
      add(row.schoolId, "executed");
    } else {
      // Already left by hand, or otherwise unactionable: the intent is stale.
      skippedStale++;
      add(row.schoolId, "stale");
      console.error("[departures] stale schedule dropped for", row.membershipId, "errorKey" in result ? result.errorKey : "");
    }
    await db.scheduledDeparture.deleteMany({ where: { id: row.id } });
  }
  return { executed, skippedStale, stuck, failed, perSchool };
}

/**
 * Days marked and days there over the pupil's WHOLE stay: from the earlier of
 * the day they joined and the record's admission date, to `toKey` — the
 * leaving day, or today for a pupil still on the roll. Late counts as present,
 * matching every other attendance figure in this codebase. The one definition
 * behind the leaving certificate's figure and the certificate template's
 * [[record.attendance]], so the two papers agree. A COLLEGE marks lectures and
 * keeps no daily register, so its figure is lectures (EXTRA-X13): held and
 * marked for the student, a cancelled one left out.
 */
export async function stayAttendance(
  schoolId: string,
  studentMembershipId: string,
  toKey: string,
  stay?: { joinedAt: Date; admissionDate: Date | null; timezone: string; college: boolean },
): Promise<{ marked: number; present: number; fromKey: string }> {
  let facts = stay;
  if (!facts) {
    const m = await db.membership.findUniqueOrThrow({ where: { id: studentMembershipId }, select: { joinedAt: true, pupilRecord: { select: { admissionDate: true } }, school: { select: { timezone: true, kind: true } } } });
    facts = { joinedAt: m.joinedAt, admissionDate: m.pupilRecord?.admissionDate ?? null, timezone: m.school.timezone, college: isCollegeKind(m.school.kind) };
  }
  // joinedAt is an instant, read in the school's zone; the admission date is a date-only value stored at UTC midnight.
  const joinedKey = dateKeyInZone(facts.joinedAt, facts.timezone);
  const admittedKey = facts.admissionDate ? facts.admissionDate.toISOString().slice(0, 10) : null;
  const fromKey = admittedKey && admittedKey < joinedKey ? admittedKey : joinedKey;
  // `groupBy` in the database rather than rows into memory, the same as
  // insights.ts — a pupil with six years of registers is thousands of rows.
  const byStatus = facts.college
    ? await db.lectureAttendance.groupBy({
        by: ["status"],
        where: { schoolId, studentMembershipId, lecture: { cancelledAt: null, dateKey: { gte: fromKey, lte: toKey } } },
        _count: { _all: true },
      })
    : await db.attendanceRecord.groupBy({
        by: ["status"],
        where: { schoolId, studentMembershipId, session: { dateKey: { gte: fromKey, lte: toKey } } },
        _count: { _all: true },
      });
  const marked = byStatus.reduce((sum, row) => sum + row._count._all, 0);
  const present = byStatus.filter((row) => row.status === "PRESENT" || row.status === "LATE").reduce((sum, row) => sum + row._count._all, 0);
  return { marked, present, fromKey };
}

/** A college's grade cards by student: the sessions a card stands for, so one printed twice counts once and a withdrawn one not at all. */
export async function gradeCardCounts(studentMembershipIds: string[]): Promise<Map<string, number>> {
  const cards = await db.examDocument.findMany({ where: { studentMembershipId: { in: studentMembershipIds }, kind: "GRADE_CARD", revokedAt: null }, distinct: ["studentMembershipId", "sessionId"], select: { studentMembershipId: true } });
  const counts = new Map<string, number>();
  for (const c of cards) counts.set(c.studentMembershipId, (counts.get(c.studentMembershipId) ?? 0) + 1);
  return counts;
}

/**
 * The year a serial is numbered under: the academic year the leaving day
 * falls in, by its name — TC/2026–27/0001, as every other paper the school
 * issues — or, for a school with no year covering that day, the calendar
 * year of the leaving day in the school's zone, the form the earliest
 * serials took. Years already issued keep their serials as they are.
 */
async function serialYear(schoolId: string, leftAt: Date): Promise<{ name: string; fromKey: string; toKey: string; timezone: string }> {
  const [school, years] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } }),
    db.academicYear.findMany({ where: { schoolId }, orderBy: { startDate: "desc" }, select: { name: true, startDate: true, endDate: true } }),
  ]);
  const leftOnKey = dateKeyInZone(leftAt, school.timezone);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const covering = years.find((y) => day(y.startDate) <= leftOnKey && leftOnKey <= day(y.endDate));
  if (covering) return { name: covering.name, fromKey: day(covering.startDate), toKey: day(covering.endDate), timezone: school.timezone };
  const year = leftOnKey.slice(0, 4);
  return { name: year, fromKey: `${year}-01-01`, toKey: `${year}-12-31`, timezone: school.timezone };
}

/**
 * THE TC REGISTER (LIFECYCLE-6, 4 Oct 2026). The school's own numbering,
 * TC/<year name>/<n> with n counting from one each year, is ONE series for
 * the two papers a departure can carry: the leaving record written here and a
 * certificate the office issues from a template whose prefix is TC
 * (certificates.ts). Two counters, one per table, once printed
 * TC/2027–28/0001 on two different pupils' papers.
 *
 * WHY THE RECORD AND THE CERTIFICATE SHARE A NUMBER rather than each taking
 * its own: a TC number names a departure, and the two papers are that
 * departure written twice (the record's own document and the template's).
 * So the TC certificate issued to a pupil who has a leaving record prints the
 * record's serial, and a record written after a TC certificate was issued
 * takes the certificate's; only a paper with no partner draws a fresh number.
 * Numbers are drawn under one advisory lock per school, so the record and the
 * certificate cannot take the same number at once. `data:audit`'s
 * tc-register check holds it: no serial on papers of two pupils, numbers 1..n.
 */
export async function lockTcRegister(t: { $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown> }, schoolId: string): Promise<void> {
  await t.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`tc-register:${schoolId}`}))`;
}

/** The highest number the register holds under `prefix` ("TC/2026–27/"), across the leaving records and the issued certificates. */
export async function registerMax(t: Pick<TenantTx, "schoolRecord" | "issuedCertificate"> | typeof db, schoolId: string, prefix: string): Promise<number> {
  const c = t as Pick<TenantTx, "schoolRecord" | "issuedCertificate">;
  const [record, certificate] = await Promise.all([
    c.schoolRecord.findFirst({ where: { schoolId, serial: { startsWith: prefix } }, orderBy: { serial: "desc" }, select: { serial: true } }),
    c.issuedCertificate.findFirst({ where: { schoolId, serial: { startsWith: prefix } }, orderBy: { serial: "desc" }, select: { serial: true } }),
  ]);
  const n = (serial: string | null | undefined) => (serial ? Number(serial.slice(prefix.length)) || 0 : 0);
  return Math.max(n(record?.serial), n(certificate?.serial));
}

/** The serial a new leaving record takes, inside the caller's transaction: the departure's live TC certificate's, else the next free number. */
async function registerSerialFor(t: TenantTx, schoolId: string, membershipId: string, yearName: string): Promise<string> {
  await lockTcRegister(t, schoolId);
  const cert = await t.issuedCertificate.findFirst({
    where: { schoolId, studentMembershipId: membershipId, kind: "TC", revokedAt: null, serial: { startsWith: "TC/" } },
    orderBy: { issuedAt: "desc" },
    select: { serial: true },
  });
  if (cert && !(await t.schoolRecord.findFirst({ where: { schoolId, serial: cert.serial }, select: { serial: true } }))) return cert.serial;
  const prefix = `TC/${yearName}/`;
  return `${prefix}${String((await registerMax(t, schoolId, prefix)) + 1).padStart(4, "0")}`;
}

/**
 * Closes a membership's live leaving record instead of deleting it
 * (LIFECYCLE-7): readmission, an undone departure and a departure recorded
 * again all keep the serial on the register. The closed row lets go of the
 * membership, so the next departure writes a new live one and no certificate
 * or guardian reads the old leaving day.
 */
export async function closeLeavingRecord(
  t: { schoolRecord: { updateMany(args: unknown): Promise<{ count: number }> } },
  schoolId: string,
  membershipId: string,
  reason: "READMITTED" | "UNDONE" | "RERECORDED",
  at: Date = new Date(),
): Promise<number> {
  const closed = await t.schoolRecord.updateMany({
    where: { schoolId, studentMembershipId: membershipId },
    data: { studentMembershipId: null, formerMembershipId: membershipId, supersededAt: at, supersededReason: reason },
  });
  return closed.count;
}

/** The next number of a year, outside a transaction (the legacy numbering's fallback). */
async function nextSerial(schoolId: string, leftAt: Date): Promise<string> {
  const { name } = await serialYear(schoolId, leftAt);
  const prefix = `TC/${name}/`;
  return `${prefix}${String((await registerMax(db, schoolId, prefix)) + 1).padStart(4, "0")}`;
}

/**
 * Rows from before the document existed carry no serial. They are numbered
 * together, every unnumbered row of that year in the order the pupils left —
 * not the order the office happens to open them — after the highest already
 * issued; the row asked for gets its serial back.
 */
async function numberLegacyRows(schoolId: string, recordId: string, leftAt: Date): Promise<string> {
  const year = await serialYear(schoolId, leftAt);
  const prefix = `TC/${year.name}/`;
  const [last, unnumbered] = await Promise.all([
    registerMax(db, schoolId, prefix),
    db.schoolRecord.findMany({ where: { schoolId, serial: null }, orderBy: [{ leftAt: "asc" }, { createdAt: "asc" }], select: { id: true, leftAt: true } }),
  ]);
  let n = last;
  let mine: string | null = null;
  for (const row of unnumbered) {
    const key = dateKeyInZone(row.leftAt, year.timezone);
    if (key < year.fromKey || key > year.toKey) continue;
    n += 1;
    const serial = `${prefix}${String(n).padStart(4, "0")}`;
    await db.schoolRecord.update({ where: { id: row.id }, data: { serial } });
    if (row.id === recordId) mine = serial;
  }
  return mine ?? nextSerial(schoolId, leftAt);
}

/* -------------------------------------------------------------------------- */
/* The certificate as a document                                               */
/* -------------------------------------------------------------------------- */

/**
 * Everything the printed transfer certificate says. Frozen fields come off
 * the row; the issuing school's address and logo are read live, because a
 * school that moved still wants its letterhead right, and nothing on the
 * letterhead is a fact about the child.
 */
export type CertificateView = {
  id: string;
  serial: string | null;
  /** `timezone` is the school's: the days the paper prints are the instants read in it. */
  /** No join code: the document is handed across a counter, and that code lets its holder join the school. */
  school: { name: string; addressLine: string | null; logoPath: string | null; timezone: string };
  studentName: string;
  /** The school's own admission register number; null where the school holds none. */
  admissionNumber: string | null;
  birthdate: Date | null;
  className: string | null;
  gradeLevel: string | null;
  joinedAt: Date;
  leftAt: Date;
  reason: LeavingReason;
  conduct: Conduct | null;
  destination: string | null;
  note: string | null;
  attendanceMarked: number;
  attendancePresent: number;
  attendancePercent: number | null;
  reportCardCount: number;
  /** A college's paper: the attendance is lectures and the count is grade cards; a figure of 0 has nothing recorded behind it and its line is left out. */
  college: boolean;
  issuedAt: Date;
  issuedBy: string | null;
  /** The reader is the issuing school's office, not the family. */
  issuedHere: boolean;
};

/**
 * Who may see the document: the child, an active guardian, an admin of the
 * school that issued it, or the staff of the school the child is at now —
 * each named in the query (TA-205), not left to the row policy, which opens
 * the issuing school's rows to every member of it. The first two are also settled by the row policy —
 * the record is read with NO tenant bound, and Postgres opens it to the
 * person it is about (student-record.ts explains why that is not a
 * shortcut). The office reads its own rows with its school bound, the
 * ordinary way. A guessed id is null in every case, never "not yours".
 */
export async function certificateFor(ctx: ActiveContext, recordId: string): Promise<CertificateView | null> {
  // The office of the ISSUING school reads its own row and may fill a legacy
  // row's lines; the office of the school that has the child NOW reads the same
  // document the way a family does (the policy's roll clause lets it through;
  // the transfer walk of 6 Oct 2026 found the page answering 404 to it).
  const office = ctx.role === "ADMIN" && ctx.schoolId ? ctx.schoolId : null;
  const own = office ? await db.schoolRecord.findFirst({ where: { id: recordId, schoolId: office } }) : null;
  const asOffice = Boolean(own);
  // Everybody else reads a LIVE record only, and only as the person it is about (TA-205): the child, an active
  // guardian of the membership it was written on, or a member of staff of a school the child is on the roll of now.
  // The row policy alone opened every record of the issuing school to any member of it holding the id — a
  // classmate, a teacher, another child's parent.
  const onRollHere = ctx.schoolId && ctx.role && (SCHOOL_STAFF_ROLES as readonly string[]).includes(ctx.role)
    ? [{ student: { memberships: { some: { schoolId: ctx.schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null } } } }]
    : [];
  const row =
    own ??
    (await db.schoolRecord.findFirst({
      where: office
        ? // Another school's office: only for a child on ITS roll now (the policy's clause, spelled out so the fence holds without it).
          { id: recordId, supersededAt: null, student: { memberships: { some: { schoolId: office, role: "STUDENT", status: "ACTIVE", leftAt: null } } } }
        : {
            id: recordId,
            supersededAt: null,
            OR: [{ studentUserId: ctx.user.id }, { membership: { guardianships: { some: { parentUserId: ctx.user.id, status: "ACTIVE" } } } }, ...onRollHere],
          },
    }));
  if (!row) return null;

  // A row from before the document existed gets its lines filled on first
  // reading by the office — the serial, the name, the register number — from
  // what the school still holds. The family's reading changes nothing.
  if (asOffice && row.serial === null) {
    const m = await db.membership.findUnique({
      where: { id: row.studentMembershipId ?? row.formerMembershipId ?? "" },
      select: { pupilRecord: { select: { admissionNumber: true } }, user: { select: { name: true, birthdate: true } } },
    });
    const serial = await numberLegacyRows(row.schoolId, row.id, row.leftAt);
    await db.schoolRecord.update({
      where: { id: row.id },
      data: {
        studentName: row.studentName ?? m?.user.name ?? null,
        admissionNumber: row.admissionNumber ?? m?.pupilRecord?.admissionNumber ?? null,
        birthdate: row.birthdate ?? m?.user.birthdate ?? null,
      },
    });
    row.serial = serial;
    row.studentName = row.studentName ?? m?.user.name ?? null;
    row.admissionNumber = row.admissionNumber ?? m?.pupilRecord?.admissionNumber ?? null;
    row.birthdate = row.birthdate ?? m?.user.birthdate ?? null;
  }

  // Letterhead and signatory: the issuing school's, read with that school
  // bound — the one narrow widening student-record.ts allows for names.
  // The school id came back out of a row Postgres already opened to this
  // reader, so the widening is to exactly that school — the switcher's rule.
  const [school, issuer, student] = await forOwnSchools(ctx.user.id, [row.schoolId], async () => {
    return Promise.all([
      db.school.findUnique({ where: { id: row.schoolId }, select: { name: true, addressLine: true, logoPath: true, timezone: true, kind: true } }),
      row.issuedByMembershipId
        ? db.membership.findUnique({ where: { id: row.issuedByMembershipId }, select: { user: { select: { name: true } } } })
        : Promise.resolve(null),
      row.studentName ? Promise.resolve(null) : db.user.findUnique({ where: { id: row.studentUserId }, select: { name: true } }),
    ]);
  });
  const college = isCollegeKind(school?.kind);
  // Somebody who reads a college's paper as neither an office, nor the student, nor staff of the place the student is at now: a guardian.
  const family = college && !own && !office && row.studentUserId !== ctx.user.id && !(onRollHere.length > 0 && (await db.membership.findFirst({ where: { userId: row.studentUserId, schoolId: ctx.schoolId!, role: "STUDENT", status: "ACTIVE", leftAt: null }, select: { id: true } })));
  const shown = withheldFigures(row, family ? await forOwnSchools(ctx.user.id, [row.schoolId], () => figuresOpenTo(ctx.user.id, [row.studentMembershipId])) : null);

  return {
    id: row.id,
    serial: row.serial,
    school: {
      name: row.schoolName,
      addressLine: school?.addressLine ?? null,
      logoPath: school?.logoPath ?? null,
      timezone: school?.timezone ?? "UTC",
    },
    studentName: row.studentName ?? student?.name ?? "",
    admissionNumber: row.admissionNumber,
    birthdate: row.birthdate,
    className: row.className,
    gradeLevel: row.gradeLevel,
    joinedAt: row.joinedAt,
    leftAt: row.leftAt,
    reason: row.reason as LeavingReason,
    conduct: (row.conduct as Conduct | null) ?? null,
    destination: row.destination,
    note: row.note,
    attendanceMarked: shown.attendanceMarked,
    attendancePresent: shown.attendancePresent,
    attendancePercent: shown.attendanceMarked === 0 ? null : Math.round((shown.attendancePresent * 100) / shown.attendanceMarked),
    reportCardCount: shown.reportCardCount,
    college,
    issuedAt: row.createdAt,
    issuedBy: issuer?.user.name ?? null,
    issuedHere: Boolean(asOffice),
  };
}

/**
 * What a guardian may read of the figures a leaving record froze. An adult's lectures and grade cards at a college are
 * the adult's own (student-consent.ts), on the record as everywhere else: without the grant the figure is not said.
 * At a school no grant applies and everything is open. Bound to the records' schools by the caller.
 */
type OpenFigures = { attendance: Set<string>; results: Set<string> };
async function figuresOpenTo(guardianUserId: string, membershipIds: (string | null)[]): Promise<OpenFigures> {
  const ids = membershipIds.filter((id): id is string => id !== null);
  const [attendance, results] = await Promise.all([studentsGuardianMaySee(ids, "ATTENDANCE", guardianUserId), studentsGuardianMaySee(ids, "RESULTS", guardianUserId)]);
  return { attendance: new Set(attendance), results: new Set(results) };
}
function withheldFigures<T extends { studentMembershipId: string | null; attendanceMarked: number; attendancePresent: number; reportCardCount: number }>(row: T, open: OpenFigures | null): T {
  if (!open) return row;
  const id = row.studentMembershipId ?? "";
  return { ...row, ...(open.attendance.has(id) ? {} : { attendanceMarked: 0, attendancePresent: 0 }), ...(open.results.has(id) ? {} : { reportCardCount: 0 }) };
}

/**
 * Undoes a departure recorded by mistake.
 *
 * IT MUST BE UNDOABLE, and not as a courtesy. "Left" is typed next to "paused"
 * in a list of two hundred children, the wrong row gets clicked, and the child
 * loses access to their school that afternoon. The alternative to an undo button
 * is a database console.
 *
 * The certificate is DELETED rather than marked withdrawn, and this is the one
 * place in this codebase that deletes rather than tombstones. The reasoning is
 * narrow: a certificate that was never true was issued to nobody, and leaving a
 * withdrawn one behind means the receiving school can read a document its
 * issuer has retracted. Nothing about the pupil is lost — marks, registers and
 * report cards are untouched, because they always were.
 *
 * ENROLMENTS ARE NOT RESTORED, deliberately. This puts the child back in the
 * school; which classes they are on is the admin's decision and is one click
 * away on the class page. Guessing would silently re-add a child to a class the
 * school had already moved them out of.
 *
 * A COLLEGE'S PROGRAMME IS THE EXCEPTION (EXTRA-X09): no screen can open a
 * closed enrolment, and the yearly fees are raised for open ones alone, so the
 * ones this leaving closed are opened again with it (`reopenEnrolments`).
 */
export async function undoDeparture(
  ctx: ActiveContext,
  membershipId: string,
): Promise<{ ok: boolean; errorKey?: TranslationKey; /** Their research guide had no place left, or has left: another is to be named. */ guideGone?: true }> {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) {
    throw new AccessError("access.onlyAnAdminCanUndoALeaving");
  }
  const schoolId = ctx.schoolId;

  const membership = await db.membership.findFirst({
    where: { id: membershipId, schoolId, role: "STUDENT" },
    select: { id: true, leftAt: true, userId: true },
  });
  if (!membership) return { ok: false, errorKey: "refusal.pupilNotHere" };
  if (!membership.leftAt) return { ok: false, errorKey: "refusal.notLeft" };
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, timezone: true, kind: true } });
  // A pupil who is on another school's roll now is not put back on this one: the test the intake and the admission ask
  // before they bring a pupil over (onAnotherRoll, pen.ts). Refused before anything is written.
  if (await onAnotherRoll(schoolId, membership.userId)) {
    return { ok: false, errorKey: isCollegeKind(school.kind) ? "refusal.onAnotherRollCollege" : "refusal.onAnotherRoll" };
  }
  // The leaving cancelled every later instalment nothing was paid against, counted from this day (recordDeparture).
  const leftOnKey = dateKeyInZone(membership.leftAt, school.timezone);

  let reopenedDemands = 0;
  let restoredLines = 0;
  let settlementRemoved = false;
  let restoredRegistrations = 0;
  let restoredSeats = 0;
  let reopenedEnrolments = 0;
  // Loaded here: it reads the exam cell, which this file's other readers have no need of.
  const { keepGuides, tellGuideTaken } = await import("./academics-tracks");
  let guideTaken: Awaited<ReturnType<typeof keepGuides>> = [];
  const placeMoved = await db.$tenantTransaction(async (tx: unknown) => {
    const t = tx as TenantTx;
    // ONE ORDER OF THE PUPIL'S ROWS: the account's row, then the place and the alumnus place, then the leaving record, the
    // order in which a joining of two accounts takes them (account-merge.ts), so that neither waits on the other in a
    // circle. The lock holds off every other writer of the account's row and every other such lock; it holds off no row
    // that only names the account.
    await t.$queryRaw`SELECT id FROM "User" WHERE id = ${membership.userId} FOR NO KEY UPDATE`;
    // Under that lock the place is read again, by its id at this school. Where it is no longer the place of the account
    // read before the lock, as after a joining of two accounts that held the account's row first, nothing is written: the undo is to
    // be tried again, and then reads the place as it stands.
    const placeNow = await t.membership.findFirst({ where: { id: membership.id, schoolId }, select: { userId: true } });
    if (!placeNow || placeNow.userId !== membership.userId) return true;
    // THE COURSES THE LEAVING DROPPED ARE TAKEN AGAIN (TA-003). recordDeparture set a college student's registrations
    // of a running term to DROPPED and named them in its audit row; the row of this leaving is the one naming the live
    // record, read before the record is closed below. Only those ids, and only while still DROPPED, go back to
    // REGISTERED: a course the student dropped themselves is not among them, and the closed registration window would
    // otherwise keep the student off every lecture and mark sheet of the term.
    const live = await (t.schoolRecord as unknown as { findFirst(args: unknown): Promise<{ id: string; reason: string } | null> }).findFirst({
      where: { schoolId, studentMembershipId: membership.id },
      select: { id: true, reason: true },
    });
    if (live && isCollegeKind(school.kind)) reopenedEnrolments = await reopenEnrolments(t, schoolId, membership.id, live);
    if (live) {
      const leaves = await t.auditLog.findMany({
        where: { schoolId, action: "student.leave", targetType: "Membership", targetId: membership.id },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { meta: true },
      });
      const meta = leaves.map((r) => readJson<{ recordId?: unknown; droppedRegistrationIds?: unknown; endedSeats?: unknown }>(r.meta, {})).find((m) => m.recordId === live.id);
      const ids = Array.isArray(meta?.droppedRegistrationIds) ? meta.droppedRegistrationIds.filter((id): id is string => typeof id === "string") : [];
      if (ids.length > 0) {
        restoredRegistrations = (
          await t.courseRegistration.updateMany({
            where: { id: { in: ids }, schoolId, studentMembershipId: membership.id, status: "DROPPED" },
            data: { status: "REGISTERED" },
          })
        ).count;
      }
      // The bus seats the leaving ended are held again (EXTRA-C11), each to the last day it had before; one the office
      // has ended on another day since is left as it stands.
      for (const seat of Array.isArray(meta?.endedSeats) ? (meta.endedSeats as EndedSeat[]) : []) {
        if (typeof seat?.id !== "string" || typeof seat.to !== "string") continue;
        restoredSeats += (
          await t.transportAllotment.updateMany({
            where: { id: seat.id, schoolId, studentMembershipId: membership.id, toDateKey: seat.to },
            data: { toDateKey: typeof seat.was === "string" ? seat.was : null },
          })
        ).count;
      }
    }
    await t.membership.update({ where: { id: membership.id }, data: { leftAt: null } });
    // A research student takes a place of their guide again, where there is one.
    if (isCollegeKind(school.kind)) guideTaken = await keepGuides(tx, schoolId, membership.id, ctx.user.id);
    // The account's mark, stated with the place under the account's lock: with no date of birth on record and the place
    // on the roll or paused, under eighteen, as a student. The writer of the mark, called after the undo's row, marks
    // the account as the rule has it (under-eighteen.ts).
    await t.user.updateMany({ where: { id: membership.userId, birthdate: null, memberships: { some: { id: membership.id, leftAt: null, status: { in: ["ACTIVE", "SUSPENDED"] } } } }, data: { isMinor: true } });
    // Back on the roll, so no longer an alumnus here.
    await closeAlumnus(t as unknown as Parameters<typeof closeAlumnus>[0], membership.userId, schoolId);
    // Closed, not deleted: a serial the office may already have printed stays on the register (LIFECYCLE-7). After the
    // pupil's two places, as the order above has it.
    await closeLeavingRecord(t, schoolId, membership.id, "UNDONE");

    // WHAT THE LEAVING STOPPED CHASING IS ASKED FOR AGAIN (TA-200). The instalments the departure cancelled — the
    // same rule as its cancel and as the settlement's "cancelled by the departure" list: CANCELLED, due after the
    // last day, nothing paid against them — are OPEN again, so the dues list, the reminders and the family's
    // outstanding figure are as they were before the mistake.
    const reopened = await t.feeDemand.updateMany({
      where: { schoolId, studentMembershipId: membership.id, status: "CANCELLED", paidPaise: 0, dueDate: { gt: new Date(`${leftOnKey}T00:00:00.000Z`) }, allocations: { none: {} } },
      data: { status: "OPEN" },
    });
    reopenedDemands = reopened.count;
    // A settlement on leaving made in between is taken back with the leaving it settled: the lines it waived owe
    // their balance again (OPEN, or PART where something was paid), and the row — one per membership — goes, so a
    // later real leaving can be settled.
    const settlement = await t.leavingSettlement.findUnique({ where: { studentMembershipId: membership.id }, select: { id: true, linesJson: true } });
    if (settlement) {
      const waived = readJson<{ demandId: string; choice: string }[]>(settlement.linesJson, []).filter((l) => l.choice === "CANCEL").map((l) => l.demandId);
      if (waived.length > 0) {
        const unpaid = await t.feeDemand.updateMany({ where: { id: { in: waived }, schoolId, studentMembershipId: membership.id, status: "WAIVED", paidPaise: 0 }, data: { status: "OPEN" } });
        const part = await t.feeDemand.updateMany({ where: { id: { in: waived }, schoolId, studentMembershipId: membership.id, status: "WAIVED", paidPaise: { gt: 0 } }, data: { status: "PART" } });
        restoredLines = unpaid.count + part.count;
      }
      await t.leavingSettlement.delete({ where: { id: settlement.id } });
      settlementRemoved = true;
    }
    return false;
  });
  if (placeMoved) return { ok: false, errorKey: "common.tryAgain" };

  await audit({
    schoolId,
    actorUserId: ctx.user.id,
    action: "student.leave.undo",
    targetType: "Membership",
    targetId: membership.id,
    meta: { reopenedDemands, restoredLines, settlementRemoved, restoredRegistrations, ...(restoredSeats ? { restoredSeats } : {}), ...(reopenedEnrolments ? { reopenedEnrolments } : {}) },
  });

  // The mark stored on the account follows the rule once the place stands again (under-eighteen.ts).
  await storedMarkFollows("student.leave.undo", [membership.userId]);
  await tellGuideTaken(schoolId, membership.id, guideTaken);

  // The family was told of the leaving, and holds its paper; they are told it is withdrawn (TA-411).
  await notifyGuardians(membership.id, (childName) => ({
    schoolId,
    kind: "SYSTEM",
    titleKey: "notifTitle.childLeavingUndone",
    titleVars: { name: childName, school: school.name },
    bodyKey: "notifBody.leavingUndone",
    url: `/reports/${membership.id}`,
  })).catch((error) => console.error("[undoDeparture] guardians not told", error));

  return { ok: true, ...(guideTaken.length ? { guideGone: true as const } : {}) };
}

/**
 * The programme enrolments an undone leaving closed, ACTIVE again. The leaving's own log row (college-records.ts
 * leaveCollege, action college.leaving) names them, and those alone are opened: one closed before the leaving stays
 * closed. A leaving from before the log named them opens the programme the student is seated in (or the only one they
 * have), and only where none is open and it stands closed as this leaving would have closed it.
 */
async function reopenEnrolments(t: TenantTx, schoolId: string, membershipId: string, live: { id: string; reason: string }): Promise<number> {
  const logs = await t.auditLog.findMany({ where: { schoolId, action: "college.leaving", targetType: "Membership", targetId: membershipId }, orderBy: { createdAt: "desc" }, take: 20, select: { meta: true } });
  const named = logs.map((l) => readJson<{ recordId?: unknown; closedEnrolmentIds?: unknown }>(l.meta, {})).find((m) => m.recordId === live.id)?.closedEnrolmentIds;
  const closedAs = live.reason === "GRADUATED" ? "COMPLETED" : "LEFT";
  let ids: string[];
  if (Array.isArray(named)) ids = named.filter((id): id is string => typeof id === "string");
  else {
    const [enrolments, seat] = await Promise.all([t.programmeEnrolment.findMany({ where: { schoolId, studentMembershipId: membershipId }, select: { id: true, programmeId: true, status: true } }), t.studentProgramme.findUnique({ where: { studentMembershipId: membershipId }, select: { programmeId: true } })]);
    const own = seat ? enrolments.find((e) => e.programmeId === seat.programmeId) : enrolments.length === 1 ? enrolments[0] : undefined;
    ids = own && !enrolments.some((e) => e.status === "ACTIVE") ? [own.id] : [];
  }
  if (ids.length === 0) return 0;
  return (await t.programmeEnrolment.updateMany({ where: { id: { in: ids }, schoolId, studentMembershipId: membershipId, status: closedAs }, data: { status: "ACTIVE" } })).count;
}

/* -------------------------------------------------------------------------- */
/* Reading one                                                                 */
/* -------------------------------------------------------------------------- */

function toView(
  row: {
    id: string;
    schoolId: string;
    schoolName: string;
    gradeLevel: string | null;
    joinedAt: Date;
    leftAt: Date;
    reason: string;
    destination: string | null;
    note: string | null;
    attendanceMarked: number;
    attendancePresent: number;
    reportCardCount: number;
  },
  viewingSchoolId: string | null,
  colleges: Set<string>,
  zones: Map<string, string>,
): SchoolRecordView {
  return {
    id: row.id,
    timeZone: zones.get(row.schoolId) ?? "UTC",
    schoolName: row.schoolName,
    gradeLevel: row.gradeLevel,
    joinedAt: row.joinedAt,
    leftAt: row.leftAt,
    reason: row.reason as LeavingReason,
    destination: row.destination,
    note: row.note,
    attendanceMarked: row.attendanceMarked,
    attendancePresent: row.attendancePresent,
    // NULL, NOT ZERO, when nothing was ever marked — the same rule as every
    // other attendance figure here. A pupil who joined in the last week of term
    // has no attendance, which is not the same as never turning up. A whole
    // percent, the same rounding the certificate view prints.
    attendancePercent:
      row.attendanceMarked === 0
        ? null
        : Math.round((row.attendancePresent * 100) / row.attendanceMarked),
    reportCardCount: row.reportCardCount,
    college: colleges.has(row.schoolId),
    issuedHere: viewingSchoolId !== null && row.schoolId === viewingSchoolId,
  };
}

const RECORD_SELECT = {
  id: true,
  schoolId: true,
  studentMembershipId: true,
  schoolName: true,
  gradeLevel: true,
  joinedAt: true,
  leftAt: true,
  reason: true,
  destination: true,
  note: true,
  attendanceMarked: true,
  attendancePresent: true,
  reportCardCount: true,
} as const;

/** Of the schools that issued these records, the colleges: read with those schools bound, as the letterhead is (certificateFor). The ids come out of rows Postgres already opened to this reader. */
export async function collegesAmong(userId: string, schoolIds: string[]): Promise<Set<string>> {
  if (schoolIds.length === 0) return new Set();
  const rows = await forOwnSchools(userId, schoolIds, () => db.school.findMany({ where: { id: { in: schoolIds } }, select: { id: true, kind: true } }));
  return new Set(rows.filter((s) => isCollegeKind(s.kind)).map((s) => s.id));
}

/**
 * Every school this person has left, newest first.
 *
 * THE POLICY IS THE AUTHORISATION, and this function deliberately adds no WHERE
 * of its own beyond the pupil. Four different readers call it — the pupil, a
 * guardian, the school that issued a certificate, and the school the child
 * attends now — and each one gets a different set of rows back from Postgres for
 * a different reason. Re-implementing that in TypeScript would be a second place
 * to get it wrong, and the second place is always the one that is wrong.
 *
 * So: a school that has never taught this child gets nothing, whatever it asks.
 */
export async function recordsForStudentUser(
  ctx: ActiveContext,
  studentUserId: string,
): Promise<SchoolRecordView[]> {
  const rows = await db.schoolRecord.findMany({
    // Live records only: a closed one (an undone departure, or a stay followed by readmission) stays on the register, not on the pupil's journey.
    where: { studentUserId, supersededAt: null },
    orderBy: { leftAt: "desc" },
    select: RECORD_SELECT,
    take: 20,
  });
  const schoolIds = rows.map((r) => r.schoolId);
  const [colleges, zones] = await Promise.all([collegesAmong(ctx.user.id, schoolIds), zonesOf(ctx.user.id, schoolIds)]);
  // A guardian reads an adult's figures at a college under the student's grants, as on the certificate itself.
  const open = ctx.role === "PARENT" && colleges.size > 0 ? await forOwnSchools(ctx.user.id, schoolIds, () => figuresOpenTo(ctx.user.id, rows.map((r) => r.studentMembershipId))) : null;
  return rows.map((row) => toView(withheldFigures(row, open), ctx.schoolId, colleges, zones));
}

/**
 * The same list, addressed by a MEMBERSHIP rather than a user.
 *
 * Which is what every staff-facing page actually holds: a teacher looking at a
 * child on their roster has that child's membership at THIS school, and the
 * certificates they want to see were issued against a different one. So this
 * resolves the membership to a person first — through the same
 * `assertStudentAccess` a register uses, so a guessed id is somebody else's
 * child and gets nothing.
 */
export async function recordsForStudentMembership(
  ctx: ActiveContext,
  studentMembershipId: string,
): Promise<SchoolRecordView[]> {
  if (!ctx.schoolId) return [];

  const membership = await db.membership.findFirst({
    where: { id: studentMembershipId, schoolId: ctx.schoolId, role: "STUDENT" },
    select: { userId: true },
  });
  if (!membership) return [];

  return recordsForStudentUser(ctx, membership.userId);
}

/** The signed-in pupil's own certificates. */
export async function myRecords(ctx: ActiveContext): Promise<SchoolRecordView[]> {
  if (ctx.role !== "STUDENT") return [];
  return recordsForStudentUser(ctx, ctx.user.id);
}

/**
 * Pupils this school has recorded as having left.
 *
 * The other half of the directory. Without it a departure is a one-way door
 * with nothing behind it: an admin who wants to undo one, or simply to check
 * who left last term, has no page to do it from.
 */
export async function departuresFrom(ctx: ActiveContext): Promise<
  (SchoolRecordView & { studentName: string; studentMembershipId: string })[]
> {
  if (ctx.role !== "ADMIN" || !ctx.schoolId) {
    throw new AccessError("access.onlyAnAdminCanSeeWhoHas");
  }

  const rows = await db.schoolRecord.findMany({
    where: { schoolId: ctx.schoolId, supersededAt: null },
    orderBy: { leftAt: "desc" },
    select: {
      ...RECORD_SELECT,
      student: { select: { name: true, preferredName: true } },
    },
    take: 200,
  });

  const colleges = await collegesAmong(ctx.user.id, rows.length ? [ctx.schoolId] : []);
  const zones = await zonesOf(ctx.user.id, rows.length ? [ctx.schoolId] : []);
  return rows.flatMap((row) =>
    row.studentMembershipId
      ? [{ ...toView(row, ctx.schoolId, colleges, zones), studentName: row.student.preferredName ?? row.student.name, studentMembershipId: row.studentMembershipId }]
      : [],
  );
}
