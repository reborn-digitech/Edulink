import "server-only";
import { besideDegree, type Track } from "@edulink/contracts";
import { nameOf } from "./academics";
import { db } from "./db";

/** `of`: each course's track. `beside`: those of them that do not count to the ordinary degree. */
export type TrackCourses = { of: Map<string, string>; beside: Set<string> };

/**
 * THE COURSES TAKEN FOR A MINOR, HONOURS OR THE RESEARCH YEAR (ACAD-07, 29 December 2026). A registration names the track a
 * course is taken for; the credits of a minor's or honours' course then count to that and not to the ordinary degree. The
 * research year's do both (`besideDegree`): it is the degree's own fourth year, and its project is among the credits the scheme asks. What reads a result asks here:
 * the degree's own check and papers (exam-cell-after.ts), the student's page and the office's (academics-tracks.ts, which
 * writes the tracks). A course's result is of the student's newest registration of it that is not dropped. A track that was
 * left keeps its courses beside the degree until the office gives one back to it.
 */
export async function trackCoursesOf(schoolId: string, studentMembershipIds: readonly string[], tx: Pick<typeof db, "courseRegistration"> = db): Promise<Map<string, TrackCourses>> {
  const out = new Map(studentMembershipIds.map((id) => [id, { of: new Map<string, string>(), beside: new Set<string>() }]));
  const where = { schoolId, status: { not: "DROPPED" } };
  const named = await tx.courseRegistration.findMany({ where: { ...where, studentMembershipId: { in: [...studentMembershipIds] }, trackId: { not: null } }, select: { studentMembershipId: true, offering: { select: { courseId: true } } } });
  if (named.length === 0) return out;
  const rows = await tx.courseRegistration.findMany({
    where: { ...where, studentMembershipId: { in: [...new Set(named.map((r) => r.studentMembershipId))] }, offering: { courseId: { in: [...new Set(named.map((r) => r.offering.courseId))] } } },
    orderBy: [{ registeredAt: "asc" }, { id: "asc" }],
    select: { studentMembershipId: true, trackId: true, track: { select: { kind: true } }, offering: { select: { courseId: true } } },
  });
  for (const r of rows) {
    const mine = out.get(r.studentMembershipId)!;
    const id = r.offering.courseId;
    mine.of.delete(id);
    mine.beside.delete(id);
    if (r.trackId) mine.of.set(id, r.trackId);
    if (r.track && besideDegree(r.track.kind)) mine.beside.add(id);
  }
  return out;
}

/** A student's minors and honours, whatever their state: the credits of a course of one are outside the term's. */
export const minorsOf = async (schoolId: string, studentMembershipId: string): Promise<Set<string>> =>
  new Set((await db.studentTrack.findMany({ where: { schoolId, studentMembershipId }, select: { id: true, kind: true } })).filter((x) => besideDegree(x.kind)).map((x) => x.id));

/** The credits passed for each track, in tenths. */
export function earnedByTrack(passed: readonly { courseId: string; tenths: number }[], courses: ReadonlyMap<string, string>): Map<string, number> {
  const earned = new Map<string, number>();
  for (const p of passed) {
    const track = courses.get(p.courseId);
    if (track) earned.set(track, (earned.get(track) ?? 0) + p.tenths);
  }
  return earned;
}

export const TRACK_READ = { id: true, kind: true, name: true, fromSemester: true, creditsTenths: true, status: true, finishedOn: true, guide: { select: { user: { select: { name: true, preferredName: true } } } } } as const;
type TrackRead = { id: string; kind: string; name: string; fromSemester: number; creditsTenths: number; status: string; finishedOn: string | null; guide: { user: { name: string; preferredName: string | null } } | null };
export const trackView = (t: TrackRead, earned: ReadonlyMap<string, number>): Track => ({ id: t.id, kind: t.kind, name: t.name, fromSemester: t.fromSemester, creditsTenths: t.creditsTenths, earnedTenths: earned.get(t.id) ?? 0, status: t.status, finishedOn: t.finishedOn, guideName: t.guide ? nameOf(t.guide.user) : null });

/** A student's tracks, the oldest first: of one programme where it is named, as a later degree here does not carry an earlier one's. */
export const tracksOf = (schoolId: string, studentMembershipId: string, programmeId?: string) =>
  db.studentTrack.findMany({ where: { schoolId, studentMembershipId, ...(programmeId ? { programmeId } : {}) }, orderBy: [{ fromSemester: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: TRACK_READ });
