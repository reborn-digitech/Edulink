import "server-only";
import { CASE_COMMITTEE, CASE_COMMITTEE_SEATS, COMMITTEE_ACCOUNT_SEATS, COMMITTEE_STAFF_ROLES, type CommitteeMemberPick, type IccWarning } from "@edulink/contracts";
import { AccessError, RuleRefusal } from "./access-error";
import { db } from "./db";
import { todayKey } from "./dates";
import { readJsonArray } from "./json";

/**
 * THE MEMBERS OF A COMMITTEE (24 Dec 2026), one row each (CommitteeMember). A seat opens the cases of the internal
 * committee or of the anti-ragging committee only while it is a SITTING seat: held by an account of the college, confirmed
 * by the principal, begun, its last day not past, and not left. It is read here on every request, for any staff role, and
 * kept in no session: whoever is marked as left at 15.00 opens nothing at 15.01, and a term ends the day after its last day.
 */
type Client = Pick<typeof db, "school" | "committeeMember">;
type Tx = typeof db;
/** The committees whose members work cases. */
const CASE_COMMITTEES: readonly string[] = Object.values(CASE_COMMITTEE).filter((k) => k !== null);
export type CaseCommittee = "ICC" | "ANTI_RAGGING";
export type SittingMember = { memberId: string; membershipId: string; userId: string; name: string; seat: string; role: string; termEndsOn: string | null };

