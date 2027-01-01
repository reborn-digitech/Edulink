import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { CREDIT_HEAD_LISTS, CREDIT_HEAD_LIST_CODES, headFromOutside, INTERNSHIP_HEAD, listOfCreditHead, passingRulesSchema, type CreditHead, type CreditHeadList, type CreditHeadsSave } from "@edulink/contracts";
import { academicsCaller, readPassingRules } from "./academics";
import { creditTenthsOf, readPrescribedHours } from "./academics-rules";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { db } from "./db";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import { readJson, writeJson } from "./json";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";

/**
 * CREDITS BY HEAD (ACAD-03, 24 December 2026). A university's scheme splits its credits under heads (major, minor, skill
 * and so on) and asks a least number under each; a student can have the total and none under one of them. The office gives
 * each course its head from one of three lists (CREDIT_HEAD_LISTS) and types the least credits; a degree then waits for
 * each head as it waits for the total (exam-cell-after.ts programmeFinished). A scheme with no least credits asks nothing.
 *
 * ONE LIST A SCHEME. The list is not kept anywhere: it is the one its heads are from (`listInUse`), and a save that would
 * leave heads of two lists in one scheme is refused, as they cannot be added together. A head of another list, on a course
 * moved here from another scheme or passed under one, counts as no head and is said so.
 */
type Tx = typeof db;
type Least = Partial<Record<CreditHead, number>>;

/** The list a scheme counts by: that of its least credits and its courses' heads, the commonest where a moved course brought another; null while it uses none. */
export function listInUse(least: Least, courseHeads: readonly (string | null)[]): CreditHeadList | null {
  const lists = [...Object.keys(least), ...courseHeads.filter((h) => h !== null)].map(listOfCreditHead);
  const uses = CREDIT_HEAD_LIST_CODES.map((list) => ({ list, n: lists.filter((l) => l === list).length })).sort((a, b) => b.n - a.n)[0]!;
  return uses.n > 0 ? uses.list : null;
}
export const headKey = (head: string) => `academics.head${head}` as TranslationKey;
const inTenths = (tenths: number) => tenths / 10;

/* ------------------------------------------------------- a student's own */

export type HeadShort = { head: CreditHead; earnedTenths: number; leastTenths: number; noHeadTenths: number };
type UnderHeads = { list: CreditHeadList; rows: { head: CreditHead; earnedTenths: number; leastTenths: number | null }[]; noHeadTenths: number };

const REGISTERED_HEAD = { creditHead: true, offering: { select: { courseId: true, course: { select: { creditHead: true, scheme: { select: { programmeId: true } } } } } } } satisfies Prisma.CourseRegistrationSelect;
type RegisteredHead = Prisma.CourseRegistrationGetPayload<{ select: typeof REGISTERED_HEAD }>;
/** By the course's programme and not by the kind it was registered as: after a change of programme the old one's core courses are from outside too. */
const takenOutside = (r: RegisteredHead, programmeId: string) => r.offering.course.scheme.programmeId !== programmeId;
const isOf = (head: string | null, list: CreditHeadList) => head !== null && listOfCreditHead(head) === list;
/** The head a registration gives a course for its student; null: the course's own. One typed for the list of a programme they have left says nothing here. */
const headRegistered = (r: RegisteredHead, list: CreditHeadList, programmeId: string) => (isOf(r.creditHead, list) ? (r.creditHead as CreditHead) : null) ?? (takenOutside(r, programmeId) ? headFromOutside(list, r.offering.course.creditHead) : null);

/**
 * The credits of a student's passed courses under each head of their scheme's list, and their internships' under the
 * list's own head for them, as the total counts both. A course is under the head its registration names for this student
 * (the newest one not dropped), else its own; one taken from another programme is under what `headFromOutside` makes of its
 * own. Null where the scheme uses no list.
 */
