import "server-only";
import {
  CASE_COMMITTEE,
  CASES_SHOWN,
  caseDayLate,
  COMPLAINT_CASE_KINDS,
  complaintState,
  complaintTiming,
  grievanceInquiryDays,
  isRelief,
  nextCaseDay,
  waitsForDecision,
  waitsForPolice,
  type CaseAbout,
  type CaseDay,
  type CaseDetail,
  type CaseEnter,
  type CaseFinding,
  type CaseKind,
  type CaseList,
  type CasePart,
  type CasePeopleFound,
  type CaseRow,
  type CaseStepCode,
  type CaseStepSave,
  type CaseWarning,
  type CaseWritten,
} from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import { AccessError } from "../access-error";
import { nameOf } from "../college-office";
import { committeeSeatsOf, sittingMembers, type CaseCommittee } from "../committee-members";
import type { Role } from "../constants";
import { addDaysToKey, dateKeyInZone, todayKey } from "../dates";
import { db } from "../db";
import { takeOwnUpload } from "../fresh-file";
import type { TranslationKey } from "../i18n/dictionary";
import { getT } from "../i18n/server";
import { readJsonArray } from "../json";
import { assertCollege, assertModuleOn, isModuleOn } from "../modules";
import { notify } from "../notify";
import { RuleRefusal } from "../rule-refusal";
import { designationText } from "../said";
import type { ActiveContext } from "../session";
import { collegesWithAicteProgramme } from "../streams";
import { forCaseDesk } from "../tenant-context";
import { countsUnderEighteen } from "../under-eighteen";
import { caseAccess, casePersonOf, nameStandsIn, openCase, POLICE_ALONE, postOf, reliefAccess, seatedStaff, waitingMembers, withheldFrom, type CasePerson, type CaseSeat } from "./access";
import { holdOfStep, holdsOn } from "./purge";
import { daysTold, forDays, lockCase, newCase, settleComplaint, strikeStep, writeStep } from "./state";

/**
 * A COMMITTEE'S WORK ON A CASE (24 Dec 2026): a complaint that came on paper, its people, its dated steps, the finding,
 * and a member's stepping aside; and the head's own steps, the police report within a day among them. In a matter of
 * discipline, which has no committee, the office stands in its place: its people, steps and finding are written here too,
 * and what is its own is in discipline.ts. Interim relief, orders, appeals and holds are in
 * orders.ts, and a step of theirs is refused here, so that nobody goes round the two people an order needs.
 *
 * Every function asks access.ts first, outside any transaction, and whoever may not see the case learns that there is
 * none. A write then stands in one transaction at the case desk, holds the case before it judges a step by the ones
 * already there, and answers no words: whoever wrote may have shut themselves out by it. Nothing here writes a line in
 * the college's log but the one of a new case.
 */
type Tx = typeof db;
type Kind = CaseKind;
const noCase = () => new AccessError("access.entryNotFound", "NOT_FOUND");
const refuse = (key: TranslationKey, field?: string, status: 409 | 422 = 422) => new RuleRefusal(key, status, undefined, field);
const atDesk = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => forCaseDesk(() => db.$tenantTransaction((tx) => work(tx as unknown as Tx)));

/* ------------------------------------------------------------ the case */

const PERSON = { select: { role: true, status: true, leftAt: true, userId: true, user: { select: { id: true, name: true, preferredName: true, birthdate: true, isMinor: true } } } } satisfies { select: Prisma.MembershipSelect };
const CASE = {
  id: true, schoolId: true, kind: true, reference: true, receivedAt: true, receivedHow: true, incidentOn: true, incidentId: true, charge: true, lateReason: true, aboutAnsweredAt: true, findingCode: true, closedAt: true, holdCode: true,
  school: { select: { timezone: true } },
  grievance: { select: { id: true, status: true, by: PERSON } },
  parties: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, part: true, membershipId: true, typedName: true, addedByUserId: true, member: PERSON } },
  steps: { orderBy: [{ at: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, code: true, at: true, partyId: true, note: true, fileId: true, membersJson: true, createdAt: true, byUserId: true, struckAt: true, struckByUserId: true, struckReason: true } },
  orders: { orderBy: [{ proposedAt: "asc" }, { id: "asc" }], select: { id: true, partyId: true, actionCode: true, fromOn: true, toOn: true, reasons: true, proposedByUserId: true, proposedAt: true, decidedByUserId: true, decidedAt: true, inNameOf: true, state: true, note: true } },
} satisfies Prisma.CaseFileSelect;
const factsIn = (client: Pick<Tx, "caseFile">, schoolId: string, caseId: string) => client.caseFile.findFirst({ where: { id: caseId, schoolId }, select: CASE });
type Facts = NonNullable<Awaited<ReturnType<typeof factsIn>>>;
type Step = Facts["steps"][number];

const standing = (f: Facts, ...codes: CaseStepCode[]): Step[] => f.steps.filter((s) => !s.struckAt && (codes as string[]).includes(s.code));
const namedUsers = (f: Facts): Set<string> => new Set([...f.parties.map((p) => p.member?.userId), f.grievance?.by?.userId].filter((x): x is string => !!x));
const dayIn = (f: Facts, at: Date) => dateKeyInZone(at, f.school.timezone);

function personHere(ctx: ActiveContext): CasePerson {
  const person = casePersonOf(ctx);
  if (!person) throw noCase();
  return person;
}

/** The case and the seat this person has in it now; for a write, which hands no words out. */
async function seatOf(ctx: ActiveContext, caseId: string, now: Date): Promise<{ person: CasePerson; seat: CaseSeat; f: Facts }> {
  const person = personHere(ctx);
  const seat = await caseAccess(person, caseId, now);
  const f = seat && (await forCaseDesk(() => factsIn(db, person.schoolId, caseId)));
  if (!seat || !f) throw noCase();
  return { person, seat, f };
}
/** The same case read again once it is held, so that a step is judged by what stands at that moment; and refused to whoever was named in it while they waited. */
async function held(tx: Tx, f: Facts, person: CasePerson): Promise<Facts> {
  const again = await heldFor(tx, f);
  if (namedUsers(again).has(person.userId)) throw noCase();
  return again;
}
async function heldFor(tx: Tx, f: Facts): Promise<Facts> {
  await lockCase(tx, { schoolId: f.schoolId, caseId: f.id });
  const again = await factsIn(tx, f.schoolId, f.id);
  if (!again) throw noCase();
  return again;
}

/* ------------------------------------------------- who enters which step */

const INQUIRY: CaseStepCode[] = ["COPY_SENT", "COPY_RECEIVED", "REPLY", "INQUIRY_BEGUN", "HEARING_NOTICE", "HEARING", "INQUIRY_ENDED", "REPORT", "REPORT_SENT", "FINDINGS_SERVED", "POLICE_REPORT", "NO_CHILD_OFFENCE", "STEPPED_ASIDE", "MEMBER_LET_IN", "NOTE"];
const COMMITTEE_STEPS: Record<Kind, readonly CaseStepCode[]> = {
  // Interim relief is asked by proposing it (cases/orders.ts), which writes its step: words alone would leave the head nothing to decide.
  HARASSMENT: [...INQUIRY, "CONCILIATION_ASKED", "CONCILIATION_SETTLED", "CONCILIATION_FAILED"],
  // A member may take the complaint to the police for the head (reg. 7 on ragging), and tells the two offices with it.
  RAGGING: [...INQUIRY, "SQUAD_REPORT", "DISTRICT_TOLD", "UNIVERSITY_TOLD"],
  // The notice to the student and its answer, then a hearing. What is ordered and appealed is orders.ts's.
  DISCIPLINE: ["SHOW_CAUSE", "ANSWER", "HEARING_NOTICE", "HEARING", "NOTE"],
};
const HEAD_STEPS: Record<Kind, readonly CaseStepCode[]> = {
  HARASSMENT: ["POLICE_REPORT", "NO_CHILD_OFFENCE", "SHOW_CAUSE", "ANSWER", "NOTE"],
  RAGGING: ["POLICE_REPORT", "NO_CRIME_SHOWN", "NO_CHILD_OFFENCE", "DISTRICT_TOLD", "UNIVERSITY_TOLD", "SQUAD_REPORT", "SUSPENSION", "NOTE"],
  DISCIPLINE: [],
};
/** The step is about one of these people, and about whom must be plain: with one such person in the case it is them. */
const ABOUT: Partial<Record<CaseStepCode, readonly CasePart[]>> = {
  COPY_SENT: ["COMPLAINED_OF"], COPY_RECEIVED: ["COMPLAINED_OF"], REPLY: ["COMPLAINED_OF"], SHOW_CAUSE: ["COMPLAINED_OF"], ANSWER: ["COMPLAINED_OF"], SUSPENSION: ["COMPLAINED_OF"],
  CONCILIATION_ASKED: ["COMPLAINANT", "AFFECTED"],
};
const IN_WORDS: readonly CaseStepCode[] = ["NO_CRIME_SHOWN", "NO_CHILD_OFFENCE", "NOTE"];
/** These may bear a day before the complaint came in: it is what they led to. */
const MAY_COME_FIRST: readonly CaseStepCode[] = ["POLICE_REPORT", "SQUAD_REPORT", "NOTE"];
/** After these somebody may see the case who could not before. */
const WIDENS: readonly CaseStepCode[] = ["REPORT", "REPORT_SENT", "MEMBER_LET_IN"];
/** What a person on either side may write themselves: their own word, which nobody else strikes out. */
const OWN_WORD: readonly string[] = ["REPLY", "ANSWER", "APPEAL"];

