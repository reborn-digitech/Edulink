import "server-only";
import { isDutyRole, LAB_ROOM_KINDS, type DutyCode, type ExamSquadDesk, type LabDesk, type ResearchDesk, type SchoolModuleCode } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { pagingOf, rowsOf } from "./list-page";
import { notify } from "./notify";
import { assertCollege, assertModuleOn, isModuleOn } from "./modules";
import { requireDuty } from "./duties";
import { labDivisions, withChangesFrom } from "./stream-records";
import { placesByRoom, writeOffBreakage } from "./inventory";
import { readJson } from "./json";
import { isBookOrPaper, kindSent, teachersOn } from "./research-items";
import { askForDecider, casePage, casesOfVisit, visitBefore, visitsOnCases } from "./exam-unfair";
import { addDaysToKey, dateKeyInZone, todayKey, zonedStartOfDay } from "./dates";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";

/**
 * THE DUTIES' DESKS (5 October 2026), after the anti-ragging register's model
 * (anti-ragging.ts): each desk lets the office and the head through on their
 * own account and calls `requireDuty` for a FACULTY or HOD; the catalog's
 * `duties:` on each door refuses a teacher without the duty before the
 * handler runs, and this refuses them again for a page or a test.
 *
 *   LAB_INCHARGE   the college's labs (rooms of kind LAB) with what the
 *                  stores hold there and the assets kept there (INVENTORY,
 *                  when on), every division's batch rosters, the practical
 *                  record waiting to be signed (signing is
 *                  stream-records.ts's `signPracticals`), and the breakage
 *                  log — a write-off at the lab, through inventory.ts's one
 *                  writer of the stock.
 *   RESEARCH_DEAN  the college's whole research register (the IQAC's
 *                  ResearchItem) and each teacher's counts — read only. The
 *                  API-score inputs the office keeps on the faculty record
 *                  are appraisal input: the office and the head read them
 *                  here, the duty's holder does not (A3-S-11).
 *   EXAM_SQUAD     the papers being sat and about to be, their halls, the
 *                  squad's visits (ExamSquadVisit, written by a squad member)
 *                  and the cases of unfair means, by name and state; a visit
 *                  that found something tells the exam controllers and opens
 *                  a case for each student it names (exam-unfair.ts).
 *
 * The teaching-practice coordinator's desk is teaching-practice.ts; the NSS
 * and NCC officers' is corps.ts.
 */

export type DeskCaller = { schoolId: string; userId: string; membershipId: string; role: Role; holder: boolean };

