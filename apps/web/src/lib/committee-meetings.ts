import "server-only";
import { createHash } from "node:crypto";
import type { z } from "zod";
import type { committeeMeetingChangeSchema, committeeMeetingSaveSchema } from "@edulink/contracts";
import { academicYearOf } from "@edulink/contracts";
import { db } from "./db";
import { holdersOf, lockYears } from "./closed-records";
import { collegeFacts, quorumOf, ruleOf } from "./committee-rules";
import { isCaseCommittee, sittingMembers } from "./committee-members";
import { dateKeyInZone, todayKey } from "./dates";
import { readJson, readJsonArray } from "./json";
import { noticeDate } from "./notice-dates";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";

/**
 * A COMMITTEE'S MEETING (24 December 2026): called with a notice, or held and minuted. What was on the agenda, who came,
 * whether enough members came and what was decided stand in `CommitteeMeeting.recordJson`; of the internal and the
 * anti-ragging committee it is as closed as their minutes, and their notice says the day, the hour and the place alone.
 * Only a meeting with `state` null was held: whoever counts, prints or cites meetings asks for that.
 */

type Tx = typeof db;
type RecordIn = Pick<z.infer<typeof committeeMeetingSaveSchema> & z.infer<typeof committeeMeetingChangeSchema>, "time" | "place" | "agenda" | "present" | "others" | "quorumNeeded" | "decisions" | "calledOffWhy">;
export type MeetingRecord = {
  time?: string;
  place?: string;
  agenda?: string[];
  /** `memberId` is null for somebody who came and is not a member. */
  present?: { memberId: string | null; name: string }[];
  quorum?: { needed: number; met: boolean };
  decisions?: { text: string; who: string; by?: string; doneOn?: string }[];
  calledOffWhy?: string;
};
export type MeetingRow = { id: string; at: string; state: string | null; noticeOn: string | null; minutesFileId: string | null; actionTaken: string; recordJson: string | null };
export const MEETING_ROW = { id: true, at: true, state: true, noticeOn: true, minutesFileId: true, actionTaken: true, recordJson: true } as const;
/** The meetings held of one committee that its list gives; with them go those called or called off, and the older ones with a decision still to be done. */
export const MEETINGS_SHOWN = 50;
/**
 * The meetings that the list of the committees gives, the newest first, and how many earlier ones each committee has
 * beyond them: a college of thirty committees and twenty years has six thousand, each with its record. `all`: this
 * committee's are given to the first.
 */
export async function meetingsShown(schoolId: string, committeeIds: readonly string[], all?: string): Promise<{ shown: Map<string, MeetingRow[]>; earlier: Map<string, number> }> {
  const shown = new Map<string, MeetingRow[]>();
  if (committeeIds.length === 0) return { shown, earlier: new Map() };
  const ids = [...committeeIds];
  const picked = await db.$tenantTransaction(async (raw) =>
    (raw as unknown as Tx).$queryRaw<{ id: string; committeeId: string; held: number }[]>`
      SELECT "id", "committeeId", "held" FROM (
        SELECT "id", "committeeId", "state", "recordJson",
               ROW_NUMBER() OVER (PARTITION BY "committeeId", "state" IS NULL ORDER BY "at" DESC, "createdAt" DESC, "id") AS nth,
               (COUNT(*) FILTER (WHERE "state" IS NULL) OVER (PARTITION BY "committeeId"))::int AS held
        FROM "CommitteeMeeting" WHERE "schoolId" = ${schoolId} AND "committeeId" = ANY(${ids})
      ) m
      WHERE nth <= ${MEETINGS_SHOWN} OR "state" IS NOT NULL OR "committeeId" = ${all ?? ""}
         OR ("recordJson" LIKE '%"decisions"%' AND EXISTS (SELECT 1 FROM jsonb_array_elements("recordJson"::jsonb -> 'decisions') d WHERE d ->> 'doneOn' IS NULL))`,
  );
  const rows = await db.committeeMeeting.findMany({ where: { schoolId, id: { in: picked.map((p) => p.id) } }, orderBy: [{ at: "desc" }, { createdAt: "desc" }, { id: "asc" }], select: { ...MEETING_ROW, committeeId: true } });
  for (const { committeeId, ...m } of rows) shown.set(committeeId, [...(shown.get(committeeId) ?? []), m]);
  const given = (id: string) => (shown.get(id) ?? []).filter((m) => m.state === null).length;
  return { shown, earlier: new Map(picked.map((p) => [p.committeeId, Math.max(0, p.held - given(p.committeeId))])) };
}

