import "server-only";
import type { ReadingRoomDay, ReadingRoomVisitView } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { assertModuleOn } from "./modules";
import { dateKeyInZone, formatDateKey, isDateKey, todayKey, zonedStartOfDay } from "./dates";
import { isCollegeKind } from "./institution";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";

/**
 * THE READING-ROOM REGISTER (risks batch 5A, 5 October 2026; module LIBRARY,
 * migration 20261005230102_reading_room).
 *
 * WHO. The desk — the LIBRARIAN and the office (ADMIN) — signs a reader in
 * and out; the head (PRINCIPAL) reads the day report. A reader is a member of
 * the school who may borrow: a student or a member of staff (the library's
 * own MEMBER_ROLES), found by their library card number, their student code
 * or the membership the desk picked from the member search.
 *
 * ONE OPEN VISIT PER PERSON, held by `scan`, the one writer of
 * ReadingRoomVisit: it takes a transaction lock on the reader before it looks,
 * so two presses at once sign a reader in once. Signing in a reader already
 * inside answers the open visit as it stands; signing out a reader who is not
 * inside is refused 409. A visit is filed under the school-zone day it began;
 * a visit never signed out stays open and the day report says so — nothing
 * closes it behind the desk's back.
 *
 * A VISIT LEFT OPEN ON AN EARLIER DAY, at a college (EXTRA-C07), does not
 * stand in the way of the next one: signing in records today's visit and says
 * which day is still open, and the desk closes that one with the time the
 * reader left, on its own day. "Now" closes an earlier day's visit only for a
 * reader who stayed past midnight (NIGHT_STAY_MS).
 */

const DESK: readonly Role[] = ["LIBRARIAN", "ADMIN"];
const DESK_READ: readonly Role[] = ["LIBRARIAN", "ADMIN", "PRINCIPAL"];
/** The library's borrowers (library.ts MEMBER_ROLES): the pupil and every member of staff. */
const READER_ROLES: readonly Role[] = ["STUDENT", "TEACHER", "ADMIN", "PRINCIPAL", "LIBRARIAN", "WARDEN", "DRIVER", "FACULTY", "HOD", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS"];
type Tx = typeof db;
type Desk = { schoolId: string; userId: string; role: Role; timeZone: string; college: boolean };
/** How long after coming in an earlier day's visit still reads as one stay past midnight; later, the sign-out was forgotten. */
const NIGHT_STAY_MS = 12 * 60 * 60_000;
const dayOf = (dayKey: string) => formatDateKey(dayKey, { day: "2-digit", month: "2-digit", year: "numeric" });

async function deskOf(ctx: ActiveContext, mode: "write" | "read"): Promise<Desk> {
  const roles = mode === "write" ? DESK : DESK_READ;
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "LIBRARY");
  const school = await db.school.findUnique({ where: { id: ctx.schoolId }, select: { timezone: true, kind: true } });
  return { schoolId: ctx.schoolId, userId: ctx.user.id, role: ctx.role, timeZone: school?.timezone ?? "Asia/Kolkata", college: isCollegeKind(school?.kind ?? "SCHOOL") };
}

const READER = { id: true, role: true, user: { select: { name: true, preferredName: true } }, enrollments: { where: { status: "ACTIVE" as const }, select: { class: { select: { name: true } } }, take: 1 } } as const;
type ReaderRow = { id: string; role: string; user: { name: string; preferredName: string | null }; enrollments: { class: { name: string } }[] };

/** The reader the desk named, at this school, as a borrower may be; otherwise 404. */
async function readerOf(schoolId: string, by: { membershipId?: string; code?: string }): Promise<ReaderRow> {
  let membershipId = by.membershipId ?? null;
  if (!membershipId && by.code) {
    const code = by.code.trim();
    const card = await db.libraryMember.findFirst({ where: { schoolId, cardNumber: code.toUpperCase() }, select: { membershipId: true } });
    membershipId = card?.membershipId ?? (await db.membership.findFirst({ where: { schoolId, studentCode: { equals: code, mode: "insensitive" }, status: "ACTIVE" }, select: { id: true } }))?.id ?? null;
  }
  const reader = membershipId ? await db.membership.findFirst({ where: { id: membershipId, schoolId, status: "ACTIVE", role: { in: [...READER_ROLES] } }, select: READER }) : null;
  if (!reader) throw new AccessError("readingRoom.refuseNoReader", "NOT_FOUND");
  return reader;
}

