import "server-only";
import { PUBLIC_PAPER_HEADINGS, PUBLIC_PAPERS_ASKED, type PublicPaperCorrect, type PublicPaperHeading, type PublicPaperPutUp, type PublicShelfDesk, type ShelfPaper } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { AccessError } from "./access-error";
import { caseFileFor } from "./cases/access";
import { RuleRefusal } from "./rule-refusal";
import { collegeDesk } from "./college-office";
import { collegeZone } from "./on-the-rolls";
import { todayKey } from "./dates";
import { takeOwnUpload } from "./fresh-file";
import { forSchool } from "./tenant-context";
import type { Role } from "./constants";
import type { ActiveContext } from "./session";

/**
 * THE COLLEGE'S PUBLIC PAPERS (29 December 2026): the self-study report, the yearly reports, minutes, certificates and the
 * rest, put up by the office or the principal as PDFs that anybody may open. It hangs on no module, as the approvals register,
 * so that a college whose website is kept elsewhere has addresses to give there; a school is answered as not found.
 *
 * A paper's id is its address and its file is never replaced: a paper with a mistake is taken down and a new one put up.
 * Row security lets EVERY session read every college's papers that are up, so each query here names the college.
 */
const KEEPERS: readonly Role[] = ["ADMIN", "PRINCIPAL"];

const academicYear = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 6 ? 1 : 0);
const origin = () => (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
/** `of` names the college's shelf, so that an address opened after its paper was taken down can lead to the others; the paper is found by its id alone. */
export const paperPath = (id: string, of: string) => `/api/v1/public/papers/${id}?of=${encodeURIComponent(of)}`;
export const shelfPath = (slug: string) => `/public/papers/${slug}`;

type Row = { id: string; heading: string; year: number; title: string; publishedAt: Date; takenDownAt: Date | null; updatedAt: Date };
const SELECT = { id: true, heading: true, year: true, title: true, publishedAt: true, takenDownAt: true, updatedAt: true } as const;
const place = (heading: string) => PUBLIC_PAPER_HEADINGS.indexOf(heading as PublicPaperHeading);
/** By heading, the newest year first, then by title; the id last, so that two readings never differ. */
const inOrder = (a: Row, b: Row) => place(a.heading) - place(b.heading) || b.year - a.year || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
const viewOf = (r: Row, of: string): ShelfPaper => ({ id: r.id, heading: r.heading as PublicPaperHeading, year: r.year, title: r.title, address: `${origin()}${paperPath(r.id, of)}`, publishedAt: r.publishedAt.toISOString(), takenDownAt: r.takenDownAt?.toISOString() ?? null, updatedAt: r.updatedAt.toISOString() });

/** What is asked for and has no paper up. Only that a paper stands there is read, never what it says. */
export function stillEmpty(up: readonly { heading: string; year: number }[], graded: boolean, thisYear: number): PublicShelfDesk["empty"] {
  return PUBLIC_PAPERS_ASKED.flatMap(({ by, heading, years, afterVisit }): PublicShelfDesk["empty"] => {
    if (afterVisit && !graded) return [];
    const here = up.filter((p) => p.heading === heading);
    if (!years) return here.length ? [] : [{ by, heading, years: null }];
    // The years that have ended: this year's data is not sent yet.
    const missing = Array.from({ length: years }, (_, i) => thisYear - 1 - i).filter((y) => !here.some((p) => p.year === y));
    return missing.length ? [{ by, heading, years: missing }] : [];
  });
}

export async function shelfDesk(ctx: ActiveContext): Promise<PublicShelfDesk> {
  const { schoolId } = await collegeDesk(ctx, KEEPERS);
  const [rows, school, visits] = await Promise.all([
    db.publicPaper.findMany({ where: { schoolId }, select: SELECT }),
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { slug: true, timezone: true, naacGrade: true } }),
    db.accreditationRecord.count({ where: { schoolId, body: "NAAC" } }),
  ]);
  const thisYear = academicYear(todayKey(school.timezone));
  const graded = Boolean(school.naacGrade) || visits > 0;
  return { address: `${origin()}${shelfPath(school.slug)}`, papers: rows.sort(inOrder).map((r) => viewOf(r, school.slug)), empty: stillEmpty(rows.filter((r) => !r.takenDownAt), graded, thisYear), graded, thisYear };
}

