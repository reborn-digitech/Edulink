import "server-only";
import { db } from "./db";
import { AccessError } from "./tenancy";
import { RuleRefusal } from "./rule-refusal";
import { forJoinCode, forSchool, forUser } from "./tenant-context";
import { schoolMark } from "./unchecked-school";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";

/**
 * The UDISE+ Permanent Education Number.
 *
 * Eleven digits the portal assigns once to a pupil, for life. It is the one
 * identifier a child carries from school to school. It lives on the ACCOUNT
 * (User.penNumber, unique across the platform), and the pupil record mirrors
 * it for the certificate and the filing that print it. At a school the
 * operator has not checked, a first PEN stands on that school's record of the
 * pupil alone until the check (decision 0013). A school's intake and
 * admissions find a pupil of its own by a number that stands on its own record
 * of them and on no open account, with the date of birth on the account; no other
 * school does.
 *
 * WHAT IT OPENS. Bound the way a student code is — `forJoinCode(pen)` — the
 * PEN lets the office see whether a pupil is known on Shalaghar before they are
 * on the roll here: on the roll elsewhere, left elsewhere with a leaving
 * certificate waiting, or unknown. Nothing else crosses: the other school's
 * name, the class, the record stay behind the fence. To bring a pupil over,
 * the intake list or an admission carries the PEN and the date of birth,
 * and the two together link the child's existing account, as a transfer by
 * student code does.
 */

export const PEN_RE = /^\d{11}$/;

/** The digits the office typed, or null when it is blank; a wrong shape is a 422 naming `field` (TA-602), not a 403. */
export function normalisePen(raw: string | null | undefined, field = "penNumber"): string | null {
  const digits = (raw ?? "").replace(/[\s-]/g, "");
  if (!digits) return null;
  if (!PEN_RE.test(digits)) throw new RuleRefusal("pupilRecord.penFormat", 422, undefined, field);
  return digits;
}

/** Same, answering null instead of throwing — for a CSV cell. */
export function penOrNull(raw: string | null | undefined): string | null | false {
  const digits = (raw ?? "").replace(/[\s-]/g, "");
  if (!digits) return null;
  return PEN_RE.test(digits) ? digits : false;
}

export type PenHolder = { userId: string; name: string; birthdate: Date | null; memberships: { id: string; schoolId: string; leftAt: Date | null; status: string }[] };

/**
 * The account behind a PEN and its pupil memberships everywhere — read under the code binding, so the caller needs no
 * school in common. Only an account that is open: one that has been joined into another, or is disabled, is not found.
 */
export async function holderOf(pen: string): Promise<PenHolder | null> {
  const user = await db.user.findFirst({ where: { penNumber: pen, disabledAt: null, mergedIntoUserId: null }, select: { id: true, name: true, preferredName: true, birthdate: true } });
  if (!user) return null;
  const memberships = await forJoinCode(pen, () => db.membership.findMany({ where: { userId: user.id, role: "STUDENT" }, select: { id: true, schoolId: true, leftAt: true, status: true } }));
  return { userId: user.id, name: user.preferredName ?? user.name, birthdate: user.birthdate, memberships };
}

/**
 * Put a PEN on an account. Another account already holding it is refused
 * by name of the rule, never by the other pupil's name, before any statement
 * fails. Through the caller's transaction where it hands one (`client`), so
 * that the number is written with the rest of the act or not at all.
 *
 * `holds` names the PEN the account must hold when the number is written: left
 * out, no condition; null, the account must hold none; a number, it must hold
 * that one. The condition is part of the write itself, so the number is written
 * only onto an account that holds what the caller named, and never onto an
 * account joined into another; a write that waited on a joining's lock reads
 * both conditions again once the lock is let go. Where the write touches
 * no row, it is said which condition failed: the account has been joined into
 * another (`pupilRecord.penAccountJoined`), it does not hold the PEN named
 * (`pupilRecord.penChangedMeanwhile`), or there is no such account (a fault,
 * never answered as a refusal).
 */
export async function assignPen(userId: string, pen: string | null, opts: { client?: Pick<typeof db, "user">; holds?: string | null } = {}): Promise<void> {
  const client = opts.client ?? db;
  if (pen) {
    const other = await client.user.findUnique({ where: { penNumber: pen }, select: { id: true } });
    // Another account's number: the state is in the way, a 409 (TA-602).
    if (other && other.id !== userId) throw new RuleRefusal("pupilRecord.penTaken", 409, undefined, "penNumber");
  }
  const condition = opts.holds === undefined ? {} : { penNumber: opts.holds };
  const { count } = await client.user.updateMany({ where: { id: userId, mergedIntoUserId: null, ...condition }, data: { penNumber: pen } });
  if (count === 1) return;
  const account = await client.user.findUnique({ where: { id: userId }, select: { mergedIntoUserId: true } });
  if (!account) throw new Error(`assignPen: there is no account ${userId}`);
  if (account.mergedIntoUserId) throw new RuleRefusal("pupilRecord.penAccountJoined", 409, undefined, "penNumber");
  throw new RuleRefusal("pupilRecord.penChangedMeanwhile", 409, undefined, "penNumber");
}

