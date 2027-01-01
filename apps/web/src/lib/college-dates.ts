import "server-only";
import { createHash } from "node:crypto";
import { type CollegeDates, type CollegeDateSave, type CollegeDateView, type MyDates } from "@edulink/contracts";
import { assertMayBeNamed, closedRoles, oneBreak, peopleToName, POINT_READERS, POINT_STAFF, POINT_WRITERS } from "./approval-points";
import { audit } from "./audit";
import { collegeDesk } from "./college-office";
import { addDaysToKey, todayKey } from "./dates";
import { db } from "./db";
import { getT } from "./i18n/server";
import { iqacActor } from "./iqac";
import { isModuleOn } from "./modules";
import { noticeDate } from "./notice-dates";
import { notify } from "./notify";
import { councilWindows } from "./regulator-calendar";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { AccessError } from "./tenancy";

/**
 * THE COLLEGE'S OWN DATES BESIDE ITS COUNCILS' (COUNCIL-09, 29 December 2026). The office and the quality desk write
 * them, the principal reads, and whoever is named sees their own under "Points I answer" and marks them done. What comes
 * near is told by the approvals:remind job (approval-reminders.ts), with the papers and the points.
 */
type Tx = typeof db;
const DAY = 86_400_000;
const DESK_PAGE = "/iqac/dates";
const MY_PAGE = "/staff/points";