type Hands = { seat: CaseSeat; codes: readonly CaseStepCode[]; under18: boolean; aicte: boolean };
const inCommittee = (seat: CaseSeat) => seat.seat === "ICC" || seat.seat === "ANTI_RAGGING";
/** Whose work the case is: its committee's, and in discipline the office's. The principal decides there and writes no step. */
const works = (seat: CaseSeat, person: CasePerson) => inCommittee(seat) || (seat.kind === "DISCIPLINE" && person.role !== "PRINCIPAL");

/** Everything a step is judged by that no transaction may ask. */
async function handsOf(person: CasePerson, seat: CaseSeat, f: Facts, now: Date): Promise<Hands> {
  const kind = f.kind as Kind;
  const headToo = seat.seat === "HEAD" || seat.head || (inCommittee(seat) && (await headShutOut(f, now)));
  const codes = seat.policeAlone ? POLICE_ALONE : [...new Set([...(works(seat, person) ? COMMITTEE_STEPS[kind] : []), ...(headToo ? HEAD_STEPS[kind] : [])])];
  return { seat, codes, under18: await complainantUnder18(f), aicte: kind === "RAGGING" && (await collegesWithAicteProgramme([f.schoolId])).has(f.schoolId) };
}

/** Whether the head is named in this case, or there is none: then what the head enters falls to the committee. Before the report no harassment case is the head's yet, and nothing of theirs is due. */
async function headShutOut(f: Facts, now: Date): Promise<boolean> {
  if (f.kind === "HARASSMENT" && standing(f, "REPORT", "REPORT_SENT").length === 0) return false;
  for (const p of await officeOf(f.schoolId)) if ((await caseAccess(p, f.id, now))?.head) return false;
  return true;
}
/** A member as access.ts asks for them; it reads their post itself. */
const memberPerson = (schoolId: string, m: { userId: string; membershipId: string }): CasePerson => ({ schoolId, userId: m.userId, membershipId: m.membershipId, role: "FACULTY" });
/** The accounts that could be the head's or the office's; which of them see a case is access.ts's to say. */
async function officeOf(schoolId: string): Promise<CasePerson[]> {
  const rows = await db.membership.findMany({ where: { schoolId, role: { in: ["PRINCIPAL", "ADMIN"] }, status: "ACTIVE", leftAt: null }, orderBy: [{ role: "desc" }, { id: "asc" }], select: { id: true, userId: true, role: true } });
  return rows.map((m) => ({ schoolId, userId: m.userId, membershipId: m.id, role: m.role as Role }));
}
async function complainantUnder18(f: Facts): Promise<boolean> {
  // The police report before anything else is the rule of the two complaints, and none of discipline's.
  if (f.kind === "DISCIPLINE") return false;
  for (const p of f.parties) if ((p.part === "COMPLAINANT" || p.part === "AFFECTED") && p.member && (await countsUnderEighteen(p.member.user, f.school.timezone, f.receivedAt))) return true;
  return false;
}

/** Why a step of this code cannot be entered at `at`, as the case stands; null where it can. */
function blocked(f: Facts, h: Hands, code: CaseStepCode, at: Date): TranslationKey | null {
  const before = (c: CaseStepCode) => standing(f, c).some((s) => s.at <= at);
  if (!h.codes.includes(code)) return "caseWork.refuseNotYours";
  if ((code === "COPY_SENT" || code === "HEARING_NOTICE" || code === "HEARING") && waitsForPolice(h.under18, f.steps)) return "caseWork.refusePoliceFirst";
  if (code === "NO_CRIME_SHOWN" && h.aicte) return "caseWork.refuseNoCrime";
  if (code === "NO_CHILD_OFFENCE" && !h.under18) return "caseWork.refuseNotUnder18";
  if (code === "COPY_RECEIVED" && !before("COPY_SENT")) return "caseWork.refuseCopyFirst";
  if ((code === "CONCILIATION_SETTLED" || code === "CONCILIATION_FAILED") && !before("CONCILIATION_ASKED")) return "caseWork.refuseConciliation";
  if (code === "MEMBER_LET_IN" && !h.seat.presiding) return "caseWork.refuseNotPresiding";
  return null;
}

/* ------------------------------------------------------------ hearings */

const SEAT = { select: { id: true, name: true, seat: true, joinedOn: true, termEndsOn: true, leftAt: true, confirmedAt: true, member: { select: { userId: true, leftAt: true } } } } satisfies { select: Prisma.CommitteeMemberSelect };
type SeatRow = { id: string; name: string; seat: string; joinedOn: string | null; termEndsOn: string | null; leftAt: Date | null; confirmedAt: Date | null; member: { userId: string; leftAt: Date | null } | null };
const seatsById = async (client: Pick<Tx, "committeeMember">, f: Facts, ids: readonly string[]): Promise<Map<string, SeatRow>> =>
  new Map(ids.length === 0 ? [] : (await client.committeeMember.findMany({ where: { id: { in: [...ids] }, schoolId: f.schoolId, committee: { kind: CASE_COMMITTEE[f.kind as Kind]! } }, ...SEAT })).map((m) => [m.id, m]));
const satAt = (s: Step) => readJsonArray<string>(s.membersJson);

/** Whoever sat held the seat at that hour, from the day it says it began or else the day it was confirmed, and is not one of the case's own people; one who stepped aside later did sit. A seat entered by name opens nothing, so nobody confirms it. */
function couldSit(f: Facts, m: SeatRow, at: Date): boolean {
  const day = dayIn(f, at);
  const from = m.joinedOn ?? (m.confirmedAt && dayIn(f, m.confirmedAt));
  if ((m.member && !m.confirmedAt) || (from && from > day) || (m.member?.leftAt && m.member.leftAt <= at) || (m.termEndsOn && m.termEndsOn < day) || (m.leftAt && m.leftAt <= at)) return false;
  if (!m.member) return !nameStandsIn(f.parties, m.name);
  if (f.grievance?.by?.userId === m.member.userId) return false;
  return f.parties.every((p) => p.member?.userId !== m.member!.userId || (p.part === "STEPPED_ASIDE" && standing(f, "STEPPED_ASIDE").some((s) => s.partyId === p.id && s.at > at)));
}
/** The Act's own rule of who must sit (r. 7(7)); ragging has none. */
function hearingWarnings(f: Facts, sat: readonly SeatRow[]): CaseWarning[] {
  if (f.kind !== "HARASSMENT") return [];
  const people = new Set(sat.map((m) => m.member?.userId ?? m.id));
  return [...(people.size < 3 ? ["FEWER_THAN_THREE" as const] : []), ...(sat.some((m) => m.seat === "PRESIDING") ? [] : ["NO_PRESIDING" as const])];
}
/** The hearings that count, the earliest first: with the presiding member among those who sat. */
async function hearingsThatCount(client: Pick<Tx, "committeeMember">, f: Facts): Promise<Step[]> {
  const hearings = standing(f, "HEARING");
  if (f.kind === "DISCIPLINE") return hearings;
  const seats = await seatsById(client, f, hearings.flatMap(satAt));
  return hearings.filter((s) => !hearingWarnings(f, satAt(s).flatMap((id) => seats.get(id) ?? [])).includes("NO_PRESIDING"));
}

/* ------------------------------------------------------------ the list */

const dayView = (d: CaseDay, now: Date, zone: string) => ({ code: d.code, dueOn: d.dueOn, dueAt: d.dueAt, whose: d.whose, doneOn: d.doneOn, late: caseDayLate(d, now, zone) });
/** The case's legal days as this seat is told of them: the office that may only enter the police report has that one. */
const daysFor = (f: Facts, seat: CaseSeat): CaseDay[] => daysTold(f, forDays(f.steps), f.orders, f.school.timezone).filter((d) => !seat.policeAlone || d.code === "POLICE");
/** A row for the seat it is seen in; null for the head who is shown the request for relief and no more. */
function rowOf(f: Facts, now: Date, seat: CaseSeat | null): CaseRow {
  const zone = f.school.timezone;
  const relief = seat === null;
  const next = seat && nextCaseDay(daysFor(f, seat));
  const state = f.grievance?.status ?? complaintState(f.steps, f.orders, f.findingCode);
  const undecided = f.kind === "DISCIPLINE" ? f.orders.some((o) => o.state === "PROPOSED") : !relief && !seat.policeAlone && waitsForDecision({ kind: f.kind, state, finding: f.findingCode }, f.steps);
  return {
    id: f.id, reference: f.reference, kind: f.kind, state, receivedOn: dayIn(f, f.receivedAt), closedOn: f.closedAt && dayIn(f, f.closedAt),
    next: next && dayView(next, now, zone), waitsForAbout: !relief && !seat.policeAlone && !f.aboutAnsweredAt && !f.findingCode && f.kind !== "DISCIPLINE", ...(relief ? { relief } : {}),
    ...(undecided ? { waitsForDecision: true } : {}),
  };
}

