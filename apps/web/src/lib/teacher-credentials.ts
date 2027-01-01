import "server-only";
import { createHash } from "node:crypto";
import type { z } from "zod";
import { COLLEGE_KINDS, CREDENTIAL_WARN_DAYS, TEACHER_CREDENTIAL_KINDS, type CredentialTeacher, type teacherCredentialSaveSchema, type TeacherCredentialKind, type TeacherCredentials, type TeacherCredentialView } from "@edulink/contracts";
import type { Role } from "./constants";
import { AccessError, RuleRefusal } from "./access-error";
import { reminderStage } from "./approval-reminders";
import { audit } from "./audit";
import { addDaysToKey, dateKeyInZone, safeTimeZone, todayKey } from "./dates";
import { db } from "./db";
import { eachCollege } from "./each-college";
import { takeOwnUpload } from "./fresh-file";
import type { TranslationKey } from "./i18n/dictionary";
import { holdsIdentityNumber, isIdentityNumber } from "./identity-number";
import { iqacActor } from "./iqac";
import { isModuleOn } from "./modules";
import { noticeDate } from "./notice-dates";
import { notify } from "./notify";
import type { ActiveContext } from "./session";

/**
 * A TEACHER'S COUNCIL REGISTRATIONS, AICTE NUMBER AND UNIVERSITY APPROVALS (24 December 2026). A clock-hour approval that
 * lapses unseen leaves a year's teaching by a teacher the university has not approved. The office writes each from its
 * letter, the teacher reads their own, and both are told before the last day. This file is the table's one writer.
 */

type Tx = typeof db;
type Input = z.infer<typeof teacherCredentialSaveSchema>;
const TEACH: readonly Role[] = ["FACULTY", "HOD", "PRINCIPAL"];
const ON_STAFF = { role: { in: [...TEACH] }, status: "ACTIVE", leftAt: null };
/** AICTE gives its number itself: there is no other body to name. */
const AICTE = "AICTE";
/** More that stand than anybody has: past it, a page was sent again and again. */
const MOST_ROWS = 40;
const PAGE = "/admin/faculty-records/credentials";

type Fields = { kind: string; body: string; number: string | null; approvalType: string | null; subject: string; issuedOn: string | null; validUntil: string | null; proposalSentOn: string | null; portalJoinedOn: string | null; portalLeftOn: string | null };
type Row = Fields & { id: string; fileId: string | null; endedAt: Date | null; endedReason: string | null; createdAt: Date };