export const recordOf = (m: Pick<MeetingRow, "recordJson">): MeetingRecord => readJson<MeetingRecord>(m.recordJson, {});
export const meetingVersion = (m: Omit<MeetingRow, "id" | "noticeOn">): string => createHash("sha256").update(JSON.stringify([m.at, m.state, m.minutesFileId, m.actionTaken, m.recordJson])).digest("hex").slice(0, 24);

/* Who sits on the day ---------------------------------------------------------- */

/** `id` is CommitteeMember.id; of the student council, and of a list from before the rows, the membership's or the place on the list. */
type Seat = { id: string; name: string; seat: string; userId: string | null; from: string | null; to: string | null; /** An account that has stopped without a day: it sits at no meeting to come. */ stopped: boolean };
type Committee = { id: string; kind: string; membersJson: string; termFrom: string | null; termTo: string | null };

/** Everybody who was ever on these committees, each with the first and the last day of the seat. */
export async function seatsOf(schoolId: string, committees: readonly Committee[], zone: string, client: Tx = db): Promise<Map<string, Seat[]>> {
  const rows = await client.committeeMember.findMany({ where: { schoolId, committeeId: { in: committees.map((c) => c.id) } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, committeeId: true, name: true, seat: true, joinedOn: true, termEndsOn: true, leftAt: true, member: { select: { userId: true, status: true, leftAt: true } } } });
  const out = new Map<string, Seat[]>();
  const add = (id: string, s: Seat) => out.set(id, [...(out.get(id) ?? []), s]);
  for (const r of rows) {
    const to = [r.termEndsOn, ...[r.leftAt, r.member?.leftAt ?? null].map((d) => (d ? dateKeyInZone(d, zone) : null))].filter((d): d is string => d !== null).sort()[0] ?? null;
    add(r.committeeId, { id: r.id, name: r.name, seat: r.seat, userId: r.member?.userId ?? null, from: r.joinedOn, to, stopped: r.member !== null && r.member.status !== "ACTIVE" });
  }
  const old = committees.filter((c) => !out.has(c.id)).map((c) => ({ c, list: readJsonArray<{ name?: string; membershipId?: string | null }>(c.membersJson) }));
  const named = old.flatMap((o) => o.list.flatMap((m) => (m.membershipId ? [m.membershipId] : [])));
  const accounts = new Map(named.length ? (await client.membership.findMany({ where: { schoolId, id: { in: named } }, select: { id: true, userId: true, status: true, leftAt: true } })).map((m) => [m.id, m]) : []);
  for (const { c, list } of old)
    list.forEach((m, i) => {
      if (!m.name?.trim()) return;
      const a = m.membershipId ? accounts.get(m.membershipId) : undefined;
      const left = a?.leftAt ? dateKeyInZone(a.leftAt, zone) : null;
      add(c.id, { id: a?.id ?? `#${i}`, name: m.name.trim(), seat: "MEMBER", userId: a?.userId ?? null, from: c.termFrom, to: [left, c.termTo].filter((d): d is string => d !== null).sort()[0] ?? null, stopped: a !== undefined && a.status !== "ACTIVE" });
    });
  return out;
}
export const sitOn = (seats: readonly Seat[], day: string, today: string): Seat[] => seats.filter((s) => (!s.from || s.from <= day) && (!s.to || s.to >= day) && !(s.stopped && day >= today));

/* Reading ---------------------------------------------------------------------- */

type Reader = { seats: readonly Seat[]; rule: ReturnType<typeof ruleOf>; today: string; /** What was decided is kept from this reader. */ shut: boolean; keeps: boolean };

