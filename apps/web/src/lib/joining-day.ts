import "server-only";
import type { Role } from "./constants";
import { formatDateKey } from "./dates";
import { db } from "./db";
import type { Translate } from "./i18n/dictionary";
import { designationText, namesRank } from "./said";
import type { MissingLine } from "@edulink/contracts";

/**
 * THE DAY A MEMBER OF STAFF JOINED is one fact kept in two records: the office's staff record, which letters and pay
 * read, and a college teacher's faculty record, which the returns read. It is read and written here alone. A record
 * that is blank reads the other's day. Two that differ already are shown to the office on both forms and never settled
 * by the code: the office corrects the wrong one, and the day it types is then kept in both.
 */
type Tx = Pick<typeof db, "staffRecord" | "facultyRecord" | "$queryRaw">;

/** The day in the order the returns read it (on-the-rolls.ts): the faculty record's, else the staff record's. */
export const joiningDay = (facultyDay: string | null | undefined, staffDay: Date | string | null | undefined): string | null => facultyDay ?? dayKeyOf(staffDay);
export const dayKeyOf = (day: Date | string | null | undefined): string | null => (day ? (typeof day === "string" ? day : day.toISOString().slice(0, 10)) : null);

/**
 * What a save of one form means for the other record. Called in the save's own transaction, before its own row is
 * written: a day the office has not changed says nothing about the other record, a new day is kept in both, and a day
 * taken away is taken from the other only where both had the same one. True when the other record was written.
 */
export async function carryJoiningDay(tx: Tx, who: { schoolId: string; membershipId: string }, form: "STAFF" | "FACULTY", day: string | null): Promise<boolean> {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`joining-day:${who.membershipId}`}))`;
  const [staffRow, facultyRow] = await Promise.all([
    tx.staffRecord.findUnique({ where: { membershipId: who.membershipId }, select: { joinedOn: true } }),
    tx.facultyRecord.findUnique({ where: { membershipId: who.membershipId }, select: { joinedOn: true } }),
  ]);
  const [own, other] = form === "STAFF" ? [dayKeyOf(staffRow?.joinedOn), facultyRow?.joinedOn ?? null] : [facultyRow?.joinedOn ?? null, dayKeyOf(staffRow?.joinedOn)];
  if (day === own || day === other || (day === null && own !== other)) return false;
  if (form === "STAFF") {
    // Only a college teacher has a faculty record; the returns' form makes it, never this one.
    if (!facultyRow) return false;
    await tx.facultyRecord.update({ where: { membershipId: who.membershipId }, data: { joinedOn: day } });
    return true;
  }
  const joinedOn = day ? new Date(`${day}T00:00:00.000Z`) : null;
  await tx.staffRecord.upsert({ where: { membershipId: who.membershipId }, create: { ...who, joinedOn }, update: { joinedOn } });
  return true;
}

/** A link to one teacher's card on the faculty records: `teacher` opens the page that holds it, as a browser never sends what follows the #. */
export const facultyCard = (membershipId: string) => `/admin/faculty-records?teacher=${membershipId}#faculty-${membershipId}`;

export type RecordsDiffer = { membershipId: string; name: string; designation: { staff: string; faculty: string } | null; joinedOn: { staff: string; faculty: string } | null };

/**
 * The teachers whose designation or joining day is not the same in the two records, for whoever makes a return: the
 * returns print the faculty record's. Which of the two is wrong is the college's to say. Without `membershipIds`, those
 * at the college now, whom the faculty records page lists.
 */
export async function recordsThatDiffer(schoolId: string, membershipIds?: readonly string[]): Promise<RecordsDiffer[]> {
  const rows = await db.membership.findMany({
    where: { schoolId, facultyRecord: { isNot: null }, staffRecord: { isNot: null }, ...(membershipIds ? { id: { in: [...membershipIds] } } : { role: { in: ["FACULTY", "HOD", "PRINCIPAL"] satisfies Role[] }, status: "ACTIVE", leftAt: null }) },
    orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
    select: { id: true, user: { select: { name: true } }, staffRecord: { select: { designation: true, joinedOn: true } }, facultyRecord: { select: { designation: true, joinedOn: true } } },
  });
  return rows.flatMap((m) => {
    const [post, rank] = [m.staffRecord!.designation?.trim(), m.facultyRecord!.designation];
    const [staffDay, facultyDay] = [dayKeyOf(m.staffRecord!.joinedOn), m.facultyRecord!.joinedOn];
    const designation = post && rank && !namesRank(post, rank) ? { staff: post, faculty: rank } : null;
    const joinedOn = staffDay && facultyDay && staffDay !== facultyDay ? { staff: staffDay, faculty: facultyDay } : null;
    return designation || joinedOn ? [{ membershipId: m.id, name: m.user.name, designation, joinedOn }] : [];
  });
}

/** One line for each such teacher, with both words, opening their record where the reader may open it. */
export function recordsDifferLines(t: Translate, locale: string, teachers: readonly RecordsDiffer[], mayOpen: boolean): MissingLine[] {
  const day = (d: string) => formatDateKey(d, { day: "numeric", month: "short", year: "numeric" }, locale);
  return teachers.map(({ membershipId, name, designation: d, joinedOn: j }) => {
    const words = { name, ...(d ? { staff: designationText(t, d.staff)!, faculty: designationText(t, d.faculty)! } : {}), ...(j ? { staffDay: day(j.staff), facultyDay: day(j.faculty) } : {}) };
    return { text: t(d && j ? "iqac.recordsDifferBoth" : d ? "iqac.recordsDifferDesignation" : "iqac.recordsDifferJoined", words), href: mayOpen ? facultyCard(membershipId) : null };
  });
}
