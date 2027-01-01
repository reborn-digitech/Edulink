import "server-only";
import type { ComplaintPerson } from "@edulink/contracts";
import { quorumOf, ruleOf } from "./committee-rules";
import { seatsOf, sitOn } from "./committee-meetings";
import { sittingOnGrievances } from "./committee-members";
import { dateKeyInZone, todayKey } from "./dates";
import { db } from "./db";
import { readJson } from "./json";

/**
 * WHO READS AND WORKS AN ORDINARY COMPLAINT (UGC 2023, regulations 5 and 8; 24 December 2026). The student says whom it is
 * about (`Grievance.againstIdsJson`), and nobody named reads or writes anything of it, the principal and the office
 * included. The confirmed, sitting members of the grievance committee who are not named work it and decide it. While the
 * student has not said, or fewer members are free than a report takes, the office and the principal decide as before: else
 * nobody could. Asked afresh on every request, so a member who left opens nothing from that minute.
 */
type Tx = typeof db;
/** The columns that who may read it hangs on. */
export const ABOUT = { id: true, filedAt: true, againstIdsJson: true, by: { select: { userId: true } } } as const;
type Row = { id: string; filedAt: Date; againstIdsJson: string | null; by: { userId: string } | null };
type Free = Awaited<ReturnType<typeof sittingOnGrievances>>;
export type Bench = {
  /** Whether the student has said whom it is about. */
  asked: boolean;
  /** The accounts of those it is about. */
  named: ReadonlySet<string>;
  /** The names of those it is about. */
  names: string[];
  /** The committee's members free to act on it. */
  free: Free;
  /** Whether the committee decides it: enough of its members, those entered by name counted, could sit today for a report. Else the office and the principal do. */
  decides: boolean;
};

export const againstOf = (g: { againstIdsJson: string | null }): string[] => readJson<string[]>(g.againstIdsJson, []);

