import "server-only";
import { COUNTED_POST_KINDS, FACULTY_QUALIFICATIONS, type TeacherHistory } from "@edulink/contracts";
import type { db } from "./db";
import { joiningDay } from "./joining-day";

/**
 * WHAT A TEACHER'S CONFIRMED DEGREES AND POSTS PUT ON THE FACULTY RECORD (24 December 2026). Every return reads the
 * record's own columns: the highest degree and its subject, the rank, and the teaching years before joining. This file is
 * their one writer from the rows (teacher-history.ts, the two records' forms) and what the data audit works out again.
 */

type Tx = Pick<typeof db, "facultyRecord" | "staffRecord" | "teacherDegree" | "teacherPost" | "$queryRaw">;
type Answered = { confirmedAt: Date | null; returnedReason: string | null };
export type DegreeRow = Answered & { id: string; level: string; subject: string; year: number };
export type PostRow = Answered & { id: string; kind: string; post: string; fromKey: string; toKey: string | null };
export type FromRows = TeacherHistory["record"];
export type Typed = { highestQualification: string; designation: string };
type Settled = Typed & { degreeSubject: string | null; experienceBeforeYears: number };

/** Neither confirmed nor sent back: the office still has to look at it. */
export const waits = (r: Answered): boolean => r.confirmedAt === null && r.returnedReason === null;
const rankOf = (level: string) => (FACULTY_QUALIFICATIONS as readonly string[]).indexOf(level);

/** Whether the record says less than before: a lower degree or fewer teaching years, as when the higher degree has not been entered yet. */
export const saysLess = (was: Settled, now: Settled): boolean => rankOf(now.highestQualification) > rankOf(was.highestQualification) || now.experienceBeforeYears < was.experienceBeforeYears;

const DAY = 86_400_000;
const at = (key: string) => Date.parse(`${key}T00:00:00Z`);
/** Years in these posts before the joining day, to two places, a day held in two posts at once counted once. */
export function yearsBefore(posts: readonly Pick<PostRow, "fromKey" | "toKey">[], joinedOn: string): number {
  const end = at(joinedOn);
  let days = 0;
  let counted = -Infinity;
  for (const [from, to] of posts.map((p) => [at(p.fromKey), Math.min(p.toKey ? at(p.toKey) + DAY : end, end)] as const).sort((a, b) => a[0] - b[0])) {
    const start = Math.max(from, counted);
    if (to > start) days += (to - start) / DAY;
    counted = Math.max(counted, to);
  }
  return Math.round((days / 365.25) * 100) / 100;
}

/**
 * The parts of the record the rows answer; a part left out stays as it is typed. While the office still has to look at
 * the very degree or rank the record names, or at any post whose years count, a lower one it has confirmed first does not
 * take its place: a return made in between would print a doctor as a master.
 */
export function recordFrom(degrees: readonly DegreeRow[], posts: readonly PostRow[], joinedOn: string | null, typed: Typed): FromRows {
  const out: FromRows = {};
  const top = degrees.filter((d) => d.confirmedAt).sort((a, b) => rankOf(a.level) - rankOf(b.level) || b.year - a.year || a.id.localeCompare(b.id))[0];
  if (top && !degrees.some((d) => waits(d) && d.level === typed.highestQualification && rankOf(d.level) < rankOf(top.level))) {
    out.highestQualification = top.level as FromRows["highestQualification"];
    if (top.subject) out.degreeSubject = top.subject;
  }
  // A principal is often a professor as well: the headship is the rank a return asks for.
  const held = posts.filter((p) => p.kind === "HERE" && p.toKey === null);
  const rank = held.filter((p) => p.confirmedAt).sort((a, b) => Number(b.post === "PRINCIPAL") - Number(a.post === "PRINCIPAL") || b.fromKey.localeCompare(a.fromKey) || a.id.localeCompare(b.id))[0];
  if (rank && !(rank.post !== typed.designation && held.some((p) => waits(p) && p.post === typed.designation))) out.designation = rank.post as FromRows["designation"];
  const counted = posts.filter((p) => (COUNTED_POST_KINDS as readonly string[]).includes(p.kind) && !(p.returnedReason && !p.confirmedAt));
  if (joinedOn && counted.length && counted.every((p) => p.confirmedAt)) out.experienceBeforeYears = yearsBefore(counted, joinedOn);
  return out;
}

const DEGREE = { id: true, level: true, subject: true, year: true, confirmedAt: true, returnedReason: true } as const;
const POST = { id: true, kind: true, post: true, fromKey: true, toKey: true, confirmedAt: true, returnedReason: true } as const;

/** Whoever changes a teacher's rows, or the record they stand on, takes this first, the joining day's own lock after it: the other way round, a joining day being saved and an entry being confirmed wait for each other. */
export async function lockTeacher(tx: Pick<Tx, "$queryRaw">, schoolId: string, membershipId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${membershipId} AND "schoolId" = ${schoolId} FOR UPDATE`;
}

/** What the rows say for a record that says `typed`, with the joining day as it stands in this transaction. */
export async function readFromRows(tx: Tx, membershipId: string, typed: Typed, joinedOn: string | null): Promise<FromRows> {
  const [degrees, posts] = await Promise.all([tx.teacherDegree.findMany({ where: { membershipId }, select: DEGREE }), tx.teacherPost.findMany({ where: { membershipId }, select: POST })]);
  return recordFrom(degrees, posts, joinedOn, typed);
}

/** Puts the record right after a row or the joining day has changed, under the teacher's lock. What it said and what it says now, or null where it stays; without a record the rows wait for it. */
export async function settleRecord(tx: Tx, membershipId: string): Promise<{ was: Settled; now: Settled } | null> {
  const [record, staff] = await Promise.all([
    tx.facultyRecord.findUnique({ where: { membershipId }, select: { highestQualification: true, degreeSubject: true, designation: true, experienceBeforeYears: true, joinedOn: true } }),
    tx.staffRecord.findUnique({ where: { membershipId }, select: { joinedOn: true } }),
  ]);
  if (!record) return null;
  const said = await readFromRows(tx, membershipId, record, joiningDay(record.joinedOn, staff?.joinedOn));
  // Another degree whose entry names no subject: the subject on the record was of the degree before.
  const now: Partial<Settled> = said.highestQualification && said.highestQualification !== record.highestQualification && !said.degreeSubject ? { ...said, degreeSubject: null } : said;
  const changed = Object.entries(now).filter(([k, v]) => record[k as keyof typeof now] !== v);
  if (!changed.length) return null;
  await tx.facultyRecord.update({ where: { membershipId }, data: Object.fromEntries(changed) });
  return { was: record, now: { ...record, ...now } };
}
