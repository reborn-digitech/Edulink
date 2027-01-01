import "server-only";
import { createHash } from "node:crypto";
import {
  CONTRACT_APPOINTMENTS,
  CONTRACT_LIMIT_PERCENT,
  isKeyPost,
  POST_DESIGNATIONS,
  POSTS_PAGE,
  type PostHolderStep,
  type PostsByCategory,
  type PostSave,
  type PostsQuery,
  type PostState,
  type PostStrength,
  type StaffLeavingReason,
  type StaffPostOne,
  type StaffPosts,
  type StaffPostView,
  type VacantReason,
} from "@edulink/contracts";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { holdersOf, lockYears, type Holder } from "./closed-records";
import { collegeDesk, type Desk } from "./college-office";
import type { Role } from "./constants";
import { toCsv } from "./csv";
import { addDaysToKey, isoToDisplayDate, todayKey } from "./dates";
import { db } from "./db";
import type { ExportFile } from "./export-file";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import { getT } from "./i18n/server";
import { readJson } from "./json";
import { noticeDate } from "./notice-dates";
import { notify } from "./notify";
import { daySpan, onStaff, staffOf, yearSpan } from "./on-the-rolls";
import { RuleRefusal } from "./rule-refusal";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";
import { SCHOOL_STAFF_ROLES } from "./staff-records";

/**
 * THE REGISTER OF SANCTIONED POSTS (26 December 2026): each post an order sanctions, who holds it, and since when it is
 * vacant and why. The office writes; the principal and the quality coordinator read; a school has none, and it hangs on
 * no module.
 *
 * A post is counted on a day from its order's day (always, where none is on record) until the day it was abolished, and it
 * is filled on that day by whoever held it then: `holdersBeforeJson` keeps the earlier holders, so a past day reads as it
 * was. The accreditation figure "sanctioned teaching posts", the survey's sheet and this page all count by `countedOn`.
 *
 * THE CATEGORY IS THE POST'S and tells of its holder, so no answer and no page gives it beside a name; the counts by
 * category, men and women are for the office and the principal alone.
 *
 * LOCKS, in this order: the years whose reports count the post (closed-records.ts), the college's own lock of the
 * register, the School row, the post. The School row is held as an insert holds it: somebody's leaving takes it whole
 * (staff-leaving.ts), so nobody is put into a post while their leaving is written.
 */
type Tx = typeof db;
const READ: readonly Role[] = ["ADMIN", "PRINCIPAL", "IQAC"];
const WRITE: readonly Role[] = ["ADMIN"];
const READS_CATEGORIES: readonly Role[] = ["ADMIN", "PRINCIPAL"];
const PAGE = "/admin/posts";

type Before = { membershipId: string; name: string; from: string | null; until: string };
const FACTS = { code: true, staffKind: true, designation: true, staffGroup: true, departmentId: true, subject: true, category: true, funding: true, orderNumber: true, orderDay: true, abolishedOn: true } as const;
const HOLDING = { holderMembershipId: true, heldSince: true, holdersBeforeJson: true, vacantSince: true, vacantReason: true } as const;
const POST = { id: true, createdAt: true, ...FACTS, ...HOLDING } as const;
const WITH_HOLDER = { ...POST, holder: { select: { user: { select: { name: true } } } } } as const;
const readPosts = (schoolId: string) => db.staffPost.findMany({ where: { schoolId }, select: WITH_HOLDER });
type Named = Awaited<ReturnType<typeof readPosts>>[number];
type Row = Omit<Named, "holder">;

const versionOf = (p: Row): string => createHash("sha256").update(JSON.stringify([...Object.keys(FACTS), ...Object.keys(HOLDING)].map((k) => p[k as keyof Row]))).digest("hex").slice(0, 24);
const beforeOf = (p: Pick<Row, "holdersBeforeJson">) => readJson<Before[]>(p.holdersBeforeJson, []);
const notHere = () => new AccessError("access.entryNotFound", "NOT_FOUND");

/* ------------------------------------------------------------ a post on a day */

/** Whether the post is one of the sanctioned on that day. */
export const countedOn = (p: Pick<Row, "orderDay" | "abolishedOn">, day: string): boolean => (p.orderDay === null || p.orderDay <= day) && (p.abolishedOn === null || p.abolishedOn > day);
/** Who held it on that day, by the membership; null: nobody. */
function holderOn(p: Pick<Row, "holderMembershipId" | "heldSince" | "holdersBeforeJson">, day: string): string | null {
  if (p.holderMembershipId && (p.heldSince === null || p.heldSince <= day)) return p.holderMembershipId;
  return beforeOf(p).find((b) => (b.from === null || b.from <= day) && day <= b.until)?.membershipId ?? null;
}
const strengthOf = (posts: readonly Row[], day: string): PostStrength => {
  const filled = posts.filter((p) => holderOn(p, day) !== null).length;
  return { sanctioned: posts.length, filled, vacant: posts.length - filled };
};

/** The last day of an academic year, or today while that is still ahead: the day a year's posts are counted on. */
const yearsDay = (year: number, today: string): string => (yearSpan(year).to < today ? yearSpan(year).to : today);
/**
 * The sanctioned teaching posts of each year, for the accreditation figure; null where the register holds no teaching
 * post at all, so that the number the quality coordinator typed stands.
 */