export async function creditsUnderHeads(schoolId: string, studentMembershipId: string, scheme: { id: string; least: Least }, passed: readonly { courseId: string; tenths: number }[], internshipTenths: number): Promise<UnderHeads | null> {
  const list = listInUse(scheme.least, (await db.course.findMany({ where: { schoolId, schemeId: scheme.id, creditHead: { not: null } }, select: { creditHead: true } })).map((k) => k.creditHead));
  if (!list) return null;
  const { programmeId } = await db.scheme.findUniqueOrThrow({ where: { id: scheme.id }, select: { programmeId: true } });
  const courseIds = passed.map((p) => p.courseId);
  const [courses, registrations] = await Promise.all([
    db.course.findMany({ where: { schoolId, id: { in: courseIds } }, select: { id: true, creditHead: true, scheme: { select: { programmeId: true } } } }),
    db.courseRegistration.findMany({ where: { schoolId, studentMembershipId, status: { not: "DROPPED" }, offering: { courseId: { in: courseIds } } }, orderBy: [{ registeredAt: "asc" }, { id: "asc" }], select: REGISTERED_HEAD }),
  ]);
  const own = new Map(registrations.map((r) => [r.offering.courseId, headRegistered(r, list, programmeId)]));
  const headOf = new Map(courses.map((k) => [k.id, own.get(k.id) ?? (k.scheme.programmeId === programmeId ? k.creditHead : headFromOutside(list, k.creditHead))]));
  const heads = CREDIT_HEAD_LISTS[list] as readonly CreditHead[];
  const earned = new Map<string, number>(internshipTenths ? [[INTERNSHIP_HEAD[list], internshipTenths]] : []);
  let noHeadTenths = 0;
  for (const p of passed) {
    const head = headOf.get(p.courseId) ?? null;
    if (head && listOfCreditHead(head) === list) earned.set(head, (earned.get(head) ?? 0) + p.tenths);
    else noHeadTenths += p.tenths;
  }
  return { list, rows: heads.map((head) => ({ head, earnedTenths: earned.get(head) ?? 0, leastTenths: scheme.least[head] ?? null })), noHeadTenths };
}

/** The heads whose least credits are not reached. */
export const headsShort = (under: UnderHeads | null): HeadShort[] =>
  (under?.rows ?? []).flatMap((r) => (r.leastTenths !== null && r.earnedTenths < r.leastTenths ? [{ head: r.head, earnedTenths: r.earnedTenths, leastTenths: r.leastTenths, noHeadTenths: under!.noHeadTenths }] : []));

/** "Skill courses 6 of 9; Value courses 0 of 6; under no head 3", for a refusal: credits of courses the office gave no head are said too, as giving them one may be all that is missing. */
export function headsShortWords(t: Translate, short: readonly HeadShort[]): string {
  const none = short[0]?.noHeadTenths ?? 0;
  return [...short.map((s) => t("academics.headShort", { head: t(headKey(s.head)), earned: inTenths(s.earnedTenths), least: inTenths(s.leastTenths) })), ...(none ? [t("academics.headNoneShort", { n: inTenths(none) })] : [])].join("; ");
}

/* ------------------------------------------------------ a scheme's table */

export type HeadTableRow = {
  /** Null: the courses with no head of the list. */
  head: CreditHead | null;
  courses: number;
  /** Credits every student takes, and those of the courses a student may choose. */
  coreTenths: number;
  choiceTenths: number;
  leastTenths: number | null;
  /** What the head stands for in the degree: the least credits asked, or the core courses' where they are more. */
  countedTenths: number;
  /** The hours prescribed for its core courses, added; and how many of those courses have none on record. */
  coreHours: number;
  coreWithoutHours: number;
};
export type HeadTable = { schemeId: string; schemeName: string; effectiveYear: number; programme: string; totalCredits: number; list: CreditHeadList; rows: HeadTableRow[]; countedTenths: number };

