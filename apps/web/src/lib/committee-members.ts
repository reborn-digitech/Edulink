import "server-only";
import { createHash } from "node:crypto";
import { academicYearOf, CASE_COMMITTEE, CASE_COMMITTEE_SEATS, COMMITTEE_ACCOUNT_SEATS, COMMITTEE_STAFF_ROLES, OTHER_COMMITTEE_ACCOUNT_SEATS, OTHER_COMMITTEE_SEATS, type CommitteeMemberChange, type CommitteeMemberPick, type IccWarning } from "@edulink/contracts";
import { AccessError, RuleRefusal } from "./access-error";
import { db } from "./db";
import { dateKeyInZone, todayKey } from "./dates";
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

/** Everybody who sits on the students' grievance committee now, with who confirmed the seat and when. Such a seat opens the students' ordinary complaints (grievance-bench.ts) and no case, so it is no CaseCommittee. */
export async function sittingOnGrievances(schoolId: string, now: Date = new Date(), client: Client = db): Promise<(SittingMember & { confirmedAt: Date; confirmedByUserId: string | null })[]> {
  const rows = await client.committeeMember.findMany({ where: { AND: [await sittingWhere(client, schoolId, now), { committee: { kind: "GRIEVANCE" }, member: { role: { in: [...COMMITTEE_STAFF_ROLES] } } }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true, seat: true, role: true, termEndsOn: true, confirmedAt: true, confirmedByUserId: true, member: { select: { id: true, userId: true } } } });
  return rows.flatMap((r) => (r.member && r.confirmedAt ? [{ memberId: r.id, membershipId: r.member.id, userId: r.member.userId, name: r.name, seat: r.seat, role: r.role, termEndsOn: r.termEndsOn, confirmedAt: r.confirmedAt, confirmedByUserId: r.confirmedByUserId }] : []));
}

/** Whether this account sits on the grievance committee now. */
export const sitsOnGrievances = async (of: { schoolId: string; membershipId: string }): Promise<boolean> => (await sittingOnGrievances(of.schoolId)).some((m) => m.membershipId === of.membershipId);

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
/** The committees whose confirmed seats open papers: the two of the cases, and the grievance committee, whose list the office otherwise keeps like any other. */
export const seatIsConfirmed = (kind: string): boolean => isCaseCommittee(kind) || kind === "GRIEVANCE";
/** Who confirmed the seat, wiped: the principal's word was given for another account, or for a shorter term. */
const UNCONFIRMED = { confirmedAt: null, confirmedByUserId: null } as const;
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

/** A committee kept from before the rows has its names in the old list alone. They become rows before the first member is added, or the list on the page would shrink to that one, and when the office next saves the committee. Of the two that work cases no account is taken over, as a seat there opens papers. */
export async function takeOverOldList(tx: Tx, schoolId: string, c: { id: string; kind: string; membersJson: string }): Promise<void> {
  if (await tx.committeeMember.findFirst({ where: { committeeId: c.id }, select: { id: true } })) return;
  const old = readJsonArray<{ name?: string; role?: string; membershipId?: string | null }>(c.membersJson);
  const linked = isCaseCommittee(c.kind) ? [] : old.flatMap((m) => (m.membershipId ? [m.membershipId] : []));
  const accounts = new Set(linked.length ? (await tx.membership.findMany({ where: { schoolId, id: { in: linked } }, select: { id: true } })).map((m) => m.id) : []);
  const names = old.flatMap((m) => (m.name?.trim() ? [{ name: m.name.trim(), role: m.role ?? "", membershipId: m.membershipId && accounts.has(m.membershipId) ? m.membershipId : null }] : []));
  // Before now, so that the member added in the same step comes after them.
  if (names.length) await tx.committeeMember.createMany({ data: typedRows(schoolId, c.id, names, Date.now() - names.length) });
}

/**
 * The whole list of a committee that works no cases, as the office typed it. A name that stays keeps its row, with the
 * account, the seat and the days it had; one no longer named has left from now, and stays on record as having sat; a new
 * one joins today. Whoever is not on the list any more, by a last day that passed or by having left the college, is not
 * touched. For the internal and the anti-ragging committee only as the first list of names: no later list could say who
 * left, and when.
 */
export async function saveNames(tx: Tx, by: Pick<By, "schoolId">, committeeId: string, members: readonly TypedName[]): Promise<void> {
  const c = await hold(tx, by.schoolId, committeeId);
  if (!isCaseCommittee(c.kind)) await takeOverOldList(tx, by.schoolId, c);
  const today = await todayAt(tx, by.schoolId);
  const before = await tx.committeeMember.findMany({ where: { committeeId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true, role: true, membershipId: true, leftAt: true, joinedOn: true, termEndsOn: true, createdAt: true, member: { select: { status: true, leftAt: true } } } });
  if (isCaseCommittee(c.kind) && (before.length > 0 || members.some((m) => m.membershipId))) throw new RuleRefusal("iqac.refuseMembersOneByOne", 422, undefined, "members");
  const open = before.filter((r) => !r.leftAt && !(r.termEndsOn && r.termEndsOn < today) && !(r.member && (r.member.status !== "ACTIVE" || r.member.leftAt)));
  const joining: TypedName[] = [];
  for (const m of members) {
    const at = open.findIndex((r) => (m.membershipId !== null && r.membershipId === m.membershipId) || (sameName(r.name, m.name) && (m.membershipId === null || r.membershipId === null)));
    const [stays] = at < 0 ? [] : open.splice(at, 1);
    const membershipId = m.membershipId ?? stays?.membershipId ?? null;
    if (!stays) joining.push(m);
    else if (stays.name !== m.name || stays.role !== m.role || stays.membershipId !== membershipId) {
      await cellYearsOpen(tx, by.schoolId, c.kind, stays, [stays]);
      if (c.kind === "GRIEVANCE" && !sameName(stays.name, m.name) && (await namedOnComplaints(tx, by.schoolId, [stays.id]))) throw new RuleRefusal("iqac.refuseRenameSat", 409, undefined, "members");
      await tx.committeeMember.update({ where: { id: stays.id }, data: { name: m.name, role: m.role, membershipId, ...(stays.membershipId !== membershipId ? UNCONFIRMED : {}) } });
    }
  }
  if (open.length) await tx.committeeMember.updateMany({ where: { id: { in: open.map((r) => r.id) } }, data: { leftAt: new Date() } });
  // The first list says who sits, not since when.
  if (joining.length) await tx.committeeMember.createMany({ data: typedRows(by.schoolId, committeeId, joining).map((r) => ({ ...r, joinedOn: before.length ? today : null })) });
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
  const works = isCaseCommittee(c.kind);
  const [seats, forAccounts] = isCaseCommittee(c.kind) ? [CASE_COMMITTEE_SEATS[c.kind], COMMITTEE_ACCOUNT_SEATS] : [OTHER_COMMITTEE_SEATS, OTHER_COMMITTEE_ACCOUNT_SEATS];
  if (!seats.includes(member.seat) || (member.membershipId && !forAccounts.includes(member.seat))) throw new RuleRefusal("iqac.refuseSeat", 422, undefined, "seat");
  const today = await todayAt(tx, by.schoolId);
  if (member.termEndsOn && member.termEndsOn < today) throw new RuleRefusal("iqac.refuseTermOver", 422, undefined, "termEndsOn");
  let name = member.name;
  let userId: string | null = null;
  if (member.membershipId) {
    const m = await tx.membership.findFirst({ where: { ...staffWhere(by.schoolId), id: member.membershipId }, select: { userId: true, user: { select: { name: true } } } });
    if (!m) throw new RuleRefusal("iqac.refuseNotStaff", 422, undefined, "membershipId");
    if (c.kind === "ICC" && (await barredFromIcc(tx, by.schoolId)).has(m.userId)) throw new RuleRefusal("iqac.refuseBarredFromIcc", 422, undefined, "membershipId");
    // Without a last day the seat would open cases for good. Elsewhere whoever sits by their post has none.
    if (works && !member.termEndsOn) throw new RuleRefusal("iqac.refuseNoLastDay", 422, undefined, "termEndsOn");
    [name, userId] = [m.user.name, m.userId];
  }
  await takeOverOldList(tx, by.schoolId, c);
  // Back at the college in another post: the seat of the ended one, which the list no longer shows, is closed for good.
  if (userId) await tx.committeeMember.updateMany({ where: { committeeId, leftAt: null, member: { userId, OR: [{ status: { not: "ACTIVE" } }, { leftAt: { not: null } }] } }, data: { leftAt: new Date() } });
  // A next term may be entered beside the one that runs, from the day after its last.
  const from = member.joinedOn ?? today;
  const beside = await tx.committeeMember.findMany({ where: { committeeId, leftAt: null, AND: [{ OR: [{ termEndsOn: null }, { termEndsOn: { gte: from } }] }, ...(member.termEndsOn ? [{ OR: [{ joinedOn: null }, { joinedOn: { lte: member.termEndsOn } }] }] : [])] }, select: { id: true, name: true, seat: true, membershipId: true, joinedOn: true, confirmedAt: true, member: { select: { userId: true } } } });
  if (userId && beside.some((r) => r.member?.userId === userId)) throw new RuleRefusal("iqac.refuseSitsAlready", 409);
  // A member from outside, a student or a parent of the same name is somebody else.
  const typed = beside.find((r) => r.membershipId === null && sameName(r.name, name) && (!userId || (forAccounts as readonly string[]).includes(r.seat)));
  if (typed && !userId) throw new RuleRefusal("iqac.refuseSitsAlready", 409);
  const data = { membershipId: member.membershipId, name, seat: member.seat, role: member.role, joinedOn: from, termEndsOn: member.termEndsOn };
  // Confirmed once, and its account has gone since: that row says the committee had a member (`officeStandsIn`), so it ends and stays, and a new one waits to be confirmed.
  if (typed?.confirmedAt) await tx.committeeMember.update({ where: { id: typed.id }, data: { leftAt: new Date() }, select: { id: true } });
  // The colleague was on the list by name alone: the name gets their account, and is confirmed like any other.
  // Elsewhere the seat opens nothing, so the day since when they sit stays as it was.
  else if (typed) return tx.committeeMember.update({ where: { id: typed.id }, data: works ? data : { ...data, joinedOn: member.joinedOn ?? typed.joinedOn }, select: { id: true } });
  return tx.committeeMember.create({ data: { schoolId: by.schoolId, committeeId, ...data }, select: { id: true } });
}

/** A member of any committee, the committee held. */
async function holdMember(tx: Tx, schoolId: string, memberId: string) {
  const at = await tx.committeeMember.findFirst({ where: { id: memberId, schoolId }, select: { committeeId: true } });
  if (!at) throw unknown();
  const { kind } = await hold(tx, schoolId, at.committeeId);
  return { kind, ...(await tx.committeeMember.findUniqueOrThrow({ where: { id: memberId }, select: { id: true, membershipId: true, termEndsOn: true, leftAt: true, confirmedAt: true, member: { select: { userId: true, status: true, leftAt: true } } } })) };
}

/** The principal's confirmation, once: pressed again it changes nothing, and `confirmedByUserId` stays the first one's, by which a case knows who let the member in. */
export async function confirm(tx: Tx, by: By, memberId: string): Promise<boolean> {
  const m = await holdMember(tx, by.schoolId, memberId);
  if (!seatIsConfirmed(m.kind)) throw unknown();
  if (m.leftAt || (m.termEndsOn && m.termEndsOn < (await todayAt(tx, by.schoolId)))) throw unknown();
  if (m.confirmedAt) return false;
  if (!m.member || m.member.status !== "ACTIVE" || m.member.leftAt) throw new RuleRefusal("iqac.refuseNoAccountToConfirm", 409);
  // The office may leave the last day out where the seat opens nothing; confirmed without one it would open complaints for good.
  if (!m.termEndsOn) throw new RuleRefusal("iqac.refuseConfirmNoLastDay", 409);
  // Picked as a teacher and made head of department since.
  if (m.kind === "ICC" && (await barredFromIcc(tx, by.schoolId)).has(m.member.userId)) throw new RuleRefusal("iqac.refuseBarredFromIcc", 409);
  return (await tx.committeeMember.updateMany({ where: { id: memberId, confirmedAt: null, leftAt: null }, data: { confirmedAt: new Date(), confirmedByUserId: by.userId } })).count === 1;
}

/** The seat ends now, to the minute; the row stays, so that it is known who sat at which hearing. */
export async function leave(tx: Tx, by: By, memberId: string): Promise<boolean> {
  await holdMember(tx, by.schoolId, memberId);
  return (await tx.committeeMember.updateMany({ where: { id: memberId, leftAt: null }, data: { leftAt: new Date() } })).count === 1;
}

/* A member of a committee that works no cases is put right, or taken off as entered by mistake (24 Dec 2026). The two that
   work cases are not: what a seat opened, and a hearing's record of who sat, would change behind the principal's word. */

type Days = { joinedOn: string | null; termEndsOn: string | null };
type SeatRow = Days & { name: string; seat: string; role: string; membershipId: string | null; leftAt: Date | null };
export const memberVersion = (m: SeatRow): string => createHash("sha256").update(JSON.stringify([m.name, m.seat, m.role, m.membershipId, m.joinedOn, m.termEndsOn, m.leftAt])).digest("hex").slice(0, 24);

async function holdOther(tx: Tx, schoolId: string, memberId: string) {
  const { kind } = await holdMember(tx, schoolId, memberId);
  if (isCaseCommittee(kind)) throw new RuleRefusal("iqac.refuseMembersOneByOne", 422);
  return { kind, ...(await tx.committeeMember.findUniqueOrThrow({ where: { id: memberId }, select: { committeeId: true, name: true, seat: true, role: true, membershipId: true, joinedOn: true, termEndsOn: true, leftAt: true, createdAt: true, confirmedAt: true } })) };
}

/** The yearly report prints who sat on the quality cell in its year (aqar-part-a.ts), so a report that is with the principal, signed or filed holds its members of those years as they are. Under the lock that sending the report takes. */
async function cellYearsOpen(tx: Tx, schoolId: string, kind: string, m: { createdAt: Date; leftAt: Date | null }, spans: readonly Days[]): Promise<void> {
  if (kind !== "IQAC") return;
  const zone = (await tx.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
  const reports = (await tx.collegeFiling.findMany({ where: { schoolId, kind: { in: ["AQAR", "SSR"] } }, select: { year: true } })).map((p) => p.year);
  const today = todayKey(zone);
  const touched = new Set(spans.flatMap((s) => {
    const ends = [s.termEndsOn, m.leftAt ? dateKeyInZone(m.leftAt, zone) : null, today].filter((d): d is string => d !== null).sort()[0]!;
    // Without a first day the report counts the member in every year up to the last.
    return reports.filter((y) => y <= academicYearOf(ends) && (s.joinedOn === null || y >= academicYearOf(s.joinedOn)));
  }));
  // Taken here and not at the top: the session's own gate loads this file, and that one leads to the reports (page-gates.test.ts).
  const { holdersOf, lockYears } = await import("./closed-records");
  await lockYears(tx, schoolId, [...touched]);
  const holders = await holdersOf(schoolId, tx);
  for (const year of [...touched].sort()) {
    const [h] = holders(year, m.createdAt).filter((x) => x.kind === "AQAR");
    if (h) throw new RuleRefusal("iqac.refuseCellHeld", 409, { year: h.year });
  }
}

/** Whether a hearing, a question or a report of a complaint names any of these members: what it says is read from their rows. Asked with the committee held, as whoever writes such a step waits for that (`put` in grievance-steps.ts). */
async function namedOnComplaints(tx: Tx, schoolId: string, memberIds: readonly string[]): Promise<boolean> {
  return memberIds.length > 0 && (await tx.grievanceStep.count({ where: { schoolId, OR: memberIds.map((id) => ({ membersJson: { contains: `"${id}"` } })) } })) > 0;
}

/** The same for the day of the order that made the cell, where a report printed it as the day the cell was set up. One that printed another day, or none, holds nothing: the day can still be written down, and a slip in it put right. */
export async function orderDayOpen(tx: Tx, schoolId: string, kind: string, committee: { createdAt: Date; orderedOn: string | null }): Promise<void> {
  if (kind !== "IQAC" || !committee.orderedOn) return;
  const { FILING_TEXT } = await import("@edulink/contracts");
  const { dayWords } = await import("./iqac-filings");
  const printed = JSON.stringify([FILING_TEXT.yearly.established, dayWords(committee.orderedOn)]);
  const { holdersOf, lockYears } = await import("./closed-records");
  const { typedCellDay } = await import("./aqar-part-a");
  const years = [...new Set((await tx.collegeFiling.findMany({ where: { schoolId, kind: "AQAR" }, select: { year: true } })).map((p) => p.year))].sort((a, b) => a - b);
  await lockYears(tx, schoolId, years);
  const holders = await holdersOf(schoolId, tx);
  for (const year of years) {
    const [h] = holders(year, committee.createdAt).filter((x) => x.kind === "AQAR");
    if (!h || (await typedCellDay(schoolId, year, tx))) continue;
    if (await tx.collegeFiling.findFirst({ where: { schoolId, kind: "AQAR", year, status: { in: ["AWAITING_SIGNOFF", "SIGNED_OFF", "FILED"] }, body: { contains: printed } }, select: { id: true } })) throw new RuleRefusal("iqac.refuseOrderDayHeld", 409, { year: h.year }, "orderedOn");
  }
}

/** The seat, the words and the days of a member, and the name where it was typed. Answers whether anything changed; pressed twice, the second time finds it so already. */
export async function correctMember(tx: Tx, by: Pick<By, "schoolId">, memberId: string, input: CommitteeMemberChange): Promise<boolean> {
  const m = await holdOther(tx, by.schoolId, memberId);
  if (m.leftAt) throw unknown();
  const seats = m.membershipId ? OTHER_COMMITTEE_ACCOUNT_SEATS : OTHER_COMMITTEE_SEATS;
  if (!seats.includes(input.seat)) throw new RuleRefusal("iqac.refuseSeat", 422, undefined, "seat");
  const to = { name: m.membershipId ? m.name : input.name || m.name, seat: input.seat as string, role: input.role, joinedOn: input.joinedOn, termEndsOn: input.termEndsOn };
  const same = (Object.keys(to) as (keyof typeof to)[]).every((k) => to[k] === m[k]);
  if (same) return false;
  if (memberVersion(m) !== input.version) throw new RuleRefusal("iqac.refuseMemberChanged", 409);
  // Under another name the past hearing would say that somebody else sat at it.
  if (to.name !== m.name && m.kind === "GRIEVANCE" && (await namedOnComplaints(tx, by.schoolId, [memberId]))) throw new RuleRefusal("iqac.refuseRenameSat", 409, undefined, "name");
  // The same person's other term, or somebody of that name already there, in the same days.
  const beside = await tx.committeeMember.findMany({ where: { committeeId: m.committeeId, id: { not: memberId }, leftAt: null, membershipId: m.membershipId }, select: { name: true, joinedOn: true, termEndsOn: true } });
  const meets = (r: Days) => (!r.termEndsOn || !to.joinedOn || r.termEndsOn >= to.joinedOn) && (!to.termEndsOn || !r.joinedOn || r.joinedOn <= to.termEndsOn);
  if (beside.some((r) => (m.membershipId !== null || sameName(r.name, to.name)) && meets(r))) throw new RuleRefusal("iqac.refuseSitsAlready", 409);
  await cellYearsOpen(tx, by.schoolId, m.kind, m, [m, to]);
  // A longer term than the principal confirmed waits for the principal's word again.
  const longer = m.confirmedAt !== null && m.termEndsOn !== null && (to.termEndsOn === null || to.termEndsOn > m.termEndsOn);
  await tx.committeeMember.update({ where: { id: memberId }, data: { ...to, ...(longer ? UNCONFIRMED : {}) } });
  return true;
}

/** Entered by mistake: the row goes, as nobody ever sat in it. Whoever did sit is marked as left instead. */
export async function takeOff(tx: Tx, by: Pick<By, "schoolId">, memberId: string): Promise<string> {
  const m = await holdOther(tx, by.schoolId, memberId);
  // Once confirmed the seat has opened complaints, and a hearing or a report may name whoever sat in it.
  if (m.confirmedAt || (m.kind === "GRIEVANCE" && (await namedOnComplaints(tx, by.schoolId, [memberId])))) throw new RuleRefusal("iqac.refuseTakeOffSat", 409);
  await cellYearsOpen(tx, by.schoolId, m.kind, m, [m]);
  await tx.committeeMember.delete({ where: { id: memberId } });
  // With its last row gone the list of before the rows would be read again.
  await tx.committee.update({ where: { id: m.committeeId }, data: { membersJson: "[]" } });
  return m.kind;
}

/** Whether a committee may go for good: the grievance committee not while a complaint names one of its members, and the quality cell not while a report holds a year in which somebody sat on it. */
export async function mayGo(tx: Tx, schoolId: string, committeeId: string, kind: string): Promise<void> {
  if (kind === "GRIEVANCE") {
    await hold(tx, schoolId, committeeId);
    const members = await tx.committeeMember.findMany({ where: { committeeId, schoolId }, select: { id: true } });
    if (await namedOnComplaints(tx, schoolId, members.map((m) => m.id))) throw new RuleRefusal("iqac.refuseCommitteeOnRecord", 409);
  }
  if (kind !== "IQAC") return;
  for (const m of await tx.committeeMember.findMany({ where: { committeeId, schoolId }, select: { joinedOn: true, termEndsOn: true, leftAt: true, createdAt: true } })) await cellYearsOpen(tx, schoolId, kind, m, [m]);
}

/* ------------------------------------------------------------ reading: the lists, and who reads the minutes */

export type ListedMember = { memberId: string; name: string; seat: string; role: string; membershipId: string | null; /** The first day of the seat, as entered. */ since: string | null; startsOn: string | null; termEndsOn: string | null; confirmed: boolean; /** Sent back with a correction. */ version: string };
/** Who sat and does not now: the last day where it is known. */
export type PastMember = { memberId: string; name: string; seat: string; role: string; from: string | null; to: string | null };

/** Whoever sat on these committees and left, whose last day is past or who has left the college since, the last to go first. */
export async function pastMembers(schoolId: string, committeeIds: readonly string[]): Promise<Map<string, PastMember[]>> {
  if (committeeIds.length === 0) return new Map();
  const zone = (await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
  const today = todayKey(zone);
  const rows = await db.committeeMember.findMany({ where: { schoolId, committeeId: { in: [...committeeIds] }, OR: [{ leftAt: { not: null } }, { termEndsOn: { lt: today } }, { member: { OR: [{ status: { not: "ACTIVE" } }, { leftAt: { not: null } }] } }] }, select: { id: true, committeeId: true, name: true, seat: true, role: true, joinedOn: true, termEndsOn: true, leftAt: true, member: { select: { leftAt: true } } } });
  const out = new Map<string, PastMember[]>();
  for (const r of rows) {
    const ends = [r.termEndsOn && r.termEndsOn < today ? r.termEndsOn : null, ...[r.leftAt, r.member?.leftAt ?? null].map((d) => (d ? dateKeyInZone(d, zone) : null))].filter((d): d is string => d !== null).sort();
    out.set(r.committeeId, [...(out.get(r.committeeId) ?? []), { memberId: r.id, name: r.name, seat: r.seat, role: r.role, from: r.joinedOn, to: ends[0] ?? null }]);
  }
  for (const list of out.values()) list.sort((a, b) => (b.to ?? "").localeCompare(a.to ?? "") || a.name.localeCompare(b.name) || a.memberId.localeCompare(b.memberId));
  return out;
}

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
    list.push({ memberId: r.id, name: r.name, seat: r.seat, role: r.role, membershipId: r.membershipId, since: r.joinedOn, startsOn: r.joinedOn && r.joinedOn > today ? r.joinedOn : null, termEndsOn: r.termEndsOn, confirmed: r.confirmedAt !== null, version: memberVersion(r) });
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
