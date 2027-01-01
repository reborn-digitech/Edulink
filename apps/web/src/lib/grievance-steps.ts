import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { z } from "zod";
import { academicYearOf, COMMITTEE_STAFF_ROLES, GRIEVANCE_APPEAL_DAYS, GRIEVANCE_COMMENTS_DAYS, OMBUDSPERSON_LIMIT_DAYS } from "@edulink/contracts";
import type { grievanceActionSchema, GrievanceStepCode, GrievanceStepView, Ombudsperson, ombudspersonSaveSchema } from "@edulink/contracts";
import { audit } from "./audit";
import { notNamedIn } from "./cases/access";
import { isComplaintKind } from "./cases/party";
import { holdersOf, lockYears } from "./closed-records";
import { ROLE_META, type Role } from "./constants";
import { addDaysToKey, dateKeyInZone, isoToDisplayDate, todayKey, zonedStartOfDay } from "./dates";
import { db } from "./db";
import { takeOwnUpload } from "./fresh-file";
import { ABOUT, benchesOf, type Bench } from "./grievance-bench";
import type { TranslationKey } from "./i18n/dictionary";
import { CONFIDENTIAL_COMPLAINTS } from "./iqac-confidential";
import { readJson } from "./json";
import { noticeDate, noticeWord } from "./notice-dates";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";
import { readStoredFile } from "./storage";
import { AccessError } from "./tenancy";

/**
 * THE STEPS OF AN ORDINARY COMPLAINT (24 December 2026): what a student and the college write to each other after it is
 * made, each with its day and none ever overwritten, and the appeal to the Ombudsperson as the office types it, since the
 * Ombudsperson sits at the university. What the grievance committee writes comes through the same `write`
 * (grievance-committee.ts). Never of harassment or ragging: those are cases (lib/cases), whose words this file
 * would show to the desk. `Grievance.response` stays the latest reply and `status` where the complaint stands; both change
 * only here, under the complaint's own lock. A wrong step is struck with its reason and stays in its place.
 */

export type Tx = typeof db;
export type Actor = { schoolId: string; userId: string; role: string; membershipId: string };
type Side = "STUDENT" | "COLLEGE" | "COMMITTEE";
const STEP = { id: true, code: true, at: true, forAt: true, note: true, fileId: true, membersJson: true, byUserId: true, createdAt: true, struckAt: true, struckReason: true } as const;
/** The steps as every reader takes them: in the order they were written. */
export const STEPS_READ = { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }], select: STEP };
type Step = { id: string; code: string; at: Date; forAt: Date | null; note: string; fileId: string | null; membersJson: string; byUserId: string; createdAt: Date; struckAt: Date | null; struckReason: string | null };
/** The complaint's own columns that its steps are read against. */
export const HEAD = { id: true, kind: true, status: true, filedAt: true, dueOn: true, response: true, ombudspersonNote: true, acknowledgedAt: true, resolvedAt: true, escalatedAt: true, decidedByUserId: true, againstIdsJson: true, by: { select: { userId: true } } } as const;
type Head = { id: string; kind: string; status: string; filedAt: Date; dueOn: string; response: string; ombudspersonNote: string; acknowledgedAt: Date | null; resolvedAt: Date | null; escalatedAt: Date | null; decidedByUserId: string | null; againstIdsJson: string | null; by: { userId: string } | null };

/* Reading ---------------------------------------------------------------------- */

export const waiting = (g: Pick<Head, "status">) => g.status === "OPEN" || g.status === "ACKNOWLEDGED";
export const standing = <S extends Pick<Step, "struckAt">>(steps: readonly S[]) => steps.filter((s) => !s.struckAt);
const isDecision = (g: Pick<Head, "resolvedAt">, s: Pick<Step, "code" | "at" | "struckAt">) => (s.code === "REPLY" || s.code === "REPORT") && !s.struckAt && g.resolvedAt !== null && s.at.getTime() === g.resolvedAt.getTime();
const OF_STUDENT: readonly string[] = ["WITHDRAWN", "ADDED", "ANSWERED", "REPRESENTATIVE"];
const OF_COMMITTEE: readonly string[] = ["HEARING_NOTICE", "HEARING", "REPORT", "COPY_SENT"];
/** An appeal may be the student's or sent by the office, and a question the office's or the committee's, whose steps hold a member in `membersJson`; every other step has one side. */
const sideOf = (s: Pick<Step, "code" | "byUserId" | "membersJson">, student: readonly string[]): Side =>
  OF_STUDENT.includes(s.code) || (s.code === "APPEAL" && student.includes(s.byUserId)) ? "STUDENT" : OF_COMMITTEE.includes(s.code) || s.membersJson !== "[]" ? "COMMITTEE" : "COLLEGE";
/** The question that still waits: the last one that nothing has answered since. */
const openQuestion = (g: Pick<Head, "status">, steps: readonly Step[]): Step | null => {
  if (!waiting(g)) return null;
  const last = standing(steps).filter((s) => s.code === "ASKED" || s.code === "ANSWERED").at(-1);
  return last?.code === "ASKED" ? last : null;
};

