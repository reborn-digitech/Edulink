import "server-only";
import { NAAC_EARLIER_POINTS_MAX, NAAC_GRADES, NAAC_NOTICE, NAAC_POINTS_FROM, NAAC_POINTS_MAX, naacExtended, type AccreditationBody, type AccreditationHistory, type AccreditationSave, type AccreditationView } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { iqacActor, type Desk } from "./iqac";
import { schoolZone } from "./school-zone";
import { todayKey } from "./dates";
import { takeOwnUpload } from "./fresh-file";
import { deleteStoredFile } from "./storage";
import { translator } from "./i18n/dictionary";
import type { Role } from "./constants";
import type { ActiveContext } from "./session";

/**
 * THE ACCREDITATIONS A COLLEGE HAS HAD (24 December 2026): NAAC's cycles with their points and days, and those of other
 * bodies, as the certificates print them. Kept by the quality coordinator and the office, read by the principal too. The
 * grade in force stays in the college profile and an NBA award in the approvals register: neither is written from here,
 * and a day NAAC's notice extended is never typed over the one that is printed.
 */
const READERS: readonly Role[] = ["IQAC", "ADMIN", "PRINCIPAL"];
const WRITERS: readonly Role[] = ["IQAC", "ADMIN"];

type Row = { id: string; body: string; title: string; cycleNumber: number; reassessment: boolean; grade: string | null; cgpa: number | null; fromOn: string | null; toOn: string | null; fileId: string | null; updatedAt: Date };
const SELECT = { id: true, body: true, title: true, cycleNumber: true, reassessment: true, grade: true, cgpa: true, fromOn: true, toOn: true, fileId: true, updatedAt: true } as const;

/** NAAC first, then the others by name, each body's latest cycle first. `standing` reads NAAC's extension only into its newest day: an earlier cycle was followed by another. */
export async function accreditationsOf(schoolId: string, today: string): Promise<AccreditationView[]> {
  const rows: Row[] = await db.accreditationRecord.findMany({ where: { schoolId }, orderBy: [{ body: "asc" }, { title: "asc" }, { cycleNumber: "desc" }, { reassessment: "desc" }], select: SELECT });
  const newest = rows.filter((r) => r.body === "NAAC" && r.toOn).map((r) => r.toOn!).sort().at(-1);
  const standing = (r: Row): AccreditationView["standing"] => (!r.toOn ? null : r.toOn >= today ? "RUNNING" : r.body === "NAAC" && r.toOn === newest && naacExtended(r.toOn, today) ? "EXTENDED" : "ENDED");
  return rows.map(({ cgpa, body, updatedAt, ...r }) => ({ ...r, body: body as AccreditationBody, points: cgpa, standing: standing({ ...r, body, cgpa, updatedAt }), updatedAt: updatedAt.toISOString() }));
}

export async function accreditationHistory(ctx: ActiveContext): Promise<AccreditationHistory> {
  const desk = await iqacActor(ctx, READERS);
  const today = todayKey(await schoolZone(desk.schoolId));
  const [items, school] = await Promise.all([accreditationsOf(desk.schoolId, today), db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { naacGrade: true, naacValidUntil: true } })]);
  const validUntil = school.naacValidUntil?.toISOString().slice(0, 10) ?? null;
  return {
    items,
    current: school.naacGrade ? { grade: school.naacGrade, validUntil, extended: validUntil !== null && naacExtended(validUntil, today) } : null,
    notice: { ...NAAC_NOTICE },
    canWrite: WRITERS.includes(desk.role),
  };
}

/** What the certificate prints, held to what it can say. NAAC's lowest grade, D, is no accreditation and has no days. One that runs from before NAAC's points out of four has the grade and the score of its time. */
function checked(input: AccreditationSave, today: string) {
  const naac = input.body === "NAAC";
  const title = naac ? "" : input.title;
  if (!naac && title.length < 2) throw new RuleRefusal("accreditationHistory.refuseBody", 422, undefined, "title");
  const earlier = naac && input.fromOn !== null && input.fromOn < NAAC_POINTS_FROM;
  if (naac && (earlier ? !input.grade : !(NAAC_GRADES as readonly string[]).includes(input.grade ?? ""))) throw new RuleRefusal("accreditationHistory.refuseGrade", 422, { grades: NAAC_GRADES.join(", ") }, "grade");
  if (naac && (input.points ?? 0) > (earlier ? NAAC_EARLIER_POINTS_MAX : NAAC_POINTS_MAX)) throw new RuleRefusal("accreditationHistory.refusePoints", 422, { max: NAAC_POINTS_MAX, before: NAAC_EARLIER_POINTS_MAX }, "points");
  if (naac && input.grade !== "D" && (!input.fromOn || !input.toOn)) throw new RuleRefusal("accreditationHistory.refuseDay", 422, undefined, input.fromOn ? "toOn" : "fromOn");
  if (input.fromOn && input.toOn && input.toOn < input.fromOn) throw new RuleRefusal("accreditationHistory.refuseOrder", 422, undefined, "toOn");
  if (input.fromOn && input.fromOn > today) throw new RuleRefusal("accreditationHistory.refuseFuture", 422, undefined, "fromOn");
  return { body: input.body, title, cycleNumber: input.cycleNumber, reassessment: input.reassessment, grade: input.grade || null, cgpa: input.points, fromOn: input.fromOn, toOn: input.toOn };
}