const SCHEME_READ = {
  id: true, name: true, effectiveYear: true, passingRules: true, programme: { select: { code: true, name: true, regulator: true } },
  courses: { orderBy: [{ semester: "asc" }, { code: "asc" }, { id: "asc" }], select: { id: true, code: true, name: true, semester: true, kind: true, creditsL: true, creditsT: true, creditsP: true, creditsTenths: true, hoursJson: true, creditHead: true } },
} satisfies Prisma.SchemeSelect;
type SchemeRead = NonNullable<Awaited<ReturnType<typeof readScheme>>>;
const readScheme = (schoolId: string, id: string) => db.scheme.findFirst({ where: { id, schoolId }, select: SCHEME_READ });

function tableOf(s: SchemeRead, list: CreditHeadList): HeadTable {
  const rules = readPassingRules(s.passingRules);
  const least = rules.headMinimums?.heads ?? {};
  const rowOf = (head: CreditHead | null): HeadTableRow => {
    const mine = s.courses.filter((k) => (k.creditHead && listOfCreditHead(k.creditHead) === list ? k.creditHead : null) === head);
    const core = mine.filter((k) => k.kind === "CORE");
    const sum = (rows: typeof mine) => rows.reduce((a, k) => a + creditTenthsOf(k), 0);
    const hours = core.map((k) => Object.values(readPrescribedHours(k.hoursJson) ?? {}).reduce((a, h) => a + (h ?? 0), 0));
    const leastTenths = (head && least[head]) ?? null;
    return { head, courses: mine.length, coreTenths: sum(core), choiceTenths: sum(mine) - sum(core), leastTenths, countedTenths: Math.max(sum(core), leastTenths ?? 0), coreHours: hours.reduce((a, h) => a + h, 0), coreWithoutHours: hours.filter((h) => h === 0).length };
  };
  const rows = [...(CREDIT_HEAD_LISTS[list] as readonly CreditHead[]).map(rowOf), ...[rowOf(null)].filter((r) => r.courses > 0)];
  return { schemeId: s.id, schemeName: s.name, effectiveYear: s.effectiveYear, programme: `${s.programme.code} ${s.programme.name}`, totalCredits: rules.totalCredits, list, rows, countedTenths: rows.reduce((a, r) => a + r.countedTenths, 0) };
}

/** The tables of the schemes whose courses were taught in a span of days, for an accreditation report; a scheme with no heads has none. */
export async function headTablesTaught(schoolId: string, programmeIds: readonly string[], span: { from: string; to: string }): Promise<HeadTable[]> {
  const schemes = await db.scheme.findMany({ where: { schoolId, programmeId: { in: [...programmeIds] }, courses: { some: { offerings: { some: { term: { startsOn: { gte: span.from, lte: span.to } } } } } } }, orderBy: [{ programme: { code: "asc" } }, { effectiveYear: "desc" }, { id: "asc" }], select: SCHEME_READ });
  return schemes.flatMap((s) => {
    const list = inUse(s);
    return list ? [tableOf(s, list)] : [];
  });
}

/** One head's share of the degree's credits, in per cent to one decimal; null with nothing counted. */
export const headShare = (table: Pick<HeadTable, "countedTenths">, r: Pick<HeadTableRow, "countedTenths">): number | null => (table.countedTenths ? Math.round((r.countedTenths / table.countedTenths) * 1000) / 10 : null);

/* ----------------------------------------------------- the office's page */

const leastOf = (s: { passingRules: string }): Least => readPassingRules(s.passingRules).headMinimums?.heads ?? {};
const inUse = (s: { passingRules: string; courses: readonly { creditHead: string | null }[] }) => listInUse(leastOf(s), s.courses.map((k) => k.creditHead));
/** What the form shows, in one text: sent back with the save. Over the courses it showed, so that one added meanwhile is in nobody's way. */
const versionOf = (courses: readonly { id: string; creditHead: string | null }[], least: Least): string =>
  createHash("sha256").update(JSON.stringify([[...courses].sort((a, b) => (a.id < b.id ? -1 : 1)).map((k) => [k.id, k.creditHead]), Object.entries(least).sort(([a], [b]) => (a < b ? -1 : 1))])).digest("hex").slice(0, 24);

