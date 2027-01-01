import "server-only";
import type { Prisma } from "@prisma/client";
import { besideDegree, RESEARCH_YEAR, TRACKS_PAGE, type GuidedStudents, type Track, type TrackRow, type Tracks, type TrackSave, type TrackState } from "@edulink/contracts";
import { academicsCaller, hodDepartments, nameOf, SEATED_NOW, type Caller } from "./academics";
import { creditTenthsOf } from "./academics-rules";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { dateKeyInZone, todayKey } from "./dates";
import { db } from "./db";
import { averageOfSemesters, trackCredits } from "./exam-cell-after";
import type { TranslationKey } from "./i18n/dictionary";
import { readJson } from "./json";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { TRACK_READ, tracksOf, trackView } from "./track-credits";

/**
 * A MINOR, HONOURS, AND THE RESEARCH FOURTH YEAR (ACAD-07, 29 December 2026). The office puts a student on a track, with the
 * name the certificate prints, the first semester and the credits it asks; the courses taken for it are chosen at registration
 * or given here (`setTrackCourse`). A minor's or honours' count to it and not to the ordinary degree; the research year's to both, as it is the degree's fourth year. The office marks it as finished once those
 * credits are passed, and the degree certificate and the transcript then name it (exam-cell-after.ts). How students were
 * chosen for one is not kept.
 *
 * THE RESEARCH YEAR (RESEARCH_YEAR) asks an average over the first six semesters when the student is put on it: read from the
 * results kept here, or, where they do not cover the six, typed from the mark sheets; the log keeps which and the figure. A
 * guide has so many such students at once, counted under the guide's own row.
 *
 * Every write takes the student's seat first and then the track, so two people at one student come one after the other.
 */
type Tx = typeof db;
const ROW_READ = {
  ...TRACK_READ, updatedAt: true, studentMembershipId: true, programmeId: true, guideMembershipId: true, programme: { select: { code: true, durationYears: true, departmentId: true } },
  student: { select: { studentCode: true, leftAt: true, userId: true, academicSeat: { select: { programmeId: true } }, user: { select: { name: true, preferredName: true } } } },
  guide: { select: { leftAt: true, user: { select: { name: true, preferredName: true } } } },
} satisfies Prisma.StudentTrackSelect;
type Row = Prisma.StudentTrackGetPayload<{ select: typeof ROW_READ }>;
const hasMoved = (r: Row) => Boolean(r.student.academicSeat && r.student.academicSeat.programmeId !== r.programmeId);
const rowOf = (r: Row, earned: ReadonlyMap<string, number>): TrackRow => ({ ...trackView(r, earned), studentMembershipId: r.studentMembershipId, studentName: nameOf(r.student.user), studentCode: r.student.studentCode, left: r.student.leftAt !== null, programmeId: r.programmeId, programmeCode: r.programme.code, guideMembershipId: r.guideMembershipId, version: r.updatedAt.toISOString(), ...(hasMoved(r) ? { moved: true } : {}), ...(r.status === "ACTIVE" && r.guide?.leftAt && !r.student.leftAt && !hasMoved(r) ? { guideLeft: true } : {}) });

/** A student's own tracks beside the programme they are in, for their page, or with `every` those of an earlier one too; none where there is none. */
export async function myTracks(schoolId: string, studentMembershipId: string, every = false): Promise<Track[]> {
  const seat = await db.studentProgramme.findFirst({ where: { schoolId, studentMembershipId }, select: { programmeId: true } });
  const rows = seat || every ? await tracksOf(schoolId, studentMembershipId, every ? undefined : seat!.programmeId) : [];
  if (!rows.length) return [];
  const earned = await trackCredits(schoolId, studentMembershipId);
  return rows.map((r) => trackView(r, earned));
}