/** One change of a college's shelf at a time, so that two presses are read one after the other. */
const lockShelf = (tx: typeof db, schoolId: string) => tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`public-papers:${schoolId}`}))`;

async function assertYear(schoolId: string, year: number): Promise<void> {
  if (year > academicYear(todayKey(await collegeZone(schoolId)))) throw new RuleRefusal("publicPapers.refuseYear", 422, undefined, "year");
}

/** Another paper that is up under the same heading, year and title: a reader could not tell the two apart. */
const twin = (tx: typeof db, schoolId: string, p: { heading: string; year: number; title: string }, but?: string) =>
  tx.publicPaper.findFirst({ where: { schoolId, heading: p.heading, year: p.year, title: { equals: p.title, mode: "insensitive" }, takenDownAt: null, ...(but ? { id: { not: but } } : {}) }, select: { id: true, fileId: true, byUserId: true, createdAt: true } });

const TWICE_WITHIN_MS = 5 * 60_000;

/** Puts a PDF the caller has just uploaded up for anybody. The answer names the file the paper holds: another than the one sent, where the same press had already put it up. */
export async function putUpPaper(ctx: ActiveContext, input: PublicPaperPutUp): Promise<{ fileId: string }> {
  const desk = await collegeDesk(ctx, KEEPERS);
  // The store names a file by what its bytes are, never by what the sender said.
  if (!input.fileId.endsWith(".pdf")) throw new RuleRefusal("publicPapers.refuseNotPdf", 422, undefined, "fileId");
  await assertYear(desk.schoolId, input.year);
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await lockShelf(tx, desk.schoolId);
    if (await tx.publicPaper.findFirst({ where: { schoolId: desk.schoolId, fileId: input.fileId, byUserId: desk.userId }, select: { id: true } })) return { fileId: input.fileId };
    const other = await twin(tx, desk.schoolId, input);
    if (other) {
      const sent = await tx.uploadTicket.findMany({ where: { userId: desk.userId, fileId: { in: [other.fileId, input.fileId] } }, select: { size: true } });
      if (other.byUserId === desk.userId && Date.now() - other.createdAt.getTime() < TWICE_WITHIN_MS && sent.length === 2 && sent[0]!.size === sent[1]!.size) return { fileId: other.fileId };
      throw new RuleRefusal("publicPapers.refuseTwin", 409, undefined, "title");
    }
    const fileId = await takeOwnUpload(desk, input.fileId, null, tx);
    const { slug } = await tx.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { slug: true } });
    const now = new Date();
    const row = await tx.publicPaper.create({ data: { schoolId: desk.schoolId, schoolSlug: slug, heading: input.heading, year: input.year, title: input.title, fileId, byUserId: desk.userId, publishedAt: now, createdAt: now }, select: { id: true } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "publicPaper.putUp", targetType: "PublicPaper", targetId: row.id, meta: { heading: input.heading, year: input.year } }, tx);
    return { fileId };
  });
}

/** The paper as it stands under the shelf's lock, or 404: another college's is no paper here, though row security shows it. */
async function held(tx: typeof db, schoolId: string, id: string): Promise<Row> {
  await lockShelf(tx, schoolId);
  const row = await tx.publicPaper.findFirst({ where: { id, schoolId }, select: SELECT });
  if (!row) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  return row;
}

/** The heading, the year or the title put right; the address and the file stay. */
export async function correctPaper(ctx: ActiveContext, id: string, input: PublicPaperCorrect): Promise<void> {
  const desk = await collegeDesk(ctx, KEEPERS);
  await assertYear(desk.schoolId, input.year);
  const to = { heading: input.heading, year: input.year, title: input.title };
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const was = await held(tx, desk.schoolId, id);
    if (was.heading === to.heading && was.year === to.year && was.title === to.title) return;
    if (was.updatedAt.toISOString() !== input.seen) throw new RuleRefusal("publicPapers.refuseChanged", 409);
    if (!was.takenDownAt && (await twin(tx, desk.schoolId, to, id))) throw new RuleRefusal("publicPapers.refuseTwin", 409, undefined, "title");
    await tx.publicPaper.update({ where: { id }, data: to });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "publicPaper.correct", targetType: "PublicPaper", targetId: id, meta: { heading: to.heading, year: to.year } }, tx);
  });
}

/** Taken down, a paper answers as not found to everybody outside from the next request; the row and its file stay, and it can be put up again at the same address. */
export async function standPaper(ctx: ActiveContext, id: string, up: boolean): Promise<void> {
  const desk = await collegeDesk(ctx, KEEPERS);
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const was = await held(tx, desk.schoolId, id);
    if ((was.takenDownAt === null) === up) return;
    if (up && (await twin(tx, desk.schoolId, was, id))) throw new RuleRefusal("publicPapers.refuseTwin", 409);
    await tx.publicPaper.update({ where: { id }, data: up ? { takenDownAt: null, takenDownByUserId: null } : { takenDownAt: new Date(), takenDownByUserId: desk.userId } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: up ? "publicPaper.putBack" : "publicPaper.takeDown", targetType: "PublicPaper", targetId: id, meta: { heading: was.heading, year: was.year } }, tx);
  });
}

/* -------------------------------------------------------------------------- */
/* Signed out                                                                   */
/* -------------------------------------------------------------------------- */

const college = (schoolId: string) => forSchool(schoolId, () => db.school.findUnique({ where: { id: schoolId }, select: { name: true, removedAt: true } }));

/** The papers of one college that are up, with its name; null where there are none or the college is no longer here. The college's own people read the same as anybody. */
export async function publicShelf(slug: string): Promise<{ college: string; papers: { id: string; heading: PublicPaperHeading; year: number; title: string }[] } | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const rows = await db.publicPaper.findMany({ where: { schoolSlug: slug, takenDownAt: null }, select: { ...SELECT, schoolId: true } });
  const school = rows[0] ? await college(rows[0].schoolId) : null;
  if (!school || school.removedAt) return null;
  return { college: school.name, papers: rows.sort(inOrder).map((r) => ({ id: r.id, heading: r.heading as PublicPaperHeading, year: r.year, title: r.title })) };
}

/** The file of a paper that is up now, for its own door. Asked each time, so that a paper taken down closes at once; and no paper of a case goes out by it, whatever a row says. */
export async function publicPaperFile(id: string): Promise<{ fileId: string; name: string } | null> {
  const row = await db.publicPaper.findFirst({ where: { id, takenDownAt: null }, select: { schoolId: true, fileId: true, heading: true, year: true } });
  const school = row && (await college(row.schoolId));
  if (!row || !school || school.removedAt) return null;
  if ((await forSchool(row.schoolId, () => caseFileFor(row.fileId, null))) !== "NOT_A_CASE_FILE") return null;
  return { fileId: row.fileId, name: `${row.heading.toLowerCase().replaceAll("_", "-")}-${row.year}-${String((row.year + 1) % 100).padStart(2, "0")}.pdf` };
}
