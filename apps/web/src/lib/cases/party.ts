import "server-only";
import {
  CASE_COMMITTEE,
  caseAboutSchema,
  caseDayLate,
  caseDays,
  COMPLAINT_CASE_KINDS,
  grievanceAppealTo,
  grievanceInquiryDays,
  isRelief,
  waitsForDecision,
  type CaseAbout,
  type CaseDayCode,
  type ComplaintPerson,
  type PartyCase,
  type PartyCases,
} from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import { AccessError } from "../access-error";
import { nameOf } from "../college-office";
import { officeStandsIn } from "../committee-members";
import { addDaysToKey, dateKeyInZone, isoToDisplayDate, todayKey } from "../dates";
import { db } from "../db";
import { takeOwnUpload } from "../fresh-file";
import type { TranslationKey } from "../i18n/dictionary";
import { getT } from "../i18n/server";
import { CONFIDENTIAL_COMPLAINTS } from "../iqac-confidential";
import { assertCollege, isModuleOn } from "../modules";
import { RuleRefusal } from "../rule-refusal";
import type { ActiveContext } from "../session";
import { SCHOOL_STAFF_ROLES, SIGNED_IN_STAFF_ROLES } from "../staff-records";
import { forCaseDesk } from "../tenant-context";
import { casePersonOf, postOf, seatedStaff, type CasePerson } from "./access";
import { aboutEmployee, partyKind, setAsideOnAppeal } from "./closing";
import { appealRight, writeAppeal } from "./orders";
import { namesLeftOut, toldWords, withoutNames, wordsOfOrder } from "./paper-list";
import { caseOf, forDays, lockCase, markOf, newCase, writeStep } from "./state";
import { readersOf, tellNewReaders } from "./work";

/**
 * THE TWO SIDES OF A CASE (24 Dec 2026): the complaint of harassment or ragging that a student or a member of staff
 * makes, and the page on which whoever complained, and whoever is complained of, read their own case and answer in it.
 *
 * The complaint, its case, its people and the answer to "is it about one of these people?" are written in one
 * transaction, so that nobody is told of a case before those named in it are shut out. A session of theirs opens nothing
 * of the committee's: this file asks whose case it is, by the person and not by the post, and answers a view of its own,
 * on which no witness stands and a step's words are shown to their writer alone. The person complained of finds no case
 * here before their copy has been sent; in a case of ragging they never read the complaint nor who made it, but what the
 * committee wrote for them. Reading one's own case is no opening and is not written down.
 */
type Tx = typeof db;
export type ComplaintKind = (typeof COMPLAINT_CASE_KINDS)[number];
export const isComplaintKind = (kind: string): kind is ComplaintKind => CONFIDENTIAL_COMPLAINTS.has(kind);
/** Who may make such a complaint: a student, and every member of staff who signs in to work. */
export const COMPLAINT_ROLES = ["STUDENT", ...SIGNED_IN_STAFF_ROLES] as const;
/** Who may stand in a case: they too, and a student who has become an alumnus meanwhile. Never a guardian. */
export const PARTY_ROLES = [...COMPLAINT_ROLES, "ALUMNUS"] as const;

