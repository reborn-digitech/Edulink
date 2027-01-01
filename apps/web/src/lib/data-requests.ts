import "server-only";
import {
  COLLEGE_KINDS,
  DATA_REQUESTS_A_PAGE,
  DATA_REQUESTS_OPEN_MAX,
  NOTICE_VERSION,
  type DataRequestAnswer,
  type DataRequestAsk,
  type DataRequestCorrect,
  type DataRequestDay,
  type DataRequestEntry,
  type DataRequestKind,
  type DataRequestStatus,
  type DeskDataRequest,
  type MyData,
  type MyDataRequest,
  type PrivacyDesk,
  type PrivacyDeskQuery,
} from "@edulink/contracts";
import { db } from "./db";
import { eachCollege } from "./each-college";
import { audit } from "./audit";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { collegeDesk, nameOf, officeUserIds } from "./college-office";
import { breachesOf } from "./data-breaches";
import { addDaysToKey, safeTimeZone, todayKey } from "./dates";
import { noticeDate } from "./notice-dates";
import { notify, type NotifyInput } from "./notify";
import { noticeOfCollege, placesOf, shownTo } from "./privacy-notice";
import { forOwnSchools, forSchool } from "./tenant-context";
import { countsUnderEighteenById } from "./under-eighteen";
import type { Role } from "./constants";
import type { ActiveContext } from "./session";

/**
 * WHAT PEOPLE ASK A COLLEGE ABOUT THEIR DATA (29 December 2026; the data protection law of 2023): to see it, correct it, erase
 * it, take a permission back, name somebody to act for them, or a complaint. Asked by the person in the app, or entered by the
 * office for whoever asked on paper; the office and the principal set the day it is due and answer it, once.
 *
 * The register holds what was asked and what was answered, never the data. No number of days is written here: the college sets
 * the day itself, and a request without one stands first in its list.
 */
export const PRIVACY_KEEPERS: readonly Role[] = ["ADMIN", "PRINCIPAL"];
export const PRIVACY_PAGE = "/account/privacy";
export const REGISTER_PAGE = "/admin/privacy";
type Tx = typeof db;
const NO_DAY = "";

const notFound = () => new AccessError("access.entryNotFound", "NOT_FOUND");
const isTaken = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

/** Told after the write stands; one that fails is not a reason to undo it. */
export async function tell(notices: NotifyInput[]): Promise<void> {
  await Promise.all(notices.map((n) => notify(n).catch((error) => console.error("[privacy] notify", error instanceof Error ? error.name : "error"))));
}

/** The account a person goes by today: one that was joined to another is closed and reads nothing. */
async function accountNow(tx: Tx, userId: string): Promise<string> {
  let id = userId;
  for (let i = 0; i < 5; i++) {
    const next = (await tx.user.findUnique({ where: { id }, select: { mergedIntoUserId: true } }))?.mergedIntoUserId;
    if (!next) return id;
    id = next;
  }
  return id;
}

/* -------------------------------------------------------------------------- */
/* The person                                                                   */
/* -------------------------------------------------------------------------- */

const ROW = { id: true, schoolId: true, userId: true, askedByName: true, aboutMembershipId: true, kind: true, words: true, receivedOn: true, dueOn: true, answeredOn: true, status: true, note: true, updatedAt: true } as const;

/**
 * What a guardian asked in the app about this student, whom the college then took for under eighteen: the student's to read
 * from eighteen, with the answer, as the guardian then reads it no longer. Of a request made on paper the register does not
 * say who the asker is to the student, so it is not shown.
 */
export async function askedByGuardians(userId: string, schoolId: string, timeZone: string) {
  return forSchool(schoolId, async () => {
    const own = await db.membership.findMany({ where: { schoolId, userId }, select: { id: true } });
    const rows = own.length
      ? await db.dataRequest.findMany({ where: { schoolId, aboutMembershipId: { in: own.map((m) => m.id) }, askedByName: null, OR: [{ userId: null }, { userId: { not: userId } }] }, orderBy: [{ receivedOn: "desc" }, { createdAt: "desc" }, { id: "asc" }], select: { ...ROW, user: { select: { name: true, preferredName: true } } } })
      : [];
    return rows.length && !(await countsUnderEighteenById(userId, timeZone)) ? rows : [];
  });
}