/** The kinds of which this person may enter a complaint that came on paper: a committee's member its own; the head ragging, which is reported to them, and harassment where the committee has nobody to give it to. */
async function mayEnter(person: CasePerson, seats: readonly CaseCommittee[], head: boolean, now: Date): Promise<Kind[]> {
  if (!(await isModuleOn(person.schoolId, "IQAC"))) return [];
  const out: Kind[] = [];
  for (const kind of COMPLAINT_CASE_KINDS) {
    if (seats.includes(CASE_COMMITTEE[kind]!) || (head && (kind === "RAGGING" || (await seatedStaff(person.schoolId, "ICC", now)).length === 0))) out.push(kind);
  }
  return out;
}

/**
 * The cases this person may see, and no other: a page is filled with them, and "more" speaks of them alone, so that a
 * short page tells nobody of a case kept from them. The open ones first, then the newest. No name stands in it.
 * Discipline has a list of its own (discipline.ts), which asks for it by `of`.
 */
export async function caseList(ctx: ActiveContext, page = 1, now: Date = new Date(), of: readonly CaseKind[] = COMPLAINT_CASE_KINDS): Promise<CaseList> {
  const person = personHere(ctx);
  await assertCollege(person.schoolId);
  const [seats, post] = [await committeeSeatsOf(person, now), await postOf(person)];
  const none = { items: [], seats, canEnter: [], more: false };
  if (!post) return none;
  const office = post.head || post.role === "ADMIN";
  const kinds = of.filter((k) => office || (CASE_COMMITTEE[k] && seats.includes(CASE_COMMITTEE[k])));
  if (kinds.length === 0) return none;

  const [from, to] = [(page - 1) * CASES_SHOWN, page * CASES_SHOWN];
  const seen: { id: string; seat: CaseSeat | null }[] = [];
  const BATCH = 100;
  for (let skip = 0; seen.length <= to; skip += BATCH) {
    const rows = await forCaseDesk(() => db.caseFile.findMany({ where: { schoolId: person.schoolId, kind: { in: [...kinds] } }, orderBy: [{ closedAt: { sort: "desc", nulls: "first" } }, { receivedAt: "desc" }, { id: "asc" }], skip, take: BATCH, select: { id: true } }));
    for (const { id } of rows) {
      if (seen.length > to) break;
      const seat = await caseAccess(person, id, now);
      if (seat || (await reliefAccess(person, id, now))) seen.push({ id, seat });
    }
    if (rows.length < BATCH) break;
  }
  const shown = seen.slice(from, to);
  const facts = new Map((await forCaseDesk(() => db.caseFile.findMany({ where: { id: { in: shown.map((s) => s.id) }, schoolId: person.schoolId }, select: CASE }))).map((f) => [f.id, f]));
  const items: CaseRow[] = [];
  for (const { id, seat } of shown) {
    const f = facts.get(id);
    if (f) items.push({ ...rowOf(f, now, seat), ...(await waitsFor(person, f, seat === null, now)) });
  }
  return { items, seats, canEnter: of.includes("DISCIPLINE") ? (post.role === "ADMIN" ? ["DISCIPLINE"] : []) : await mayEnter(person, seats, post.head, now), more: seen.length > to };
}

/** A proposal that this person decides stands in the case: the list says that it waits for them. Of discipline it says that a decision is awaited, to both who read it (rowOf). */
async function waitsFor(person: CasePerson, f: Facts, relief: boolean, now: Date): Promise<{ waitsForYou?: true }> {
  if (f.kind === "DISCIPLINE") return {};
  for (const o of f.orders) if (o.state === "PROPOSED" && (!relief || isRelief(o.actionCode)) && (await decidersOf(f, o, now)).has(person.userId)) return { waitsForYou: true };
  return {};
}

/* ------------------------------------------------------------ one case */

const isCaseOf = async (kinds: readonly CaseKind[], schoolId: string, caseId: string): Promise<boolean> => (await forCaseDesk(() => db.caseFile.count({ where: { id: caseId, schoolId, kind: { in: [...kinds] } } }))) > 0;
/** Discipline is opened by its own door, and leaves no opening here. */
export const isComplaintCase = (schoolId: string, caseId: string): Promise<boolean> => isCaseOf(COMPLAINT_CASE_KINDS, schoolId, caseId);

/**
 * One case, whole, as its reader's seat reads it. The opening is written down before a word of it is read; `opened` is the
 * seat of one that has just been written, for the page, which reads the orders under the same opening (desk.ts). `of`: the
 * kinds that the door opens; a case of another kind is not there, and leaves no opening.
 */
export async function caseDetail(ctx: ActiveContext, caseId: string, now: Date = new Date(), opened: CaseSeat | null = null, of: readonly CaseKind[] = COMPLAINT_CASE_KINDS): Promise<CaseDetail> {
  const person = personHere(ctx);
  const seat = opened ?? ((await isCaseOf(of, person.schoolId, caseId)) ? await openCase(person, caseId, "CASE", null, now) : null);
  const f = seat && (await forCaseDesk(() => factsIn(db, person.schoolId, caseId)));
  if (!seat || !f) throw noCase();

  const committee = inCommittee(seat);
  // Discipline has no committee to keep anything for: the office and the principal read all of it.
  const discipline = f.kind === "DISCIPLINE";
  const zone = f.school.timezone;
  const h = await handsOf(person, seat, f, now);
  if (seat.policeAlone) return policeAlone(person, seat, f, h, now);
  const [words, members, reads] = [
    f.grievance ? await db.grievance.findFirst({ where: { id: f.grievance.id, schoolId: f.schoolId }, select: { text: true, fileId: true } }) : null,
    await membersFor(f, now),
    seat.head || seat.presiding ? await forCaseDesk(() => db.caseRead.findMany({ where: { caseId: f.id }, orderBy: [{ at: "desc" }, { id: "desc" }], take: READS_SHOWN + 1, select: { readerUserId: true, seat: true, what: true, at: true } })) : null,
  ];
  const seats = await seatsById(db, f, f.steps.flatMap(satAt));
  const users = [...f.steps.flatMap((s) => [s.byUserId, s.struckByUserId]), ...f.orders.flatMap((o) => [o.proposedByUserId, o.decidedByUserId]), ...(reads ?? []).map((r) => r.readerUserId)].filter((x): x is string => !!x);
  const names = new Map((await db.user.findMany({ where: { id: { in: [...new Set(users)] } }, select: { id: true, name: true, preferredName: true } })).map((u) => [u.id, nameOf(u)]));
  const by = (userId: string | null) => (userId && names.get(userId)) || null;

  // A witness is known to the committee alone, and so is a step that is about one; where no committee can act, and in discipline, which has none, to those who read in its place.
  const people = f.parties.filter((p) => committee || seat.noCommittee || p.part !== "WITNESS");
  const partOf = new Map(f.parties.map((p) => [p.id, p.part]));
  const shownPerson = (partyId: string | null) => (partyId && people.some((p) => p.id === partyId) ? partyId : null);
  const days = daysFor(f, seat);
  const waits = waitsForPolice(h.under18, f.steps);
  const late = lateness(f);
  const warnings: CaseWarning[] = [
    ...(waits ? ["POLICE_FIRST" as const] : []),
    ...(f.kind === "HARASSMENT" && members.sitting > 0 && !members.presiding ? ["NO_PRESIDING" as const] : []),
    ...(late === "WITH_REASONS" && !f.lateReason ? ["LATE_REASON" as const] : late === "AFTER" ? ["LATE_AFTER" as const] : []),
  ];
  return {
    ...rowOf(f, now, seat),
    ...(await waitsFor(person, f, false, now)),
    seat: seat.seat,
    receivedAt: f.receivedAt.toISOString(),
    receivedHow: f.receivedHow,
    incidentOn: f.incidentOn,
    lateReason: f.lateReason,
    charge: f.charge,
    ...(discipline ? { incidentId: f.incidentId } : {}),
    text: words?.text ?? "",
    attachmentFileId: words?.fileId ?? null,
    finding: f.findingCode,
    hold: f.holdCode,
    holds: holdsOn(f, f.steps),
    people: people.map((p) => ({ id: p.id, part: p.part, name: p.member ? nameOf(p.member.user) : (p.typedName ?? ""), hasAccount: !!p.member, student: p.member ? p.member.role === "STUDENT" : null, ...(works(seat, person) && mayGo(f, p) ? { mayGo: true } : {}) })),
    steps: f.steps.map((s) => {
      const withheld = !discipline && withheldFrom(seat, person.userId, { ...s, part: (s.partyId && partOf.get(s.partyId)) || null });
      const sat = satAt(s).flatMap((id) => seats.get(id) ?? []);
      return {
        id: s.id, code: s.code, at: s.at.toISOString(), partyId: withheld ? null : shownPerson(s.partyId), note: withheld ? "" : s.note, fileId: withheld ? null : s.fileId, sat: sat.map((m) => m.name), by: by(s.byUserId),
        struck: s.struckAt && { at: s.struckAt.toISOString(), by: by(s.struckByUserId), reason: withheld ? "" : (s.struckReason ?? "") },
        ...(withheld ? { withheld } : {}),
        ...(holdOfStep(s) ? { hold: holdOfStep(s)! } : {}),
        ...(s.code === "HEARING" ? { warnings: hearingWarnings(f, sat) } : {}),
      };
    }),
    orders: f.orders.map((o) => ({ id: o.id, partyId: shownPerson(o.partyId), actionCode: o.actionCode, relief: isRelief(o.actionCode), fromOn: o.fromOn, toOn: o.toOn, reasons: o.reasons, state: o.state, proposedBy: by(o.proposedByUserId), proposedAt: o.proposedAt.toISOString(), decidedBy: by(o.decidedByUserId), decidedAt: o.decidedAt?.toISOString() ?? null, inNameOf: o.inNameOf, note: o.note })),
    days: days.map((d) => dayView(d, now, zone)),
    may: [
      ...h.codes.filter((code) => !blocked(f, h, code, now)),
      ...(works(seat, person) ? ["people", "finding", ...(late === "WITH_REASONS" && !f.lateReason ? ["late"] : [])] : []),
      ...(h.codes.length > 0 ? ["strike"] : []),
      ...(headAnswersAbout(f, seat) ? ["about"] : []),
    ],
    warnings,
    // Whoever opens a ragging case may enter its decision, and with it who of the committee was there.
    ...(committee || f.kind === "RAGGING" ? { members: members.items } : {}),
    ...(reads ? { reads: reads.slice(0, READS_SHOWN).map((r) => ({ by: by(r.readerUserId) ?? "", seat: r.seat, what: r.what, at: r.at.toISOString() })), readsMore: reads.length > READS_SHOWN } : {}),
  };
}
const READS_SHOWN = 200;