export async function teachingPostsByYear(schoolId: string, years: readonly number[], today: string): Promise<Map<number, number> | null> {
  const posts = await db.staffPost.findMany({ where: { schoolId, staffKind: "TEACHING" }, select: { orderDay: true, abolishedOn: true } });
  return posts.length ? new Map(years.map((y) => [y, posts.filter((p) => countedOn(p, yearsDay(y, today))).length])) : null;
}

/** The rank's place in the Commission's sheet; the posts that do not teach follow by name. */
const placeOf = (p: { staffKind: string; designation: string }) => (p.staffKind === "TEACHING" ? (POST_DESIGNATIONS as readonly string[]).indexOf(p.designation) : POST_DESIGNATIONS.length);
/** Written twice with another capital or a space, a post's name is one line. */
const lineOf = (p: { staffKind: string; designation: string }) => `${p.staffKind}|${p.designation.trim().toLowerCase()}`;
function byRank(posts: readonly Row[]): Row[][] {
  const groups = new Map<string, Row[]>();
  for (const p of [...posts].sort((a, b) => a.code.localeCompare(b.code, "en") || a.id.localeCompare(b.id))) groups.set(lineOf(p), [...(groups.get(lineOf(p)) ?? []), p]);
  return [...groups.entries()].sort(([a, x], [b, y]) => placeOf(x[0]!) - placeOf(y[0]!) || (a < b ? -1 : 1)).map(([, g]) => g);
}

/** The posts sanctioned on a day by rank, and the others by name and by group, for the national survey's sheet; empty where the register is. */
export async function postStrengthOn(schoolId: string, day: string): Promise<{ ranks: (PostStrength & { staffKind: string; designation: string })[]; groups: (PostStrength & { group: string | null })[] }> {
  const posts = (await db.staffPost.findMany({ where: { schoolId }, select: POST })).filter((p) => countedOn(p, day));
  const others = posts.filter((p) => p.staffKind !== "TEACHING");
  const groups = [...new Set(others.map((p) => p.staffGroup))].sort((a, b) => (a ?? "~").localeCompare(b ?? "~", "en"));
  return {
    ranks: byRank(posts).map((g) => ({ staffKind: g[0]!.staffKind, designation: g[0]!.designation, ...strengthOf(g, day) })),
    groups: groups.map((group) => ({ group, ...strengthOf(others.filter((p) => p.staffGroup === group), day) })),
  };
}

/* ------------------------------------------------------------ the page */

const DAY = 86_400_000;
/** The same day of the next month, or that month's last day: a vacancy of 31 January is filled by 28 February. */
export function monthAfter(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}
const stateOf = (p: Pick<Row, "abolishedOn" | "holderMembershipId">): PostState => (p.abolishedOn ? "ABOLISHED" : p.holderMembershipId ? "HELD" : "VACANT");

function viewOf(p: Named, departments: ReadonlyMap<string, string>, today: string): StaffPostView {
  const state = stateOf(p);
  const key = isKeyPost(p);
  const fillBy = key && state === "VACANT" && p.vacantSince ? monthAfter(p.vacantSince) : null;
  return {
    id: p.id, code: p.code, staffKind: p.staffKind, designation: p.designation, staffGroup: p.staffGroup, departmentName: p.departmentId ? (departments.get(p.departmentId) ?? null) : null, subject: p.subject,
    funding: p.funding, orderNumber: p.orderNumber, orderDay: p.orderDay, state, holderName: p.holder?.user.name ?? null, heldSince: p.heldSince, vacantSince: p.vacantSince, vacantReason: p.vacantReason, abolishedOn: p.abolishedOn,
    key, fillBy, daysLeft: fillBy ? Math.round((Date.parse(fillBy) - Date.parse(today)) / DAY) : null,
  };
}
const departmentsOf = (schoolId: string) => db.department.findMany({ where: { schoolId }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true } });
export const rankWord = (t: Translate, p: { staffKind: string; designation: string }): string => (p.staffKind === "TEACHING" ? t(`iqac.designation.${p.designation}` as TranslationKey) : p.designation);

const plain = (s: string) => s.trim().toLowerCase();
function found(rows: readonly StaffPostView[], posts: readonly Named[], asked: PostsQuery, t: Translate): StaffPostView[] {
  const q = plain(asked.q ?? "");
  const inDepartment = asked.departmentId ? new Set(posts.filter((p) => p.departmentId === asked.departmentId).map((p) => p.id)) : null;
  return rows
    .filter((r) => (!asked.kind || r.staffKind === asked.kind) && (asked.state ? r.state === asked.state : r.state !== "ABOLISHED") && (!inDepartment || inDepartment.has(r.id)) && (!q || [r.code, rankWord(t, r), r.subject, r.holderName ?? "", r.orderNumber ?? ""].some((x) => plain(x).includes(q))))
    .sort((a, b) => placeOf(a) - placeOf(b) || a.code.localeCompare(b.code, "en", { numeric: true }) || a.id.localeCompare(b.id));
}

/** The day asked for, today when none is; a day still to come cannot be counted. */
function dayAsked(day: string | undefined, today: string): string {
  if (day && day > today) throw new RuleRefusal("posts.refuseFuture", 422, undefined, "day");
  return day ?? today;
}

