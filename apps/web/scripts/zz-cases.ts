/**
 * THE SAMPLE COMMITTEES, CASES AND CODE OF CONDUCT (24 December 2026) of ZZ Vidya and the demo colleges, made through the
 * case desk's own functions, as a college makes them: the office picks a member and the principal confirms them, a member
 * of the committee enters the complaint and its steps, the student answers a notice, and an order is proposed by one
 * person and decided by another. Nothing here writes a case, a step or a member by itself.
 *
 *   sampleCommittee   one committee with its members. The internal and the anti-ragging committee get theirs one at a
 *                     time, as only a confirmed seat opens a case; any other gets a list of names.
 *   sampleCases       at most three cases, one of each kind, mild and invented, between people who are samples too.
 *   sampleConduct     the college's code of conduct, signed in the app by some students and on paper by others.
 *
 * The days of a case are counted back from the day it is first made, so that each step falls within its legal days. Run
 * again, a committee, a member, a case, the code and a signature are found and left as they stand; what is still missing
 * is made. The one thing taken away is a name that the old list held and the sample does not: it is marked as left.
 */
import type { PrismaClient } from "@prisma/client";
import { caseEnterSchema, caseOrderDecideSchema, caseOrderProposeSchema, caseStepSaveSchema, committeeMemberPickSchema, type CaseStepCode, type CommitteeSeatCode } from "@edulink/contracts";
import { openDiscipline, replyDiscipline } from "../src/lib/cases/discipline";
import { caseDoor, decideOrder, proposeOrder } from "../src/lib/cases/orders";
import { addStep, enterCase, enterFinding } from "../src/lib/cases/work";
import { isCaseCommittee } from "../src/lib/committee-members";
import { markPaper, signConduct, writeVersion } from "../src/lib/conduct";
import { changeCommittee, confirmMember, memberLeft, pickMember, saveCommittee } from "../src/lib/iqac";
import { readJsonArray } from "../src/lib/json";
import type { ActiveContext } from "../src/lib/session";
import { forCaseDesk } from "../src/lib/tenant-context";
import { actorOf, atADesk, dayFromNow, hourAgo, passed, todayIn } from "./at-a-desk";

export type SampleCollege = {
  schoolId: string;
  /** The first calendar year of the session that runs. */
  year: number;
  /** "ZZ " at a test college, nothing at a demo one. */
  mark: string;
  /** The office's and the principal's own memberships. */
  office: string;
  principal: string;
};
/** `seat` is asked of the two committees that work cases; an account belongs to a seat of the staff, anybody else is a name. `waits`: picked, and left for the principal to confirm. */
export type SampleMember = { name: string; role: string; membershipId: string | null; seat?: CommitteeSeatCode; waits?: boolean };
type CommitteeOf = { id?: string; kind: string; name: string; members: SampleMember[] };

/** The committee's id. */
export async function sampleCommittee(db: PrismaClient, s: SampleCollege, c: CommitteeOf): Promise<string> {
  return atADesk(async () => {
    const office = await actorOf(db, s.schoolId, s.office);
    const find = () => db.committee.findFirst({ where: { schoolId: s.schoolId, ...(c.id ? { id: c.id } : { kind: c.kind, name: c.name }) }, select: { id: true, membersJson: true } });
    let committee = await find();
    if (!committee) {
      // A test college's committee stands at an id that the API sweep asks for; any other is the office's own entry.
      if (c.id) await db.committee.create({ data: { id: c.id, schoolId: s.schoolId, kind: c.kind, name: c.name } });
      else await saveCommittee(office, { kind: c.kind as Parameters<typeof saveCommittee>[1]["kind"], name: c.name, members: [] });
      committee = (await find())!;
    }
    if (isCaseCommittee(c.kind)) await seatThem(db, s, office, committee, c.members);
    else await nameThem(db, office, committee.id, c);
    return committee.id;
  });
}