/** The list a scheme with no heads yet is offered first: the council's for an engineering programme, else the State's, else the national one. */
const listToStart = (regulator: string, region: string | null): CreditHeadList => (regulator === "AICTE" ? "AICTE" : region?.trim().toLowerCase() === "maharashtra" ? "MAHARASHTRA" : "UGC");

/** A scheme's courses with their heads, the least credits and the table made of them. The office and the principal read it. */
export async function creditHeadsView(ctx: ActiveContext, query: { schemeId?: string; list?: string }) {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  const schemes = await db.scheme.findMany({ where: { schoolId: c.schoolId, programme: { archivedAt: null } }, orderBy: [{ programme: { code: "asc" } }, { effectiveYear: "desc" }, { name: "asc" }, { id: "asc" }], select: { id: true, name: true, programme: { select: { code: true } } } });
  const id = query.schemeId ?? schemes[0]?.id;
  const s = id ? await readScheme(c.schoolId, id) : null;
  if (query.schemeId && !s) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const options = schemes.map((x) => ({ id: x.id, name: `${x.programme.code} · ${x.name}` }));
  if (!s) return { schemes: options, scheme: null };
  const { region } = await db.school.findUniqueOrThrow({ where: { id: c.schoolId }, select: { region: true } });
  const used = inUse(s);
  const list = CREDIT_HEAD_LIST_CODES.find((l) => l === query.list) ?? used ?? listToStart(s.programme.regulator, region);
  const least = leastOf(s);
  return {
    schemes: options,
    scheme: { id: s.id, name: s.name, programme: `${s.programme.code} ${s.programme.name}`, byCourses: readPassingRules(s.passingRules).finishBy === "COURSES", used, list, least, version: versionOf(s.courses, least), courses: s.courses.map((k) => ({ id: k.id, code: k.code, name: k.name, semester: k.semester, kind: k.kind, tenths: creditTenthsOf(k), head: k.creditHead && listOfCreditHead(k.creditHead) === list ? k.creditHead : null })), table: tableOf(s, list) },
  };
}

/**
 * The heads of many courses of a scheme, and its least credits, in one save. Neither changes a grade, so both may change
 * after a result is published: a degree not yet issued then goes by the new figures.
 */
export async function saveCourseHeads(ctx: ActiveContext, input: CreditHeadsSave): Promise<{ count: number }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const asked = new Map(input.courses.map((k) => [k.courseId, k.head]));
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // The scheme, then its courses by id, as saveScheme takes them.
    await tx.$queryRaw`SELECT "id" FROM "Scheme" WHERE "id" = ${input.schemeId} AND "schoolId" = ${c.schoolId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "schemeId" = ${input.schemeId} AND "schoolId" = ${c.schoolId} ORDER BY "id" FOR UPDATE`;
    const s = await tx.scheme.findFirst({ where: { id: input.schemeId, schoolId: c.schoolId }, select: { id: true, passingRules: true, courses: { select: { id: true, creditHead: true } } } });
    if (!s) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    const shown = s.courses.filter((k) => asked.has(k.id));
    const before = leastOf(s);
    const least = input.least ?? before;
    const after = s.courses.map((k) => ({ id: k.id, creditHead: asked.has(k.id) ? asked.get(k.id)! : k.creditHead }));
    const stands = versionOf(shown, before);
    // The same save sent twice has nothing to undo; a course taken off meanwhile is a change too.
    const same = stands === versionOf(after.filter((k) => asked.has(k.id)), least);
    if (shown.length !== asked.size || (input.version !== undefined && input.version !== stands && !same)) throw new RuleRefusal("academics.refuseHeadsChanged", 409);
    if (new Set([...Object.keys(least), ...after.flatMap((k) => k.creditHead ?? [])].map(listOfCreditHead)).size > 1) throw new RuleRefusal("academics.refuseHeadLists", 422);
    const was = new Map(s.courses.map((k) => [k.id, k.creditHead]));
    const changed = after.filter((k) => was.get(k.id) !== k.creditHead);
    for (const head of new Set(changed.map((k) => k.creditHead))) await tx.course.updateMany({ where: { schoolId: c.schoolId, id: { in: changed.filter((k) => k.creditHead === head).map((k) => k.id) } }, data: { creditHead: head } });
    if (input.least) {
      const headMinimums = Object.keys(least).length ? passingRulesSchema.shape.headMinimums.parse({ heads: least }) : undefined;
      await tx.scheme.update({ where: { id: s.id }, data: { passingRules: writeJson({ ...readJson<Record<string, unknown>>(s.passingRules, {}), headMinimums }) } });
    }
    return { count: changed.length, same };
  }, { timeout: 15_000 });
  if (!done.same) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.course.heads", targetType: "Scheme", targetId: input.schemeId, meta: { courses: done.count, ...(input.least ? { least: Object.fromEntries(Object.entries(input.least).map(([h, n]) => [h, n / 10])) } : {}) } });
  return { count: done.count };
}