export async function staffPosts(ctx: ActiveContext, asked: PostsQuery = {}): Promise<StaffPosts> {
  const desk = await collegeDesk(ctx, READ);
  const zone = await schoolZone(desk.schoolId);
  const today = todayKey(zone);
  const day = dayAsked(asked.day, today);
  const [posts, departments, teachers, t] = await Promise.all([readPosts(desk.schoolId), departmentsOf(desk.schoolId), staffOf(desk.schoolId, ["FACULTY", "HOD", "PRINCIPAL"], zone), getT()]);
  const names = new Map(departments.map((d) => [d.id, d.name]));
  const views = posts.map((p) => viewOf(p, names, today));
  const list = found(views, posts, asked, t);
  const page = Math.min(asked.page ?? 1, Math.max(1, Math.ceil(list.length / POSTS_PAGE)));
  const on = posts.filter((p) => countedOn(p, day));
  const teaching = strengthOf(on.filter((p) => p.staffKind === "TEACHING"), day);
  const appointed = teachers.filter((p) => onStaff(p, daySpan(day))).map((p) => p.appointment ?? "");
  const contract = appointed.filter((a) => CONTRACT_APPOINTMENTS.includes(a)).length;
  return {
    day, today, canWrite: WRITE.includes(desk.role), readsCategories: READS_CATEGORIES.includes(desk.role), any: posts.length > 0,
    teaching,
    other: strengthOf(on.filter((p) => p.staffKind !== "TEACHING"), day),
    ranks: byRank(on).map((g) => ({ staffKind: g[0]!.staffKind, designation: g[0]!.designation, ...strengthOf(g, day) })),
    contract: { contract, adhoc: appointed.filter((a) => a === "ADHOC").length, posts: teaching.sanctioned, limit: CONTRACT_LIMIT_PERCENT, percent: teaching.sanctioned ? Math.round((contract * 1000) / teaching.sanctioned) / 10 : null, over: teaching.sanctioned > 0 && contract * 100 > teaching.sanctioned * CONTRACT_LIMIT_PERCENT },
    keyVacant: views.filter((v) => v.key && v.state === "VACANT").sort((a, b) => (a.vacantSince ?? "").localeCompare(b.vacantSince ?? "") || a.id.localeCompare(b.id)),
    posts: list.slice((page - 1) * POSTS_PAGE, page * POSTS_PAGE), found: list.length, page, departments,
  };
}

async function onePost(desk: Desk, id: string): Promise<StaffPostOne> {
  const p = await db.staffPost.findFirst({ where: { id, schoolId: desk.schoolId }, select: WITH_HOLDER });
  if (!p) throw notHere();
  const [zone, departments] = await Promise.all([schoolZone(desk.schoolId), departmentsOf(desk.schoolId)]);
  const today = todayKey(zone);
  const before = beforeOf(p);
  const canWrite = WRITE.includes(desk.role);
  const unused = !p.holderMembershipId && before.length === 0;
  return {
    ...viewOf(p, new Map(departments.map((d) => [d.id, d.name])), today), version: versionOf(p), departmentId: p.departmentId, holderMembershipId: p.holderMembershipId,
    // Somebody who held it is named here too, so a post held before keeps its category as one held now does.
    category: unused ? p.category : null, categoryKept: !unused && p.category !== null,
    holdersBefore: before.map(({ name, from, until }) => ({ name, from, until })),
    canWrite, canRemove: canWrite && unused && (await holdingNow(db, desk.schoolId, p, null, today)) === null,
  };
}
export const oneStaffPost = async (ctx: ActiveContext, id: string): Promise<StaffPostOne> => onePost(await collegeDesk(ctx, READ), id);

/** A post's facts for the form that puts them right, its category among them: the office's alone, on a page that names nobody. */
export async function postFacts(ctx: ActiveContext, id: string) {
  const desk = await collegeDesk(ctx, WRITE);
  const p = await db.staffPost.findFirst({ where: { id, schoolId: desk.schoolId }, select: POST });
  if (!p) throw notHere();
  const { code, staffKind, designation, staffGroup, departmentId, subject, category, funding, orderNumber, orderDay, abolishedOn } = p;
  return { id: p.id, version: versionOf(p), held: p.holderMembershipId !== null, code, staffKind, designation, staffGroup, departmentId, subject, category, funding, orderNumber, orderDay, abolishedOn };
}
export type PostFacts = Awaited<ReturnType<typeof postFacts>>;

const HERE = { leftAt: null, status: { in: ["ACTIVE", "SUSPENDED"] } };
/** What the office's forms choose from: the departments, and whoever is on the staff and holds no post, each person once. */
export async function postChoices(ctx: ActiveContext): Promise<{ today: string; departments: { id: string; name: string }[]; people: { id: string; name: string; role: string }[] }> {
  const desk = await collegeDesk(ctx, WRITE);
  const [zone, departments, rows, held] = await Promise.all([
    schoolZone(desk.schoolId),
    departmentsOf(desk.schoolId),
    db.membership.findMany({ where: { schoolId: desk.schoolId, role: { in: [...SCHOOL_STAFF_ROLES] }, ...HERE }, orderBy: [{ user: { name: "asc" } }, { id: "asc" }], select: { id: true, userId: true, role: true, facultyRecord: { select: { id: true } }, user: { select: { name: true } } } }),
    db.staffPost.findMany({ where: { schoolId: desk.schoolId, holderMembershipId: { not: null } }, select: { holder: { select: { userId: true } } } }),
  ]);
  const taken = new Set(held.map((h) => h.holder!.userId));
  const once = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!taken.has(r.userId) && (!once.has(r.userId) || (r.facultyRecord && !once.get(r.userId)!.facultyRecord))) once.set(r.userId, r);
  return { today: todayKey(zone), departments, people: [...once.values()].map((r) => ({ id: r.id, name: r.user.name, role: r.role })) };
}