/** What a row says and whether it stands: whoever read an older one is told so. */
const versionOf = (r: Omit<Row, "id" | "createdAt">) => createHash("sha256").update(JSON.stringify([says(r), r.fileId, r.endedReason])).digest("hex").slice(0, 24);
const says = (r: Fields) => [r.kind, r.body, r.number, r.approvalType, r.subject, r.issuedOn, r.validUntil, r.proposalSentOn, r.portalJoinedOn, r.portalLeftOn];
const sameWords = (a: Fields, b: Fields) => JSON.stringify(says(a)) === JSON.stringify(says(b));
/** One council's or university's letters for one subject, however its name was typed. */
const plain = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const lineOf = (r: Pick<Fields, "kind" | "body" | "subject">) => [r.kind, plain(r.body), plain(r.subject)].join("|");
function byPerson<T>(rows: readonly T[], userOf: (r: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(userOf(r), [...(out.get(userOf(r)) ?? []), r]);
  return out;
}
const stands = (r: Row) => r.endedAt === null;

/** Whether another one that stands runs on beyond this one, as when the university has answered a new proposal. */
function replacedIn(r: Row, rows: readonly Row[]): boolean {
  if (!stands(r) || !r.number || r.validUntil === null) return false;
  return rows.some((x) => x.id !== r.id && stands(x) && x.number !== null && lineOf(x) === lineOf(r) && (x.validUntil === null || x.validUntil > r.validUntil!));
}
function stateOf(r: Row, today: string): TeacherCredentialView["state"] {
  if (!stands(r)) return "ENDED";
  if (!r.number) return "PROPOSED";
  if (r.validUntil === null || r.validUntil > addDaysToKey(today, CREDENTIAL_WARN_DAYS[0])) return "HOLDS";
  return r.validUntil < today ? "LAPSED" : "ENDING";
}
const holds = (r: Row, today: string) => ["HOLDS", "ENDING"].includes(stateOf(r, today));
/** AICTE asks for every joining and leaving on its site; another council only where the joining was entered there. */
const onSite = (r: Row) => stands(r) && r.number !== null && (r.kind === "AICTE_FACULTY_ID" || (r.kind === "COUNCIL_REGISTRATION" && (r.portalJoinedOn !== null || r.portalLeftOn !== null)));

const kindOrder = (k: string) => (TEACHER_CREDENTIAL_KINDS as readonly string[]).indexOf(k);
const inOrder = (a: Row, b: Row) => Number(!stands(a)) - Number(!stands(b)) || kindOrder(a.kind) - kindOrder(b.kind) || (b.issuedOn ?? b.proposalSentOn ?? "").localeCompare(a.issuedOn ?? a.proposalSentOn ?? "") || a.id.localeCompare(b.id);

/** A teacher's own; for the office and the principal everybody's who teaches and is on the staff, and of those who left whatever a council's site still has to be told. */
export async function teacherCredentials(ctx: ActiveContext, query: { membershipId?: string; written?: true } = {}): Promise<TeacherCredentials> {
  const actor = await iqacActor(ctx, ["ADMIN", ...TEACH]);
  const { schoolId } = actor;
  const desk = actor.role === "ADMIN" || actor.role === "PRINCIPAL";
  if (!desk && query.membershipId && query.membershipId !== actor.membershipId) throw new AccessError("teacherHistory.refuseOwnOnly");
  const [school, places] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true, affiliatingUniversity: true } }),
    db.membership.findMany({
      where: { schoolId, role: { in: [...TEACH] }, ...(desk ? {} : { userId: actor.userId }) },
      orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
      select: { id: true, userId: true, status: true, leftAt: true, user: { select: { name: true } }, teacherCredentials: true },
    }),
  ]);
  const today = todayKey(school.timezone);
  // Somebody with two places, a teacher who is head of a department as well, is one person with one list.
  const people = [...byPerson(places, (p) => p.userId).values()].filter((mine) => !query.membershipId || mine.some((p) => p.id === query.membershipId));
  const shown = (mine: typeof places, main: (typeof places)[number], leftOn: string | null, rows: Row[]): CredentialTeacher => {
    const all = mine.flatMap((p) => p.teacherCredentials);
    return { membershipId: main.id, name: main.user.name, leftOn, approved: all.some((r) => r.kind === "UNIVERSITY_APPROVAL" && holds(r, today)), rows: [...rows].sort(inOrder).map((r) => viewOf(r, all, today, school.timezone)) };
  };
  const items: CredentialTeacher[] = [];
  const left: CredentialTeacher[] = [];
  for (const mine of people) {
    const here = mine.filter((p) => p.status === "ACTIVE" && p.leftAt === null);
    if (here.length) items.push(shown(mine, here.find((p) => p.id === query.membershipId) ?? here.find((p) => p.id === actor.membershipId) ?? here[0]!, null, mine.flatMap((p) => p.teacherCredentials)));
    else if (desk && mine.every((p) => p.leftAt !== null)) {
      const open = mine.flatMap((p) => p.teacherCredentials).filter(onSite);
      if (open.length) left.push(shown(mine, mine[0]!, mine.map((p) => dateKeyInZone(p.leftAt!, school.timezone)).sort().at(-1)!, open));
    }
  }
  // After a write there is nothing left to show of somebody whose last open day was just taken back: that is no refusal.
  if (query.membershipId && !query.written && !items.length && !left.length) throw new AccessError("iqac.refuseNotTeacher", "NOT_FOUND");
  const waits = (p: CredentialTeacher) => p.rows.some((r) => r.portalLeftOn === null);
  left.sort((a, b) => Number(waits(b)) - Number(waits(a)) || b.leftOn!.localeCompare(a.leftOn!) || a.name.localeCompare(b.name) || a.membershipId.localeCompare(b.membershipId));
  const having = (test: (r: TeacherCredentialView) => boolean) => items.filter((p) => p.rows.some(test)).length;
  return {
    canWrite: actor.role === "ADMIN",
    university: school.affiliatingUniversity,
    items,
    left,
    counts: desk
      ? {
          teachers: items.length,
          unapproved: items.filter((p) => !p.approved).length,
          ending: having((r) => r.state === "ENDING" && !r.replaced),
          lapsed: having((r) => r.state === "LAPSED" && !r.replaced),
          joiningNotEntered: having(joiningWaits),
          leavingNotEntered: left.filter(waits).length,
        }
      : null,
  };
}