/** The college's tracks, by programme and name, a page at a time: the office, the principal and the exam cell read all of them, a head those of their departments' programmes. */
export async function listTracks(ctx: ActiveContext, query: { studentMembershipId?: string; programmeId?: string; status?: TrackState; page?: number } = {}): Promise<Tracks> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL", "HOD", "EXAM_CONTROLLER"]);
  const depts = c.role === "HOD" ? (await hodDepartments(c)).map((d) => d.id) : null;
  const where: Prisma.StudentTrackWhereInput = { schoolId: c.schoolId, ...(query.studentMembershipId ? { studentMembershipId: query.studentMembershipId } : {}), ...(query.programmeId ? { programmeId: query.programmeId } : {}), ...(query.status ? { status: query.status } : {}), ...(depts ? { programme: { departmentId: { in: depts } } } : {}) };
  const total = await db.studentTrack.count({ where });
  const page = Math.min(query.page ?? 1, Math.max(1, Math.ceil(total / TRACKS_PAGE)));
  const rows = await db.studentTrack.findMany({ where, orderBy: [{ programme: { code: "asc" } }, { student: { user: { name: "asc" } } }, { createdAt: "asc" }, { id: "asc" }], skip: (page - 1) * TRACKS_PAGE, take: TRACKS_PAGE, select: ROW_READ });
  const items: TrackRow[] = [];
  const earned = new Map<string, Map<string, number>>();
  // One student after another: each is read from every result of theirs.
  for (const r of rows) {
    if (!earned.has(r.studentMembershipId)) earned.set(r.studentMembershipId, await trackCredits(c.schoolId, r.studentMembershipId));
    items.push(rowOf(r, earned.get(r.studentMembershipId)!));
  }
  return { items, total, page, pageSize: TRACKS_PAGE };
}

/** Who may guide: the college's teachers and heads who have not left. */
const GUIDES = { role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null } satisfies Prisma.MembershipWhereInput;

/**
 * The research students each teacher guides now, by guide: those here, on the track of the programme they are in. One of a
 * programme the student has moved out of stays as the office left it and takes no place.
 */
async function guidedNow(tx: Pick<Tx, "studentTrack">, schoolId: string, of: { guideMembershipId?: string; except?: string } = {}): Promise<Map<string, number>> {
  const rows = await tx.studentTrack.findMany({ where: { schoolId, kind: "HONOURS_RESEARCH", status: "ACTIVE", guideMembershipId: of.guideMembershipId ?? { not: null }, student: { leftAt: null }, ...(of.except ? { id: { not: of.except } } : {}) }, select: { guideMembershipId: true, programmeId: true, student: { select: { academicSeat: { select: { programmeId: true } } } } } });
  const n = new Map<string, number>();
  for (const r of rows) if (r.student.academicSeat?.programmeId === r.programmeId) n.set(r.guideMembershipId!, (n.get(r.guideMembershipId!) ?? 0) + 1);
  return n;
}

/** One student as the office's form needs them: the programme, the tracks, the chosen courses each may be given, the average so far, and the guides with the research students each has. */
export async function trackDesk(ctx: ActiveContext, studentMembershipId: string) {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const seat = await db.studentProgramme.findFirst({ where: { schoolId: c.schoolId, studentMembershipId }, select: { status: true, semester: true, programmeId: true, programme: { select: { code: true, name: true, level: true, regulator: true, durationYears: true } }, student: { select: { leftAt: true, user: { select: { name: true, preferredName: true } } } } } });
  if (!seat) throw new RuleRefusal("academics.refuseTrackNoSeat", 422);
  // The research year's project may be a core course of the fourth year, so its courses are then all listed.
  const research = (await db.studentTrack.count({ where: { schoolId: c.schoolId, studentMembershipId, kind: "HONOURS_RESEARCH", status: "ACTIVE" } })) > 0;
  const [tracks, regs, average, guides, has] = await Promise.all([
    listTracks(ctx, { studentMembershipId }),
    db.courseRegistration.findMany({ where: { schoolId: c.schoolId, studentMembershipId, status: { not: "DROPPED" }, OR: [{ kind: { not: "CORE" } }, { trackId: { not: null } }, ...(research ? [{}] : [])] }, orderBy: [{ term: { startsOn: "desc" } }, { offering: { course: { code: "asc" } } }, { id: "asc" }], select: { id: true, kind: true, trackId: true, term: { select: { name: true } }, offering: { select: { course: { select: { code: true, name: true, kind: true, scheme: { select: { programmeId: true } }, creditsL: true, creditsT: true, creditsP: true, creditsTenths: true } } } } } }),
    averageOfSemesters(c.schoolId, studentMembershipId, RESEARCH_YEAR.semesters),
    db.membership.findMany({ where: { schoolId: c.schoolId, ...GUIDES }, select: { id: true, user: { select: { name: true, preferredName: true } } } }),
    guidedNow(db, c.schoolId),
  ]);
  return {
    name: nameOf(seat.student.user),
    open: seat.status === "ACTIVE" && seat.student.leftAt === null,
    programme: seat.programme,
    semester: seat.semester,
    tracks: tracks.items,
    average,
    courses: regs.map((r) => ({ registrationId: r.id, trackId: r.trackId, core: r.kind === "CORE" || (r.offering.course.kind === "CORE" && r.offering.course.scheme.programmeId === seat.programmeId), code: r.offering.course.code, name: r.offering.course.name, termName: r.term.name, tenths: creditTenthsOf(r.offering.course) })),
    guides: guides.map((g) => ({ id: g.id, name: nameOf(g.user), students: has.get(g.id) ?? 0 })).sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)),
  };
}
export type TrackDesk = Awaited<ReturnType<typeof trackDesk>>;