/* ------------------------------------------------------------ by category, men and women */

const CATEGORY_ORDER = ["OPEN", "SC", "ST", "OBC", "VJNT", "SBC", "EWS", null] as const;
export async function postsByCategory(ctx: ActiveContext, asked: { day?: string } = {}): Promise<PostsByCategory> {
  const desk = await collegeDesk(ctx, READS_CATEGORIES);
  const today = todayKey(await schoolZone(desk.schoolId));
  const day = dayAsked(asked.day, today);
  const posts = (await db.staffPost.findMany({ where: { schoolId: desk.schoolId, staffKind: "TEACHING" }, select: POST })).filter((p) => countedOn(p, day));
  const holders = posts.flatMap((p) => holderOn(p, day) ?? []);
  // Said on any of their places here, as staffOf reads it.
  const people = holders.length ? await db.membership.findMany({ where: { id: { in: holders }, schoolId: desk.schoolId }, select: { id: true, user: { select: { memberships: { where: { schoolId: desk.schoolId }, select: { id: true, staffRecord: { select: { gender: true } } } } } } } }) : [];
  const gender = new Map(people.map((p) => [p.id, (p.user.memberships.find((m) => m.id === p.id)?.staffRecord?.gender ?? p.user.memberships.map((m) => m.staffRecord?.gender ?? null).find((g) => g !== null)) ?? null]));
  const rows = byRank(posts).flatMap((group) =>
    CATEGORY_ORDER.flatMap((category) => {
      const of = group.filter((p) => p.category === category);
      if (of.length === 0) return [];
      const sex = of.flatMap((p) => { const who = holderOn(p, day); return who ? [gender.get(who) ?? null] : []; });
      const [men, women, transgender] = ["M", "F", "T"].map((g) => sex.filter((x) => x === g).length) as [number, number, number];
      return [{ designation: group[0]!.designation, category, ...strengthOf(of, day), men, women, transgender, genderNotOnRecord: sex.length - men - women - transgender }];
    }),
  );
  // The reason on the row is why it stands vacant today: on an earlier day it may have been vacant for another, or held.
  const reasons = posts.filter((p) => holderOn(p, day) === null).map((p) => (p.holderMembershipId === null && p.vacantSince !== null && p.vacantSince <= day ? (p.vacantReason ?? "") : ""));
  return { day, today, rows, vacantReasons: [...new Set(reasons)].sort().map((reason) => ({ reason, posts: reasons.filter((r) => r === reason).length })) };
}

/* ------------------------------------------------------------ which report has counted it */

const REFUSED = {
  AQAR: { PRINCIPAL: "posts.refuseSent", SIGNED: "posts.refuseSigned", FILED: "posts.refuseFiled" },
  SSR: { PRINCIPAL: "posts.refuseSelfStudySent", SIGNED: "posts.refuseSelfStudySigned", FILED: "posts.refuseSelfStudyFiled" },
} as const satisfies Record<Holder["kind"], Record<Holder["standing"], TranslationKey>>;
type Counting = Pick<Row, "staffKind" | "orderDay" | "abolishedOn">;
/** The years whose number of sanctioned teaching posts a change moves: a self-study's cycle and an old report reach no further back. */
function yearsMoved(from: Counting | null, to: Counting | null, today: string): number[] {
  const counts = (p: Counting | null, day: string) => p !== null && p.staffKind === "TEACHING" && countedOn(p, day);
  const now = Number(today.slice(0, 4));
  return Array.from({ length: 16 }, (_, i) => now - 15 + i).filter((y) => yearSpan(y).from <= today && counts(from, yearsDay(y, today)) !== counts(to, yearsDay(y, today)));
}
/** The report that has counted the post and holds it, or null. One entered after the report was made was not counted by it. */
async function holdingNow(client: Tx, schoolId: string, from: Row, to: Counting | null, today: string): Promise<Holder | null> {
  const years = yearsMoved(from, to, today);
  if (years.length === 0) return null;
  const holders = await holdersOf(schoolId, client);
  return years.flatMap((y) => holders(yearsDay(y, today), from.createdAt))[0] ?? null;
}
async function assertOpen(tx: Tx, schoolId: string, from: Row, to: Counting | null, today: string): Promise<void> {
  const h = await holdingNow(tx, schoolId, from, to, today);
  if (h) throw new RuleRefusal(REFUSED[h.kind][h.standing], 409, h.kind === "AQAR" ? { year: h.year } : undefined);
}

/* ------------------------------------------------------------ writing */