const minutesBetween = (from: Date, to: Date) => Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));

function viewOf(v: { id: string; membershipId: string; dayKey: string; inAt: Date; outAt: Date | null }, reader: ReaderRow, now: Date): ReadingRoomVisitView {
  return {
    id: v.id,
    membershipId: v.membershipId,
    name: reader.user.preferredName ?? reader.user.name,
    kind: reader.role === "STUDENT" ? "STUDENT" : "STAFF",
    className: reader.enrollments[0]?.class.name ?? null,
    dayKey: v.dayKey,
    inAt: v.inAt.toISOString(),
    outAt: v.outAt?.toISOString() ?? null,
    minutes: minutesBetween(v.inAt, v.outAt ?? now),
  };
}

const VISIT = { id: true, membershipId: true, dayKey: true, inAt: true, outAt: true } as const;

/** Sign a reader in or out: the register's one writer. `day` with `outTime` ("HH:MM", the school's clock) closes that day's forgotten visit. */
export async function scanReader(
  ctx: ActiveContext,
  input: { action: "IN" | "OUT"; membershipId?: string; code?: string; day?: string; outTime?: string },
  now: Date = new Date(),
): Promise<{ visit: ReadingRoomVisitView; changed: boolean; earlierOpenDay?: string }> {
  const desk = await deskOf(ctx, "write");
  const reader = await readerOf(desk.schoolId, input);
  const today = dateKeyInZone(now, desk.timeZone);
  const result = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    // One reader's visits are decided one press at a time.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`reading-room:${reader.id}`}))`;
    const allOpen = await tx.readingRoomVisit.findMany({ where: { schoolId: desk.schoolId, membershipId: reader.id, outAt: null }, orderBy: { inAt: "desc" }, take: 100, select: VISIT });
    // The visit this press is about: at a college today's own, an earlier day's being another visit.
    const open = desk.college ? allOpen.find((v) => v.dayKey === today) : allOpen[0];
    const close = async (visitId: string, outAt: Date) => ({ row: await tx.readingRoomVisit.update({ where: { id: visitId }, data: { outAt, outByUserId: desk.userId }, select: VISIT }), changed: true, earlierOpenDay: undefined });
    if (input.action === "IN") {
      const earlierOpenDay = desk.college ? allOpen.find((v) => v.dayKey < today)?.dayKey : undefined;
      if (open) return { row: open, changed: false, earlierOpenDay };
      const row = await tx.readingRoomVisit.create({ data: { schoolId: desk.schoolId, membershipId: reader.id, dayKey: today, inAt: now, inByUserId: desk.userId }, select: VISIT });
      return { row, changed: true, earlierOpenDay };
    }
    if (desk.college && input.day && input.outTime) {
      const forgotten = allOpen.find((v) => v.dayKey === input.day);
      if (!forgotten) throw new RuleRefusal("readingRoom.refuseNotIn", 409, undefined, "code");
      const [hours, minutes] = input.outTime.split(":").map(Number);
      const outAt = new Date(zonedStartOfDay(input.day, desk.timeZone).getTime() + (hours! * 60 + minutes!) * 60_000);
      if (outAt < forgotten.inAt || outAt > now) throw new RuleRefusal("readingRoom.refuseOutTime", 422, undefined, "outTime");
      return close(forgotten.id, outAt);
    }
    if (open) return close(open.id, now);
    const earlier = desk.college ? allOpen[0] : undefined;
    if (!earlier) throw new RuleRefusal("readingRoom.refuseNotIn", 409, undefined, "code");
    const cameAgain = await tx.readingRoomVisit.count({ where: { schoolId: desk.schoolId, membershipId: reader.id, inAt: { gt: earlier.inAt } } });
    if (cameAgain > 0 || now.getTime() - earlier.inAt.getTime() > NIGHT_STAY_MS) throw new RuleRefusal("readingRoom.refuseEarlierVisit", 409, { day: dayOf(earlier.dayKey) }, "code");
    return close(earlier.id, now);
  });
  if (result.changed) {
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: input.action === "IN" ? "library.readingRoom.in" : "library.readingRoom.out", targetType: "ReadingRoomVisit", targetId: result.row.id, meta: { membershipId: reader.id, dayKey: result.row.dayKey, ...(input.action === "OUT" && input.outTime ? { outTime: input.outTime } : {}) } });
  }
  return { visit: viewOf(result.row, reader, now), changed: result.changed, ...(result.earlierOpenDay ? { earlierOpenDay: result.earlierOpenDay } : {}) };
}