/** Whoever wrote a step may strike it while nothing rests on it: an order carried out, an appeal already heard, a question answered. A withdrawal can be taken back until the day the committee had, as its days ran on meanwhile. */
function mayTakeBack(g: Head, steps: readonly Step[], s: Step, by: Side, student: readonly string[], today: string): boolean {
  if (s.struckAt || sideOf(s, student) !== by) return false;
  const has = (code: GrievanceStepCode) => standing(steps).some((x) => x.code === code);
  const appealed = g.status === "ESCALATED";
  switch (s.code) {
    case "ADDED":
    case "ANSWERED":
    case "REPRESENTATIVE":
    case "COMMENTS":
    case "HEARING":
      return waiting(g);
    // A notice that a hearing has followed is part of it.
    case "HEARING_NOTICE":
      return waiting(g) && !standing(steps).some((x) => x.code === "HEARING" && x.createdAt >= s.createdAt);
    case "REPORT":
      return isDecision(g, s) && g.status === "RESOLVED";
    // One typed by hand; the copy on the student's own page has no words and stands.
    case "COPY_SENT":
      return g.status === "RESOLVED" && s.note !== "";
    case "ASKED":
      return openQuestion(g, steps)?.id === s.id;
    case "REPLY":
      return isDecision(g, s) ? g.status === "RESOLVED" : waiting(g);
    case "WITHDRAWN":
      return g.status === "WITHDRAWN" && today <= g.dueOn;
    case "APPEAL":
      return appealed && !has("APPEAL_HEARING") && !has("APPEAL_ORDER");
    case "APPEAL_HEARING":
      return appealed && !has("APPEAL_ORDER");
    case "APPEAL_ORDER":
      return appealed && !has("COMPLIED");
    case "COMPLIED":
      return appealed;
    default:
      return false;
  }
}

/** The accounts of whoever complained: their own, and one of theirs that was joined to it since. */
export async function accountsOf(people: readonly (string | undefined)[], client: Tx = db): Promise<Map<string, string[]>> {
  const ids = [...new Set(people.filter((p): p is string => Boolean(p)))];
  const joined = ids.length ? await client.user.findMany({ where: { mergedIntoUserId: { in: ids } }, select: { id: true, mergedIntoUserId: true } }) : [];
  return new Map(ids.map((id) => [id, [id, ...joined.filter((u) => u.mergedIntoUserId === id).map((u) => u.id)]]));
}

/** The day by which the student may appeal: fifteen days from the decision. Null while there is none. */
const appealByOf = (g: Pick<Head, "status" | "resolvedAt">, zone: string): string | null => (g.status === "RESOLVED" && g.resolvedAt ? addDaysToKey(dateKeyInZone(g.resolvedAt, zone), GRIEVANCE_APPEAL_DAYS) : null);
const appealedOnOf = (g: Head, steps: readonly Step[], zone: string): string => {
  const at = standing(steps).filter((s) => s.code === "APPEAL").at(-1)?.at ?? g.escalatedAt;
  return dateKeyInZone(at ?? g.filedAt, zone);
};
const versionOf = (g: Pick<Head, "status">, steps: readonly Step[]): string => createHash("sha256").update(JSON.stringify([g.status, steps.map((s) => [s.id, s.struckAt !== null])])).digest("hex").slice(0, 24);

type Reader = {
  zone: string;
  now: Date;
  /** The quality cell reads the words and opens no paper of a complaint. */
  for: Side | "CELL";
  /** Who works it (grievance-bench.ts). */
  bench?: Bench;
  /** The names of the members who sat (`satNames`). */
  sat?: ReadonlyMap<string, string>;
};
/** What the student's page and the desk show of a complaint beyond its own columns. */
export function stepsOf(g: Head, steps: readonly Step[], accounts: Map<string, string[]>, { zone, now, for: reader, bench, sat }: Reader) {
  const today = todayKey(zone, now);
  const student = g.by ? (accounts.get(g.by.userId) ?? [g.by.userId]) : [];
  const day = (d: Date) => dateKeyInZone(d, zone);
  const lines: GrievanceStepView[] = steps.map((s) => {
    const minutes = s.forAt ? Math.round((s.forAt.getTime() - zonedStartOfDay(day(s.forAt), zone).getTime()) / 60_000) : 0;
    return {
      id: s.id,
      code: s.code,
      side: sideOf(s, student),
      on: day(s.at),
      forOn: s.forAt ? day(s.forAt) : null,
      forTime: minutes > 0 ? `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}` : null,
      // Taken back, its words and its paper are nobody's to read.
      note: s.struckAt ? "" : s.note,
      paper: !s.struckAt && s.fileId !== null && reader !== "CELL",
      decision: isDecision(g, s),
      ...(!s.struckAt && (s.code === "HEARING" || s.code === "REPORT") ? { sat: readJson<string[]>(s.membersJson, []).flatMap((id) => sat?.get(id) ?? []) } : {}),
      struck: s.struckAt ? { on: day(s.struckAt), reason: s.struckReason ?? "" } : null,
      canTakeBack: reader !== "CELL" && mayTakeBack(g, steps, s, reader, student, today),
    };
  });
  // From before the steps were kept: the reply and the appeal as the complaint's own columns hold them.
  const old = (code: "REPLY" | "APPEAL", at: Date, note: string, decision: boolean): GrievanceStepView => ({ id: null, code, side: "COLLEGE", on: day(at), forOn: null, forTime: null, note, paper: false, decision, struck: null, canTakeBack: false });
  const before = [
    ...(g.response && !steps.some((s) => s.code === "REPLY" || s.code === "REPORT") ? [old("REPLY", g.resolvedAt ?? g.acknowledgedAt ?? g.filedAt, g.response, g.resolvedAt !== null)] : []),
    ...(g.escalatedAt && !steps.some((s) => s.code === "APPEAL") ? [old("APPEAL", g.escalatedAt, g.ombudspersonNote, false)] : []),
  ];
  const last = (code: GrievanceStepCode) => standing(steps).filter((s) => s.code === code).at(-1);
  const question = openQuestion(g, steps);
  const appealBy = appealByOf(g, zone);
  const withdrawn = last("WITHDRAWN");
  const [order, complied] = [last("APPEAL_ORDER"), last("COMPLIED")];
  const appealDue = addDaysToKey(appealedOnOf(g, steps, zone), OMBUDSPERSON_LIMIT_DAYS);
  return {
    steps: [...before, ...lines],
    withdrawnOn: g.status === "WITHDRAWN" && withdrawn ? day(withdrawn.at) : null,
    question: question ? { text: question.note, answerBy: question.forAt ? day(question.forAt) : null } : null,
    appeal: g.status === "ESCALATED" ? { dueOn: appealDue, late: !order && appealDue < today, orderOn: order ? day(order.at) : null, compliedOn: complied ? day(complied.at) : null } : null,
    open: waiting(g),
    committeeSits: bench?.decides ?? false,
    mayAppeal: g.status === "RESOLVED" ? appealBy === null || today <= appealBy : waiting(g) && g.dueOn < today,
    appealBy,
    version: versionOf(g, steps),
  };
}
/** The college's comments to the committee that sits, against their fifteen days; nothing where no committee works it. */
export function commentsOf(g: Head, steps: readonly Step[], bench: Bench | undefined, zone: string, now: Date) {
  const sent = standing(steps).find((s) => s.code === "COMMENTS");
  if (!sent && (!bench?.decides || !waiting(g))) return {};
  const dueOn = addDaysToKey(dateKeyInZone(g.filedAt, zone), GRIEVANCE_COMMENTS_DAYS);
  const sentOn = sent ? dateKeyInZone(sent.at, zone) : null;
  return { comments: { dueOn, sentOn, late: (sentOn ?? todayKey(zone, now)) > dueOn } };
}
/** An installed phone knows four states and refuses a fifth, so a withdrawn complaint is sent as decided, with its day beside it. */
export const statusSent = (status: string): string => (status === "WITHDRAWN" ? "RESOLVED" : status);

