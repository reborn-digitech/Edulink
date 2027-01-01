import "server-only";
import {
  MODULE_OF_ROLE,
  suggestedLastDay,
  type ApprovalBody,
  type MyPoint,
  type MyPoints,
  type Point,
  type PointKind,
  type Points,
  type PointsAdd,
  type PointsQuery,
  type pointChangeSchema,
  type pointCloseSchema,
  type pointReplySchema,
  type pointSentSchema,
} from "@edulink/contracts";
import type { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { audit } from "./audit";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { assertCollege } from "./modules";
import { notify } from "./notify";
import { noticeDate } from "./notice-dates";
import { formatDateKey, isDateKey, todayKey } from "./dates";
import { schoolZone } from "./school-zone";
import { takeOwnUpload } from "./fresh-file";
import { deleteStoredFile } from "./storage";
import { ROLE_META, type Role } from "./constants";
import { translator, type Translate, type TranslationKey } from "./i18n/dictionary";
import { getLocale, getT } from "./i18n/server";
import type { FilingDocument } from "./iqac-filings";
import type { ActiveContext } from "./session";

/**
 * THE POINTS OF A LETTER, A RETURN OR A VISIT (24 Dec 2026): what a council, the university or a visiting team asks, one
 * person who answers and one last day.
 *
 * WHO. The office and the quality coordinator write, the principal reads. The person named, of any staff role that signs
 * in to work, sees the points that name them and the letter each stands under and nothing else of the register, while
 * they are named and at the college; they write the reply and its paper, until the office has sent it. The office sends
 * it to the council itself and marks the day here, and later what the council said.
 *
 * No line of the log and no notice carries a word of a point: a show-cause notice is not for whoever reads those.
 */
type Tx = typeof db;
/** What the point stands under: exactly one. */
export type PointUnder = { approvalId: string } | { filingId: string } | { visitId: string };
export type NewPoint = { kind: PointKind; text: string; receivedOn: string; dueOn: string | null; ownerMembershipId: string | null; /** The point this one asks again. */ followsId?: string | null };
export type PointRow = { id: string; kind: string; text: string; receivedOn: string; dueOn: string | null; ownerMembershipId: string | null; ownerName: string | null; reply: string; replyFileId: string | null; sentOn: string | null; result: string | null; closedOn: string | null; followsId: string | null };

export const POINT_WRITERS = ["ADMIN", "IQAC"] as const satisfies readonly Role[];
export const POINT_READERS = ["ADMIN", "IQAC", "PRINCIPAL"] as const satisfies readonly Role[];
/**
 * Whom a point may name: every role of a college's staff that signs in to do its work. Not SUPPORT, whose login the
 * owner's word of 27 October 2026 gives its payslips and profile and nothing else (role-gate.ts).
 */
export const POINT_STAFF = ["ADMIN", "PRINCIPAL", "FACULTY", "HOD", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS", "DRIVER", "LIBRARIAN", "WARDEN"] as const satisfies readonly Role[];
export const POINTS_PAGE = 50;
/** The most points one letter, return or visit holds; a council's longest list is far below it. */
export const POINTS_MAX = 300;
const PARENTS_SHOWN = { letters: 200, filings: 100, visits: 50 };
const OFFICE_PAGE = "/admin/approvals/points";
const MY_PAGE = "/staff/points";

type Desk = { schoolId: string; userId: string; membershipId: string; role: Role };
async function deskOf(ctx: ActiveContext, roles: readonly Role[]): Promise<Desk> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertCollege(ctx.schoolId);
  return { schoolId: ctx.schoolId, userId: ctx.user.id, membershipId: ctx.membershipId, role: ctx.role };
}
/** A browser's form ends a line with two characters and the phone's with one: kept as one, so that the same words compare as the same. */
export const oneBreak = (text: string) => text.replace(/\r\n?/g, "\n").trim();
const notFound = () => new AccessError("access.entryNotFound", "NOT_FOUND");
const inTx = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => db.$tenantTransaction((raw) => work(raw as Tx));

/* ---------------------------------------------------------------- reading */

/** Somebody at the college now: a point answers only to such a person, whatever its row still names. */
const HERE = { status: "ACTIVE", leftAt: null, role: { in: [...POINT_STAFF] as string[] } };
/** What a letter is named by. */
const LETTER = { kind: true, body: true, title: true, letterNumber: true, letterDate: true, fromSession: true, toSession: true, state: true } satisfies Prisma.CollegeApprovalSelect;
/** What a return is named by. */
const FILING = { kind: true, year: true, departmentId: true, nbaReport: { select: { programme: { select: { code: true, name: true } } } } } satisfies Prisma.CollegeFilingSelect;
const SELECT = {
  id: true, kind: true, text: true, receivedOn: true, dueOn: true, reply: true, replyFileId: true, sentOn: true, result: true, closedOn: true, followsId: true, approvalId: true, filingId: true, visitId: true, ownerMembershipId: true,
  owner: { select: { status: true, leftAt: true, role: true, user: { select: { name: true, preferredName: true } } } },
  approval: { select: { ...LETTER, fileId: true } },
  filing: { select: FILING },
  visit: { select: { title: true, framework: true, status: true } },
} satisfies Prisma.CollegeApprovalPointSelect;
type Row = Prisma.CollegeApprovalPointGetPayload<{ select: typeof SELECT }>;
const NEAREST_FIRST = [{ dueOn: { sort: "asc", nulls: "last" } }, { receivedOn: "asc" }, { createdAt: "asc" }, { id: "asc" }] satisfies Prisma.CollegeApprovalPointOrderByWithRelationInput[];

/** The person a point names, as long as they are at the college and their desk's module is on (`closed`, closedRoles): anybody else cannot open the point and counts as nobody, so that the page asks for another. */
function ownerOf(p: Pick<Row, "ownerMembershipId" | "owner">, closed: readonly string[]): { ownerMembershipId: string | null; ownerName: string | null } {
  const o = p.owner;
  if (!o || o.status !== HERE.status || o.leftAt || !HERE.role.in.includes(o.role) || closed.includes(o.role)) return { ownerMembershipId: null, ownerName: null };
  return { ownerMembershipId: p.ownerMembershipId, ownerName: o.user.preferredName ?? o.user.name };
}

const session = (year: number) => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
/** The bodies whose own short name says who asks; for the others the kind of paper says it. The kind is in the register's words. */
const NAMED_BODIES = new Set(["AICTE", "UGC", "PCI", "BCI", "NCTE", "COA", "NMC", "ICAR", "DCI", "INC", "NBA"]);
/** The sessions a letter covers, in words; null where none is on record. */
export function sessionsWords(t: Translate, l: { fromSession: number | null; toSession: number | null }): string | null {
  if (l.fromSession === null) return null;
  const from = session(l.fromSession);
  if (l.toSession === null) return t("approvals.sessionsFrom", { from });
  return l.toSession === l.fromSession ? t("approvals.sessionLine", { from }) : t("approvals.sessionsLine", { from, to: session(l.toSession) });
}
/** By its number and its day; one with neither, such as an application still planned, by its session and where it stands, so that it is told from the letter granted for another year. */
function letterLabel(t: Translate, a: Prisma.CollegeApprovalGetPayload<{ select: typeof LETTER }>, locale: string): string {
  const day = a.letterDate ? formatDateKey(a.letterDate, { day: "numeric", month: "short", year: "numeric" }, locale) : null;
  const known = a.letterNumber || day ? [a.letterNumber, day] : [sessionsWords(t, a), t(`approvals.state.${a.state}` as TranslationKey)];
  return [NAMED_BODIES.has(a.body) ? a.body : null, t(`approvals.kind.${a.kind}` as TranslationKey), a.title || null, ...known].filter(Boolean).join(" · ");
}
/** An engineering report in the Board's present formats is a programme's, and one department may have two of a year. */
const filingLabel = (t: Translate, f: Prisma.CollegeFilingGetPayload<{ select: typeof FILING }>, departments: Map<string, string>) => [t(`iqac.filingKind.${f.kind}` as TranslationKey), session(f.year), f.nbaReport?.programme ? `${f.nbaReport.programme.code} ${f.nbaReport.programme.name}` : f.departmentId ? departments.get(f.departmentId) : null].filter(Boolean).join(" · ");

async function departmentNames(schoolId: string, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (want.length === 0) return new Map();
  return new Map((await db.department.findMany({ where: { schoolId, id: { in: want } }, select: { id: true, name: true } })).map((d) => [d.id, d.name]));
}

/** Which time each point is asked: 1 and the number of points before it. A chain is short, so it is walked a step at a time. */
async function attemptsOf(schoolId: string, rows: { id: string; followsId: string | null }[]): Promise<Map<string, number>> {
  const before = new Map<string, string | null>(rows.map((r) => [r.id, r.followsId]));
  for (;;) {
    const want = [...new Set([...before.values()].filter((x): x is string => !!x && !before.has(x)))];
    if (want.length === 0) break;
    const found = await db.collegeApprovalPoint.findMany({ where: { schoolId, id: { in: want } }, select: { id: true, followsId: true } });
    for (const id of want) before.set(id, found.find((f) => f.id === id)?.followsId ?? null);
  }
  const count = (id: string, seen = new Set<string>()): number => {
    const next = before.get(id);
    return !next || seen.has(id) ? 1 : 1 + count(next, seen.add(id));
  };
  return new Map(rows.map((r) => [r.id, count(r.id)]));
}

/** Who asks, for the last day the form offers: the letter's body, or NAAC for its own returns and visits. */
type Asker = ApprovalBody | "NAAC" | null;
const filingAsker = (f: { kind: string }): Asker => (["SSR", "AQAR", "IIQA"].includes(f.kind) ? "NAAC" : null);
const visitAsker = (v: { framework: string }): Asker => (v.framework === "NAAC" ? "NAAC" : null);
const askerOf = (p: Pick<Row, "approval" | "filing" | "visit">): Asker => (p.approval ? (p.approval.body as ApprovalBody) : p.filing ? filingAsker(p.filing) : p.visit ? visitAsker(p.visit) : null);

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The rows as the pages and the doors show them. `role` null: the person named, who is given no page of the register. */
async function pointViews(schoolId: string, rows: Row[], role: Role | null): Promise<Point[]> {
  const [t, locale, zone, attempts, departments, closed] = await Promise.all([getT(), getLocale(), schoolZone(schoolId), attemptsOf(schoolId, rows), departmentNames(schoolId, rows.map((r) => r.filing?.departmentId)), closedRoles(db, schoolId)]);
  const today = todayKey(zone);
  return rows.map((p) => {
    const parent: Point["parent"] = p.approval
      ? { of: "APPROVAL", id: p.approvalId!, label: letterLabel(t, p.approval, locale), href: role ? "/admin/approvals" : null }
      : p.filing
        ? { of: "FILING", id: p.filingId!, label: filingLabel(t, p.filing, departments), href: role ? (role === "PRINCIPAL" ? "/principal/accreditation" : "/iqac/documents") : null }
        : { of: "VISIT", id: p.visitId!, label: [p.visit?.title, p.visit?.status === "CANCELLED" ? t("peerVisit.statusCANCELLED") : null].filter(Boolean).join(" · "), href: role ? `/iqac/visits/${p.visitId}` : null };
    return { id: p.id, kind: p.kind, text: p.text, receivedOn: p.receivedOn, dueOn: p.dueOn, daysLeft: p.dueOn && !p.closedOn && !p.sentOn ? days(today, p.dueOn) : null, ...ownerOf(p, closed), reply: p.reply, replyFileId: p.replyFileId, sentOn: p.sentOn, result: p.result, closedOn: p.closedOn, attempt: attempts.get(p.id) ?? 1, parent };
  });
}

const underWhere = (u: { approvalId?: string | null; filingId?: string | null; visitId?: string | null }) => ({ ...(u.approvalId ? { approvalId: u.approvalId } : {}), ...(u.filingId ? { filingId: u.filingId } : {}), ...(u.visitId ? { visitId: u.visitId } : {}) });

/** The office's list: the open points by their last day, or the closed ones, the latest first. */
export async function listPoints(ctx: ActiveContext, query: PointsQuery): Promise<Points> {
  const d = await deskOf(ctx, POINT_READERS);
  const open = query.show === "open";
  const where: Prisma.CollegeApprovalPointWhereInput = { schoolId: d.schoolId, closedOn: open ? null : { not: null }, ...underWhere(query) };
  const [total, rows] = await Promise.all([
    db.collegeApprovalPoint.count({ where }),
    db.collegeApprovalPoint.findMany({ where, orderBy: open ? NEAREST_FIRST : [{ closedOn: "desc" }, { id: "desc" }], skip: (query.page - 1) * POINTS_PAGE, take: POINTS_PAGE, select: SELECT }),
  ]);
  return { items: await pointViews(d.schoolId, rows, d.role), canWrite: writes(d.role), total, page: query.page, pageSize: POINTS_PAGE };
}
const writes = (role: Role) => (POINT_WRITERS as readonly Role[]).includes(role);

/** One point for the office's page, with the attempts before it, the latest first, and the one after it. */
export async function pointDetail(ctx: ActiveContext, pointId: string): Promise<{ point: Point; earlier: Point[]; nextId: string | null; asker: Asker; canWrite: boolean }> {
  const d = await deskOf(ctx, POINT_READERS);
  const rows: Row[] = [];
  for (let id: string | null = pointId; id && !rows.some((r) => r.id === id); ) {
    const row: Row | null = await db.collegeApprovalPoint.findFirst({ where: { id, schoolId: d.schoolId }, select: SELECT });
    if (!row) break;
    rows.push(row);
    id = row.followsId;
  }
  if (rows.length === 0) throw notFound();
  const [[point, ...earlier], after] = await Promise.all([pointViews(d.schoolId, rows, d.role), db.collegeApprovalPoint.findFirst({ where: { schoolId: d.schoolId, followsId: pointId }, select: { id: true } })]);
  return { point: point!, earlier, nextId: after?.id ?? null, asker: askerOf(rows[0]!), canWrite: writes(d.role) };
}

/** The points under one letter, return or visit, the nearest last day first. */
export async function pointsOf(schoolId: string, under: PointUnder): Promise<PointRow[]> {
  const u = onlyParent(under);
  const [rows, closed] = await Promise.all([db.collegeApprovalPoint.findMany({ where: { schoolId, [u.field]: u.id }, orderBy: NEAREST_FIRST, select: SELECT }), closedRoles(db, schoolId)]);
  return rows.map((p) => ({ id: p.id, kind: p.kind, text: p.text, receivedOn: p.receivedOn, dueOn: p.dueOn, ...ownerOf(p, closed), reply: p.reply, replyFileId: p.replyFileId, sentOn: p.sentOn, result: p.result, closedOn: p.closedOn, followsId: p.followsId }));
}

/** The last day a form offers for a point received on this day, by its kind and by who asks; null where no rule is known. */
export function lastDaysFor(kind: PointKind, asker: ApprovalBody | "NAAC" | null, receivedOn: string): string | null {
  return suggestedLastDay(kind, asker, receivedOn);
}

/* ------------------------------------------------- what the forms choose from */

export type PointParentOption = { value: string; label: string; asker: Asker };
/** The letters, returns and visits a point can be put under, the newest first and up to a stated number of each; `also` is always among them. */
export async function pointParents(ctx: ActiveContext, also?: { approvalId?: string; filingId?: string; visitId?: string }): Promise<{ letters: PointParentOption[]; filings: PointParentOption[]; visits: PointParentOption[]; cut: boolean }> {
  const d = await deskOf(ctx, POINT_WRITERS);
  const letter = { id: true, ...LETTER } as const;
  const filing = { id: true, ...FILING } as const;
  const visit = { id: true, title: true, framework: true } as const;
  const standing = { schoolId: d.schoolId, state: { not: "WITHDRAWN" } };
  const goingAhead = { schoolId: d.schoolId, status: { not: "CANCELLED" } };
  const [t, locale, letters, filings, visits] = await Promise.all([
    getT(),
    getLocale(),
    db.collegeApproval.findMany({ where: standing, orderBy: { createdAt: "desc" }, take: PARENTS_SHOWN.letters + 1, select: letter }),
    db.collegeFiling.findMany({ where: { schoolId: d.schoolId }, orderBy: { generatedAt: "desc" }, take: PARENTS_SHOWN.filings + 1, select: filing }),
    db.peerTeamVisit.findMany({ where: goingAhead, orderBy: { fromDate: "desc" }, take: PARENTS_SHOWN.visits + 1, select: visit }),
  ]);
  const cut = letters.length > PARENTS_SHOWN.letters || filings.length > PARENTS_SHOWN.filings || visits.length > PARENTS_SHOWN.visits;
  letters.splice(PARENTS_SHOWN.letters);
  filings.splice(PARENTS_SHOWN.filings);
  visits.splice(PARENTS_SHOWN.visits);
  if (also?.approvalId && !letters.some((x) => x.id === also.approvalId)) letters.unshift(...(await db.collegeApproval.findMany({ where: { ...standing, id: also.approvalId }, select: letter })));
  if (also?.filingId && !filings.some((x) => x.id === also.filingId)) filings.unshift(...(await db.collegeFiling.findMany({ where: { schoolId: d.schoolId, id: also.filingId }, select: filing })));
  if (also?.visitId && !visits.some((x) => x.id === also.visitId)) visits.unshift(...(await db.peerTeamVisit.findMany({ where: { ...goingAhead, id: also.visitId }, select: visit })));
  const departments = await departmentNames(d.schoolId, filings.map((f) => f.departmentId));
  return {
    letters: letters.map((a) => ({ value: `approvalId:${a.id}`, label: letterLabel(t, a, locale), asker: a.body as ApprovalBody })),
    filings: filings.map((f) => ({ value: `filingId:${f.id}`, label: filingLabel(t, f, departments), asker: filingAsker(f) })),
    visits: visits.map((v) => ({ value: `visitId:${v.id}`, label: v.title, asker: visitAsker(v) })),
    cut,
  };
}

/** The roles whose own part of the platform this college has switched off: such a person could open neither the point nor its page. */
export async function closedRoles(client: Pick<Tx, "schoolModule">, schoolId: string): Promise<string[]> {
  const on = new Set((await client.schoolModule.findMany({ where: { schoolId }, select: { module: true } })).map((m) => m.module));
  return POINT_STAFF.filter((role) => {
    const own = (MODULE_OF_ROLE as Partial<Record<string, string>>)[role];
    return own !== undefined && !on.has(own);
  });
}
/** The members of staff a point can be given to, by name; two of one name and role with their department or staff number, as the wrong one would read a council's letter. */
export async function peopleToName(ctx: ActiveContext): Promise<{ membershipId: string; name: string; role: string }[]> {
  const d = await deskOf(ctx, POINT_WRITERS);
  const [t, closed] = await Promise.all([getT(), closedRoles(db, d.schoolId)]);
  const rows = await db.membership.findMany({ where: { schoolId: d.schoolId, status: HERE.status, leftAt: null, role: { in: POINT_STAFF.filter((r) => !closed.includes(r)) }, user: { disabledAt: null } }, orderBy: [{ user: { name: "asc" } }, { id: "asc" }], select: { id: true, role: true, user: { select: { name: true, preferredName: true } }, departmentFaculty: { select: { department: { select: { name: true } } } }, staffRecord: { select: { staffNumber: true } } } });
  const people = rows.map((m) => ({ membershipId: m.id, name: m.user.preferredName ?? m.user.name, role: t(m.role === "ADMIN" ? "role.collegeAdmin" : ROLE_META[m.role as Role].labelKey), more: [m.departmentFaculty?.department.name, m.staffRecord?.staffNumber] }));
  const alike = new Map<string, number>();
  for (const p of people) alike.set(`${p.name}|${p.role}`, (alike.get(`${p.name}|${p.role}`) ?? 0) + 1);
  return people.map(({ more, ...p }) => ({ ...p, role: alike.get(`${p.name}|${p.role}`)! > 1 ? [p.role, ...more.filter(Boolean)].join(", ") : p.role }));
}

/* ---------------------------------------------------------------- writing */

type ParentField = "approvalId" | "filingId" | "visitId";
const PARENT_FIELDS: readonly ParentField[] = ["approvalId", "filingId", "visitId"];
/** The one letter, return or visit named; refused where none is or more than one. The table cannot hold this rule, so every point is made here. */
function onlyParent(under: Partial<Record<ParentField, string | null>>): { field: ParentField; id: string } {
  const named = PARENT_FIELDS.flatMap((field) => (under[field] ? [{ field, id: under[field] }] : []));
  if (named.length !== 1) throw new RuleRefusal("approvalPoints.refuseParent", 422, undefined, "approvalId");
  return named[0]!;
}

export async function assertMayBeNamed(tx: Tx, schoolId: string, membershipId: string): Promise<void> {
  // Held against a leaving written at the same moment, which takes the leaver's points from them (pointsOfLeaver).
  await tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${membershipId} AND "schoolId" = ${schoolId} FOR SHARE`;
  const m = await tx.membership.findFirst({ where: { id: membershipId, schoolId, ...HERE, user: { disabledAt: null } }, select: { role: true } });
  if (!m || (await closedRoles(tx, schoolId)).includes(m.role)) throw new RuleRefusal("approvalPoints.refusePerson", 422, undefined, "ownerMembershipId");
}

/** Days a point may carry: real, in order, and none of what has happened in the future. */
async function assertDays(tx: Tx, schoolId: string, p: { receivedOn: string; dueOn: string | null; happened?: { day: string; field: string } }): Promise<void> {
  const today = todayKey((await tx.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone);
  if (!isDateKey(p.receivedOn) || p.receivedOn > today) throw new RuleRefusal("approvalPoints.refuseFuture", 422, undefined, "receivedOn");
  if (p.dueOn !== null && (!isDateKey(p.dueOn) || p.dueOn < p.receivedOn)) throw new RuleRefusal("approvalPoints.refuseOrder", 422, undefined, "dueOn");
  if (!p.happened) return;
  if (!isDateKey(p.happened.day) || p.happened.day > today) throw new RuleRefusal("approvalPoints.refuseFuture", 422, undefined, p.happened.field);
  if (p.happened.day < p.receivedOn) throw new RuleRefusal("approvalPoints.refuseBeforeReceived", 422, undefined, p.happened.field);
}

/**
 * One point under a letter, a return or a visit, in the caller's transaction. The same words of the same kind and day
 * already open there are that point, so a button pressed twice makes one. Whoever calls it tells the person named with
 * `tellNamed`, once the transaction is through: a notice for a point that was rolled back cannot be taken back.
 */
export async function createPoint(tx: Tx, of: { schoolId: string; userId: string }, under: PointUnder, point: NewPoint): Promise<{ id: string }> {
  const { id } = await makePoint(tx, of, under, point);
  return { id };
}
async function makePoint(tx: Tx, of: { schoolId: string; userId: string }, under: Partial<Record<ParentField, string | null>>, point: NewPoint): Promise<{ id: string; made: boolean }> {
  const { schoolId } = of;
  const parent = onlyParent(under);
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`approval-points:${parent.id}`}))`;
  const where = { id: parent.id, schoolId };
  const there =
    parent.field === "approvalId"
      ? await tx.collegeApproval.findFirst({ where: { ...where, state: { not: "WITHDRAWN" } }, select: { id: true } })
      : parent.field === "filingId"
        ? await tx.collegeFiling.findFirst({ where, select: { id: true } })
        : // A visit that was cancelled asked for nothing; what an earlier point of it is asked again still goes with it.
          await tx.peerTeamVisit.findFirst({ where: { ...where, ...(point.followsId ? {} : { status: { not: "CANCELLED" } }) }, select: { id: true } });
  if (!there) throw new RuleRefusal("approvalPoints.refuseParent", 422, undefined, "approvalId");
  const text = oneBreak(point.text);
  if (text.length < 3) throw new RuleRefusal("approvalPoints.refuseText", 422, undefined, "text");
  await assertDays(tx, schoolId, point);
  const mine = { schoolId, [parent.field]: parent.id };
  if (point.followsId && !(await tx.collegeApprovalPoint.findFirst({ where: { ...mine, id: point.followsId, result: "ASKED_AGAIN" }, select: { id: true } }))) throw notFound();
  const same = await tx.collegeApprovalPoint.findFirst({ where: { ...mine, kind: point.kind, text, receivedOn: point.receivedOn, followsId: point.followsId ?? null, closedOn: null }, select: { id: true } });
  if (same) return { id: same.id, made: false };
  if ((await tx.collegeApprovalPoint.count({ where: mine })) >= POINTS_MAX) throw new RuleRefusal("approvalPoints.refuseTooMany", 409, { max: POINTS_MAX });
  if (point.ownerMembershipId) await assertMayBeNamed(tx, schoolId, point.ownerMembershipId);
  const row = await tx.collegeApprovalPoint.create({ data: { schoolId, [parent.field]: parent.id, kind: point.kind, text, receivedOn: point.receivedOn, dueOn: point.dueOn, ownerMembershipId: point.ownerMembershipId, followsId: point.followsId ?? null, createdByUserId: of.userId }, select: { id: true } });
  await audit({ schoolId, actorUserId: of.userId, action: "approval.point.add", targetType: "CollegeApprovalPoint", targetId: row.id, meta: { kind: point.kind, under: parent.field, parentId: parent.id, named: Boolean(point.ownerMembershipId), again: Boolean(point.followsId) } }, tx);
  return { id: row.id, made: true };
}

/** Tells whoever these points name that they are theirs, one notice a person: how many and the nearest last day, and no word of what is asked. */
export async function tellNamed(schoolId: string, pointIds: string[]): Promise<void> {
  const rows = await db.collegeApprovalPoint.findMany({ where: { schoolId, id: { in: pointIds }, closedOn: null, owner: HERE }, orderBy: NEAREST_FIRST, select: { dueOn: true, owner: { select: { userId: true } } } });
  const byUser = new Map<string, (string | null)[]>();
  for (const r of rows) byUser.set(r.owner!.userId, [...(byUser.get(r.owner!.userId) ?? []), r.dueOn]);
  for (const [userId, dues] of byUser) {
    const nearest = dues.find((x) => x !== null) ?? null;
    await tell({
      userId,
      schoolId,
      kind: "SYSTEM",
      ...(dues.length === 1 ? { titleKey: "approvalPoints.notifOne" } : { titleKey: "approvalPoints.notifMany", titleVars: { count: dues.length } }),
      ...(nearest ? { bodyKey: "approvalPoints.notifBodyDue", bodyVars: { date: noticeDate(nearest, "plain") } } : { bodyKey: "approvalPoints.notifBody" }),
      url: MY_PAGE,
    });
  }
}
/** A notice that fails is logged: the point is written and must not read as refused. */
const tell = (input: Parameters<typeof notify>[0]) => notify(input).catch((error) => console.error("[approval-points] notice", error instanceof Error ? error.name : "failed"));

/** One point for each line, under one letter, return or visit; a line already open there is left as it stands. */
export async function addPoints(ctx: ActiveContext, input: PointsAdd): Promise<{ added: number; standing: number; ids: string[] }> {
  const d = await deskOf(ctx, POINT_WRITERS);
  const { texts, approvalId, filingId, visitId, ...rest } = input;
  const made = await inTx(async (tx) => {
    const out: { id: string; made: boolean }[] = [];
    for (const text of texts) out.push(await makePoint(tx, d, { approvalId, filingId, visitId }, { ...rest, text }));
    return out;
  });
  const fresh = [...new Set(made.filter((m) => m.made).map((m) => m.id))];
  if (input.ownerMembershipId) await tellNamed(d.schoolId, fresh);
  return { added: fresh.length, standing: made.filter((m) => !m.made).length, ids: [...new Set(made.map((m) => m.id))] };
}

/** The point, locked for a change by the desk. */
async function lockPoint(tx: Tx, schoolId: string, pointId: string) {
  await tx.$queryRaw`SELECT id FROM "CollegeApprovalPoint" WHERE id = ${pointId} AND "schoolId" = ${schoolId} FOR UPDATE`;
  const p = await tx.collegeApprovalPoint.findFirst({ where: { id: pointId, schoolId } });
  if (!p) throw notFound();
  return p;
}
const refuseClosed = () => new RuleRefusal("approvalPoints.refuseClosed", 409);

/** The words, the last day or the person, while the point is open; what is left out stays. */
export async function changePoint(ctx: ActiveContext, pointId: string, input: z.infer<typeof pointChangeSchema>): Promise<Point> {
  const d = await deskOf(ctx, POINT_WRITERS);
  const named = await inTx(async (tx) => {
    const p = await lockPoint(tx, d.schoolId, pointId);
    if (p.closedOn) throw refuseClosed();
    const next = { text: input.text === undefined ? p.text : oneBreak(input.text), dueOn: input.dueOn === undefined ? p.dueOn : input.dueOn, ownerMembershipId: input.ownerMembershipId === undefined ? p.ownerMembershipId : input.ownerMembershipId };
    const fields = (Object.keys(next) as (keyof typeof next)[]).filter((k) => next[k] !== p[k]);
    if (fields.length === 0) return false;
    if (next.dueOn !== p.dueOn) await assertDays(tx, d.schoolId, { receivedOn: p.receivedOn, dueOn: next.dueOn });
    const another = fields.includes("ownerMembershipId") && next.ownerMembershipId !== null;
    if (another) await assertMayBeNamed(tx, d.schoolId, next.ownerMembershipId!);
    await tx.collegeApprovalPoint.update({ where: { id: p.id }, data: next });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "approval.point.change", targetType: "CollegeApprovalPoint", targetId: p.id, meta: { fields } }, tx);
    return another;
  });
  if (named) await tellNamed(d.schoolId, [pointId]);
  return (await pointDetail(ctx, pointId)).point;
}

