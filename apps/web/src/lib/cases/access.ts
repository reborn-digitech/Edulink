import "server-only";
import { CASE_COMMITTEE, COLLEGE_KINDS, type CaseKind, type CaseReadSeat, type CaseReadWhat, type CaseStepCode } from "@edulink/contracts";
import { countsUnderEighteen } from "../under-eighteen";
import { officeStandsIn, sittingMembers, type CaseCommittee, type SittingMember } from "../committee-members";
import type { Role } from "../constants";
import { dateKeyInZone } from "../dates";
import { db } from "../db";
import { complaintsAbout } from "../grievance-bench";
import { CONFIDENTIAL_COMMITTEES, CONFIDENTIAL_COMPLAINTS } from "../iqac-confidential";
import type { ActiveContext } from "../session";
import { SIGNED_IN_STAFF_ROLES } from "../staff-records";
import { forCaseDesk } from "../tenant-context";
import { emptiedOf, pastItsYears } from "./purge";
import { caseOf } from "./state";

/**
 * WHO MAY SEE A CASE (24 Dec 2026). Every page, door, stored file, print and notice asks here, each time, and nowhere
 * else. A harassment case is the internal committee's and a ragging case the anti-ragging committee's, each only its own
 * kind, while the member sits (committee-members.ts). Whoever is named in a case has only the party's page, whatever
 * their post and under whichever of their accounts at the college. Nothing here is asked from inside a transaction: ask
 * first, then open it.
 */
export type CasePerson = { schoolId: string; userId: string; membershipId: string; role: Role };
/**
 * The case as this person may open it, and the seat they open it in. Somebody who sits on the committee and is the head
 * too opens it as the committee, whose seat reads more; `head` says that they may act as the head as well, and
 * `presiding` that they preside: those two may read who has looked in. `noCommittee`: no committee reads it, as in a matter
 * of discipline or where nobody on it is free to act; then the head reads it whole, and the office only where `seatIn` says.
 * `policeAlone`: the office where that is so of a ragging complaint and the principal is named in it too (see POLICE_ALONE).
 */
export type CaseSeat = { caseId: string; schoolId: string; kind: string; reference: string; seat: CaseReadSeat; head: boolean; presiding: boolean; noCommittee?: true; policeAlone?: true };

/** The person of a session at a college; null for one with no post there, and for the operator, who is nobody's office here. */
export function casePersonOf(ctx: ActiveContext): CasePerson | null {
  return ctx.schoolId && ctx.membershipId && ctx.role && !ctx.user.isSuperuser ? { schoolId: ctx.schoolId, userId: ctx.user.id, membershipId: ctx.membershipId, role: ctx.role } : null;
}

/* ------------------------------------- the owner's two open questions */

/**
 * WHICH MEMBERS OPEN CASES HERE: teaching and other staff; the students and the outsiders of a committee see the papers
 * at the hearing. A support worker's login opens their payslips and profile and nothing else, so the case doors do not
 * name them: counted here, they would keep a case from the head and be told of one they cannot open. Another answer
 * changes this list, and with it the roles of the doors (api-catalog/cases.ts).
 */
const MEMBER_ROLES: readonly string[] = SIGNED_IN_STAFF_ROLES;

type Facts = NonNullable<Awaited<ReturnType<typeof factsOf>>>;
/** The steps that stand and have happened by `now`. */
const has = (f: Facts, now: Date, ...codes: string[]) => f.steps.some((s) => codes.includes(s.code) && s.at <= now);

/**
 * WHAT THE HEAD READS while a committee works the case: ragging from the first minute, harassment from the committee's
 * report onward, or at once where the complainant counted as under eighteen on the day it was received. The office reads
 * neither, and sees only that the case exists. Another answer changes this function, and for the office the last line of
 * `seatIn`.
 */
