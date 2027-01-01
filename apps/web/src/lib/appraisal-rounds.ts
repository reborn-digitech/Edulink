import "server-only";
import { createHash } from "node:crypto";
import {
  academicYearOf,
  APPRAISAL_ACR_MOST,
  APPRAISAL_ACTIVITIES,
  APPRAISAL_FIGURES,
  APPRAISAL_FORMS,
  APPRAISAL_MARKS,
  APPRAISAL_PRINCIPALS_MARK,
  APPRAISAL_STAGES,
  type AppraisalForm,
  type AppraisalLine,
  type AppraisalMine,
  type AppraisalRounds,
  type AppraisalRoundSave,
  type AppraisalRoundView,
  type AppraisalSheetView,
  type AppraisalStage,
  type AppraisalStep,
} from "@edulink/contracts";
import { AccessError } from "./access-error";
import { yearRecords, type YearRecords } from "./appraisal-records";
import { claimsOf, partGrade, scoreOf, type Activity, type Figures, type Hours, type Marks, type Score } from "./appraisal-score";
import { audit } from "./audit";
import { collegeDesk, type Desk } from "./college-office";
import type { Role } from "./constants";
import { isoToDisplayDate, todayKey } from "./dates";
import { db } from "./db";
import type { TranslationKey } from "./i18n/dictionary";
import { readJson } from "./json";
import { noticeDate } from "./notice-dates";
import { notify } from "./notify";
import { isFullTime, onStaff, staffOf, yearSpan } from "./on-the-rolls";
import { RuleRefusal } from "./rule-refusal";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";
import { placedBy } from "./teachers-there";

/**
 * THE YEARLY APPRAISAL OF A COLLEGE IN STAGES (26 December 2026). The principal opens a round for a year and a form; each
 * person writes their own part, beside the figures of the records; the head of their department settles it, then the
 * principal. A school keeps the head's dated notes (appraisal.ts), and nothing is copied between the two.
 *
 * WHO READS. The person, the head of their department, and the principal; nobody else, the office included. The person
 * reads what the two wrote once the sheet is done, and the two read the person's part once it is sent. Nobody settles their
 * own: whoever is the principal here is given no sheet, and a head of department's own goes from them to the principal, as
 * do a librarian's and that of a teacher whose department has no head.
 *
 * LOCKS, in this order: the year's rounds while one is opened, the round, the sheet. Every step reads the stage again under
 * them, so a second press and two people at once write one step.
 */
type Tx = typeof db;
const SUBJECTS: readonly Role[] = ["FACULTY", "HOD", "LIBRARIAN"];
const READ: readonly Role[] = [...SUBJECTS, "PRINCIPAL"];
const SUBJECTS_OF: Record<AppraisalForm, readonly Role[]> = { UGC_TEACHER: ["FACULTY", "HOD"], AICTE_TEACHER: ["FACULTY", "HOD"], LIBRARIAN: ["LIBRARIAN"] };
export const MY_PAGE = "/account/appraisal";
export const HEADS_PAGE = "/hod/appraisals";
export const PRINCIPALS_PAGE = "/principal/appraisals";

type Self = { teaching?: YearRecords["teaching"]; leaveHalfDays?: number; papers?: YearRecords["papers"]; activities?: Activity[]; words?: string };
type Part = { marks: Marks; words: string };
type Stored = Partial<Score> & { countedTo?: string };
const ROUND = { id: true, year: true, form: true, opensOn: true, closesOn: true, closedAt: true } as const;
const SHEET = { id: true, roundId: true, membershipId: true, stage: true, selfJson: true, headJson: true, reviewerJson: true, scoreJson: true, sentAt: true, headAt: true, headByUserId: true, reviewedAt: true, reviewedByUserId: true, returnedReason: true, round: { select: ROUND }, membership: { select: { userId: true, user: { select: { name: true } } } } } as const;
const readSheet = (client: Tx, schoolId: string, id: string) => client.appraisalSheet.findFirst({ where: { id, schoolId }, select: SHEET });
type Sheet = NonNullable<Awaited<ReturnType<typeof readSheet>>>;

const yearLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
const versionOf = (s: Sheet) => createHash("sha256").update(JSON.stringify([s.stage, s.selfJson, s.headJson, s.reviewerJson, s.sentAt, s.headAt, s.reviewedAt, s.returnedReason])).digest("hex").slice(0, 24);
const notHere = () => new AccessError("access.entryNotFound", "NOT_FOUND");
const formOf = (s: { round: { form: string } }) => s.round.form as AppraisalForm;
/** The librarian's figures are kept among the activities under codes of their own, so that the person's part is one list. */
const figuresOf = (list: readonly Activity[]): Figures => Object.fromEntries(APPRAISAL_FIGURES.map((f) => { const said = list.find((a) => a.code === f); return [f, said ? Number(said.text) : null]; })) as Figures;
const activitiesOf = (self: Self) => (self.activities ?? []).filter((a) => !(APPRAISAL_FIGURES as readonly string[]).includes(a.code));

