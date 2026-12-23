import "server-only";
import type { Conduct, ConductSigners } from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import { audit } from "./audit";
import { nameOf } from "./college-office";
import { todayKey } from "./dates";
import { db } from "./db";
import { takeOwnUpload } from "./fresh-file";
import type { TranslationKey } from "./i18n/dictionary";
import { assertCollege } from "./modules";
import { RuleRefusal } from "./rule-refusal";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";
import { AccessError } from "./tenancy";

/**
 * THE COLLEGE'S CODE OF CONDUCT (24 Dec 2026), in versions, in words or as a file, and who has signed which. The one
 * writer of its two tables. A version is in force from its first day until the next one's, and is never changed: what a
 * student signed must stay what they signed. From the first day of a new one every student is asked again. A student signs
 * for themselves in the app, or the office marks a class as having signed on paper, and the mark names who made it.
 */
type Tx = typeof db;
type Person = { schoolId: string; userId: string; membershipId: string; role: string };
export const VERSIONS_SHOWN = 20;
export const SIGNERS_SHOWN = 500;
const refuse = (key: TranslationKey, field?: string, status: 409 | 422 = 422) => new RuleRefusal(key, status, undefined, field);

/** Everybody of the college but a guardian, and the operator, who is of no college. */
async function personHere(ctx: ActiveContext, ...roles: string[]): Promise<Person> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || ctx.role === "PARENT" || ctx.user.isSuperuser) throw new AccessError("access.wrongRoleForThisAction");
  await assertCollege(ctx.schoolId);
  if (roles.length > 0 && !roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  return { schoolId: ctx.schoolId, userId: ctx.user.id, membershipId: ctx.membershipId, role: ctx.role };
}

const VERSION = { id: true, version: true, firstDay: true, text: true, fileId: true } satisfies Prisma.ConductCodeSelect;
/** The one in force: the last whose first day has come; of two with one first day, the later written. */
const inForce = (client: Pick<Tx, "conductCode">, schoolId: string, today: string) => client.conductCode.findFirst({ where: { schoolId, firstDay: { lte: today } }, orderBy: { version: "desc" }, select: VERSION });
/** Students of the college now: the ones a version is asked of. */
const studying = (schoolId: string) => ({ schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null }) satisfies Prisma.MembershipWhereInput;

/** The code as this reader has it: the version in force, the ones to come and, for the office and the principal, the earlier ones and how many signed each. */
export async function conductFor(ctx: ActiveContext, now: Date = new Date()): Promise<Conduct> {
  const person = await personHere(ctx);
  const today = todayKey(await schoolZone(person.schoolId), now);
  const office = person.role === "ADMIN" || person.role === "PRINCIPAL";
  const current = await inForce(db, person.schoolId, today);
  const [rows, mine] = await Promise.all([
    db.conductCode.findMany({ where: { schoolId: person.schoolId, ...(office ? {} : { firstDay: { gt: today } }) }, orderBy: { version: "desc" }, take: VERSIONS_SHOWN + 1, select: { ...VERSION, _count: { select: { declarations: true } } } }),
    current && person.role === "STUDENT" ? db.conductDeclaration.findUnique({ where: { codeId_studentMembershipId: { codeId: current.id, studentMembershipId: person.membershipId } }, select: { signedOn: true, how: true } }) : null,
  ]);
  return {
    current,
    versions: rows.slice(0, VERSIONS_SHOWN).map(({ _count, ...v }) => ({ ...v, ...(office ? { signed: _count.declarations } : {}) })),
    mine,
    mustSign: person.role === "STUDENT" && current !== null && mine === null,
    canWrite: person.role === "ADMIN",
    ...(office ? { waiting: current ? await db.membership.count({ where: { ...studying(person.schoolId), conductDeclarations: { none: { codeId: current.id } } } }) : 0, versionsMore: rows.length > VERSIONS_SHOWN } : {}),
  };
}

/** Whether this student is asked to sign today; for their home page, which shows a line and no text. */
export async function mustSignConduct(schoolId: string, studentMembershipId: string, today: string): Promise<boolean> {
  const current = await inForce(db, schoolId, today);
  return current !== null && (await db.conductDeclaration.count({ where: { codeId: current.id, studentMembershipId } })) === 0;
}