/**
 * The librarian's day report: every visit begun that day, newest first, who
 * is inside (today) or never signed out (a past day), readers by kind, the
 * average stay of the visits that ended, and the hour most readers came in.
 */
export async function readingRoomDay(ctx: ActiveContext, day?: string, now: Date = new Date()): Promise<ReadingRoomDay> {
  const desk = await deskOf(ctx, "read");
  const today = todayKey(desk.timeZone, now);
  if (day !== undefined && (!isDateKey(day) || day > today)) throw new RuleRefusal("readingRoom.refuseDay", 422, undefined, "day");
  const dayKey = day ?? today;
  const rows = await db.readingRoomVisit.findMany({ where: { schoolId: desk.schoolId, dayKey }, orderBy: { inAt: "desc" }, take: 2000, select: { id: true, membershipId: true, dayKey: true, inAt: true, outAt: true, reader: { select: READER } } });
  const visits = rows.map((r) => viewOf(r, r.reader, now));
  const ended = visits.filter((v) => v.outAt !== null);
  const readers = new Map(visits.map((v) => [v.membershipId, v.kind]));
  const start = zonedStartOfDay(dayKey, desk.timeZone).getTime();
  const perHour = new Map<number, number>();
  for (const r of rows) {
    const hour = Math.min(23, Math.max(0, Math.floor((r.inAt.getTime() - start) / 3_600_000)));
    perHour.set(hour, (perHour.get(hour) ?? 0) + 1);
  }
  let busiestHour: number | null = null;
  for (const [hour, n] of [...perHour.entries()].sort((a, b) => a[0] - b[0])) if (busiestHour === null || n > (perHour.get(busiestHour) ?? 0)) busiestHour = hour;
  return {
    dayKey,
    today: dayKey === today,
    visits,
    inside: visits.filter((v) => v.outAt === null).length,
    readers: readers.size,
    students: [...readers.values()].filter((k) => k === "STUDENT").length,
    staff: [...readers.values()].filter((k) => k === "STAFF").length,
    averageMinutes: ended.length ? Math.round(ended.reduce((a, v) => a + v.minutes, 0) / ended.length) : null,
    busiestHour,
    canRecord: DESK.includes(desk.role),
    ...(desk.college && dayKey !== today ? { askOutTime: true } : {}),
  };
}

/** One reader's visits on one day, and who they are here. */
export type DayReader = { dayKey: string; membershipId: string; role: string; visits: number };

/** A span's visits by day and reader, and the day of the first visit ever recorded (null while there is none). For counts: no name is read. */
export async function visitsOf(schoolId: string, from: string, to: string): Promise<{ rows: DayReader[]; recordedFrom: string | null }> {
  const [grouped, first] = await Promise.all([
    db.readingRoomVisit.groupBy({ by: ["dayKey", "membershipId"], where: { schoolId, dayKey: { gte: from, lte: to } }, _count: { _all: true } }),
    db.readingRoomVisit.findFirst({ where: { schoolId }, orderBy: [{ dayKey: "asc" }, { id: "asc" }], select: { dayKey: true } }),
  ]);
  const people = grouped.length ? await db.membership.findMany({ where: { schoolId, readingRoomVisits: { some: { dayKey: { gte: from, lte: to } } } }, select: { id: true, role: true } }) : [];
  const roleOf = new Map(people.map((p) => [p.id, p.role as string]));
  return { rows: grouped.map((g) => ({ dayKey: g.dayKey, membershipId: g.membershipId, role: roleOf.get(g.membershipId) ?? "", visits: g._count._all })), recordedFrom: first?.dayKey ?? null };
}

/** Visits, the days with one, and the different readers of such a day on average, to one decimal. */
export function usedIn(rows: readonly DayReader[]) {
  const sum = (of: readonly DayReader[]) => of.reduce((n, r) => n + r.visits, 0);
  const days = new Set(rows.map((r) => r.dayKey)).size;
  const studentVisits = sum(rows.filter((r) => r.role === "STUDENT"));
  // One line is one reader on one day, so the lines are the readers of every day added up.
  return { visits: sum(rows), days, daysReaders: rows.length, readersADay: days ? Math.round((rows.length / days) * 10) / 10 : null, studentVisits, staffVisits: sum(rows) - studentVisits };
}