const holdStudent = (tx: Tx, c: Caller, id: string) => tx.$queryRaw`SELECT "id" FROM "StudentProgramme" WHERE "studentMembershipId" = ${id} AND "schoolId" = ${c.schoolId} FOR UPDATE`;
async function holdTrack(tx: Tx, c: Caller, id: string): Promise<Row> {
  await tx.$queryRaw`SELECT "id" FROM "StudentTrack" WHERE "id" = ${id} AND "schoolId" = ${c.schoolId} FOR UPDATE`;
  const row = await tx.studentTrack.findFirst({ where: { id, schoolId: c.schoolId }, select: ROW_READ });
  if (!row) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  return row;
}
/** Whether a guide has a place for one more research student, asked under the guide's own row; `except` is the track that asks. */
async function guidePlace(tx: Tx, c: Pick<Caller, "schoolId">, guideMembershipId: string, except?: string): Promise<{ userId: string } | "GONE" | "FULL"> {
  await tx.$queryRaw`SELECT "id" FROM "Membership" WHERE "id" = ${guideMembershipId} FOR UPDATE`;
  const guide = await tx.membership.findFirst({ where: { id: guideMembershipId, schoolId: c.schoolId, ...GUIDES }, select: { userId: true } });
  if (!guide) return "GONE";
  const n = (await guidedNow(tx, c.schoolId, { guideMembershipId, except })).get(guideMembershipId) ?? 0;
  return n >= RESEARCH_YEAR.studentsPerGuide ? "FULL" : guide;
}
/**
 * A student who is back takes a place of their guide again: after a leaving undone (school-record.ts), or a seat moved back to
 * the programme of the track (academics.ts). Where the guide has none left, or has left the college, the track stands without
 * one, and `tellGuideTaken` tells the office to name another. Inside the caller's transaction; the tracks that lost theirs.
 */
export async function keepGuides(raw: unknown, schoolId: string, studentMembershipId: string, actorUserId: string): Promise<{ id: string; name: string }[]> {
  const tx = raw as Tx;
  const seat = await tx.studentProgramme.findFirst({ where: { schoolId, studentMembershipId }, select: { programmeId: true } });
  if (!seat) return [];
  const where = { schoolId, studentMembershipId, programmeId: seat.programmeId, kind: "HONOURS_RESEARCH", status: "ACTIVE", guideMembershipId: { not: null } };
  if (!(await tx.studentTrack.count({ where }))) return [];
  await tx.$queryRaw`SELECT "id" FROM "StudentProgramme" WHERE "studentMembershipId" = ${studentMembershipId} AND "schoolId" = ${schoolId} FOR UPDATE`;
  const lost: { id: string; name: string }[] = [];
  for (const { id } of await tx.studentTrack.findMany({ where, orderBy: { id: "asc" }, select: { id: true } })) {
    await tx.$queryRaw`SELECT "id" FROM "StudentTrack" WHERE "id" = ${id} FOR UPDATE`;
    const t = await tx.studentTrack.findFirst({ where: { ...where, id }, select: { name: true, guideMembershipId: true } });
    if (!t || typeof (await guidePlace(tx, { schoolId }, t.guideMembershipId!, id)) !== "string") continue;
    await tx.studentTrack.update({ where: { id }, data: { guideMembershipId: null } });
    await audit({ schoolId, actorUserId, action: "academics.track.change", targetType: "Membership", targetId: studentMembershipId, meta: { trackId: id, guideGone: true } }, tx);
    lost.push({ id, name: t.name });
  }
  return lost;
}
/** The office told that a research student who is back has no guide. */
export async function tellGuideTaken(schoolId: string, studentMembershipId: string, lost: readonly { name: string }[]): Promise<void> {
  if (!lost.length) return;
  const [student, office] = await Promise.all([db.membership.findUnique({ where: { id: studentMembershipId }, select: { user: { select: { name: true, preferredName: true } } } }), db.membership.findMany({ where: { schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null }, select: { userId: true } })]);
  const name = nameOf(student?.user);
  for (const t of lost) for (const userId of new Set(office.map((m) => m.userId))) await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "academics.notifyGuideTakenTitle", titleVars: { name }, bodyKey: "academics.notifyGuideTakenBody", bodyVars: { name, track: t.name }, url: `/admin/academics/tracks?student=${studentMembershipId}#student-tracks` });
}
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