/* Writing ---------------------------------------------------------------------- */

export const gone = () => new AccessError("iqac.refuseNoItem", "NOT_FOUND");
export const no = (key: TranslationKey, vars?: Record<string, string>) => new RuleRefusal(key, 409, vars);
/** The same words from the same person within these minutes are one step: a button pressed twice, or a send tried again. */
const SENT_TWICE_MINUTES = 10;

type To = "OFFICE" | "COMMITTEE" | "STUDENT";
type Told = { to: To | readonly To[]; /** Accounts that read it before, and so hear nothing new. */ not?: ReadonlySet<string>; titleKey: TranslationKey; bodyKey?: TranslationKey; bodyVars?: Record<string, string> };
export type Work = { tx: Tx; g: Head; steps: Step[]; zone: string; now: Date; today: string; student: string[]; bench: Bench };
export type Done = { told?: Told | readonly Told[]; action: string; code: string } | null;
/** What the student writes is for whoever works the complaint. */
const READERS = ["OFFICE", "COMMITTEE"] as const;

/** One write of a complaint, under its lock: what it depends on is read inside, and whoever is concerned is told once it stands. */
export async function write(actor: Actor, id: string, as: Side, work: (w: Work) => Promise<Done>, years = false): Promise<void> {
  const mine = as === "STUDENT";
  const [found, school] = await Promise.all([
    db.grievance.findFirst({ where: { id, schoolId: actor.schoolId, ...(mine ? { byMembershipId: actor.membershipId } : {}) }, select: { kind: true, filedAt: true } }),
    db.school.findUniqueOrThrow({ where: { id: actor.schoolId }, select: { timezone: true } }),
  ]);
  // Whoever is named in a complaint is told nothing of it, by a refusal neither.
  if (!found || (as === "COMMITTEE" && isComplaintKind(found.kind)) || (!mine && (await notNamedIn(actor, [id])).length === 0)) throw gone();
  if (isComplaintKind(found.kind)) throw no(mine ? "iqac.refuseStepOfCase" : "voiceCase.refuseDesk");
  const zone = school.timezone;
  const now = new Date();
  const { done, by, bench } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    // The years first: sending a report takes them before it reads a complaint.
    if (years) await lockYears(tx, actor.schoolId, [academicYearOf(dateKeyInZone(found.filedAt, zone))]);
    await tx.$queryRaw`SELECT "id" FROM "Grievance" WHERE "id" = ${id} FOR UPDATE`;
    const g = await tx.grievance.findFirst({ where: { id, schoolId: actor.schoolId }, select: { ...HEAD, steps: STEPS_READ } });
    const bench = g && (await benchesOf(actor.schoolId, [g], now, tx)).get(id);
    // Named, or no longer on the committee, since the page was drawn.
    if (!g || !bench || (as === "COLLEGE" && bench.named.has(actor.userId)) || (as === "COMMITTEE" && !bench.free.some((m) => m.membershipId === actor.membershipId))) throw gone();
    const student = g.by ? ((await accountsOf([g.by.userId], tx)).get(g.by.userId) ?? []) : [];
    const done = await work({ tx, g, steps: g.steps, zone, now, today: todayKey(zone, now), student, bench });
    // Read again, as the student may just have said whom it is about.
    return { done, by: g.by, bench: (await benchesOf(actor.schoolId, [await tx.grievance.findUniqueOrThrow({ where: { id }, select: ABOUT })], now, tx)).get(id)! };
  });
  if (!done) return;
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: done.action, targetType: "Grievance", targetId: id, meta: as === "COLLEGE" ? { step: done.code } : { by: as.toLowerCase(), step: done.code } });
  if (!done.told) return;
  const office = (await officeOf(actor.schoolId)).filter((u) => !bench.named.has(u));
  for (const told of [done.told].flat() as Told[]) {
    const url = new Map<string, string>();
    const add = (users: readonly string[], page: string) => users.forEach((u) => url.has(u) || told.not?.has(u) || url.set(u, page));
    if (told.to.includes("STUDENT") && by) add([by.userId], "/student/voice");
    // What the committee writes is no news to the member who wrote it.
    const self = as === "COMMITTEE" ? [actor.userId] : [];
    if (told.to.includes("OFFICE")) add(office.filter((u) => !self.includes(u)), "/iqac/grievances");
    if (told.to.includes("COMMITTEE")) add(bench.free.map((m) => m.userId).filter((u) => !self.includes(u)), COMMITTEE_PAGE);
    for (const [userId, page] of url) await notify({ userId, schoolId: actor.schoolId, kind: "SYSTEM", titleKey: told.titleKey, ...(told.bodyKey ? { bodyKey: told.bodyKey, bodyVars: told.bodyVars } : {}), url: page });
  }
}
export const COMMITTEE_PAGE = "/iqac/grievances/committee";
/** The accounts of the office and the head. */
export const officeOf = async (schoolId: string, client: Tx = db): Promise<string[]> => [...new Set((await client.membership.findMany({ where: { schoolId, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null }, select: { userId: true } })).map((m) => m.userId))];

