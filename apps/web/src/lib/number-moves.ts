import "server-only";
import { audit } from "./audit";
import type { db } from "./db";

/**
 * A STUDENT ADMITTED AGAIN IS A NEW RECORD, AND THE NUMBER IS THE PERSON'S. The APAAR, the credit bank's number and the
 * university's number are given once in a life, so the person's own earlier record here gives them up to the new one.
 * It is the same person where both records are of one account, or where the earlier one has left and the office's two
 * dates of birth agree beside the number it typed. Anybody else's number stays refused.
 */
type Tx = typeof db;
export type NumberField = "apaarId" | "abcId" | "prn";
export type NumberHolder = { leftAt: Date | null; userId: string; user: { birthdate: Date | null } };
/** What a query must read of a student for `samePerson`. */
export const PERSON = { leftAt: true, userId: true } as const;

const dayOf = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;
export function samePerson(earlier: NumberHolder, now: { userId: string; user: { birthdate: Date | null } }): boolean {
  if (earlier.leftAt === null) return false;
  return earlier.userId === now.userId || (dayOf(now.user.birthdate) !== null && dayOf(earlier.user.birthdate) === dayOf(now.user.birthdate));
}

/** The earlier record gives the numbers up, inside the write that puts them on the new one; both records' lines say so, and never the number. */
export async function giveUpNumbers(tx: Tx, c: { schoolId: string; userId: string }, fromId: string, toId: string, fields: readonly NumberField[]): Promise<void> {
  if (!fields.length) return;
  await tx.pupilRecord.updateMany({ where: { schoolId: c.schoolId, studentMembershipId: fromId }, data: { ...Object.fromEntries(fields.map((f) => [f, null])), updatedByUserId: c.userId } });
  if (fields.includes("prn")) await tx.studentProgramme.updateMany({ where: { schoolId: c.schoolId, studentMembershipId: fromId }, data: { prn: null } });
  for (const [targetId, meta] of [[fromId, { fields, movedTo: toId }], [toId, { fields, movedFrom: fromId }]] as const) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "pupilRecord.numbers", targetType: "Membership", targetId, meta }, tx);
}

/** The number wanted for `toId`, taken over from the person's own earlier record. True where somebody else holds it, and then nothing is written. */
export async function heldByAnother(tx: Tx, c: { schoolId: string; userId: string }, toId: string, field: NumberField, value: string): Promise<boolean> {
  const where = { schoolId: c.schoolId, [field]: { equals: value, mode: "insensitive" as const }, NOT: { studentMembershipId: toId } };
  const select = { studentMembershipId: true, student: { select: { ...PERSON, user: { select: { birthdate: true } } } } } as const;
  const [records, seats, now] = await Promise.all([
    tx.pupilRecord.findMany({ where, select }),
    field === "prn" ? tx.studentProgramme.findMany({ where: { schoolId: c.schoolId, prn: { equals: value, mode: "insensitive" }, NOT: { studentMembershipId: toId } }, select }) : [],
    tx.membership.findUniqueOrThrow({ where: { id: toId }, select: { userId: true, user: { select: { birthdate: true } } } }),
  ]);
  const holders = [...records, ...seats];
  if (holders.some((h) => !samePerson(h.student, now))) return true;
  for (const id of new Set(holders.map((h) => h.studentMembershipId))) await giveUpNumbers(tx, c, id, toId, [field]);
  return false;
}