const OFFICE: readonly Role[] = ["ADMIN", "PRINCIPAL"];

export type PenLookup =
  | { pen: string; found: "HERE"; pupil: { membershipId: string; name: string; className: string | null; studentCode: string | null } }
  | { pen: string; found: "ELSEWHERE_ACTIVE" | "ELSEWHERE_LEFT" | "NONE"; pupil: null };

/**
 * At a school the operator has not checked, its own pupil on the roll (ACTIVE, not left) whose number stands on the
 * school's record alone (decision 0013), read under the school's own binding with the school in the where: the first by
 * name where two records hold it. Null at a checked school, and where no such pupil is found. No other school finds the
 * pupil by it: holderOf and mayBringOver read the account alone, and matchPen reads the records only of the school whose
 * mark it is handed.
 */
async function keptOnOwnRecord(schoolId: string, pen: string): Promise<PenLookup | null> {
  if ((await schoolMark(schoolId)).checked) return null;
  const kept = await forSchool(schoolId, () =>
    db.pupilRecord.findFirst({
      where: { schoolId, penNumber: pen, student: { status: "ACTIVE", leftAt: null } },
      orderBy: { student: { user: { name: "asc" } } },
      select: { studentMembershipId: true, student: { select: { studentCode: true, user: { select: { name: true, preferredName: true } }, enrollments: { where: { status: "ACTIVE" }, select: { class: { select: { name: true } } }, take: 1 } } } },
    }),
  );
  if (!kept) return null;
  return { pen, found: "HERE", pupil: { membershipId: kept.studentMembershipId, name: kept.student.user.preferredName ?? kept.student.user.name, className: kept.student.enrollments[0]?.class.name ?? null, studentCode: kept.student.studentCode } };
}

/** The office asks who holds a PEN: a pupil here in full, a pupil elsewhere by state alone, or nobody. */
export async function lookupPen(ctx: ActiveContext, raw: string): Promise<PenLookup> {
  if (!ctx.schoolId || !ctx.role || !OFFICE.includes(ctx.role)) throw new AccessError("access.notAllowed");
  const pen = normalisePen(raw, "pen");
  if (!pen) throw new RuleRefusal("pupilRecord.penFormat", 422, undefined, "pen");
  const holder = await holderOf(pen);
  if (!holder) return (await keptOnOwnRecord(ctx.schoolId, pen)) ?? { pen, found: "NONE", pupil: null };
  const here = holder.memberships.find((m) => m.schoolId === ctx.schoolId && !m.leftAt && m.status === "ACTIVE");
  if (here) {
    const row = await db.membership.findUniqueOrThrow({ where: { id: here.id }, select: { studentCode: true, enrollments: { where: { status: "ACTIVE" }, select: { class: { select: { name: true } } }, take: 1 } } });
    return { pen, found: "HERE", pupil: { membershipId: here.id, name: holder.name, className: row.enrollments[0]?.class.name ?? null, studentCode: row.studentCode } };
  }
  const activeElsewhere = holder.memberships.some((m) => !m.leftAt && m.status === "ACTIVE");
  return { pen, found: activeElsewhere ? "ELSEWHERE_ACTIVE" : "ELSEWHERE_LEFT", pupil: null };
}

/**
 * For intake and admissions: the account a PEN and a date of birth together
 * name, or a reason they do not. `null` means no open account holds the PEN
 * and, where `own` names a school, none of its records of a pupil whose account
 * is open holds it. The caller then asks whether any account holds it, open or
 * not (admitPupils in intake.ts, admit in admissions.ts): where none does, a new
 * account carries it at a checked school, and at a school the operator has not
 * checked the school's record carries it (decision 0013); where one does, at a
 * checked school it stays on the school's own record and not on the new account,
 * and at a school not checked the row or the admission is refused.
 *
 * `own` names the school that asks, by its mark (`schoolMark`). Where no open
 * account holds the PEN, that school's own records are read as well, at a
 * school the operator has checked as at one it has not: the pupil of that
 * school whom the number on its record of them and the date of birth on their
 * account together name, whatever their place there is now, so that the
 * school's intake and admissions take back a pupil of its own who has left. The
 * records are read under that school's own binding with the school in the
 * where, and only for an account that is open, as `holderOf` reads. A date of
 * birth that fits none of the pupils whose records hold the number, or more
 * than one of them, is refused as every other failing pair is. No other school
 * finds the pupil by it.
 *
 * ⚠ ONE REFUSAL FOR EVERY WAY THE PAIR CAN FAIL. A PEN that nobody holds, a
 * PEN whose birthdate does not match, and (in `mayBringOver`) a pupil still
 * on a roll elsewhere or a school the operator has not verified all read
 * `intake.identityRefused`, so a wrong guess learns nothing about which half
 * was wrong. The one distinct answer, "needs a birthdate", is given BEFORE
 * any lookup and so reveals nothing either — a PEN row without a date of
 * birth is skipped whether or not the number is known, which is the price
 * of not saying whether it is.
 */