/** The list of a committee that works no cases: written where there is none, and put back at a test college. */
async function nameThem(db: PrismaClient, office: ActiveContext, committeeId: string, c: CommitteeOf): Promise<void> {
  const key = (m: { name: string; role: string }) => `${m.name}|${m.role}`;
  const rows = await db.committeeMember.findMany({ where: { committeeId, leftAt: null }, select: { name: true, role: true } });
  const same = rows.map(key).sort().join() === c.members.map(key).sort().join();
  if (rows.length && (same || !c.id)) return;
  await changeCommittee(office, committeeId, { name: c.name, members: c.members.map(({ name, role, membershipId }) => ({ name, role, membershipId })) });
}

/** One seat after the other, each for three years from the session before this one, and confirmed by the principal where it is an account. */
async function seatThem(db: PrismaClient, s: SampleCollege, office: ActiveContext, committee: { id: string; membersJson: string }, members: SampleMember[]): Promise<void> {
  const principal = await actorOf(db, s.schoolId, s.principal);
  const now = { committeeId: committee.id, OR: [{ termEndsOn: null }, { termEndsOn: { gte: todayIn() } }] };
  for (const m of members) {
    const who = m.membershipId ? { membershipId: m.membershipId } : { membershipId: null, name: m.name };
    // Marked as left by the office since, they are not put back.
    let row = await db.committeeMember.findFirst({ where: { ...now, ...who }, orderBy: { createdAt: "desc" }, select: { id: true, confirmedAt: true, leftAt: true } });
    if (!row) {
      await pickMember(office, committee.id, committeeMemberPickSchema.parse({ ...who, name: m.name, seat: m.seat, role: m.role, joinedOn: `${s.year - 1}-07-01`, termEndsOn: `${s.year + 2}-06-30` }));
      row = await db.committeeMember.findFirstOrThrow({ where: { ...now, ...who, leftAt: null }, select: { id: true, confirmedAt: true, leftAt: true } });
    }
    if (m.membershipId && !m.waits && !row.confirmedAt && !row.leftAt) await confirmMember(principal, committee.id, row.id);
  }
  const wanted = new Set(members.map((m) => m.name));
  const before = readJsonArray<{ name?: string }>(committee.membersJson).flatMap((m) => (m.name && !wanted.has(m.name) ? [m.name] : []));
  for (const old of await db.committeeMember.findMany({ where: { committeeId: committee.id, membershipId: null, leftAt: null, confirmedAt: null, joinedOn: null, name: { in: before } }, select: { id: true } })) await memberLeft(office, committee.id, old.id);
}

export type SampleCases = {
  /** `crime`: a report went to the police, as AICTE asks in every case; else the head's words that no crime is shown. */
  ragging: { by: string; complainant: string; about: string; crime: boolean };
  /** `settled`: at the complainant's own wish; else the inquiry runs. */
  harassment: { by: string; complainant: string; about: string; settled: boolean };
  discipline: { student: string };
};

/** How many were made: none of a kind whose sample stands already, by its words, whatever became of it since. */
export async function sampleCases(db: PrismaClient, s: SampleCollege, of: SampleCases): Promise<number> {
  return atADesk(() => forCaseDesk(async () => {
    const made = [await ragging(db, s, of.ragging), await harassment(db, s, of.harassment), await discipline(db, s, of.discipline)];
    return made.filter(Boolean).length;
  }));
}

const complained = (complainant: string, about: string) => [{ part: "COMPLAINANT", membershipId: complainant }, { part: "COMPLAINED_OF", membershipId: about }];
/** The words are the sample's own: a complaint with them is the one made before. */
const stands = async (db: PrismaClient, schoolId: string, text: string) => (await db.grievance.count({ where: { schoolId, text } })) > 0;
/** Enters the steps of one case as one person; each says how many days ago it was, and at what hour. */
const stepsAs = (who: ActiveContext, caseId: string) => async (code: CaseStepCode, days: number, hour: string, note = "", memberIds: string[] = []) => {
  await addStep(who, caseId, caseStepSaveSchema.parse({ code, at: hourAgo(days, hour), note, memberIds }));
};