type Told = { userId: string; titleKey: TranslationKey; bodyKey: TranslationKey; vars: Record<string, string>; url: string };
const tell = async (c: Caller, told: readonly Told[]) => {
  for (const x of told) await notify({ userId: x.userId, schoolId: c.schoolId, kind: "SYSTEM", titleKey: x.titleKey, titleVars: { track: x.vars.track! }, bodyKey: x.bodyKey, bodyVars: x.vars, url: x.url });
};

/** A student put on a track, or a standing one put right. A student who left the same one takes that row up again. */
export async function saveTrack(ctx: ActiveContext, input: TrackSave): Promise<{ id: string; changed: boolean }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const research = input.kind === "HONOURS_RESEARCH";
  if (research && input.creditsTenths < RESEARCH_YEAR.projectCredits * 10) throw new RuleRefusal("academics.refuseTrackProject", 422, { n: RESEARCH_YEAR.projectCredits }, "creditsTenths");
  // Read before the lock: a result takes days to come, and the figure is kept with the save.
  const held = research ? await averageOfSemesters(c.schoolId, input.studentMembershipId, RESEARCH_YEAR.semesters) : null;
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await holdStudent(tx, c, input.studentMembershipId);
    const seat = await tx.studentProgramme.findFirst({ where: { schoolId: c.schoolId, studentMembershipId: input.studentMembershipId, ...SEATED_NOW }, select: { programmeId: true, programme: { select: { durationYears: true } }, student: { select: { userId: true, user: { select: { name: true, preferredName: true } } } } } });
    if (!seat) throw new RuleRefusal("academics.refuseTrackNoSeat", 422, undefined, "studentMembershipId");
    const was = input.id ? await holdTrack(tx, c, input.id) : null;
    if (was && was.studentMembershipId !== input.studentMembershipId) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    const programmeId = was?.programmeId ?? seat.programmeId;
    const last = (was?.programme.durationYears ?? seat.programme.durationYears) * 2;
    if (research && last <= RESEARCH_YEAR.semesters) throw new RuleRefusal("academics.refuseTrackNoFourthYear", 422, undefined, "kind");
    if (input.fromSemester > last) throw new RuleRefusal("academics.refuseTrackSemester", 422, { last }, "fromSemester");
    if (research && input.fromSemester <= RESEARCH_YEAR.semesters) throw new RuleRefusal("academics.refuseTrackResearchSemester", 422, { from: RESEARCH_YEAR.semesters + 1 }, "fromSemester");
    // Compared without regard to capitals: a second row of the same subject would print it twice.
    const same = (await tx.studentTrack.findMany({ where: { schoolId: c.schoolId, studentMembershipId: input.studentMembershipId, programmeId, kind: input.kind }, select: { id: true, name: true, status: true } })).find((x) => sameName(x.name, input.name) && x.id !== was?.id);
    const data = { name: input.name.trim(), fromSemester: input.fromSemester, creditsTenths: input.creditsTenths, guideMembershipId: research ? (input.guideMembershipId ?? null) : null };
    const unchanged = (r: Row) => r.kind === input.kind && r.name === data.name && r.fromSemester === data.fromSemester && r.creditsTenths === data.creditsTenths && r.guideMembershipId === data.guideMembershipId;
    if (was) {
      // The same save sent twice has nothing to undo.
      if (was.status === "ACTIVE" && unchanged(was)) return { id: was.id, changed: false, told: [] };
      if (input.version !== undefined && input.version !== was.updatedAt.toISOString()) throw new RuleRefusal("academics.refuseTrackChanged", 409);
      if (was.status !== "ACTIVE") throw new RuleRefusal("academics.refuseTrackNotStanding", 409);
      if (was.kind !== input.kind) throw new RuleRefusal("academics.refuseTrackKind", 422, undefined, "kind");
    }
    if (same && (was || same.status !== "LEFT")) {
      const other = await holdTrack(tx, c, same.id);
      if (!was && other.status === "ACTIVE" && unchanged(other)) return { id: other.id, changed: false, told: [] };
      throw new RuleRefusal("academics.refuseTrackTwice", 409, { name: same.name }, "name");
    }
    const guide = data.guideMembershipId && data.guideMembershipId !== was?.guideMembershipId ? await guidePlace(tx, c, data.guideMembershipId, was?.id) : null;
    if (guide === "GONE") throw new RuleRefusal("academics.refuseTrackGuide", 422, undefined, "guideMembershipId");
    if (guide === "FULL") throw new RuleRefusal("academics.refuseTrackGuideFull", 409, { n: RESEARCH_YEAR.studentsPerGuide }, "guideMembershipId");
    const average = research && !was ? averageAsked(held!, input.averagePercent) : null;
    const saved = was || same
      ? await tx.studentTrack.update({ where: { id: (was ?? same)!.id }, data: { ...data, status: "ACTIVE", finishedOn: null }, select: { id: true } })
      : await tx.studentTrack.create({ data: { schoolId: c.schoolId, studentMembershipId: input.studentMembershipId, programmeId, kind: input.kind, ...data, createdByUserId: c.userId }, select: { id: true } });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: was ? "academics.track.change" : "academics.track.add", targetType: "Membership", targetId: input.studentMembershipId, meta: { trackId: saved.id, kind: input.kind, name: data.name, credits: data.creditsTenths / 10, ...(was && was.name !== data.name ? { nameBefore: was.name } : {}), ...(was && was.creditsTenths !== data.creditsTenths ? { creditsBefore: was.creditsTenths / 10 } : {}), ...(average ?? {}) } }, tx);
    const told: Told[] = [
      ...(was ? [] : [{ userId: seat.student.userId, titleKey: "academics.notifyTrackTitle", bodyKey: "academics.notifyTrackBody", vars: { track: data.name, semester: String(data.fromSemester) }, url: "/student/academics" } as const]),
      ...(guide ? [{ userId: guide.userId, titleKey: "academics.notifyTrackGuideTitle", bodyKey: "academics.notifyTrackGuideBody", vars: { track: data.name, name: nameOf(seat.student.user) }, url: "/faculty/supervision" } as const] : []),
    ];
    return { id: saved.id, changed: true, told };
  });
  await tell(c, done.told);
  return { id: done.id, changed: done.changed };
}