/** The day the office sent the reply to the council. A day typed wrong is put right by marking it again. */
export async function markPointSent(ctx: ActiveContext, pointId: string, input: z.infer<typeof pointSentSchema>): Promise<Point> {
  const d = await deskOf(ctx, POINT_WRITERS);
  await inTx(async (tx) => {
    const p = await lockPoint(tx, d.schoolId, pointId);
    if (p.sentOn === input.sentOn) return;
    if (p.closedOn) throw refuseClosed();
    if (!p.reply) throw new RuleRefusal("approvalPoints.refuseNoReply", 409);
    await assertDays(tx, d.schoolId, { receivedOn: p.receivedOn, dueOn: null, happened: { day: input.sentOn, field: "sentOn" } });
    await tx.collegeApprovalPoint.update({ where: { id: p.id }, data: { sentOn: input.sentOn } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "approval.point.sent", targetType: "CollegeApprovalPoint", targetId: p.id, meta: { sentOn: input.sentOn } }, tx);
  });
  return (await pointDetail(ctx, pointId)).point;
}

/**
 * What came of the point. ASKED_AGAIN closes it as it stands, its reply with it, and opens the next attempt under the
 * same letter for the same person, if they are still at the college. The same answer given twice changes nothing.
 */
export async function closePoint(ctx: ActiveContext, pointId: string, input: z.infer<typeof pointCloseSchema>): Promise<Point> {
  const d = await deskOf(ctx, POINT_WRITERS);
  const opened = await inTx(async (tx) => {
    // The person before the point, as a leaving takes them (staff-leaving.ts): the two never wait for one another.
    await tx.$queryRaw`SELECT m.id FROM "Membership" m WHERE m."schoolId" = ${d.schoolId} AND m.id = (SELECT p."ownerMembershipId" FROM "CollegeApprovalPoint" p WHERE p.id = ${pointId} AND p."schoolId" = ${d.schoolId}) FOR SHARE`;
    const p = await lockPoint(tx, d.schoolId, pointId);
    if (p.closedOn) {
      if (p.result !== input.result || p.closedOn !== input.closedOn) throw refuseClosed();
      if (!input.next) return null;
      // Pressed twice: the attempt that opened. Other words are somebody else's answer, which must not read as taken.
      const later = await tx.collegeApprovalPoint.findFirst({ where: { schoolId: d.schoolId, followsId: p.id }, select: { id: true, text: true, receivedOn: true, dueOn: true } });
      if (!later || later.text !== oneBreak(input.next.text) || later.receivedOn !== input.next.receivedOn || later.dueOn !== input.next.dueOn) throw refuseClosed();
      return { id: later.id, made: false };
    }
    if (input.result === "ASKED_AGAIN" && !input.next) throw new RuleRefusal("approvalPoints.refuseNext", 422, undefined, "next");
    await assertDays(tx, d.schoolId, { receivedOn: p.receivedOn, dueOn: null, happened: { day: input.closedOn, field: "closedOn" } });
    if (p.sentOn && input.closedOn < p.sentOn) throw new RuleRefusal("approvalPoints.refuseBeforeSent", 422, undefined, "closedOn");
    await tx.collegeApprovalPoint.update({ where: { id: p.id }, data: { result: input.result, closedOn: input.closedOn } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "approval.point.close", targetType: "CollegeApprovalPoint", targetId: p.id, meta: { result: input.result, closedOn: input.closedOn } }, tx);
    if (!input.next) return null;
    const owner = p.ownerMembershipId && (await assertMayBeNamed(tx, d.schoolId, p.ownerMembershipId).then(() => true, (e) => (e instanceof RuleRefusal ? false : Promise.reject(e)))) ? p.ownerMembershipId : null;
    return makePoint(tx, d, { approvalId: p.approvalId, filingId: p.filingId, visitId: p.visitId }, { ...input.next, kind: p.kind as PointKind, ownerMembershipId: owner, followsId: p.id });
  });
  if (opened?.made) await tellNamed(d.schoolId, [opened.id]);
  return (await pointDetail(ctx, opened?.id ?? pointId)).point;
}

