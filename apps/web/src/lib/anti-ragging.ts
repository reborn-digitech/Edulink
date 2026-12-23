import "server-only";
import type { AntiRaggingRegister } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { assertCollege, assertModuleOn, isModuleOn } from "./modules";
import { requireDuty } from "./duties";
import { todayKey } from "./dates";
import { raggingComplaints } from "./cases/totals";
import { readJsonArray } from "./json";
import { namesOf } from "./committee-members";
import type { ActiveContext } from "./session";

/**
 * THE ANTI-RAGGING REGISTER (the duties framework's model duty, 5 October
 * 2026): what a member of the college's anti-ragging squad (the duty
 * ANTI_RAGGING_SQUAD on a FACULTY or HOD) reads — the UGC's 2009 regulations
 * ask a college to keep a squad that makes surprise rounds of the hostels and
 * the campus, and a committee that hears complaints.
 *
 *   - the hostel squad's rounds, as the warden logs them (college-campus.ts),
 *     while the college keeps its hostel in the app: when, which hostel, who
 *     went, whether something was found — the round's note stays with the
 *     warden and the office;
 *   - the complaints that went to the anti-ragging committee (a student's
 *     grievance of kind RAGGING, iqac.ts): that each exists, when it was
 *     filed, its state and its due day — never its words, its attachment or
 *     who filed it, which the office and the head read on the grievance desk;
 *     whoever is named in one finds it neither in the list nor in a count;
 *   - the committee itself, by name and members.
 *
 * Read by the squad member, and by the office and the head, who oversee the
 * squad. Under module IQAC (the grievance desk's), at a college. Nothing is
 * stored; nothing here writes.
 */
const DAY_MS = 86_400_000;

export async function antiRaggingRegister(ctx: ActiveContext, now: Date = new Date()): Promise<AntiRaggingRegister> {
  if (!ctx.schoolId || !ctx.role) throw new AccessError("access.noActiveSchoolSelected");
  if (ctx.role !== "ADMIN" && ctx.role !== "PRINCIPAL") {
    if (ctx.role !== "FACULTY" && ctx.role !== "HOD") throw new AccessError("access.wrongRoleForThisAction");
    await requireDuty(ctx, "ANTI_RAGGING_SQUAD");
  }
  const schoolId = ctx.schoolId;
  await assertCollege(schoolId);
  await assertModuleOn(schoolId, "IQAC");
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  const today = todayKey(school.timezone, now);
  const hostelOn = await isModuleOn(schoolId, "HOSTEL");
  const since = new Date(now.getTime() - 30 * DAY_MS);
  const [rounds, rounds30, flagged30, complaints, committee] = await Promise.all([
    // The list is the latest hundred; the thirty days are counted on every round.
    hostelOn
      ? db.hostelSquadRound.findMany({ where: { schoolId }, orderBy: { at: "desc" }, take: 100, select: { id: true, at: true, members: true, flagged: true, hostel: { select: { name: true } } } })
      : Promise.resolve([]),
    hostelOn ? db.hostelSquadRound.count({ where: { schoolId, at: { gte: since } } }) : Promise.resolve(0),
    hostelOn ? db.hostelSquadRound.count({ where: { schoolId, at: { gte: since }, flagged: true } }) : Promise.resolve(0),
    raggingComplaints({ schoolId, zone: school.timezone, now }, { userId: ctx.user.id }, 200),
    // Where a college entered a second committee when its members changed, the one it saved last is the one that sits.
    db.committee.findFirst({ where: { schoolId, kind: "ANTI_RAGGING" }, orderBy: { updatedAt: "desc" }, select: { id: true, name: true, membersJson: true } }),
  ]);
  const members = committee ? ((await namesOf(schoolId, [committee.id])).get(committee.id) ?? readJsonArray<{ name: string; role?: string }>(committee.membersJson)) : [];
  return {
    today,
    hostelOn,
    committee: committee ? { name: committee.name, members: members.map((m) => (m.role ? `${m.name} (${m.role})` : m.name)) } : null,
    rounds: rounds.map((r) => ({ id: r.id, hostelName: r.hostel.name, at: r.at.toISOString(), members: r.members, flagged: r.flagged })),
    complaints: complaints.items.map((g) => ({ id: g.id, filedOn: todayKey(school.timezone, g.filedAt), status: g.status as AntiRaggingRegister["complaints"][number]["status"], dueOn: g.dueOn, overdue: g.late })),
    summary: {
      rounds30,
      flagged30,
      open: complaints.open,
      overdue: complaints.late,
    },
  };
}