/** Reported by the squad, heard, found proved, and answered with the mildest of the rule's own punishments, within the seven days. */
async function ragging(db: PrismaClient, s: SampleCollege, of: SampleCases["ragging"]): Promise<boolean> {
  const { schoolId, mark } = s;
  const text = `${mark}A first-year student was made to carry the seniors' bags from the hostel to the gate on three evenings.`;
  if (await stands(db, schoolId, text)) return false;
  const [squad, head] = [await actorOf(db, schoolId, of.by), await actorOf(db, schoolId, s.principal)];
  const { id } = await enterCase(squad, caseEnterSchema.parse({ kind: "RAGGING", receivedHow: "SQUAD", receivedAt: hourAgo(6, "09:30"), incidentOn: dayFromNow(-7), text, people: complained(of.complainant, of.about) }));
  const [asHead, asSquad] = [stepsAs(head, id), stepsAs(squad, id)];
  if (of.crime) await asHead("POLICE_REPORT", 6, "15:00", `${mark}Reported at the police station by letter.`);
  else await asHead("NO_CRIME_SHOWN", 6, "15:00", `${mark}Nobody was touched, threatened or made to pay; the complaint shows no crime.`);
  await asHead("DISTRICT_TOLD", 5, "11:00");
  await asHead("UNIVERSITY_TOLD", 5, "11:15");
  await asSquad("SQUAD_REPORT", 4, "17:00", `${mark}The squad spoke to the hostel's rooms on the ground floor; three students saw the bags carried.`);
  await asSquad("COPY_SENT", 4, "17:15", `${mark}You are said to have made a first-year student carry bags from the hostel to the gate on three evenings.`);
  await asSquad("HEARING_NOTICE", 4, "17:30");
  const sat = (await db.committeeMember.findMany({ where: { schoolId, committee: { kind: "ANTI_RAGGING" }, confirmedAt: { not: null }, leftAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } })).map((m) => m.id);
  await asSquad("HEARING", 2, "11:00", `${mark}Both students were heard, one after the other.`, sat);
  await asSquad("INQUIRY_ENDED", 1, "16:00");
  await enterFinding(squad, id, { finding: "PROVED", note: `${mark}The student complained of said that it was so, and was sorry.` });
  const order = await proposeOrder(caseDoor(squad), id, caseOrderProposeSchema.parse({ partyId: await partyOf(db, id), actionCode: "REPRESENTING_DEBARRED", reasons: `${mark}Not to represent the college at the inter-college events of this session.` }));
  await decideOrder(caseDoor(head), id, order.id, caseOrderDecideSchema.parse({ approve: true, inNameOf: "ARC", reasons: `${mark}The committee agreed; the squad's evening round now takes in the gate.`, memberIds: sat }));
  return true;
}

/** Messages that went on after a no: before the internal committee, inside the inquiry's days, or settled as the complainant wished. */
async function harassment(db: PrismaClient, s: SampleCollege, of: SampleCases["harassment"]): Promise<boolean> {
  const { schoolId, mark } = s;
  const text = `${mark}He went on sending me messages about meeting outside the college after I had asked him twice to stop.`;
  if (await stands(db, schoolId, text)) return false;
  const presiding = await actorOf(db, schoolId, of.by);
  const { id } = await enterCase(presiding, caseEnterSchema.parse({ kind: "HARASSMENT", receivedHow: "PAPER", receivedAt: hourAgo(12, "10:00"), incidentOn: dayFromNow(-20), text, people: complained(of.complainant, of.about) }));
  const step = stepsAs(presiding, id);
  await step("COPY_SENT", 10, "12:00");
  await step("COPY_RECEIVED", 9, "12:00");
  if (of.settled) {
    await step("CONCILIATION_ASKED", 8, "10:00", `${mark}Asked for by the complainant in writing.`);
    await step("CONCILIATION_SETTLED", 3, "15:00", `${mark}He apologised in writing and will not write to her again. No money was part of it.`);
    await enterFinding(presiding, id, { finding: "SETTLED", note: `${mark}Both have a copy of what was settled.` });
    return true;
  }
  await step("REPLY", 4, "13:00", `${mark}He says that he took the first message for a joke and wrote no more after the second.`);
  await step("INQUIRY_BEGUN", 3, "11:00");
  await step("HEARING_NOTICE", 2, "11:00", `${mark}Both are asked to come on the committee's next day.`);
  return true;
}