/* ------------------------------------- a student's courses from outside */

const seatOf = (schoolId: string, studentMembershipId: string) =>
  db.studentProgramme.findFirst({ where: { schoolId, studentMembershipId }, select: { programmeId: true, scheme: { select: { passingRules: true, courses: { where: { creditHead: { not: null } }, select: { creditHead: true } } } } } });

/** The courses a student takes or took from other programmes, those of a programme they were moved from among them, and any whose head was typed for them before they were moved back to its programme, each with the head it counts under for them, for the office to put right; none where their scheme counts by no heads. */
export async function outsideCourses(ctx: ActiveContext, studentMembershipId: string) {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  const seat = await seatOf(c.schoolId, studentMembershipId);
  const list = seat && inUse(seat.scheme);
  if (!list) return null;
  const rows = await db.courseRegistration.findMany({ where: { schoolId: c.schoolId, studentMembershipId, status: { not: "DROPPED" }, OR: [{ offering: { course: { scheme: { programmeId: { not: seat.programmeId } } } } }, { creditHead: { in: [...CREDIT_HEAD_LISTS[list]] } }] }, orderBy: [{ term: { startsOn: "desc" } }, { offering: { course: { code: "asc" } } }, { id: "asc" }], select: { id: true, ...REGISTERED_HEAD, term: { select: { name: true } }, offering: { select: { courseId: true, course: { select: { code: true, name: true, creditHead: true, scheme: { select: { programmeId: true, programme: { select: { name: true } } } } } } } } } });
  return { heads: CREDIT_HEAD_LISTS[list] as readonly CreditHead[], rows: rows.map((r) => ({ registrationId: r.id, code: r.offering.course.code, name: r.offering.course.name, programme: r.offering.course.scheme.programme.name, termName: r.term.name, head: headRegistered(r, list, seat.programmeId)!, typed: r.creditHead !== null })) };
}

/** The head one student's course of another programme counts under, the office's to say; null goes back to what the lists give. Like the heads of a scheme it may change after a result is out. */
export async function setRegistrationHead(ctx: ActiveContext, input: { registrationId: string; head: CreditHead | null }): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const row = await db.courseRegistration.findFirst({ where: { id: input.registrationId, schoolId: c.schoolId, status: { not: "DROPPED" } }, select: { id: true, studentMembershipId: true, ...REGISTERED_HEAD } });
  const seat = row && (await seatOf(c.schoolId, row.studentMembershipId));
  if (!row || !seat || !(takenOutside(row, seat.programmeId) || row.creditHead)) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (input.head && listOfCreditHead(input.head) !== inUse(seat.scheme)) throw new RuleRefusal("academics.refuseHeadNotInList", 422, undefined, "head");
  const { count } = await db.courseRegistration.updateMany({ where: { id: row.id, ...(input.head ? { OR: [{ creditHead: null }, { creditHead: { not: input.head } }] } : { creditHead: { not: null } }) }, data: { creditHead: input.head } });
  if (count) await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.registration.head", targetType: "Membership", targetId: row.studentMembershipId, meta: { courseId: row.offering.courseId, head: input.head } });
  return { changed: count > 0 };
}
