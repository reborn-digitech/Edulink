import "server-only";
import {
  appealsRunning, complaintState, INCIDENT_KINDS,
  type CaseDetail, type CaseDisciplineOpen, type CaseList, type CaseOrders, type CasePeopleFound, type CaseWritten, type PartyCase, type PartyCases,
} from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import { dateKeyInZone } from "../dates";
import { db } from "../db";
import { takeOwnUpload } from "../fresh-file";
import type { TranslationKey } from "../i18n/dictionary";
import { assertCollege } from "../modules";
import { RuleRefusal } from "../rule-refusal";
import type { ActiveContext } from "../session";
import { AccessError } from "../tenancy";
import { forCaseDesk } from "../tenant-context";
import { postOf, shownToStudent, type CasePerson } from "./access";
import { appealRight, caseDoor, readOrders, writeAppeal } from "./orders";
import { lockCase, newCase, writeStep } from "./state";
import { accountsByName, caseDetail, caseList, tellOfDiscipline } from "./work";

/**
 * A MATTER OF DISCIPLINE (24 Dec 2026): notice, reply, hearing, finding, order, period, appeal. There is no committee: the
 * office opens it, writes the steps and proposes, and the principal decides; whoever is named is shut out (access.ts).
 * Its people, steps and finding are written by work.ts and its orders and appeals by orders.ts, as every case's are. Here
 * stand what discipline alone has: its opening, its own list, and the page of the student it is about.
 *
 * An order says what was ordered and changes no attendance, result or seat. Nothing is told to a guardian, and nothing is
 * written on the incident a case names.
 */
type Tx = typeof db;
const noCase = () => new AccessError("access.entryNotFound", "NOT_FOUND");
const refuse = (key: TranslationKey, field?: string, status: 409 | 422 = 422) => new RuleRefusal(key, status, undefined, field);
const atDesk = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => forCaseDesk(() => db.$tenantTransaction((tx) => work(tx as unknown as Tx)));

/* ----------------------------------------------- the office's own part */

/** The office, by the post they hold now: the principal decides and does not open. */
async function asOffice(ctx: ActiveContext): Promise<CasePerson> {
  const person = caseDoor(ctx);
  await assertCollege(person.schoolId);
  if ((await postOf(person))?.role !== "ADMIN") throw new AccessError("access.wrongRoleForThisAction");
  return person;
}

/** The matters of discipline, less any that names the reader. No name stands in the list. */
export async function disciplineList(ctx: ActiveContext, page = 1, now: Date = new Date()): Promise<CaseList> {
  return caseList(ctx, page, now, ["DISCIPLINE"]);
}

/** One matter, its opening written down before a word of it is read. */
export async function disciplineDetail(ctx: ActiveContext, caseId: string, now: Date = new Date()): Promise<CaseDetail> {
  return caseDetail(ctx, caseId, now, null, ["DISCIPLINE"]);
}

/** The page of one matter: the case, what may be ordered in it, and the day of the incident it names. One view is one opening. */
export async function disciplinePage(ctx: ActiveContext, caseId: string, now: Date = new Date()): Promise<{ detail: CaseDetail; orders: CaseOrders; incidentAt: string | null }> {
  const detail = await disciplineDetail(ctx, caseId, now);
  const person = caseDoor(ctx);
  const orders = await readOrders(person, caseId, now, true);
  const incident = detail.incidentId ? await db.incident.findFirst({ where: { id: detail.incidentId, schoolId: person.schoolId }, select: { occurredAt: true } }) : null;
  return { detail, orders, incidentAt: incident?.occurredAt.toISOString() ?? null };
}

/** The office finds the student a matter is about, or, for one it has open, anybody else of the college. */
export async function findForDiscipline(ctx: ActiveContext, q: string, students: boolean): Promise<CasePeopleFound> {
  const person = await asOffice(ctx);
  return q.trim().length < 2 ? { items: [], more: false } : accountsByName(person.schoolId, q.trim(), students ? "STUDENT" : undefined);
}

/** An illness is no matter of discipline, and none is offered or taken as the origin of one. */
const ORIGINS = INCIDENT_KINDS.filter((k) => k !== "ILLNESS");
export const INCIDENTS_OFFERED = 100;
/** The college's latest incidents, for the office to name the one a matter comes from. */
export async function incidentsToName(ctx: ActiveContext): Promise<{ items: { id: string; at: string; title: string }[]; more: boolean }> {
  const person = await asOffice(ctx);
  const rows = await db.incident.findMany({ where: { schoolId: person.schoolId, kind: { in: [...ORIGINS] } }, orderBy: [{ occurredAt: "desc" }, { id: "asc" }], take: INCIDENTS_OFFERED + 1, select: { id: true, occurredAt: true, title: true } });
  return { items: rows.slice(0, INCIDENTS_OFFERED).map((r) => ({ id: r.id, at: r.occurredAt.toISOString(), title: r.title })), more: rows.length > INCIDENTS_OFFERED };
}

