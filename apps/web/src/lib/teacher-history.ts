import "server-only";
import { createHash } from "node:crypto";
import type { z } from "zod";
import type { ListPaging, TeacherEligibility, TeacherHistory, teacherHistoryDecideSchema, teacherHistorySaveSchema, TeacherRowKind } from "@edulink/contracts";
import type { Role } from "./constants";
import { AccessError, RuleRefusal } from "./access-error";
import { audit } from "./audit";
import { dateKeyInZone, todayKey } from "./dates";
import { db } from "./db";
import { accountsNow } from "./internal-corrections";
import { iqacActor } from "./iqac";
import { facultyCard, joiningDay } from "./joining-day";
import { readJsonArray } from "./json";
import { pagingOf, rowsOf } from "./list-page";
import { notify } from "./notify";
import type { ActiveContext } from "./session";
import { lockTeacher, recordFrom, saysLess, settleRecord, waits } from "./teacher-history-record";

/**
 * A TEACHER'S DEGREES, PAST POSTS AND RANKS HERE (24 December 2026). Every council's teacher table asks for the same
 * certificates, so they are entered once: by the teacher, on their own page, and confirmed by the office or the principal,
 * never by the teacher whose they are. What is confirmed becomes the highest degree, the rank and the teaching years that
 * every return reads (teacher-history-record.ts). The subjects a teacher may be given and the eligibility tests are lists
 * on the faculty record, which the teacher and the office both write.
 */

type Tx = typeof db;
const HAVE_RECORD: readonly Role[] = ["FACULTY", "HOD", "PRINCIPAL"];
const DESK: readonly Role[] = ["ADMIN", "PRINCIPAL", "IQAC"];
/** More than anybody has: past it, a page was sent again and again. */
const MOST_ROWS = 60;

const hash = (parts: readonly unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 24);
type Degree = { id: string; level: string; title: string; subject: string; university: string; year: number; division: string | null; confirmedAt: Date | null; confirmedByUserId: string | null; returnedReason: string | null };
type Post = { id: string; kind: string; employer: string; post: string; fromKey: string; toKey: string | null; confirmedAt: Date | null; confirmedByUserId: string | null; returnedReason: string | null };
const degreeSays = (d: Omit<Degree, "id" | "confirmedAt" | "confirmedByUserId" | "returnedReason">) => hash([d.level, d.title, d.subject, d.university, d.year, d.division]);
const postSays = (p: Omit<Post, "id" | "confirmedAt" | "confirmedByUserId" | "returnedReason">) => hash([p.kind, p.employer, p.post, p.fromKey, p.toKey]);
const stateOf = (r: Pick<Degree, "confirmedAt" | "returnedReason">) => (r.confirmedAt ? "CONFIRMED" : r.returnedReason ? "RETURNED" : "WAITING") as "CONFIRMED" | "RETURNED" | "WAITING";
/** What the row says and how it stands: whoever read an older one is told so. */
const degreeVersion = (d: Degree) => `${degreeSays(d)}-${stateOf(d)}`;
const postVersion = (p: Post) => `${postSays(p)}-${stateOf(p)}`;
const teachesVersion = (r: { subjectsJson: string | null; eligibilityJson: string | null } | null) => hash([r?.subjectsJson ?? null, r?.eligibilityJson ?? null]);
const NEW = { confirmedByUserId: null, confirmedAt: null, returnedReason: null };
const changedSince = () => new RuleRefusal("teacherHistory.refuseChanged", 409);

/** Each teacher's card carries their whole history and its forms, so a large college's come a page at a time. */
export const TEACHERS_PAGE = 25;
const BY_NAME = [{ user: { name: "asc" as const } }, { id: "asc" as const }];
const ON_STAFF = (schoolId: string) => ({ schoolId, role: { in: [...HAVE_RECORD] }, status: "ACTIVE", leftAt: null });

/** How many entries wait for this reader to confirm, teacher by teacher: nobody confirms their own, and the quality cell only reads. */
export async function waitingEntries(ctx: ActiveContext): Promise<Map<string, number>> {
  const actor = await iqacActor(ctx, DESK);
  const out = new Map<string, number>();
  if (actor.role === "IQAC") return out;
  const where = { schoolId: actor.schoolId, confirmedAt: null, returnedReason: null, membership: { ...ON_STAFF(actor.schoolId), userId: { not: actor.userId } } };
  const counted = await Promise.all([db.teacherDegree.groupBy({ by: ["membershipId"], where, _count: { _all: true } }), db.teacherPost.groupBy({ by: ["membershipId"], where, _count: { _all: true } })]);
  for (const r of counted.flat()) out.set(r.membershipId, (out.get(r.membershipId) ?? 0) + r._count._all);
  return out;
}

