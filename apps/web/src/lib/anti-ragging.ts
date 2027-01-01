import "server-only";
import type { AntiRaggingRegister, AntiRaggingRoundSave } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { assertCollege, assertModuleOn, isModuleOn } from "./modules";
import { todayKey } from "./dates";
import { raggingComplaints } from "./cases/totals";
import { readJsonArray } from "./json";
import { committeeSeatsOf, namesOf } from "./committee-members";
import { hasDuty, requireDuty } from "./duties";
import { removeRound, ROUND, roundPlaces, roundView, writeRound, type RoundDesk } from "./squad-rounds";
import type { ActiveContext } from "./session";

/**
 * THE ANTI-RAGGING REGISTER (the duties framework's model duty, 5 October
 * 2026): what a member of the college's anti-ragging squad (the duty
 * ANTI_RAGGING_SQUAD on a FACULTY or HOD) reads — the UGC's 2009 regulations
 * ask a college to keep a squad that makes surprise rounds of the hostels and
 * the campus, and a committee that hears complaints.
 *
 *   - the squad's rounds: of the hostels, as the warden or a squad member logs
 *     them while the college keeps its hostel in the app, and since 29 December
 *     2026 of the campus, the canteen, the bus stop and a private hostel, which
 *     a squad member logs here with no hostel module (squad-rounds.ts). Its note
 *     is for the office, the head, the committee and whoever wrote it;
 *   - the complaints that went to the anti-ragging committee (a student's
 *     grievance of kind RAGGING, iqac.ts): that each exists, when it was
 *     filed, its state and its due day — never its words, its attachment or
 *     who filed it, which the office and the head read on the grievance desk;
 *     whoever is named in one finds it neither in the list nor in a count;
 *   - the committee itself, by name and members.
 *
 * Read by the squad member, by the office and the head, who oversee the squad,
 * and by whoever sits on the anti-ragging committee, whatever their role: a
 * finding is told to them. The squad member and the office log rounds. Under
 * module IQAC (the grievance desk's), at a college.
 */
const DAY_MS = 86_400_000;

/** Whether this account sits on the anti-ragging committee now. */
export async function onAntiRaggingCommittee(ctx: Pick<ActiveContext, "schoolId" | "membershipId">): Promise<boolean> {
  return Boolean(ctx.schoolId && ctx.membershipId) && (await committeeSeatsOf({ schoolId: ctx.schoolId!, membershipId: ctx.membershipId! })).includes("ANTI_RAGGING");
}

/** `writes`: logs rounds. `oversees`: reads what every round's note says. */
type Reader = RoundDesk & { writes: boolean; oversees: boolean };
async function readerOf(ctx: ActiveContext): Promise<Reader> {
  if (!ctx.schoolId || !ctx.role || !ctx.membershipId) throw new AccessError("access.noActiveSchoolSelected");
  const office = ctx.role === "ADMIN" || ctx.role === "PRINCIPAL";
  const seat = !office && (await onAntiRaggingCommittee(ctx));
  const duty = !office && (await hasDuty(ctx, "ANTI_RAGGING_SQUAD"));
  if (!office && !seat && !duty) {
    if (ctx.role !== "FACULTY" && ctx.role !== "HOD") throw new AccessError("access.wrongRoleForThisAction");
    await requireDuty(ctx, "ANTI_RAGGING_SQUAD");
  }
  await assertCollege(ctx.schoolId);
  await assertModuleOn(ctx.schoolId, "IQAC");
  return { schoolId: ctx.schoolId, userId: ctx.user.id, role: ctx.role, writes: ctx.role === "ADMIN" || duty, oversees: office || seat };
}
const nobodysDesk = () => new AccessError("access.wrongRoleForThisAction");

const ROUNDS_LISTED = 100;
/** The latest hundred rounds of every place, and how many there are. */
async function roundsOf(r: Reader) {
  const [rows, total] = await Promise.all([db.hostelSquadRound.findMany({ where: { schoolId: r.schoolId }, orderBy: [{ at: "desc" }, { id: "desc" }], take: ROUNDS_LISTED, select: ROUND }), db.hostelSquadRound.count({ where: { schoolId: r.schoolId } })]);
  return { items: rows.map((x) => roundView(x, r, r.oversees)), total };
}
/** The rounds alone, for a member of the committee on the phone. */
export const antiRaggingRounds = async (ctx: ActiveContext) => roundsOf(await readerOf(ctx));

/** A round logged or corrected by a member of the squad or the office, of a hostel or of any other place. */
export async function saveAntiRaggingRound(ctx: ActiveContext, input: AntiRaggingRoundSave, now: Date = new Date()) {
  const r = await readerOf(ctx);
  if (!r.writes) throw nobodysDesk();
  return roundView(await writeRound(r, input, now), r, r.oversees);
}

export async function removeAntiRaggingRound(ctx: ActiveContext, id: string): Promise<void> {
  const r = await readerOf(ctx);
  if (!r.writes) throw nobodysDesk();
  await removeRound(r, id);
}

export async function antiRaggingRegister(ctx: ActiveContext, now: Date = new Date()): Promise<AntiRaggingRegister> {
  const r = await readerOf(ctx);
  const { schoolId } = r;
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  const today = todayKey(school.timezone, now);
  const hostelOn = await isModuleOn(schoolId, "HOSTEL");
  const since = new Date(now.getTime() - 30 * DAY_MS);
  const [rounds, rounds30, flagged30, complaints, committee] = await Promise.all([
    // The list is the latest hundred; the thirty days are counted on every round, of whatever place.
    roundsOf(r),
    db.hostelSquadRound.count({ where: { schoolId, at: { gte: since } } }),
    db.hostelSquadRound.count({ where: { schoolId, at: { gte: since }, flagged: true } }),
    raggingComplaints({ schoolId, zone: school.timezone, now }, { userId: ctx.user.id }, 200),
    // Where a college entered a second committee when its members changed, the one it saved last is the one that sits.
    db.committee.findFirst({ where: { schoolId, kind: "ANTI_RAGGING" }, orderBy: { updatedAt: "desc" }, select: { id: true, name: true, membersJson: true } }),
  ]);
  const members = committee ? ((await namesOf(schoolId, [committee.id])).get(committee.id) ?? readJsonArray<{ name: string; role?: string }>(committee.membersJson)) : [];
  return {
    today,
    hostelOn,
    committee: committee ? { name: committee.name, members: members.map((m) => (m.role ? `${m.name} (${m.role})` : m.name)) } : null,
    rounds: rounds.items,
    roundsTotal: rounds.total,
    ...(r.writes ? { log: { ...(await roundPlaces(schoolId)), me: ctx.user.name } } : {}),
    complaints: complaints.items.map((g) => ({ id: g.id, filedOn: todayKey(school.timezone, g.filedAt), status: g.status as AntiRaggingRegister["complaints"][number]["status"], dueOn: g.dueOn, overdue: g.late })),
    summary: {
      rounds30,
      flagged30,
      open: complaints.open,
      overdue: complaints.late,
    },
  };
}
