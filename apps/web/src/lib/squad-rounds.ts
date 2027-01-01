import "server-only";
import { createHash } from "node:crypto";
import { SQUAD_PLACES, SQUAD_PLACES_NAMED, antiRaggingRoundSaveSchema, type AntiRaggingRoundSave } from "@edulink/contracts";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { officeUserIds } from "./college-office";
import { sittingMembers } from "./committee-members";
import { localInputOf, zoneInstantOfLocalInput } from "./dates";
import { db } from "./db";
import { field } from "./module-actions";
import { isModuleOn } from "./modules";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";

/**
 * THE ANTI-RAGGING SQUAD'S ROUNDS (4 October 2026; every place since 29 December 2026), written here for both desks: the
 * hostel's (college-campus.ts: the warden and the office) and the squad's own (anti-ragging.ts). A round is of a hostel or
 * of another place, and a round of another place asks nothing of the hostel module.
 *
 * A round that found something tells the office, the principal and whoever sits on the anti-ragging committee, once; the
 * notice says that and no more, as the note may name people. Whoever wrote a round, and the office, may correct it; a
 * finding taken back is told to the same people, and only a round without one can be removed.
 */
type Tx = typeof db;
export type RoundDesk = { schoolId: string; userId: string; role: string };
export const ROUND = { id: true, hostelId: true, place: true, placeName: true, at: true, members: true, note: true, flagged: true, loggedByUserId: true, hostel: { select: { name: true } } } as const;
export type Round = { id: string; hostelId: string | null; place: string | null; placeName: string | null; at: Date; members: string; note: string; flagged: boolean; loggedByUserId: string; hostel: { name: string } | null };

/** The page's version of a round, so that a correction from an older page undoes nobody's. */
export const roundVersion = (r: Pick<Round, "hostelId" | "place" | "placeName" | "at" | "members" | "note" | "flagged">): string =>
  createHash("sha256").update(JSON.stringify([r.hostelId, r.place, r.placeName, r.at.toISOString(), r.members, r.note, r.flagged])).digest("hex").slice(0, 24);

export const mayCorrectRound = (r: Pick<Round, "loggedByUserId">, d: Pick<RoundDesk, "userId" | "role">): boolean => r.loggedByUserId === d.userId || d.role === "ADMIN";

/** A round as either desk sends it: the hostel's name, or the place where there is none. `note` only for whoever may read it. */
export const roundView = (r: Round, d: RoundDesk, withNote: boolean) => ({
  id: r.id,
  hostelName: r.hostel?.name ?? "",
  at: r.at.toISOString(),
  members: r.members,
  flagged: r.flagged,
  ...(r.hostelId ? { hostelId: r.hostelId } : {}),
  ...(r.place ? { place: r.place, placeName: r.placeName ?? "" } : {}),
  ...(withNote || r.loggedByUserId === d.userId ? { note: r.note } : {}),
  ...(mayCorrectRound(r, d) ? { version: roundVersion(r) } : {}),
});

/** A press repeated within this time is the same round. */
const SAME_PRESS_MS = 10 * 60_000;

async function placeOf(schoolId: string, i: AntiRaggingRoundSave): Promise<{ hostelId: string | null; place: string | null; placeName: string | null }> {
  if (Boolean(i.hostelId) === Boolean(i.place)) throw new RuleRefusal("duties.antiRagging.refusePlace", 422, undefined, "place");
  if (i.hostelId) {
    if (!(await isModuleOn(schoolId, "HOSTEL")) || !(await db.hostel.findFirst({ where: { id: i.hostelId, schoolId }, select: { id: true } }))) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
    return { hostelId: i.hostelId, place: null, placeName: null };
  }
  if (SQUAD_PLACES_NAMED.includes(i.place!) && i.placeName.length < 2) throw new RuleRefusal("duties.antiRagging.refusePlaceName", 422, undefined, "placeName");
  return { hostelId: null, place: i.place!, placeName: i.placeName || null };
}