export const twice = ({ steps, now }: Work, actor: Actor, code: GrievanceStepCode, note: string, on?: (s: Step) => boolean) =>
  steps.some((s) => !s.struckAt && s.code === code && s.note === note && s.byUserId === actor.userId && now.getTime() - s.createdAt.getTime() < SENT_TWICE_MINUTES * 60_000 && (!on || on(s)));
type NewStep = { code: GrievanceStepCode; note: string; at?: Date; forAt?: Date | null; fileId?: string | null; /** The members of the committee: who sat, or who asked. */ members?: readonly string[] };
export async function put({ tx, g, now }: Work, actor: Actor, s: NewStep): Promise<void> {
  // The step keeps the members' places on the list and no name: while it is written nobody takes one of them off, gives
  // one another name or removes the committee (committee-members.ts `hold`), and whoever waited here finds them gone.
  if (s.members?.length) {
    await tx.$queryRaw`SELECT c."id" FROM "Committee" c WHERE c."id" IN (SELECT m."committeeId" FROM "CommitteeMember" m WHERE m."id" IN (${Prisma.join([...s.members])})) ORDER BY c."id" FOR SHARE`;
    if ((await tx.committeeMember.count({ where: { schoolId: actor.schoolId, id: { in: [...s.members] } } })) !== new Set(s.members).size) throw new RuleRefusal("iqac.refuseMemberChanged", 409);
  }
  const fileId = s.fileId ? await takeOwnUpload(actor, s.fileId, null, tx) : null;
  await tx.grievanceStep.create({ data: { schoolId: actor.schoolId, grievanceId: g.id, code: s.code, at: s.at ?? now, forAt: s.forAt ?? null, note: s.note, fileId, membersJson: JSON.stringify(s.members ?? []), byUserId: actor.userId, createdAt: now }, select: { id: true } });
}
/** The complaint's own columns, in one place for every step. */
export const set = ({ tx, g }: Pick<Work, "tx" | "g">, data: Partial<Omit<Head, "id" | "kind" | "by" | "filedAt" | "dueOn">>) => tx.grievance.update({ where: { id: g.id }, data, select: { id: true } });
const stateBefore = (g: Pick<Head, "resolvedAt" | "acknowledgedAt">) => (g.resolvedAt ? "RESOLVED" : g.acknowledgedAt ? "ACKNOWLEDGED" : "OPEN");
/** Why nothing more is written to a complaint that waits no longer. */
export const closedWhy = (g: Pick<Head, "status">): TranslationKey => (g.status === "WITHDRAWN" ? "iqac.refuseWithdrawn" : g.status === "ESCALATED" ? "iqac.refuseWithOmbudsperson" : "iqac.refuseGrievanceClosed");

/** The same, said to the student, who enters no hearing and no order. */
const closedToStudent = (g: Pick<Head, "status">): TranslationKey => (g.status === "ESCALATED" ? "iqac.refuseWithdrawAppealed" : closedWhy(g));
/** Why a step stays. What the student wrote on a decided complaint rests under a report that is not theirs to take back. */
function whyStays(g: Pick<Head, "status">, s: Pick<Step, "code">, by: Side): TranslationKey {
  if (s.code === "WITHDRAWN") return "iqac.refuseReopenLate";
  if (s.code.startsWith("APPEAL") || s.code === "COMPLIED") return "iqac.refuseTakeBack";
  if (g.status === "ESCALATED" || g.status === "WITHDRAWN") return by === "STUDENT" ? closedToStudent(g) : closedWhy(g);
  return by === "STUDENT" && g.status === "RESOLVED" ? "iqac.refuseTakeBackDecided" : "iqac.refuseTakeBack";
}