/** The office roles named pass on their own account; a FACULTY or HOD must hold `duty`; anyone else is refused. Then the college and the module. */
export async function deskCaller(ctx: ActiveContext, duty: DutyCode, module: SchoolModuleCode, officeRoles: readonly Role[] = ["ADMIN", "PRINCIPAL"]): Promise<DeskCaller> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role) throw new AccessError("access.noActiveSchoolSelected");
  const office = officeRoles.includes(ctx.role);
  if (!office) {
    if (!isDutyRole(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
    await requireDuty(ctx, duty);
  }
  await assertCollege(ctx.schoolId);
  await assertModuleOn(ctx.schoolId, module);
  return { schoolId: ctx.schoolId, userId: ctx.user.id, membershipId: ctx.membershipId, role: ctx.role, holder: !office };
}

const nameOf = (u: { name: string; preferredName: string | null }) => u.preferredName ?? u.name;

/* ------------------------------------------------------------- the labs */

export async function labDesk(ctx: ActiveContext): Promise<LabDesk> {
  const c = await deskCaller(ctx, "LAB_INCHARGE", "ACADEMICS");
  const [inventoryOn, rooms] = await Promise.all([isModuleOn(c.schoolId, "INVENTORY"), db.room.findMany({ where: { schoolId: c.schoolId, kind: { in: LAB_ROOM_KINDS } }, orderBy: { name: "asc" }, select: { id: true, name: true, capacity: true } })]);
  // What is kept in a lab is found by the room, however its place was typed (place-key.ts).
  const { roomOf, placesOf } = await placesByRoom(c.schoolId);
  const places = placesOf(rooms.map((r) => r.id));
  const [stock, assets, breakages] = await Promise.all([
    inventoryOn && places.length ? db.inventoryStock.findMany({ where: { schoolId: c.schoolId, location: { in: places }, quantity: { not: 0 } }, select: { location: true, quantity: true, item: { select: { code: true, name: true, unit: true } } }, orderBy: { item: { code: "asc" } } }) : Promise.resolve([]),
    inventoryOn && places.length ? db.asset.findMany({ where: { schoolId: c.schoolId, location: { in: places }, status: { not: "DISPOSED" } }, select: { location: true, tagNumber: true, name: true, status: true, condition: true }, orderBy: { tagNumber: "asc" } }) : Promise.resolve([]),
    inventoryOn ? db.stockMovement.findMany({ where: { schoolId: c.schoolId, kind: "WRITE_OFF", reference: "BREAKAGE" }, orderBy: { at: "desc" }, take: 50, select: { id: true, at: true, delta: true, location: true, note: true, byUserId: true, item: { select: { code: true, name: true } } } }) : Promise.resolve([]),
  ]);
  const toSignTotal = await db.practicalRecord.count({ where: { schoolId: c.schoolId, signedAt: null } });
  const toSign = await db.practicalRecord.findMany({ where: { schoolId: c.schoolId, signedAt: null }, orderBy: [{ performedOn: "desc" }, { experimentNo: "asc" }], take: 200, select: { id: true, offeringId: true, studentMembershipId: true, experimentNo: true, title: true, performedOn: true, marks: true, offering: { select: { course: { select: { code: true } } } }, student: { select: { user: { select: { name: true, preferredName: true } } } } } });
  const users = breakages.length ? await db.user.findMany({ where: { id: { in: [...new Set(breakages.map((b) => b.byUserId).filter((x): x is string => Boolean(x)))] } }, select: { id: true, name: true, preferredName: true } }) : [];
  const userName = new Map(users.map((u) => [u.id, nameOf(u)]));
  // The day a change to each division's batches takes effect (R-24), as the office's page reads it: the phone's lab desk prints it.
  const divisions = await withChangesFrom((await labDivisions(c.schoolId)).filter((d) => d.batches.length > 0), c.schoolId);
  return {
    inventoryOn,
    labs: rooms.map((r) => ({
      roomId: r.id,
      name: r.name,
      capacity: r.capacity,
      stock: [...new Set(stock.filter((s) => roomOf(s.location)?.id === r.id).map((s) => s.item.code))].map((code) => {
        const lines = stock.filter((s) => s.item.code === code && roomOf(s.location)?.id === r.id);
        return { itemCode: code, itemName: lines[0]!.item.name, unit: lines[0]!.item.unit, quantity: lines.reduce((a, s) => a + s.quantity, 0) };
      }),
      assets: assets.filter((a) => roomOf(a.location)?.id === r.id).map((a) => ({ tagNumber: a.tagNumber, name: a.name, status: a.status, condition: a.condition })),
    })),
    divisions,
    toSign: toSign.map((r) => ({ id: r.id, offeringId: r.offeringId, courseCode: r.offering.course.code, studentMembershipId: r.studentMembershipId, studentName: nameOf(r.student.user), experimentNo: r.experimentNo, title: r.title, performedOn: r.performedOn, marks: r.marks, signed: false, signedByName: null, signedAt: null })),
    toSignTotal,
    breakages: breakages.map((b) => ({ id: b.id, at: b.at.toISOString(), itemCode: b.item.code, itemName: b.item.name, quantity: Math.abs(b.delta), location: b.location, note: b.note, byName: b.byUserId ? (userName.get(b.byUserId) ?? "") : "" })),
  };
}

/** A breakage in a lab: a member holding LAB_INCHARGE or the office writes it off the lab's stock (module INVENTORY). */
export async function recordLabBreakage(ctx: ActiveContext, input: { roomId: string; itemCode: string; quantity: number; note: string }) {
  const c = await deskCaller(ctx, "LAB_INCHARGE", "INVENTORY", ["ADMIN"]);
  const room = await db.room.findFirst({ where: { id: input.roomId, schoolId: c.schoolId, kind: { in: LAB_ROOM_KINDS } }, select: { id: true, name: true } });
  if (!room) throw new RuleRefusal("duties.lab.refuseNotLab", 422, undefined, "roomId");
  const movement = await writeOffBreakage({ schoolId: c.schoolId, itemCode: input.itemCode.trim(), location: room.name, quantity: input.quantity, note: input.note.trim(), byUserId: c.userId });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.lab.breakage", targetType: "StockMovement", targetId: movement.id, meta: { code: movement.itemCode, quantity: input.quantity, roomId: room.id } });
  return movement;
}

/* --------------------------------------------------------- the research dean */

const apiInputsOf = (raw: string | null | undefined) => {
  const v = readJson<{ teaching?: number; research?: number; service?: number }>(raw, {});
  return { teaching: Number(v.teaching ?? 0) || 0, research: Number(v.research ?? 0) || 0, service: Number(v.service ?? 0) || 0 };
};
const round2 = (n: number) => Math.round(n * 100) / 100;
/** The money an item brought in. Seed money is the college's own, paid out to its teacher, so it is not money received. */
const received = (i: { kind: string; amountLakhs: number | null }) => (i.kind === "SEED_MONEY" ? 0 : (i.amountLakhs ?? 0));

export async function researchDesk(ctx: ActiveContext, page = 1): Promise<ResearchDesk & Required<Pick<ResearchDesk, "totals" | "paging">>> {
  const c = await deskCaller(ctx, "RESEARCH_DEAN", "IQAC");
  const [items, teachers, records] = await Promise.all([
    db.researchItem.findMany({ where: { schoolId: c.schoolId }, orderBy: [{ year: "desc" }, { createdAt: "desc" }, { id: "desc" }], select: { id: true, kind: true, title: true, indexing: true, year: true, amountLakhs: true, facultyMembershipId: true, facultyIdsJson: true, detailJson: true, retractedOn: true } }),
    db.membership.findMany({ where: { schoolId: c.schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null }, select: { id: true, user: { select: { name: true, preferredName: true } } } }),
    db.facultyRecord.findMany({ where: { schoolId: c.schoolId }, select: { membershipId: true, apiScoreJson: true } }),
  ]);
  // One who has left stays named on what they wrote.
  const named = await db.membership.findMany({ where: { schoolId: c.schoolId, id: { in: [...new Set(items.flatMap(teachersOn))] } }, select: { id: true, user: { select: { name: true, preferredName: true } } } });
  const nameBy = new Map(named.map((m) => [m.id, nameOf(m.user)]));
  const apiBy = new Map(records.map((r) => [r.membershipId, apiInputsOf(r.apiScoreJson)]));
  // A teacher's API score is appraisal input (A3-S-11): the office and the head read it; a member holding the duty
  // reads the counts and the register only.
  const detail = !c.holder;
  // A retracted paper is listed and leaves every count.
  const counted = items.filter((i) => i.retractedOn === null);
  const perFaculty = teachers
    .map((t) => {
      const mine = counted.filter((i) => teachersOn(i).includes(t.id));
      const inputs = apiBy.get(t.id) ?? { teaching: 0, research: 0, service: 0 };
      return {
        membershipId: t.id,
        name: nameOf(t.user),
        publications: mine.filter((i) => i.kind === "PUBLICATION").length,
        books: mine.filter(isBookOrPaper).length,
        projects: mine.filter((i) => i.kind === "PROJECT" || i.kind === "CONSULTANCY").length,
        amountLakhs: round2(mine.reduce((a, i) => a + received(i), 0)),
        patents: mine.filter((i) => i.kind === "PATENT").length,
        guided: mine.filter((i) => i.kind === "PHD_GUIDED").length,
        apiScoreInputs: detail ? inputs : null,
        apiScore: detail ? round2(inputs.teaching + inputs.research + inputs.service) : null,
      };
    })
    // With no API score for the dean, the list sorts by publications plus projects (R-55, decided 5 Oct 2026: keep).
    .sort((a, b) => (b.apiScore ?? 0) - (a.apiScore ?? 0) || b.publications + b.projects - (a.publications + a.projects) || a.name.localeCompare(b.name));
  const years = [...new Set(items.map((i) => i.year))].sort((a, b) => b - a);
  const byYear = years.map((y) => {
    const of = counted.filter((i) => i.year === y);
    return { year: y, publications: of.filter((i) => i.kind === "PUBLICATION").length, projects: of.filter((i) => i.kind === "PROJECT" || i.kind === "CONSULTANCY").length, amountLakhs: round2(of.reduce((a, i) => a + received(i), 0)) };
  });
  const paging = pagingOf(items.length, page);
  return {
    paging,
    items: rowsOf(items, paging).map((i) => ({ id: i.id, ...kindSent(i.kind), title: i.title, indexing: i.indexing, year: i.year, amountLakhs: i.amountLakhs, facultyName: teachersOn(i).flatMap((id) => nameBy.get(id) ?? []).join(", ") || null, retractedOn: i.retractedOn })),
    perFaculty,
    byYear,
    // Added up from the years, never from `perFaculty`: a teacher who left keeps their work in the college's totals.
    totals: {
      items: counted.length,
      publications: byYear.reduce((a, y) => a + y.publications, 0),
      projects: byYear.reduce((a, y) => a + y.projects, 0),
      amountLakhs: round2(byYear.reduce((a, y) => a + y.amountLakhs, 0)),
      fromYear: years.at(-1) ?? null,
      toYear: years[0] ?? null,
      seedGrants: counted.filter((i) => i.kind === "SEED_MONEY").length,
    },
  };
}

/* ------------------------------------------------------- the flying squad */

const SEATS = { orderBy: { seatNo: "asc" }, select: { studentMembershipId: true, seatNo: true, student: { select: { user: { select: { name: true, preferredName: true } } } } } } as const;
type SeatRow = { studentMembershipId: string; seatNo: number; student: { user: { name: string; preferredName: string | null } } };
const seatsOf = (rows: readonly SeatRow[]) => rows.map((x) => ({ membershipId: x.studentMembershipId, seatNo: x.seatNo, name: nameOf(x.student.user) }));

export async function examSquadDesk(ctx: ActiveContext, now: Date = new Date()): Promise<ExamSquadDesk> {
  const c = await deskCaller(ctx, "EXAM_SQUAD", "EXAMS", ["ADMIN", "PRINCIPAL", "EXAM_CONTROLLER"]);
  const zone = await schoolZone(c.schoolId);
  const today = todayKey(zone, now);
  const [papers, visits, cases] = await Promise.all([
    db.examSchedule.findMany({ where: { schoolId: c.schoolId, at: { gte: zonedStartOfDay(addDaysToKey(today, -2), zone), lt: zonedStartOfDay(addDaysToKey(today, 61), zone) } }, orderBy: { at: "asc" }, take: 100, select: { id: true, courseCode: true, courseName: true, at: true, durationMin: true, session: { select: { name: true } }, rooms: { orderBy: { name: "asc" }, select: { id: true, name: true } }, _count: { select: { squadVisits: true } } } }),
    db.examSquadVisit.findMany({ where: { schoolId: c.schoolId }, orderBy: { at: "desc" }, take: 100, select: { id: true, scheduleId: true, examRoomId: true, at: true, byMembershipId: true, members: true, flagged: true, note: true, schedule: { select: { sessionId: true, courseCode: true, rooms: { select: { id: true, name: true } } } }, _count: { select: { cases: true } } } }),
    // The squad reads the student's name on a case, never its note (R-8, decided 5 Oct 2026: keep).
    db.malpractice.findMany({ where: { schoolId: c.schoolId }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, number: true, createdAt: true, decision: true, schedule: { select: { courseCode: true } }, session: { select: { name: true } }, student: { select: { user: { select: { name: true, preferredName: true } } } } } }),
  ]);
  const { on: onCases, back } = await visitsOnCases(c.schoolId, visits.filter((v) => v.flagged).map((v) => ({ ...v, cases: v._count.cases })));
  // Who sits where: for the squad's member, in the halls of the papers sat by now; for the controller, in the hall of a visit that found something and named nobody.
  const nobodyNamed = c.role === "EXAM_CONTROLLER" ? visits.filter((v) => v.flagged && v._count.cases === 0 && v.examRoomId && v.note !== "" && !onCases.has(v.id)) : [];
  const [by, sat] = await Promise.all([
    visits.length ? db.membership.findMany({ where: { id: { in: [...new Set(visits.map((v) => v.byMembershipId))] } }, select: { id: true, user: { select: { name: true, preferredName: true } } } }) : [],
    db.examRoom.findMany({ where: { schoolId: c.schoolId, OR: [{ scheduleId: { in: c.holder ? papers.filter((p) => dateKeyInZone(p.at, zone) <= today).map((p) => p.id) : [] } }, { id: { in: nobodyNamed.map((v) => v.examRoomId!) } }] }, select: { id: true, seats: SEATS } }),
  ]);
  const byName = new Map(by.map((m) => [m.id, nameOf(m.user)]));
  // The note of a visit that opened a case is that case's report: for whoever reads the case, and the member who wrote it. Where the student had an open case it stands on that one, and the desk says so: by its number for whoever reads cases.
  const readsCases = c.role === "EXAM_CONTROLLER" || c.role === "PRINCIPAL";
  const seats = new Map(sat.map((r) => [r.id, seatsOf(r.seats)]));
  return {
    papers: papers.map((p) => ({ scheduleId: p.id, sessionName: p.session.name, courseCode: p.courseCode, courseName: p.courseName, at: p.at.toISOString(), durationMin: p.durationMin, halls: p.rooms.map((h) => ({ ...h, ...(c.holder && seats.has(h.id) ? { seats: seats.get(h.id)! } : {}) })), visits: p._count.squadVisits })),
    visits: visits.map((v) => ({ id: v.id, scheduleId: v.scheduleId, sessionId: v.schedule.sessionId, courseCode: v.schedule.courseCode, hallName: v.examRoomId ? (v.schedule.rooms.find((r) => r.id === v.examRoomId)?.name ?? null) : null, at: v.at.toISOString(), byName: byName.get(v.byMembershipId) ?? "", members: v.members, flagged: v.flagged, note: (v._count.cases === 0 && !onCases.has(v.id)) || readsCases || v.byMembershipId === c.membershipId ? v.note : "", cases: v._count.cases, ...(onCases.has(v.id) ? { onCase: { numbers: readsCases ? onCases.get(v.id)! : [] } } : {}), ...(back.has(v.id) ? { takenBack: { reason: readsCases ? back.get(v.id)! : null } } : {}), ...(nobodyNamed.includes(v) ? { seats: seats.get(v.examRoomId!) ?? [] } : {}) })),
    cases: cases.map((m) => ({ id: m.id, number: m.number, courseCode: m.schedule.courseCode, sessionName: m.session.name, reportedOn: dateKeyInZone(m.createdAt, zone), studentName: nameOf(m.student.user), decided: m.decision !== null, decision: m.decision })),
  };
}