async function headReads(f: Facts, now: Date): Promise<boolean> {
  if (f.kind !== "HARASSMENT" || has(f, now, "REPORT", "REPORT_SENT")) return true;
  for (const p of f.parties) {
    if ((p.part === "COMPLAINANT" || p.part === "AFFECTED") && p.member && (await countsUnderEighteen(p.member.user, f.school.timezone, f.receivedAt))) return true;
  }
  return false;
}

/** The head reads that these happened, not what was said: that is the committee's (the settlement and the report are the head's too). */
const COMMITTEE_ALONE: readonly string[] = ["REPLY", "HEARING_NOTICE", "HEARING", "CONCILIATION_ASKED", "CONCILIATION_FAILED", "STEPPED_ASIDE", "MEMBER_LET_IN", "NOTE"];
/**
 * What the office enters and reads of a ragging complaint that names the principal while nobody on the committee is free to
 * act: the police must have it within a day, and nobody else is left to say that they do. Of the rest of the case the office
 * is shown nothing. Another answer changes this list; for "the office reads the whole case" the line of `seatIn` that sets
 * `policeAlone` goes, and for "nobody enters it" `handsOf` (work.ts) gives the office no step.
 */
export const POLICE_ALONE: readonly CaseStepCode[] = ["POLICE_REPORT", "DISTRICT_TOLD", "UNIVERSITY_TOLD"];
/**
 * Whether a step's words and paper are kept from somebody who may see the case: what is the committee's alone, and whatever
 * is about a witness. The office that may only enter the police report reads its own words: a report that the committee
 * entered can carry the complaint itself. Whoever wrote it reads it; and where nobody on the committee can act any more, whoever reads the case
 * in its place reads all of it, or nobody could. The page, the file door and the striking out ask here, so that they give one answer.
 */
export const withheldFrom = (seat: Pick<CaseSeat, "seat" | "noCommittee" | "policeAlone">, userId: string, step: { code: string; byUserId: string | null; part: string | null }): boolean =>
  seat.policeAlone
    ? !(POLICE_ALONE as readonly string[]).includes(step.code) || step.byUserId !== userId
    : !seat.noCommittee && seat.seat !== "ICC" && seat.seat !== "ANTI_RAGGING" && step.byUserId !== userId && (COMMITTEE_ALONE.includes(step.code) || step.part === "WITNESS");

/* ------------------------------------------------------------ the rule */

const factsOf = (schoolId: string, caseId: string) =>
  forCaseDesk(() =>
    db.caseFile.findFirst({
      where: { id: caseId, schoolId },
      select: {
        id: true, schoolId: true, kind: true, reference: true, receivedAt: true, closedAt: true, holdCode: true, aboutAnsweredAt: true, findingCode: true,
        school: { select: { timezone: true } },
        grievance: { select: { by: { select: { userId: true } } } },
        parties: { select: { part: true, member: { select: { userId: true, user: { select: { id: true, birthdate: true, isMinor: true } } } } } },
        steps: { where: { struckAt: null }, select: { code: true, at: true, byUserId: true, membersJson: true } },
      },
    }),
  );

/** Everybody named in the case, as people and not as posts: a second post at the college opens nothing more. */
export const namedIn = (f: { parties: { member: { userId: string } | null }[]; grievance: { by: { userId: string } | null } | null }): Set<string> => new Set([...f.parties.map((p) => p.member?.userId), f.grievance?.by?.userId].filter((x): x is string => !!x));

const oneName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
/** Whether somebody in the case bears the name of a seat entered by name, which has no account to tell the two apart: they do not sit on it. Whoever stepped aside is there as a member, and is no reason. */
export const nameStandsIn = (parties: readonly { part: string; typedName: string | null; member: { user: { name: string; preferredName: string | null } } | null }[], name: string): boolean =>
  parties.some((p) => p.part !== "STEPPED_ASIDE" && [p.typedName, p.member?.user.name, p.member?.user.preferredName].some((x) => !!x && oneName(x) === oneName(name)));