const noCase = () => new AccessError("access.entryNotFound", "NOT_FOUND");
const refuse = (key: TranslationKey, field?: string, status: 409 | 422 = 422) => new RuleRefusal(key, status, undefined, field);
const atDesk = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => forCaseDesk(() => db.$tenantTransaction((tx) => work(tx as unknown as Tx)));
const zoneOf = async (schoolId: string) => (await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
/** The college's own day, the last that the form takes for "when did it happen". */
export const collegeToday = async (schoolId: string) => todayKey(await zoneOf(schoolId));

/* ------------------------------------------------- whom it may be about */

/**
 * Whom the form offers: the principal, the members of the committee of the kind, confirmed or not yet, and the office, as
 * each of them could come to read the complaint; never the reader. One person once, whatever posts they hold. `reads` of
 * the office follows access.ts: the form warns by it that nobody would be left, so it must not count an office that is shown
 * nothing. In ragging that is so wherever there is a principal: free, they read it, and named, the office only enters that
 * the police were told.
 */
export async function peopleOffered(schoolId: string, kind: ComplaintKind, reader: { userId: string }, now: Date = new Date()): Promise<ComplaintPerson[]> {
  const today = todayKey(await zoneOf(schoolId), now);
  const here = { status: "ACTIVE", leftAt: null, user: { isSuperuser: false } };
  const person = { select: { id: true, userId: true, role: true, user: { select: { name: true, preferredName: true } } } } satisfies { select: Prisma.MembershipSelect };
  const [heads, stands, seated, posts, members] = [
    await db.membership.findMany({ where: { schoolId, role: "PRINCIPAL", status: { in: ["ACTIVE", "SUSPENDED"] }, leftAt: null }, select: { userId: true, status: true } }),
    await officeStandsIn(schoolId, CASE_COMMITTEE[kind]!),
    new Set((await seatedStaff(schoolId, CASE_COMMITTEE[kind]!, now)).map((m) => m.userId)),
    await db.membership.findMany({ where: { schoolId, ...here, role: { in: ["PRINCIPAL", "ADMIN"] } }, orderBy: [{ joinedAt: "asc" }, { id: "asc" }], ...person }),
    await db.committeeMember.findMany({ where: { schoolId, committee: { kind: CASE_COMMITTEE[kind]! }, membershipId: { not: null }, member: here, AND: [{ OR: [{ leftAt: null }, { leftAt: { gt: now } }] }, { OR: [{ termEndsOn: null }, { termEndsOn: { gte: today } }] }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { member: person } }),
  ];
  const noHead = heads.every((h) => h.status !== "ACTIVE");
  const office = noHead || (kind === "HARASSMENT" && (stands || (heads.every((h) => h.status === "ACTIVE") && heads.some((h) => h.userId !== reader.userId))));
  const all = [...posts.filter((m) => m.role === "PRINCIPAL").map((m) => ({ m, post: "PRINCIPAL" })), ...members.flatMap((r) => (r.member ? [{ m: r.member, post: "COMMITTEE" }] : [])), ...posts.filter((m) => m.role === "ADMIN").map((m) => ({ m, post: "OFFICE" }))];
  const out = new Map<string, ComplaintPerson>();
  for (const { m, post } of all) if (m.userId !== reader.userId && !out.has(m.userId)) out.set(m.userId, { membershipId: m.id, name: nameOf(m.user), post, reads: post === "PRINCIPAL" || (post === "OFFICE" ? office : seated.has(m.userId)) });
  return [...out.values()];
}

type Named = { membershipId: string | null; typedName: string | null };
/**
 * The people an answer names. Only staff of this college are taken by account: they are whom the form offers, one who has
 * left since the page was opened among them, and an answer about anybody else would tell whether an account is there.
 */
async function named(person: CasePerson, about: CaseAbout, field: string): Promise<Named[]> {
  const ids = [...new Set(about.membershipIds)];
  const found = ids.length === 0 ? [] : await db.membership.findMany({ where: { id: { in: ids }, schoolId: person.schoolId, role: { in: [...SCHOOL_STAFF_ROLES] }, user: { isSuperuser: false }, userId: { not: person.userId } }, select: { id: true } });
  if (found.length !== ids.length) throw refuse("caseWork.refuseNotHere", field);
  const typed = [...new Map(about.typedNames.map((name) => [name.toLowerCase(), name])).values()];
  return [...ids.map((membershipId) => ({ membershipId, typedName: null })), ...typed.map((typedName) => ({ membershipId: null, typedName }))];
}
const same = (a: Named, b: Named) => (a.membershipId ? a.membershipId === b.membershipId : !b.membershipId && (a.typedName ?? "").toLowerCase() === (b.typedName ?? "").toLowerCase());
const samePeople = (a: readonly Named[], b: readonly Named[]) => a.length === b.length && a.every((x) => b.some((y) => same(x, y)));

/* --------------------------------------------------------- the complaint */

export type ComplaintIn = { kind: ComplaintKind; text: string; fileId: string | null; incidentOn?: string | null; about?: { membershipId: string | null; name: string }[]; noneOfThese?: boolean };
/** The same words sent again within these minutes are the same complaint: a button pressed twice, or a send tried again. */
const SENT_TWICE_MINUTES = 10;

/**
 * A complaint made here. Without the answer to whom it is about, which an older phone does not ask, it is kept, and the
 * committee does not see it until the student has answered on their own page. The attachment is the sender's own fresh
 * upload and no other file (fresh-file.ts), as whoever may open the case may open it.
 */
export async function fileComplaint(ctx: ActiveContext, input: ComplaintIn, now: Date = new Date()): Promise<void> {
  const person = casePersonOf(ctx);
  if (!person) throw noCase();
  const { schoolId, userId, membershipId } = person;
  const today = todayKey(await zoneOf(schoolId), now);
  if (input.incidentOn && input.incidentOn > today) throw refuse("caseWork.refuseIncident", "incidentOn");
  const people = input.about === undefined && input.noneOfThese === undefined ? null : await named(person, answered(input), "about");

  const made = await atDesk(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`complaint:${membershipId}`}))`;
    const again = await tx.grievance.findMany({ where: { schoolId, byMembershipId: membershipId, kind: input.kind, text: input.text, filedAt: { gte: new Date(now.getTime() - SENT_TWICE_MINUTES * 60_000) } }, select: { fileId: true, caseFile: { select: { incidentOn: true, aboutAnsweredAt: true, parties: { select: { part: true, membershipId: true, typedName: true } } } } } });
    // A paper that the first had not, another day or other people is something new, and is kept.
    if (again.some((g) => g.caseFile && (g.fileId || !input.fileId) && g.caseFile.incidentOn === (input.incidentOn ?? null) && (g.caseFile.aboutAnsweredAt === null) === (people === null) && samePeople(g.caseFile.parties.filter((p) => p.part === "COMPLAINED_OF"), people ?? []))) return null;
    const fileId = input.fileId && (await takeOwnUpload(person, input.fileId, { purpose: "GRIEVANCE", title: "GRIEVANCE" }, tx));
    const complaint = await tx.grievance.create({
      data: { schoolId, byMembershipId: membershipId, kind: input.kind, committeeKind: CASE_COMMITTEE[input.kind]!, text: input.text, fileId, filedAt: now, dueOn: addDaysToKey(today, grievanceInquiryDays(input.kind)!) },
      select: { id: true },
    });
    return newCase(tx, {
      schoolId, kind: input.kind, grievanceId: complaint.id, receivedAt: now, receivedHow: "APP", incidentOn: input.incidentOn ?? null, aboutAnsweredAt: people && now,
      parties: { create: [{ schoolId, part: "COMPLAINANT", membershipId }, ...(people ?? []).map((p) => ({ schoolId, part: "COMPLAINED_OF", ...p }))] },
    });
  });
  if (made) await tellNewReaders({ schoolId, kind: input.kind, caseId: made.id }, new Set(), userId, now);
}
/** The answer as the form sends it. One of the two must be there: somebody of the list, or "none of these". A name nobody can read is refused as that, and not as a missing tick. */
export function answered(input: Pick<ComplaintIn, "about" | "noneOfThese">): CaseAbout {
  const about = input.about ?? [];
  const read = caseAboutSchema.safeParse({ membershipIds: about.flatMap((a) => a.membershipId ?? []), typedNames: about.flatMap((a) => (a.membershipId || !a.name ? [] : [a.name])), noneOfThese: input.noneOfThese ?? false });
  if (!read.success) throw read.error.issues.some((i) => i.path[0] === "typedNames") ? refuse("voiceCase.refuseNames", "names") : refuse("voiceCase.refuseAbout", "about");
  return read.data;
}

/** Every complaint of the two kinds has its case: one filed before it was made with the complaint gets it here, the first time a page asks. */
export async function casesOfOldComplaints(schoolId: string, by?: { userId: string }): Promise<void> {
  const without = await forCaseDesk(() => db.grievance.findMany({ where: { schoolId, kind: { in: [...COMPLAINT_CASE_KINDS] }, caseFile: { is: null }, ...(by ? { by: { userId: by.userId } } : {}) }, select: { id: true } }));
  for (const { id } of without) await atDesk((tx) => caseOf(tx, { schoolId, grievanceId: id }));
}

/* ------------------------------------------------------ one's own cases */

const CASE = {
  id: true, schoolId: true, kind: true, reference: true, receivedAt: true, aboutAnsweredAt: true, findingCode: true, closedAt: true,
  school: { select: { timezone: true } },
  grievance: { select: { id: true, status: true, text: true, fileId: true, response: true } },
  parties: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, part: true, typedName: true, membershipId: true, member: { select: { userId: true, role: true, user: { select: { name: true, preferredName: true } } } } } },
  steps: { where: { struckAt: null }, orderBy: [{ at: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { code: true, at: true, partyId: true, note: true, byUserId: true, membersJson: true } },
  orders: { orderBy: [{ proposedAt: "asc" }, { id: "asc" }], select: { partyId: true, actionCode: true, fromOn: true, toOn: true, reasons: true, state: true, decidedAt: true, inNameOf: true, note: true, proposedByUserId: true, decidedByUserId: true } },
} satisfies Prisma.CaseFileSelect;
type Facts = Prisma.CaseFileGetPayload<{ select: typeof CASE }>;
type Party = Facts["parties"][number];
type Step = Facts["steps"][number];
type Own = { f: Facts; p: Party; steps: (Step & { tribunal?: boolean })[]; day: string; now: Date; userId: string };

/** The steps of these codes that are about this person: by name, or by none while nobody else is complained of. */
const aboutMe = (f: Pick<Facts, "parties">, p: Pick<Party, "id">, s: Pick<Step, "partyId">) => s.partyId === p.id || (s.partyId === null && f.parties.filter((x) => x.part === "COMPLAINED_OF").length === 1);
/**
 * Whose case it is to this person: whoever complained reads it from the first minute, whoever is complained of once their
 * own copy has gone out, as access.ts has it for the attachment. Nobody else: not a witness, nor a member who stepped aside.
 */
function ownOf(f: Facts, userId: string, now: Date): Own | null {
  // A step dated later than now has not happened yet.
  const steps = forDays(f.steps.filter((s) => s.at <= now));
  const mine = f.parties.filter((p) => p.member?.userId === userId);
  const p = mine.find((x) => x.part === "COMPLAINANT") ?? mine.find((x) => x.part === "COMPLAINED_OF" && steps.some((s) => s.code === "COPY_SENT" && aboutMe(f, x, s)));
  return p ? { f, p, steps, day: dateKeyInZone(now, f.school.timezone), now, userId } : null;
}
const complained = (o: Own) => o.p.part === "COMPLAINANT";
/** Nobody has read a complaint decided before there was a case desk as a case: it has no steps and no finding of its own. */
const oldDecided = (o: Own) => o.f.findingCode === "NOT_RECORDED";

/** The committee's own business, and what is written for a court or the police: on neither side's page. */
const NEVER: readonly string[] = ["NOTE", "STEPPED_ASIDE", "MEMBER_LET_IN", "HOLD_PUT", "HOLD_LIFTED"];
/** The other side reads the days that are about them and the days of the inquiry; not that relief was asked, nor what the police or the district were told. */
const OTHER_SIDE: readonly string[] = ["COPY_SENT", "COPY_RECEIVED", "REPLY", "INQUIRY_BEGUN", "HEARING_NOTICE", "HEARING", "INQUIRY_ENDED", "REPORT", "REPORT_SENT", "FINDINGS_SERVED", "SUSPENSION", "SHOW_CAUSE", "ANSWER", "ORDER", "APPEAL", "APPEAL_RESULT"];
function showsStep(o: Own, s: Step): boolean {
  const whose = s.partyId && o.f.parties.find((p) => p.id === s.partyId)?.part;
  if (NEVER.includes(s.code) || whose === "WITNESS" || whose === "STEPPED_ASIDE") return false;
  if (complained(o)) return true;
  if (!OTHER_SIDE.includes(s.code)) return false;
  return !s.partyId || s.partyId === o.p.id || ((s.code === "APPEAL" || s.code === "APPEAL_RESULT") && whose !== "COMPLAINED_OF");
}

const isPenalty = (o: { actionCode: string }) => !isRelief(o.actionCode);
/** What was decided, and nothing proposed: every order to whoever complained; to the other side their own, and of interim relief only what binds them, without the reasons it was asked for. */
function ordersFor(o: Own, clean: (text: string) => string): PartyCase["orders"] {
  const { f, p, day } = o;
  return f.orders.flatMap((x) => {
    if (!x.decidedAt || dateKeyInZone(x.decidedAt, f.school.timezone) > day || !(x.state === "APPROVED" || x.state === "REFUSED" || setAsideOnAppeal(x))) return [];
    const relief = !isPenalty(x);
    if (!complained(o) && (!aboutMe(f, p, x) || (relief && x.state !== "APPROVED"))) return [];
    // A refusal's reasons stand on its step; the order keeps the reasons for the proposal.
    const reasons = relief && !complained(o) ? "" : x.state !== "REFUSED" ? x.reasons : relief ? "" : (o.steps.find((s) => s.code === "ORDER" && s.partyId === x.partyId && s.at.getTime() === x.decidedAt!.getTime())?.note ?? "");
    // What is meant, where the action's name does not say it: to the person the order is about, and to nobody else.
    const note = x.partyId === p.id ? wordsOfOrder(x, o.steps).meant : "";
    return [{ actionCode: x.actionCode, relief, fromOn: x.fromOn, toOn: x.toOn, reasons: clean(reasons), state: x.state, inNameOf: x.inNameOf, ...(note ? { note: clean(note) } : {}) }];
  });
}
const decidedOn = (o: Own) => o.f.grievance?.status === "RESOLVED" || o.f.grievance?.status === "ESCALATED";
/** The finding, once it is out: with the committee's report, or with the decision. */
const findingFor = (o: Own) => (o.f.findingCode && !oldDecided(o) && (decidedOn(o) || o.steps.some((s) => ["REPORT", "REPORT_SENT", "FINDINGS_SERVED"].includes(s.code))) ? o.f.findingCode : null);

/** A right of this person's own is judged by the steps about them: of two people complained of, one's answer is not the other's. */
const PERSONAL: readonly string[] = ["COPY_RECEIVED", "REPLY", "SHOW_CAUSE", "ANSWER", "APPEAL", "APPEAL_RESULT"];
const DAYS: Record<"COMPLAINANT" | "OTHER", readonly CaseDayCode[]> = { COMPLAINANT: ["COPY", "INQUIRY", "REPORT", "APPEAL", "COLLEGE"], OTHER: ["REPLY", "INQUIRY", "REPORT", "APPEAL", "COLLEGE", "ANSWER"] };
function daysFor(o: Own, now: Date): PartyCase["days"] {
  const { f, p } = o;
  if (oldDecided(o)) return [];
  const zone = f.school.timezone;
  const own = caseDays(f, o.steps.filter((s) => !PERSONAL.includes(s.code) || aboutMe(f, p, s)), zone);
  const all = caseDays(f, o.steps, zone);
  // The Act's ninety days are an employee's own, and those of a case about one (orders.ts).
  const codes: CaseDayCode[] = [...DAYS[complained(o) ? "COMPLAINANT" : "OTHER"], ...(partyKind(p) !== "STUDENT" || aboutEmployee(f.parties) ? ["EMPLOYEE_APPEAL" as const] : [])];
  return codes.flatMap((code) => (code === "COLLEGE" ? all : own).find((d) => d.code === code) ?? []).sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : 0)).map((d) => ({ code: d.code, dueOn: d.dueOn, dueAt: null, whose: d.whose, doneOn: d.doneOn, late: caseDayLate(d, now, zone) }));
}

/** What the person complained of may answer now: the notice to show cause until it is decided, before that the complaint itself until the inquiry has ended. The ten days are theirs to keep; an answer after them is dated and still read. An appeal, or its result, answers no notice, and nor does an order about somebody else: the complaint's state says nothing here. */
function answerAsked(o: Own): "REPLY" | "ANSWER" | null {
  if (complained(o) || o.f.closedAt) return null;
  const mine = (code: string) => o.steps.filter((s) => s.code === code && aboutMe(o.f, o.p, s));
  const notice = mine("SHOW_CAUSE").at(-1);
  if (notice) {
    const decided = [...mine("ORDER").map((s) => s.at), ...o.f.orders.flatMap((x) => (isPenalty(x) && (x.state === "APPROVED" || x.state === "REFUSED") && x.decidedAt && x.decidedAt <= o.now && aboutMe(o.f, o.p, x) ? [x.decidedAt] : []))];
    return [...mine("ANSWER").map((s) => s.at), ...decided].some((at) => at >= notice.at) ? null : "ANSWER";
  }
  return decidedOn(o) || mine("REPLY").length > 0 || o.f.findingCode || o.steps.some((s) => s.code === "INQUIRY_ENDED") ? null : "REPLY";
}

type AppealTo = "EXECUTIVE_AUTHORITY" | "VICE_CHANCELLOR" | "TRIBUNAL";
/** Whether this person may appeal today, and to whom: orders.ts holds the rule. One appeal, and another only against an order made after the first was answered. */
function appealFor(o: Own): AppealTo | null {
  const { f, p, steps, day } = o;
  const mine = steps.filter((s) => (s.code === "APPEAL" || s.code === "APPEAL_RESULT") && s.partyId === p.id);
  const last = mine.at(-1);
  // A complaint decided before the case desk keeps the way it had: once, by whoever complained, and with no report whose days could be counted.
  if (oldDecided(o)) return complained(o) && !last && f.grievance?.status === "RESOLVED" ? (grievanceAppealTo(f.kind) as AppealTo) : null;
  if (last && (last.code === "APPEAL" || !f.orders.some((x) => x.partyId === p.id && x.state === "APPROVED" && isPenalty(x) && x.decidedAt && x.decidedAt > last.at))) return null;
  if (appealRight({ ...f, timeZone: f.school.timezone, steps }, p.id, day).refusal) return null;
  if (f.kind === "RAGGING") return "VICE_CHANCELLOR";
  const thirty = caseDays({ kind: f.kind, receivedAt: f.receivedAt }, steps, f.school.timezone).find((d) => d.code === "APPEAL");
  return thirty && day > thirty.dueOn ? "TRIBUNAL" : "EXECUTIVE_AUTHORITY";
}

/** What somebody else wrote, as this person may read it: without the names that their papers leave out too (paper-list.ts). */
const cleaned = (o: Own, leftOut: string) => {
  const { hidden, others } = namesLeftOut(o.f.kind, o.f.parties, o.p.id);
  return (text: string) => (hidden.length > 0 ? withoutNames(text, hidden, others, leftOut) : text);
};
/** The other side in a case of ragging: the rules protect whoever reports it, so the complaint, its paper and a name stay with the committee, and they read what it wrote for them. */
const keptFrom = (o: Own) => o.f.kind === "RAGGING" && !complained(o);
/** Who complained, to the person complained of for harassment: they are given the complaint itself, and answer it. */
const complainantFor = (o: Own) => (o.f.kind === "HARASSMENT" && !complained(o) ? o.f.parties.filter((x) => x.part === "COMPLAINANT").map((x) => (x.member ? nameOf(x.member.user) : (x.typedName ?? ""))).filter(Boolean).join(", ") : "");

const waitsForAnswer = (o: Own) => complained(o) && !o.f.aboutAnsweredAt && !o.f.findingCode;
async function viewOf(o: Own, now: Date): Promise<PartyCase> {
  const { f, p } = o;
  const to = appealFor(o);
  const zone = f.school.timezone;
  const open = complained(o) && !decidedOn(o);
  const clean = cleaned(o, (await getT())("casePapers.leftOut"));
  const state = f.grievance?.status ?? "OPEN";
  const by = complainantFor(o);
  const advice = [
    ...(open && f.kind === "HARASSMENT" && f.parties.some((x) => x.part === "COMPLAINED_OF" && x.member?.role === "PRINCIPAL") ? ["LOCAL_COMMITTEE"] : []),
    ...(open && (await readersOf(f.schoolId, f.kind as ComplaintKind, f.id, now, true)).size === 0 ? ["OUTSIDE"] : []),
  ];
  return {
    id: f.id, reference: f.reference, kind: f.kind, part: p.part,
    state,
    ...(waitsForDecision({ kind: f.kind, state, finding: findingFor(o) }, o.steps) ? { waitsForDecision: true } : {}),
    // The other side reads the complaint as their copy has it, without the names of the witnesses.
    text: complained(o) ? (f.grievance?.text ?? "") : clean(keptFrom(o) ? toldWords(o.steps, (s) => aboutMe(f, p, s)) : (f.grievance?.text ?? "")),
    attachmentFileId: keptFrom(o) ? null : (f.grievance?.fileId ?? null),
    ...(by ? { complainant: by } : {}),
    receivedOn: dateKeyInZone(f.receivedAt, zone),
    // A step's words and paper are the committee's (access.ts); the page shows its day, to whoever wrote it their own words, and to whoever appealed the words of the result.
    steps: o.steps.filter((s) => showsStep(o, s)).map((s) => {
      const result = s.code === "APPEAL_RESULT" ? markOf(s) : null;
      const mine = s.partyId === p.id;
      return { code: s.code, on: dateKeyInZone(s.at, zone), note: mine && s.byUserId === o.userId ? s.note : mine && s.code === "APPEAL_RESULT" ? clean(s.note) : "", fileId: null, ...(result ? { result } : {}) };
    }),
    finding: findingFor(o),
    orders: ordersFor(o, clean),
    days: daysFor(o, now),
    askAbout: waitsForAnswer(o) ? { people: await peopleOffered(f.schoolId, f.kind as ComplaintKind, o, now) } : null,
    mayReply: answerAsked(o) !== null,
    mayAppeal: to !== null,
    appealTo: to,
    ...(complained(o) && f.grievance?.response ? { response: f.grievance.response } : {}),
    ...(advice.length > 0 ? { advice } : {}),
  };
}

/** The person of a session in one of the posts that may stand in a case, read afresh; a guardian, the operator and an ended post meet no case. */
async function partyPerson(ctx: ActiveContext): Promise<CasePerson> {
  const person = casePersonOf(ctx);
  if (!person) throw noCase();
  await assertCollege(person.schoolId);
  const post = await postOf(person);
  if (!post || !(PARTY_ROLES as readonly string[]).includes(post.role)) throw noCase();
  return person;
}

/** How many of their own cases a page holds, the newest first. */
const OWN_SHOWN = 50;
/** One's own cases, of the two kinds, and the form of a new complaint where the reader may make one. A case already open answers its people with the quality module off too; a new complaint needs it. */
export async function partyCases(ctx: ActiveContext, now: Date = new Date()): Promise<PartyCases> {
  const person = await partyPerson(ctx);
  const { schoolId, userId } = person;
  await casesOfOldComplaints(schoolId, person);
  const rows = await forCaseDesk(() => db.caseFile.findMany({ where: { schoolId, kind: { in: [...COMPLAINT_CASE_KINDS] }, parties: { some: { part: { in: ["COMPLAINANT", "COMPLAINED_OF"] }, member: { userId } } } }, orderBy: [{ receivedAt: "desc" }, { id: "desc" }], select: CASE }));
  // Those not theirs to read yet are left out before the page is cut, so that "more" speaks of none of them.
  const own = rows.flatMap((f) => ownOf(f, userId, now) ?? []);
  const items: PartyCase[] = [];
  for (const o of own.slice(0, OWN_SHOWN)) items.push(await viewOf(o, now));
  const files = (COMPLAINT_ROLES as readonly string[]).includes(person.role) && (await isModuleOn(schoolId, "IQAC"));
  const form = [];
  if (files) for (const kind of COMPLAINT_CASE_KINDS) form.push({ kind, people: await peopleOffered(schoolId, kind, person, now) });
  return { items, ...(own.length > OWN_SHOWN ? { more: true } : {}), ...(files ? { form } : {}) };
}

/* ------------------------------------------------- what the two may write */

const read = (client: Pick<Tx, "caseFile">, person: CasePerson, caseId: string) => client.caseFile.findFirst({ where: { id: caseId, schoolId: person.schoolId, kind: { in: [...COMPLAINT_CASE_KINDS] } }, select: CASE });
/** One's own case, or none at all. */
async function ownCase(ctx: ActiveContext, caseId: string, now: Date): Promise<{ person: CasePerson; o: Own }> {
  const person = await partyPerson(ctx);
  const f = await forCaseDesk(() => read(db, person, caseId));
  const o = f && ownOf(f, person.userId, now);
  if (!o) throw noCase();
  return { person, o };
}
/** The same, read again once it is held: two sent at once are judged one after the other. */
async function heldBy(tx: Tx, person: CasePerson, caseId: string, now: Date): Promise<Own> {
  await lockCase(tx, { schoolId: person.schoolId, caseId });
  const f = await read(tx, person, caseId);
  const o = f && ownOf(f, person.userId, now);
  if (!o) throw noCase();
  return o;
}

/** Whoever complained before the form asked says whom it is about: from then on the committee reads it, less whoever is named. Answered once. */
export async function answerMyAbout(ctx: ActiveContext, caseId: string, input: CaseAbout, now: Date = new Date()): Promise<void> {
  const { person, o } = await ownCase(ctx, caseId, now);
  if (!complained(o)) throw noCase();
  const people = await named(person, input, "membershipIds");
  const of = { schoolId: person.schoolId, kind: o.f.kind as ComplaintKind, caseId };
  const before = await readersOf(of.schoolId, of.kind, caseId, now);
  const fresh = await atDesk(async (tx) => {
    const held = await heldBy(tx, person, caseId, now);
    if (!waitsForAnswer(held)) {
      if (held.f.aboutAnsweredAt && samePeople(people, held.f.parties.filter((p) => p.part === "COMPLAINED_OF"))) return false;
      throw refuse("caseWork.refuseAnswered", undefined, 409);
    }
    for (const p of people) if (!held.f.parties.some((x) => x.part === "COMPLAINED_OF" && same(x, p))) await tx.caseParty.create({ data: { schoolId: of.schoolId, caseId, part: "COMPLAINED_OF", ...p }, select: { id: true } });
    await tx.caseFile.update({ where: { id: caseId }, data: { aboutAnsweredAt: now }, select: { id: true } });
    return true;
  });
  if (fresh) await tellNewReaders(of, before, person.userId, now);
}

/** Whoever reads the case now hears that something came in: the same words as for a new one, and no kind, name or day. */
const tellReaders = (o: Own, person: CasePerson, now: Date) => tellNewReaders({ schoolId: person.schoolId, kind: o.f.kind as ComplaintKind, caseId: o.f.id }, new Set(), person.userId, now);

/** The answer of the person complained of, to the complaint or to the notice to show cause. Written once, in their own words, with their own fresh paper. */
export async function replyToCase(ctx: ActiveContext, caseId: string, input: { text: string; fileId: string | null }, now: Date = new Date()): Promise<void> {
  const { person, o } = await ownCase(ctx, caseId, now);
  if (complained(o)) throw noCase();
  const fresh = await atDesk(async (tx) => {
    const held = await heldBy(tx, person, caseId, now);
    const code = answerAsked(held);
    // Pressed twice, it is one answer; and the second press is no answer to a notice that came meanwhile.
    if (held.steps.some((s) => (s.code === "REPLY" || s.code === "ANSWER") && s.byUserId === person.userId && s.note === input.text)) return false;
    if (!code) throw refuse("voiceCase.refuseReply", undefined, 409);
    const fileId = input.fileId && (await takeOwnUpload(person, input.fileId, null, tx));
    await writeStep(tx, { schoolId: person.schoolId, caseId }, { code, at: now, partyId: held.p.id, note: input.text, fileId, byUserId: person.userId });
    return true;
  });
  if (fresh) await tellReaders(o, person, now);
}

/** An appeal by either side, on the days and to the authority that the case's own law gives (orders.ts). */
export async function appealMyCase(ctx: ActiveContext, caseId: string, input: { note: string; fileId: string | null }, now: Date = new Date()): Promise<void> {
  const { person, o } = await ownCase(ctx, caseId, now);
  const t = await getT();
  const fresh = await atDesk(async (tx) => {
    const held = await heldBy(tx, person, caseId, now);
    const last = held.steps.filter((s) => s.partyId === held.p.id && (s.code === "APPEAL" || s.code === "APPEAL_RESULT")).at(-1);
    if (last?.code === "APPEAL") return false;
    const to = appealFor(held);
    const of = { schoolId: person.schoolId, caseId };
    if (!to) {
      // Their appeal has had its answer, and nothing was ordered after it.
      if (last) throw refuse("caseWork.refuseAnswered", undefined, 409);
      // The rule's own sentence, with the last day in it, before the general one.
      const { refusal, until } = appealRight({ ...held.f, timeZone: held.f.school.timezone, steps: held.steps }, held.p.id, held.day);
      if (!oldDecided(held) && refusal) throw new RuleRefusal(refusal, 409, until ? { date: isoToDisplayDate(until) } : undefined);
      throw refuse("iqac.refuseAppealBeforeDecision", undefined, 409);
    }
    if (oldDecided(held)) {
      const fileId = input.fileId && (await takeOwnUpload(person, input.fileId, null, tx));
      await writeStep(tx, of, { code: "APPEAL", at: now, partyId: held.p.id, note: input.note, fileId, byUserId: person.userId });
      return true;
    }
    await writeAppeal(tx, of, { partyId: held.p.id, ...(to === "VICE_CHANCELLOR" ? {} : { to: t(`voiceCase.to.${to}` as TranslationKey), tribunal: to === "TRIBUNAL" }), at: now.toISOString(), note: input.note, fileId: input.fileId }, person, now);
    return true;
  });
  if (fresh) await tellReaders(o, person, now);
}
/** The same from the older list of one's grievances, which names the complaint and not the case. */
export async function appealMyComplaint(ctx: ActiveContext, grievanceId: string, note: string, now: Date = new Date()): Promise<void> {
  const person = await partyPerson(ctx);
  await casesOfOldComplaints(person.schoolId, person);
  const f = await forCaseDesk(() => db.caseFile.findFirst({ where: { grievanceId, schoolId: person.schoolId }, select: { id: true } }));
  if (!f) throw noCase();
  await appealMyCase(ctx, f.id, { note, fileId: null }, now);
}