/**
 * A teacher's own; the office, the principal and the quality cell read everybody's who is on the staff, or one of them,
 * or a page of them (`page`, `waiting`), or the ones named (`ids`, for a page already chosen).
 */
export async function teacherHistories(ctx: ActiveContext, query: { membershipId?: string; page?: number; waiting?: "1"; ids?: readonly string[] } = {}): Promise<{ items: TeacherHistory[]; paging?: ListPaging; waiting?: number }> {
  const actor = await iqacActor(ctx, [...new Set([...HAVE_RECORD, ...DESK])]);
  const desk = DESK.includes(actor.role);
  if (!desk && query.membershipId && query.membershipId !== actor.membershipId) throw new AccessError("teacherHistory.refuseOwnOnly");
  const only = desk ? query.membershipId : actor.membershipId;
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: actor.schoolId }, select: { timezone: true } });
  let ids = desk && !only ? query.ids : undefined;
  let paged: { paging: ListPaging; waiting: number } | null = null;
  if (desk && !only && (query.page || query.waiting)) {
    const [everybody, waiting] = await Promise.all([db.membership.findMany({ where: ON_STAFF(actor.schoolId), orderBy: BY_NAME, select: { id: true } }), waitingEntries(ctx)]);
    const listed = everybody.map((p) => p.id).filter((id) => !query.waiting || waiting.has(id));
    const paging = pagingOf(listed.length, query.page, TEACHERS_PAGE);
    ids = rowsOf(listed, paging);
    paged = { paging, waiting: [...waiting.values()].reduce((a, b) => a + b, 0) };
  }
  const people = await db.membership.findMany({
    where: { ...ON_STAFF(actor.schoolId), ...(only ? { id: only } : ids ? { id: { in: [...ids] } } : {}) },
    orderBy: BY_NAME,
    select: {
      id: true,
      userId: true,
      user: { select: { name: true } },
      staffRecord: { select: { joinedOn: true } },
      facultyRecord: { select: { highestQualification: true, designation: true, joinedOn: true, subjectsJson: true, eligibilityJson: true } },
      teacherDegrees: { orderBy: [{ year: "desc" }, { id: "asc" }] },
      teacherPosts: { orderBy: [{ fromKey: "desc" }, { id: "asc" }] },
    },
  });
  if (only && !people.length) throw new AccessError("iqac.refuseNotTeacher", "NOT_FOUND");
  const confirmers = [...new Set(people.flatMap((p) => [...p.teacherDegrees, ...p.teacherPosts].flatMap((r) => (r.confirmedByUserId ? [r.confirmedByUserId] : []))))];
  const nameOf = new Map((confirmers.length ? await db.user.findMany({ where: { id: { in: confirmers } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  const standing = (r: Degree | Post) => ({ id: r.id, state: stateOf(r), confirmedByName: (r.confirmedByUserId && nameOf.get(r.confirmedByUserId)) || null, confirmedOn: r.confirmedAt ? dateKeyInZone(r.confirmedAt, timezone) : null, returnedReason: actor.role === "IQAC" ? null : r.returnedReason });
  return {
    ...paged,
    items: people.map((p) => {
      const own = p.id === actor.membershipId || p.userId === actor.userId;
      const [degrees, posts, record] = [p.teacherDegrees, p.teacherPosts, p.facultyRecord];
      return {
        membershipId: p.id,
        name: p.user.name,
        hasRecord: record !== null,
        mayWrite: p.id === actor.membershipId,
        mayDecide: !own && (actor.role === "ADMIN" || actor.role === "PRINCIPAL"),
        mayWriteTeaches: record !== null && (p.id === actor.membershipId || actor.role === "ADMIN"),
        degrees: degrees.map((d) => ({ ...standing(d), version: degreeVersion(d), level: d.level as TeacherHistory["degrees"][number]["level"], title: d.title, subject: d.subject, university: d.university, year: d.year, division: d.division })),
        posts: posts.map((x) => ({ ...standing(x), version: postVersion(x), kind: x.kind as TeacherHistory["posts"][number]["kind"], employer: x.employer, post: x.post, fromKey: x.fromKey, toKey: x.toKey })),
        waiting: [...degrees, ...posts].filter(waits).length,
        subjects: readJsonArray<string>(record?.subjectsJson ?? "[]"),
        eligibility: readJsonArray<TeacherEligibility>(record?.eligibilityJson ?? "[]"),
        teachesVersion: teachesVersion(record),
        // Without a record yet, what the rows would put on it: the office's form opens with it.
        record: recordFrom(degrees, posts, joiningDay(record?.joinedOn, p.staffRecord?.joinedOn), record ?? { highestQualification: "", designation: "" }),
      };
    }),
  };
}

async function waitingOf(tx: Tx, membershipId: string): Promise<number> {
  const where = { membershipId, confirmedAt: null, returnedReason: null };
  const [degrees, posts] = await Promise.all([tx.teacherDegree.count({ where }), tx.teacherPost.count({ where })]);
  return degrees + posts;
}
const failed = (e: unknown) => console.error("[teacher-history] a notice was not written", e instanceof Error ? e.name : "error");

/** The office, or the principal where the college has nobody in it: once, when something new waits or a confirmed entry is changed or taken away. */
async function tellOffice(actor: { schoolId: string; userId: string; membershipId: string }): Promise<void> {
  const [people, own] = await Promise.all([
    db.membership.findMany({ where: { schoolId: actor.schoolId, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null }, select: { userId: true, role: true } }),
    db.user.findUnique({ where: { id: actor.userId }, select: { name: true } }),
  ]);
  const others = people.filter((p) => p.userId !== actor.userId);
  const office = others.filter((p) => p.role === "ADMIN");
  for (const userId of new Set((office.length ? office : others).map((p) => p.userId))) await notify({ userId, schoolId: actor.schoolId, kind: "SYSTEM", titleKey: "teacherHistory.notifyOffice", titleVars: { name: own?.name ?? "" }, bodyKey: "teacherHistory.notifyOfficeBody", url: facultyCard(actor.membershipId) }).catch(failed);
}

/** A teacher's own entry added, changed or taken away; or the subjects and the eligibility tests, the office's to write as well. */
export async function saveTeacherHistory(ctx: ActiveContext, input: z.infer<typeof teacherHistorySaveSchema>): Promise<{ items: TeacherHistory[] }> {
  if (input.teaches) return saveTeaches(ctx, input.teaches);
  const actor = await iqacActor(ctx, HAVE_RECORD);
  const { schoolId, membershipId } = actor;
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  const today = todayKey(timezone);
  if (input.degree && input.degree.year > Number(today.slice(0, 4))) throw new RuleRefusal("teacherHistory.refuseYear", 422, undefined, "year");
  if (input.post && input.post.fromKey > today) throw new RuleRefusal("teacherHistory.refuseFuture", 422, undefined, "fromKey");
  if (input.post?.toKey && input.post.toKey > today) throw new RuleRefusal("teacherHistory.refuseFutureEnd", 422, undefined, "toKey");
  if (input.post?.toKey && input.post.toKey < input.post.fromKey) throw new RuleRefusal("teacherHistory.refuseOrder", 422, undefined, "toKey");
  const tell = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockTeacher(tx, schoolId, membershipId);
    const before = await waitingOf(tx, membershipId);
    const did = input.remove ? await removeRow(tx, membershipId, input.remove) : input.degree ? await keepDegree(tx, schoolId, membershipId, input.degree) : await keepPost(tx, schoolId, membershipId, input.post!);
    if (!did) return false;
    const recordToo = await settleRecord(tx, membershipId);
    await audit({ schoolId, actorUserId: actor.userId, action: did.action, targetType: "Membership", targetId: membershipId, meta: { what: did.what, ...(did.wasConfirmed ? { wasConfirmed: true } : {}), ...(recordToo ? { recordToo: true } : {}) } }, tx);
    // A confirmed entry taken away is told whatever waits: it is not among what the office is asked to look at.
    return (did.wasConfirmed && input.remove !== undefined) || (before === 0 && (did.wasConfirmed || (await waitingOf(tx, membershipId)) > 0));
  });
  if (tell) await tellOffice(actor);
  return teacherHistories(ctx, { membershipId });
}

/** What was done, or null where the same thing stands already, as after a second press. */
type Did = { action: string; what: TeacherRowKind; wasConfirmed: boolean } | null;

async function keepDegree(tx: Tx, schoolId: string, membershipId: string, { id, version, ...d }: NonNullable<z.infer<typeof teacherHistorySaveSchema>["degree"]>): Promise<Did> {
  const rows = await tx.teacherDegree.findMany({ where: { membershipId } });
  const same = rows.find((r) => r.id !== id && r.level === d.level && r.title === d.title && r.subject === d.subject && r.year === d.year);
  if (!id) {
    if (same && degreeSays(same) === degreeSays(d)) return null;
    if (same) throw new RuleRefusal("teacherHistory.refuseTwice", 409, undefined, "title");
    if (rows.length >= MOST_ROWS) throw new RuleRefusal("teacherHistory.refuseMany", 409, { most: MOST_ROWS });
    await tx.teacherDegree.create({ data: { schoolId, membershipId, ...d } });
    return { action: "iqac.facultyRecord.entryAdd", what: "DEGREE", wasConfirmed: false };
  }
  const held = rows.find((r) => r.id === id);
  if (held && degreeSays(held) === degreeSays(d) && !held.returnedReason) return null;
  if (!held || degreeVersion(held) !== version) throw changedSince();
  if (same) throw new RuleRefusal("teacherHistory.refuseTwice", 409, undefined, "title");
  await tx.teacherDegree.update({ where: { id }, data: { ...d, ...NEW } });
  return { action: "iqac.facultyRecord.entryChange", what: "DEGREE", wasConfirmed: held.confirmedAt !== null };
}

async function keepPost(tx: Tx, schoolId: string, membershipId: string, { id, version, ...typed }: NonNullable<z.infer<typeof teacherHistorySaveSchema>["post"]>): Promise<Did> {
  const p = { ...typed, employer: typed.kind === "HERE" ? "" : typed.employer };
  const rows = await tx.teacherPost.findMany({ where: { membershipId } });
  const same = rows.find((r) => r.id !== id && r.employer === p.employer && r.post === p.post && r.fromKey === p.fromKey);
  if (!id) {
    if (same && postSays(same) === postSays(p)) return null;
    if (same) throw new RuleRefusal("teacherHistory.refuseTwice", 409, undefined, "post");
    if (rows.length >= MOST_ROWS) throw new RuleRefusal("teacherHistory.refuseMany", 409, { most: MOST_ROWS });
    await tx.teacherPost.create({ data: { schoolId, membershipId, ...p } });
    return { action: "iqac.facultyRecord.entryAdd", what: "POST", wasConfirmed: false };
  }
  const held = rows.find((r) => r.id === id);
  if (held && postSays(held) === postSays(p) && !held.returnedReason) return null;
  if (!held || postVersion(held) !== version) throw changedSince();
  if (same) throw new RuleRefusal("teacherHistory.refuseTwice", 409, undefined, "post");
  await tx.teacherPost.update({ where: { id }, data: { ...p, ...NEW } });
  return { action: "iqac.facultyRecord.entryChange", what: "POST", wasConfirmed: held.confirmedAt !== null };
}

/** The row as it stands, of this college and, where given, of this teacher. */
async function rowOf(tx: Tx, what: TeacherRowKind, where: { id: string; schoolId?: string; membershipId?: string }) {
  if (what === "DEGREE") {
    const d = await tx.teacherDegree.findFirst({ where });
    return d ? { ...d, says: degreeSays(d), version: degreeVersion(d) } : null;
  }
  const p = await tx.teacherPost.findFirst({ where });
  return p ? { ...p, says: postSays(p), version: postVersion(p) } : null;
}

async function removeRow(tx: Tx, membershipId: string, r: NonNullable<z.infer<typeof teacherHistorySaveSchema>["remove"]>): Promise<Did> {
  const held = await rowOf(tx, r.what, { id: r.id, membershipId });
  if (!held) return null;
  if (held.version !== r.version) throw changedSince();
  await (r.what === "DEGREE" ? tx.teacherDegree.delete({ where: { id: held.id } }) : tx.teacherPost.delete({ where: { id: held.id } }));
  return { action: "iqac.facultyRecord.entryRemove", what: r.what, wasConfirmed: held.confirmedAt !== null };
}

/**
 * The office or the principal has seen the paper, or sends the entry back with what is to be put right, a confirmed one
 * too; never their own. `less`: a confirmation after which the record says less than before, for the page to say.
 */
export async function decideTeacherRow(ctx: ActiveContext, input: z.infer<typeof teacherHistoryDecideSchema>): Promise<{ items: TeacherHistory[]; less: NonNullable<Awaited<ReturnType<typeof settleRecord>>> | null }> {
  const actor = await iqacActor(ctx, ["ADMIN", "PRINCIPAL"]);
  const { schoolId } = actor;
  const found = await rowOf(db, input.what, { id: input.id, schoolId });
  if (!found) throw new AccessError("teacherHistory.refuseGone", "NOT_FOUND");
  const { membershipId } = found;
  const told = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockTeacher(tx, schoolId, membershipId);
    const teacher = await tx.membership.findFirst({ where: { id: membershipId, schoolId, role: { in: [...HAVE_RECORD] }, status: "ACTIVE", leftAt: null }, select: { userId: true, role: true } });
    if (!teacher) throw new RuleRefusal("teacherHistory.refuseLeft", 409);
    const person = await accountsNow(tx, [teacher.userId, actor.userId]);
    if (person(teacher.userId) === person(actor.userId)) throw new AccessError("teacherHistory.refuseOwn");
    const held = await rowOf(tx, input.what, { id: input.id, membershipId });
    if (!held) throw new AccessError("teacherHistory.refuseGone", "NOT_FOUND");
    if (input.version.startsWith(held.says) && (input.confirm ? held.confirmedAt !== null : held.returnedReason === input.reason)) return null;
    if (held.version !== input.version) throw changedSince();
    const data = input.confirm ? { confirmedByUserId: actor.userId, confirmedAt: new Date(), returnedReason: null } : { ...NEW, returnedReason: input.reason };
    await (input.what === "DEGREE" ? tx.teacherDegree.update({ where: { id: held.id }, data }) : tx.teacherPost.update({ where: { id: held.id }, data }));
    const recordToo = await settleRecord(tx, membershipId);
    await audit({ schoolId, actorUserId: actor.userId, action: input.confirm ? "iqac.facultyRecord.entryConfirm" : "iqac.facultyRecord.entryReturn", targetType: "Membership", targetId: membershipId, meta: { what: input.what, ...(held.confirmedAt ? { wasConfirmed: true } : {}), ...(recordToo ? { recordToo: true } : {}) } }, tx);
    return { userId: teacher.userId, role: teacher.role, all: (await waitingOf(tx, membershipId)) === 0, less: input.confirm && recordToo && saysLess(recordToo.was, recordToo.now) ? recordToo : null };
  });
  // Each one sent back is told at once, as there is something to do; what is confirmed is told once, when nothing waits any more.
  if (told && (!input.confirm || told.all)) await notify({ userId: told.userId, schoolId, kind: "SYSTEM", titleKey: input.confirm ? "teacherHistory.notifyAnswered" : "teacherHistory.notifyReturned", bodyKey: input.confirm ? "teacherHistory.notifyAnsweredBody" : "teacherHistory.notifyReturnedBody", url: told.role === "PRINCIPAL" ? facultyCard(membershipId) : "/faculty/profile" }).catch(failed);
  return { ...(await teacherHistories(ctx, { membershipId })), less: told?.less ?? null };
}