/** The post as it stands now, read afresh: a session, a notice and a morning job may each hold an old one. */
export async function postOf(person: CasePerson): Promise<{ role: string; head: boolean } | null> {
  const m = await db.membership.findFirst({ where: { id: person.membershipId, userId: person.userId, schoolId: person.schoolId, status: "ACTIVE", leftAt: null }, select: { role: true, user: { select: { isSuperuser: true } } } });
  if (!m || m.user.isSuperuser) return null;
  // The head is the principal, or the office where the college has none; the head's pages lent to an admin beside a sitting principal do not count.
  const head = m.role === "PRINCIPAL" || (m.role === "ADMIN" && (await db.membership.count({ where: { schoolId: person.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null } })) === 0);
  return { role: m.role, head };
}

type Seated = SittingMember & { confirmedAt: Date; confirmedByUserId: string | null };
/** The committee's sitting members who may open cases here. */
export async function seatedStaff(schoolId: string, kind: CaseCommittee, now: Date): Promise<Seated[]> {
  const sitting = await sittingMembers(schoolId, kind, now);
  if (sitting.length === 0) return [];
  const more = new Map((await db.committeeMember.findMany({ where: { schoolId, id: { in: sitting.map((m) => m.memberId) } }, select: { id: true, confirmedAt: true, confirmedByUserId: true, member: { select: { role: true } } } })).map((r) => [r.id, r]));
  return sitting.flatMap((m) => {
    const r = more.get(m.memberId);
    return r?.confirmedAt && r.member && MEMBER_ROLES.includes(r.member.role) ? [{ ...m, confirmedAt: r.confirmedAt, confirmedByUserId: r.confirmedByUserId }] : [];
  });
}

/** Somebody whom a person named in the case confirmed while it was already there waits until the presiding member lets them in, so that nobody named can choose who judges them. */
function waitsIn(f: Facts, now: Date) {
  const named = namedIn(f);
  const letIn = f.steps.filter((s) => s.code === "MEMBER_LET_IN" && s.at <= now && s.byUserId && !named.has(s.byUserId)).map((s) => s.membersJson);
  return (m: { memberId: string; confirmedAt: Date; confirmedByUserId: string | null }): boolean =>
    m.confirmedByUserId !== null && named.has(m.confirmedByUserId) && m.confirmedAt >= f.receivedAt && !letIn.some((ids) => ids.includes(`"${m.memberId}"`));
}
/** Of the committee, those free to act on this case. */
async function freeMembers(f: Facts, committee: CaseCommittee, now: Date): Promise<Seated[]> {
  const [named, waits] = [namedIn(f), waitsIn(f, now)];
  return (await seatedStaff(f.schoolId, committee, now)).filter((m) => !named.has(m.userId) && !waits(m));
}
/** The members of the case's committee, with an account or without, who still wait to be let in: they sit at no hearing of it either. */
export async function waitingMembers(schoolId: string, caseId: string, now: Date = new Date()): Promise<Set<string>> {
  const f = await factsOf(schoolId, caseId);
  const committee = f && CASE_COMMITTEE[f.kind as CaseKind];
  if (!committee) return new Set();
  const waits = waitsIn(f, now);
  const rows = await db.committeeMember.findMany({ where: { schoolId, committee: { kind: committee }, confirmedByUserId: { in: [...namedIn(f)] }, confirmedAt: { gte: f.receivedAt } }, select: { id: true, confirmedAt: true, confirmedByUserId: true } });
  return new Set(rows.filter((r) => waits({ memberId: r.id, confirmedAt: r.confirmedAt!, confirmedByUserId: r.confirmedByUserId })).map((r) => r.id));
}

/**
 * Whether the case falls to the office because the principals are named in it. Harassment only where the complaint is ABOUT a
 * principal and nobody else could read it, as the owner was told on 23 December 2026: one who complained, or is a witness,
 * hands it to nobody, and nor does another principal whose account is paused, as the office is who pauses them. Of ragging
 * the office reads nothing and enters the police report, due within a day, so there every principal who can act is enough.
 */
