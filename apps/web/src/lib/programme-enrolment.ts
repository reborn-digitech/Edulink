import "server-only";
import type { AdmissionQuota, AdmissionRoundKind, CollegeCategory, SeatKind, SeatShare } from "@edulink/contracts";
import { AccessError } from "./access-error";
import { feeGroupFor, ownQuota, quotaForSeat } from "./category-seat";
import type { db } from "./db";
import { RuleRefusal } from "./rule-refusal";

/**
 * THE ONE WRITER OF A STUDENT'S ENROLMENT IN A PROGRAMME: the fee group, the quota and the seat. Admission and the
 * office's "Category and seat" screen both come here, inside their own tenant transaction, which they pass as `tx`.
 *
 * `category` IS THE FEE GROUP, and it is written when the row is made. The yearly fee is matched on it, so a seat
 * corrected later changes what is counted and never what a student is asked to pay. `correctFeeGroup` alone writes it
 * again, where the office says by name that the group it filled in itself was wrong.
 *
 * A caller has already asked who may do this. The student's own category is not kept here but on their record
 * (PupilRecord.category; categoryOnRecord in category-seat.ts), and the caller writes it in the same transaction.
 */
type Tx = typeof db;

export type NewEnrolment = {
  schoolId: string;
  studentMembershipId: string;
  programmeId: string;
  yearOfEntry: number;
  round: { id: string; kind: AdmissionRoundKind } | null;
  /** The student's own social category; null or blank while it is not on record. */
  category: string | null;
  /** Null only for an application made before the seat was asked, which brings its own fee group and quota. */
  seatKind: SeatKind | null;
  seatShare: SeatShare | null;
  /** The fee group the student was offered the seat at: the fee that was offered is the fee that stays. Left out, it is worked out from the category and the seat. */
  feeGroup?: CollegeCategory;
  /** The quota an application was made under, or one the office knows. A seat that is a quota by itself, or a round, says it before this does. */
  quota?: AdmissionQuota;
  /** The office is filling in a student who was already here, not admitting one. */
  filledIn?: boolean;
};

/** The enrolment, made. Refused where no fee group can be said: the student's category is asked first. */
export async function createEnrolment(tx: Tx, e: NewEnrolment): Promise<{ id: string; feeGroup: CollegeCategory; quota: AdmissionQuota }> {
  const [student, programme] = await Promise.all([
    tx.membership.findFirst({ where: { id: e.studentMembershipId, schoolId: e.schoolId, role: "STUDENT" }, select: { id: true } }),
    tx.programme.findFirst({ where: { id: e.programmeId, schoolId: e.schoolId }, select: { id: true } }),
  ]);
  if (!student || !programme) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  const feeGroup = e.feeGroup ?? (e.seatKind ? feeGroupFor(e.category, e.seatKind) : null);
  if (!feeGroup) throw new AccessError("collegeOffice.refuseCategoryFirst");
  const quota = (e.seatKind ? (ownQuota(e.seatKind) ?? (e.round ? quotaForSeat(e.round.kind, e.seatKind) : null)) : null) ?? e.quota ?? "INSTITUTE";
  // One enrolment for a student in a programme (the table's unique key): a second one is refused in words.
  if (await tx.programmeEnrolment.findFirst({ where: { studentMembershipId: e.studentMembershipId, programmeId: e.programmeId }, select: { id: true } })) throw new RuleRefusal("collegeOffice.refuseEnrolledAlready", 409);
  const row = await tx.programmeEnrolment.create({
    data: {
      schoolId: e.schoolId,
      studentMembershipId: e.studentMembershipId,
      programmeId: e.programmeId,
      yearOfEntry: e.yearOfEntry,
      category: feeGroup,
      quota,
      roundId: e.round?.id ?? null,
      seatKind: e.seatKind,
      // A share is a part of a seat's kind, so it is not kept without one.
      seatShare: e.seatKind ? e.seatShare : null,
      placedAt: e.filledIn ? new Date() : null,
    },
    select: { id: true },
  });
  return { id: row.id, feeGroup, quota };
}

