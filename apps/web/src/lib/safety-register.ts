import "server-only";
import { createHash } from "node:crypto";
import { academicYearOf, SAFETY_EVENT_KINDS, SAFETY_EVENTS_A_PAGE, SAFETY_KINDS_WITH_PEOPLE, SAFETY_KINDS_WITH_POLICE, type SafetyEventSave, type SafetyEventView, type SafetyFault, type SafetyRegister, type SafetyRegisterQuery } from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { collegeDesk, officeUserIds, type Desk } from "./college-office";
import type { Role } from "./constants";
import { dateKeyInZone, todayKey, zonedStartOfDay } from "./dates";
import { db } from "./db";
import { takeOwnUpload } from "./fresh-file";
import { readJsonArray } from "./json";
import { assertModuleOn, isModuleOn } from "./modules";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";
import { deleteStoredFile, readStoredFile } from "./storage";

/**
 * THE COLLEGE'S SAFETY REGISTER (29 December 2026): fires, thefts, damage, a colleague or a visitor hurt, drills,
 * trainings, risk assessments, and the checks of a hostel's fans, roofs and balconies. No student is named in it: one who
 * is hurt is an incident (incidents.ts), and ragging and harassment are cases (cases/).
 *
 * The office and the principal keep all of it. A warden keeps what is of a hostel, while the college has its hostel in the
 * app. `closedOn` empty always means that something is left to do: a drill and a training are over on their own day, and a
 * hostel check when the last of its faults is right, so for those nobody types it. An entry is corrected, or taken back
 * with a reason; it is then counted nowhere and never deleted. The paper is opened at this register's own door alone.
 */
type Tx = typeof db;
const KEEPERS: readonly Role[] = ["ADMIN", "PRINCIPAL", "WARDEN"];
/** A press repeated within this time is the same entry. */
const SAME_PRESS_MS = 10 * 60_000;

async function keeper(ctx: ActiveContext): Promise<Desk & { warden: boolean; hostelOn: boolean }> {
  const desk = await collegeDesk(ctx, KEEPERS);
  const warden = desk.role === "WARDEN";
  if (warden) await assertModuleOn(desk.schoolId, "HOSTEL");
  return { ...desk, warden, hostelOn: warden || (await isModuleOn(desk.schoolId, "HOSTEL")) };
}
/** A warden's part of the register. A check whose hostel was since taken off the app stays theirs to read. */
const reach = (d: { schoolId: string; warden: boolean }): Prisma.SafetyEventWhereInput => ({ schoolId: d.schoolId, ...(d.warden ? { OR: [{ hostelId: { not: null } }, { kind: "HOSTEL_CHECK" }] } : {}) });

const ROW = { id: true, kind: true, at: true, place: true, hostelId: true, what: true, done: true, policeToldAt: true, participants: true, faultsJson: true, fileId: true, closedOn: true, byUserId: true, struckAt: true, struckByUserId: true, struckReason: true, hostel: { select: { name: true } } } as const;
type Row = Prisma.SafetyEventGetPayload<{ select: typeof ROW }>;

const versionOf = (r: Pick<Row, "kind" | "at" | "place" | "hostelId" | "what" | "done" | "policeToldAt" | "participants" | "faultsJson" | "fileId" | "closedOn">): string =>
  createHash("sha256").update(JSON.stringify([r.kind, r.at.toISOString(), r.place, r.hostelId, r.what, r.done, r.policeToldAt?.toISOString() ?? null, r.participants, r.faultsJson, r.fileId, r.closedOn])).digest("hex").slice(0, 24);

async function viewsOf(rows: readonly Row[]): Promise<SafetyEventView[]> {
  const users = await db.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.byUserId, ...(r.struckByUserId ? [r.struckByUserId] : [])]))] } }, select: { id: true, name: true, preferredName: true } });
  const name = new Map(users.map((u) => [u.id, u.preferredName ?? u.name]));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    at: r.at.toISOString(),
    place: r.place,
    hostelId: r.hostelId,
    hostelName: r.hostel?.name ?? null,
    what: r.what,
    done: r.done,
    policeToldAt: r.policeToldAt?.toISOString() ?? null,
    participants: r.participants,
    faults: readJsonArray<SafetyFault>(r.faultsJson),
    closedOn: r.closedOn,
    hasPaper: r.fileId !== null,
    byName: name.get(r.byUserId) ?? "",
    struck: r.struckAt ? { at: r.struckAt.toISOString(), byName: name.get(r.struckByUserId ?? "") ?? "", reason: r.struckReason ?? "" } : null,
    version: versionOf(r),
  }));
}