async function fallsToOffice(f: Facts): Promise<boolean> {
  const named = namedIn(f);
  const heads = await db.membership.findMany({ where: { schoolId: f.schoolId, role: "PRINCIPAL", status: { in: ["ACTIVE", "SUSPENDED"] }, leftAt: null }, select: { userId: true, status: true } });
  const active = heads.filter((h) => h.status === "ACTIVE");
  if (active.length === 0 || !active.every((h) => named.has(h.userId))) return false;
  const about = new Set(f.parties.flatMap((p) => (p.part === "COMPLAINED_OF" && p.member ? [p.member.userId] : [])));
  return f.kind === "RAGGING" || (heads.every((h) => named.has(h.userId)) && heads.some((h) => about.has(h.userId)));
}

type Read = { facts: Facts; post: { role: string; head: boolean } };
async function readFor(person: CasePerson, caseId: string, now: Date): Promise<Read | null> {
  const post = await postOf(person);
  const facts = post && (await factsOf(person.schoolId, caseId));
  // Emptied, or tonight to be: there is nothing to read, whoever was named in it is known no more, and an opening written now
  // would outlive it. A punishment for ragging that waits until its student leaves keeps that one name, and no other: whoever
  // had complained or stepped aside could not be told from the rest, so it opens for nobody either (the leaving certificate asks for itself).
  if (facts && !facts.grievance?.by && pastItsYears(facts, now) && (facts.parties.length === 0 || (await emptiedOf({ schoolId: person.schoolId, caseFile: { id: caseId } })).size > 0)) return null;
  return post && facts && !namedIn(facts).has(person.userId) ? { facts, post } : null;
}

async function seatIn(person: CasePerson, { facts: f, post }: Read, now: Date): Promise<CaseSeat | null> {
  const as = (seat: CaseReadSeat, presiding = false): CaseSeat => ({ caseId: f.id, schoolId: f.schoolId, kind: f.kind, reference: f.reference, seat, head: post.head, presiding });
  const office: CaseSeat | null = post.head || post.role === "ADMIN" ? { ...as(post.head ? "HEAD" : "OFFICE"), noCommittee: true } : null;
  const committee = CASE_COMMITTEE[f.kind as CaseKind];
  // Discipline is the office's to work and the principal's to decide.
  if (!committee) return office;
  // Never the committee's before the complainant has said whom it is about, as it could be one of them; nor one decided
  // before there was a case desk, whose complainant was told that the office and the principal alone read it.
  const theirs = f.aboutAnsweredAt !== null && f.findingCode !== "NOT_RECORDED";
  const free = theirs ? await freeMembers(f, committee, now) : [];
  if (free.length === 0) {
    // With nobody on the committee free to act the head reads it, whole.
    if (!office || office.head) return office;
    // The principals are named in it: the office reads a harassment complaint about one, and of ragging enters the police report alone.
    if (await fallsToOffice(f)) return f.kind === "RAGGING" ? { ...office, policeAlone: true } : office;
    // One that is not the committee's (above) is the head's and the office's. Any other is the head's alone, once the committee has had a member.
    return !theirs || (await officeStandsIn(f.schoolId, committee)) ? office : null;
  }
  const own = free.filter((m) => m.membershipId === person.membershipId);
  if (own.length > 0) return as(committee, own.some((m) => m.seat === "PRESIDING"));
  return post.head && (await headReads(f, now)) ? as("HEAD") : null;
}

/** Whether this person may see this case now; null reads everywhere as a case that does not exist. It writes nothing: a list and a notice ask it too. */
export async function caseAccess(person: CasePerson, caseId: string, now: Date = new Date()): Promise<CaseSeat | null> {
  const read = await readFor(person, caseId, now);
  return read && seatIn(person, read, now);
}