/** The average the research year asks, by the results kept here where they cover the six semesters, else as typed; what the log keeps of it. */
function averageAsked(held: { semesters: number; percent: number | null }, typed: number | undefined): { averagePercent: number; averageFrom: "RESULTS" | "TYPED" } {
  const known = held.semesters >= RESEARCH_YEAR.semesters && held.percent !== null;
  const percent = known ? held.percent! : typed;
  if (percent === undefined) throw new RuleRefusal("academics.refuseTrackAverageUnsaid", 422, { held: held.semesters, asked: RESEARCH_YEAR.semesters }, "averagePercent");
  if (percent < RESEARCH_YEAR.minPercent) throw new RuleRefusal("academics.refuseTrackAverage", 422, { percent, min: RESEARCH_YEAR.minPercent }, "averagePercent");
  return { averagePercent: percent, averageFrom: known ? "RESULTS" : "TYPED" };
}

/** Whether a standing degree certificate names the track: its finish is then not taken back. */
async function onDegree(tx: Tx, c: Caller, t: Row): Promise<boolean> {
  const degrees = await tx.examDocument.findMany({ where: { schoolId: c.schoolId, studentMembershipId: t.studentMembershipId, kind: "DEGREE", revokedAt: null }, select: { dataJson: true } });
  return degrees.some((d) => (readJson<{ tracks?: { kind: string; name: string }[] }>(d.dataJson, {}).tracks ?? []).some((x) => x.kind === t.kind && x.name === t.name));
}

