import "server-only";
import type { DataBreach, DataBreachChange, DataBreachEntry } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { collegeDesk, officeUserIds } from "./college-office";
import { notify } from "./notify";
import type { Role } from "./constants";
import type { ActiveContext } from "./session";

/**
 * THE COLLEGE'S REGISTER OF DATA BREACHES (29 December 2026): when one was found, what it was in general words, how many
 * people it touches, and when the Data Protection Board and those people were told. The office and the principal alone read
 * it. Nothing is sent to anybody from here, and nothing is deleted: a wrong entry is closed with a note.
 */
const KEEPERS: readonly Role[] = ["ADMIN", "PRINCIPAL"];
type Tx = typeof db;

const SELECT = { id: true, foundAt: true, what: true, peopleCount: true, boardToldAt: true, boardReportAt: true, peopleToldAt: true, note: true, closedAt: true, updatedAt: true } as const;
type Row = { id: string; foundAt: Date; what: string; peopleCount: number | null; boardToldAt: Date | null; boardReportAt: Date | null; peopleToldAt: Date | null; note: string; closedAt: Date | null; updatedAt: Date };
const iso = (d: Date | null) => d?.toISOString() ?? null;
const viewOf = (r: Row): DataBreach => ({ id: r.id, foundAt: r.foundAt.toISOString(), what: r.what, peopleCount: r.peopleCount, boardToldAt: iso(r.boardToldAt), boardReportAt: iso(r.boardReportAt), peopleToldAt: iso(r.peopleToldAt), note: r.note, closedAt: iso(r.closedAt), seen: r.updatedAt.toISOString() });

/** Every breach of the college, the open ones first, then the last found. The caller has been checked. */
export async function breachesOf(schoolId: string): Promise<DataBreach[]> {
  const rows = await db.dataBreach.findMany({ where: { schoolId }, orderBy: [{ foundAt: "desc" }, { id: "asc" }], select: SELECT });
  return [...rows.filter((r) => !r.closedAt), ...rows.filter((r) => r.closedAt)].map(viewOf);
}

const at = (v: string | null) => (v ? new Date(v) : null);

function checked(input: DataBreachEntry) {
  const foundAt = new Date(input.foundAt);
  const now = Date.now();
  if (foundAt.getTime() > now) throw new RuleRefusal("dataPrivacy.refuseFoundAhead", 422, undefined, "foundAt");
  const told = { boardToldAt: at(input.boardToldAt), boardReportAt: at(input.boardReportAt), peopleToldAt: at(input.peopleToldAt) };
  for (const [name, when] of Object.entries(told)) if (when && (when.getTime() > now || when < foundAt)) throw new RuleRefusal("dataPrivacy.refuseToldWhen", 422, undefined, name);
  if (told.boardReportAt && (!told.boardToldAt || told.boardReportAt < told.boardToldAt)) throw new RuleRefusal("dataPrivacy.refuseReportFirst", 422, undefined, "boardReportAt");
  return { foundAt, what: input.what, peopleCount: input.peopleCount, ...told, note: input.note };
}

const TWICE_WITHIN_MS = 5 * 60_000;

export async function recordBreach(ctx: ActiveContext, input: DataBreachEntry): Promise<void> {
  const { schoolId, userId } = await collegeDesk(ctx, KEEPERS);
  const data = checked(input);
  const made = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`DataBreach:${schoolId}`}))`;
    if (await tx.dataBreach.findFirst({ where: { schoolId, byUserId: userId, foundAt: data.foundAt, what: data.what, createdAt: { gt: new Date(Date.now() - TWICE_WITHIN_MS) } }, select: { id: true } })) return false;
    const row = await tx.dataBreach.create({ data: { ...data, schoolId, byUserId: userId, createdAt: new Date() }, select: { id: true } });
    await audit({ schoolId, actorUserId: userId, action: "dataBreach.record", targetType: "DataBreach", targetId: row.id }, tx);
    return true;
  });
  if (!made) return;
  const others = (await officeUserIds(schoolId, KEEPERS)).filter((id) => id !== userId);
  await Promise.all(others.map((id) => notify({ userId: id, schoolId, kind: "SYSTEM", titleKey: "dataPrivacy.noticeBreach", bodyKey: "dataPrivacy.noticeBreachBody", url: "/admin/privacy", meta: { event: "dataBreach.record" } }).catch((error) => console.error("[privacy] notify", error instanceof Error ? error.name : "error"))));
}

/** Filled in as more is known, closed, or opened again. Closed only when the Board and the people were told, or with a note that says why not. */
export async function changeBreach(ctx: ActiveContext, id: string, input: DataBreachChange): Promise<void> {
  const { schoolId, userId } = await collegeDesk(ctx, KEEPERS);
  const data = checked(input);
  if (input.closed && !input.note && !(data.boardToldAt && data.boardReportAt && data.peopleToldAt)) throw new RuleRefusal("dataPrivacy.refuseCloseBare", 422, undefined, "note");
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT 1 FROM "DataBreach" WHERE "id" = ${id} AND "schoolId" = ${schoolId} FOR UPDATE`;
    const was = await tx.dataBreach.findFirst({ where: { id, schoolId }, select: SELECT });
    if (!was) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    if (input.closed === (was.closedAt !== null) && (Object.keys(data) as (keyof typeof data)[]).every((k) => String(data[k]) === String(was[k]))) return;
    if (was.updatedAt.toISOString() !== input.seen) throw new RuleRefusal("dataPrivacy.refuseChanged", 409);
    const closedAt = input.closed ? (was.closedAt ?? new Date()) : null;
    await tx.dataBreach.update({ where: { id }, data: { ...data, closedAt, updatedByUserId: userId } });
    const action = input.closed && !was.closedAt ? "dataBreach.close" : !input.closed && was.closedAt ? "dataBreach.reopen" : "dataBreach.change";
    await audit({ schoolId, actorUserId: userId, action, targetType: "DataBreach", targetId: id }, tx);
  });
}