/** A number of AICTE's that stands, and no day on which the joining was entered on its site. */
export const joiningWaits = (r: Pick<TeacherCredentialView, "kind" | "state" | "portalJoinedOn">) => r.kind === "AICTE_FACULTY_ID" && r.state !== "ENDED" && r.state !== "PROPOSED" && r.portalJoinedOn === null;

function viewOf(r: Row, all: readonly Row[], today: string, timezone: string): TeacherCredentialView {
  const { id, kind, body, subject, number, approvalType, issuedOn, validUntil, proposalSentOn, portalJoinedOn, portalLeftOn, fileId, endedReason } = r;
  return { id, version: versionOf(r), kind: kind as TeacherCredentialKind, body, subject, number, approvalType: approvalType as TeacherCredentialView["approvalType"], issuedOn, validUntil, proposalSentOn, portalJoinedOn, portalLeftOn, fileId, state: stateOf(r, today), replaced: replacedIn(r, all), endedReason: endedReason as TeacherCredentialView["endedReason"], endedOn: r.endedAt ? dateKeyInZone(r.endedAt, timezone) : null };
}

/* ------------------------------------------------------------ what may be written */

const refuse = (key: TranslationKey, field?: string, status: 409 | 422 = 422) => new RuleRefusal(key, status, undefined, field);
const changedSince = () => refuse("teacherHistory.refuseChanged", undefined, 409);

function mustStand(r: Fields, today: string): void {
  if (r.number && isIdentityNumber(r.number)) throw refuse("teacherCredential.refuseTwelve", "number");
  for (const field of ["body", "subject"] as const) if (holdsIdentityNumber(r[field])) throw refuse("teacherCredential.refuseTwelve", field);
  if (r.body.length < 2) throw refuse("teacherCredential.refuseBody", "body");
  const approval = r.kind === "UNIVERSITY_APPROVAL";
  if (approval && !r.approvalType) throw refuse("teacherCredential.refuseType", "approvalType");
  if (!approval && r.approvalType) throw refuse("teacherCredential.refuseNotThis", "approvalType");
  if (approval && r.portalJoinedOn) throw refuse("teacherCredential.refuseNotThis", "portalJoinedOn");
  if (!r.number && !r.proposalSentOn) throw refuse(approval ? "teacherCredential.refuseNothing" : "teacherCredential.refuseNoNumber", "number");
  if (!r.number && (r.issuedOn || r.validUntil)) throw refuse("teacherCredential.refuseNumberFirst", "number");
  for (const field of ["issuedOn", "proposalSentOn", "portalJoinedOn", "portalLeftOn"] as const) if (r[field] && r[field] > today) throw refuse("teacherCredential.refuseFuture", field);
  if (r.issuedOn && r.validUntil && r.validUntil < r.issuedOn) throw refuse("teacherCredential.refuseOrder", "validUntil");
  if (r.portalLeftOn && r.portalJoinedOn && r.portalLeftOn < r.portalJoinedOn) throw refuse("teacherCredential.refuseSiteOrder", "portalLeftOn");
}