/**
 * The fee group the office filled in wrongly, put right. Only for a student nobody admitted through an application: the
 * fee that was offered with a seat stays. What was asked this year moves with the next raise, where nothing is paid on it.
 */
export async function correctFeeGroup(tx: Tx, e: { schoolId: string; studentMembershipId: string; programmeId: string; feeGroup: CollegeCategory }): Promise<void> {
  if (await tx.collegeApplication.count({ where: { schoolId: e.schoolId, admittedMembershipId: e.studentMembershipId } })) throw new RuleRefusal("collegeOffice.refuseFeeGroupOffered", 409, undefined, "feeGroupToo");
  await tx.programmeEnrolment.updateMany({ where: { schoolId: e.schoolId, studentMembershipId: e.studentMembershipId, programmeId: e.programmeId, roundId: null }, data: { category: e.feeGroup, placedAt: new Date() } });
}

/**
 * A STUDENT WHO LEFT AND IS BACK (LEAVING-4). The intake, an invitation, an admission and a join request put them on the
 * roll again and say nothing of the programme, whose enrolment the leaving had closed, so the yearly fee passed them
 * over. The office's seat in the programme is what says that they study it again: the closed enrolment is opened, with
 * the fee group, the seat and the year of entry it had, as a student has one for each programme. One completed or
 * cancelled stays as it is, and so does every other while a programme of theirs is running.
 */
export async function reopenEnrolment(tx: Tx, e: { schoolId: string; studentMembershipId: string; programmeId: string }): Promise<boolean> {
  const who = { schoolId: e.schoolId, studentMembershipId: e.studentMembershipId };
  if (await tx.programmeEnrolment.count({ where: { ...who, status: "ACTIVE" } })) return false;
  return (await tx.programmeEnrolment.updateMany({ where: { ...who, programmeId: e.programmeId, status: "LEFT" }, data: { status: "ACTIVE" } })).count > 0;
}

/**
 * The seat filled in or corrected, on the enrolment and on the copy its application keeps, in one step. The fee group, the
 * programme and the year of entry stay as they are, so the fee does too. The same seat again changes nothing.
 */
export async function setEnrolmentSeat(
  tx: Tx,
  e: { schoolId: string; studentMembershipId: string; programmeId: string; seatKind: SeatKind; seatShare: SeatShare | null; /** Who gave an open or reserved seat, as the office says it now; read only where no round says it. */ quota?: "CAP" | "INSTITUTE" },
): Promise<{ id: string; changed: boolean }> {
  const where = { schoolId: e.schoolId, studentMembershipId: e.studentMembershipId, programmeId: e.programmeId };
  const row = await tx.programmeEnrolment.findFirst({ where, select: { id: true, seatKind: true, seatShare: true, quota: true, round: { select: { kind: true } } } });
  if (!row) throw new AccessError("collegeOffice.refuseNoEnrolment", "NOT_FOUND");
  const said = row.round || ownQuota(e.seatKind) || e.quota === row.quota ? undefined : e.quota;
  if (row.seatKind === e.seatKind && row.seatShare === e.seatShare && !said) return { id: row.id, changed: false };
  // With no round to say it and nothing said, an open or reserved seat keeps the CAP or INSTITUTE the row has, and is not left at the quota of the seat it no longer is.
  const kept: AdmissionQuota = said ?? (row.quota === "CAP" ? "CAP" : "INSTITUTE");
  const quota = ownQuota(e.seatKind) ?? (row.round ? quotaForSeat(row.round.kind as AdmissionRoundKind, e.seatKind) : kept);
  const seat = { seatKind: e.seatKind, seatShare: e.seatShare, quota };
  await tx.programmeEnrolment.update({ where: { id: row.id }, data: { ...seat, placedAt: new Date() } });
  await tx.collegeApplication.updateMany({ where: { schoolId: e.schoolId, admittedMembershipId: e.studentMembershipId, programmeId: e.programmeId }, data: seat });
  return { id: row.id, changed: true };
}