async function register(schoolId: string, years: readonly number[], work: (tx: Tx) => Promise<void>): Promise<void> {
  try {
    await db.$tenantTransaction(async (raw) => {
      const tx = raw as Tx;
      await lockYears(tx, schoolId, years);
      await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`staff-posts:${schoolId}`}))`;
      await tx.$queryRaw`SELECT id FROM "School" WHERE id = ${schoolId} FOR KEY SHARE`;
      await work(tx);
    });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    throw JSON.stringify((error as { meta?: unknown }).meta ?? "").includes("holderMembershipId") ? new RuleRefusal("posts.refuseHoldsAnother", 409, undefined, "membershipId") : new RuleRefusal("posts.refuseCode", 409, undefined, "code");
  }
}
async function lockedPost(tx: Tx, schoolId: string, id: string): Promise<Row> {
  await tx.$queryRaw`SELECT id FROM "StaffPost" WHERE id = ${id} AND "schoolId" = ${schoolId} FOR UPDATE`;
  const p = await tx.staffPost.findFirst({ where: { id, schoolId }, select: POST });
  if (!p) throw notHere();
  return p;
}
const assertVersion = (p: Row, version: string) => {
  if (versionOf(p) !== version) throw new RuleRefusal("posts.refuseChanged", 409);
};
const notAhead = (day: string | null | undefined, today: string, field: string) => {
  if (day && day > today) throw new RuleRefusal("posts.refuseFuture", 422, undefined, field);
};

/** The person who is to hold the post: on the staff here now, and in no other post, whichever of their places it hangs on. */
async function assertMayHold(tx: Tx, schoolId: string, membershipId: string, postId: string | null): Promise<void> {
  const m = await tx.membership.findFirst({ where: { id: membershipId, schoolId, role: { in: [...SCHOOL_STAFF_ROLES] }, ...HERE }, select: { userId: true } });
  if (!m) throw new RuleRefusal("posts.refusePerson", 422, undefined, "membershipId");
  const other = await tx.staffPost.findFirst({ where: { schoolId, holder: { userId: m.userId }, ...(postId ? { id: { not: postId } } : {}) }, select: { code: true } });
  if (other) throw new RuleRefusal("posts.refuseHoldsPost", 409, { code: other.code }, "membershipId");
}

type Facts = Omit<Pick<Row, keyof typeof FACTS>, "category"> & { category?: string | null };
/** Enter a post, or several like ones, or put the facts of one right. Who holds it is changed by `changeHolder` alone. */
export async function savePost(ctx: ActiveContext, input: PostSave): Promise<{ post: StaffPostOne; added: number }> {
  const desk = await collegeDesk(ctx, WRITE);
  const { schoolId } = desk;
  const today = todayKey(await schoolZone(schoolId));
  notAhead(input.orderDay, today, "orderDay");
  notAhead(input.abolishedOn, today, "abolishedOn");
  if (input.orderDay && input.abolishedOn && input.abolishedOn < input.orderDay) throw new RuleRefusal("posts.refuseAbolishedOrder", 422, undefined, "abolishedOn");
  const teaching = input.staffKind === "TEACHING";
  const facts: Facts = {
    code: input.code, staffKind: input.staffKind, designation: input.designation.replace(/\s+/g, " "), staffGroup: teaching ? null : input.staffGroup, departmentId: input.departmentId, subject: input.subject,
    funding: input.funding, orderNumber: input.orderNumber || null, orderDay: input.orderDay, abolishedOn: input.abolishedOn, ...(input.category === undefined ? {} : { category: input.category }),
  };
  if (facts.departmentId && !(await db.department.findFirst({ where: { id: facts.departmentId, schoolId }, select: { id: true } }))) throw new RuleRefusal("posts.refuseDepartment", 422, undefined, "departmentId");
  return input.id ? { post: await correctPost(desk, input.id, input.version ?? "", facts, today), added: 0 } : addPosts(desk, input, facts, today);
}

async function addPosts(desk: Desk, input: PostSave, facts: Facts, today: string): Promise<{ post: StaffPostOne; added: number }> {
  const many = input.count ?? 1;
  const holder = input.holderMembershipId || null;
  if (many > 1 && holder) throw new RuleRefusal("posts.refuseManyHeld", 422, undefined, "count");
  if (holder && input.abolishedOn) throw new RuleRefusal("posts.refuseAbolishHeld", 422, undefined, "abolishedOn");
  const since = holder ? { heldSince: input.heldSince ?? null } : { vacantSince: input.vacantSince ?? null, vacantReason: input.vacantReason ?? null };
  notAhead(input.heldSince, today, "heldSince");
  notAhead(input.vacantSince, today, "vacantSince");
  const codes = many === 1 ? [input.code] : Array.from({ length: many }, (_, i) => `${input.code}-${i + 1}`);
  let first = "";
  await register(desk.schoolId, yearsMoved(null, facts, today), async (tx) => {
    if (holder) await assertMayHold(tx, desk.schoolId, holder, null);
    for (const code of codes) {
      const made = await tx.staffPost.create({ data: { ...facts, ...since, schoolId: desk.schoolId, code, holderMembershipId: holder, updatedByUserId: desk.userId }, select: { id: true } });
      first ||= made.id;
    }
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "posts.add", targetType: "StaffPost", targetId: first, meta: { codes, staffKind: facts.staffKind } }, tx);
  });
  return { post: await onePost(desk, first), added: many };
}

async function correctPost(desk: Desk, id: string, version: string, facts: Facts, today: string): Promise<StaffPostOne> {
  const { schoolId } = desk;
  const read = await db.staffPost.findFirst({ where: { id, schoolId }, select: POST });
  if (!read) throw notHere();
  await register(schoolId, yearsMoved(read, facts, today), async (tx) => {
    const p = await lockedPost(tx, schoolId, id);
    const fields = (Object.keys(FACTS) as (keyof typeof FACTS)[]).filter((k) => facts[k] !== undefined && facts[k] !== p[k]);
    // As after a second press: nothing is left to write.
    if (fields.length === 0) return;
    assertVersion(p, version);
    if (facts.abolishedOn && p.holderMembershipId) throw new RuleRefusal("posts.refuseAbolishHeld", 409, undefined, "abolishedOn");
    const last = beforeOf(p).at(-1);
    if (facts.abolishedOn && last && facts.abolishedOn <= last.until) throw new RuleRefusal("posts.refuseAbolishBefore", 422, undefined, "abolishedOn");
    await assertOpen(tx, schoolId, p, facts, today);
    await tx.staffPost.update({ where: { id: p.id }, data: { ...Object.fromEntries(fields.map((k) => [k, facts[k]])), updatedByUserId: desk.userId } });
    await audit({ schoolId, actorUserId: desk.userId, action: "posts.change", targetType: "StaffPost", targetId: p.id, meta: { code: p.code, fields } }, tx);
  });
  return onePost(desk, id);
}

type Holding = Partial<Pick<Row, keyof typeof HOLDING>>;
const EMPTY = { holderMembershipId: null, heldSince: null, vacantSince: null, vacantReason: null } as const;
const sameHolding = (p: Row, to: Holding) => (Object.keys(to) as (keyof typeof HOLDING)[]).every((k) => (to[k] ?? null) === (p[k] ?? null));

/** What a step makes of the post, or its refusal. The days of a post's holders never overlap: each begins after the last one's last day. */
function holdingAfter(p: Row, input: PostHolderStep, today: string, holderName: string): Holding {
  const before = beforeOf(p);
  const last = before.at(-1);
  const store = (list: Before[]) => (list.length ? JSON.stringify(list) : null);
  const beginsAfter = (since: string | null, field: string) => {
    notAhead(since, today, field);
    if (last && since === null) throw new RuleRefusal("posts.refuseSinceNeeded", 422, undefined, field);
    if (last && since! <= last.until) throw new RuleRefusal("posts.refuseOverlap", 422, { date: isoToDisplayDate(last.until) }, field);
  };
  if (input.step === "FILL") {
    beginsAfter(input.since, "since");
    if (!last && input.since && p.vacantSince && input.since < p.vacantSince) throw new RuleRefusal("posts.refuseBeforeVacant", 422, { date: isoToDisplayDate(p.vacantSince) }, "since");
    return { ...EMPTY, holderMembershipId: input.membershipId, heldSince: input.since };
  }
  if (input.step === "VACATE") {
    notAhead(input.until, today, "until");
    if (input.reason === "NEW_POST") throw new RuleRefusal("posts.refuseNewPost", 422, undefined, "reason");
    if (p.heldSince && input.until < p.heldSince) throw new RuleRefusal("posts.refuseUntil", 422, { date: isoToDisplayDate(p.heldSince) }, "until");
    return { ...EMPTY, vacantSince: addDaysToKey(input.until, 1), vacantReason: input.reason, holdersBeforeJson: store([...before, { membershipId: p.holderMembershipId!, name: holderName, from: p.heldSince, until: input.until }]) };
  }
  if (input.step === "CORRECT") {
    if (p.holderMembershipId) {
      beginsAfter(input.since, "since");
      return { heldSince: input.since };
    }
    if (input.reason === "NEW_POST" && last) throw new RuleRefusal("posts.refuseNewPost", 422, undefined, "reason");
    if (!last) {
      notAhead(input.since, today, "since");
      return { vacantSince: input.since, vacantReason: input.reason };
    }
    if (input.since === null) throw new RuleRefusal("posts.refuseSinceNeeded", 422, undefined, "since");
    // The holder's last day may be today, so the vacancy may begin tomorrow, and no later.
    const until = addDaysToKey(input.since, -1);
    notAhead(until, today, "since");
    if (last.from && until < last.from) throw new RuleRefusal("posts.refuseUntil", 422, { date: isoToDisplayDate(last.from) }, "since");
    return { vacantSince: input.since, vacantReason: input.reason, holdersBeforeJson: store([...before.slice(0, -1), { ...last, until }]) };
  }
  if (p.holderMembershipId) return { ...EMPTY, vacantSince: last ? addDaysToKey(last.until, 1) : null };
  if (!last) throw new RuleRefusal("posts.refuseNothingToTakeBack", 409);
  return { ...EMPTY, holderMembershipId: last.membershipId, heldSince: last.from, holdersBeforeJson: store(before.slice(0, -1)) };
}

/** Somebody holds the post, leaves it, or the last of these is put right. */
export async function changeHolder(ctx: ActiveContext, id: string, input: PostHolderStep): Promise<StaffPostOne> {
  const desk = await collegeDesk(ctx, WRITE);
  const { schoolId } = desk;
  const today = todayKey(await schoolZone(schoolId));
  await register(schoolId, [], async (tx) => {
    const p = await lockedPost(tx, schoolId, id);
    // A press that already stands, as after a second one, has nothing left to write.
    if (input.step === "FILL" && sameHolding(p, { holderMembershipId: input.membershipId, heldSince: input.since })) return;
    if (input.step === "VACATE" && sameHolding(p, { holderMembershipId: null, vacantSince: addDaysToKey(input.until, 1), vacantReason: input.reason })) return;
    assertVersion(p, input.version);
    if (p.abolishedOn) throw new RuleRefusal("posts.refuseAbolished", 409);
    if (input.step === "FILL" && p.holderMembershipId) throw new RuleRefusal("posts.refuseHeld", 409);
    if (input.step === "VACATE" && !p.holderMembershipId) throw new RuleRefusal("posts.refuseNobody", 409);
    const name = input.step === "VACATE" ? (await tx.membership.findUniqueOrThrow({ where: { id: p.holderMembershipId! }, select: { user: { select: { name: true } } } })).user.name : "";
    const to = holdingAfter(p, input, today, name);
    if (sameHolding(p, to)) return;
    if (to.holderMembershipId && to.holderMembershipId !== p.holderMembershipId) await assertMayHold(tx, schoolId, to.holderMembershipId, p.id);
    await tx.staffPost.update({ where: { id: p.id }, data: { ...to, updatedByUserId: desk.userId } });
    await audit({ schoolId, actorUserId: desk.userId, action: STEP_LOGGED[input.step], targetType: "StaffPost", targetId: p.id, meta: { code: p.code } }, tx);
  });
  return onePost(desk, id);
}
const STEP_LOGGED = { FILL: "posts.fill", VACATE: "posts.vacate", CORRECT: "posts.correct", TAKE_BACK: "posts.takeBack" } as const;

/** Take off an entry made by mistake: one that nobody has held and no report has counted. Pressed again, nothing changes. */
export async function removePost(ctx: ActiveContext, id: string, version: string): Promise<{ removed: boolean }> {
  const desk = await collegeDesk(ctx, WRITE);
  const { schoolId } = desk;
  const today = todayKey(await schoolZone(schoolId));
  const read = await db.staffPost.findFirst({ where: { id, schoolId }, select: POST });
  if (!read) return { removed: false };
  await register(schoolId, yearsMoved(read, null, today), async (tx) => {
    const p = await lockedPost(tx, schoolId, id);
    assertVersion(p, version);
    if (p.holderMembershipId || beforeOf(p).length) throw new RuleRefusal("posts.refuseRemoveHeld", 409);
    await assertOpen(tx, schoolId, p, null, today);
    await tx.staffPost.delete({ where: { id: p.id } });
    await audit({ schoolId, actorUserId: desk.userId, action: "posts.remove", targetType: "StaffPost", targetId: p.id, meta: { code: p.code } }, tx);
  });
  return { removed: true };
}

/* ------------------------------------------------------------ somebody leaves */

/** Why a post falls vacant, from why its holder left the college. A dismissal is not told from the end of a contract. */
const LEFT_BECAUSE: Record<StaffLeavingReason, VacantReason> = { RESIGNED: "RESIGNED", RETIRED: "RETIRED", TRANSFERRED: "TRANSFERRED", DIED_IN_SERVICE: "DIED", CONTRACT_ENDED: "OTHER", DISMISSED: "OTHER" };
export type EmptiedPost = { code: string; since: string; fillBy: string | null };

/** The leaver's post stands vacant from the day after their last, in the leaving's own transaction, which holds the School row. */
export async function emptyPostOf(tx: Tx, schoolId: string, membershipId: string, lastDay: string, reason: StaffLeavingReason): Promise<EmptiedPost | null> {
  await tx.$queryRaw`SELECT id FROM "StaffPost" WHERE "schoolId" = ${schoolId} AND "holderMembershipId" = ${membershipId} FOR UPDATE`;
  const p = await tx.staffPost.findFirst({ where: { schoolId, holderMembershipId: membershipId }, select: WITH_HOLDER });
  if (!p) return null;
  // One of two places ended, as when a head of department goes back to teaching: they are on the staff still, and hold it.
  const { userId } = await tx.membership.findUniqueOrThrow({ where: { id: membershipId }, select: { userId: true } });
  const teachingRoles = ["FACULTY", "HOD", "PRINCIPAL"];
  const other = await tx.membership.findFirst({ where: { schoolId, userId, id: { not: membershipId }, role: { in: p.staffKind === "TEACHING" ? teachingRoles : [...SCHOOL_STAFF_ROLES] }, ...HERE }, orderBy: { id: "asc" }, select: { id: true } });
  if (other) {
    await tx.staffPost.update({ where: { id: p.id }, data: { holderMembershipId: other.id } });
    return null;
  }
  const before = beforeOf(p);
  const last = before.at(-1);
  // Entered in the post from a day after their last one, they never held it: it is vacant since whoever was before them.
  const held = !p.heldSince || p.heldSince <= lastDay;
  const since = addDaysToKey(held ? lastDay : (last?.until ?? lastDay), 1);
  await tx.staffPost.update({
    where: { id: p.id },
    data: { ...EMPTY, vacantSince: since, vacantReason: LEFT_BECAUSE[reason], ...(held ? { holdersBeforeJson: JSON.stringify([...before, { membershipId, name: p.holder!.user.name, from: p.heldSince, until: lastDay } satisfies Before]) } : {}) },
  });
  return { code: p.code, since, fillBy: isKeyPost(p) ? monthAfter(since) : null };
}
/** And the office is told, once the leaving is written; the principal too of a post that must be filled within a month. */
export async function tellVacant(schoolId: string, post: EmptiedPost | null): Promise<void> {
  if (!post) return;
  const desk = await db.membership.findMany({ where: { schoolId, status: "ACTIVE", leftAt: null, role: { in: post.fillBy ? ["ADMIN", "PRINCIPAL"] : ["ADMIN"] } }, select: { userId: true } });
  // The leaving is written and stands: a notice that cannot be sent must not tell the office that it failed.
  for (const userId of new Set(desk.map((m) => m.userId))) await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "posts.notifTitle", titleVars: { code: post.code }, bodyKey: post.fillBy ? "posts.notifKeyBody" : "posts.notifBody", bodyVars: { date: noticeDate(post.since, "plain"), ...(post.fillBy ? { by: noticeDate(post.fillBy, "plain") } : {}) }, url: PAGE }).catch(() => {});
}

/* ------------------------------------------------------------ the spreadsheets */

const sheetOf = (filename: string, headers: string[], rows: (string | number | null)[][]): ExportFile => ({
  filename,
  // The byte-order mark is what makes Excel read Hindi and Marathi words as they are written.
  csv: `\uFEFF${toCsv(rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""]))), headers)}`,
});
export async function postsSheet(ctx: ActiveContext, asked: { sheet: "posts" | "categories"; day?: string }): Promise<ExportFile> {
  const desk = await collegeDesk(ctx, asked.sheet === "categories" ? READS_CATEGORIES : READ);
  const t = await getT();
  const file = asked.sheet === "categories" ? categoriesSheet(await postsByCategory(ctx, asked), t) : await listSheet(desk, t);
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "posts.export", targetType: "School", targetId: desk.schoolId, meta: { sheet: asked.sheet } });
  return file;
}
const word = (t: Translate, group: "kind" | "category" | "funding" | "staffGroup" | "vacantReason" | "state", code: string | null) => (code ? t(`posts.${group}.${code}` as TranslationKey) : "");
/** Every post, an abolished one too. Its category is left out, as the sheet names the holders. */
async function listSheet(desk: Desk, t: Translate): Promise<ExportFile> {
  const [posts, departments, zone] = await Promise.all([readPosts(desk.schoolId), departmentsOf(desk.schoolId), schoolZone(desk.schoolId)]);
  const names = new Map(departments.map((d) => [d.id, d.name]));
  const views = posts.map((p) => viewOf(p, names, todayKey(zone)));
  const rows = [...found(views, posts, {}, t), ...found(views, posts, { state: "ABOLISHED" }, t)];
  const headers = [t("posts.fieldCode"), t("posts.fieldKind"), t("posts.fieldDesignation"), t("posts.fieldGroup"), t("posts.fieldDepartment"), t("posts.fieldSubject"), t("posts.fieldFunding"), t("posts.fieldOrderNumber"), t("posts.fieldOrderDay"), t("posts.fieldState"), t("posts.fieldHolder"), t("posts.fieldHeldSince"), t("posts.fieldVacantSince"), t("posts.fieldReason"), t("posts.fieldFillBy"), t("posts.fieldAbolishedOn")];
  return sheetOf("sanctioned-posts.csv", headers, rows.map((r) => [r.code, word(t, "kind", r.staffKind), rankWord(t, r), word(t, "staffGroup", r.staffGroup), r.departmentName, r.subject, word(t, "funding", r.funding), r.orderNumber, r.orderDay, word(t, "state", r.state), r.holderName, r.heldSince, r.vacantSince, word(t, "vacantReason", r.vacantReason), r.fillBy, r.abolishedOn]));
}
function categoriesSheet(c: PostsByCategory, t: Translate): ExportFile {
  const headers = [t("posts.fieldDesignation"), t("posts.fieldCategory"), t("posts.colSanctioned"), t("posts.colFilled"), t("posts.colMen"), t("posts.colWomen"), t("posts.colTransgender"), t("posts.colGenderNotOnRecord"), t("posts.colVacant")];
  const of = (r: Omit<PostsByCategory["rows"][number], "designation" | "category">) => [r.sanctioned, r.filled, r.men, r.women, r.transgender, r.genderNotOnRecord, r.vacant];
  return sheetOf(`posts-by-category-${c.day}.csv`, headers, [
    ...c.rows.map((r) => [t(`iqac.designation.${r.designation}` as TranslationKey), r.category ? word(t, "category", r.category) : t("posts.notOnRecord"), ...of(r)]),
    ...(c.rows.length ? [[t("posts.total"), "", ...c.rows.map(of).reduce((a, b) => a.map((n, i) => n + b[i]!))]] : []),
  ]);
}