/* ------------------------------------------------------- the person named */

/** The points that name this account at this college, by any place it holds there now. */
const namingMe = (schoolId: string, userId: string) => ({ schoolId, closedOn: null, owner: { ...HERE, userId, user: { disabledAt: null } } }) satisfies Prisma.CollegeApprovalPointWhereInput;

const mineView = (v: Point, p: Row): MyPoint => {
  const { ownerMembershipId: _id, ownerName: _name, ...rest } = v;
  void _id;
  void _name;
  const a = p.approval;
  return { ...rest, letter: a ? { kind: a.kind, body: a.body, title: a.title, letterNumber: a.letterNumber, letterDate: a.letterDate, fileId: a.fileId } : null, canReply: !p.sentOn };
};

/** The open points that name the reader, each with its letter and no other. */
export async function myPoints(ctx: ActiveContext): Promise<MyPoints> {
  const d = await deskOf(ctx, POINT_STAFF);
  const rows = await db.collegeApprovalPoint.findMany({ where: namingMe(d.schoolId, d.userId), orderBy: NEAREST_FIRST, take: POINTS_MAX, select: SELECT });
  const views = await pointViews(d.schoolId, rows, null);
  return { items: views.map((v, i) => mineView(v, rows[i]!)) };
}

/**
 * The reply of the person named, and a paper they have just uploaded. Refused once the office has sent it: what the
 * council holds and what stands here would differ. A reply sent twice changes nothing; one written over another that
 * the writer has not seen (`lastReply`) is refused.
 */
