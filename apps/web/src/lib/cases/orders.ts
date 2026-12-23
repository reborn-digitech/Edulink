import "server-only";
import {
  ACTIONS_WITH_PERIOD, appealsRunning, caseActionsFor, caseDays, CASE_ACTIONS, grievanceAppealTo, isRelief, RELIEF_ACTIONS,
  type CaseAppeal, type CaseAppealResult, type CaseAuthority, type CaseHoldSave, type CaseKind, type CaseOrderDecide, type CaseOrderPropose, type CaseOrders,
} from "@edulink/contracts";
import { dateKeyInZone, isoToDisplayDate, zonedStartOfDay } from "../dates";
import { db } from "../db";
import { takeOwnUpload } from "../fresh-file";
import { RuleRefusal } from "../rule-refusal";
import type { ActiveContext } from "../session";
import { AccessError } from "../tenancy";
import { forCaseDesk } from "../tenant-context";
import { caseAccess, casePersonOf, namedIn, nameStandsIn, openCase, openRelief, reliefAccess, waitingMembers, type CasePerson, type CaseSeat } from "./access";
import { aboutEmployee, lastAppealDay, partyKind, setAsideOnAppeal } from "./closing";
import { SAY_WHAT } from "./paper-list";
import { holdsOn } from "./purge";
import { settleComplaint, strikeStep, writeStep } from "./state";
import { tellDeciders, tellOfDiscipline } from "./work";

/**
 * WHAT IS ORDERED IN A CASE (24 Dec 2026): interim relief, punishments, appeals, and the hold that keeps a case. Two people
 * always, and not one under two posts: whoever proposes does not decide. The actions are the rule's own lists. An order
 * says what was ordered and changes no result, room, scholarship or attendance: each desk acts with its own approval. The
 * head's suspension of a student for ragging is a step (SUSPENSION) and no order: a duty of the head's own, not a
 * punishment, so it waits for nobody.
 *
 * Nothing here is logged, and the head's approvals page does not know of these. Whoever a proposal waits for is told that a
 * case needs them (work.ts `tellDeciders`, and in discipline `tellOfDiscipline`), and the list of cases says that it waits.
 */
type Tx = typeof db;
type Of = { schoolId: string; caseId: string };

const noCase = () => new AccessError("access.entryNotFound", "NOT_FOUND");
const state = (key: RuleRefusal["key"], vars?: Record<string, string>, field?: string) => new RuleRefusal(key, 409, vars, field);
const sent = (key: RuleRefusal["key"], field: string, vars?: Record<string, string>) => new RuleRefusal(key, 422, vars, field);

/** The person of a session, for the doors: nobody of this college, and the operator, meet a case that does not exist. */
export function caseDoor(ctx: ActiveContext): CasePerson {
  const person = casePersonOf(ctx);
  if (!person) throw noCase();
  return person;
}

const load = (tx: Pick<Tx, "caseFile">, of: Of) =>
  tx.caseFile.findFirst({
    where: { id: of.caseId, schoolId: of.schoolId },
    select: {
      id: true, kind: true, reference: true, receivedAt: true, findingCode: true, holdCode: true, closedAt: true,
      school: { select: { timezone: true } },
      grievance: { select: { by: { select: { userId: true } } } },
      parties: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, part: true, typedName: true, member: { select: { userId: true, role: true, user: { select: { name: true, preferredName: true } } } } } },
      steps: { where: { struckAt: null }, orderBy: [{ at: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { code: true, at: true, partyId: true, note: true, membersJson: true, createdAt: true } },
      orders: { orderBy: [{ proposedAt: "asc" }, { id: "asc" }] },
    },
  });
type File = NonNullable<Awaited<ReturnType<typeof load>>>;
type Party = File["parties"][number];
type Order = File["orders"][number];
const kindOf = (f: { kind: string }) => f.kind as CaseKind;
const dayIn = (f: File, at: Date) => dateKeyInZone(at, f.school.timezone);
/** A penalty: any action but interim relief, which ends nothing. */
const isPenalty = (o: { actionCode: string }) => !isRelief(o.actionCode);