/** Persons and not posts: whoever is named under one post is shut out under every other, and under an account joined to theirs since. */
async function accounts(schoolId: string, rows: readonly { againstIdsJson: string | null }[], client: Tx) {
  const ids = [...new Set(rows.flatMap(againstOf))];
  const found = ids.length ? await client.membership.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, userId: true, user: { select: { name: true, mergedIntoUserId: true } } } }) : [];
  return new Map(found.map((m) => [m.id, { name: m.user.name, users: [m.userId, m.user.mergedIntoUserId].filter((x): x is string => x !== null) }]));
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The members who sit today without an account: they work no complaint here, and are entered as having sat. */
async function sittingByName(schoolId: string, now: Date, client: Tx) {
  const today = todayKey((await client.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata", now);
  return client.committeeMember.findMany({ where: { schoolId, committee: { kind: "GRIEVANCE" }, membershipId: null, AND: [{ OR: [{ joinedOn: null }, { joinedOn: { lte: today } }] }, { OR: [{ termEndsOn: null }, { termEndsOn: { gte: today } }] }, { OR: [{ leftAt: null }, { leftAt: { gt: now } }] }] }, select: { name: true, seat: true } });
}

export async function benchesOf(schoolId: string, rows: readonly Row[], now: Date = new Date(), client: Tx = db): Promise<Map<string, Bench>> {
  if (rows.length === 0) return new Map();
  const [people, sitting] = [await accounts(schoolId, rows, client), await sittingOnGrievances(schoolId, now, client)];
  const byName = sitting.length ? await sittingByName(schoolId, now, client) : [];
  return new Map(
    rows.map((g) => {
      const about = againstOf(g).flatMap((id) => people.get(id) ?? []);
      const named = new Set(about.flatMap((p) => p.users));
      // Nobody it is about chooses who judges it: a member whom one of them confirmed after it came in does not work it.
      const chosen = (m: Free[number]) => m.confirmedByUserId !== null && named.has(m.confirmedByUserId) && m.confirmedAt >= g.filedAt;
      const free = g.againstIdsJson === null ? [] : sitting.filter((m) => !named.has(m.userId) && m.userId !== g.by?.userId && !chosen(m));
      const names = [...new Set(about.map((p) => p.name))];
      return [g.id, { asked: g.againstIdsJson !== null, named, names, free, decides: free.length > 0 && enough([...free, ...byName.filter((m) => !names.some((n) => sameName(n, m.name)))]) }];
    }),
  );
}

/** Of these complaints, those that are about this person. */
export async function complaintsAbout(of: { schoolId: string; userId: string }, ids: readonly string[]): Promise<Set<string>> {
  const rows = ids.length ? await db.grievance.findMany({ where: { schoolId: of.schoolId, id: { in: [...ids] }, AND: [{ againstIdsJson: { not: null } }, { againstIdsJson: { not: "[]" } }] }, select: { id: true, againstIdsJson: true } }) : [];
  const people = await accounts(of.schoolId, rows, db);
  return new Set(rows.filter((g) => againstOf(g).some((id) => people.get(id)?.users.includes(of.userId))).map((g) => g.id));
}

/** Whether this person reads the paper that came with an ordinary complaint: a member who works it, or the office and the head where it is not about them. Null: no ordinary complaint holds it. */
export async function readsComplaintPaper(of: { schoolId: string; userId: string; membershipId: string; role: string }, fileId: string): Promise<boolean | null> {
  const rows = await db.grievance.findMany({ where: { schoolId: of.schoolId, fileId, committeeKind: "GRIEVANCE" }, select: { ...ABOUT } });
  if (rows.length === 0) return null;
  return [...(await benchesOf(of.schoolId, rows)).values()].every((b) => !b.named.has(of.userId) && (of.role === "ADMIN" || of.role === "PRINCIPAL" || b.free.some((m) => m.membershipId === of.membershipId)));
}

/** Whom the form of an ordinary complaint asks about: everybody at the college who reads it, or could come to; one person once, and never the reader. */
export async function peopleAsked(schoolId: string, reader: { userId: string }, now: Date = new Date()): Promise<ComplaintPerson[]> {
  const zone = (await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
  const today = todayKey(zone, now);
  const here = { status: "ACTIVE", leftAt: null, user: { isSuperuser: false } };
  const person = { id: true, userId: true, role: true, user: { select: { name: true, preferredName: true } } } as const;
  const [posts, members, sitting] = [
    await db.membership.findMany({ where: { schoolId, ...here, role: { in: ["PRINCIPAL", "ADMIN", "IQAC"] } }, orderBy: [{ joinedAt: "asc" }, { id: "asc" }], select: person }),
    await db.committeeMember.findMany({ where: { schoolId, committee: { kind: "GRIEVANCE" }, membershipId: { not: null }, member: here, AND: [{ OR: [{ leftAt: null }, { leftAt: { gt: now } }] }, { OR: [{ termEndsOn: null }, { termEndsOn: { gte: today } }] }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { member: { select: person } } }),
    new Set((await sittingOnGrievances(schoolId, now)).map((m) => m.userId)),
  ];
  const as = (role: string, post: string) => posts.filter((m) => m.role === role).map((m) => ({ m, post }));
  const out = new Map<string, ComplaintPerson>();
  for (const { m, post } of [...as("PRINCIPAL", "PRINCIPAL"), ...members.flatMap((r) => (r.member ? [{ m: r.member, post: "COMMITTEE" }] : [])), ...as("ADMIN", "OFFICE"), ...as("IQAC", "CELL")])
    if (m.userId !== reader.userId && !out.has(m.userId)) out.set(m.userId, { membershipId: m.id, name: m.user.preferredName || m.user.name, post, reads: m.role === "PRINCIPAL" || m.role === "ADMIN" || sitting.has(m.userId) });
  return [...out.values()];
}

/* Who sat ----------------------------------------------------------------------- */

/** The grievance committee's rule: how many must sit, whoever is a special invitee not counted. */
const RULE = ruleOf("GRIEVANCE", { kind: "COLLEGE", region: null, ownership: null, departments: 0 });
export const NEEDED = quorumOf(RULE, [])?.needed ?? 1;
/** A person who holds two seats sits once. */
export const enough = (sat: readonly { seat: string; name: string; userId?: string | null }[]): boolean => {
  const each = [...new Map(sat.map((m) => [m.userId ?? m.name.trim().toLowerCase(), m])).values()];
  return (quorumOf(RULE, each)?.counted.length ?? each.length) >= NEEDED;
};

/** Every member of the committee there has been, with an account or without, for complaint after complaint. An account that the principal has not confirmed sits on none. */
export async function membersToSit(schoolId: string, zone: string, client: Tx = db) {
  const committees = await client.committee.findMany({ where: { schoolId, kind: "GRIEVANCE" }, orderBy: { id: "asc" }, select: { id: true, kind: true, membersJson: true, termFrom: true, termTo: true } });
  const seats = [...(await seatsOf(schoolId, committees, zone, client)).values()].flat();
  const rows = await client.committeeMember.findMany({ where: { schoolId, committeeId: { in: committees.map((c) => c.id) }, OR: [{ membershipId: null }, { confirmedAt: { not: null } }] }, select: { id: true, confirmedAt: true, confirmedByUserId: true } });
  const known = new Map(rows.map((r) => [r.id, r]));
  /** Who could sit on this complaint on any day of these. */
  return (g: { filedAt: Date }, b: Bench, from: string, to: string) =>
    seats.filter((s) => {
      const r = known.get(s.id);
      if (!r || (s.userId && b.named.has(s.userId)) || (!s.userId && b.names.some((n) => sameName(n, s.name)))) return false;
      if (r.confirmedAt && r.confirmedByUserId && b.named.has(r.confirmedByUserId) && r.confirmedAt >= g.filedAt) return false;
      return (!s.from || s.from <= to) && (!s.to || s.to >= from) && (from !== to || sitOn([s], to, dateKeyInZone(new Date(), zone)).length > 0);
    });
}

/** The names of those who sat, by their place on the list. */
export async function satNames(schoolId: string, steps: readonly { membersJson: string }[], client: Tx = db): Promise<Map<string, string>> {
  const ids = [...new Set(steps.flatMap((s) => readJson<string[]>(s.membersJson, [])))];
  return new Map(ids.length ? (await client.committeeMember.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, name: true } })).map((m) => [m.id, m.name]) : []);
}