export async function replyToPoint(ctx: ActiveContext, pointId: string, input: z.infer<typeof pointReplySchema>): Promise<MyPoint> {
  const d = await deskOf(ctx, POINT_STAFF);
  const reply = oneBreak(input.reply);
  // The answer is read in the reply's own transaction: once the reply is written, nothing may tell the caller that it was not.
  const { row, dropped } = await inTx(async (tx) => {
    const written = async (dropped: string | null) => ({ row: await tx.collegeApprovalPoint.findUniqueOrThrow({ where: { id: pointId }, select: SELECT }), dropped });
    await tx.$queryRaw`SELECT id FROM "CollegeApprovalPoint" WHERE id = ${pointId} AND "schoolId" = ${d.schoolId} FOR UPDATE`;
    const p = await tx.collegeApprovalPoint.findFirst({ where: { ...namingMe(d.schoolId, d.userId), id: pointId }, select: { id: true, reply: true, replyFileId: true, sentOn: true } });
    if (!p) throw notFound();
    const keeps = input.replyFileId === undefined || input.replyFileId === p.replyFileId;
    if (reply === p.reply && keeps) return written(null);
    if (p.sentOn) throw new RuleRefusal("approvalPoints.refuseSent", 409);
    if (input.lastReply !== undefined && oneBreak(input.lastReply) !== p.reply) throw new RuleRefusal("approvalPoints.refuseChanged", 409, undefined, "reply");
    const fileId = keeps ? p.replyFileId : input.replyFileId ? await takeOwnUpload(d, input.replyFileId, { purpose: "APPROVAL", title: translator("en", "COLLEGE")("approvalPoints.replyPaper") }, tx) : null;
    await tx.collegeApprovalPoint.update({ where: { id: p.id }, data: { reply, replyFileId: fileId } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "approval.point.reply", targetType: "CollegeApprovalPoint", targetId: p.id, meta: { paper: Boolean(fileId) } }, tx);
    if (keeps || !p.replyFileId) return written(null);
    await tx.iqacFile.deleteMany({ where: { schoolId: d.schoolId, fileId: p.replyFileId, purpose: "APPROVAL" } });
    return written(p.replyFileId);
  });
  // A paper put in place of another: its row is gone, so nobody opens it any more; a failure here must not undo the reply.
  if (dropped) await deleteStoredFile(dropped).catch(() => {});
  return mineView((await pointViews(d.schoolId, [row], null))[0]!, row);
}