/** A new version by the office. It takes the next number, and may not begin before the one it follows. The same version sent twice is one. */
export async function writeVersion(ctx: ActiveContext, input: { firstDay: string; text: string; fileId: string | null }): Promise<{ id: string }> {
  const person = await personHere(ctx, "ADMIN");
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`conduct-code:${person.schoolId}`}))`;
    const last = await tx.conductCode.findFirst({ where: { schoolId: person.schoolId }, orderBy: { version: "desc" }, select: { ...VERSION, createdByUserId: true } });
    if (last && last.createdByUserId === person.userId && last.firstDay === input.firstDay && last.text === input.text && last.fileId === input.fileId) return { id: last.id };
    if (last && input.firstDay < last.firstDay) throw refuse("conduct.refuseBeforeLast", "firstDay", 409);
    // A paper of the college's own and no case's: files.ts opens it to the whole college by this row.
    const fileId = input.fileId && (await takeOwnUpload(person, input.fileId, null, tx));
    const version = (last?.version ?? 0) + 1;
    const made = await tx.conductCode.create({ data: { schoolId: person.schoolId, version, firstDay: input.firstDay, text: input.text, fileId, createdByUserId: person.userId }, select: { id: true } });
    await audit({ schoolId: person.schoolId, actorUserId: person.userId, action: "conduct.version", targetType: "ConductCode", targetId: made.id, meta: { version, firstDay: input.firstDay } }, tx);
    return made;
  });
}

/** The student signs the version in force, for themselves. Signed again, in the app or after a mark on paper, the first signature stands. */
export async function signConduct(ctx: ActiveContext, codeId: string, now: Date = new Date()): Promise<void> {
  const person = await personHere(ctx, "STUDENT");
  const today = todayKey(await schoolZone(person.schoolId), now);
  const code = await db.conductCode.findFirst({ where: { id: codeId, schoolId: person.schoolId }, select: { id: true } });
  if (!code) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  // A page left open over the first day of a new version shows the old words.
  if ((await inForce(db, person.schoolId, today))?.id !== code.id) throw refuse("conduct.refuseNotCurrent", undefined, 409);
  await db.conductDeclaration.createMany({ data: [{ schoolId: person.schoolId, codeId: code.id, studentMembershipId: person.membershipId, signedOn: today, how: "APP", byUserId: person.userId }], skipDuplicates: true });
}

/** A class of the college, for the office to mark at once. */
export async function conductClasses(ctx: ActiveContext): Promise<{ id: string; name: string }[]> {
  const person = await personHere(ctx, "ADMIN", "PRINCIPAL");
  return db.class.findMany({ where: { schoolId: person.schoolId, archivedAt: null }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true } });
}

/** Who of a class has signed a version and who has not; without a class, the students who are in none. Where not all of them fit, those who have not signed come first, as they are the ones to mark. */
export async function conductSigners(ctx: ActiveContext, codeId: string, classId: string | null): Promise<ConductSigners> {
  const person = await personHere(ctx, "ADMIN", "PRINCIPAL");
  const [code, klass] = await Promise.all([
    db.conductCode.findFirst({ where: { id: codeId, schoolId: person.schoolId }, select: { id: true } }),
    classId ? db.class.findFirst({ where: { id: classId, schoolId: person.schoolId }, select: { id: true } }) : null,
  ]);
  if (!code || (classId && !klass)) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const read = (conductDeclarations: Prisma.ConductDeclarationListRelationFilter, take: number, but: string[] = []) =>
    db.membership.findMany({
      where: { ...studying(person.schoolId), id: { notIn: but }, enrollments: classId ? { some: { classId, status: "ACTIVE" } } : { none: { status: "ACTIVE", class: { archivedAt: null } } }, conductDeclarations },
      orderBy: [{ user: { name: "asc" } }, { id: "asc" }], take,
      select: { id: true, studentCode: true, user: { select: { name: true, preferredName: true } }, conductDeclarations: { where: { codeId }, select: { signedOn: true, how: true, byUserId: true } } },
    });
  const unsigned = await read({ none: { codeId } }, SIGNERS_SHOWN + 1);
  const rows = [...unsigned, ...(await read({ some: { codeId } }, SIGNERS_SHOWN + 1 - unsigned.length, unsigned.map((r) => r.id)))];
  const markers = [...new Set(rows.flatMap((r) => r.conductDeclarations.filter((d) => d.how === "PAPER").map((d) => d.byUserId)))];
  const names = new Map((await db.user.findMany({ where: { id: { in: markers } }, select: { id: true, name: true, preferredName: true } })).map((u) => [u.id, nameOf(u)]));
  return {
    codeId, classId,
    items: rows.slice(0, SIGNERS_SHOWN).map((r) => {
      const d = r.conductDeclarations[0];
      return { studentMembershipId: r.id, name: nameOf(r.user), studentCode: r.studentCode, signedOn: d?.signedOn ?? null, how: d?.how ?? null, markedBy: d?.how === "PAPER" ? (names.get(d.byUserId) ?? null) : null };
    }),
    more: rows.length > SIGNERS_SHOWN,
  };
}

/** The office marks students as having signed on paper. One who has signed keeps their own signature; if one of them is no student here, nobody is marked. */
export async function markPaper(ctx: ActiveContext, input: { codeId: string; studentMembershipIds: string[]; signedOn: string }, now: Date = new Date()): Promise<{ marked: number }> {
  const person = await personHere(ctx, "ADMIN");
  const today = todayKey(await schoolZone(person.schoolId), now);
  const ids = [...new Set(input.studentMembershipIds)];
  const code = await db.conductCode.findFirst({ where: { id: input.codeId, schoolId: person.schoolId }, select: { id: true, version: true, firstDay: true } });
  if (!code) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (input.signedOn > today) throw refuse("conduct.refuseAhead", "signedOn");
  if (code.firstDay > today) throw refuse("conduct.refuseNotBegun", "codeId", 409);
  if ((await db.membership.count({ where: { ...studying(person.schoolId), id: { in: ids } } })) !== ids.length) throw refuse("conduct.refuseStudents", "studentMembershipIds");
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    const { count } = await tx.conductDeclaration.createMany({ data: ids.map((studentMembershipId) => ({ schoolId: person.schoolId, codeId: code.id, studentMembershipId, signedOn: input.signedOn, how: "PAPER", byUserId: person.userId })), skipDuplicates: true });
    if (count > 0) await audit({ schoolId: person.schoolId, actorUserId: person.userId, action: "conduct.paper", targetType: "ConductCode", targetId: code.id, meta: { version: code.version, count } }, tx);
    return { marked: count };
  });
}