/** The colleges that hold the reader's data, whether each has shown them the notice, and what they have asked, the newest first. */
export async function myData(ctx: ActiveContext): Promise<MyData> {
  const userId = ctx.user.id;
  const places = await placesOf(userId);
  const ids = places.map((p) => p.schoolId);
  const seen = await shownTo(userId, ids);
  const rows = ids.length
    ? await forOwnSchools(userId, ids, () =>
        db.dataRequest.findMany({ where: { userId, schoolId: { in: ids } }, orderBy: [{ receivedOn: "desc" }, { createdAt: "desc" }, { id: "asc" }], select: { ...ROW, about: { select: { user: { select: { name: true, preferredName: true } } } } } }),
      )
    : [];
  const about = await Promise.all(places.map(async (p) => (await askedByGuardians(userId, p.schoolId, p.timeZone)).map((r) => ({ ...shape(r), college: p.name, about: null, askedBy: r.user ? nameOf(r.user) : null }))));
  return {
    noticeVersion: NOTICE_VERSION,
    colleges: places.map((p) => ({ schoolId: p.schoolId, name: p.name, children: p.children, seenAt: seen.get(p.schoolId)?.toISOString() ?? null })),
    requests: rows.map((r) => {
      const place = places.find((p) => p.schoolId === r.schoolId)!;
      const grown = r.aboutMembershipId !== null && !place.children.some((c) => c.studentMembershipId === r.aboutMembershipId);
      // From eighteen what the college says of a student's data is the student's alone.
      return { ...shape(r), college: place.name, about: r.about ? nameOf(r.about.user) : null, note: grown ? null : r.note };
    }),
    askedAboutMe: about.flat(),
  };
}

const shape = (r: { id: string; schoolId: string; kind: string; words: string; receivedOn: string; dueOn: string; answeredOn: string | null; status: string; note: string }): Omit<MyDataRequest, "college" | "about"> => ({ id: r.id, schoolId: r.schoolId, kind: r.kind as DataRequestKind, words: r.words, receivedOn: r.receivedOn, dueOn: r.dueOn || null, answeredOn: r.answeredOn, status: r.status as DataRequestStatus, note: r.note });