/** A meeting as the page and the door give it. */
export function meetingView(m: MeetingRow, { seats, rule, today, shut, keeps }: Reader) {
  if (shut) return { id: m.id, at: m.at, minutesFileId: null, actionTaken: "" };
  const r = recordOf(m);
  const present = (r.present ?? []).flatMap((p) => (p.memberId ? [{ memberId: p.memberId, name: p.name }] : []));
  const others = (r.present ?? []).flatMap((p) => (p.memberId ? [] : [p.name]));
  return {
    id: m.id,
    at: m.at,
    minutesFileId: m.minutesFileId,
    actionTaken: m.actionTaken,
    ...(r.time ? { time: r.time } : {}),
    ...(r.place ? { place: r.place } : {}),
    ...(r.agenda?.length ? { agenda: r.agenda } : {}),
    ...(present.length ? { present } : {}),
    ...(others.length ? { others } : {}),
    ...(r.quorum && present.length ? { quorum: { ...r.quorum, came: counted(rule, seats, present).length } } : {}),
    ...(r.decisions?.length ? { decisions: r.decisions.map((d) => ({ text: d.text, who: d.who, by: d.by ?? null, doneOn: d.doneOn ?? null })) } : {}),
    noticeOn: m.noticeOn,
    ...(keeps ? { version: meetingVersion(m), sat: sitOn(seats, m.at, today).map(({ id, name, seat }) => ({ id, name, seat })) } : {}),
  };
}
/** Of those who came, the members whom the rule counts for the quorum. */
function counted(rule: Reader["rule"], seats: readonly Seat[], present: readonly { memberId: string }[]) {
  const came = present.map((p) => ({ seat: seats.find((s) => s.id === p.memberId)?.seat ?? "MEMBER" }));
  return quorumOf(rule, came)?.counted ?? came;
}

/* Writing ---------------------------------------------------------------------- */

/** What the record holds after this write: a part that was not sent stays as it was. */
export function recordAfter(was: MeetingRecord, input: RecordIn, { seats, rule, at, today }: { seats: readonly Seat[]; rule: Reader["rule"]; at: string; today: string }): MeetingRecord {
  const sat = sitOn(seats, at, today);
  const members = (was.present ?? []).filter((p) => p.memberId !== null);
  const others = (was.present ?? []).filter((p) => p.memberId === null);
  const came = input.present === undefined ? members : [...new Set(input.present)].map((id) => {
    const found = sat.find((s) => s.id === id)?.name ?? members.find((p) => p.memberId === id)?.name;
    if (found === undefined) throw new RuleRefusal("iqac.refuseNotSitting", 422, undefined, "present");
    return { memberId: id, name: found };
  });
  const present = [...came, ...(input.others === undefined ? others : input.others.map((name) => ({ memberId: null, name })))];
  // Where a rule says how many must come, nobody types another number.
  const ruled = quorumOf(rule, sat);
  const needed = ruled ? ruled.needed : input.quorumNeeded === undefined ? was.quorum?.needed : (input.quorumNeeded ?? undefined);
  if (!ruled && input.quorumNeeded && came.length === 0) throw new RuleRefusal("iqac.refuseQuorumAlone", 422, undefined, "quorumNeeded");
  const n = counted(rule, seats, came.map((p) => ({ memberId: p.memberId! }))).length;
  const ahead = input.decisions?.findIndex((d) => d.doneOn !== null && d.doneOn > today) ?? -1;
  if (ahead >= 0) throw new RuleRefusal("approvals.refuseAhead", 422, undefined, `decisions.${ahead}.doneOn`);
  const decisions = input.decisions === undefined ? was.decisions : input.decisions.map((d) => ({ text: d.text, who: d.who, ...(d.by ? { by: d.by } : {}), ...(d.doneOn ? { doneOn: d.doneOn } : {}) }));
  const [time, place, agenda, calledOffWhy] = [input.time === undefined ? was.time : (input.time ?? undefined), input.place ?? was.place, input.agenda ?? was.agenda, input.calledOffWhy ?? was.calledOffWhy];
  return {
    ...(time ? { time } : {}),
    ...(place ? { place } : {}),
    ...(agenda?.length ? { agenda } : {}),
    ...(present.length ? { present } : {}),
    ...(needed && came.length ? { quorum: { needed, met: n >= needed } } : {}),
    ...(decisions?.length ? { decisions } : {}),
    ...(calledOffWhy ? { calledOffWhy } : {}),
  };
}
export const recordText = (r: MeetingRecord): string | null => (Object.keys(r).length ? JSON.stringify(r) : null);