const keep = (desk: Desk, fileId: string, tx: typeof db) => takeOwnUpload(desk, fileId, { purpose: "APPROVAL", title: translator("en", "COLLEGE")("accreditationHistory.fieldFile") }, tx);
/** A body's cycle is kept once, whoever presses twice: the table refuses the second. */
const once = async <T>(work: Promise<T>): Promise<T> =>
  work.catch((error: unknown) => {
    if (typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002") throw new RuleRefusal("accreditationHistory.refuseTwice", 409, undefined, "cycleNumber");
    throw error;
  });

export async function addAccreditation(ctx: ActiveContext, input: AccreditationSave): Promise<AccreditationHistory> {
  const desk = await iqacActor(ctx, WRITERS);
  const data = checked(input, todayKey(await schoolZone(desk.schoolId)));
  await once(
    db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      const row = await tx.accreditationRecord.create({ data: { ...data, schoolId: desk.schoolId, fileId: input.fileId ? await keep(desk, input.fileId, tx) : null, createdByUserId: desk.userId }, select: { id: true } });
      await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.history.add", targetType: "AccreditationRecord", targetId: row.id, meta: data }, tx);
    }),
  );
  return accreditationHistory(ctx);
}

/** The entry held for the change that asks, or 404: another college's id is no entry here. */
async function held(tx: typeof db, desk: Desk, id: string): Promise<Row> {
  await tx.$queryRaw`SELECT id FROM "AccreditationRecord" WHERE id = ${id} AND "schoolId" = ${desk.schoolId} FOR UPDATE`;
  const row = await tx.accreditationRecord.findFirst({ where: { id, schoolId: desk.schoolId }, select: SELECT });
  if (!row) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  return row;
}
/** The stored certificate no longer named; its file is deleted once the change has gone through. */
async function drop(tx: typeof db, desk: Desk, fileId: string | null): Promise<string | null> {
  return fileId && (await tx.iqacFile.deleteMany({ where: { schoolId: desk.schoolId, fileId, purpose: "APPROVAL" } })).count > 0 ? fileId : null;
}

export async function changeAccreditation(ctx: ActiveContext, id: string, input: AccreditationSave): Promise<AccreditationHistory> {
  const desk = await iqacActor(ctx, WRITERS);
  const data = checked(input, todayKey(await schoolZone(desk.schoolId)));
  const dropped = await once(
    db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      const was = await held(tx, desk, id);
      const another = input.fileId !== undefined && input.fileId !== was.fileId;
      // Corrected by somebody else since the page was read, whose figures this whole form would put back. What stands already may be sent twice.
      const stands = !another && (Object.keys(data) as (keyof typeof data)[]).every((k) => data[k] === was[k]);
      if (stands) return null;
      if (input.seen && input.seen !== was.updatedAt.toISOString()) throw new RuleRefusal("accreditationHistory.refuseChanged", 409);
      const fileId = another ? (input.fileId ? await keep(desk, input.fileId, tx) : null) : was.fileId;
      await tx.accreditationRecord.update({ where: { id }, data: { ...data, fileId, updatedByUserId: desk.userId } });
      await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.history.change", targetType: "AccreditationRecord", targetId: id, meta: data }, tx);
      return another ? drop(tx, desk, was.fileId) : null;
    }),
  );
  if (dropped) await deleteStoredFile(dropped).catch(() => {});
  return accreditationHistory(ctx);
}

export async function removeAccreditation(ctx: ActiveContext, id: string): Promise<AccreditationHistory> {
  const desk = await iqacActor(ctx, WRITERS);
  const dropped = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const was = await held(tx, desk, id);
    await tx.accreditationRecord.delete({ where: { id } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.history.remove", targetType: "AccreditationRecord", targetId: id, meta: {} }, tx);
    return drop(tx, desk, was.fileId);
  });
  if (dropped) await deleteStoredFile(dropped).catch(() => {});
  return accreditationHistory(ctx);
}