const SELECT = { id: true, title: true, body: true, dueOn: true, ownerMembershipId: true, note: true, doneOn: true, owner: { select: { status: true, leftAt: true, role: true, user: { select: { name: true, preferredName: true, disabledAt: true } } } } } as const;
type Row = { id: string; title: string; body: string | null; dueOn: string; ownerMembershipId: string | null; note: string; doneOn: string | null };
const versionOf = (r: Row): string => createHash("sha256").update(JSON.stringify([r.title, r.body, r.dueOn, r.ownerMembershipId, r.note, r.doneOn])).digest("hex").slice(0, 24);
const leftTo = (dueOn: string, today: string) => Math.round((Date.parse(`${dueOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
const zoneOf = async (schoolId: string) => (await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
const notFound = () => new AccessError("access.entryNotFound", "NOT_FOUND");
const inTx = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => db.$tenantTransaction((raw) => work(raw as Tx));
const OPEN_FIRST = [{ dueOn: "asc" }, { title: "asc" }, { id: "asc" }] as const;

type Found = Row & { owner: { status: string; leftAt: Date | null; role: string; user: { name: string; preferredName: string | null; disabledAt: Date | null } } | null };
const view = (r: Found, today: string, closed: readonly string[]): CollegeDateView => ({
  id: r.id,
  title: r.title,
  body: r.body,
  dueOn: r.dueOn,
  daysLeft: leftTo(r.dueOn, today),
  ownerMembershipId: r.ownerMembershipId,
  ownerName: r.owner ? (r.owner.user.preferredName ?? r.owner.user.name) : null,
  ownerGone: Boolean(r.owner && (r.owner.status !== "ACTIVE" || r.owner.leftAt || r.owner.user.disabledAt || closed.includes(r.owner.role))),
  note: r.note,
  doneOn: r.doneOn,
  version: versionOf(r),
});

export async function collegeDates(ctx: ActiveContext, asked: { all?: "1" } = {}): Promise<CollegeDates> {
  const d = await iqacActor(ctx, POINT_READERS);
  const canWrite = (POINT_WRITERS as readonly string[]).includes(d.role);
  const today = todayKey(await zoneOf(d.schoolId));
  const since = addDaysToKey(today, -365);
  const recent = { schoolId: d.schoolId, doneOn: asked.all ? { not: null } : { gte: since } };
  const [t, closed, open, done, allDone, people] = await Promise.all([
    getT(),
    closedRoles(db, d.schoolId),
    db.collegeDate.findMany({ where: { schoolId: d.schoolId, doneOn: null }, orderBy: [...OPEN_FIRST], select: SELECT }),
    db.collegeDate.findMany({ where: recent, orderBy: [{ doneOn: "desc" }, { dueOn: "desc" }, { id: "asc" }], select: SELECT }),
    db.collegeDate.count({ where: { schoolId: d.schoolId, doneOn: { not: null } } }),
    canWrite ? peopleToName(ctx) : [],
  ]);
  const { councils, waiting } = await councilWindows(d.schoolId, today, t);
  return { canWrite, councils, waiting, open: open.map((r) => view(r, today, closed)), done: done.map((r) => view(r, today, closed)), olderDone: allDone - done.length, people };
}

/** Tells the person named, once: the date and its day, for the page where they mark it done. */
async function tellNamed(schoolId: string, dateId: string, byUserId: string): Promise<void> {
  const row = await db.collegeDate.findFirst({ where: { id: dateId, schoolId, doneOn: null }, select: { title: true, dueOn: true, owner: { select: { userId: true } } } });
  if (!row?.owner || row.owner.userId === byUserId) return;
  await notify({ userId: row.owner.userId, schoolId, kind: "SYSTEM", titleKey: "collegeDates.notifNamed", bodyKey: "collegeDates.notifNamedBody", bodyVars: { title: row.title, date: noticeDate(row.dueOn, "plain") }, url: MY_PAGE }).catch((error) => console.error("[college-dates] notice", error instanceof Error ? error.name : "failed"));
}

/**
 * Write a date, or put one right with its id and the version it was read with. The same title on the same day is one
 * date: sent twice, by a slow press or by two people, it stays one, and another person or note for it is refused rather
 * than written over.
 */
export async function saveCollegeDate(ctx: ActiveContext, input: CollegeDateSave): Promise<{ id: string; changed: boolean }> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  const data = { title: input.title.trim(), body: input.body, dueOn: input.dueOn, ownerMembershipId: input.ownerMembershipId, note: oneBreak(input.note) };
  const same = (r: Row) => r.title === data.title && r.body === data.body && r.dueOn === data.dueOn && r.ownerMembershipId === data.ownerMembershipId && r.note === data.note;
  const out = await inTx(async (tx) => {
    // The college's dates one writer at a time: the rule of one title a day is asked and written under it.
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`college-dates:${d.schoolId}`}))`;
    const before = input.id ? await tx.collegeDate.findFirst({ where: { id: input.id, schoolId: d.schoolId }, select: SELECT }) : null;
    if (input.id && !before) throw notFound();
    if (before && same(before)) return { id: before.id, changed: false, tell: false };
    if (before && input.version !== versionOf(before)) throw new RuleRefusal("collegeDates.refuseChanged", 409);
    const twin = await tx.collegeDate.findFirst({ where: { schoolId: d.schoolId, title: data.title, dueOn: data.dueOn, ...(before ? { id: { not: before.id } } : {}) }, select: SELECT });
    if (twin && !before && same(twin)) return { id: twin.id, changed: false, tell: false };
    if (twin) throw new RuleRefusal("collegeDates.refuseTwice", 409, undefined, "title");
    // A person who has since left may stay on a date whose other words are put right; nobody gone is named anew.
    if (data.ownerMembershipId && data.ownerMembershipId !== before?.ownerMembershipId) await assertMayBeNamed(tx, d.schoolId, data.ownerMembershipId);
    const row = before ? await tx.collegeDate.update({ where: { id: before.id }, data, select: { id: true } }) : await tx.collegeDate.create({ data: { schoolId: d.schoolId, ...data, createdByUserId: d.userId }, select: { id: true } });
    const fields = before ? (Object.keys(data) as (keyof typeof data)[]).filter((k) => before[k] !== data[k]) : [];
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: before ? "college.date.change" : "college.date.add", targetType: "CollegeDate", targetId: row.id, meta: { dueOn: data.dueOn, named: Boolean(data.ownerMembershipId), ...(before ? { fields, before: { dueOn: before.dueOn } } : {}) } }, tx);
    return { id: row.id, changed: true, tell: Boolean(data.ownerMembershipId) && !before?.doneOn && (!before || before.ownerMembershipId !== data.ownerMembershipId || before.dueOn !== data.dueOn) };
  });
  if (out.tell) await tellNamed(d.schoolId, out.id, d.userId);
  return { id: out.id, changed: out.changed };
}