/* ------------------------------------------------------------ who is who */

/** The departments with a head who is on the staff, and whose each teacher is. The principal, where they head a department too, is not its head here: they settle the last stage. */
async function placesOf(schoolId: string) {
  const [departments, links, records, principals, held] = await Promise.all([
    db.department.findMany({ where: { schoolId }, orderBy: [{ code: "asc" }, { id: "asc" }], select: { id: true, name: true, hodMembershipId: true } }),
    db.departmentFaculty.findMany({ where: { schoolId }, select: { membershipId: true, departmentId: true } }),
    db.facultyRecord.findMany({ where: { schoolId, departmentId: { not: null } }, select: { membershipId: true, departmentId: true } }),
    db.membership.findMany({ where: { schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null }, select: { userId: true } }),
    db.membership.findMany({ where: { schoolId, role: { in: [...SUBJECTS] } }, orderBy: { id: "asc" }, select: { id: true, userId: true, leftAt: true } }),
  ]);
  const members = await db.membership.findMany({ where: { schoolId, id: { in: departments.flatMap((d) => d.hodMembershipId ?? []) }, status: "ACTIVE", leftAt: null }, select: { id: true, userId: true, user: { select: { name: true } } } });
  const principal = new Set(principals.map((p) => p.userId));
  const own = new Map(records.map((r) => [r.membershipId, r.departmentId]));
  const of = placedBy(links, departments);
  // One who teaches and heads a department may have a place for each: whichever the sheet hangs on, they are one person.
  const idsOf = new Map<string, string[]>();
  for (const m of held) idsOf.set(m.userId, [...(idsOf.get(m.userId) ?? []), m.id]);
  const userOf = new Map(held.map((m) => [m.id, m.userId]));
  const allOf = (membershipId: string) => idsOf.get(userOf.get(membershipId) ?? "") ?? [membershipId];
  const departmentOf = (membershipId: string) => {
    const ids = allOf(membershipId);
    const id = of({ ids, departmentId: own.get(membershipId) ?? ids.map((i) => own.get(i)).find(Boolean) ?? null });
    return departments.find((d) => d.id === id) ?? null;
  };
  return {
    principals: principal,
    allOf,
    /** Every place of theirs has ended. Somebody paused for a while is on the staff still, and their sheet still waits. */
    hasLeft: (membershipId: string) => held.filter((m) => allOf(membershipId).includes(m.id)).every((m) => m.leftAt !== null),
    departmentOf,
    heads: (membershipId: string) => departments.some((d) => d.hodMembershipId !== null && allOf(membershipId).includes(d.hodMembershipId)),
    headOf: (membershipId: string, userId: string) => {
      const head = members.find((m) => m.id === departmentOf(membershipId)?.hodMembershipId);
      return head && head.userId !== userId && !principal.has(head.userId) ? { membershipId: head.id, userId: head.userId, name: head.user.name } : null;
    },
  };
}
type Places = Awaited<ReturnType<typeof placesOf>>;
/** Where a sheet goes when its person sends it. */
const nextStage = (p: Places, s: { form: AppraisalForm; membershipId: string; userId: string }): "HEAD" | "REVIEWER" => (s.form !== "LIBRARIAN" && !p.heads(s.membershipId) && p.headOf(s.membershipId, s.userId) ? "HEAD" : "REVIEWER");

/** Whoever the form is for, on the staff now and at some time in the year, by the place they hold now. */
async function peopleFor(schoolId: string, form: AppraisalForm, year: number, zone: string, principals: ReadonlySet<string>) {
  const people = await staffOf(schoolId, SUBJECTS_OF[form], zone);
  return people.flatMap((p) => {
    const at = p.places.findIndex((x) => x.active && x.left === null);
    return at >= 0 && isFullTime(p) && onStaff(p, yearSpan(year)) && !principals.has(p.userId) ? [{ userId: p.userId, membershipId: p.ids[at]! }] : [];
  });
}

/* ------------------------------------------------------------ the principal's rounds */

const yearsOpen = (today: string) => [0, 1, 2].map((back) => academicYearOf(today) - back);
const isTeachers = (form: string) => form !== "LIBRARIAN";