/**
 * A squad member's visit to a paper's halls, logged now; one that found something is told to the exam controllers. Where it
 * names who it was found on, a case is opened for each in the same press, reported by this member (exam-unfair.ts), or its
 * words are entered on the case the student has open; where it names nobody, a controller opens one from the visit.
 */
export async function recordSquadVisit(ctx: ActiveContext, input: { scheduleId: string; examRoomId: string | null; members: string; flagged: boolean; note: string; studentMembershipIds?: readonly string[] }, now: Date = new Date()): Promise<{ id: string }> {
  const c = await deskCaller(ctx, "EXAM_SQUAD", "EXAMS", []);
  const schedule = await db.examSchedule.findFirst({ where: { id: input.scheduleId, schoolId: c.schoolId }, select: { id: true, sessionId: true, courseCode: true, rooms: { select: { id: true } } } });
  if (!schedule) throw new RuleRefusal("duties.examSquad.refuseUnknownPaper", 422, undefined, "scheduleId");
  if (input.examRoomId && !schedule.rooms.some((r) => r.id === input.examRoomId)) throw new RuleRefusal("duties.examSquad.refuseUnknownHall", 422, undefined, "examRoomId");
  if (input.flagged && input.note.trim().length < 3) throw new RuleRefusal("duties.examSquad.refuseNeedNote", 422, undefined, "note");
  const named = input.studentMembershipIds ?? [];
  if (named.length > 0 && !input.flagged) throw new RuleRefusal("duties.examSquad.refuseNamedClear", 422, undefined, "flagged");
  const zone = await schoolZone(c.schoolId);
  const { row, made, entered, again } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const before = named.length > 0 ? await visitBefore(tx, { schoolId: c.schoolId, sessionId: schedule.sessionId, scheduleId: schedule.id, examRoomId: input.examRoomId, byMembershipId: c.membershipId, members: input.members.trim(), note: input.note.trim(), at: now }, named) : null;
    if (before) return { row: { id: before }, made: [], entered: [], again: true };
    const row = await tx.examSquadVisit.create({ data: { schoolId: c.schoolId, scheduleId: schedule.id, examRoomId: input.examRoomId, at: now, byMembershipId: c.membershipId, members: input.members.trim(), flagged: input.flagged, note: input.note.trim() }, select: { id: true } });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "duties.examSquad.visit", targetType: "ExamSquadVisit", targetId: row.id, meta: { scheduleId: schedule.id, flagged: input.flagged } }, tx);
    return { row, again: false, ...(await casesOfVisit(tx, { schoolId: c.schoolId, userId: c.userId, timeZone: zone, sessionId: schedule.sessionId, scheduleId: schedule.id, examRoomId: input.examRoomId, visitId: row.id, at: now, note: input.note.trim() }, named)) };
  });
  if (input.flagged && !again) {
    const cases = [...made, ...entered];
    const holding = (role: "EXAM_CONTROLLER" | "PRINCIPAL") => db.membership.findMany({ where: { schoolId: c.schoolId, role, status: "ACTIVE", leftAt: null }, select: { userId: true } });
    let controllers = await holding("EXAM_CONTROLLER");
    // Without a controller the principal reads and decides the cases.
    if (controllers.length === 0) controllers = await holding("PRINCIPAL");
    if (made.length > 0) await askForDecider(c.schoolId, c.userId);
    await Promise.all(controllers.map((m) => notify({ userId: m.userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: "duties.examSquad.notifyFlagged", titleVars: { course: schedule.courseCode }, url: cases.length === 1 ? casePage(cases[0]!.id) : "/duties/exam-squad" }).catch(() => undefined)));
  }
  return row;
}