async function saveTeaches(ctx: ActiveContext, input: NonNullable<z.infer<typeof teacherHistorySaveSchema>["teaches"]>): Promise<{ items: TeacherHistory[] }> {
  const actor = await iqacActor(ctx, ["ADMIN", ...HAVE_RECORD]);
  const { schoolId } = actor;
  const membershipId = actor.role === "ADMIN" ? input.membershipId : actor.membershipId;
  if (!membershipId || (input.membershipId && input.membershipId !== membershipId)) throw new RuleRefusal("iqac.refuseNotTeacher", 422, undefined, "membershipId");
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  const thisYear = Number(todayKey(timezone).slice(0, 4));
  const late = input.eligibility.findIndex((e) => (e.year ?? 0) > thisYear);
  if (late >= 0) throw new RuleRefusal("teacherHistory.refuseYear", 422, undefined, `eligibility.${late}.year`);
  const once = <T,>(rows: readonly T[], key: (r: T) => string) => [...new Map(rows.map((r) => [key(r).toLocaleLowerCase(), r] as const).reverse()).values()].reverse();
  const subjects = once(input.subjects, (s) => s);
  const eligibility = once(input.eligibility, (e) => `${e.test} ${e.subject}`).map(({ test, subject, year }) => ({ test, subject, ...(year ? { year } : {}) }));
  const data = { subjectsJson: subjects.length ? JSON.stringify(subjects) : null, eligibilityJson: eligibility.length ? JSON.stringify(eligibility) : null };
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockTeacher(tx, schoolId, membershipId);
    const held = await tx.facultyRecord.findFirst({ where: { membershipId, schoolId, membership: { status: "ACTIVE", leftAt: null } }, select: { subjectsJson: true, eligibilityJson: true } });
    if (!held) throw new RuleRefusal("teacherHistory.refuseNoRecord", 409);
    if (held.subjectsJson === data.subjectsJson && held.eligibilityJson === data.eligibilityJson) return;
    if (teachesVersion(held) !== input.version) throw changedSince();
    await tx.facultyRecord.update({ where: { membershipId }, data: { ...data, updatedByUserId: actor.userId } });
    await audit({ schoolId, actorUserId: actor.userId, action: "iqac.facultyRecord.subjects", targetType: "Membership", targetId: membershipId, meta: { subjects: subjects.length, tests: eligibility.length } }, tx);
  });
  return teacherHistories(ctx, { membershipId });
}