/** What the office is shown where it may only enter that the police and the two offices were told (access.ts, POLICE_ALONE): those steps and the police's day, and not a word, a name or a paper of the rest. */
async function policeAlone(person: CasePerson, seat: CaseSeat, f: Facts, h: Hands, now: Date): Promise<CaseDetail> {
  const steps = f.steps.filter((s) => (POLICE_ALONE as readonly string[]).includes(s.code)).map((s) => ({ ...s, withheld: withheldFrom(seat, person.userId, { ...s, part: null }) }));
  const names = new Map((await db.user.findMany({ where: { id: { in: [...new Set(steps.flatMap((s) => [s.byUserId, s.struckByUserId]).filter((x): x is string => !!x))] } }, select: { id: true, name: true, preferredName: true } })).map((u) => [u.id, nameOf(u)]));
  const by = (userId: string | null) => (userId && names.get(userId)) || null;
  return {
    ...rowOf(f, now, seat),
    policeAlone: true,
    seat: seat.seat, receivedAt: f.receivedAt.toISOString(), receivedHow: "", incidentOn: null, lateReason: "", charge: "", text: "", attachmentFileId: null, finding: null, hold: null, people: [], orders: [],
    steps: steps.map((s) => ({ id: s.id, code: s.code, at: s.at.toISOString(), partyId: null, note: s.withheld ? "" : s.note, fileId: s.withheld ? null : s.fileId, sat: [], by: by(s.byUserId), struck: s.struckAt && { at: s.struckAt.toISOString(), by: by(s.struckByUserId), reason: s.withheld ? "" : (s.struckReason ?? "") }, ...(s.withheld ? { withheld: true } : {}) })),
    days: daysFor(f, seat).map((d) => dayView(d, now, f.school.timezone)),
    may: [...h.codes.filter((code) => !blocked(f, h, code, now)), "strike"],
    warnings: [],
  };
}

/** Within three months of the incident nothing is asked; the internal committee's reasons to six; after that its time is past, and the case says so. */
const lateness = (f: Facts) => (f.kind === "HARASSMENT" && f.incidentOn ? complaintTiming(f.incidentOn, dayIn(f, f.receivedAt)) : "IN_TIME");