/** The student takes an undecided complaint back: it is no longer due, and counts as neither late nor settled. */
export async function withdrawComplaint(actor: Actor, id: string, note: string): Promise<void> {
  await write(actor, id, "STUDENT", async (w) => {
    if (w.g.status === "WITHDRAWN") return null;
    if (!waiting(w.g)) throw no(w.g.status === "RESOLVED" ? "iqac.refuseWithdrawDecided" : "iqac.refuseWithdrawAppealed");
    await put(w, actor, { code: "WITHDRAWN", note });
    await set(w, { status: "WITHDRAWN" });
    return { action: "iqac.grievance.withdraw", code: "WITHDRAWN", told: { to: READERS, titleKey: "iqac.notifyGrievanceWithdrawn" } };
  });
}

/** More facts, a paper, the answer to a question, or who speaks for the student at a hearing. */
export async function addToComplaint(actor: Actor, id: string, input: { text: string; fileId: string | null; answer: boolean; representative?: boolean }): Promise<void> {
  await write(actor, id, "STUDENT", async (w) => {
    // The same words with the paper that was forgotten the first time are something new.
    const same = (s: Step) => !input.fileId || s.fileId !== null;
    if (input.representative ? twice(w, actor, "REPRESENTATIVE", input.text, same) : twice(w, actor, "ADDED", input.text, same) || twice(w, actor, "ANSWERED", input.text, same)) return null;
    if (!waiting(w.g)) throw no(w.g.status === "RESOLVED" ? "iqac.refuseAddDecided" : closedToStudent(w.g));
    // The question may have been taken back meanwhile: what was written is kept all the same.
    const code = input.representative ? "REPRESENTATIVE" : input.answer && openQuestion(w.g, w.steps) ? "ANSWERED" : "ADDED";
    await put(w, actor, { code, note: input.text, fileId: input.fileId });
    if (code === "REPRESENTATIVE") return { action: "iqac.grievance.representative", code, told: { to: READERS, titleKey: "iqac.notifyRepresentative" } };
    return { action: code === "ANSWERED" ? "iqac.grievance.answer" : "iqac.grievance.add", code, told: { to: READERS, titleKey: code === "ANSWERED" ? "iqac.notifyGrievanceAnswered" : "iqac.notifyGrievanceAdded" } };
  });
}

/** Whom the student says it is about: from now on they read nothing of it, and the committee's other members work it. It can be put right until the complaint is decided. */
export async function sayWhomAbout(actor: Actor, id: string, against: string): Promise<void> {
  await write(actor, id, "STUDENT", async (w) => {
    if (w.g.againstIdsJson === against) return null;
    if (!waiting(w.g)) throw no(closedToStudent(w.g));
    // Only whoever could not read it until now hears of it.
    const before = new Set([...w.bench.free.map((m) => m.userId), ...(await officeOf(actor.schoolId, w.tx)).filter((u) => !w.bench.named.has(u))]);
    await set(w, { againstIdsJson: against });
    return { action: "iqac.grievance.about", code: "ABOUT", told: { to: READERS, not: before, titleKey: "iqac.notifyGrievanceTitle", bodyKey: "iqac.notifyGrievanceBody", bodyVars: { due: w.g.dueOn } } };
  });
}

/** The student's appeal to the Ombudsperson: once the committee's day is past, or within fifteen days of its decision. */
export async function appealComplaint(actor: Actor, id: string, note: string): Promise<void> {
  await write(actor, id, "STUDENT", async (w) => {
    const { g, today, zone, now } = w;
    if (g.status === "ESCALATED") return null;
    if (g.status === "WITHDRAWN") throw no("iqac.refuseWithdrawn");
    const by = appealByOf(g, zone);
    if (by && today > by) throw no("iqac.refuseAppealLate", { date: isoToDisplayDate(by) });
    if (waiting(g) && g.dueOn >= today) throw no("iqac.refuseEscalateEarly", { due: isoToDisplayDate(g.dueOn) });
    await put(w, actor, { code: "APPEAL", note });
    await set(w, { status: "ESCALATED", escalatedAt: now, ombudspersonNote: note });
    return { action: "iqac.grievance.escalate", code: "APPEAL", told: { to: "OFFICE", titleKey: "iqac.notifyGrievanceAppealed", bodyKey: "iqac.notifyGrievanceAppealedBody", bodyVars: { date: noticeDate(addDaysToKey(today, OMBUDSPERSON_LIMIT_DAYS), "plain") } } };
  });
}