/** Another row that stands and says the same number, or is the same open proposal. */
const twinOf = (r: Fields, rows: readonly Row[], but?: string) => rows.find((x) => x.id !== but && stands(x) && lineOf(x) === lineOf(r) && (r.number ? x.number !== null && plain(x.number) === plain(r.number) : x.number === null));
const refuseTwin = (r: Fields) => (r.number ? refuse("teacherCredential.refuseTwice", "number", 409) : refuse("teacherCredential.refuseProposed", "proposalSentOn", 409));

/** Every place the person has at the college, locked: they have one list, whichever of them a row was written on. */
async function lockPerson(tx: Tx, schoolId: string, userId: string): Promise<{ onStaff: boolean; rows: (Row & { membershipId: string })[]; role: string }> {
  await tx.$queryRaw`SELECT id FROM "Membership" WHERE "userId" = ${userId} AND "schoolId" = ${schoolId} ORDER BY id FOR UPDATE`;
  const [here, rows] = await Promise.all([tx.membership.findMany({ where: { userId, schoolId, ...ON_STAFF }, orderBy: { id: "asc" }, select: { role: true } }), tx.teacherCredential.findMany({ where: { schoolId, membership: { userId } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })]);
  return { onStaff: here.length > 0, rows, role: here.find((m) => m.role !== "PRINCIPAL")?.role ?? here[0]?.role ?? "" };
}

type Did = { action: `iqac.credential.${"add" | "change" | "renew" | "end" | "reopen" | "leaving"}`; kind: string; membershipId: string; tell: boolean };

/** One change by the office: a letter or a proposal added, put right, renewed or closed, one closed opened again, or a leaving entered on a council's site. */
export async function saveTeacherCredential(ctx: ActiveContext, input: Input): Promise<TeacherCredentials> {
  const actor = await iqacActor(ctx, ["ADMIN"]);
  const { schoolId } = actor;
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  const today = todayKey(timezone);
  const named = input.change ?? input.renew ?? input.end ?? input.reopen ?? input.leaving;
  const found = named ? await db.teacherCredential.findFirst({ where: { id: named.id, schoolId }, select: { membershipId: true } }) : null;
  if (named && !found) throw new AccessError("teacherCredential.refuseGone", "NOT_FOUND");
  const membershipId = found?.membershipId ?? input.add!.membershipId;
  const place = await db.membership.findFirst({ where: { id: membershipId, schoolId, role: { in: [...TEACH] } }, select: { userId: true } });
  if (!place) throw refuse("iqac.refuseNotTeacher", "membershipId");
  const { userId } = place;

  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const person = await lockPerson(tx, schoolId, userId);
    const did = await write(tx, person.rows, person.onStaff);
    if (!did) return null;
    await audit({ schoolId, actorUserId: actor.userId, action: did.action, targetType: "Membership", targetId: did.membershipId, meta: { kind: did.kind } }, tx);
    return did.tell ? { role: person.role } : null;
  });
  if (done && userId !== actor.userId) await tellTeacher(schoolId, userId, done.role, membershipId);
  return teacherCredentials(ctx, { membershipId, written: true });

  async function write(tx: Tx, rows: (Row & { membershipId: string })[], onStaff: boolean): Promise<Did | null> {
    // Of somebody who has left only the day the leaving was entered on the council's site may still be written.
    if (!onStaff && !input.leaving) throw refuse("teacherCredential.refuseLeft", undefined, 409);
    const by = { updatedByUserId: actor.userId };
    const paper = (fileId: string | null) => (fileId ? takeOwnUpload(actor, fileId, null, tx) : null);
    const close = (id: string, endedReason: string) => tx.teacherCredential.update({ where: { id }, data: { endedAt: new Date(), endedReason, ...by } });

    if (input.add) {
      const { membershipId: on, fileId, ...typed } = input.add;
      const r: Fields = { ...typed, body: typed.kind === "AICTE_FACULTY_ID" ? AICTE : typed.body, portalLeftOn: null };
      mustStand(r, today);
      const twin = twinOf(r, rows);
      if (twin && sameWords(twin, { ...r, portalLeftOn: twin.portalLeftOn })) return null;
      if (twin) throw refuseTwin(r);
      if (rows.filter(stands).length >= MOST_ROWS) throw new RuleRefusal("teacherCredential.refuseMany", 409, { most: MOST_ROWS });
      if (!(await tx.membership.findFirst({ where: { id: on, schoolId, ...ON_STAFF }, select: { id: true } }))) throw refuse("teacherCredential.refuseLeft", undefined, 409);
      await tx.teacherCredential.create({ data: { schoolId, membershipId: on, ...r, fileId: await paper(fileId), ...by } });
      return { action: "iqac.credential.add", kind: r.kind, membershipId: on, tell: true };
    }

    const held = rows.find((r) => r.id === named!.id);
    if (!held) throw new AccessError("teacherCredential.refuseGone", "NOT_FOUND");
    const did = (action: Did["action"], tell = false): Did => ({ action, kind: held.kind, membershipId: held.membershipId, tell });
    const unchanged = () => {
      if (versionOf(held) !== named!.version) throw changedSince();
    };

    if (input.change) {
      const { fileId, dropFile, body, subject, number, approvalType, issuedOn, validUntil, proposalSentOn, portalJoinedOn } = input.change;
      const r: Fields = { kind: held.kind, body: held.kind === "AICTE_FACULTY_ID" ? AICTE : body, subject, number, approvalType, issuedOn, validUntil, proposalSentOn, portalJoinedOn, portalLeftOn: held.portalLeftOn };
      const drop = dropFile && held.fileId !== null && !fileId;
      if (stands(held) && sameWords(held, r) && !fileId && !drop) return null;
      unchanged();
      if (!stands(held)) throw refuse("teacherCredential.refuseEnded", undefined, 409);
      mustStand(r, today);
      // The answer to a proposal takes the place of the older letter it renews, whether or not the number stayed the same.
      const answered = !held.number && r.number !== null;
      const older = answered ? rows.filter((x) => x.id !== held.id && stands(x) && x.number !== null && lineOf(x) === lineOf(r) && (plain(x.number) === plain(r.number!) ? !(x.validUntil && r.validUntil && x.validUntil > r.validUntil) : x.validUntil !== null && (r.validUntil === null || x.validUntil <= r.validUntil))) : [];
      if (twinOf(r, rows.filter((x) => !older.includes(x)), held.id)) throw refuseTwin(r);
      for (const x of older) await close(x.id, "RENEWED");
      // What was entered on the council's site for the older one stands for the new one.
      const site = r.portalJoinedOn ?? older.map((x) => x.portalJoinedOn).filter(Boolean).at(-1) ?? null;
      await tx.teacherCredential.update({ where: { id: held.id }, data: { ...r, portalJoinedOn: site, ...(fileId ? { fileId: await paper(fileId) } : drop ? { fileId: null } : {}), ...by } });
      return did("iqac.credential.change", answered);
    }

    if (input.renew) {
      const { fileId, number, approvalType, issuedOn, validUntil, proposalSentOn } = input.renew;
      const open = rows.find((x) => stands(x) && x.number === null && lineOf(x) === lineOf(held));
      const r: Fields = { kind: held.kind, body: held.body, subject: held.subject, number, approvalType, issuedOn, validUntil, proposalSentOn: proposalSentOn ?? open?.proposalSentOn ?? null, portalJoinedOn: held.portalJoinedOn, portalLeftOn: held.portalLeftOn };
      if (held.endedReason === "RENEWED") {
        const twin = twinOf(r, rows);
        if (twin && twin.number === r.number && twin.issuedOn === r.issuedOn && twin.validUntil === r.validUntil && twin.approvalType === r.approvalType) return null;
      }
      unchanged();
      if (!stands(held)) throw refuse("teacherCredential.refuseEnded", undefined, 409);
      if (!held.number) throw refuse("teacherCredential.refuseProposal", undefined, 409);
      if (!r.number) throw refuse("teacherCredential.refuseRenewNumber", "number");
      mustStand(r, today);
      if (held.validUntil && r.validUntil && r.validUntil <= held.validUntil) throw refuse("teacherCredential.refuseNotLater", "validUntil");
      if (twinOf(r, rows, held.id)) throw refuseTwin(r);
      await close(held.id, "RENEWED");
      const data = { ...r, fileId: await paper(fileId), ...by };
      // A proposal that was still open is what this letter answers: it is not left waiting.
      if (open) await tx.teacherCredential.update({ where: { id: open.id }, data: { ...data, fileId: data.fileId ?? open.fileId } });
      else await tx.teacherCredential.create({ data: { schoolId, membershipId: held.membershipId, ...data } });
      return did("iqac.credential.renew", true);
    }

    if (input.end) {
      if (held.endedReason === input.end.reason) return null;
      unchanged();
      if (!stands(held)) throw refuse("teacherCredential.refuseEnded", undefined, 409);
      await close(held.id, input.end.reason);
      return did("iqac.credential.end", input.end.reason === "NO_LONGER");
    }

    if (input.reopen) {
      if (stands(held)) return null;
      unchanged();
      // One that was renewed comes back only once what took its place is closed, or both would stand for the same thing.
      if (twinOf(held, rows, held.id) || (held.endedReason === "RENEWED" && rows.some((x) => x.id !== held.id && stands(x) && x.number !== null && lineOf(x) === lineOf(held)))) throw refuse("teacherCredential.refuseReopen", undefined, 409);
      await tx.teacherCredential.update({ where: { id: held.id }, data: { endedAt: null, endedReason: null, ...by } });
      return did("iqac.credential.reopen");
    }

    const { portalLeftOn } = input.leaving!;
    if (held.portalLeftOn === portalLeftOn) return null;
    unchanged();
    if (!stands(held)) throw refuse("teacherCredential.refuseEnded", undefined, 409);
    if (held.kind === "UNIVERSITY_APPROVAL") throw refuse("teacherCredential.refuseNotThis", "portalLeftOn");
    mustStand({ ...held, portalLeftOn }, today);
    await tx.teacherCredential.update({ where: { id: held.id }, data: { portalLeftOn, ...by } });
    return did("iqac.credential.leaving");
  }
}