/** The committee's seats that have not ended, those of an account once confirmed and those entered by name, with whoever waits to be let in; and whether a presiding member is free to act. */
async function membersFor(f: Facts, now: Date) {
  const committee = CASE_COMMITTEE[f.kind as Kind];
  if (!committee) return { sitting: 0, presiding: false, items: [] };
  const [rows, sitting, waiting] = [await db.committeeMember.findMany({ where: { schoolId: f.schoolId, committee: { kind: committee }, AND: [{ OR: [{ confirmedAt: { not: null } }, { membershipId: null }] }, { OR: [{ leftAt: null }, { leftAt: { gt: f.receivedAt } }] }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], ...SEAT }), await sittingMembers(f.schoolId, committee, now), await waitingMembers(f.schoolId, f.id, now)];
  let presiding = false;
  for (const m of sitting) if ((await caseAccess(memberPerson(f.schoolId, m), f.id, now))?.presiding) presiding = true;
  return { sitting: sitting.length, presiding, items: rows.map((r) => ({ id: r.id, name: r.name, seat: r.seat, waits: waiting.has(r.id), ...(r.member ? {} : { byName: true }) })) };
}

/* ------------------------------------------------------- who is told */

/** Everybody who may open the case now, or be shown its request for interim relief. `words`: without the office that may only enter that the police were told, as it reads nothing of the complaint. */
export async function readersOf(schoolId: string, kind: Kind, caseId: string, now: Date, words = false): Promise<Set<string>> {
  const committee = CASE_COMMITTEE[kind];
  const members = committee ? (await sittingMembers(schoolId, committee, now)).map((m) => memberPerson(schoolId, m)) : [];
  const out = new Set<string>();
  for (const p of [...members, ...(await officeOf(schoolId))]) {
    const seat = out.has(p.userId) ? null : ((await caseAccess(p, caseId, now)) ?? (await reliefAccess(p, caseId, now)));
    if (seat && !(words && seat.policeAlone)) out.add(p.userId);
  }
  return out;
}
/** Told at once: whoever may see the case now and could not before, less whoever did it. The notice says neither the kind, nor the day, nor a name, as it passes through outside services. */
export async function tellNewReaders(of: { schoolId: string; kind: Kind; caseId: string }, before: ReadonlySet<string>, byUserId: string, now: Date): Promise<void> {
  for (const userId of await readersOf(of.schoolId, of.kind, of.caseId, now)) {
    if (!before.has(userId) && userId !== byUserId) await needsYou(userId, of);
  }
}

/**
 * Of a matter of discipline: the student once the notice stands, as before it they are shown nothing; whoever decides,
 * which is another of the office only while no principal is free to; the office; or both, each person once. As quiet as
 * the notice above.
 */
export async function tellOfDiscipline(of: { schoolId: string; caseId: string }, whom: "STUDENT" | "HEAD" | "OFFICE" | "BOTH", byUserId: string, now: Date): Promise<void> {
  if (whom === "STUDENT") {
    const f = await forCaseDesk(() => factsIn(db, of.schoolId, of.caseId));
    if (!f || standing(f, "SHOW_CAUSE").length === 0) return;
    for (const userId of new Set(f.parties.flatMap((p) => (p.part === "COMPLAINED_OF" && p.member && p.member.status === "ACTIVE" && !p.member.leftAt ? [p.member.userId] : []))))
      await notify({ userId, schoolId: of.schoolId, kind: "SYSTEM", titleKey: "discipline.notifyStudentTitle", bodyKey: "discipline.notifyBody", url: "/student/conduct", urgent: true });
    return;
  }
  const free: CasePerson[] = [];
  for (const p of await officeOf(of.schoolId)) if (await caseAccess(p, of.caseId, now)) free.push(p);
  const heads = free.filter((p) => p.role === "PRINCIPAL");
  const told = whom === "BOTH" ? free : whom === "HEAD" && heads.length > 0 ? heads : free.filter((p) => p.role !== "PRINCIPAL");
  for (const userId of new Set(told.map((p) => p.userId))) if (userId !== byUserId) await needsYou(userId, { schoolId: of.schoolId, kind: "DISCIPLINE" });
}

/** Where each reads their own case (party.ts). */
const ownCasePage = (role: string) => (role === "STUDENT" ? "/student/voice" : role === "ALUMNUS" ? "/alumni/survey" : "/staff/voice");
/**
 * Whoever the copy of a complaint went to: from now on their own page shows them the case. In the words of a letter from the
 * college, as the notice passes through outside services: neither that there is a complaint, nor its kind, nor a name.
 */
async function tellOfCopy(schoolId: string, to: Facts["parties"][number] | undefined, byUserId: string): Promise<void> {
  const m = to?.member;
  if (!m || m.status !== "ACTIVE" || m.leftAt || m.userId === byUserId) return;
  await notify({ userId: m.userId, schoolId, kind: "SYSTEM", titleKey: "discipline.notifyStudentTitle", bodyKey: "discipline.notifyBody", url: ownCasePage(m.role), urgent: true });
}

type Proposal = { proposedByUserId: string | null; actionCode: string };
/**
 * For whom a proposal waits: those who decide it, and never whoever made it. In harassment the head, and where no head may,
 * the rest of the committee, who enter what the governing body decided; a punishment waits for nobody before the report,
 * which is when the head is told of the case. In ragging whoever may open the case, as the committee decides.
 */
async function decidersOf(f: Facts, o: Proposal, now: Date): Promise<Set<string>> {
  const out = new Set<string>();
  if (!o.proposedByUserId) return out;
  if (f.kind === "HARASSMENT") {
    for (const p of await officeOf(f.schoolId)) if ((await caseAccess(p, f.id, now))?.head || (isRelief(o.actionCode) && (await reliefAccess(p, f.id, now)))) out.add(p.userId);
    out.delete(o.proposedByUserId);
    if (out.size > 0 || (!isRelief(o.actionCode) && standing(f, "REPORT", "REPORT_SENT").length === 0)) return out;
  }
  const members = (await sittingMembers(f.schoolId, CASE_COMMITTEE[f.kind as Kind]!, now)).map((m) => memberPerson(f.schoolId, m));
  for (const p of [...members, ...(await officeOf(f.schoolId))]) {
    const seat = p.userId === o.proposedByUserId || out.has(p.userId) ? null : await caseAccess(p, f.id, now);
    if (seat && !seat.policeAlone) out.add(p.userId);
  }
  return out;
}
/** Told once that a case needs them, in the same words as every notice of a case: those for whom this new proposal waits, less whoever had one waiting already (`stood`). Discipline is told by the function above. */
export async function tellDeciders(of: { schoolId: string; caseId: string }, made: Proposal, stood: readonly Proposal[], now: Date): Promise<void> {
  const f = await forCaseDesk(() => factsIn(db, of.schoolId, of.caseId));
  if (!f) return;
  const had = new Set<string>();
  for (const o of stood) for (const userId of await decidersOf(f, o, now)) had.add(userId);
  for (const userId of await decidersOf(f, made, now)) if (!had.has(userId)) await needsYou(userId, f);
}
const needsYou = (userId: string, of: { schoolId: string; kind: string }) =>
  notify({ userId, schoolId: of.schoolId, kind: "SYSTEM", titleKey: "caseWork.notifyTitle", ...(of.kind === "DISCIPLINE" ? { bodyKey: "discipline.notifyBody" as const, url: "/cases/discipline" } : { bodyKey: "caseWork.notifyBody" as const, url: "/cases" }), urgent: true });

/* ------------------------------------------------- a complaint on paper */

type PersonIn = { part: string; membershipId: string | null; typedName: string | null };
/** Only accounts of this college; a member steps aside by a step of their own and is put aside by nobody. */
async function assertPeopleHere(schoolId: string, people: readonly PersonIn[], field: string): Promise<void> {
  if (people.some((p) => p.part === "STEPPED_ASIDE")) throw refuse("caseWork.refuseNotYours", field);
  const ids = [...new Set(people.map((p) => p.membershipId).filter((x): x is string => !!x))];
  if (ids.length > 0 && (await db.membership.count({ where: { id: { in: ids }, schoolId, user: { isSuperuser: false } } })) !== ids.length) throw refuse("caseWork.refuseNotHere", field);
}
const typed = (people: readonly PersonIn[]): CaseWarning[] => (people.some((p) => !p.membershipId) ? ["TYPED_NAME"] : []);
const samePerson = (p: PersonIn, as: PersonIn) =>
  p.part === as.part && (as.membershipId ? p.membershipId === as.membershipId : (p.typedName ?? "").toLowerCase() === (as.typedName ?? "").toLowerCase());

/**
 * A complaint that came on paper, by the helpline, or from a parent, a teacher or the squad. It is a complaint like any
 * other (Grievance), so that every count holds it, and its case is open to the committee at once: whoever enters it has
 * read whom it is about. Sent twice by one person it is one complaint.
 */
export async function enterCase(ctx: ActiveContext, input: CaseEnter, now: Date = new Date()): Promise<CaseWritten> {
  const person = personHere(ctx);
  await assertCollege(person.schoolId);
  await assertModuleOn(person.schoolId, "IQAC");
  const post = await postOf(person);
  if (!post || !(await mayEnter(person, await committeeSeatsOf(person, now), post.head, now)).includes(input.kind)) throw new AccessError("access.wrongRoleForThisAction");
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: person.schoolId }, select: { timezone: true } });
  const receivedAt = new Date(input.receivedAt);
  const receivedOn = dateKeyInZone(receivedAt, timezone);
  if (receivedAt > now) throw refuse("caseWork.refuseFuture", "receivedAt");
  if (input.incidentOn && input.incidentOn > receivedOn) throw refuse("caseWork.refuseIncident", "incidentOn");
  await assertPeopleHere(person.schoolId, input.people, "people");
  const people = input.people.filter((p, i) => input.people.findIndex((o) => samePerson(o, p)) === i);

  const { made, fresh } = await atDesk(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`case-enter:${person.schoolId}`}))`;
    const twin = await tx.caseFile.findFirst({ where: { schoolId: person.schoolId, kind: input.kind, receivedAt, createdByUserId: person.userId, grievance: { is: { text: input.text } } }, select: { id: true, reference: true, parties: { select: { part: true, membershipId: true, typedName: true } } } });
    // Sent again with somebody new in it, an account in place of a typed name above all: said, or they would be shut out of nothing.
    if (twin && !people.every((p) => twin.parties.some((x) => samePerson(x, p)))) throw refuse("caseWork.refuseEntered", "people", 409);
    if (twin) return { made: twin, fresh: false };
    const complaint = await tx.grievance.create({
      data: {
        schoolId: person.schoolId, kind: input.kind, committeeKind: CASE_COMMITTEE[input.kind]!, text: input.text, filedAt: receivedAt, dueOn: addDaysToKey(receivedOn, grievanceInquiryDays(input.kind)!),
        // Whoever complained, where they have an account; never whoever typed it in.
        byMembershipId: people.find((p) => p.part === "COMPLAINANT" && p.membershipId)?.membershipId ?? null,
      },
      select: { id: true },
    });
    return {
      made: await newCase(tx, {
        schoolId: person.schoolId, kind: input.kind, grievanceId: complaint.id, receivedAt, receivedHow: input.receivedHow, incidentOn: input.incidentOn, lateReason: input.lateReason, aboutAnsweredAt: now, createdByUserId: person.userId,
        parties: { create: people.map((p) => ({ schoolId: person.schoolId, part: p.part, membershipId: p.membershipId, typedName: p.membershipId ? null : p.typedName, addedByUserId: person.userId })) },
      }),
      fresh: true,
    };
  });
  if (fresh) await tellNewReaders({ schoolId: person.schoolId, kind: input.kind, caseId: made.id }, new Set(), person.userId, now);
  const timing = input.kind === "HARASSMENT" && input.incidentOn ? complaintTiming(input.incidentOn, receivedOn) : "IN_TIME";
  return {
    ok: true, id: made.id, reference: made.reference,
    warnings: [...typed(people), ...(people.some((p) => p.part === "COMPLAINED_OF") ? [] : ["NOBODY_COMPLAINED_OF" as const]), ...(timing === "WITH_REASONS" && !input.lateReason ? ["LATE_REASON" as const] : timing === "AFTER" ? ["LATE_AFTER" as const] : [])],
  };
}

/** The internal committee's written reasons for a complaint that came after three months and within six. Written once, like a step. */
export async function writeLateReason(ctx: ActiveContext, caseId: string, reason: string, now: Date = new Date()): Promise<CaseWritten> {
  const { person, seat, f } = await seatOf(ctx, caseId, now);
  if (!inCommittee(seat) || lateness(f) !== "WITH_REASONS") throw refuse("caseWork.refuseNotYours", "reason");
  await atDesk(async (tx) => {
    const again = await held(tx, f, person);
    if (again.lateReason === reason) return;
    if (again.lateReason) throw refuse("caseWork.refuseAnswered", "reason", 409);
    await tx.caseFile.update({ where: { id: f.id }, data: { lateReason: reason } });
  });
  return { ok: true, id: f.id, warnings: [] };
}

/* ------------------------------------------------------------- people */

const FOUND = 20;
/** The college's accounts by name or student code, for whoever may enter a complaint, add a person or say whom one is about. */
export async function findPeople(ctx: ActiveContext, q: string, now: Date = new Date()): Promise<CasePeopleFound> {
  const person = personHere(ctx);
  await assertCollege(person.schoolId);
  const post = await postOf(person);
  if (!post || (!post.head && (await committeeSeatsOf(person, now)).length === 0)) throw noCase();
  return accountsByName(person.schoolId, q);
}
/** Asked by findPeople, and by the office for a matter of discipline (`role`: students alone); who may ask is theirs to say. */
export async function accountsByName(schoolId: string, q: string, role?: "STUDENT"): Promise<CasePeopleFound> {
  // LIKE's own wildcards typed in the box are letters, not patterns.
  const like = { contains: q.replace(/[\\%_]/g, (c) => `\\${c}`), mode: "insensitive" as const };
  const rows = await db.membership.findMany({
    where: { schoolId, status: { in: ["ACTIVE", "SUSPENDED"] }, leftAt: null, role: role ?? { not: "PARENT" }, user: { isSuperuser: false }, OR: [{ user: { name: like } }, { user: { preferredName: like } }, { studentCode: { startsWith: like.contains, mode: "insensitive" } }] },
    orderBy: [{ user: { name: "asc" } }, { id: "asc" }], take: FOUND + 1,
    select: { id: true, role: true, studentCode: true, user: { select: { name: true, preferredName: true } }, staffRecord: { select: { designation: true } } },
  });
  const t = await getT();
  return { items: rows.slice(0, FOUND).map((m) => ({ membershipId: m.id, name: nameOf(m.user), role: m.role, detail: m.studentCode ?? designationText(t, m.staffRecord?.designation) })), more: rows.length > FOUND };
}

const addParty = (tx: Tx, f: Facts, p: PersonIn, byUserId: string) =>
  tx.caseParty.create({ data: { schoolId: f.schoolId, caseId: f.id, part: p.part, membershipId: p.membershipId, typedName: p.membershipId ? null : p.typedName, addedByUserId: byUserId }, select: { id: true } });

/**
 * The account of somebody whose name was typed takes the place of the name: one row of the case, with every step and order
 * that rests on it, so that nobody stands in it twice. The typed name is kept on the row, for the papers to leave out, and a
 * note says whose it was. Where the account stands in that part already, the two rows become one.
 */
async function giveAccount(tx: Tx, f: Facts, typedPartyId: string, input: PersonIn, byUserId: string, now: Date): Promise<string> {
  const row = f.parties.find((p) => p.id === typedPartyId && p.part === input.part && p.typedName);
  const there = f.parties.find((p) => samePerson(p, input));
  // Pressed twice, it is done already.
  if (there && (!row || there.id === row.id)) return there.id;
  if (!row || row.membershipId || !input.membershipId) throw refuse("caseWork.refuseWhichTyped", "typedPartyId");
  const { user } = await tx.membership.findUniqueOrThrow({ where: { id: input.membershipId }, select: { user: { select: { name: true, preferredName: true } } } });
  if (there) {
    const of = { caseId: f.id, partyId: row.id };
    await tx.caseStep.updateMany({ where: of, data: { partyId: there.id } });
    await tx.caseOrder.updateMany({ where: of, data: { partyId: there.id } });
    // What whoever complained wrote themselves stays theirs (no `addedByUserId`): a name they typed is taken off by nobody, and a person they ticked is never taken back to a typed name. Of their own row the typed name is kept for the papers to leave out.
    if (there.addedByUserId) await tx.caseParty.update({ where: { id: there.id }, data: { typedName: row.typedName, addedByUserId: row.addedByUserId } });
    else if (there.part === "COMPLAINANT") await tx.caseParty.update({ where: { id: there.id }, data: { typedName: row.typedName } });
    await tx.caseParty.delete({ where: { id: row.id } });
  } else await tx.caseParty.update({ where: { id: row.id }, data: { membershipId: input.membershipId } });
  if (input.part === "COMPLAINANT" && f.grievance) await tx.grievance.updateMany({ where: { id: f.grievance.id, schoolId: f.schoolId, byMembershipId: null }, data: { byMembershipId: input.membershipId } });
  const id = there?.id ?? row.id;
  // Who the witnesses are is the committee's alone, and a step about one is read by nobody else.
  await writeStep(tx, { schoolId: f.schoolId, caseId: f.id }, { code: "NOTE", at: now, partyId: input.part === "WITNESS" ? id : null, note: (await getT())("caseWork.typedIs", { typed: row.typedName!, name: nameOf(user) }), byUserId });
  return id;
}

/** One more person in the case, or the account of one whose name stands in it typed (`typedPartyId`). A member of the committee who is named, in whatever part, is shut out from that moment. */
export async function addPerson(ctx: ActiveContext, caseId: string, input: PersonIn & { typedPartyId?: string | null }, now: Date = new Date()): Promise<CaseWritten> {
  const { person, seat, f } = await seatOf(ctx, caseId, now);
  // One student to a matter of discipline: another has a matter of their own.
  if (!works(seat, person) || (f.kind === "DISCIPLINE" && input.part !== "WITNESS" && input.part !== "AFFECTED")) throw refuse("caseWork.refuseNotYours", "part");
  await assertPeopleHere(person.schoolId, [input], input.membershipId ? "membershipId" : "part");
  const before = await readersOf(f.schoolId, f.kind as Kind, f.id, now);
  const { id, reads } = await atDesk(async (tx) => {
    const again = await held(tx, f, person);
    // A name typed again once an account has taken it is a second person of that name.
    const had = again.parties.find((p) => samePerson(p, input) && (input.membershipId || !p.membershipId))?.id;
    if (!input.typedPartyId) return { id: had ?? (await addParty(tx, again, input, person.userId)).id, reads: null };
    const done = await giveAccount(tx, again, input.typedPartyId, input, person.userId, now);
    const after = (await factsIn(tx, f.schoolId, f.id))!;
    // The copy had gone to the typed name: from now on the account's own page shows them the case.
    const sees = (x: Facts, partyId: string | undefined) => !!partyId && standing(x, "COPY_SENT").some((s) => s.partyId === partyId);
    return { id: done, reads: f.kind !== "DISCIPLINE" && sees(after, done) && !sees(again, had) ? after.parties.find((p) => p.id === done)! : null };
  });
  await tellNewReaders({ schoolId: f.schoolId, kind: f.kind as Kind, caseId: f.id }, before, person.userId, now);
  if (reads) await tellOfCopy(f.schoolId, reads, person.userId);
  return { ok: true, id, warnings: typed([input]) };
}

/** An account that took a typed name's place, and not the row of whoever complained in the app. Taken off, the name is typed again, as the account was the wrong one: what rests on the row stays with it, and the account itself has written nothing. */
const hasBoth = (p: Facts["parties"][number]) => !!p.membershipId && !!p.typedName && !(p.part === "COMPLAINANT" && !p.addedByUserId);
/**
 * Whether somebody entered by mistake may be taken off the case: whom the committee or the office typed in itself, while no
 * step, order or finding rests on them. Whoever complained in the app and whom they named stay (`addedByUserId` is empty), as
 * that is their word; so do a member who stepped aside and the one student a matter of discipline is about.
 */
const mayGo = (f: Facts, p: Facts["parties"][number]): boolean =>
  hasBoth(p) ? !f.findingCode && !f.closedAt && !f.steps.some((s) => s.partyId === p.id && OWN_WORD.includes(s.code) && s.byUserId === p.member?.userId) : mayGoWhole(f, p);
const mayGoWhole = (f: Facts, p: Facts["parties"][number]): boolean =>
  !!p.addedByUserId && p.part !== "STEPPED_ASIDE" && !(f.kind === "DISCIPLINE" && p.part === "COMPLAINED_OF") && !f.findingCode && !f.closedAt && ![...f.steps, ...f.orders].some((x) => x.partyId === p.id);
/** Taken off, with the reason: a note of the case keeps their name and why, as their own row goes. The case is closed to them no more, so whoever may open it again is told. */
export async function removePerson(ctx: ActiveContext, caseId: string, partyId: string, reason: string, now: Date = new Date()): Promise<CaseWritten> {
  const { person, seat, f } = await seatOf(ctx, caseId, now);
  if (!works(seat, person)) throw refuse("caseWork.refuseNotYours");
  if (!f.parties.some((p) => p.id === partyId)) throw noCase();
  const of = { schoolId: f.schoolId, kind: f.kind as Kind, caseId: f.id };
  const before = await readersOf(of.schoolId, of.kind, of.caseId, now);
  await atDesk(async (tx) => {
    const again = await held(tx, f, person);
    const p = again.parties.find((x) => x.id === partyId);
    // Pressed twice, they are off it already.
    if (!p) return;
    if (!mayGo(again, p)) throw refuse("caseWork.refuseStays", undefined, 409);
    await writeStep(tx, of, { code: "NOTE", at: now, note: `${p.member ? nameOf(p.member.user) : p.typedName}: ${reason}`, byUserId: person.userId });
    // A complaint on paper is the complaint of the account it was entered under.
    if (p.part === "COMPLAINANT" && p.membershipId && again.grievance)
      await tx.grievance.updateMany({ where: { id: again.grievance.id, schoolId: of.schoolId, byMembershipId: p.membershipId }, data: { byMembershipId: again.parties.find((x) => x.id !== p.id && x.part === "COMPLAINANT" && x.membershipId)?.membershipId ?? null } });
    if (hasBoth(p)) await tx.caseParty.update({ where: { id: p.id }, data: { membershipId: null } });
    else await tx.caseParty.delete({ where: { id: p.id } });
  });
  await tellNewReaders(of, before, person.userId, now);
  return { ok: true, id: f.id, warnings: [] };
}

/** Whoever complained before there was a case desk says themselves whom it is about; the head answers from the words only where they have left, or have no account here. */
const headAnswersAbout = (f: Facts, seat: CaseSeat): boolean => {
  if (f.kind === "DISCIPLINE" || !seat.head || f.aboutAnsweredAt || f.findingCode) return false;
  const complainants = [f.grievance?.by, ...f.parties.filter((p) => p.part === "COMPLAINANT").map((p) => p.member)].filter((m) => !!m);
  return complainants.every((m) => m.status !== "ACTIVE" || m.leftAt !== null);
};
/** The head's answer to "whom is it about", which opens the case to the committee, less whoever is named. Given once. */
export async function answerAbout(ctx: ActiveContext, caseId: string, input: CaseAbout, now: Date = new Date()): Promise<CaseWritten> {
  const { person, seat, f } = await seatOf(ctx, caseId, now);
  if (!seat.head) throw refuse("caseWork.refuseNotYours");
  if (f.aboutAnsweredAt || f.findingCode) throw refuse("caseWork.refuseAnswered", undefined, 409);
  if (!headAnswersAbout(f, seat)) throw refuse("caseWork.refuseStudentAnswers", undefined, 409);
  const people: PersonIn[] = [...input.membershipIds.map((membershipId) => ({ part: "COMPLAINED_OF", membershipId, typedName: null })), ...input.typedNames.map((typedName) => ({ part: "COMPLAINED_OF", membershipId: null, typedName }))];
  await assertPeopleHere(person.schoolId, people, "membershipIds");
  const before = await readersOf(f.schoolId, f.kind as Kind, f.id, now);
  await atDesk(async (tx) => {
    const again = await held(tx, f, person);
    if (!headAnswersAbout(again, seat)) throw refuse("caseWork.refuseAnswered", undefined, 409);
    for (const [i, p] of people.entries()) if (people.findIndex((o) => samePerson(o, p)) === i && !again.parties.some((x) => samePerson(x, p))) await addParty(tx, again, p, person.userId);
    await tx.caseFile.update({ where: { id: f.id }, data: { aboutAnsweredAt: now } });
  });
  await tellNewReaders({ schoolId: f.schoolId, kind: f.kind as Kind, caseId: f.id }, before, person.userId, now);
  return { ok: true, id: f.id, warnings: typed(people) };
}

/* --------------------------------------------------------------- steps */

/** The person a step is about: the one named, or the only one it can be. */
function partyFor(f: Facts, code: CaseStepCode, partyId: string | null): string | null {
  const parts = ABOUT[code];
  if (!parts) return partyId;
  const can = f.parties.filter((p) => (parts as readonly string[]).includes(p.part));
  if (can.length === 0) throw refuse("caseWork.refuseNobody", "partyId");
  if (partyId ? !can.some((p) => p.id === partyId) : can.length > 1) throw refuse("caseWork.refuseWhom", "partyId");
  return partyId ?? can[0]!.id;
}

/**
 * A dated step, entered once and never edited. Pressed twice it is one step. The paper is the caller's own fresh upload
 * and hangs on the step alone; it is taken in the same transaction, so a refusal leaves it unspent.
 */
export async function addStep(ctx: ActiveContext, caseId: string, input: CaseStepSave, now: Date = new Date()): Promise<CaseWritten> {
  const { person, seat, f } = await seatOf(ctx, caseId, now);
  const h = await handsOf(person, seat, f, now);
  if (!h.codes.includes(input.code)) throw refuse("caseWork.refuseNotYours", "code");
  if (input.code === "STEPPED_ASIDE") return stepAside(person, f, input.note, now);
  const at = new Date(input.at);
  if (at > now) throw refuse("caseWork.refuseFuture", "at");
  if (!MAY_COME_FIRST.includes(input.code) && dayIn(f, at) < dayIn(f, f.receivedAt)) throw refuse("caseWork.refuseBeforeReceived", "at");
  // The notice says what the student has done, in words or on its paper: they answer what they can read.
  const wordless = f.kind === "DISCIPLINE" && input.code === "SHOW_CAUSE" && !input.note && !input.fileId;
  if (wordless || (IN_WORDS.includes(input.code) && !input.note)) throw refuse("caseWork.refuseNoWords", "note");
  // It is what the person complained of reads in the place of the complaint.
  if (f.kind === "RAGGING" && input.code === "COPY_SENT" && !input.note) throw refuse("caseWork.refuseNotTold", "note");
  const memberIds = input.code === "HEARING" || input.code === "MEMBER_LET_IN" ? [...new Set(input.memberIds)] : [];
  if (input.code === "MEMBER_LET_IN" && memberIds.length === 0) throw refuse("caseWork.refuseSat", "memberIds");

  const of = { schoolId: f.schoolId, kind: f.kind as Kind, caseId: f.id };
  const waiting = input.code === "HEARING" ? await waitingMembers(f.schoolId, f.id, now) : new Set<string>();
  const before = WIDENS.includes(input.code) ? await readersOf(of.schoolId, of.kind, of.caseId, now) : null;
  const done = await atDesk(async (tx) => {
    const again = await held(tx, f, person);
    const partyId = partyFor(again, input.code, input.partyId);
    const seats = await seatsById(tx, again, memberIds);
    // A hearing of discipline has no committee to name; who was there stands in its words.
    const sits = input.code === "HEARING" && again.kind !== "DISCIPLINE";
    const warnings = sits ? hearingWarnings(again, [...seats.values()]) : [];
    const same = standing(again, input.code).find((s) => s.at.getTime() === at.getTime() && s.partyId === partyId && s.note === input.note && s.fileId === input.fileId && s.byUserId === person.userId && [...satAt(s)].sort().join() === [...memberIds].sort().join());
    if (same) return { id: same.id, warnings, fresh: false, about: undefined };
    const why = blocked(again, h, input.code, at);
    if (why) throw refuse(why, "code", 409);
    // The copy is received by the very person it was sent to.
    if (input.code === "COPY_RECEIVED" && !standing(again, "COPY_SENT").some((s) => s.at <= at && (s.partyId === partyId || s.partyId === null))) throw refuse("caseWork.refuseCopyFirst", "code", 409);
    if (sits && (memberIds.length === 0 || memberIds.some((id) => !seats.has(id) || !couldSit(again, seats.get(id)!, at)))) throw refuse("caseWork.refuseSat", "memberIds");
    if (memberIds.some((id) => waiting.has(id))) throw refuse("caseWork.refuseWaits", "memberIds");
    const fileId = input.fileId && (await takeOwnUpload(person, input.fileId, null, tx));
    const made = await writeStep(tx, of, { code: input.code, at, partyId, note: input.note, fileId, memberIds, byUserId: person.userId });
    return { id: made.id, warnings, fresh: true, about: again.parties.find((p) => p.id === partyId) };
  });
  if (before) await tellNewReaders(of, before, person.userId, now);
  // A witness called to the hearing is no news for the student.
  const theirs = !input.partyId || f.parties.some((p) => p.id === input.partyId && p.part === "COMPLAINED_OF");
  if (done.fresh && theirs && f.kind === "DISCIPLINE" && (input.code === "SHOW_CAUSE" || input.code === "HEARING_NOTICE")) await tellOfDiscipline(of, "STUDENT", person.userId, now);
  if (done.fresh && f.kind !== "DISCIPLINE" && input.code === "COPY_SENT") await tellOfCopy(f.schoolId, done.about, person.userId);
  return { ok: true, id: done.id, warnings: done.warnings };
}

/** "I am too close to this case": a member's own word, at this minute, after which they are one of the case's people and open it no more. It is not taken back. */
async function stepAside(person: CasePerson, f: Facts, note: string, now: Date): Promise<CaseWritten> {
  const of = { schoolId: f.schoolId, kind: f.kind as Kind, caseId: f.id };
  const before = await readersOf(of.schoolId, of.kind, of.caseId, now);
  const id = await atDesk(async (tx) => {
    const again = await heldFor(tx, f);
    const mine = again.parties.find((p) => p.part === "STEPPED_ASIDE" && p.member?.userId === person.userId);
    if (mine) return standing(again, "STEPPED_ASIDE").find((s) => s.partyId === mine.id)?.id ?? mine.id;
    const party = await addParty(tx, again, { part: "STEPPED_ASIDE", membershipId: person.membershipId, typedName: null }, person.userId);
    return (await writeStep(tx, of, { code: "STEPPED_ASIDE", at: now, partyId: party.id, note, byUserId: person.userId })).id;
  });
  await tellNewReaders(of, before, person.userId, now);
  return { ok: true, id, warnings: [] };
}

/** A wrong step struck out with its reason, by somebody who could have entered it; it stays to be read and counts for nothing. An appeal typed on the wrong case is struck here too; a step that stands with an order or a hold is not, nor a party's own word, nor one whose words are kept from the caller. */
export async function strikeOut(ctx: ActiveContext, caseId: string, stepId: string, reason: string, now: Date = new Date()): Promise<CaseWritten> {
  const { person, seat, f } = await seatOf(ctx, caseId, now);
  const step = f.steps.find((s) => s.id === stepId);
  if (!step) throw noCase();
  const h = await handsOf(person, seat, f, now);
  const mine = h.codes.length > 0 && !seat.policeAlone && step.code === "APPEAL" ? true : (h.codes as string[]).includes(step.code) && step.code !== "STEPPED_ASIDE" && (step.code !== "MEMBER_LET_IN" || seat.presiding);
  const party = f.parties.find((p) => p.id === step.partyId);
  const theirWord = OWN_WORD.includes(step.code) && step.byUserId !== null && party?.member?.userId === step.byUserId;
  // An appeal typed on the wrong case is struck out; one whose result is entered stands with it.
  const answered = step.code === "APPEAL" && standing(f, "APPEAL_RESULT").some((r) => r.partyId === step.partyId && r.at >= step.at);
  if (!mine || theirWord || answered || (f.kind !== "DISCIPLINE" && withheldFrom(seat, person.userId, { ...step, part: party?.part ?? null }))) throw refuse("caseWork.refuseStrike", undefined, 409);
  await atDesk(async (tx) => {
    const again = await held(tx, f, person);
    if (await findingRestsOn(tx, again, stepId, todayKey(again.school.timezone, now))) throw refuse("caseWork.refuseStrikeFinding", undefined, 409);
    await strikeStep(tx, { schoolId: f.schoolId, caseId: f.id, stepId }, { userId: person.userId, reason });
  });
  return { ok: true, id: stepId, warnings: [] };
}

/* ------------------------------------------------------------- finding */

const HARASSMENT_FINDINGS: readonly CaseFinding[] = ["PROVED", "NOT_PROVED", "FALSE_OR_MALICIOUS", "SETTLED", "ENDED_THREE_HEARINGS"];
const RAGGING_FINDINGS: readonly CaseFinding[] = ["PROVED", "NOT_PROVED", "NO_SUBSTANCE"];
/** In discipline NO_SUBSTANCE ends a matter that was opened by mistake, of which the student may have been told nothing. */
const FINDINGS: Record<Kind, readonly CaseFinding[]> = { HARASSMENT: HARASSMENT_FINDINGS, RAGGING: RAGGING_FINDINGS, DISCIPLINE: RAGGING_FINDINGS };
const NOTICE_DAYS = 15;

/** Given to the two sides, or ordered upon: another finding, or none, would contradict a paper that is out. */
const findingIsOut = (f: Facts): boolean => standing(f, "FINDINGS_SERVED", "ORDER").length > 0 || f.orders.some((o) => o.state === "APPROVED" && !isRelief(o.actionCode));
function findingBlocked(f: Facts, finding: CaseFinding, counted: readonly Step[], today: string): TranslationKey | null {
  if (!FINDINGS[f.kind as Kind].includes(finding)) return "caseWork.refuseFindingKind";
  const ended = standing(f, "INQUIRY_ENDED");
  // Discipline has no inquiry with an end of its own; but nobody is judged who was not told and could not answer.
  if (finding === "PROVED" || finding === "NOT_PROVED") {
    if (f.kind === "DISCIPLINE" && standing(f, "SHOW_CAUSE").length === 0) return "discipline.refuseNoticeFirst";
    if (f.kind !== "DISCIPLINE" && ended.length === 0) return "caseWork.refuseInquiryFirst";
  }
  if (finding === "SETTLED" && standing(f, "CONCILIATION_SETTLED").length === 0) return "caseWork.refuseNotSettled";
  // Not proving a complaint is not finding it false (reg. 11): a second inquiry, begun after the first had ended, and ended itself.
  if (finding === "FALSE_OR_MALICIOUS" && !standing(f, "INQUIRY_BEGUN").some((b) => ended.some((e) => e.at <= b.at) && ended.some((e) => e.at > b.at))) return "caseWork.refuseFalseFirst";
  // Three hearings that counted, then a notice in writing to one of the two sides, and fifteen days after it (r. 7(5)).
  if (finding === "ENDED_THREE_HEARINGS") {
    const third = counted[2];
    const sides = new Set(f.parties.filter((p) => p.part === "COMPLAINANT" || p.part === "COMPLAINED_OF").map((p) => p.id));
    if (!third || !standing(f, "HEARING_NOTICE").some((n) => n.at >= third.at && n.partyId && sides.has(n.partyId) && addDaysToKey(dayIn(f, n.at), NOTICE_DAYS) <= today)) return "caseWork.refuseThreeHearings";
  }
  // An inquiry of its own into a false complaint comes after that, and may.
  if (f.findingCode && finding !== "FALSE_OR_MALICIOUS" && findingIsOut(f)) return "caseWork.refuseFindingServed";
  return null;
}
/** Whether the finding stands on this step: it could be entered with the step and not without it. Struck out alone, the case would read as decided by an inquiry that never ended. */
async function findingRestsOn(tx: Tx, f: Facts, stepId: string, today: string): Promise<boolean> {
  const finding = f.findingCode as CaseFinding | null;
  if (!finding) return false;
  const stands = async (steps: Facts["steps"]) => {
    const as = { ...f, findingCode: null, steps };
    return findingBlocked(as, finding, await hearingsThatCount(tx, as), today) === null;
  };
  return (await stands(f.steps)) && !(await stands(f.steps.filter((s) => s.id !== stepId)));
}

/**
 * The committee's finding: the one place that writes it. The case holds the finding that stands; each one entered leaves
 * a note among the steps, in the words of whoever wrote it, so that a finding that was changed can still be read. One
 * entered by mistake is taken back (null) with the reason, or the complaint would read as settled for good.
 */
export async function enterFinding(ctx: ActiveContext, caseId: string, input: { finding: CaseFinding | null; note: string }, now: Date = new Date()): Promise<CaseWritten> {
  const { person, seat, f } = await seatOf(ctx, caseId, now);
  if (!works(seat, person)) throw refuse("caseWork.refuseNotYours", "finding");
  const t = await getT();
  const line = input.finding === null ? t("caseWork.findingTakenBack") : t("caseWork.findingNote", { finding: t(`caseWork.finding.${input.finding}` as TranslationKey) });
  const note = input.note ? `${line}\n${input.note}` : line;
  const warnings = await atDesk(async (tx) => {
    const again = await held(tx, f, person);
    const counted = await hearingsThatCount(tx, again);
    const said: CaseWarning[] = again.kind !== "RAGGING" && counted.length === 0 && (input.finding === "PROVED" || input.finding === "NOT_PROVED") ? ["NO_HEARING"] : [];
    if (again.findingCode === input.finding && (!input.note || standing(again, "NOTE").some((s) => s.note === note))) return said;
    if (input.finding === null && !again.findingCode) return said;
    const why = input.finding !== null ? findingBlocked(again, input.finding, counted, todayKey(again.school.timezone, now)) : findingIsOut(again) ? "caseWork.refuseFindingServed" : null;
    if (why) throw refuse(why, "finding", 409);
    await tx.caseFile.update({ where: { id: f.id }, data: { findingCode: input.finding } });
    const of = { schoolId: f.schoolId, caseId: f.id };
    await writeStep(tx, of, { code: "NOTE", at: now, note, byUserId: person.userId });
    await settleComplaint(tx, of);
    return said;
  });
  // A finding that asks for no order is the answer itself.
  if (f.kind === "DISCIPLINE" && f.findingCode !== input.finding && (input.finding === "NOT_PROVED" || input.finding === "NO_SUBSTANCE")) await tellOfDiscipline({ schoolId: f.schoolId, caseId: f.id }, "STUDENT", person.userId, now);
  return { ok: true, id: f.id, warnings };
}