/** Strikes one's own step and puts the complaint back to where it stood. */
export async function strike(w: Work, actor: Actor, by: Side, stepId: string, reason: string): Promise<Done> {
  const { tx, g, steps, student, today, zone, now } = w;
  const s = steps.find((x) => x.id === stepId);
  if (!s || sideOf(s, student) !== by) throw gone();
  if (s.struckAt) return null;
  if (!mayTakeBack(g, steps, s, by, student, today)) throw no(whyStays(g, s, by));
  if (isDecision(g, s)) {
    const [h] = (await holdersOf(actor.schoolId, tx))(dateKeyInZone(g.filedAt, zone), s.createdAt);
    if (h) throw no("iqac.refuseDecisionCounted", { year: h.kind === "AQAR" ? h.year : h.years });
  }
  await tx.grievanceStep.update({ where: { id: s.id }, data: { struckAt: now, struckByUserId: actor.userId, struckReason: reason }, select: { id: true } });
  if (s.code === "REPLY" || s.code === "REPORT") {
    // The copy was of the report that is taken back.
    if (s.code === "REPORT") await tx.grievanceStep.updateMany({ where: { grievanceId: g.id, schoolId: actor.schoolId, code: "COPY_SENT", struckAt: null }, data: { struckAt: now, struckByUserId: actor.userId, struckReason: reason } });
    const left = standing(steps).filter((x) => x.code === "REPLY" && x.id !== s.id);
    await set(w, { status: left.length ? "ACKNOWLEDGED" : "OPEN", response: left.at(-1)?.note ?? "", decidedByUserId: left.at(-1)?.byUserId ?? null, acknowledgedAt: left[0]?.at ?? null, resolvedAt: null });
  } else if (s.code === "WITHDRAWN") await set(w, { status: stateBefore(g) });
  else if (s.code === "APPEAL") await set(w, { status: stateBefore(g), escalatedAt: null, ombudspersonNote: "" });
  if (by !== "STUDENT") {
    const student: Told = { to: "STUDENT", titleKey: "iqac.notifyStepTakenBack" };
    return { action: "iqac.grievance.takeBack", code: s.code, told: by === "COMMITTEE" ? [student, { to: READERS, titleKey: "iqac.notifyCommitteeTookBack" }] : s.code === "COMMENTS" ? [student, { to: "COMMITTEE", titleKey: "iqac.notifyCommentsTakenBack" }] : student };
  }
  const told: Told = { to: s.code === "APPEAL" ? "OFFICE" : READERS, titleKey: s.code === "WITHDRAWN" ? "iqac.notifyGrievanceReopened" : s.code === "APPEAL" ? "iqac.notifyAppealTakenBack" : "iqac.notifyWordsTakenBack" };
  return { action: "iqac.grievance.takeBack", code: s.code, told };
}
export const takeBackMyStep = (actor: Actor, id: string, stepId: string, note: string): Promise<void> => write(actor, id, "STUDENT", (w) => strike(w, actor, "STUDENT", stepId, note));

const AUDITED = { ACKNOWLEDGE: "acknowledge", RESOLVE: "resolve", ESCALATE: "escalate", ASK: "ask", APPEAL_HEARING: "hearing", APPEAL_ORDER: "order", COMPLIED: "complied", COMMENTS: "comments" } as const;
/** What the office or the head writes. */
export async function workComplaint(actor: Actor, id: string, input: z.infer<typeof grievanceActionSchema>): Promise<void> {
  const { action, note } = input;
  await write(
    actor,
    id,
    "COLLEGE",
    async (w) => {
      const { g, steps, today, zone, now } = w;
      if (action === "TAKE_BACK") return strike(w, actor, "COLLEGE", input.stepId ?? "", note);
      const code: GrievanceStepCode = action === "ACKNOWLEDGE" || action === "RESOLVE" ? "REPLY" : action === "ESCALATE" ? "APPEAL" : action === "ASK" ? "ASKED" : action;
      // The day and hour that the step names: of a question by when to answer, of a hearing when it is.
      const [hour = 0, minute = 0] = (input.time ?? "").split(":").map(Number);
      const forAt = !input.on ? null : code === "ASKED" ? zonedStartOfDay(input.on, zone) : code === "APPEAL_HEARING" ? new Date(zonedStartOfDay(input.on, zone).getTime() + (hour * 60 + minute) * 60_000) : null;
      // The same words with another day, or with a paper the first had not, are not the same button pressed twice.
      const same = (s: Step) =>
        code === "REPLY"
          ? isDecision(g, s) === (action === "RESOLVE")
          : (s.fileId !== null || !input.fileId) && (code === "APPEAL_ORDER" || code === "COMPLIED" ? dateKeyInZone(s.at, zone) === input.on : s.forAt?.getTime() === forAt?.getTime());
      if (twice(w, actor, code, note, same)) return null;
      // The student may have written since the page was drawn: nobody decides on words they have not seen.
      if (input.version && input.version !== versionOf(g, steps)) throw no("iqac.refuseGrievanceChanged");
      // The rules give the decision to the committee: where one sits, the office and the head write to it and do not decide in its place.
      const theirs = w.bench.decides && waiting(g);
      if (theirs && (action === "RESOLVE" || (action === "ESCALATE" && g.dueOn >= today))) throw no(action === "RESOLVE" ? "iqac.refuseCommitteeDecides" : "iqac.refuseCommitteeHasTime", { due: isoToDisplayDate(g.dueOn) });
      if (action === "COMMENTS") {
        if (!waiting(g)) throw no(closedWhy(g));
        if (!theirs) throw no(w.bench.asked ? "iqac.refuseNoCommitteeSits" : "iqac.refuseAboutNotAsked");
        await put(w, actor, { code, note, fileId: input.fileId });
        return { action: "iqac.grievance.comments", code, told: { to: ["STUDENT", "COMMITTEE"], titleKey: "iqac.notifyGrievanceComments" } };
      }
      const done = (titleKey: TranslationKey, body?: Pick<Told, "bodyKey" | "bodyVars">): Done => ({ action: `iqac.grievance.${AUDITED[action]}`, code, told: { to: "STUDENT", titleKey, ...body } });

      if (action === "ESCALATE") {
        if (g.status === "WITHDRAWN" || g.status === "ESCALATED") throw no(closedWhy(g));
        await put(w, actor, { code, note });
        await set(w, { status: "ESCALATED", escalatedAt: now, ombudspersonNote: note, decidedByUserId: actor.userId });
        return done("iqac.notifyGrievanceEscalated");
      }
      if (code === "REPLY" || code === "ASKED") {
        if (!waiting(g)) throw no(closedWhy(g));
        if (code === "ASKED") {
          if (!g.by) throw no("iqac.refuseNobodyToAsk");
          if (input.on && input.on < today) throw new RuleRefusal("iqac.refuseAnswerPast", 422, undefined, "on");
          await put(w, actor, { code, note, forAt });
          return done("iqac.notifyGrievanceAsked", input.on ? { bodyKey: "iqac.notifyAnswerBy", bodyVars: { date: noticeDate(input.on, "plain") } } : {});
        }
        // A reply from before the steps were kept stands nowhere else, and this one takes its place in the column.
        if (g.response && !steps.some((s) => s.code === "REPLY" || s.code === "REPORT")) {
          const at = g.acknowledgedAt ?? g.filedAt;
          await w.tx.grievanceStep.create({ data: { schoolId: actor.schoolId, grievanceId: g.id, code: "REPLY", at, note: g.response, byUserId: g.decidedByUserId ?? actor.userId, createdAt: at }, select: { id: true } });
        }
        await put(w, actor, { code, note });
        await set(w, { response: note, decidedByUserId: actor.userId, ...(action === "RESOLVE" ? { status: "RESOLVED", resolvedAt: now } : { status: "ACKNOWLEDGED", acknowledgedAt: g.acknowledgedAt ?? now }) });
        return done(action === "RESOLVE" ? "iqac.notifyGrievanceResolved" : g.status === "OPEN" ? "iqac.notifyGrievanceAck" : "iqac.notifyGrievanceReply");
      }

      // What follows an appeal, as the office reads it in the Ombudsperson's papers.
      if (g.status !== "ESCALATED") throw no("iqac.refuseNoAppeal");
      const { on } = input;
      if (!on) throw new RuleRefusal("refusal.required", 422, undefined, "on");
      const order = standing(steps).filter((s) => s.code === "APPEAL_ORDER").at(-1);
      if (action === "COMPLIED") {
        if (!order) throw no("iqac.refuseNoOrder");
        if (standing(steps).some((s) => s.code === "COMPLIED")) throw no("iqac.refuseCompliedAlready");
      } else if (order) throw no("iqac.refuseOrderStands");
      if (action !== "APPEAL_HEARING" && on > today) throw new RuleRefusal("approvals.refuseAhead", 422, undefined, "on");
      const from = action === "COMPLIED" ? dateKeyInZone(order!.at, zone) : appealedOnOf(g, steps, zone);
      if (on < from) throw new RuleRefusal(action === "COMPLIED" ? "iqac.refuseBeforeOrder" : "iqac.refuseBeforeAppeal", 422, { date: isoToDisplayDate(from) }, "on");
      await put(w, actor, { code, note, at: on < today ? zonedStartOfDay(on, zone) : now, fileId: input.fileId, forAt });
      return done(action === "APPEAL_HEARING" ? "iqac.notifyAppealHearing" : action === "APPEAL_ORDER" ? "iqac.notifyAppealOrder" : "iqac.notifyAppealComplied", action === "APPEAL_HEARING" ? { bodyKey: "iqac.notifyAppealHearingBody", bodyVars: { date: noticeDate(on, "plain") } } : {});
    },
    action === "TAKE_BACK",
  );
}