const failed = (e: unknown) => console.error("[teacher-credentials] a notice was not written", e instanceof Error ? e.name : "error");
const ownPage = (role: string, membershipId: string) => (role === "PRINCIPAL" ? `${PAGE}?teacher=${membershipId}#teacher-${membershipId}` : "/faculty/profile#credentials");

/** That something of theirs was written, once: not again while the last such notice is unread, as an office types several in a row. */
async function tellTeacher(schoolId: string, userId: string, role: string, membershipId: string): Promise<void> {
  const titleKey = "teacherCredential.notifyWritten";
  if (await db.notification.count({ where: { userId, schoolId, titleKey, readAt: null } })) return;
  await notify({ userId, schoolId, kind: "SYSTEM", titleKey, bodyKey: "teacherCredential.notifyWrittenBody", url: ownPage(role, membershipId) }).catch(failed);
}

/* --------------------------------------------------------------- the job */

export type CredentialRemindOutcome = { colleges: number; rows: number; people: number; perSchool: Record<string, Record<string, number>>; failed?: number };

/**
 * The credentials:remind job, each morning: at every college with the quality cell on, a registration or an approval whose
 * last day is 60 or 15 days off, or has passed within the last thirty days, is told to the teacher, and to the office in
 * one notice for the morning. Each stage is told once; the memory is a line in the college's log for the row, its last day
 * and the stage, so a corrected day is told afresh. Nothing is told of somebody who has left, nor of one that is replaced.
 */