/** Asked in the app. The same words about the same person while the first is open are the first; the database holds that for two presses at once. */
export async function askAboutData(ctx: ActiveContext, input: DataRequestAsk): Promise<{ id: string }> {
  const userId = ctx.user.id;
  const place = (await placesOf(userId)).find((p) => p.schoolId === input.schoolId);
  const about = input.studentMembershipId ?? null;
  if (!place || (about && !place.children.some((c) => c.studentMembershipId === about))) throw notFound();
  const { schoolId } = place;
  const same = { schoolId, userId, kind: input.kind, aboutMembershipId: about, words: input.words, status: "OPEN" };
  return forSchool(schoolId, async () => {
    const standing = () => db.dataRequest.findFirst({ where: same, select: { id: true } });
    const already = await standing();
    if (already) return already;
    if ((await db.dataRequest.count({ where: { schoolId, userId, status: "OPEN" } })) >= DATA_REQUESTS_OPEN_MAX) throw new RuleRefusal("dataPrivacy.refuseTooMany", 409, { max: DATA_REQUESTS_OPEN_MAX });
    const today = todayKey(place.timeZone);
    let row: { id: string; toldToday: boolean };
    try {
      row = await db.$tenantTransaction(async (raw) => {
        const tx = raw as Tx;
        // One request of a person at a time, so that two at once do not both find that none came before them today.
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`DataRequest:${schoolId}:${userId}`}))`;
        const toldToday = (await tx.dataRequest.count({ where: { schoolId, userId, askedByName: null, receivedOn: today } })) > 0;
        const made = await tx.dataRequest.create({ data: { ...same, receivedOn: today, dueOn: NO_DAY, byUserId: userId }, select: { id: true } });
        await audit({ schoolId, actorUserId: userId, action: "dataRequest.ask", targetType: "DataRequest", targetId: made.id, meta: { kind: input.kind } }, tx);
        return { ...made, toldToday };
      });
    } catch (error) {
      const first = isTaken(error) ? await standing() : null;
      if (!first) throw error;
      return first;
    }
    // Told once a day of one person, however often they ask and take it back: every request stands in the register.
    if (row.toldToday) return { id: row.id };
    const keepers = (await officeUserIds(schoolId, PRIVACY_KEEPERS)).filter((id) => id !== userId);
    await tell(keepers.map((id) => ({ userId: id, schoolId, kind: "SYSTEM", titleKey: "dataPrivacy.noticeAsked", bodyKey: "dataPrivacy.noticeAskedBody", url: REGISTER_PAGE, meta: { event: "dataRequest.ask" } })));
    return { id: row.id };
  });
}

/** The row as it stands, held until the transaction ends. */
async function held(tx: Tx, schoolId: string, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "DataRequest" WHERE "id" = ${id} AND "schoolId" = ${schoolId} FOR UPDATE`;
  const row = await tx.dataRequest.findFirst({ where: { id, schoolId }, select: { ...ROW, decidedByUserId: true } });
  if (!row) throw notFound();
  return row;
}

/** Taken back by whoever asked, while it is open. */
export async function withdrawRequest(ctx: ActiveContext, id: string): Promise<void> {
  const userId = ctx.user.id;
  const ids = (await placesOf(userId)).map((p) => p.schoolId);
  const mine = ids.length ? await forOwnSchools(userId, ids, () => db.dataRequest.findFirst({ where: { id, userId, schoolId: { in: ids } }, select: { schoolId: true } })) : null;
  if (!mine) throw notFound();
  const { schoolId } = mine;
  await forSchool(schoolId, () =>
    db.$tenantTransaction(async (raw) => {
      const tx = raw as Tx;
      const was = await held(tx, schoolId, id);
      if (was.status === "WITHDRAWN") return;
      if (was.status !== "OPEN") throw new RuleRefusal("dataPrivacy.refuseClosed", 409);
      await tx.dataRequest.update({ where: { id }, data: { status: "WITHDRAWN", answeredOn: todayKey((await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone) } });
      await audit({ schoolId, actorUserId: userId, action: "dataRequest.withdraw", targetType: "DataRequest", targetId: id, meta: { kind: was.kind } }, tx);
    }),
  );
}

/* -------------------------------------------------------------------------- */
/* The office and the principal                                                 */
/* -------------------------------------------------------------------------- */

const DESK_ROW = { ...ROW, user: { select: { name: true, preferredName: true, mergedIntoUserId: true } }, about: { select: { studentCode: true, leftAt: true, user: { select: { name: true, preferredName: true } } } } } as const;

export async function privacyDesk(ctx: ActiveContext, asks: PrivacyDeskQuery = {}): Promise<PrivacyDesk> {
  const { schoolId, userId } = await collegeDesk(ctx, PRIVACY_KEEPERS);
  const timeZone = safeTimeZone((await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone);
  const today = todayKey(timeZone);
  const closed = { schoolId, status: { not: "OPEN" } };
  const total = await db.dataRequest.count({ where: closed });
  const pages = Math.max(1, Math.ceil(total / DATA_REQUESTS_A_PAGE));
  const page = Math.min(asks.page ?? 1, pages);
  const [open, done, breaches, notice] = await Promise.all([
    db.dataRequest.findMany({ where: { schoolId, status: "OPEN" }, orderBy: [{ dueOn: "asc" }, { receivedOn: "asc" }, { id: "asc" }], select: DESK_ROW }),
    db.dataRequest.findMany({ where: closed, orderBy: [{ answeredOn: "desc" }, { receivedOn: "desc" }, { id: "asc" }], skip: (page - 1) * DATA_REQUESTS_A_PAGE, take: DATA_REQUESTS_A_PAGE, select: DESK_ROW }),
    breachesOf(schoolId),
    noticeOfCollege(schoolId, asks.q),
  ]);
  const view = (r: (typeof open)[number]): DeskDataRequest => ({
    id: r.id,
    kind: r.kind as DataRequestKind,
    askedBy: r.user ? nameOf(r.user) : (r.askedByName ?? ""),
    about: r.about ? { name: nameOf(r.about.user), studentCode: r.about.studentCode, left: r.about.leftAt !== null } : null,
    words: r.words,
    receivedOn: r.receivedOn,
    dueOn: r.dueOn || null,
    answeredOn: r.answeredOn,
    status: r.status as DataRequestStatus,
    note: r.note,
    entered: r.askedByName !== null,
    own: r.userId === userId || r.user?.mergedIntoUserId === userId,
    late: r.status === "OPEN" && r.dueOn !== NO_DAY && r.dueOn < today,
    seen: r.updatedAt.toISOString(),
  });
  return { today, timeZone, open: open.map(view), closed: { items: done.map(view), total, page, pages }, breaches, notice };
}

/** The student a paper request is about, by the student code, those who have left among them: their data is held still. */
async function studentByCode(tx: Tx, schoolId: string, code: string | null | undefined): Promise<string | null> {
  if (!code) return null;
  const found = await tx.membership.findMany({ where: { schoolId, studentCode: { equals: code, mode: "insensitive" } }, select: { id: true }, take: 2 });
  if (found.length !== 1) throw new RuleRefusal("dataPrivacy.refuseNoStudent", 422, undefined, "studentCode");
  return found[0]!.id;
}

function checkDays(receivedOn: string, dueOn: string | null, today: string): void {
  if (receivedOn > today) throw new RuleRefusal("dataPrivacy.refuseAhead", 422, undefined, "receivedOn");
  if (dueOn !== null && dueOn < receivedOn) throw new RuleRefusal("dataPrivacy.refuseDueBefore", 422, undefined, "dueOn");
}

const TWICE_WITHIN_MS = 5 * 60_000;
const lockRegister = (tx: Tx, schoolId: string) => tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`DataRequest:${schoolId}`}))`;
const zoneOf = async (schoolId: string) => safeTimeZone((await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone);

/** A request made on paper or in person, for somebody who has no account or did not use it. */
export async function enterRequest(ctx: ActiveContext, input: DataRequestEntry): Promise<void> {
  const desk = await collegeDesk(ctx, PRIVACY_KEEPERS);
  const { schoolId, userId } = desk;
  checkDays(input.receivedOn, input.dueOn, todayKey(await zoneOf(schoolId)));
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockRegister(tx, schoolId);
    const aboutMembershipId = await studentByCode(tx, schoolId, input.studentCode);
    const data = { schoolId, askedByName: input.askedByName, kind: input.kind, aboutMembershipId, words: input.words, receivedOn: input.receivedOn, dueOn: input.dueOn ?? NO_DAY, byUserId: userId };
    if (await tx.dataRequest.findFirst({ where: { ...data, status: "OPEN", createdAt: { gt: new Date(Date.now() - TWICE_WITHIN_MS) } }, select: { id: true } })) return;
    const row = await tx.dataRequest.create({ data: { ...data, createdAt: new Date() }, select: { id: true } });
    await audit({ schoolId, actorUserId: userId, action: "dataRequest.enter", targetType: "DataRequest", targetId: row.id, meta: { kind: input.kind } }, tx);
  });
}

/** What the office entered put right, while it is open. What a person asked in the app is their own words and is not changed. */
export async function correctRequest(ctx: ActiveContext, id: string, input: DataRequestCorrect): Promise<void> {
  const { schoolId, userId } = await collegeDesk(ctx, PRIVACY_KEEPERS);
  checkDays(input.receivedOn, input.dueOn, todayKey(await zoneOf(schoolId)));
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const was = await held(tx, schoolId, id);
    if (was.askedByName === null) throw new RuleRefusal("dataPrivacy.refuseTheirWords", 409);
    if (was.status !== "OPEN") throw new RuleRefusal("dataPrivacy.refuseClosed", 409);
    const to = { askedByName: input.askedByName, kind: input.kind as string, words: input.words, receivedOn: input.receivedOn, dueOn: input.dueOn ?? NO_DAY, aboutMembershipId: await studentByCode(tx, schoolId, input.studentCode) };
    if ((Object.keys(to) as (keyof typeof to)[]).every((k) => to[k] === was[k])) return;
    if (was.updatedAt.toISOString() !== input.seen) throw new RuleRefusal("dataPrivacy.refuseChanged", 409);
    await tx.dataRequest.update({ where: { id }, data: to });
    await audit({ schoolId, actorUserId: userId, action: "dataRequest.correct", targetType: "DataRequest", targetId: id, meta: { kind: input.kind } }, tx);
  });
}

/** The day the college means to answer by; the person reads it beside their request. */
export async function setDueDay(ctx: ActiveContext, id: string, input: DataRequestDay): Promise<void> {
  const { schoolId, userId } = await collegeDesk(ctx, PRIVACY_KEEPERS);
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const was = await held(tx, schoolId, id);
    if (was.status !== "OPEN") throw new RuleRefusal("dataPrivacy.refuseClosed", 409);
    if (input.dueOn < was.receivedOn) throw new RuleRefusal("dataPrivacy.refuseDueBefore", 422, undefined, "dueOn");
    if (was.dueOn === input.dueOn) return;
    if (was.updatedAt.toISOString() !== input.seen) throw new RuleRefusal("dataPrivacy.refuseChanged", 409);
    await tx.dataRequest.update({ where: { id }, data: { dueOn: input.dueOn } });
    await audit({ schoolId, actorUserId: userId, action: "dataRequest.day", targetType: "DataRequest", targetId: id, meta: { dueOn: input.dueOn } }, tx);
  });
}

/**
 * The answer, given once: a second page finds the request closed. Nobody answers what they asked themself; the principal or
 * another person of the office does. Whoever asked in the app is told that there is an answer, never what it says; so is a
 * student who has turned eighteen since a guardian asked, as the answer is then theirs alone to read.
 */
export async function answerRequest(ctx: ActiveContext, id: string, input: DataRequestAnswer): Promise<void> {
  const { schoolId, userId } = await collegeDesk(ctx, PRIVACY_KEEPERS);
  const today = todayKey(await zoneOf(schoolId));
  const { asker, about } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const was = await held(tx, schoolId, id);
    // The same press sent twice: done, and nobody is told again.
    if (was.status === input.outcome && was.note === input.note && was.decidedByUserId === userId) return { asker: null, about: null };
    if (was.status !== "OPEN") throw new RuleRefusal("dataPrivacy.refuseClosed", 409);
    const asked = was.userId ? await accountNow(tx, was.userId) : null;
    if (asked === userId) throw new RuleRefusal("dataPrivacy.refuseOwn", 409);
    if (input.outcome === "WITHDRAWN" && was.askedByName === null) throw new RuleRefusal("dataPrivacy.refuseTheirs", 409, undefined, "outcome");
    if (was.updatedAt.toISOString() !== input.seen) throw new RuleRefusal("dataPrivacy.refuseChanged", 409);
    if (input.answeredOn > today || input.answeredOn < was.receivedOn) throw new RuleRefusal("dataPrivacy.refuseAnswerDay", 422, undefined, "answeredOn");
    await tx.dataRequest.update({ where: { id }, data: { status: input.outcome, note: input.note, answeredOn: input.answeredOn, decidedByUserId: userId } });
    await audit({ schoolId, actorUserId: userId, action: "dataRequest.answer", targetType: "DataRequest", targetId: id, meta: { kind: was.kind, outcome: input.outcome } }, tx);
    // What the office entered from paper does not say that a guardian asked.
    return { asker: asked, about: was.askedByName === null ? was.aboutMembershipId : null };
  });
  const student = about ? await db.membership.findFirst({ where: { id: about, schoolId }, select: { userId: true } }) : null;
  const grown = student && student.userId !== asker && !(await countsUnderEighteenById(student.userId, await zoneOf(schoolId))) ? student.userId : null;
  await tell([
    ...(asker ? [{ userId: asker, schoolId, kind: "SYSTEM" as const, titleKey: "dataPrivacy.noticeAnswered" as const, bodyKey: "dataPrivacy.noticeAnsweredBody" as const, url: PRIVACY_PAGE, meta: { event: "dataRequest.answer" } }] : []),
    ...(grown ? [{ userId: grown, schoolId, kind: "SYSTEM" as const, titleKey: "dataPrivacy.noticeAnsweredAbout" as const, bodyKey: "dataPrivacy.noticeAnsweredAboutBody" as const, url: PRIVACY_PAGE, meta: { event: "dataRequest.answer" } }] : []),
  ]);
}

/* -------------------------------------------------------------------------- */
/* The morning                                                                  */
/* -------------------------------------------------------------------------- */

/** A request whose day is this near, or has passed, or that has stood this long with no day set. */
const SOON_DAYS = 7;
const NO_DAY_AFTER = 3;

/** What each open request is to be told of this morning, if anything. */
export function requestStage(r: { receivedOn: string; dueOn: string }, today: string): "noDay" | "soon" | "late" | null {
  if (r.dueOn === NO_DAY) return addDaysToKey(r.receivedOn, NO_DAY_AFTER) <= today ? "noDay" : null;
  if (r.dueOn < today) return "late";
  return addDaysToKey(today, SOON_DAYS) >= r.dueOn ? "soon" : null;
}

/** With the approvals' reminders each morning: the office and the principal, once at each stage; the memory is a line of the college's log. Whoever asked is not chased to answer themself. */
export async function remindDataRequests(now: Date = new Date(), scope: { schoolIds?: string[] } = {}): Promise<{ requests: number; perSchool: Record<string, number>; failed?: number }> {
  const colleges = await db.school.findMany({ where: { kind: { in: [...COLLEGE_KINDS] }, removedAt: null, ...(scope.schoolIds ? { id: { in: scope.schoolIds } } : { isTestFixture: false }) }, orderBy: { id: "asc" }, select: { id: true, timezone: true } });
  const perSchool: Record<string, number> = {};
  const failed = await eachCollege("approvals:remind", colleges, async ({ id: schoolId, timezone }) => {
    const today = todayKey(safeTimeZone(timezone), now);
    const open = await db.dataRequest.findMany({ where: { schoolId, status: "OPEN" }, orderBy: [{ dueOn: "asc" }, { id: "asc" }], select: { id: true, userId: true, receivedOn: true, dueOn: true } });
    const due = open.flatMap((r) => {
      const stage = requestStage(r, today);
      // The day is part of the key, so that a day put later is told of afresh.
      return stage ? [{ ...r, stage, key: `${r.id}:${r.dueOn}:${stage}` }] : [];
    });
    if (due.length === 0) return;
    const [keepers, lines] = await Promise.all([officeUserIds(schoolId, PRIVACY_KEEPERS), db.auditLog.findMany({ where: { schoolId, action: "dataRequest.remind", targetId: { in: due.map((d) => d.key) } }, select: { targetId: true } })]);
    const told = new Set(lines.map((l) => l.targetId));
    for (const d of due) {
      const to = keepers.filter((id) => id !== d.userId);
      if (told.has(d.key) || to.length === 0) continue;
      const bodyKey = d.stage === "noDay" ? ("dataPrivacy.remindNoDay" as const) : d.stage === "late" ? ("dataPrivacy.remindLate" as const) : ("dataPrivacy.remindSoon" as const);
      await tell(to.map((userId) => ({ userId, schoolId, kind: "SYSTEM", titleKey: "dataPrivacy.remindTitle", bodyKey, bodyVars: { date: noticeDate(d.dueOn || d.receivedOn, "plain") }, url: REGISTER_PAGE, meta: { event: "dataRequest.remind", stage: d.stage } })));
      await audit({ schoolId, actorUserId: null, action: "dataRequest.remind", targetType: "DataRequest", targetId: d.key, meta: { stage: d.stage } });
      perSchool[schoolId] = (perSchool[schoolId] ?? 0) + 1;
    }
  });
  return { requests: Object.values(perSchool).reduce((a, b) => a + b, 0), perSchool, ...(failed ? { failed } : {}) };
}