/** One case, held from its first read to its last write (settleComplaint takes it), with the complaint's state settled at the end. */
async function onCase<T>(tx: Tx, of: Of, work: (f: File) => Promise<T>, desk: Pick<CasePerson, "userId"> | null = null): Promise<T> {
  await settleComplaint(tx, of);
  const f = await load(tx, of);
  // Whoever writes from a seat and was named in the case while they waited for it writes no more, as in work.ts `held`; a side of the case writes its own appeal.
  if (!f || (desk && namedIn(f).has(desk.userId))) throw noCase();
  const done = await work(f);
  await settleComplaint(tx, of);
  return done;
}
const atDesk = <T,>(of: Of, person: CasePerson, work: (tx: Tx, f: File) => Promise<T>): Promise<T> => forCaseDesk(() => db.$tenantTransaction((tx) => onCase(tx as Tx, of, (f) => work(tx as Tx, f), person)));

/** A day somebody typed: not ahead, and not before the case began. */
function dayOf(f: File, at: string | undefined, now: Date): Date {
  if (!at) return now;
  const d = new Date(at);
  if (dayIn(f, d) > dayIn(f, now)) throw sent("caseOrders.refuseAhead", "at");
  if (dayIn(f, d) < dayIn(f, f.receivedAt)) throw sent("caseOrders.refuseBeforeCase", "at");
  return d;
}
const later = (a: Date, b: Date) => (a > b ? a : b);

/* ------------------------------------------------------- who may do what */

/** In harassment the committee recommends and the college decides; in discipline the office proposes and the principal decides. In ragging whoever may open the case proposes, the principal too. */
const mayPropose = (seat: CaseSeat, person: CasePerson) => (seat.kind === "RAGGING" ? true : seat.kind === "HARASSMENT" ? seat.seat !== "HEAD" : person.role !== "PRINCIPAL");
/** The committee and the head; in discipline the office, which stands in the committee's place. */
const mayHold = (seat: CaseSeat) => seat.kind === "DISCIPLINE" || seat.seat !== "OFFICE";

/**
 * In whose name this person may enter a decision. Ragging is the anti-ragging committee's to decide, whoever of it writes
 * it down. In harassment the head decides, and a second member enters what the governing body decided, as when the
 * principal is named. Discipline is the principal's; only while no principal is free may a second person of the office
 * enter the governing body's.
 */
async function authorities(person: CasePerson, seat: CaseSeat, now: Date): Promise<CaseAuthority[]> {
  if (seat.kind === "RAGGING") return ["ARC"];
  if (seat.head) return ["PRINCIPAL", "GOVERNING_BODY", "DISCIPLINARY_AUTHORITY"];
  if (seat.kind === "DISCIPLINE") {
    const heads = await db.membership.findMany({ where: { schoolId: person.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null }, select: { id: true, userId: true } });
    for (const h of heads) if (await caseAccess({ schoolId: person.schoolId, userId: h.userId, membershipId: h.id, role: "PRINCIPAL" }, seat.caseId, now)) return [];
  }
  return ["GOVERNING_BODY", "DISCIPLINARY_AUTHORITY"];
}

/** The case's own seat, less the office that may only enter the police report: to it there is nothing here. */
async function caseSeat(person: CasePerson, caseId: string, now: Date): Promise<CaseSeat | null> {
  const seat = await caseAccess(person, caseId, now);
  return seat?.policeAlone ? null : seat;
}
/** The seat for an order: the case's own, or, for the head before the report, that of the request for relief alone. */
async function seatForOrders(person: CasePerson, caseId: string, now: Date): Promise<{ seat: CaseSeat; reliefOnly: boolean }> {
  const seat = await caseSeat(person, caseId, now);
  if (seat) return { seat, reliefOnly: false };
  const relief = await reliefAccess(person, caseId, now);
  if (!relief) throw noCase();
  return { seat: relief, reliefOnly: true };
}
async function seatOf(person: CasePerson, caseId: string, now: Date): Promise<CaseSeat> {
  const seat = await caseSeat(person, caseId, now);
  if (!seat) throw noCase();
  return seat;
}
const ofCase = (person: CasePerson, caseId: string): Of => ({ schoolId: person.schoolId, caseId });