function lineOf(s: Sheet, places: Places): AppraisalLine {
  const stage = s.stage as AppraisalStage;
  return { sheetId: s.id, name: s.membership.user.name, departmentName: places.departmentOf(s.membershipId)?.name ?? null, stage, left: places.hasLeft(s.membershipId), sentAt: s.sentAt?.toISOString() ?? null, returned: stage === "SELF" && s.returnedReason !== null, waitsFor: stage === "HEAD" ? (places.headOf(s.membershipId, s.membership.userId)?.name ?? null) : null };
}
function roundView(r: { id: string; year: number; form: string; opensOn: string; closesOn: string; closedAt: Date | null }, sheets: readonly Sheet[], places: Places, today: string): AppraisalRoundView {
  const people = sheets.map((s) => lineOf(s, places)).sort((a, b) => APPRAISAL_STAGES.indexOf(a.stage) - APPRAISAL_STAGES.indexOf(b.stage) || a.name.localeCompare(b.name, "en") || a.sheetId.localeCompare(b.sheetId));
  const due = (stage: AppraisalStage) => people.filter((p) => p.stage === stage && !p.left).length;
  return {
    id: r.id, form: r.form, yearLabel: yearLabel(r.year), opensOn: r.opensOn, closesOn: r.closesOn, closed: r.closedAt !== null, late: r.closedAt === null && r.closesOn < today,
    canRemove: sheets.every(untouched), due: { SELF: due("SELF"), HEAD: due("HEAD"), REVIEWER: due("REVIEWER"), DONE: due("DONE") }, left: people.filter((p) => p.left && p.stage !== "DONE").length, people,
  };
}
const untouched = (s: Pick<Sheet, "stage" | "sentAt" | "selfJson" | "returnedReason">) => s.stage === "SELF" && s.sentAt === null && s.selfJson === "{}" && s.returnedReason === null;

export async function appraisalRounds(ctx: ActiveContext, asked?: number): Promise<AppraisalRounds> {
  const desk = await collegeDesk(ctx, ["PRINCIPAL"]);
  const today = todayKey(await schoolZone(desk.schoolId));
  const [rounds, places] = await Promise.all([db.appraisalRound.findMany({ where: { schoolId: desk.schoolId }, orderBy: [{ year: "desc" }, { form: "asc" }], select: ROUND }), placesOf(desk.schoolId)]);
  const open = yearsOpen(today);
  // Until December a college looks back on the year that ended in May.
  const month = Number(today.slice(5, 7));
  const year = asked ?? rounds[0]?.year ?? (month >= 6 && month < 12 ? open[1]! : open[0]!);
  const shown = rounds.filter((r) => r.year === year);
  const sheets = await db.appraisalSheet.findMany({ where: { schoolId: desk.schoolId, roundId: { in: shown.map((r) => r.id) } }, select: SHEET });
  const years = [...new Set([...open, ...rounds.map((r) => r.year), year])].sort((a, b) => b - a);
  const taken = (form: AppraisalForm) => shown.some((r) => r.form === form || (isTeachers(form) && isTeachers(r.form)));
  return { year, years: years.map((y) => ({ year: y, label: yearLabel(y) })), today, rounds: shown.map((r) => roundView(r, sheets.filter((s) => s.roundId === r.id), places, today)), mayOpen: open.includes(year) ? APPRAISAL_FORMS.filter((f) => !taken(f)) : [] };
}