export type PenMatch = { userId: string } | { reasonKey: "intake.penNeedsBirthdate" | "intake.identityRefused" } | null;

export async function matchPen(pen: string, birthdate: Date | null, own?: { schoolId: string }): Promise<PenMatch> {
  if (!birthdate) return { reasonKey: "intake.penNeedsBirthdate" };
  const holder = await holderOf(pen);
  if (!holder) return own ? keptPupilOf(own.schoolId, pen, birthdate) : null;
  const known = holder.birthdate?.toISOString().slice(0, 10);
  if (!known || known !== birthdate.toISOString().slice(0, 10)) return { reasonKey: "intake.identityRefused" };
  return { userId: holder.userId };
}

/**
 * matchPen's read of a school's own records: the pupil of `schoolId` whose record there holds the PEN and whose account,
 * an open one, holds the date of birth. Null where no such record holds the number.
 */
async function keptPupilOf(schoolId: string, pen: string, birthdate: Date): Promise<PenMatch> {
  const kept = await forSchool(schoolId, () =>
    db.pupilRecord.findMany({
      where: { schoolId, penNumber: pen, student: { user: { disabledAt: null, mergedIntoUserId: null } } },
      select: { student: { select: { userId: true, user: { select: { birthdate: true } } } } },
    }),
  );
  if (kept.length === 0) return null;
  const day = birthdate.toISOString().slice(0, 10);
  const named = kept.filter((record) => record.student.user.birthdate?.toISOString().slice(0, 10) === day);
  return named.length === 1 ? { userId: named[0]!.student.userId } : { reasonKey: "intake.identityRefused" };
}

/** A pupil's place on a roll now at a school other than `schoolId`: not left, and ACTIVE or SUSPENDED. */
const onARollOtherThan = (schoolId: string) => (m: { schoolId: string; status: string; leftAt: Date | null }) =>
  m.schoolId !== schoolId && !m.leftAt && (m.status === "ACTIVE" || m.status === "SUSPENDED");

/**
 * Whether a pupil is on another school's roll now: mayBringOver's first test, by the same read, under `forUser`.
 * Asked wherever a place the pupil has left at `schoolId` would be opened again without the pupil being brought
 * over: a leaving undone (school-record.ts) and a removed school restored (superuser.ts).
 */
export async function onAnotherRoll(schoolId: string, userId: string): Promise<boolean> {
  const memberships = await forUser(userId, () =>
    db.membership.findMany({ where: { userId, role: "STUDENT" }, select: { schoolId: true, status: true, leftAt: true } }),
  );
  return memberships.some(onARollOtherThan(schoolId));
}

/**
 * THE HANDSHAKE. Whether `schoolId` may attach a membership to an existing
 * pupil's account by a code or a PEN it holds.
 *
 * THE HOLE THIS CLOSES. Anybody could register a school and be its admin at
 * once; intake then linked any child on the platform by (code, date of birth)
 * or (PEN, date of birth) — and the first sign-in that followed set a new
 * password on that child's account. A leaving certificate is a piece of
 * paper that changes hands, and a birthday is a few thousand guesses.
 *
 * Two things must both hold, and neither is the code:
 *
 *   THE CHILD HAS LEFT. No STUDENT membership at another school is still on
 *   its roll (`leftAt` null). The school that holds the pupil records the
 *   departure first — that is the handshake, and it is the same act that
 *   writes the leaving certificate the receiving school is holding.
 *
 *   THE RECEIVING SCHOOL IS VERIFIED by the operator (`School.verifiedAt`) —
 *   unless the account already has a membership at this school, in which
 *   case this is a pupil coming back to a school that already knew them and
 *   the operator's mark adds nothing.
 *
 * The other memberships are read under `forUser`, the bootstrap that opens
 * exactly one person's rows: the code binding shows only the row carrying
 * that code, which is not enough to know whether the child is elsewhere.
 */
export async function mayBringOver(schoolId: string, userId: string): Promise<boolean> {
  const memberships = await forUser(userId, () =>
    db.membership.findMany({ where: { userId, role: "STUDENT" }, select: { schoolId: true, status: true, leftAt: true } }),
  );
  const onARollElsewhere = memberships.some(onARollOtherThan(schoolId));
  if (onARollElsewhere) return false;
  if (memberships.some((m) => m.schoolId === schoolId)) return true;
  return (await schoolMark(schoolId)).checked;
}