/** A round written or, with its `id`, corrected. Who may use the desk is the caller's to have asked. */
export async function writeRound(d: RoundDesk, i: AntiRaggingRoundSave, now: Date = new Date()): Promise<Round> {
  const where = await placeOf(d.schoolId, i);
  const at = new Date(i.at);
  if (Number.isNaN(at.getTime())) throw new RuleRefusal("collegeOffice.refuseDates", 422, undefined, "at");
  if (at.getTime() > now.getTime() + 3_600_000) throw new RuleRefusal("duties.antiRagging.refuseAhead", 422, undefined, "at");
  // A finding without a word on it tells the committee nothing.
  if (i.flagged && i.note.trim().length < 3) throw new RuleRefusal("duties.antiRagging.refuseNeedNote", 422, undefined, "note");
  const data = { ...where, at, members: i.members.trim(), note: i.note.trim(), flagged: i.flagged };
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`squad-rounds:${d.schoolId}`}))`;
    if (i.id) {
      const was = await tx.hostelSquadRound.findFirst({ where: { id: i.id, schoolId: d.schoolId }, select: ROUND });
      if (!was || !mayCorrectRound(was, d)) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
      if (roundVersion(was) === roundVersion(data)) return { row: was, told: null };
      if (roundVersion(was) !== i.version) throw new RuleRefusal("duties.antiRagging.refuseChanged", 409);
      const row = await tx.hostelSquadRound.update({ where: { id: was.id }, data, select: ROUND });
      const fields = (["hostelId", "place", "placeName", "members", "note", "flagged"] as const).filter((k) => was[k] !== row[k]).concat(was.at.getTime() === at.getTime() ? [] : (["at"] as never[]));
      await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "duties.squadRound.change", targetType: "HostelSquadRound", targetId: was.id, meta: { fields, flagged: row.flagged } }, tx);
      return { row, told: was.flagged === row.flagged ? null : row.flagged ? ("FOUND" as const) : ("CLEARED" as const) };
    }
    const same = await tx.hostelSquadRound.findFirst({ where: { ...where, schoolId: d.schoolId, loggedByUserId: d.userId, members: data.members, note: data.note, flagged: data.flagged, createdAt: { gte: new Date(Date.now() - SAME_PRESS_MS) }, at: { gte: new Date(at.getTime() - SAME_PRESS_MS), lte: new Date(at.getTime() + SAME_PRESS_MS) } }, select: ROUND });
    if (same) return { row: same, told: null };
    const row = await tx.hostelSquadRound.create({ data: { ...data, schoolId: d.schoolId, loggedByUserId: d.userId }, select: ROUND });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "hostel.squadRound", targetType: "HostelSquadRound", targetId: row.id, meta: { flagged: row.flagged, ...(row.place ? { place: row.place } : {}) } }, tx);
    return { row, told: row.flagged ? ("FOUND" as const) : null };
  });
  if (done.told) await tellOfRound(d, done.told, now);
  return done.row;
}

async function tellOfRound(d: RoundDesk, what: "FOUND" | "CLEARED", now: Date): Promise<void> {
  const [office, committee] = await Promise.all([officeUserIds(d.schoolId, ["ADMIN", "PRINCIPAL"]), sittingMembers(d.schoolId, "ANTI_RAGGING", now)]);
  const people = new Set([...office, ...committee.map((m) => m.userId)]);
  people.delete(d.userId);
  const words = what === "FOUND" ? { titleKey: "duties.antiRagging.notifyFoundTitle" as const, bodyKey: "duties.antiRagging.notifyFoundBody" as const } : { titleKey: "duties.antiRagging.notifyClearedTitle" as const, bodyKey: "duties.antiRagging.notifyClearedBody" as const };
  await Promise.all([...people].map((userId) => notify({ userId, schoolId: d.schoolId, kind: "SYSTEM", ...words, url: "/duties/anti-ragging", urgent: what === "FOUND" }).catch(() => undefined)));
}

/** A round entered by mistake, taken off by whoever wrote it or the office. One that found something stays: it is corrected, so that those who were told hear of it. */
export async function removeRound(d: RoundDesk, id: string): Promise<void> {
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`squad-rounds:${d.schoolId}`}))`;
    const was = await tx.hostelSquadRound.findFirst({ where: { id, schoolId: d.schoolId }, select: ROUND });
    if (!was || !mayCorrectRound(was, d)) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
    if (was.flagged) throw new RuleRefusal("duties.antiRagging.refuseRemoveFinding", 409);
    await tx.hostelSquadRound.delete({ where: { id } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "duties.squadRound.remove", targetType: "HostelSquadRound", targetId: id, meta: {} }, tx);
  });
}

/** The hostels and the places a round may be logged at. */
export async function roundPlaces(schoolId: string): Promise<{ hostels: { id: string; name: string }[]; places: string[] }> {
  return { hostels: (await isModuleOn(schoolId, "HOSTEL")) ? await db.hostel.findMany({ where: { schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [], places: [...SQUAD_PLACES] };
}

/** The web form of a round (components/duties/round-form.tsx), the hostel's desk's and the squad's: `where` is `h:` with a hostel or `p:` with a place, the time the college's own. */
export function roundOfForm(form: FormData, zone: string): AntiRaggingRoundSave {
  const where = field(form, "place");
  return antiRaggingRoundSaveSchema.parse({
    id: field(form, "id") || undefined,
    version: field(form, "version") || undefined,
    ...(where.startsWith("h:") ? { hostelId: where.slice(2) } : where.startsWith("p:") ? { place: where.slice(2) } : {}),
    placeName: where.startsWith("h:") ? "" : field(form, "placeName"),
    at: zoneInstantOfLocalInput(field(form, "at"), zone) ?? "",
    members: field(form, "members"),
    note: field(form, "note"),
    flagged: field(form, "flagged") === "on",
  });
}
export const roundTimeIn = (iso: string, zone: string): string => localInputOf(new Date(iso), zone);
