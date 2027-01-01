import "server-only";
import {
  AICTE_OTHER_AREAS,
  AICTE_ROOM_FIELDS,
  AICTE_ROOM_TABLE_SEATS,
  aicteCategoryX,
  aicteNormsCover,
  aicteRoomsHeld,
  aicteRoomsNeeded,
  aicteRoomsOfCourse,
  PROGRAMME_LEVELS,
  type AicteField,
  type AicteRoomCourse,
  type CollegeRooms,
  type RoomCount,
  type RoomKind,
} from "@edulink/contracts";
import { academicsCaller, normProgrammes, roomVersion } from "./academics";
import { aicteFieldOf } from "./academics-rules";
import { approvedSeats } from "./approval-seats";
import type { Role } from "./constants";
import { dateKeyInZone, todayKey } from "./dates";
import { db } from "./db";
import type { ActiveContext } from "./session";

/**
 * THE COLLEGE'S ROOMS BESIDE WHAT THE COUNCIL ASKS (CAMPUS-03, 29 December 2026): every room with its measured area,
 * and, for the programmes under AICTE, how many rooms of which size their approved seats ask (council-norms.ts, Annexure
 * 3 of the handbook), how many there are and what is short. Worked out each time it is opened and kept nowhere.
 *
 * A shortfall is said only where it is certain: a room whose area nobody has typed could be large enough, so it is
 * counted as "to measure" and never as short.
 *
 * WHO. The office writes (saveRoom, academics.ts); the principal and the quality desk read.
 */
const READ: readonly Role[] = ["ADMIN", "PRINCIPAL", "IQAC"];

type Room = { kind: string; areaSqm: number | null; departmentId: string | null; projector: boolean | null };
type Council = NonNullable<CollegeRooms["council"]>;

const sum = (xs: readonly number[]) => Math.round(xs.reduce((n, x) => n + x, 0) * 100) / 100;
const sessionOn = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 6 ? 1 : 0);

/** Rooms of one kind matched one to one with the sizes asked, the largest first, so that no room is counted for two. */
export function countRooms(sizes: readonly number[], rooms: readonly { areaSqm: number | null }[]): RoomCount {
  const measured = rooms.flatMap((r) => (r.areaSqm === null ? [] : [r.areaSqm])).sort((a, b) => b - a);
  let largeEnough = 0;
  for (const size of [...sizes].sort((a, b) => b - a)) if ((measured[largeEnough] ?? 0) >= size) largeEnough += 1;
  const notMeasured = rooms.length - measured.length;
  const open = sizes.length - largeEnough;
  const smallest = sizes.length ? Math.min(...sizes) : 0;
  return { asked: sizes.length, there: rooms.length, largeEnough, tooSmall: measured.filter((a) => a < smallest).length, notMeasured, toMeasure: Math.min(open, notMeasured), short: Math.max(0, open - notMeasured) };
}

/** All rooms of a kind against one area. Not known while a room still to be measured could make up what is missing. */
export function countArea(askedSqm: number, rooms: readonly { areaSqm: number | null }[]): { askedSqm: number; measuredSqm: number; there: number; notMeasured: number; shortSqm: number | null } {
  const measuredSqm = sum(rooms.map((r) => r.areaSqm ?? 0));
  const notMeasured = rooms.filter((r) => r.areaSqm === null).length;
  const missing = Math.max(0, sum([askedSqm, -measuredSqm]));
  return { askedSqm, measuredSqm, there: rooms.length, notMeasured, shortSqm: missing > 0 && notMeasured > 0 ? null : missing };
}

/** BCA and MCA have the management row in the table of teachers and a table of their own for rooms. */
const COMPUTER_APPLICATIONS = /\b[BM]\.?\s?C\.?\s?A\b|computer applications?\b/i;
type Programme = Awaited<ReturnType<typeof normProgrammes>>[number];
function roomFieldOf(p: Programme): AicteField | null {
  const field = aicteFieldOf(p);
  return field === "MANAGEMENT" && COMPUTER_APPLICATIONS.test(`${p.code} ${p.name}`) ? "COMPUTER_APPLICATIONS" : field;
}

/**
 * What AICTE asks of the college for one session, beside the rooms it has today. Null where it runs no programme under
 * AICTE. For the working sheet of the approvals register too, which prints the same count.
 */