/** A notice says when and where, and, but for the two that work cases, what about. */
export function assertCallable(kind: string, at: string, r: MeetingRecord, today: string): void {
  if (at < today) throw new RuleRefusal("iqac.refuseCallPast", 422, undefined, "at");
  if (!r.time) throw new RuleRefusal("iqac.refuseCallTime", 422, undefined, "time");
  if (!r.place) throw new RuleRefusal("iqac.refuseCallPlace", 422, undefined, "place");
  if (!r.agenda?.length && !isCaseCommittee(kind)) throw new RuleRefusal("iqac.refuseCallAgenda", 422, undefined, "agenda");
}

/** The kinds whose meetings a yearly report or a self-study prints or counts (aqar-part-a.ts, iqac-facts/governance.ts and committees.ts). */
const COUNTED: ReadonlySet<string> = new Set(["IQAC", "GRIEVANCE", "ANTI_RAGGING", "ICC"]);
/** A meeting on record keeps its day while such a paper, made since it was written down, is with the principal, signed or filed. Under the lock that sending the paper takes. */
export async function meetingDaysOpen(tx: Tx, schoolId: string, kind: string, days: readonly string[], writtenAt: Date): Promise<void> {
  if (!COUNTED.has(kind)) return;
  await lockYears(tx, schoolId, days.map(academicYearOf));
  const holders = await holdersOf(schoolId, tx);
  for (const day of days) {
    const [h] = holders(day, writtenAt);
    if (h) throw new RuleRefusal("iqac.refuseMeetingCounted", 409, { year: h.kind === "AQAR" ? h.year : h.years });
  }
}

/** What the writers need to know of a committee: who sits on it and what its rule says. */
export async function meetingGround(schoolId: string, committeeId: string, zone: string, client: Tx = db): Promise<{ seats: Seat[]; rule: Reader["rule"]; today: string }> {
  const c = await client.committee.findUniqueOrThrow({ where: { id: committeeId }, select: { id: true, kind: true, membersJson: true, termFrom: true, termTo: true } });
  return { seats: (await seatsOf(schoolId, [c], zone, client)).get(c.id) ?? [], rule: ruleOf(c.kind, await collegeFacts(schoolId, client)), today: todayKey(zone) };
}

/** The accounts a notice of the day's meeting goes to: of each member who sits then, but for whoever sends it. */
export const toldOf = (seats: readonly Seat[], at: string, today: string, by: string): Set<string> => new Set(sitOn(seats, at, today).flatMap((s) => (s.userId && s.userId !== by ? [s.userId] : [])));
/** Why nobody was told of a called meeting; null where somebody was, whoever sits now: a member told of it may have left since. `noticeOn` is left empty where a notice had nobody to go to. */
export function whyNobodyTold(seats: readonly Seat[], m: Pick<MeetingRow, "at" | "noticeOn">, today: string): "NO_MEMBER" | "NO_ACCOUNT" | "NO_OTHER" | null {
  if (m.noticeOn) return null;
  const sit = sitOn(seats, m.at, today);
  if (sit.length === 0) return "NO_MEMBER";
  return sit.some((s) => s.userId) ? "NO_OTHER" : "NO_ACCOUNT";
}

/** The members who sit on the day hear that they are called, that the call has changed, or that it is off: each with an account here, once; the page names the rest. */
export async function tellOfMeeting(actor: { schoolId: string; userId: string }, c: { kind: string; name: string }, seats: readonly Seat[], what: "Called" | "Moved" | "Off", m: { at: string; record: MeetingRecord }, today: string): Promise<void> {
  const works = isCaseCommittee(c.kind);
  const page = works ? new Set((await sittingMembers(actor.schoolId, c.kind as "ICC" | "ANTI_RAGGING")).map((s) => s.userId)) : new Set<string>();
  const { time = "", place = "", agenda = [], calledOffWhy = "" } = m.record;
  for (const userId of toldOf(seats, m.at, today, actor.userId))
    await notify({
      userId,
      schoolId: actor.schoolId,
      kind: "SYSTEM",
      titleKey: `iqac.notifyMeeting${what}`,
      titleVars: { name: c.name, date: noticeDate(m.at, "plain"), time },
      ...(what === "Off" ? { body: works ? "" : calledOffWhy } : works ? { bodyKey: "iqac.notifyMeetingPlace" as const, bodyVars: { place } } : { bodyKey: "iqac.notifyMeetingAgenda" as const, bodyVars: { place, agenda: agenda.map((a, i) => `${i + 1}. ${a}`).join(" ") } }),
      ...(page.has(userId) ? { url: "/admin/committees" } : {}),
    });
}