/** The register of one academic year, or, with `open`, what is still to do of every year. The counts leave out what was taken back. */
export async function safetyRegister(ctx: ActiveContext, asked: SafetyRegisterQuery = {}, now: Date = new Date()): Promise<SafetyRegister> {
  const d = await keeper(ctx);
  const zone = await schoolZone(d.schoolId);
  const thisYear = academicYearOf(todayKey(zone, now));
  const year = Number(asked.year ?? thisYear);
  // June to May on the college's own days, the year the national survey asks about.
  const span = { gte: zonedStartOfDay(`${year}-06-01`, zone), lt: zonedStartOfDay(`${year + 1}-06-01`, zone) };
  const mine = reach(d);
  const left: Prisma.SafetyEventWhereInput = { AND: [mine, { struckAt: null, closedOn: null }] };
  const where: Prisma.SafetyEventWhereInput = asked.open ? { AND: [left, asked.kind ? { kind: asked.kind } : {}] } : { AND: [mine, { at: span, ...(asked.kind ? { kind: asked.kind } : {}) }] };
  const page = Number(asked.page ?? 1);
  const of = (kind: string) => db.safetyEvent.count({ where: { AND: [mine, { kind, struckAt: null, at: span }] } });
  const [rows, total, drills, trainings, riskAssessments, open, first, hostels] = await Promise.all([
    db.safetyEvent.findMany({ where, orderBy: [{ at: "desc" }, { id: "desc" }], skip: (page - 1) * SAFETY_EVENTS_A_PAGE, take: SAFETY_EVENTS_A_PAGE, select: ROW }),
    db.safetyEvent.count({ where }),
    of("DRILL"),
    of("TRAINING"),
    of("RISK_ASSESSMENT"),
    db.safetyEvent.count({ where: left }),
    db.safetyEvent.findFirst({ where: mine, orderBy: { at: "asc" }, select: { at: true } }),
    d.hostelOn ? db.hostel.findMany({ where: { schoolId: d.schoolId }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const from = Math.min(year, first ? academicYearOf(dateKeyInZone(first.at, zone)) : thisYear, thisYear);
  return {
    year,
    years: Array.from({ length: Math.max(year, thisYear) - from + 1 }, (_, i) => Math.max(year, thisYear) - i),
    kinds: SAFETY_EVENT_KINDS.filter((k) => k !== "HOSTEL_CHECK" || hostels.length > 0),
    hostels,
    mustNameHostel: d.warden,
    items: await viewsOf(rows),
    total,
    page,
    summary: { drills, trainings, riskAssessments, open },
  };
}

const notHere = () => new AccessError("access.entryNotFound", "NOT_FOUND");
export async function safetyEvent(ctx: ActiveContext, id: string): Promise<SafetyEventView> {
  const d = await keeper(ctx);
  const row = await db.safetyEvent.findFirst({ where: { AND: [reach(d), { id }] }, select: ROW });
  if (!row) throw notHere();
  return (await viewsOf([row]))[0]!;
}

/** The paper of an entry, for whoever keeps that part of the register: lib/files.ts refuses it to everybody. */
export async function safetyEventPaper(ctx: ActiveContext, id: string) {
  const d = await keeper(ctx);
  const row = await db.safetyEvent.findFirst({ where: { AND: [reach(d), { id }] }, select: { fileId: true } });
  const file = row?.fileId && (await readStoredFile(row.fileId));
  if (!file) throw notHere();
  return file;
}

/** What the lists alone cannot see, and the columns as they are kept. `kept`: the hostel a corrected entry names while the college has none in the app. */
async function columnsOf(d: Awaited<ReturnType<typeof keeper>>, i: SafetyEventSave, zone: string, now: Date, kept: string | null) {
  const at = new Date(i.at);
  const today = todayKey(zone, now);
  const day = dateKeyInZone(at, zone);
  if (at.getTime() > now.getTime() + 5 * 60_000) throw new RuleRefusal("safetyRegister.refuseAhead", 422, undefined, "at");
  const hostelId = i.hostelId ?? kept;
  const hostel = hostelId ? await db.hostel.findFirst({ where: { id: hostelId, schoolId: d.schoolId }, select: { name: true } }) : null;
  if ((hostelId && (!hostel || (!d.hostelOn && hostelId !== kept))) || (!hostelId && (d.warden || i.kind === "HOSTEL_CHECK"))) throw new RuleRefusal(d.warden ? "safetyRegister.refuseWardenHostel" : "safetyRegister.refuseHostel", 422, undefined, "hostelId");
  const place = i.place?.trim() || hostel?.name || "";
  if (place.length < 2) throw new RuleRefusal("safetyRegister.refusePlace", 422, undefined, "place");
  const policeToldAt = i.policeToldAt ? new Date(i.policeToldAt) : null;
  if (policeToldAt && !SAFETY_KINDS_WITH_POLICE.includes(i.kind)) throw new RuleRefusal("safetyRegister.refusePoliceHere", 422, undefined, "policeToldAt");
  if (policeToldAt && (policeToldAt < at || policeToldAt.getTime() > now.getTime() + 5 * 60_000)) throw new RuleRefusal("safetyRegister.refusePolice", 422, undefined, "policeToldAt");
  const participants = i.participants ?? null;
  if (participants !== null && !SAFETY_KINDS_WITH_PEOPLE.includes(i.kind)) throw new RuleRefusal("safetyRegister.refusePeopleHere", 422, undefined, "participants");
  const faults: SafetyFault[] = (i.faults ?? []).map((f) => ({ item: f.item, where: f.where.trim(), note: f.note?.trim() ?? "", rightOn: f.rightOn ?? null }));
  if (faults.length && i.kind !== "HOSTEL_CHECK") throw new RuleRefusal("safetyRegister.refuseFaultsHere", 422, undefined, "faults");
  const wrong = faults.findIndex((f) => f.rightOn && (f.rightOn < day || f.rightOn > today));
  if (wrong >= 0) throw new RuleRefusal("safetyRegister.refuseRightOn", 422, undefined, `faults.${wrong}.rightOn`);
  // A drill's own day and a check's last fault say when it was over: a day typed for one is left aside, so that a drill's day can be put right.
  const asked = SAFETY_KINDS_WITH_PEOPLE.includes(i.kind) || i.kind === "HOSTEL_CHECK" ? null : (i.closedOn ?? null);
  if (asked && (asked < day || asked > today)) throw new RuleRefusal("safetyRegister.refuseClosed", 422, undefined, "closedOn");
  const closedOn = i.kind === "HOSTEL_CHECK" ? (faults.some((f) => !f.rightOn) ? null : (faults.map((f) => f.rightOn!).sort().at(-1) ?? day)) : SAFETY_KINDS_WITH_PEOPLE.includes(i.kind) ? day : asked;
  return { kind: i.kind, at, place, hostelId, what: i.what.trim(), done: i.done?.trim() ?? "", policeToldAt, participants, faultsJson: faults.length ? JSON.stringify(faults) : null, closedOn };
}

const lock = (tx: Tx, schoolId: string) => tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`safety-register:${schoolId}`}))`;

/** An entry written or, with its `id`, corrected. */
export async function saveSafetyEvent(ctx: ActiveContext, input: SafetyEventSave, now: Date = new Date()): Promise<SafetyEventView> {
  const d = await keeper(ctx);
  // With the hostel taken off the app no form asks for one: an entry keeps the hostel it names, and a hostel's check can still be finished.
  const kept = input.id && !d.hostelOn ? ((await db.safetyEvent.findFirst({ where: { AND: [reach(d), { id: input.id }] }, select: { hostelId: true } }))?.hostelId ?? null) : null;
  const data = await columnsOf(d, input, await schoolZone(d.schoolId), now, kept);
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lock(tx, d.schoolId);
    if (input.id) {
      const was = await tx.safetyEvent.findFirst({ where: { AND: [reach(d), { id: input.id }] }, select: ROW });
      if (!was) throw notHere();
      if (was.struckAt) throw new RuleRefusal("safetyRegister.refuseStruck", 409);
      const another = input.fileId !== undefined && input.fileId !== was.fileId;
      if (!another && versionOf({ ...data, fileId: was.fileId }) === versionOf(was)) return { row: was, tell: false, drop: null };
      if (versionOf(was) !== input.version) throw new RuleRefusal("safetyRegister.refuseChanged", 409);
      const fileId = another ? (input.fileId ? await takeOwnUpload(d, input.fileId, null, tx) : null) : was.fileId;
      const row = await tx.safetyEvent.update({ where: { id: was.id }, data: { ...data, fileId }, select: ROW });
      const fields = (Object.keys(data) as (keyof typeof data)[]).filter((k) => String(was[k] instanceof Date ? (was[k] as Date).getTime() : was[k]) !== String(row[k] instanceof Date ? (row[k] as Date).getTime() : row[k]));
      await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "safetyRegister.change", targetType: "SafetyEvent", targetId: was.id, meta: { kind: row.kind, fields: [...fields, ...(another ? ["paper"] : [])] } }, tx);
      return { row, tell: false, drop: another ? was.fileId : null };
    }
    const same = await tx.safetyEvent.findFirst({ where: { ...data, schoolId: d.schoolId, byUserId: d.userId, struckAt: null, createdAt: { gte: new Date(Date.now() - SAME_PRESS_MS) } }, select: ROW });
    if (same) return { row: same, tell: false, drop: null };
    const fileId = input.fileId ? await takeOwnUpload(d, input.fileId, null, tx) : null;
    const row = await tx.safetyEvent.create({ data: { ...data, fileId, schoolId: d.schoolId, byUserId: d.userId }, select: ROW });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "safetyRegister.add", targetType: "SafetyEvent", targetId: row.id, meta: { kind: row.kind, open: row.closedOn === null } }, tx);
    // What is over and found nothing wrong needs nobody.
    return { row, tell: row.kind === "HOSTEL_CHECK" ? row.closedOn === null : SAFETY_KINDS_WITH_POLICE.includes(row.kind as (typeof SAFETY_EVENT_KINDS)[number]), drop: null };
  });
  if (done.drop) await deleteStoredFile(done.drop).catch(() => undefined);
  if (done.tell) {
    const people = (await officeUserIds(d.schoolId, ["ADMIN", "PRINCIPAL"])).filter((u) => u !== d.userId);
    await Promise.all(people.map((userId) => notify({ userId, schoolId: d.schoolId, kind: "SYSTEM", titleKey: done.row.kind === "HOSTEL_CHECK" ? "safetyRegister.notifyFaults" : "safetyRegister.notifyEvent", bodyKey: "safetyRegister.notifyBody", url: `/admin/safety-register/${done.row.id}` }).catch(() => undefined)));
  }
  return (await viewsOf([done.row]))[0]!;
}

/** A wrong entry taken back with its reason. Taken back again: nothing changes, and the first reason stays. */
export async function strikeSafetyEvent(ctx: ActiveContext, id: string, reason: string, now: Date = new Date()): Promise<SafetyEventView> {
  const d = await keeper(ctx);
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lock(tx, d.schoolId);
    const was = await tx.safetyEvent.findFirst({ where: { AND: [reach(d), { id }] }, select: { struckAt: true, kind: true } });
    if (!was) throw notHere();
    if (was.struckAt) return;
    await tx.safetyEvent.update({ where: { id }, data: { struckAt: now, struckByUserId: d.userId, struckReason: reason.trim() } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "safetyRegister.strike", targetType: "SafetyEvent", targetId: id, meta: { kind: was.kind } }, tx);
  });
  return safetyEvent(ctx, id);
}