export async function roomsAgainstCouncil(schoolId: string, session: number, rooms: readonly Room[]): Promise<Council | null> {
  const mine = (await normProgrammes(schoolId)).filter((p) => p.regulator === "AICTE" && (p.startYear === null || p.startYear <= session));
  if (mine.length === 0) return null;
  const [seatsIn, departments] = await Promise.all([approvedSeats(schoolId), db.department.findMany({ where: { schoolId }, orderBy: [{ code: "asc" }, { id: "asc" }], select: { id: true, code: true, name: true } })]);
  const notCompared: Council["notCompared"] = [];
  const courses: (AicteRoomCourse & { code: string; departmentId: string })[] = [];
  for (const p of [...mine].sort((a, b) => a.code.localeCompare(b.code))) {
    const field = roomFieldOf(p);
    const level = PROGRAMME_LEVELS.find((l) => l === p.level);
    const { seats } = seatsIn(p, session);
    if (!field || !level || !aicteRoomsHeld(field, level)) notCompared.push({ code: p.code, name: p.name, why: "NO_TABLE" });
    else if (seats <= 0) notCompared.push({ code: p.code, name: p.name, why: "NO_SEATS" });
    else courses.push({ field, level, seats, years: Math.max(1, p.durationYears), categoryX: aicteCategoryX(p.name), code: p.code, departmentId: p.departmentId });
  }
  const need = aicteRoomsNeeded(courses);
  const of = (kind: RoomKind) => rooms.filter((r) => r.kind === kind);
  const kinds = [...new Set(need.rooms.map((x) => x.kind))].map((kind) => {
    const lines = need.rooms.filter((x) => x.kind === kind);
    return { kind, ...countRooms(lines.flatMap((x) => Array<number>(x.rooms).fill(x.areaSqm)), of(kind)), lines: lines.map(({ code, rooms: n, areaSqm, page }) => ({ code, rooms: n, areaSqm, page })) };
  });
  const area = (kind: RoomKind, asked: number, page: number) => ({ kind, page, ...countArea(asked, of(kind)) });
  const classrooms = of("CLASSROOM");
  return {
    normsCover: aicteNormsCover(session),
    intake: need.intake,
    notCompared,
    beyondTable: AICTE_ROOM_FIELDS.flatMap((field) => {
      const printedUpTo = AICTE_ROOM_TABLE_SEATS[field];
      const seats = sum(courses.filter((c) => c.field === field).map((c) => c.seats));
      return printedUpTo !== null && seats > printedUpTo ? [{ field, seats, printedUpTo }] : [];
    }),
    kinds,
    areas: courses.length ? [area("LIBRARY", need.library.areaSqm, need.library.page), area("OFFICE", AICTE_OTHER_AREAS.administrationSqm, AICTE_OTHER_AREAS.page), area("COMMON_ROOM", AICTE_OTHER_AREAS.amenitiesSqm, AICTE_OTHER_AREAS.page)] : [],
    departments: departments.flatMap((d) => {
      const its = courses.filter((c) => c.departmentId === d.id);
      if (its.length === 0) return [];
      const lines = its.map((c) => ({ code: c.code, seats: c.seats, years: c.years, ...aicteRoomsOfCourse(c) }));
      return [{ departmentId: d.id, code: d.code, name: d.name, ...countRooms(Array<number>(sum(lines.map((c) => c.laboratories))).fill(66), of("LAB").filter((r) => r.departmentId === d.id)), courses: lines }];
    }),
    labsNoDepartment: of("LAB").filter((r) => r.departmentId === null).length,
    projectors: { asked: need.projectorRooms, there: classrooms.filter((r) => r.projector === true).length, notSaid: classrooms.filter((r) => r.projector === null).length },
  };
}

/** The rooms with their areas, and AICTE's count for this session or the next: a yearly application asks for the seats still to come. */
export async function collegeRooms(ctx: ActiveContext, asked: { session?: number } = {}): Promise<CollegeRooms> {
  const c = await academicsCaller(ctx, READ);
  const now = sessionOn(todayKey(c.timeZone));
  const sessions = [now, now + 1];
  const session = asked.session !== undefined && sessions.includes(asked.session) ? asked.session : now;
  const [rows, departments] = await Promise.all([
    db.room.findMany({ where: { schoolId: c.schoolId }, orderBy: [{ building: { sort: "asc", nulls: "last" } }, { name: "asc" }, { id: "asc" }] }),
    db.department.findMany({ where: { schoolId: c.schoolId }, orderBy: [{ code: "asc" }, { id: "asc" }], select: { id: true, code: true, name: true } }),
  ]);
  const fileIds = rows.flatMap((r) => (r.photoFileId ? [r.photoFileId] : []));
  const photos = new Map((fileIds.length ? await db.iqacFile.findMany({ where: { schoolId: c.schoolId, fileId: { in: fileIds } }, select: { fileId: true, createdAt: true } }) : []).map((f) => [f.fileId, dateKeyInZone(f.createdAt, c.timeZone)]));
  return {
    session,
    sessions,
    canWrite: c.role === "ADMIN",
    departments,
    rooms: rows.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity, kind: r.kind as RoomKind, areaSqm: r.areaSqm, building: r.building, floor: r.floor, departmentId: r.departmentId, projector: r.projector, photoFileId: r.photoFileId, photoOn: (r.photoFileId && photos.get(r.photoFileId)) || null, version: roomVersion(r) })),
    council: await roomsAgainstCouncil(c.schoolId, session, rows),
  };
}