/** The opening, written down. It throws where it cannot be, and then nothing is shown. */
async function record(seat: CaseSeat, person: CasePerson, what: CaseReadWhat, stepId: string | null, now: Date): Promise<CaseSeat> {
  await forCaseDesk(() => db.caseRead.create({ data: { schoolId: seat.schoolId, caseId: seat.caseId, readerUserId: person.userId, seat: seat.seat, what, stepId, at: now }, select: { id: true } }));
  return seat;
}

/** The same question, with the opening written down before anything is answered (CaseRead); null where it is refused, and then nothing is written. */
export async function openCase(person: CasePerson, caseId: string, what: CaseReadWhat = "CASE", stepId: string | null = null, now: Date = new Date()): Promise<CaseSeat | null> {
  const seat = await caseAccess(person, caseId, now);
  return seat && record(seat, person, what, stepId, now);
}

/**
 * THE ONE THING THE HEAD IS SHOWN OF A HARASSMENT CASE BEFORE THE REPORT: that somebody asked for two people to be kept
 * apart. Asked by the page of the relief alone, which shows whom and how and nothing else of the case: `caseAccess`
 * stays null. A list and a notice ask this; `openRelief` writes the opening first, as openCase does.
 */
export async function reliefAccess(person: CasePerson, caseId: string, now: Date = new Date()): Promise<CaseSeat | null> {
  const read = await readFor(person, caseId, now);
  if (!read?.post.head || read.facts.kind !== "HARASSMENT" || !has(read.facts, now, "RELIEF_ASKED")) return null;
  return { caseId, schoolId: read.facts.schoolId, kind: read.facts.kind, reference: read.facts.reference, seat: "HEAD", head: true, presiding: false };
}
export async function openRelief(person: CasePerson, caseId: string, now: Date = new Date()): Promise<CaseSeat | null> {
  const seat = await reliefAccess(person, caseId, now);
  return seat && record(seat, person, "CASE", null, now);
}

/* --------------------------------------------- the student of a matter of discipline */

/** The office's own notes and holds are not among them. */
const STUDENT_READS: readonly string[] = ["SHOW_CAUSE", "ANSWER", "HEARING_NOTICE", "HEARING", "ORDER", "APPEAL", "APPEAL_RESULT"];
/**
 * The steps of a matter of discipline that the student it is about reads: none before the notice stands, and nothing that
 * is about a witness or somebody it was done to. Of a hearing they read the day and not what was said, as a witness speaks
 * there (`words`). Asked by their own page (discipline.ts) and by the file rule below, so that the two agree.
 */
export function shownToStudent<S extends { code: string; at: Date; partyId: string | null; struckAt?: Date | null }>(steps: readonly S[], partyIds: readonly string[], now: Date): { step: S; words: boolean }[] {
  const standing = steps.filter((s) => !s.struckAt && s.at <= now);
  if (!standing.some((s) => s.code === "SHOW_CAUSE")) return [];
  return standing.filter((s) => STUDENT_READS.includes(s.code) && (s.partyId === null || partyIds.includes(s.partyId))).map((step) => ({ step, words: step.code !== "HEARING" }));
}
/** Their notice, their answer and the decision on paper, opened by them; no opening is written, as of a complainant's own paper. */
async function studentOpens(person: CasePerson, stepId: string, now: Date): Promise<boolean> {
  const f = await forCaseDesk(() => db.caseFile.findFirst({ where: { schoolId: person.schoolId, kind: "DISCIPLINE", steps: { some: { id: stepId } }, parties: { some: { part: "COMPLAINED_OF", member: { userId: person.userId } } } }, select: { parties: { where: { part: "COMPLAINED_OF", member: { userId: person.userId } }, select: { id: true } }, steps: { select: { id: true, code: true, at: true, partyId: true, struckAt: true } } } }));
  return !!f && shownToStudent(f.steps, f.parties.map((p) => p.id), now).some((s) => s.step.id === stepId && s.words);
}

/* ------------------------------------------------------------ the files */