/* ---------------------------------------------------------- the reading */

/** The people an order can speak of. A witness and somebody who stepped aside are the committee's to know and are not among them. */
const ORDER_PARTS = ["COMPLAINANT", "AFFECTED", "COMPLAINED_OF"];

/** What was asked, proposed and ordered, with the opening written down first; the head before the report reads the request for relief and nothing else. `opened`: the caller's page has written this opening already (discipline.ts). */
export async function readOrders(person: CasePerson, caseId: string, now: Date = new Date(), opened = false): Promise<CaseOrders> {
  const may = await caseAccess(person, caseId, now);
  if (may?.policeAlone) throw noCase();
  const seat = opened ? may : await openCase(person, caseId, "CASE", null, now);
  const as = seat ?? (opened ? null : await openRelief(person, caseId, now));
  if (!as) throw noCase();
  return ordersAs(person, as, !seat, now);
}
/** The same for a seat whose opening has just been written down, which nobody but `readOrders` and the page (desk.ts) may vouch for. */
export async function ordersAs(person: CasePerson, as: CaseSeat, reliefOnly: boolean, now: Date): Promise<CaseOrders> {
  const caseId = as.caseId;
  const seat = reliefOnly ? null : as;
  const names = await authorities(person, as, now);
  const f = await forCaseDesk(() => load(db, ofCase(person, caseId)));
  if (!f) throw noCase();
  const orders = seat ? f.orders : f.orders.filter((o) => !isPenalty(o));
  const by = new Map((await db.user.findMany({ where: { id: { in: [...new Set(orders.flatMap((o) => [o.proposedByUserId, o.decidedByUserId]).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const waiting = orders.filter((o) => o.state === "PROPOSED");
  const asked = f.steps.filter((s) => s.code === "RELIEF_ASKED");
  // Before the report the head is shown whom the requests are about; somebody else complained of is not theirs to know yet. A request that names nobody complained of leaves it open, and then all are shown.
  const about = [...asked, ...orders].map((x) => x.partyId);
  const accused = f.parties.filter((p) => p.part === "COMPLAINED_OF").map((p) => p.id);
  const hidden = seat || about.some((id) => !id || !accused.includes(id)) ? [] : accused.filter((id) => !about.includes(id));
  const may = seat ? [...(mayPropose(seat, person) && !f.closedAt ? ["PROPOSE"] : []), "APPEAL", ...(appealsRunning(f.steps).length > 0 ? ["APPEAL_RESULT"] : []), ...(mayHold(seat) ? ["HOLD"] : [])] : [];
  return {
    id: f.id,
    reference: f.reference,
    reliefOnly: !seat,
    people: f.parties.filter((p) => ORDER_PARTS.includes(p.part) && !hidden.includes(p.id)).map((p) => ({ id: p.id, part: p.part, name: p.member?.user.name ?? p.typedName ?? "", hasAccount: p.member !== null, student: partyKind(p) === null ? null : partyKind(p) === "STUDENT" })),
    asked: asked.map((s) => ({ at: s.at.toISOString(), partyId: s.partyId, note: s.note })),
    items: orders.map((o) => ({ id: o.id, partyId: o.partyId, actionCode: o.actionCode, relief: !isPenalty(o), fromOn: o.fromOn, toOn: o.toOn, reasons: o.reasons, state: o.state, proposedBy: by.get(o.proposedByUserId ?? "") ?? null, proposedAt: o.proposedAt.toISOString(), decidedBy: by.get(o.decidedByUserId ?? "") ?? null, decidedAt: o.decidedAt?.toISOString() ?? null, inNameOf: o.inNameOf, note: o.note })),
    hold: seat ? f.holdCode : null,
    holds: seat ? holdsOn(f, f.steps) : [],
    may,
    mayDecide: names.length > 0 ? waiting.filter((o) => o.proposedByUserId !== person.userId).map((o) => o.id) : [],
    inNameOf: names,
    mayTakeBack: waiting.filter((o) => o.proposedByUserId === person.userId).map((o) => o.id),
  };
}

/* -------------------------------------------------------- the proposals */

/**
 * A punishment, once the finding is that it was proved, or interim relief in a harassment case at any time before it closes. Asking for
 * relief writes the step that lets the head read the request before the report. Whoever decides is told that a case needs them. The
 * same thing proposed twice is one.
 */
export async function proposeOrder(person: CasePerson, caseId: string, i: CaseOrderPropose, now: Date = new Date()): Promise<{ id: string }> {
  const seat = await seatOf(person, caseId, now);
  if (!mayPropose(seat, person)) throw state("caseOrders.refuseYouDecide");
  const of = ofCase(person, caseId);
  const done = await atDesk(of, person, async (tx, f) => {
    const party = i.partyId ? f.parties.find((p) => p.id === i.partyId && ORDER_PARTS.includes(p.part)) : undefined;
    const relief = isRelief(i.actionCode);
    // Whom the relief is for or binds is asked too: an order about nobody is on nobody's page and cannot be handed over.
    if (relief ? f.kind === "HARASSMENT" && !party : party?.part !== "COMPLAINED_OF") throw sent("caseOrders.refusePerson", "partyId");
    if (!actionsFor(kindOf(f), party).includes(i.actionCode)) throw sent("caseOrders.refuseAction", "actionCode");
    if (ACTIONS_WITH_PERIOD.includes(i.actionCode) && !(i.fromOn && i.toOn)) throw sent("caseOrders.refusePeriod", i.fromOn ? "toOn" : "fromOn");
    if (SAY_WHAT.includes(i.actionCode) && i.note.length < 2) throw sent("caseOrders.refuseSayWhat", "note");
    if (!relief && f.findingCode !== "PROVED") throw state("caseOrders.refuseNotProved");

    const same = f.orders.find((o) => o.state === "PROPOSED" && o.partyId === (party?.id ?? null) && o.actionCode === i.actionCode && o.fromOn === i.fromOn && o.toOn === i.toOn);
    if (same) return { id: same.id, stood: null };
    // Its years of keeping run already: an order made now would be no part of them. An appeal opens it again, and so does what is proposed in the place of a punishment that an appeal set aside, as the case closes on the very day of the result.
    if (f.closedAt) {
      const own = f.orders.filter((o) => isPenalty(o) && o.partyId === party?.id);
      if (relief || !own.some(setAsideOnAppeal) || own.some((o) => o.state === "APPROVED")) throw state("caseOrders.refuseClosed");
      await tx.caseFile.update({ where: { id: f.id }, data: { closedAt: null }, select: { id: true } });
    }
    const made = await tx.caseOrder.create({ data: { ...of, partyId: party?.id ?? null, actionCode: i.actionCode, fromOn: i.fromOn, toOn: i.toOn, reasons: i.reasons, note: i.note, proposedByUserId: person.userId, proposedAt: now }, select: { id: true } });
    if (relief && !f.steps.some((s) => s.code === "RELIEF_ASKED")) await writeStep(tx, of, { code: "RELIEF_ASKED", at: now, partyId: party?.id ?? null, byUserId: person.userId });
    return { id: made.id, stood: f.orders.filter((o) => o.state === "PROPOSED") };
  });
  if (done.stood && seat.kind === "DISCIPLINE") await tellOfDiscipline(of, "HEAD", person.userId, now);
  else if (done.stood) await tellDeciders(of, { proposedByUserId: person.userId, actionCode: i.actionCode }, done.stood, now);
  return { id: done.id };
}

/** The rule's own list for this case and this person; both lists where nobody can say whether a typed name is a student. Relief is the rules' on harassment alone (reg. 9). */
function actionsFor(kind: CaseKind, party: Party | undefined): readonly string[] {
  const who = party && partyKind(party);
  const penalties = who ? caseActionsFor(kind, who) : [...CASE_ACTIONS[kind].STUDENT, ...CASE_ACTIONS[kind].EMPLOYEE];
  return kind === "HARASSMENT" ? [...RELIEF_ACTIONS, ...penalties] : penalties;
}

/** Whoever proposed takes their own proposal back, with the reason, while nobody has decided it. It stays readable and decides nothing: a wrong entry must not have to be refused, as a refusal answers the complaint. */
export async function takeBackOrder(person: CasePerson, caseId: string, orderId: string, reason: string, now: Date = new Date()): Promise<void> {
  await seatOf(person, caseId, now);
  const of = ofCase(person, caseId);
  await atDesk(of, person, async (tx, f) => {
    const o = f.orders.find((x) => x.id === orderId);
    if (!o) throw noCase();
    if (o.state === "SET_ASIDE" && o.decidedByUserId === person.userId && o.proposedByUserId === person.userId) return;
    if (o.state !== "PROPOSED") throw state("caseOrders.refuseDecided");
    if (o.proposedByUserId !== person.userId) throw state("caseOrders.refuseNotYours");
    await tx.caseOrder.update({ where: { id: o.id }, data: { state: "SET_ASIDE", decidedByUserId: person.userId, decidedAt: now, note: together(o.note, reason) }, select: { id: true } });
    // With the last request for relief gone the head is shown nothing of the case any more: its step goes with it.
    if (isPenalty(o) || f.orders.some((x) => x.id !== o.id && !isPenalty(x) && x.state !== "SET_ASIDE")) return;
    for (const s of await tx.caseStep.findMany({ where: { caseId: f.id, code: "RELIEF_ASKED", struckAt: null }, select: { id: true } })) await strikeStep(tx, { ...of, stepId: s.id }, { userId: person.userId, reason });
  });
}
const together = (...parts: string[]) => parts.map((x) => x.trim()).filter(Boolean).join("\n");

/* -------------------------------------------------------- the decisions */

/**
 * The decision on a proposal, by another person than its proposer. The order keeps its reasons; the step (ORDER, and for
 * relief RELIEF_GIVEN) carries its day, its paper and who sat. A refused punishment is an answer to the complaint too, and
 * so a step; a refused request for relief is a note.
 */
export async function decideOrder(person: CasePerson, caseId: string, orderId: string, i: CaseOrderDecide, now: Date = new Date()): Promise<void> {
  const { seat, reliefOnly } = await seatForOrders(person, caseId, now);
  const names = await authorities(person, seat, now);
  const of = ofCase(person, caseId);
  const waiting = i.inNameOf === "ARC" ? await waitingMembers(person.schoolId, caseId, now) : new Set<string>();
  const fresh = await atDesk(of, person, async (tx, f) => {
    const o = f.orders.find((x) => x.id === orderId);
    if (!o || (reliefOnly && isPenalty(o))) throw noCase();
    const to = i.approve ? "APPROVED" : "REFUSED";
    // Pressed twice, it is one decision.
    if (o.state === to && o.decidedByUserId === person.userId) return false;
    if (o.state !== "PROPOSED") throw state("caseOrders.refuseDecided");
    if (!o.proposedByUserId || o.proposedByUserId === person.userId) throw state("caseOrders.refuseSecondPerson");
    if (!names.includes(i.inNameOf)) throw sent("caseOrders.refuseAuthority", "inNameOf");
    const day = dayOf(f, i.at, now);
    const memberIds = i.inNameOf === "ARC" ? [...new Set(i.memberIds ?? [])] : [];
    if (i.inNameOf === "ARC") await assertSat(tx, f, memberIds, dayIn(f, day));
    // Confirmed by somebody named in the case and not let in yet: they decide it no more than they hear it.
    if (memberIds.some((id) => waiting.has(id))) throw sent("caseOrders.refuseMayNotSit", "memberIds");
    if (isPenalty(o)) assertReady(f, o, i.approve, day);
    // Nobody here saw the governing body sit: its paper stands for it.
    const onPaper = i.inNameOf === "GOVERNING_BODY" || i.inNameOf === "DISCIPLINARY_AUTHORITY";
    if (onPaper && !i.fileId) throw sent("caseOrders.refusePaper", "fileId");
    const fileId = i.fileId ? await takeOwnUpload(person, i.fileId, null, tx) : null;

    await tx.caseOrder.update({ where: { id: o.id }, data: { state: to, decidedByUserId: person.userId, decidedAt: day, inNameOf: i.inNameOf, note: together(o.note, i.reasons) }, select: { id: true } });
    await writeStep(tx, of, { code: isPenalty(o) ? "ORDER" : i.approve ? "RELIEF_GIVEN" : "NOTE", at: day, partyId: o.partyId, note: i.reasons, fileId, memberIds, byUserId: person.userId });
    return true;
  });
  if (!fresh || seat.kind !== "DISCIPLINE") return;
  await tellOfDiscipline(of, "STUDENT", person.userId, now);
  await tellOfDiscipline(of, "OFFICE", person.userId, now);
}

/** Who of the anti-ragging committee was there. Nobody named in the case may have been, nor anybody whose seat had ended before that day or began after it; the answer says only that one of them may not sit on it. */
async function assertSat(tx: Tx, f: File, memberIds: string[], day: string): Promise<void> {
  if (memberIds.length === 0) throw sent("caseOrders.refuseWhoSat", "memberIds");
  if ((await tx.committeeMember.count({ where: { id: { in: memberIds }, OR: [{ member: { userId: { in: [...namedIn(f)] } } }, { leftAt: { lt: zonedStartOfDay(day, f.school.timezone) } }, { joinedOn: { gt: day } }, { termEndsOn: { lt: day } }] } })) > 0) throw sent("caseOrders.refuseMayNotSit", "memberIds");
  const byName = await tx.committeeMember.findMany({ where: { id: { in: memberIds }, membershipId: null }, select: { name: true } });
  if (byName.some((m) => nameStandsIn(f.parties, m.name))) throw sent("caseOrders.refuseMayNotSit", "memberIds");
}

/** What the rules ask for before a punishment is decided. */
function assertReady(f: File, o: Order, approve: boolean, at: Date): void {
  const day = dayIn(f, at);
  // The finding may have been corrected since the proposal.
  if (approve && f.findingCode !== "PROVED") throw state("caseOrders.refuseNotProved");
  const by = (code: string, ofParty = false) => f.steps.filter((s) => s.code === code && dayIn(f, s.at) <= day && (!ofParty || s.partyId === null || s.partyId === o.partyId)).at(-1);
  // The committee decides on the squad's report (UGC on ragging, 6.3(e) and 9.1).
  if (f.kind === "RAGGING" && approve && !by("SQUAD_REPORT")) throw state("caseOrders.refuseNoSquad");
  // Nobody is punished who was never told: until that step is entered for them, their own page shows them no case, so they
  // can neither answer nor read the order, nor appeal against it (party.ts, ownOf; a step for nobody counts as it does there).
  const alone = f.parties.filter((p) => p.part === "COMPLAINED_OF").length === 1;
  const told = f.steps.some((s) => s.code === "COPY_SENT" && dayIn(f, s.at) <= day && (s.partyId === o.partyId || (s.partyId === null && alone)));
  if (f.kind === "RAGGING" && approve && !told) throw state("caseOrders.refuseNotTold");
  if (f.kind !== "HARASSMENT") return;
  // The college acts on the committee's report, and not while an appeal against it runs (reg. 8(4)).
  if (!by("REPORT") && !by("REPORT_SENT")) throw state("caseOrders.refuseNoReport");
  if (appealsRunning(f.steps).length > 0) throw state("caseOrders.refuseAppealRuns");
  if (!approve) return;
  if (!told) throw state("caseOrders.refuseNoCopy");
  // Accepting the recommendation asks for a notice to show cause, answered or its ten days past (reg. 8(6)).
  const notice = by("SHOW_CAUSE", true);
  if (!notice) throw state("caseOrders.refuseNoNotice");
  const answer = by("ANSWER", true);
  if (answer && dayIn(f, answer.at) >= dayIn(f, notice.at)) return;
  const until = caseDays(f, [notice], f.school.timezone).find((d) => d.code === "ANSWER")!.dueOn;
  if (day <= until) throw state("caseOrders.refuseAnswerDue", { date: isoToDisplayDate(until) });
}

/* ---------------------------------------------------------- the appeals */

type AppealRefusal = "caseOrders.refuseAppealWho" | "caseOrders.refuseAppealNoReport" | "caseOrders.refuseAppealPast" | "caseOrders.refuseAppealNoOrder";
/**
 * Whether this person may appeal on this day, and until when; a refusal is the key that says why. Harassment: either
 * side, from the date the report bears, and past its last day no more. Ragging and discipline: whoever was punished, as the
 * rule gives the appeal against the order; no last day is known. For the party's own page too.
 */
export function appealRight(f: { kind: string; receivedAt: Date; timeZone: string; parties: readonly (Pick<Party, "id" | "part"> & { member: { role: string } | null })[]; steps: readonly Pick<File["steps"][number], "code" | "at" | "partyId" | "note">[]; orders: readonly Pick<Order, "partyId" | "actionCode" | "state" | "decidedAt">[] }, partyId: string, day: string): { until: string | null; refusal: AppealRefusal | null } {
  const party = f.parties.find((p) => p.id === partyId && ORDER_PARTS.includes(p.part));
  if (!party) return { until: null, refusal: "caseOrders.refuseAppealWho" };
  if (f.kind !== "HARASSMENT") {
    const punished = party.part === "COMPLAINED_OF" && f.orders.some((o) => o.partyId === party.id && isPenalty(o) && o.state === "APPROVED" && !(o.decidedAt && dateKeyInZone(o.decidedAt, f.timeZone) > day));
    return { until: null, refusal: punished ? null : "caseOrders.refuseAppealNoOrder" };
  }
  // The Act's 90 days are an employee's own, and those of a case about one; of a typed name nobody can say, and the longer time is given.
  const until = lastAppealDay(f, f.steps, partyKind(party) !== "STUDENT" || aboutEmployee(f.parties), f.timeZone);
  const dated = f.steps.filter((s) => s.code === "REPORT").at(-1);
  if (!until || !dated || day < dateKeyInZone(dated.at, f.timeZone)) return { until, refusal: "caseOrders.refuseAppealNoReport" };
  return { until, refusal: day > until ? "caseOrders.refuseAppealPast" : null };
}

/** An appeal that came to the college, typed in by the committee, the head or, in discipline, the office. */
export async function enterAppeal(person: CasePerson, caseId: string, i: CaseAppeal, now: Date = new Date()): Promise<void> {
  await seatOf(person, caseId, now);
  await forCaseDesk(() => db.$tenantTransaction((tx) => writeAppeal(tx as Tx, ofCase(person, caseId), i, person, now, true)));
}

/**
 * The appeal itself, inside the caller's forCaseDesk and transaction: the party's own page writes theirs here too, after
 * asking whose party they are. The complaint is escalated until the result. The same person's appeal is not entered twice
 * while it runs: false, as nothing was written.
 */
export async function writeAppeal(tx: Tx, of: Of, i: CaseAppeal, by: Omit<CasePerson, "role">, now: Date = new Date(), fromSeat = false): Promise<boolean> {
  return onCase(tx, of, async (f) => {
    const vice = grievanceAppealTo(f.kind) === "VICE_CHANCELLOR";
    if (vice && i.to) throw sent("caseOrders.refuseAppealTo", "to");
    // In discipline the authority is the university statute's to name, which nobody has given yet; whoever knows it says it.
    if (f.kind === "HARASSMENT" && !i.to) throw sent("refusal.required", "to");
    if (!i.partyId) throw sent("caseOrders.refuseAppealWho", "partyId");
    if (appealsRunning(f.steps).includes(i.partyId)) return false;
    const day = dayOf(f, i.at, now);
    const right = appealRight({ ...f, timeZone: f.school.timezone }, i.partyId, dayIn(f, day));
    if (right.refusal) throw right.refusal === "caseOrders.refuseAppealWho" ? sent(right.refusal, "partyId") : state(right.refusal, right.until ? { date: isoToDisplayDate(right.until) } : undefined);
    const fileId = i.fileId ? await takeOwnUpload(by, i.fileId, null, tx) : null;
    // To whom stands in the first line of the note, in the college's own words; for ragging it is the same for all (grievanceAppealTo).
    await writeStep(tx, of, { code: "APPEAL", at: later(day, lastOf(f, i.partyId)), partyId: i.partyId, note: together(i.to ?? "", i.note), fileId, ...(f.kind === "HARASSMENT" && i.tribunal !== undefined ? { mark: i.tribunal ? ("TRIBUNAL" as const) : ("COLLEGE" as const) } : {}), byUserId: by.userId });
    return true;
  }, fromSeat ? by : null);
}
/** The minute of this person's last appeal or result: a day typed without its hour must not sort before it. */
const lastOf = (f: File, partyId: string | null) => f.steps.filter((s) => (s.code === "APPEAL" || s.code === "APPEAL_RESULT") && s.partyId === partyId).at(-1)?.at ?? new Date(0);

/** The result of an appeal. Where the order does not stand, the punishments it was against are set aside; what comes in their place is a new proposal, decided by two people like any other. */
export async function enterAppealResult(person: CasePerson, caseId: string, i: CaseAppealResult, now: Date = new Date()): Promise<void> {
  const seat = await seatOf(person, caseId, now);
  const of = ofCase(person, caseId);
  await atDesk(of, person, async (tx, f) => {
    const running = appealsRunning(f.steps);
    if (running.length === 0) throw state("caseOrders.refuseNoAppeal");
    const whose = i.partyId ?? (running.length === 1 ? running[0]! : null);
    if (whose === null || !running.includes(whose)) throw sent("caseOrders.refuseWhoseAppeal", "partyId");
    if (!i.orderStands && i.note.length < 2) throw sent("caseOrders.refuseResultNote", "note");
    const partyId = whose || null;
    const day = dayOf(f, i.at, now);
    const appealed = lastOf(f, partyId);
    if (dayIn(f, day) < dayIn(f, appealed)) throw sent("caseOrders.refuseBeforeAppeal", "at");
    const fileId = i.fileId ? await takeOwnUpload(person, i.fileId, null, tx) : null;
    if (!i.orderStands) {
      // The appeal of the person punished is against their own order; the other side's is against all of them. In harassment it is against the recommendation, which may still wait for its decision.
      const own = f.parties.find((p) => p.id === partyId)?.part === "COMPLAINED_OF";
      const against = f.orders.filter((o) => isPenalty(o) && (o.state === "APPROVED" || (f.kind === "HARASSMENT" && o.state === "PROPOSED")) && (!own || o.partyId === partyId));
      await tx.caseOrder.updateMany({ where: { id: { in: against.map((o) => o.id) } }, data: { state: "SET_ASIDE" } });
    }
    await writeStep(tx, of, { code: "APPEAL_RESULT", at: later(day, appealed), partyId, note: i.note, fileId, mark: i.orderStands ? "STANDS" : "FALLS", byUserId: person.userId });
  });
  if (seat.kind === "DISCIPLINE") await tellOfDiscipline(of, "STUDENT", person.userId, now);
}

/* ------------------------------------------------------------- the hold */

/**
 * The one writer of holdCode. A court, the police or a council asked for the case to be kept: it stops the deletion after
 * its five years, and moves no other day. Each may ask beside the others, in a step of its own that says who; lifting names
 * whose request has ended, or may leave it out while one stands alone. The case's own code is the one that has stood
 * longest, for readers who know of one alone.
 */
export async function setHold(person: CasePerson, caseId: string, i: CaseHoldSave, now: Date = new Date()): Promise<void> {
  const seat = await seatOf(person, caseId, now);
  if (!mayHold(seat)) throw state("caseOrders.refuseHoldSeat");
  const of = ofCase(person, caseId);
  await atDesk(of, person, async (tx, f) => {
    const on = holdsOn(f, f.steps);
    if (i.hold ? on.includes(i.hold) : on.length === 0 || (i.lift && !on.includes(i.lift))) return;
    const who = i.hold ?? i.lift ?? (on.length === 1 ? on[0]! : null);
    if (!who) throw sent("caseOrders.refuseWhichHold", "lift");
    const day = dayOf(f, i.at, now);
    const left = i.hold ? [...on, who] : on.filter((h) => h !== who);
    await tx.caseFile.update({ where: { id: f.id }, data: { holdCode: left[0] ?? null }, select: { id: true } });
    await writeStep(tx, of, { code: i.hold ? "HOLD_PUT" : "HOLD_LIFTED", at: day, note: i.note, hold: who, byUserId: person.userId });
  });
}