/** Whether this person is named, now, on an open point that shows this file: its letter or its reply's paper. Never a return's receipt or a visit's report, which hold what was put to others. files.ts asks it. */
export async function approvalFileFor(fileId: string, session: ActiveContext): Promise<boolean> {
  if (!session.schoolId || !session.role || !(POINT_STAFF as readonly Role[]).includes(session.role)) return false;
  const named = await db.collegeApprovalPoint.findFirst({ where: { ...namingMe(session.schoolId, session.user.id), OR: [{ replyFileId: fileId }, { approval: { fileId } }] }, select: { id: true } });
  return named !== null;
}

/* ------------------------------------------------------------ somebody leaves */

/** The open points of a member of staff who leaves are nobody's: taken from them in the leaving's own transaction. How many there were. */
export async function pointsOfLeaver(tx: Tx, schoolId: string, membershipId: string): Promise<number> {
  return (await tx.collegeApprovalPoint.updateMany({ where: { schoolId, ownerMembershipId: membershipId, closedOn: null }, data: { ownerMembershipId: null } })).count;
}
/** And the office and the coordinator are told to name another, once the leaving is written. */
export async function tellToNameAnother(schoolId: string, count: number): Promise<void> {
  if (count === 0) return;
  const desk = await db.membership.findMany({ where: { schoolId, status: "ACTIVE", leftAt: null, role: { in: [...POINT_WRITERS] } }, select: { userId: true } });
  for (const userId of new Set(desk.map((m) => m.userId))) await tell({ userId, schoolId, kind: "SYSTEM", ...(count === 1 ? { titleKey: "approvalPoints.notifLeftOne" } : { titleKey: "approvalPoints.notifLeftMany", titleVars: { count } }), bodyKey: "approvalPoints.notifLeftBody", url: OFFICE_PAGE });
}