/**
 * Asked by files.ts and by both file doors before any other rule. NOT_A_CASE_FILE: go on to the old rules; YES; NO, which
 * is final, for the file's own uploader too. YES has been written down as an opening already, so ask it only where the
 * file is then handed over; with no session every file of a case is NO, which is how a door asks whether it is one.
 * A school's files are none of these, and a college's opening of a committee's minutes has no case to stand under.
 */
export type CaseFileAnswer = "NOT_A_CASE_FILE" | "YES" | "NO";
export async function caseFileFor(fileId: string, session: ActiveContext | null, now: Date = new Date()): Promise<CaseFileAnswer> {
  const person = session && casePersonOf(session);
  const step = await forCaseDesk(() => db.caseStep.findFirst({ where: { fileId }, select: { id: true, caseId: true, code: true, byUserId: true, party: { select: { part: true } } } }));
  if (step) {
    const seat = person && (await caseAccess(person, step.caseId, now));
    if (!seat && person && (await studentOpens(person, step.id, now))) return "YES";
    if (!seat || withheldFrom(seat, person.userId, { ...step, part: step.party?.part ?? null })) return "NO";
    await record(seat, person, "PAPER", step.id, now);
    return "YES";
  }

  const complaint = await complaintOfFile(fileId);
  if (complaint) return person && (await opensAttachment(person, complaint, now)) ? "YES" : "NO";

  const minutes = await db.committeeMeeting.findFirst({ where: { minutesFileId: fileId, committee: { kind: { in: [...CONFIDENTIAL_COMMITTEES] } }, school: { kind: { in: [...COLLEGE_KINDS] } } }, select: { schoolId: true } });
  if (minutes) return person && person.schoolId === minutes.schoolId && (await opensMinutes(person, fileId, now)) ? "YES" : "NO";
  return "NOT_A_CASE_FILE";
}

/**
 * The harassment or ragging complaint this file was sent with. A complaint can name a file that the college held already
 * (`spendFile`), so only one stored as a complaint's attachment counts, and it belongs to the complaint of whoever sent
 * it: naming another person's file in a complaint of one's own opens nothing.
 */
async function complaintOfFile(fileId: string) {
  const rows = await db.grievance.findMany({ where: { fileId, school: { kind: { in: [...COLLEGE_KINDS] } } }, orderBy: [{ filedAt: "asc" }, { id: "asc" }], select: { id: true, schoolId: true, kind: true, by: { select: { userId: true } } } });
  if (rows.length === 0) return null;
  const file = await db.iqacFile.findFirst({ where: { fileId }, select: { purpose: true, uploadedByUserId: true } });
  if (file && file.purpose !== "GRIEVANCE") return null;
  const own = rows.filter((g) => g.by && g.by.userId === file?.uploadedByUserId);
  return (own.length > 0 ? own : rows.slice(0, 1)).find((g) => CONFIDENTIAL_COMPLAINTS.has(g.kind)) ?? null;
}

async function opensAttachment(person: CasePerson, g: NonNullable<Awaited<ReturnType<typeof complaintOfFile>>>, now: Date): Promise<boolean> {
  if (person.schoolId !== g.schoolId) return false;
  // Whoever complained reads their own paper, and no opening is written for it.
  if (g.by?.userId === person.userId) return true;
  const find = () => db.caseFile.findFirst({ where: { grievanceId: g.id }, select: { id: true, parties: { select: { id: true, part: true, member: { select: { userId: true } } } }, steps: { where: { code: "COPY_SENT", struckAt: null, at: { lte: now } }, select: { partyId: true } } } });
  let f = await forCaseDesk(find);
  if (!f && (person.role === "ADMIN" || person.role === "PRINCIPAL")) {
    await forCaseDesk(() => db.$tenantTransaction((tx) => caseOf(tx as typeof db, { schoolId: g.schoolId, grievanceId: g.id })));
    f = await forCaseDesk(find);
  }
  if (!f) return false;
  const mine = f.parties.filter((p) => p.member?.userId === person.userId);
  if (mine.some((p) => p.part === "COMPLAINANT")) return true;
  // The other side once their own copy has gone out: of two people complained of, a copy sent to one opens nothing to the other. In ragging they are given no copy, as a paper can show who reported it.
  const others = f.parties.filter((p) => p.part === "COMPLAINED_OF");
  const steps = f.steps;
  if (g.kind === "HARASSMENT" && mine.some((p) => p.part === "COMPLAINED_OF" && steps.some((s) => s.partyId === p.id || (s.partyId === null && others.length === 1)))) return true;
  const seat = await caseAccess(person, f.id, now);
  if (!seat || seat.policeAlone) return false;
  await record(seat, person, "PAPER", null, now);
  return true;
}