/** A notice, the student's own answer, a hearing, and a warning that the office proposed and the principal gave. */
async function discipline(db: PrismaClient, s: SampleCollege, of: SampleCases["discipline"]): Promise<boolean> {
  const { schoolId, mark } = s;
  const charge = `${mark}Took calls in the library's silent room on three days after being asked not to.`;
  if ((await db.caseFile.count({ where: { schoolId, kind: "DISCIPLINE", charge } })) > 0) return false;
  const [office, head, student] = [await actorOf(db, schoolId, s.office), await actorOf(db, schoolId, s.principal), await actorOf(db, schoolId, of.student)];
  const { id } = await openDiscipline(office, { studentMembershipId: of.student, charge, incidentId: null, incidentOn: dayFromNow(-10), receivedAt: hourAgo(9, "10:00") });
  await stepsAs(office, id)("SHOW_CAUSE", 8, "10:30", `${mark}Say in writing why you took calls in the silent room after the librarian had asked you not to.`);
  await replyDiscipline(student, id, { text: `${mark}My phone was not on silent and I answered it. I am sorry, and will leave it in my bag.`, fileId: null });
  await addStep(office, id, caseStepSaveSchema.parse({ code: "HEARING", at: new Date().toISOString(), note: `${mark}The student and the librarian were heard at the office.` }));
  await enterFinding(office, id, { finding: "PROVED", note: "" });
  const order = await proposeOrder(caseDoor(office), id, caseOrderProposeSchema.parse({ partyId: await partyOf(db, id), actionCode: "WARNING", reasons: `${mark}A first matter, and admitted.` }));
  await decideOrder(caseDoor(head), id, order.id, caseOrderDecideSchema.parse({ approve: true, inNameOf: "PRINCIPAL", reasons: `${mark}A warning in writing is enough.` }));
  return true;
}

const partyOf = async (db: PrismaClient, caseId: string) => (await db.caseParty.findFirstOrThrow({ where: { caseId, part: "COMPLAINED_OF" }, select: { id: true } })).id;

/** The code and who signed it; a student left out has still to sign. How many signatures were made. */
export async function sampleConduct(db: PrismaClient, s: SampleCollege, signed: { inTheApp: string[]; onPaper: string[] }): Promise<number> {
  const { schoolId, year, mark } = s;
  const signedNow = () => db.conductDeclaration.count({ where: { schoolId } });
  return atADesk(async () => {
    const office = await actorOf(db, schoolId, s.office);
    // A college with a code of its own keeps it.
    let code = await db.conductCode.findFirst({ where: { schoolId, firstDay: { lte: todayIn() } }, orderBy: { version: "desc" }, select: { id: true } });
    code ??= await writeVersion(office, {
      firstDay: passed(`${year}-07-01`),
      text: [
        `${mark}1. Treat every student, teacher and member of staff with respect. Ragging and sexual harassment are forbidden, on the campus and off it.`,
        "2. Carry your identity card and show it when you are asked.",
        "3. Attend your classes, and tell your department when you cannot.",
        "4. Keep the library, the laboratories and the hostel as you would wish to find them.",
        "5. Use nothing in an examination that is not allowed there.",
        "6. Whoever breaks a rule is told so in writing and heard before anything is decided, and may appeal.",
      ].join("\n"),
      fileId: null,
    });
    const before = await signedNow();
    const has = async (id: string) => (await db.conductDeclaration.count({ where: { codeId: code.id, studentMembershipId: id } })) > 0;
    for (const id of signed.inTheApp) if (!(await has(id))) await signConduct(await actorOf(db, schoolId, id), code.id);
    const onPaper: string[] = [];
    for (const id of signed.onPaper) if (!(await has(id))) onPaper.push(id);
    if (onPaper.length) await markPaper(office, { codeId: code.id, studentMembershipIds: onPaper, signedOn: passed(`${year}-07-06`) });
    return (await signedNow()) - before;
  });
}