/** The paper of one step: for the student whose complaint it is, for the members of the committee who work it, and for the office and the head, never of a complaint about them. */
export async function stepPaper(actor: Actor, id: string, stepId: string) {
  const s = await db.grievanceStep.findFirst({ where: { id: stepId, schoolId: actor.schoolId, struckAt: null, fileId: { not: null }, grievance: { is: { id, ...(actor.role === "STUDENT" ? { byMembershipId: actor.membershipId } : {}) } } }, select: { fileId: true, grievance: { select: { kind: true, ...ABOUT } } } });
  if (!s?.fileId || isComplaintKind(s.grievance.kind)) throw gone();
  if (actor.role !== "STUDENT") {
    const bench = (await benchesOf(actor.schoolId, [s.grievance])).get(id)!;
    const office = actor.role === "ADMIN" || actor.role === "PRINCIPAL";
    if (bench.named.has(actor.userId) || (!office && !bench.free.some((m) => m.membershipId === actor.membershipId))) throw gone();
  }
  const file = await readStoredFile(s.fileId);
  if (!file) throw gone();
  return file;
}

/* The Ombudsperson ------------------------------------------------------------- */

const personVersion = (raw: string | null | undefined) => createHash("sha256").update(raw ?? "").digest("hex").slice(0, 24);
/** To whom a student of this college may appeal, as the office typed it; the university appoints them. */
export async function ombudspersonOf(schoolId: string, client: Tx = db): Promise<{ ombudsperson: Ombudsperson | null; version: string }> {
  const raw = (await client.collegeOfficeSettings.findUnique({ where: { schoolId }, select: { ombudspersonJson: true } }))?.ombudspersonJson;
  const o = readJson<Partial<Ombudsperson> | null>(raw, null);
  return { ombudsperson: o?.name ? { name: o.name, contact: o.contact ?? "", university: o.university ?? "", termFrom: o.termFrom ?? null, termTo: o.termTo ?? null } : null, version: personVersion(raw) };
}
export async function writeOmbudsperson(actor: Actor, input: z.infer<typeof ombudspersonSaveSchema>): Promise<{ ombudsperson: Ombudsperson | null; version: string }> {
  const { version, ...o } = input;
  const empty = !o.name && !o.contact && !o.university;
  if (!empty) for (const field of ["name", "contact", "university"] as const) if (!o[field]) throw new RuleRefusal("refusal.required", 422, undefined, field);
  if (o.termFrom && o.termTo && o.termTo < o.termFrom) throw new RuleRefusal("iqac.refuseTermOrder", 422, undefined, "termTo");
  const next = empty ? null : JSON.stringify({ name: o.name, contact: o.contact, university: o.university, ...(o.termFrom ? { termFrom: o.termFrom } : {}), ...(o.termTo ? { termTo: o.termTo } : {}) });
  const changed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`ombudsperson:${actor.schoolId}`}))`;
    const was = await ombudspersonOf(actor.schoolId, tx);
    if (was.version === personVersion(next)) return false;
    if (version && version !== was.version) throw no("iqac.refuseOmbudspersonChanged");
    await tx.collegeOfficeSettings.upsert({ where: { schoolId: actor.schoolId }, create: { schoolId: actor.schoolId, ombudspersonJson: next, updatedByUserId: actor.userId }, update: { ombudspersonJson: next, updatedByUserId: actor.userId }, select: { schoolId: true } });
    return true;
  });
  if (changed) await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.ombudsperson.save", targetType: "School", targetId: actor.schoolId, meta: { taken: empty } });
  return ombudspersonOf(actor.schoolId);
}

/**
 * A MEMBER IS CONFIRMED WHILE COMPLAINTS WAIT (29 December 2026). The student said whom it is about from the names of that
 * day, and this person may not have been among them: each student with a complaint that the committee works hears once who
 * can now read it, and that they can still say it is about them. Not where it names the new member, or whoever confirmed
 * them: such a seat reads nothing of it. Nor where the person sat already when it was made, as the student had them on the
 * list, or was told of them since: a next term or a longer one makes nobody new.
 */
export async function tellOfNewMember(actor: { schoolId: string; userId: string }, memberId: string): Promise<void> {
  const { schoolId } = actor;
  const seat = await db.committeeMember.findFirst({ where: { id: memberId, schoolId, committee: { kind: "GRIEVANCE" }, confirmedAt: { not: null }, leftAt: null, member: { status: "ACTIVE", leftAt: null, role: { in: [...COMMITTEE_STAFF_ROLES] } } }, select: { member: { select: { userId: true, role: true, user: { select: { name: true, preferredName: true } } } } } });
  const member = seat?.member;
  if (!member) return;
  const rows = await db.grievance.findMany({ where: { schoolId, committeeKind: "GRIEVANCE", kind: { notIn: [...CONFIDENTIAL_COMPLAINTS] }, status: { in: ["OPEN", "ACKNOWLEDGED"] }, againstIdsJson: { not: null }, by: { status: "ACTIVE", leftAt: null } }, orderBy: [{ filedAt: "asc" }, { id: "asc" }], select: { ...ABOUT } });
  const benches = await benchesOf(schoolId, rows);
  const theirs = rows.filter((g) => g.by && !benches.get(g.id)!.named.has(member.userId) && !benches.get(g.id)!.named.has(actor.userId));
  if (theirs.length === 0) return;
  const zone = (await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
  const seats = new Map((await db.committeeMember.findMany({ where: { schoolId, committee: { kind: "GRIEVANCE" }, member: { userId: member.userId } }, select: { id: true, leftAt: true } })).map((s) => [s.id, s]));
  const [before, confirmed] = [
    await db.auditLog.findMany({ where: { schoolId, action: "iqac.grievance.newMember", targetId: { in: theirs.map((g) => g.id) } }, select: { targetId: true, meta: true } }),
    await db.auditLog.findMany({ where: { schoolId, action: "iqac.member.confirmed", targetId: { in: [...seats.keys()] } }, select: { targetId: true, meta: true } }),
  ];
  const told = new Set(before.filter((l) => seats.has(readJson<{ memberId?: string }>(l.meta, {}).memberId ?? "")).map((l) => l.targetId));
  const sat = (g: { filedAt: Date }) =>
    confirmed.some((l) => {
      const { from, until } = readJson<{ from?: string; until?: string }>(l.meta, {});
      const [on, left] = [dateKeyInZone(g.filedAt, zone), seats.get(l.targetId!)?.leftAt];
      return from !== undefined && from < on && (until || on) >= on && !(left && left <= g.filedAt);
    });
  const students = new Map<string, string>();
  for (const g of theirs) {
    if (told.has(g.id) || sat(g)) continue;
    await audit({ schoolId, actorUserId: actor.userId, action: "iqac.grievance.newMember", targetType: "Grievance", targetId: g.id, meta: { memberId } });
    // Two complaints of one student are one notice, with the older one's place on the page.
    if (!students.has(g.by!.userId)) students.set(g.by!.userId, g.id);
  }
  const post = noticeWord(member.role === "ADMIN" ? "role.collegeAdmin" : ROLE_META[member.role as Role].labelKey);
  for (const [userId, id] of students)
    await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "iqac.notifyNewMember", bodyKey: "iqac.notifyNewMemberBody", bodyVars: { name: member.user.preferredName || member.user.name, post }, url: `/student/voice#complaint-${id}` }).catch((error) => console.error("[grievance] new member not told", error instanceof Error ? error.name : "unknown"));
}