/**
 * The minutes of the two committees: their sitting members, and for ragging the head. The internal committee's minutes
 * can speak of an inquiry that has not reported, so they are not the head's. With nobody sitting they are the head's, and
 * the office's too while the committee never had a member (`officeStandsIn`). A person named in a case of the kind does
 * not read the minutes of a meeting held while it ran.
 */
async function opensMinutes(person: CasePerson, fileId: string, now: Date): Promise<boolean> {
  const post = await postOf(person);
  if (!post) return false;
  const [meetings, zone] = await Promise.all([
    db.committeeMeeting.findMany({ where: { schoolId: person.schoolId, minutesFileId: fileId, committee: { kind: { in: [...CONFIDENTIAL_COMMITTEES] } } }, select: { at: true, committee: { select: { kind: true } } } }),
    db.school.findUniqueOrThrow({ where: { id: person.schoolId }, select: { timezone: true } }).then((s) => s.timezone),
  ]);
  for (const m of meetings) {
    const committee = m.committee.kind as CaseCommittee;
    const kind = committee === "ICC" ? "HARASSMENT" : "RAGGING";
    const seated = await seatedStaff(person.schoolId, committee, now);
    const reads = seated.length === 0 ? post.head || (post.role === "ADMIN" && (await officeStandsIn(person.schoolId, committee))) : seated.some((s) => s.membershipId === person.membershipId) || (post.head && kind === "RAGGING");
    if (!reads) return false;
    const named = await forCaseDesk(() => db.caseFile.findMany({ where: { schoolId: person.schoolId, kind, OR: [{ parties: { some: { member: { userId: person.userId } } } }, { grievance: { by: { userId: person.userId } } }] }, select: { receivedAt: true, closedAt: true } }));
    if (named.some((c) => dateKeyInZone(c.receivedAt, zone) <= m.at && (!c.closedAt || dateKeyInZone(c.closedAt, zone) >= m.at))) return false;
  }
  return meetings.length > 0;
}

/* ----------------------------------------------------------- the counts */

/** Of these complaints, those that do not name this person, in the order given: what a list or a count shown to them may hold. One of another kind has no case; whom it is about its student has said (grievance-bench.ts). */
export async function notNamedIn(person: Pick<CasePerson, "schoolId" | "userId">, grievanceIds: readonly string[]): Promise<string[]> {
  if (grievanceIds.length === 0) return [];
  const { schoolId, userId } = person;
  const [cases, own, about] = await Promise.all([
    forCaseDesk(() => db.caseFile.findMany({ where: { schoolId, grievanceId: { not: null }, parties: { some: { member: { userId } } } }, select: { grievanceId: true } })),
    db.grievance.findMany({ where: { schoolId, kind: { in: [...CONFIDENTIAL_COMPLAINTS] }, by: { userId } }, select: { id: true } }),
    complaintsAbout({ schoolId, userId }, grievanceIds),
  ]);
  const named = new Set([...cases.map((c) => c.grievanceId), ...own.map((g) => g.id), ...about]);
  return grievanceIds.filter((id) => !named.has(id));
}