export async function remindCredentials(now: Date = new Date(), scope: { schoolIds?: string[] } = {}): Promise<CredentialRemindOutcome> {
  const colleges = await db.school.findMany({ where: { kind: { in: [...COLLEGE_KINDS] }, removedAt: null, ...(scope.schoolIds ? { id: { in: scope.schoolIds } } : { isTestFixture: false }) }, orderBy: { id: "asc" }, select: { id: true, timezone: true } });
  const out: CredentialRemindOutcome = { colleges: colleges.length, rows: 0, people: 0, perSchool: {} };
  const failedAt = await eachCollege("credentials:remind", colleges, async ({ id: schoolId, timezone }) => {
    if (!(await isModuleOn(schoolId, "IQAC"))) return;
    const today = todayKey(safeTimeZone(timezone), now);
    const all = await db.teacherCredential.findMany({ where: { schoolId, endedAt: null, membership: { user: { memberships: { some: { schoolId, ...ON_STAFF } } } } }, orderBy: [{ validUntil: "asc" }, { id: "asc" }], include: { membership: { select: { userId: true } } } });
    const ofPerson = byPerson(all, (r) => r.membership.userId);
    const due = all.flatMap((r) => {
      const stage = r.number && r.validUntil && !replacedIn(r, ofPerson.get(r.membership.userId)!) ? reminderStage(CREDENTIAL_WARN_DAYS, r.validUntil, today) : null;
      return stage === null ? [] : [{ r, stage, key: `${r.id}:${r.validUntil}:${stage}` }];
    });
    if (due.length === 0) return;
    const told = new Set((await db.auditLog.findMany({ where: { schoolId, action: "iqac.credential.remind", targetId: { in: due.map((d) => d.key) } }, select: { targetId: true } })).map((x) => x.targetId));
    const fresh = due.filter((d) => !told.has(d.key));
    if (fresh.length === 0) return;
    const [desks, roles] = await Promise.all([
      db.membership.findMany({ where: { schoolId, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null }, select: { userId: true, role: true } }),
      db.membership.findMany({ where: { schoolId, userId: { in: [...new Set(fresh.map((d) => d.r.membership.userId))] }, ...ON_STAFF }, orderBy: { id: "asc" }, select: { id: true, userId: true, role: true } }),
    ]);
    const people = new Set<string>();
    for (const { r, stage, key } of fresh) {
      const { userId } = r.membership;
      const mine = roles.filter((m) => m.userId === userId);
      const place = mine.find((m) => m.role !== "PRINCIPAL") ?? mine[0];
      // Has left while the job was running.
      if (!place) continue;
      const ended = stage === "ended";
      await notify({ userId, schoolId, kind: "SYSTEM", titleKey: ended ? "teacherCredential.notifyEnded" : "teacherCredential.notifySoon", titleVars: { body: r.body }, bodyKey: ended ? "teacherCredential.notifyEndedBody" : "teacherCredential.notifySoonBody", bodyVars: { date: noticeDate(r.validUntil!, "plain") }, url: ownPage(place.role, place.id), meta: { event: "iqac.credential.remind", stage } }).catch(failed);
      people.add(userId);
      await audit({ schoolId, actorUserId: null, action: "iqac.credential.remind", targetType: "TeacherCredential", targetId: key, meta: { kind: r.kind, lastDay: r.validUntil, stage } });
    }
    const office = desks.some((d) => d.role === "ADMIN") ? desks.filter((d) => d.role === "ADMIN") : desks;
    for (const userId of new Set(office.map((d) => d.userId))) {
      await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "teacherCredential.notifyOffice", titleVars: { n: fresh.length }, bodyKey: "teacherCredential.notifyOfficeBody", url: `${PAGE}?show=ending`, meta: { event: "iqac.credential.remind" } }).catch(failed);
      people.add(userId);
    }
    out.perSchool[schoolId] = { rows: fresh.length, people: people.size };
    out.rows += fresh.length;
    out.people += people.size;
  });
  return failedAt ? { ...out, failed: failedAt } : out;
}