/** The one rule of a sitting seat, as a where clause at a minute and on the college's own day. An account that is suspended or has left the college sits nowhere: whoever has left keeps the status ACTIVE and gets a leftAt. */
async function sittingWhere(client: Client, schoolId: string, now: Date) {
  const zone = (await client.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
  const today = todayKey(zone, now);
  return {
    schoolId,
    membershipId: { not: null },
    member: { status: "ACTIVE", leftAt: null, schoolId },
    confirmedAt: { not: null, lte: now },
    AND: [{ OR: [{ joinedOn: null }, { joinedOn: { lte: today } }] }, { OR: [{ termEndsOn: null }, { termEndsOn: { gte: today } }] }, { OR: [{ leftAt: null }, { leftAt: { gt: now } }] }],
  };
}

/** The two committees on which this account sits now; empty for everybody else. */
export async function committeeSeatsOf(of: { schoolId: string; membershipId: string }, now: Date = new Date(), client: Client = db): Promise<CaseCommittee[]> {
  const rows = await client.committeeMember.findMany({ where: { ...(await sittingWhere(client, of.schoolId, now)), membershipId: of.membershipId, committee: { kind: { in: [...CASE_COMMITTEES] } } }, select: { committee: { select: { kind: true } } } });
  const held = new Set(rows.map((r) => r.committee.kind));
  return CASE_COMMITTEES.filter((k) => held.has(k)) as CaseCommittee[];
}

/** Everybody who sits on the college's committee of this kind now, the first picked first. */
export async function sittingMembers(schoolId: string, kind: CaseCommittee, now: Date = new Date(), client: Client = db): Promise<SittingMember[]> {
  const rows = await client.committeeMember.findMany({ where: { ...(await sittingWhere(client, schoolId, now)), committee: { kind } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true, seat: true, role: true, termEndsOn: true, member: { select: { id: true, userId: true } } } });
  return rows.flatMap((r) => (r.member ? [{ memberId: r.id, membershipId: r.member.id, userId: r.member.userId, name: r.name, seat: r.seat, role: r.role, termEndsOn: r.termEndsOn }] : []));
}

/**
 * WHETHER THE OFFICE STANDS IN BESIDE THE HEAD for this committee: only while none of its kind here ever had a member whom
 * the principal confirmed. The owner, asked on 23 December 2026 who should read the open cases of a committee that has no
 * members left: "Principal only". The office marks who has left, so it could empty the bench and then read a complaint about
 * one of its own people; a row once confirmed therefore answers no for good, and is never taken over, unconfirmed or
 * deleted. Cases, minutes, the year's figures and the card on the page all ask here.
 */
export async function officeStandsIn(schoolId: string, kind: CaseCommittee): Promise<boolean> {
  return (await db.committeeMember.count({ where: { schoolId, committee: { kind }, confirmedAt: { not: null } } })) === 0;
}

/* ------------------------------------------------------------ writing: the office picks, the principal confirms */

type By = { schoolId: string; userId: string };
type TypedName = { name: string; role: string; membershipId: string | null };
export const isCaseCommittee = (kind: string): kind is CaseCommittee => CASE_COMMITTEES.includes(kind);
const unknown = () => new AccessError("iqac.refuseNoItem", "NOT_FOUND");
const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
async function todayAt(client: Pick<Tx, "school">, schoolId: string): Promise<string> {
  return todayKey((await client.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata");
}

/** The committee, held until the step ends, so that two people at one list are taken one after the other. Its `updatedAt` moves: of two committees of a kind the squad's register shows the one last changed. */
async function hold(tx: Tx, schoolId: string, committeeId: string): Promise<{ id: string; kind: string; membersJson: string }> {
  const held = await tx.committee.updateMany({ where: { id: committeeId, schoolId, kind: { not: "STUDENT_COUNCIL" } }, data: { updatedAt: new Date() } });
  if (held.count === 0) throw unknown();
  return tx.committee.findUniqueOrThrow({ where: { id: committeeId }, select: { id: true, kind: true, membersJson: true } });
}
/** The names in the order they stand: rows of one step would share one `createdAt`, by which every list is ordered. */
const typedRows = (schoolId: string, committeeId: string, members: readonly TypedName[], from = Date.now()) => members.map((m, i) => ({ schoolId, committeeId, membershipId: m.membershipId, name: m.name, role: m.role, createdAt: new Date(from + i) }));

/** A committee kept from before the rows has its names in the old list alone. They become rows before the first member is added, or the list on the page would shrink to that one. */
async function takeOverOldList(tx: Tx, schoolId: string, c: { id: string; membersJson: string }): Promise<void> {
  if (await tx.committeeMember.findFirst({ where: { committeeId: c.id }, select: { id: true } })) return;
  const names = readJsonArray<{ name?: string; role?: string }>(c.membersJson).flatMap((m) => (m.name?.trim() ? [{ name: m.name.trim(), role: m.role ?? "", membershipId: null }] : []));
  // Before now, so that the member added in the same step comes after them.
  if (names.length) await tx.committeeMember.createMany({ data: typedRows(schoolId, c.id, names, Date.now() - names.length) });
}

/**
 * The whole list of a committee that works no cases, as the office typed it; a name that stays keeps the account it had. For
 * the internal and the anti-ragging committee only as the first list of names: no later list could say who left, and when.
 */
export async function saveNames(tx: Tx, by: Pick<By, "schoolId">, committeeId: string, members: readonly TypedName[]): Promise<void> {
  const c = await hold(tx, by.schoolId, committeeId);
  const before = await tx.committeeMember.findMany({ where: { committeeId }, select: { name: true, membershipId: true } });
  if (isCaseCommittee(c.kind) && (before.length > 0 || members.some((m) => m.membershipId))) throw new RuleRefusal("iqac.refuseMembersOneByOne", 422, undefined, "members");
  const linked = new Map((before.length ? before : readJsonArray<{ name: string; membershipId?: string | null }>(c.membersJson)).map((m) => [m.name, m.membershipId ?? null]));
  await tx.committeeMember.deleteMany({ where: { committeeId, schoolId: by.schoolId } });
  await tx.committeeMember.createMany({ data: typedRows(by.schoolId, committeeId, members.map((m) => ({ ...m, membershipId: m.membershipId ?? linked.get(m.name) ?? null }))) });
}

/** Whom the rule keeps off the internal committee, by any post they hold at the college: the principal, a head of department, and the office, which keeps the list. */
async function barredFromIcc(client: Pick<Tx, "membership" | "department">, schoolId: string): Promise<Set<string>> {
  const heads = await client.department.findMany({ where: { schoolId, hodMembershipId: { not: null } }, select: { hodMembershipId: true } });
  const rows = await client.membership.findMany({ where: { schoolId, status: "ACTIVE", leftAt: null, OR: [{ role: { in: ["PRINCIPAL", "HOD", "ADMIN"] } }, { id: { in: heads.map((d) => d.hodMembershipId!) } }] }, select: { userId: true } });
  return new Set(rows.map((r) => r.userId));
}
const staffWhere = (schoolId: string) => ({ schoolId, status: "ACTIVE", leftAt: null, role: { in: [...COMMITTEE_STAFF_ROLES] } });

/** The office picks a member: a colleague's account, or a typed name for an outsider. The seat opens nothing before it is confirmed. */
export async function pick(tx: Tx, by: By, committeeId: string, member: CommitteeMemberPick): Promise<{ id: string }> {
  const c = await hold(tx, by.schoolId, committeeId);
  if (!isCaseCommittee(c.kind)) throw new RuleRefusal("iqac.refuseMembersInList", 422);
  const seats = CASE_COMMITTEE_SEATS[c.kind];
  if (!seats.includes(member.seat) || (member.membershipId && !COMMITTEE_ACCOUNT_SEATS.includes(member.seat))) throw new RuleRefusal("iqac.refuseSeat", 422, undefined, "seat");
  const today = await todayAt(tx, by.schoolId);
  if (member.termEndsOn && member.termEndsOn < today) throw new RuleRefusal("iqac.refuseTermOver", 422, undefined, "termEndsOn");
  let name = member.name;
  let userId: string | null = null;
  if (member.membershipId) {
    const m = await tx.membership.findFirst({ where: { ...staffWhere(by.schoolId), id: member.membershipId }, select: { userId: true, user: { select: { name: true } } } });
    if (!m) throw new RuleRefusal("iqac.refuseNotStaff", 422, undefined, "membershipId");
    if (c.kind === "ICC" && (await barredFromIcc(tx, by.schoolId)).has(m.userId)) throw new RuleRefusal("iqac.refuseBarredFromIcc", 422, undefined, "membershipId");
    // Without a last day the seat would open cases for good.
    if (!member.termEndsOn) throw new RuleRefusal("iqac.refuseNoLastDay", 422, undefined, "termEndsOn");
    [name, userId] = [m.user.name, m.userId];
  }
  await takeOverOldList(tx, by.schoolId, c);
  // Back at the college in another post: the seat of the ended one, which the list no longer shows, is closed for good.
  if (userId) await tx.committeeMember.updateMany({ where: { committeeId, leftAt: null, member: { userId, OR: [{ status: { not: "ACTIVE" } }, { leftAt: { not: null } }] } }, data: { leftAt: new Date() } });
  // A next term may be entered beside the one that runs, from the day after its last.
  const from = member.joinedOn ?? today;
  const beside = await tx.committeeMember.findMany({ where: { committeeId, leftAt: null, AND: [{ OR: [{ termEndsOn: null }, { termEndsOn: { gte: from } }] }, ...(member.termEndsOn ? [{ OR: [{ joinedOn: null }, { joinedOn: { lte: member.termEndsOn } }] }] : [])] }, select: { id: true, name: true, seat: true, membershipId: true, confirmedAt: true, member: { select: { userId: true } } } });
  if (userId && beside.some((r) => r.member?.userId === userId)) throw new RuleRefusal("iqac.refuseSitsAlready", 409);
  // A member from outside, a student or a parent of the same name is somebody else.
  const typed = beside.find((r) => r.membershipId === null && sameName(r.name, name) && (!userId || (COMMITTEE_ACCOUNT_SEATS as readonly string[]).includes(r.seat)));
  if (typed && !userId) throw new RuleRefusal("iqac.refuseSitsAlready", 409);
  const data = { membershipId: member.membershipId, name, seat: member.seat, role: member.role, joinedOn: from, termEndsOn: member.termEndsOn };
  // Confirmed once, and its account has gone since: that row says the committee had a member (`officeStandsIn`), so it ends and stays, and a new one waits to be confirmed.
  if (typed?.confirmedAt) await tx.committeeMember.update({ where: { id: typed.id }, data: { leftAt: new Date() }, select: { id: true } });
  // The colleague was on the list by name alone: the name gets their account, and is confirmed like any other.
  else if (typed) return tx.committeeMember.update({ where: { id: typed.id }, data, select: { id: true } });
  return tx.committeeMember.create({ data: { schoolId: by.schoolId, committeeId, ...data }, select: { id: true } });
}

/** A member of one of the two committees who has not left, the committee held. */
async function holdMember(tx: Tx, schoolId: string, memberId: string) {
  const at = await tx.committeeMember.findFirst({ where: { id: memberId, schoolId, committee: { kind: { in: [...CASE_COMMITTEES] } } }, select: { committeeId: true } });
  if (!at) throw unknown();
  const { kind } = await hold(tx, schoolId, at.committeeId);
  return { kind, ...(await tx.committeeMember.findUniqueOrThrow({ where: { id: memberId }, select: { id: true, membershipId: true, termEndsOn: true, leftAt: true, confirmedAt: true, member: { select: { userId: true, status: true, leftAt: true } } } })) };
}

/** The principal's confirmation, once: pressed again it changes nothing, and `confirmedByUserId` stays the first one's, by which a case knows who let the member in. */
export async function confirm(tx: Tx, by: By, memberId: string): Promise<boolean> {
  const m = await holdMember(tx, by.schoolId, memberId);
  if (m.leftAt || (m.termEndsOn && m.termEndsOn < (await todayAt(tx, by.schoolId)))) throw unknown();
  if (m.confirmedAt) return false;
  if (!m.member || m.member.status !== "ACTIVE" || m.member.leftAt) throw new RuleRefusal("iqac.refuseNoAccountToConfirm", 409);
  // Picked as a teacher and made head of department since.
  if (m.kind === "ICC" && (await barredFromIcc(tx, by.schoolId)).has(m.member.userId)) throw new RuleRefusal("iqac.refuseBarredFromIcc", 409);
  return (await tx.committeeMember.updateMany({ where: { id: memberId, confirmedAt: null, leftAt: null }, data: { confirmedAt: new Date(), confirmedByUserId: by.userId } })).count === 1;
}

/** The seat ends now, to the minute; the row stays, so that it is known who sat at which hearing. */
export async function leave(tx: Tx, by: By, memberId: string): Promise<boolean> {
  await holdMember(tx, by.schoolId, memberId);
  return (await tx.committeeMember.updateMany({ where: { id: memberId, leftAt: null }, data: { leftAt: new Date() } })).count === 1;
}

/* ------------------------------------------------------------ reading: the lists, and who reads the minutes */

export type ListedMember = { memberId: string; name: string; seat: string; role: string; membershipId: string | null; /** The first day of the seat, as entered. */ since: string | null; startsOn: string | null; termEndsOn: string | null; confirmed: boolean };

/**
 * The members of these committees as the office keeps them: not left, their last day not past, confirmed or not, and those
 * whose seat has still to begin. A committee with rows and nobody left on it has an empty list; one with no row at all is
 * not in the answer, and its old list stands.
 */
export async function listedMembers(schoolId: string, committeeIds: readonly string[]): Promise<Map<string, ListedMember[]>> {
  if (committeeIds.length === 0) return new Map();
  const [today, rows] = [await todayAt(db, schoolId), await db.committeeMember.findMany({ where: { schoolId, committeeId: { in: [...committeeIds] } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, committeeId: true, name: true, seat: true, role: true, membershipId: true, joinedOn: true, termEndsOn: true, leftAt: true, confirmedAt: true, member: { select: { status: true, leftAt: true } } } })];
  const now = new Date();
  const out = new Map<string, ListedMember[]>();
  for (const r of rows) {
    const list = out.get(r.committeeId) ?? [];
    out.set(r.committeeId, list);
    if ((r.leftAt && r.leftAt <= now) || (r.termEndsOn && r.termEndsOn < today) || (r.member && (r.member.status !== "ACTIVE" || r.member.leftAt))) continue;
    list.push({ memberId: r.id, name: r.name, seat: r.seat, role: r.role, membershipId: r.membershipId, since: r.joinedOn, startsOn: r.joinedOn && r.joinedOn > today ? r.joinedOn : null, termEndsOn: r.termEndsOn, confirmed: r.confirmedAt !== null });
  }
  return out;
}

/** The names and seats that a public page or a paper prints, by committee: no account, and not whether a seat is confirmed. A committee with no rows is left out, and its old list stands. */
export async function namesOf(schoolId: string, committeeIds: readonly string[]): Promise<Map<string, { name: string; seat: string; role: string }[]>> {
  const listed = await listedMembers(schoolId, committeeIds);
  return new Map([...listed].map(([id, list]) => [id, list.filter((m) => m.startsOn === null).map(({ name, seat, role }) => ({ name, seat, role }))]));
}

/**
 * WHO READS WHAT ONE OF THE TWO COMMITTEES DECIDED, and its minutes (the owner's question "readers", going ahead with the
 * first answer). Its sitting members, who also write them. Until the principal has confirmed the first member of that kind
 * nobody sits, and the office and the head go on as before. From then on for good, also when every member has left
 * (`officeStandsIn`). The head goes on reading ragging, for which the law holds the head answerable; not harassment, which
 * reaches the head with the committee's report, on the case.
 */
export async function minutesOf(who: { schoolId: string; membershipId: string; role: string }): Promise<(kind: string) => { read: boolean; write: boolean }> {
  const seats = await committeeSeatsOf(who);
  const manned = new Set<string>();
  for (const kind of CASE_COMMITTEES as readonly CaseCommittee[]) if (!(await officeStandsIn(who.schoolId, kind))) manned.add(kind);
  // An office account stands in for the head only where the college has none.
  const head = who.role === "PRINCIPAL" || (who.role === "ADMIN" && manned.size > 0 && (await db.membership.count({ where: { schoolId: who.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null } })) === 0);
  return (kind) => {
    if ((seats as string[]).includes(kind)) return { read: true, write: true };
    if (!manned.has(kind)) return { read: who.role === "ADMIN" || who.role === "PRINCIPAL", write: who.role === "ADMIN" };
    return { read: head && kind === "ANTI_RAGGING", write: false };
  };
}

/** The colleagues the office may pick, by name, and how many there are when the list was cut. Whom the internal committee refuses is marked, so that its form leaves them out. */
export async function staffToPick(schoolId: string, most = 1000): Promise<{ people: { membershipId: string; name: string; role: string; notIcc: boolean }[]; of: number }> {
  const where = staffWhere(schoolId);
  const [rows, of, barred] = [await db.membership.findMany({ where, orderBy: [{ user: { name: "asc" } }, { id: "asc" }], take: most, select: { id: true, role: true, userId: true, user: { select: { name: true } } } }), await db.membership.count({ where }), await barredFromIcc(db, schoolId)];
  return { people: rows.map((r) => ({ membershipId: r.id, name: r.user.name, role: r.role, notIcc: barred.has(r.userId) })), of };
}

const SENIOR = ["PRINCIPAL", "PROFESSOR", "ASSOCIATE_PROFESSOR"];
/** What the rule asks of the internal committee (UGC 2015, reg. 4) and the records do not show. Whether an outsider is a woman is not asked, so the count of women is of the staff records alone, and the sentence says so. */
export async function iccWarnings(schoolId: string, listed: readonly ListedMember[]): Promise<{ code: IccWarning; names?: string[]; n?: number; of?: number }[]> {
  // Somebody's next term, entered beside the one that runs, does not make two of them.
  const begun = listed.filter((m) => m.startsOn === null);
  const members = begun.length ? begun : listed;
  if (members.length === 0) return [];
  const ids = members.flatMap((m) => (m.membershipId ? [m.membershipId] : []));
  const today = await todayAt(db, schoolId);
  const barred = await barredFromIcc(db, schoolId);
  const [women, senior, notHere] = [
    new Set((await db.staffRecord.findMany({ where: { schoolId, membershipId: { in: ids }, gender: "F" }, select: { membershipId: true } })).map((r) => r.membershipId)),
    new Set((await db.facultyRecord.findMany({ where: { schoolId, membershipId: { in: ids }, designation: { in: SENIOR } }, select: { membershipId: true } })).map((r) => r.membershipId)),
    new Set((await db.membership.findMany({ where: { schoolId, id: { in: ids }, userId: { in: [...barred] } }, select: { id: true } })).map((r) => r.id)),
  ];
  const holds = (seat: string) => members.filter((m) => m.seat === seat);
  const threeYearsOn = (key: string) => `${Number(key.slice(0, 4)) + 3}${key.slice(4)}`;
  const n = members.filter((m) => m.membershipId && women.has(m.membershipId)).length;
  // Made head of department, or given an office account, after they were picked.
  const promoted = members.filter((m) => m.membershipId && notHere.has(m.membershipId));
  const long = members.filter((m) => !m.termEndsOn || m.termEndsOn > threeYearsOn(m.since ?? today));
  return [
    ...(holds("PRESIDING").some((m) => m.membershipId && women.has(m.membershipId) && senior.has(m.membershipId)) ? [] : [{ code: "PRESIDING" as const }]),
    ...(n * 2 >= members.length ? [] : [{ code: "HALF_WOMEN" as const, n, of: members.length }]),
    ...(holds("TEACHER").length >= 2 && holds("NON_TEACHING").length >= 2 ? [] : [{ code: "STAFF" as const }]),
    ...(holds("OUTSIDE").length ? [] : [{ code: "OUTSIDE" as const }]),
    ...(long.length ? [{ code: "TERM" as const, names: long.map((m) => m.name) }] : []),
    ...(promoted.length ? [{ code: "BARRED" as const, names: promoted.map((m) => m.name) }] : []),
  ];
}