/** A track finished, left, or taken up again; `guideGone`: its guide has left or has no place, so that the office names another. */
export async function setTrackState(ctx: ActiveContext, input: { id: string; status: TrackState }): Promise<{ changed: boolean; guideGone: boolean }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const at = await db.studentTrack.findFirst({ where: { id: input.id, schoolId: c.schoolId }, select: { studentMembershipId: true } });
  if (!at) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const earned = input.status === "FINISHED" ? ((await trackCredits(c.schoolId, at.studentMembershipId)).get(input.id) ?? 0) : 0;
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await holdStudent(tx, c, at.studentMembershipId);
    const t = await holdTrack(tx, c, input.id);
    if (t.status === input.status) return null;
    if (t.status === "FINISHED" && input.status === "LEFT") throw new RuleRefusal("academics.refuseTrackFinishedFirst", 409);
    if (t.status === "FINISHED" && (await onDegree(tx, c, t))) throw new RuleRefusal("academics.refuseTrackOnDegree", 409, { name: t.name });
    if (input.status === "FINISHED" && t.status !== "ACTIVE") throw new RuleRefusal("academics.refuseTrackNotStanding", 409);
    if (input.status === "FINISHED" && earned < t.creditsTenths) throw new RuleRefusal("academics.refuseTrackShort", 409, { earned: earned / 10, asked: t.creditsTenths / 10 });
    if (input.status === "ACTIVE" && t.status === "LEFT" && t.student.leftAt) throw new RuleRefusal("academics.refuseTrackNoSeat", 422);
    // Finished or left, it no longer took one of the guide's places: with none left now, or the guide gone, the office names one on the form.
    const guideGone = input.status === "ACTIVE" && t.guideMembershipId !== null && typeof (await guidePlace(tx, c, t.guideMembershipId, t.id)) === "string";
    await tx.studentTrack.update({ where: { id: t.id }, data: { status: input.status, finishedOn: input.status === "FINISHED" ? todayKey(c.timeZone) : null, ...(guideGone ? { guideMembershipId: null } : {}) } });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: input.status === "FINISHED" ? "academics.track.finish" : input.status === "LEFT" ? "academics.track.leave" : "academics.track.reopen", targetType: "Membership", targetId: t.studentMembershipId, meta: { trackId: t.id, kind: t.kind, name: t.name, ...(guideGone ? { guideGone } : {}) } }, tx);
    return { ...t, guideGone };
  });
  if (!done) return { changed: false, guideGone: false };
  // Nobody who has left the college is told of its desk's work; a finish taken back is told as the correction it is.
  if (!done.student.leftAt) await tell(c, [{ userId: done.student.userId, titleKey: "academics.notifyTrackTitle", bodyKey: input.status === "FINISHED" ? "academics.notifyTrackFinished" : input.status === "LEFT" ? "academics.notifyTrackLeft" : "academics.notifyTrackAgain", vars: { track: done.name }, url: "/student/academics" }]);
  return { changed: true, guideGone: done.guideGone };
}