/** Marked done today, or open again. Pressed twice, the first day stands. */
async function writeDone(tx: Tx, who: { schoolId: string; userId: string }, where: { id: string; ownerMembershipId?: string }, done: boolean, today: string): Promise<void> {
  const row = await tx.collegeDate.findFirst({ where: { ...where, schoolId: who.schoolId }, select: { id: true } });
  if (!row) throw notFound();
  const written = await tx.collegeDate.updateMany({ where: { ...where, schoolId: who.schoolId, doneOn: done ? null : { not: null } }, data: { doneOn: done ? today : null } });
  if (written.count) await audit({ schoolId: who.schoolId, actorUserId: who.userId, action: done ? "college.date.done" : "college.date.open", targetType: "CollegeDate", targetId: row.id }, tx);
}
export async function markCollegeDate(ctx: ActiveContext, id: string, done: boolean): Promise<void> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  const today = todayKey(await zoneOf(d.schoolId));
  await inTx((tx) => writeDone(tx, d, { id }, done, today));
}

/** Taken off for good: a date is a reminder and no record of the council's. The log keeps that there was one. */
export async function removeCollegeDate(ctx: ActiveContext, id: string): Promise<void> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  await inTx(async (tx) => {
    const row = await tx.collegeDate.findFirst({ where: { id, schoolId: d.schoolId }, select: { dueOn: true } });
    if (!row || (await tx.collegeDate.deleteMany({ where: { id, schoolId: d.schoolId } })).count === 0) throw notFound();
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.date.remove", targetType: "CollegeDate", targetId: id, meta: { dueOn: row.dueOn } }, tx);
  });
}

/* --------------------------------------------------- the person named */

const DONE_SHOWN_DAYS = 30;
/** The dates that name the reader, whatever their staff role; none while the quality cell is switched off, as nobody can write one then. */
export async function myDates(ctx: ActiveContext): Promise<MyDates> {
  const d = await collegeDesk(ctx, POINT_STAFF);
  if (!(await isModuleOn(d.schoolId, "IQAC"))) return { items: [] };
  const today = todayKey(await zoneOf(d.schoolId));
  const rows = await db.collegeDate.findMany({ where: { schoolId: d.schoolId, ownerMembershipId: d.membershipId, OR: [{ doneOn: null }, { doneOn: { gte: addDaysToKey(today, -DONE_SHOWN_DAYS) } }] }, orderBy: [...OPEN_FIRST], select: { id: true, title: true, body: true, dueOn: true, note: true, doneOn: true } });
  return { items: [...rows.filter((r) => !r.doneOn), ...rows.filter((r) => r.doneOn)].map((r) => ({ ...r, daysLeft: leftTo(r.dueOn, today) })) };
}
export async function markMyDate(ctx: ActiveContext, id: string, done: boolean): Promise<void> {
  const d = await collegeDesk(ctx, POINT_STAFF, "IQAC");
  const today = todayKey(await zoneOf(d.schoolId));
  await inTx((tx) => writeDone(tx, d, { id, ownerMembershipId: d.membershipId }, done, today));
}

/* ------------------------------------------------- somebody leaves */

/** The open dates of a member of staff who leaves are nobody's, taken from them in the leaving's own transaction. How many there were. */
export async function datesOfLeaver(tx: Tx, schoolId: string, membershipId: string): Promise<number> {
  return (await tx.collegeDate.updateMany({ where: { schoolId, ownerMembershipId: membershipId, doneOn: null }, data: { ownerMembershipId: null } })).count;
}
/** And the office and the coordinator are told to name another. */
export async function tellDatesToNameAnother(schoolId: string, count: number): Promise<void> {
  if (count === 0 || !(await isModuleOn(schoolId, "IQAC"))) return;
  const desk = await db.membership.findMany({ where: { schoolId, status: "ACTIVE", leftAt: null, role: { in: [...POINT_WRITERS] } }, select: { userId: true } });
  for (const userId of new Set(desk.map((m) => m.userId))) await notify({ userId, schoolId, kind: "SYSTEM", ...(count === 1 ? { titleKey: "collegeDates.notifLeftOne" as const } : { titleKey: "collegeDates.notifLeftMany" as const, titleVars: { count } }), bodyKey: "collegeDates.notifLeftBody", url: DESK_PAGE }).catch((error) => console.error("[college-dates] notice", error instanceof Error ? error.name : "failed"));
}
