import "server-only";
import { createHash } from "node:crypto";
import { academicYearOf, STAFF_WELFARE_KIND, welfareStoredSchema, WELFARE_FILES_MOST, WELFARE_MEASURES_MOST, type StaffWelfare, type welfareRemoveSchema, type WelfareMeasure, type WelfareSave } from "@edulink/contracts";
import type { z } from "zod";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { todayKey } from "./dates";
import { db } from "./db";
import { iqacActor, spendFile } from "./iqac";
import { readJson } from "./json";
import { RuleRefusal } from "./rule-refusal";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";

/**
 * THE WELFARE MEASURES FOR STAFF (STAFF-21, 26 December 2026): what the college did for its staff in a year and how many
 * used it, the evidence behind NAAC's question 6.3.1. The quality cell and the office write, the principal reads. A row of
 * FilingWorksheet holds a year, as the teachers counted do, and it is read and written under that year's lock. No report
 * takes a figure from it, so a year is never closed to it.
 */
const yearLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
const read = (json: string | undefined): WelfareMeasure[] => {
  const stored = welfareStoredSchema.safeParse(readJson<unknown>(json ?? "{}", {}));
  return stored.success ? stored.data.measures : [];
};
const versionOf = (m: WelfareMeasure) => createHash("sha256").update(JSON.stringify([m.name, m.kind, m.staffUsed, m.amountPaise ?? null, m.fileIds])).digest("hex").slice(0, 24);
const rowOf = (schoolId: string, year: number) => ({ schoolId, kind: STAFF_WELFARE_KIND, year, departmentId: "" });

async function yearNow(schoolId: string): Promise<number> {
  return academicYearOf(todayKey(await schoolZone(schoolId)));
}

export async function staffWelfare(ctx: ActiveContext, asked?: number): Promise<StaffWelfare> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN", "PRINCIPAL"]);
  const now = await yearNow(desk.schoolId);
  const year = asked ?? now;
  if (year > now) throw new RuleRefusal("staffWelfare.refuseYear", 422, undefined, "year");
  const rows = await db.filingWorksheet.findMany({ where: { schoolId: desk.schoolId, kind: STAFF_WELFARE_KIND, departmentId: "" }, select: { year: true, itemsJson: true } });
  const measures = read(rows.find((r) => r.year === year)?.itemsJson);
  const titles = new Map((await db.iqacFile.findMany({ where: { schoolId: desk.schoolId, purpose: "EVIDENCE", fileId: { in: measures.flatMap((m) => m.fileIds) } }, select: { fileId: true, title: true } })).map((f) => [f.fileId, f.title]));
  const years = [...new Set([now, now - 1, now - 2, now - 3, now - 4, year, ...rows.filter((r) => read(r.itemsJson).length > 0).map((r) => r.year)])].sort((a, b) => b - a);
  return {
    year, yearLabel: yearLabel(year), years: years.map((y) => ({ year: y, label: yearLabel(y) })), canWrite: desk.role !== "PRINCIPAL",
    measures: measures.map((m) => ({ key: m.key, version: versionOf(m), name: m.name, kind: m.kind, staffUsed: m.staffUsed, amountPaise: m.amountPaise ?? null, files: m.fileIds.flatMap((fileId) => (titles.has(fileId) ? [{ fileId, title: titles.get(fileId)! }] : [])) })),
  };
}