/* ---------------------------------------------------- the paper for the affidavit */

/**
 * The points of one letter with their replies, for the college's affidavit. In English, as the platform's other papers
 * for a council are; the words of the points and the replies stand as they were typed. A point closed as dropped is no
 * longer asked, so it is left out.
 */
export async function pointsPaper(ctx: ActiveContext, approvalId: string): Promise<{ filename: string; bytes: Buffer }> {
  const d = await deskOf(ctx, POINT_READERS);
  const { renderFilingPdf } = await import("./iqac-pdf");
  const bytes = await renderFilingPdf(await pointsDocument(d.schoolId, approvalId));
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "approval.point.paper", targetType: "CollegeApproval", targetId: approvalId });
  return { filename: `points-and-replies-${approvalId.slice(-6)}.pdf`, bytes };
}
const ON_PAPER = { OR: [{ result: null }, { result: { not: "DROPPED" } }] } satisfies Prisma.CollegeApprovalPointWhereInput;
/** Whether the letter has a point for that paper, open or closed. */
export const hasPaper = async (schoolId: string, approvalId: string): Promise<boolean> => (await db.collegeApprovalPoint.count({ where: { schoolId, approvalId, ...ON_PAPER } })) > 0;
export async function pointsDocument(schoolId: string, approvalId: string): Promise<FilingDocument> {
  const t = translator("en", "COLLEGE");
  const letter = await db.collegeApproval.findFirst({ where: { id: approvalId, schoolId }, select: { ...LETTER, school: { select: { name: true } } } });
  if (!letter) throw notFound();
  const rows = await db.collegeApprovalPoint.findMany({ where: { schoolId, approvalId, ...ON_PAPER }, orderBy: [{ receivedOn: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: SELECT });
  const attempts = await attemptsOf(schoolId, rows);
  const on = (key: string) => formatDateKey(key, { day: "numeric", month: "long", year: "numeric" }, "en");
  return {
    title: t("approvalPoints.paperTitle"),
    subtitle: `${letter.school.name} · ${letterLabel(t, letter, "en")}`,
    school: letter.school.name,
    sections: rows.map((p, i) => ({
      heading: [`${i + 1}. ${t(`approvalPoints.kind.${p.kind}` as TranslationKey)}`, (attempts.get(p.id) ?? 1) > 1 ? t("approvalPoints.attempt", { number: attempts.get(p.id)! }) : null].filter(Boolean).join(" · "),
      rows: [
        [t("approvalPoints.paperReceived"), on(p.receivedOn)],
        ...(p.dueOn ? [[t("approvalPoints.paperDue"), on(p.dueOn)] as [string, string]] : []),
        [t("approvalPoints.paperAsked"), p.text],
        [t("approvalPoints.paperReply"), p.reply || t("approvalPoints.paperNoReply")],
        ...(p.replyFileId ? [[t("approvalPoints.replyPaper"), t("approvalPoints.paperAttached")] as [string, string]] : []),
        ...(p.sentOn ? [[t("approvalPoints.paperSent"), on(p.sentOn)] as [string, string]] : []),
        ...(p.result ? [[t("approvalPoints.paperResult"), t(`approvalPoints.result.${p.result}` as TranslationKey)] as [string, string]] : []),
      ],
    })),
    footer: t("approvalPoints.paperFooter"),
  };
}