const lockYear = (tx: Tx, schoolId: string, year: number) => tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`appraisal-rounds:${schoolId}:${year}`}))`;

/** Open a round and make a sheet for everybody it is for, who are told; or, with its id, put its two days right. */
export async function saveRound(ctx: ActiveContext, input: AppraisalRoundSave): Promise<{ id: string; people: number; opened: boolean }> {
  const desk = await collegeDesk(ctx, ["PRINCIPAL"]);
  const { schoolId } = desk;
  if (input.id) {
    const { id } = input;
    await db.$tenantTransaction(async (raw) => {
      const tx = raw as Tx;
      const r = await lockedRound(tx, schoolId, id);
      if (r.closedAt) throw new RuleRefusal("appraisalRound.refuseClosed", 409);
      if (r.opensOn === input.opensOn && r.closesOn === input.closesOn) return;
      await tx.appraisalRound.update({ where: { id }, data: { opensOn: input.opensOn, closesOn: input.closesOn } });
      await audit({ schoolId, actorUserId: desk.userId, action: "appraisal.round.change", targetType: "AppraisalRound", targetId: id, meta: { opensOn: input.opensOn, closesOn: input.closesOn } }, tx);
    });
    return { id, people: 0, opened: false };
  }
  const zone = await schoolZone(schoolId);
  if (!yearsOpen(todayKey(zone)).includes(input.year)) throw new RuleRefusal("appraisalRound.refuseYear", 422, undefined, "year");
  const { principals } = await placesOf(schoolId);
  const people = await peopleFor(schoolId, input.form, input.year, zone, principals);
  if (people.length === 0) throw new RuleRefusal("appraisalRound.refuseNobody", 422, undefined, "form");
  const made = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockYear(tx, schoolId, input.year);
    const there = await tx.appraisalRound.findMany({ where: { schoolId, year: input.year }, select: { id: true, form: true } });
    const same = there.find((r) => r.form === input.form);
    // As after a second press: the round stands, and nobody is told again.
    if (same) return { id: same.id, opened: false };
    if (isTeachers(input.form) && there.some((r) => isTeachers(r.form))) throw new RuleRefusal("appraisalRound.refuseOtherForm", 409, undefined, "form");
    const r = await tx.appraisalRound.create({ data: { schoolId, year: input.year, form: input.form, opensOn: input.opensOn, closesOn: input.closesOn, createdByUserId: desk.userId }, select: { id: true } });
    await tx.appraisalSheet.createMany({ data: people.map((p) => ({ schoolId, roundId: r.id, membershipId: p.membershipId })) });
    await audit({ schoolId, actorUserId: desk.userId, action: "appraisal.round.open", targetType: "AppraisalRound", targetId: r.id, meta: { form: input.form, year: input.year, people: people.length } }, tx);
    return { id: r.id, opened: true };
  });
  if (made.opened) for (const p of people) await tell(schoolId, p.userId, "Opened", { year: yearLabel(input.year), opens: noticeDate(input.opensOn, "plain"), date: noticeDate(input.closesOn, "plain") }, MY_PAGE);
  return { ...made, people: made.opened ? people.length : 0 };
}

async function lockedRound(tx: Tx, schoolId: string, id: string) {
  await tx.$queryRaw`SELECT id FROM "AppraisalRound" WHERE id = ${id} AND "schoolId" = ${schoolId} FOR UPDATE`;
  const r = await tx.appraisalRound.findFirst({ where: { id, schoolId }, select: ROUND });
  if (!r) throw notHere();
  return r;
}

export async function stepRound(ctx: ActiveContext, id: string, step: "CLOSE" | "REOPEN" | "REMOVE"): Promise<{ changed: boolean }> {
  const desk = await collegeDesk(ctx, ["PRINCIPAL"]);
  const { schoolId } = desk;
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const r = await lockedRound(tx, schoolId, id).catch((error: unknown) => {
      if (step === "REMOVE" && error instanceof AccessError) return null;
      throw error;
    });
    if (!r) return { changed: false };
    const log = (action: string) => audit({ schoolId, actorUserId: desk.userId, action, targetType: "AppraisalRound", targetId: id, meta: { form: r.form, year: r.year } }, tx);
    if (step === "REMOVE") {
      const sheets = await tx.appraisalSheet.findMany({ where: { schoolId, roundId: id }, select: { stage: true, sentAt: true, selfJson: true, returnedReason: true } });
      if (!sheets.every(untouched)) throw new RuleRefusal("appraisalRound.refuseRemove", 409);
      await tx.appraisalRound.delete({ where: { id: r.id } });
      await log("appraisal.round.remove");
      return { changed: true };
    }
    if ((r.closedAt !== null) === (step === "CLOSE")) return { changed: false };
    await tx.appraisalRound.update({ where: { id: r.id }, data: { closedAt: step === "CLOSE" ? new Date() : null } });
    await log(step === "CLOSE" ? "appraisal.round.close" : "appraisal.round.reopen");
    return { changed: true };
  });
}

/* ------------------------------------------------------------ a sheet as its reader may see it */

type Reader = "OWN" | "HEAD" | "PRINCIPAL";
/** What this person is to the sheet; whoever is nothing to it is told that it is not there. */
function readerOf(desk: Desk, s: Sheet, places: Places): Reader {
  if (s.membership.userId === desk.userId) return "OWN";
  if (desk.role === "PRINCIPAL") return "PRINCIPAL";
  if (desk.role === "HOD" && places.headOf(s.membershipId, s.membership.userId)?.userId === desk.userId) return "HEAD";
  throw notHere();
}

const known = (self: Self, score: Stored) => {
  const there = score.parts?.find((p) => p.code === "ATTENDANCE");
  const teaching = self.teaching ?? [];
  const hours: Hours = { due: teaching.reduce((n, t) => n + t.due, 0), held: teaching.reduce((n, t) => n + t.held, 0) };
  return { hours, attendance: there ? { due: there.of, held: there.got } : { due: 0, held: 0 }, feedback: score.feedback ?? null };
};
const claims = (form: AppraisalForm, self: Self) => claimsOf(form, { activities: activitiesOf(self), papers: self.papers?.length ?? 0, figures: form === "LIBRARIAN" ? figuresOf(self.activities ?? []) : null });
/** What was last settled: the principal's marks, else the head's, else what the person says. */
function settled(form: AppraisalForm, s: Pick<Sheet, "headAt" | "headJson" | "reviewedAt" | "reviewerJson">, self: Self): Marks {
  if (s.reviewedAt) return readJson<Part>(s.reviewerJson, { marks: {}, words: "" }).marks;
  return s.headAt ? readJson<Part>(s.headJson, { marks: {}, words: "" }).marks : claims(form, self);
}

async function viewOf(ctx: ActiveContext, s: Sheet, reader: Reader, places: Places, names: ReadonlyMap<string, string>): Promise<AppraisalSheetView> {
  const form = formOf(s);
  const stage = s.stage as AppraisalStage;
  const closed = s.round.closedAt !== null;
  const zone = await schoolZone(ctx.schoolId!);
  const today = todayKey(zone);
  const draft = stage === "SELF";
  // A sheet that is not sent is its person's alone: the head and the principal read who is late, and no word of it.
  const kept: Self = draft && reader !== "OWN" ? {} : readJson<Self>(s.selfJson, {});
  const live = draft && reader === "OWN" && !closed;
  const now = live ? await yearRecords(ctx, { schoolId: ctx.schoolId!, ids: places.allOf(s.membershipId), form, year: s.round.year, zone }) : null;
  const self: Self = now ? { ...kept, teaching: now.teaching, leaveHalfDays: now.leaveHalfDays, papers: now.papers } : kept;
  const stored = readJson<Stored>(s.scoreJson, {});
  const facts = now ? { ...known(self, {}), attendance: now.attendance, feedback: now.feedback } : known(self, stored);
  const done = stage === "DONE";
  // Until the sheet is done its person reads what their own words come to, not what the head made of them.
  const marks = reader === "OWN" && !done ? claims(form, self) : settled(form, s, self);
  const score = draft && reader !== "OWN" ? { parts: [] } : done ? (stored as Score) : scoreOf(form, facts, marks);
  const partOf = (json: string, by: string | null, at: Date | null) => (json === "{}" ? null : { ...readJson<Part>(json, { marks: {}, words: "" }), name: by ? (names.get(by) ?? null) : null, at: at?.toISOString() ?? null });
  const open = !closed && today >= s.round.opensOn;
  const can: AppraisalSheetView["can"] = [];
  if (!closed && reader === "OWN") {
    if (draft && open) can.push("SAVE", "SEND");
    if (mayFetch(s)) can.push("TAKE_BACK_OWN");
  }
  if (!closed && ((reader === "HEAD" && stage === "HEAD") || (reader === "PRINCIPAL" && stage === "REVIEWER"))) can.push("ACCEPT", "RETURN");
  if (!closed && ((reader === "HEAD" && stage === "REVIEWER" && s.headAt) || (reader === "PRINCIPAL" && done))) can.push("TAKE_BACK");
  if (!closed && reader === "PRINCIPAL" && mayTakeOver(s, places, today)) can.push("TAKE_OVER");
  const [head, reviewer] = [partOf(s.headJson, s.headByUserId, s.headAt), partOf(s.reviewerJson, s.reviewedByUserId, s.reviewedAt)];
  const mine = reader === "HEAD" ? head : reader === "PRINCIPAL" ? reviewer : null;
  return {
    id: s.id, version: versionOf(s), yearLabel: yearLabel(s.round.year), form, stage, opensOn: s.round.opensOn, closesOn: s.round.closesOn, roundClosed: closed, left: places.hasLeft(s.membershipId), name: s.membership.user.name, departmentName: places.departmentOf(s.membershipId)?.name ?? null,
    live, countedTo: now?.countedTo ?? stored.countedTo ?? "", teaching: (self.teaching ?? []).map(({ name, due, held }) => ({ name, due, held })), leaveHalfDays: self.leaveHalfDays ?? 0, papers: (self.papers ?? []).map(({ title, year }) => ({ title, year })),
    activities: activitiesOf(self), figures: form === "LIBRARIAN" ? figuresOf(self.activities ?? []) : null, words: self.words ?? "", sentAt: s.sentAt?.toISOString() ?? null, returnedReason: draft && reader === "OWN" ? s.returnedReason : null, returned: draft && s.returnedReason !== null, feedback: facts.feedback,
    head: done || reader === "HEAD" || (reader === "PRINCIPAL" && s.headAt) ? head : null,
    reviewer: done || reader === "PRINCIPAL" ? reviewer : null,
    partsHidden: reader === "OWN" && !draft && !done,
    score: { parts: score.parts.map((p) => ({ ...p, grade: partGrade(form, p) })), total: score.total ?? null, outOf: score.outOf ?? null, grade: score.grade ?? null },
    // What a form begins with. Until the sheet is done its person is sent their own count here too, never the head's.
    can, marksFrom: mine ? mine.marks : reader === "OWN" && !done ? claims(form, self) : settled(form, { ...s, reviewedAt: null }, self),
  };
}
/** Its person may fetch it again until the head, or the principal where there was no head's stage, has written their part. */
const mayFetch = (s: Sheet) => (s.stage === "HEAD" && s.headJson === "{}") || (s.stage === "REVIEWER" && s.headAt === null && s.reviewerJson === "{}");
const mayTakeOver = (s: Sheet, places: Places, today: string) => s.stage === "HEAD" && (s.round.closesOn < today || places.headOf(s.membershipId, s.membership.userId) === null);

async function namesOf(sheets: readonly Sheet[]): Promise<Map<string, string>> {
  const ids = [...new Set(sheets.flatMap((s) => [s.headByUserId, s.reviewedByUserId]).filter((x): x is string => x !== null))];
  return new Map((await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
}

/** My own sheets, the newest year first. Somebody who joined after the round was opened is given theirs here. */
export async function myAppraisalSheets(ctx: ActiveContext): Promise<{ sheets: AppraisalSheetView[] }> {
  const desk = await collegeDesk(ctx, SUBJECTS);
  const { schoolId } = desk;
  const places = await placesOf(schoolId);
  const zone = await schoolZone(schoolId);
  const mine = () => db.appraisalSheet.findMany({ where: { schoolId, membership: { userId: desk.userId } }, select: SHEET, orderBy: [{ round: { year: "desc" } }, { id: "asc" }] });
  let sheets = await mine();
  const missing = await db.appraisalRound.findMany({ where: { schoolId, closedAt: null, form: { in: APPRAISAL_FORMS.filter((f) => SUBJECTS_OF[f].includes(desk.role)) }, id: { notIn: sheets.map((s) => s.roundId) } }, select: { id: true, form: true, year: true } });
  let joined = false;
  for (const r of missing) {
    const me = (await peopleFor(schoolId, r.form as AppraisalForm, r.year, zone, places.principals)).find((p) => p.userId === desk.userId);
    if (!me) continue;
    // Opened twice at once, one of the two makes it and both read it.
    await db.appraisalSheet.createMany({ data: [{ schoolId, roundId: r.id, membershipId: me.membershipId }], skipDuplicates: true });
    joined = true;
  }
  if (joined) sheets = await mine();
  const names = await namesOf(sheets);
  const views: AppraisalSheetView[] = [];
  for (const s of sheets) views.push(await viewOf(ctx, s, "OWN", places, names));
  return { sheets: views };
}

export async function oneAppraisalSheet(ctx: ActiveContext, id: string): Promise<AppraisalSheetView> {
  const desk = await collegeDesk(ctx, READ);
  const [s, places] = await Promise.all([readSheet(db, desk.schoolId, id), placesOf(desk.schoolId)]);
  if (!s) throw notHere();
  return viewOf(ctx, s, readerOf(desk, s, places), places, await namesOf([s]));
}

/** The sheets of a head's own teachers: every round that is open, and the newest one. */
export async function departmentAppraisals(ctx: ActiveContext): Promise<{ rounds: AppraisalRoundView[] }> {
  const desk = await collegeDesk(ctx, ["HOD"]);
  const { schoolId } = desk;
  const [rounds, places, zone] = await Promise.all([db.appraisalRound.findMany({ where: { schoolId, form: { not: "LIBRARIAN" } }, orderBy: [{ year: "desc" }, { form: "asc" }], select: ROUND }), placesOf(schoolId), schoolZone(schoolId)]);
  const shown = rounds.filter((r, i) => i === 0 || r.closedAt === null);
  const sheets = (await db.appraisalSheet.findMany({ where: { schoolId, roundId: { in: shown.map((r) => r.id) } }, select: SHEET })).filter((s) => places.headOf(s.membershipId, s.membership.userId)?.userId === desk.userId);
  return { rounds: shown.map((r) => roundView(r, sheets.filter((s) => s.roundId === r.id), places, todayKey(zone))).filter((r) => r.people.length > 0) };
}

/* ------------------------------------------------------------ the steps */

/** The round held so that it cannot be closed meanwhile, and the sheet locked and read again. */
async function lockedSheet(tx: Tx, schoolId: string, read: Pick<Sheet, "id" | "roundId">, version: string): Promise<Sheet> {
  await tx.$queryRaw`SELECT id FROM "AppraisalRound" WHERE id = ${read.roundId} AND "schoolId" = ${schoolId} FOR SHARE`;
  await tx.$queryRaw`SELECT id FROM "AppraisalSheet" WHERE id = ${read.id} AND "schoolId" = ${schoolId} FOR UPDATE`;
  const s = await readSheet(tx, schoolId, read.id);
  if (!s) throw notHere();
  if (s.round.closedAt) throw new RuleRefusal("appraisalRound.refuseClosed", 409);
  if (versionOf(s) !== version) throw new RuleRefusal("appraisalRound.refuseChanged", 409);
  return s;
}

/** The person's own part: a draft kept, sent on with the records' figures as they stand, or fetched again. */
export async function stepMine(ctx: ActiveContext, input: AppraisalMine): Promise<AppraisalSheetView> {
  const desk = await collegeDesk(ctx, SUBJECTS);
  const { schoolId } = desk;
  const read = await db.appraisalSheet.findFirst({ where: { id: input.sheetId, schoolId, membership: { userId: desk.userId } }, select: SHEET });
  if (!read) throw notHere();
  const form = formOf(read);
  const zone = await schoolZone(schoolId);
  const today = todayKey(zone);
  if (input.step !== "TAKE_BACK" && today < read.round.opensOn) throw new RuleRefusal("appraisalRound.refuseNotOpen", 409, { date: isoToDisplayDate(read.round.opensOn) });
  const listed = input.activities.filter((a) => (APPRAISAL_ACTIVITIES[form] as readonly string[]).includes(a.code));
  if (listed.length !== input.activities.length) throw new RuleRefusal("appraisalRound.refuseActivity", 422, undefined, "activities");
  const figures = form === "LIBRARIAN" ? APPRAISAL_FIGURES.flatMap((f) => (input.figures?.[f] == null ? [] : [{ code: f, text: String(input.figures[f]) }])) : [];
  if (figures.some((f) => f.code === "DATABASE_PERCENT") && figures.some((f) => f.code === "CATALOGUE_PERCENT")) throw new RuleRefusal("appraisalRound.refuseTwoCatalogues", 422, undefined, "CATALOGUE_PERCENT");
  const draft: Self = { activities: [...listed, ...figures], words: input.words };
  const places = await placesOf(schoolId);
  const records = input.step === "SEND" ? await yearRecords(ctx, { schoolId, ids: places.allOf(read.membershipId), form, year: read.round.year, zone }) : null;
  const next = nextStage(places, { form, membershipId: read.membershipId, userId: desk.userId });
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const s = await lockedSheet(tx, schoolId, read, input.version);
    if (input.step === "TAKE_BACK") {
      if (!mayFetch(s)) throw new RuleRefusal("appraisalRound.refuseTakeBackOwn", 409);
      // The words stay, to be put right; the figures are read afresh when it is sent again.
      const { activities, words } = readJson<Self>(s.selfJson, {});
      await tx.appraisalSheet.update({ where: { id: s.id }, data: { stage: "SELF", sentAt: null, scoreJson: "{}", selfJson: JSON.stringify({ activities, words }) } });
    } else {
      if (s.stage !== "SELF") throw new RuleRefusal("appraisalRound.refuseSent", 409);
      if (!records) await tx.appraisalSheet.update({ where: { id: s.id }, data: { selfJson: JSON.stringify(draft) } });
      else {
        const self: Self = { teaching: records.teaching, leaveHalfDays: records.leaveHalfDays, papers: records.papers, ...draft };
        const score: Stored = { ...scoreOf(form, { ...known(self, {}), attendance: records.attendance, feedback: records.feedback }, claims(form, self)), feedback: records.feedback, countedTo: records.countedTo };
        await tx.appraisalSheet.update({ where: { id: s.id }, data: { stage: next, selfJson: JSON.stringify(self), scoreJson: JSON.stringify(score), sentAt: new Date(), returnedReason: null, headAt: null, headByUserId: null, reviewedAt: null, reviewedByUserId: null } });
      }
    }
    await audit({ schoolId, actorUserId: desk.userId, action: MINE_LOGGED[input.step], targetType: "AppraisalSheet", targetId: s.id, meta: { form, year: s.round.year } }, tx);
  });
  if (input.step === "SEND") await tellNext(desk, read, next, places);
  return oneAppraisalSheet(ctx, read.id);
}
const MINE_LOGGED = { SAVE: "appraisal.sheet.save", SEND: "appraisal.sheet.send", TAKE_BACK: "appraisal.sheet.takeBack" } as const;

/** The marks as they may stand for the stage: each count whole and no more than the person named, the ten points the principal's alone. */
function checkedMarks(form: AppraisalForm, stage: "HEAD" | "REVIEWER", sent: Partial<Marks>, claimed: Marks): Marks {
  const out: Marks = {};
  for (const code of APPRAISAL_MARKS[form] as readonly string[]) {
    const said = sent[code];
    if ((APPRAISAL_FIGURES as readonly string[]).includes(code)) {
      // Left empty, nobody checked it; the person's own figure does not stand for one.
      if (said !== undefined) out[code] = said;
      continue;
    }
    if (code === APPRAISAL_PRINCIPALS_MARK) {
      if (stage === "HEAD") continue;
      if (said === undefined || said > APPRAISAL_ACR_MOST) throw new RuleRefusal("appraisalRound.refuseAcr", 422, { most: APPRAISAL_ACR_MOST }, code);
      out[code] = said;
      continue;
    }
    const most = claimed[code] ?? 0;
    if (said === undefined || !Number.isInteger(said) || said > most) throw new RuleRefusal("appraisalRound.refuseCount", 422, { most }, code);
    out[code] = said;
  }
  if (out.DATABASE_PERCENT !== undefined && out.CATALOGUE_PERCENT !== undefined) throw new RuleRefusal("appraisalRound.refuseTwoCatalogues", 422, undefined, "CATALOGUE_PERCENT");
  return out;
}

/** The head of department's step, or the principal's. */
export async function stepSheet(ctx: ActiveContext, id: string, input: AppraisalStep): Promise<AppraisalSheetView> {
  const desk = await collegeDesk(ctx, ["HOD", "PRINCIPAL"]);
  const { schoolId } = desk;
  const [read, places] = await Promise.all([readSheet(db, schoolId, id), placesOf(schoolId)]);
  if (!read) throw notHere();
  const reader = readerOf(desk, read, places);
  if (reader === "OWN") throw new RuleRefusal("appraisal.notYourself", 409);
  const form = formOf(read);
  const today = todayKey(await schoolZone(schoolId));
  const stage = reader === "HEAD" ? "HEAD" : "REVIEWER";
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const s = await lockedSheet(tx, schoolId, read, input.version);
    const self = readJson<Self>(s.selfJson, {});
    const write = (data: Parameters<typeof tx.appraisalSheet.update>[0]["data"]) => tx.appraisalSheet.update({ where: { id: s.id }, data });
    const stored = readJson<Stored>(s.scoreJson, {});
    if (input.step === "ACCEPT") {
      if (s.stage !== stage) throw new RuleRefusal("appraisalRound.refuseStage", 409);
      const marks = checkedMarks(form, stage, input.marks, claims(form, self));
      const scoreJson = JSON.stringify({ ...stored, ...scoreOf(form, known(self, stored), marks), feedback: stored.feedback ?? null });
      const json = JSON.stringify({ marks, words: input.words } satisfies Part);
      await write(stage === "HEAD" ? { stage: "REVIEWER", headJson: json, headAt: new Date(), headByUserId: desk.userId, scoreJson } : { stage: "DONE", reviewerJson: json, reviewedAt: new Date(), reviewedByUserId: desk.userId, scoreJson });
    } else if (input.step === "RETURN") {
      if (s.stage !== stage) throw new RuleRefusal("appraisalRound.refuseStage", 409);
      await write({ stage: "SELF", returnedReason: input.reason, selfJson: JSON.stringify({ activities: self.activities, words: self.words }), headJson: "{}", reviewerJson: "{}", scoreJson: "{}", sentAt: null, headAt: null, headByUserId: null, reviewedAt: null, reviewedByUserId: null });
    } else if (input.step === "TAKE_BACK") {
      // Their words stay in the boxes, to be put right and given again.
      if (stage === "HEAD") {
        if (s.stage !== "REVIEWER" || !s.headAt) throw new RuleRefusal("appraisalRound.refuseTakeBack", 409);
        await write({ stage: "HEAD", headAt: null, headByUserId: null });
      } else {
        if (s.stage !== "DONE") throw new RuleRefusal("appraisalRound.refuseTakeBack", 409);
        await write({ stage: "REVIEWER", reviewedAt: null, reviewedByUserId: null });
      }
    } else {
      if (stage !== "REVIEWER" || !mayTakeOver(s, places, today)) throw new RuleRefusal("appraisalRound.refuseTakeOver", 409);
      // What a head wrote and took back before they left goes with the stage nobody finished.
      await write({ stage: "REVIEWER", headJson: "{}" });
    }
    await audit({ schoolId, actorUserId: desk.userId, action: STEP_LOGGED[input.step], targetType: "AppraisalSheet", targetId: s.id, meta: { form, year: s.round.year, stage: s.stage } }, tx);
  });
  const about = { year: yearLabel(read.round.year) };
  if (input.step === "ACCEPT" && stage === "HEAD") await tellNext(desk, read, "REVIEWER", places);
  if (input.step === "ACCEPT" && stage === "REVIEWER") await tell(schoolId, read.membership.userId, "Done", about, MY_PAGE);
  if (input.step === "RETURN") await tell(schoolId, read.membership.userId, "Returned", about, MY_PAGE);
  return oneAppraisalSheet(ctx, id);
}
const STEP_LOGGED = { ACCEPT: "appraisal.sheet.accept", RETURN: "appraisal.sheet.return", TAKE_BACK: "appraisal.sheet.undo", TAKE_OVER: "appraisal.sheet.takeOver" } as const;

/* ------------------------------------------------------------ who is told */

async function tellNext(desk: Desk, s: Sheet, stage: "HEAD" | "REVIEWER", places: Places): Promise<void> {
  const about = { year: yearLabel(s.round.year), name: s.membership.user.name };
  const head = stage === "HEAD" ? places.headOf(s.membershipId, s.membership.userId) : null;
  if (head) return tell(desk.schoolId, head.userId, "Waiting", about, `${HEADS_PAGE}/${s.id}`);
  for (const userId of places.principals) await tell(desk.schoolId, userId, "Waiting", about, `${PRINCIPALS_PAGE}/${s.id}`);
}
/** The step is written and stands: a notice that cannot be sent must not say that it failed. What was decided, and why a sheet came back, is read on the page and never in the notice. */
async function tell(schoolId: string, userId: string, what: "Opened" | "Waiting" | "Returned" | "Done", vars: Record<string, string>, url: string): Promise<void> {
  await notify({ userId, schoolId, kind: "SYSTEM", titleKey: `appraisalRound.notif${what}Title` as TranslationKey, titleVars: vars, bodyKey: `appraisalRound.notif${what}Body` as TranslationKey, bodyVars: vars, url }).catch(() => {});
}