/** The track one registered course is taken for, in any term, or none: then it counts to the ordinary degree. Not while a track it is of, or goes to, is finished; nor, once the degree certificate is issued, where the move would take credits from what it counted or add to them. */
export async function setTrackCourse(ctx: ActiveContext, input: { registrationId: string; trackId: string | null }): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const at = await db.courseRegistration.findFirst({ where: { id: input.registrationId, schoolId: c.schoolId, status: { not: "DROPPED" } }, select: { studentMembershipId: true } });
  if (!at) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await holdStudent(tx, c, at.studentMembershipId);
    const reg = await tx.courseRegistration.findFirst({ where: { id: input.registrationId, status: { not: "DROPPED" } }, select: { id: true, kind: true, trackId: true, registeredAt: true, offering: { select: { course: { select: { code: true, kind: true, scheme: { select: { programmeId: true } } } } } } } });
    if (!reg) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    if (reg.trackId === input.trackId) return null;
    const beside = new Map<string, boolean>();
    // Taken as an open course before they moved to its programme, a core course is now the degree's own.
    const seat = await tx.studentProgramme.findUnique({ where: { studentMembershipId: at.studentMembershipId }, select: { programmeId: true } });
    const core = reg.kind === "CORE" || (reg.offering.course.kind === "CORE" && reg.offering.course.scheme.programmeId === seat?.programmeId);
    // Both rows, by id, as another change of the same student's holds them.
    for (const id of [reg.trackId, input.trackId].filter((x) => x !== null).sort()) {
      const t = await holdTrack(tx, c, id);
      if (t.studentMembershipId !== at.studentMembershipId) throw new AccessError("access.entryNotFound", "NOT_FOUND");
      beside.set(id, besideDegree(t.kind));
      if (t.status === "FINISHED") throw new RuleRefusal("academics.refuseTrackFinishedFirst", 409);
      if (id === input.trackId && core && besideDegree(t.kind)) throw new RuleRefusal("academics.refuseTrackCore", 422, { course: reg.offering.course.code }, "trackId");
      if (id === input.trackId && t.status !== "ACTIVE") throw new RuleRefusal("academics.refuseTrackNotStanding", 409, undefined, "trackId");
    }
    if ((beside.get(reg.trackId ?? "") ?? false) !== (beside.get(input.trackId ?? "") ?? false)) {
      // A course registered after it, as of a second programme here, is none of that degree's.
      const degree = await tx.examDocument.findFirst({ where: { schoolId: c.schoolId, studentMembershipId: at.studentMembershipId, kind: "DEGREE", revokedAt: null, issuedAt: { gte: reg.registeredAt } }, orderBy: { issuedAt: "desc" }, select: { serial: true } });
      if (degree) throw new RuleRefusal("academics.refuseTrackDegreeIssued", 409, { serial: degree.serial, course: reg.offering.course.code }, "trackId");
    }
    await tx.courseRegistration.update({ where: { id: reg.id }, data: { trackId: input.trackId } });
    await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.track.course", targetType: "Membership", targetId: at.studentMembershipId, meta: { course: reg.offering.course.code, trackId: input.trackId } }, tx);
    return reg.id;
  });
  return { changed: done !== null };
}

/**
 * The students of honours with research whom the reader guides: those under way, then those who finished. Whoever left the
 * research year is not on it. No credit and no mark: those are for the student, the office, the head and the exam cell.
 */
export async function guidedStudents(ctx: ActiveContext): Promise<GuidedStudents> {
  const c = await academicsCaller(ctx, ["FACULTY", "HOD"]);
  const rows = await db.studentTrack.findMany({
    where: { schoolId: c.schoolId, guideMembershipId: c.membershipId, kind: "HONOURS_RESEARCH", status: { in: ["ACTIVE", "FINISHED"] } },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }, { id: "asc" }],
    select: { id: true, name: true, status: true, finishedOn: true, createdAt: true, programmeId: true, studentMembershipId: true, programme: { select: { code: true } }, student: { select: { studentCode: true, leftAt: true, user: { select: { name: true, preferredName: true } } } } },
  });
  const seats = rows.length ? await db.studentProgramme.findMany({ where: { schoolId: c.schoolId, studentMembershipId: { in: rows.map((r) => r.studentMembershipId) }, ...SEATED_NOW }, select: { studentMembershipId: true, programmeId: true, semester: true } }) : [];
  return {
    students: rows.map((r) => ({
      trackId: r.id, studentName: nameOf(r.student.user), studentCode: r.student.studentCode, left: r.student.leftAt !== null, programmeCode: r.programme.code, name: r.name,
      registeredOn: dateKeyInZone(r.createdAt, c.timeZone), semester: seats.find((s) => s.studentMembershipId === r.studentMembershipId && s.programmeId === r.programmeId)?.semester ?? null, status: r.status, finishedOn: r.finishedOn,
    })),
  };
}

/** The research students a teacher guides now, to say so when they leave: the office names another guide for each (staff-leaving.ts). */
export const guidedBy = async (tx: Pick<Tx, "studentTrack">, schoolId: string, membershipId: string) =>
  (await guidedNow(tx, schoolId, { guideMembershipId: membershipId })).get(membershipId) ?? 0;