/**
 * The office opens a matter about one student, in its own words; of an incident it names, none are copied. The student is
 * told nothing yet: that is the notice. Sent twice by one person it is one matter.
 */
export async function openDiscipline(ctx: ActiveContext, input: CaseDisciplineOpen, now: Date = new Date()): Promise<CaseWritten> {
  const person = await asOffice(ctx);
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: person.schoolId }, select: { timezone: true } });
  const receivedAt = input.receivedAt ? new Date(input.receivedAt) : now;
  if (receivedAt > now) throw refuse("caseWork.refuseFuture", "receivedAt");
  if (input.incidentOn && input.incidentOn > dateKeyInZone(receivedAt, timezone)) throw refuse("discipline.refuseIncidentDay", "incidentOn");
  const student = await db.membership.findFirst({ where: { id: input.studentMembershipId, schoolId: person.schoolId, role: "STUDENT", status: { in: ["ACTIVE", "SUSPENDED"] }, leftAt: null, user: { isSuperuser: false } }, select: { userId: true } });
  if (!student || student.userId === person.userId) throw refuse("discipline.refuseStudent", "studentMembershipId");
  if (input.incidentId && !(await db.incident.findFirst({ where: { id: input.incidentId, schoolId: person.schoolId, kind: { in: [...ORIGINS] } }, select: { id: true } }))) throw refuse("discipline.refuseIncident", "incidentId");

  const made = await atDesk(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`discipline-open:${person.schoolId}`}))`;
    const twin = await tx.caseFile.findFirst({
      where: { schoolId: person.schoolId, kind: "DISCIPLINE", createdByUserId: person.userId, charge: input.charge, incidentId: input.incidentId, incidentOn: input.incidentOn, closedAt: null, findingCode: null, parties: { some: { part: "COMPLAINED_OF", membershipId: input.studentMembershipId } } },
      select: { id: true, reference: true },
    });
    return (
      twin ??
      newCase(tx, {
        schoolId: person.schoolId, kind: "DISCIPLINE", incidentId: input.incidentId, receivedAt, receivedHow: input.incidentId ? "INCIDENT" : "PAPER", incidentOn: input.incidentOn, charge: input.charge, aboutAnsweredAt: now, createdByUserId: person.userId,
        parties: { create: { schoolId: person.schoolId, part: "COMPLAINED_OF", membershipId: input.studentMembershipId, addedByUserId: person.userId } },
      })
    );
  });
  return { ok: true, id: made.id, reference: made.reference, warnings: [] };
}

/* ------------------------------------------------------ the student's */

const OWN = {
  id: true, reference: true, kind: true, charge: true, receivedAt: true, findingCode: true, closedAt: true,
  school: { select: { timezone: true } },
  parties: { select: { id: true, part: true, member: { select: { userId: true, role: true, user: { select: { name: true } } } } } },
  steps: { where: { struckAt: null }, orderBy: [{ at: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { code: true, at: true, partyId: true, note: true, fileId: true, byUserId: true, struckAt: true } },
  orders: { orderBy: [{ proposedAt: "asc" }, { id: "asc" }], select: { partyId: true, actionCode: true, fromOn: true, toOn: true, reasons: true, note: true, state: true, decidedAt: true, inNameOf: true } },
} satisfies Prisma.CaseFileSelect;
type Own = Prisma.CaseFileGetPayload<{ select: typeof OWN }>;
const ownWhere = (person: CasePerson) => ({ schoolId: person.schoolId, kind: "DISCIPLINE", parties: { some: { part: "COMPLAINED_OF", member: { userId: person.userId } } } }) satisfies Prisma.CaseFileWhereInput;
const myPart = (f: Own, person: CasePerson): string => f.parties.find((p) => p.part === "COMPLAINED_OF" && p.member?.userId === person.userId)!.id;

/** What was decided, and by the college: a proposal is the office's until then, and one it took back was never a decision. */
const decided = (f: Own, partyId: string) => f.orders.filter((o) => o.partyId === partyId && o.state !== "PROPOSED" && o.inNameOf !== null);
/** What "another action" is, which only the proposer's note says. The decision's own reasons stand under it in the row (orders.ts) and are read with the decision. */
function whatOf(f: Own, o: Own["orders"][number]): string {
  const said = f.steps.find((s) => s.code === "ORDER" && s.partyId === o.partyId && s.note && s.at.getTime() === o.decidedAt?.getTime() && o.note.endsWith(`\n${s.note}`));
  return said ? o.note.slice(0, -said.note.length - 1) : o.note;
}
/** The student writes until the matter is decided; after that what is open to them is an appeal. */
const mayReply = (f: Own, partyId: string) => !f.closedAt && f.findingCode !== "NOT_PROVED" && f.findingCode !== "NO_SUBSTANCE" && !decided(f, partyId).some((o) => o.state !== "REFUSED");

function asStudentReads(f: Own, person: CasePerson, now: Date): PartyCase | null {
  const partyId = myPart(f, person);
  const shown = shownToStudent(f.steps, [partyId], now);
  if (shown.length === 0) return null;
  const zone = f.school.timezone;
  const on = (at: Date) => dateKeyInZone(at, zone);
  const orders = decided(f, partyId);
  // Proved, with the punishment still proposed: said before the principal has decided, it would give the proposal away.
  const finding = f.findingCode === "PROVED" && orders.length === 0 ? null : f.findingCode;
  const steps = shown.map((s) => s.step);
  return {
    id: f.id, reference: f.reference, kind: f.kind, part: "COMPLAINED_OF", state: complaintState(steps, orders, finding), text: f.charge, attachmentFileId: null, receivedOn: on(f.receivedAt),
    steps: shown.map(({ step, words }) => ({ code: step.code, on: on(step.at), note: words ? step.note : "", fileId: words ? step.fileId : null })),
    finding,
    orders: orders.map((o) => ({ actionCode: o.actionCode, relief: false, fromOn: o.fromOn, toOn: o.toOn, reasons: o.reasons, state: o.state, inNameOf: o.inNameOf, ...(o.actionCode === "OTHER" ? { note: whatOf(f, o) } : {}) })),
    days: [], askAbout: null,
    mayReply: mayReply(f, partyId),
    mayAppeal: !appealsRunning(f.steps).includes(partyId) && appealRight({ ...f, timeZone: zone }, partyId, on(now)).refusal === null,
    // The university's statute names it, and nobody has given it yet.
    appealTo: null,
  };
}

export const OWN_SHOWN = 50;
/** The student's own matters, each from the day its notice stands: what is said of them, what they answered, and what was decided. A witness is not named, and no opening is written. */
export async function myDiscipline(ctx: ActiveContext, now: Date = new Date()): Promise<PartyCases> {
  const person = caseDoor(ctx);
  await assertCollege(person.schoolId);
  const rows = await forCaseDesk(() => db.caseFile.findMany({ where: { ...ownWhere(person), steps: { some: { code: "SHOW_CAUSE", struckAt: null, at: { lte: now } } } }, orderBy: [{ receivedAt: "desc" }, { id: "asc" }], take: OWN_SHOWN, select: OWN }));
  return { items: rows.flatMap((f) => asStudentReads(f, person, now) ?? []) };
}

/** The student's own matter, held for a write; one whose notice they have not had is not there. */
async function mineIn(tx: Tx, person: CasePerson, caseId: string, now: Date): Promise<{ f: Own; partyId: string }> {
  if (!(await tx.caseFile.findFirst({ where: { id: caseId, ...ownWhere(person) }, select: { id: true } }))) throw noCase();
  await lockCase(tx, { schoolId: person.schoolId, caseId });
  const f = await tx.caseFile.findFirst({ where: { id: caseId, ...ownWhere(person) }, select: OWN });
  if (!f || shownToStudent(f.steps, [myPart(f, person)], now).length === 0) throw noCase();
  return { f, partyId: myPart(f, person) };
}

/** The student's reply to the notice, in their own words, which nobody else strikes out. The same words sent twice are one reply. */
export async function replyDiscipline(ctx: ActiveContext, caseId: string, input: { text: string; fileId: string | null }, now: Date = new Date()): Promise<void> {
  const person = caseDoor(ctx);
  const of = { schoolId: person.schoolId, caseId };
  const fresh = await atDesk(async (tx) => {
    const { f, partyId } = await mineIn(tx, person, caseId, now);
    if (f.steps.some((s) => s.code === "ANSWER" && s.byUserId === person.userId && s.note === input.text && s.fileId === input.fileId)) return false;
    if (!mayReply(f, partyId)) throw refuse("discipline.refuseDecided", undefined, 409);
    const fileId = input.fileId && (await takeOwnUpload(person, input.fileId, null, tx));
    await writeStep(tx, of, { code: "ANSWER", at: now, partyId, note: input.text, fileId, byUserId: person.userId });
    return true;
  });
  if (fresh) await tellOfDiscipline(of, "OFFICE", person.userId, now);
}

/** The student's appeal against their punishment, written where every appeal is (orders.ts). Sent twice while it runs it is one. */
export async function appealDiscipline(ctx: ActiveContext, caseId: string, input: { note: string; fileId: string | null }, now: Date = new Date()): Promise<void> {
  const person = caseDoor(ctx);
  const of = { schoolId: person.schoolId, caseId };
  const fresh = await atDesk(async (tx) => {
    const { partyId } = await mineIn(tx, person, caseId, now);
    return writeAppeal(tx, of, { partyId, at: now.toISOString(), note: input.note, fileId: input.fileId }, person, now);
  });
  if (fresh) await tellOfDiscipline(of, "BOTH", person.userId, now);
}