/** The year's list, changed under its lock; `work` gives the new list, or null where nothing is left to write. */
async function change(desk: { schoolId: string; userId: string }, year: number, action: string, work: (list: WelfareMeasure[]) => WelfareMeasure[] | null): Promise<void> {
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`staff-welfare:${desk.schoolId}:${year}`}))`;
    const where = { schoolId_kind_year_departmentId: rowOf(desk.schoolId, year) };
    const to = work(read((await tx.filingWorksheet.findUnique({ where, select: { itemsJson: true } }))?.itemsJson));
    if (!to) return;
    const itemsJson = JSON.stringify({ measures: to });
    await tx.filingWorksheet.upsert({ where, create: { ...rowOf(desk.schoolId, year), itemsJson, updatedByUserId: desk.userId }, update: { itemsJson, updatedByUserId: desk.userId } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action, targetType: "FilingWorksheet", targetId: `${STAFF_WELFARE_KIND}:${year}`, meta: { year, measures: to.length } }, tx);
  });
}

/** Add a measure, or with the version it was read with put it right. */
export async function saveWelfare(ctx: ActiveContext, input: WelfareSave): Promise<StaffWelfare> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN"]);
  if (input.year > (await yearNow(desk.schoolId))) throw new RuleRefusal("staffWelfare.refuseYear", 422, undefined, "year");
  const facts = { key: input.key, name: input.name, kind: input.kind, staffUsed: input.staffUsed, ...(input.amountPaise === null ? {} : { amountPaise: input.amountPaise }) };
  const place = (list: WelfareMeasure[], fileId: string | null): WelfareMeasure[] | null => {
    const at = list.findIndex((m) => m.key === input.key);
    if (at < 0) {
      if (input.version) throw new RuleRefusal("staffWelfare.refuseChanged", 409);
      if (list.length >= WELFARE_MEASURES_MOST) throw new RuleRefusal("staffWelfare.refuseMany", 422, { most: WELFARE_MEASURES_MOST });
      return [...list, { ...facts, fileIds: fileId ? [fileId] : [] }];
    }
    const was = list[at]!;
    const now: WelfareMeasure = { ...facts, fileIds: fileId && !was.fileIds.includes(fileId) ? [...was.fileIds, fileId] : was.fileIds };
    // As after a second press.
    if (versionOf(now) === versionOf(was)) return null;
    if (versionOf(was) !== input.version) throw new RuleRefusal("staffWelfare.refuseChanged", 409);
    if (now.fileIds.length > WELFARE_FILES_MOST) throw new RuleRefusal("staffWelfare.refuseFiles", 422, { most: WELFARE_FILES_MOST }, "fileId");
    return list.map((m, i) => (i === at ? now : m));
  };
  // Refused before the file is spent, and asked again under the lock.
  const row = await db.filingWorksheet.findUnique({ where: { schoolId_kind_year_departmentId: rowOf(desk.schoolId, input.year) }, select: { itemsJson: true } });
  place(read(row?.itemsJson), input.fileId ?? null);
  // A file of the college that was stored for something else, a complaint's paper among them, is no evidence here.
  if (input.fileId && (await db.iqacFile.count({ where: { schoolId: desk.schoolId, fileId: input.fileId, purpose: { not: "EVIDENCE" } } }))) throw new RuleRefusal("iqac.refuseFile", 422, undefined, "fileId");
  const fileId = await spendFile(desk, input.fileId, "EVIDENCE", input.name);
  await change(desk, input.year, "iqac.staffWelfare.save", (list) => place(list, fileId));
  return staffWelfare(ctx, input.year);
}

/** Take a measure off the year's list, or one paper off a measure. Gone already, nothing changes. */
export async function removeWelfare(ctx: ActiveContext, input: z.infer<typeof welfareRemoveSchema>): Promise<StaffWelfare> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN"]);
  if (input.year > (await yearNow(desk.schoolId))) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  await change(desk, input.year, "iqac.staffWelfare.remove", (list) => {
    const was = list.find((m) => m.key === input.key);
    if (!was || (input.fileId && !was.fileIds.includes(input.fileId))) return null;
    if (versionOf(was) !== input.version) throw new RuleRefusal("staffWelfare.refuseChanged", 409);
    return input.fileId ? list.map((m) => (m === was ? { ...m, fileIds: m.fileIds.filter((f) => f !== input.fileId) } : m)) : list.filter((m) => m !== was);
  });
  return staffWelfare(ctx, input.year);
}
