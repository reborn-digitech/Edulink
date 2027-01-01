import "server-only";
import type { ClassKind, CourseAttendance } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { academicsCaller, currentTerm, divisionNames, hodDepartments, headsDepartment, nameOf, namesOf } from "./academics";
import { attendanceRows } from "./academics-attendance";
import { isEligible, percentOf } from "./academics-rules";
import { readTeachersBefore, teacherOfLecture } from "./lecture-teacher";
import { todayKey } from "./dates";
import type { ActiveContext } from "./session";

/**
 * THE REGISTER AND THE SHORTAGE LIST, TO PRINT (ACAD-14, 29 December 2026): what an inspection asks to see on paper.
 * Read only; opening one tells no student anything, unlike the head's list of defaulters.
 */

export type RegisterClass = { id: string; dateKey: string; startMinute: number; endMinute: number; kind: ClassKind; batch: string | null; topic: string | null; takenBy: string | null; attended: number; marked: number };
export type RegisterStudent = {
  id: string;
  name: string;
  rollNumber: number | null;
  studentCode: string | null;
  /** They have left the college, or are of another division now: their marks here stay on the register. */
  standing: "HERE" | "LEFT" | "MOVED";
  /** By class: PRESENT, ABSENT or LATE. */
  marks: Record<string, string>;
  held: number;
  attended: number;
  percent: number | null;
  /** The course's figure the exam form is decided on, with what was marked in a division they were in before; null for one who is not of this class now. */
  course: CourseAttendance | null;
};
export type Register = {
  offeringId: string;
  courseCode: string;
  courseName: string;
  divisionName: string | null;
  termName: string;
  startsOn: string;
  endsOn: string;
  facultyName: string | null;
  classes: RegisterClass[];
  notHeld: { id: string; dateKey: string; startMinute: number; endMinute: number; kind: ClassKind; reason: string }[];
  /** Classes of a day already past that were opened and never marked. */
  unmarked: number;
  students: RegisterStudent[];
};

type Reader = Awaited<ReturnType<typeof academicsCaller>>;

/** The course's teacher, one who taught it earlier in the term, the head of its department, the office and the principal. */
async function readableOffering(c: Reader, offeringId: string) {
  const o = await db.courseOffering.findFirst({
    where: { id: offeringId, schoolId: c.schoolId },
    select: { id: true, termId: true, divisionId: true, facultyMembershipId: true, teachersBeforeJson: true, term: { select: { name: true, startsOn: true, endsOn: true } }, course: { select: { code: true, name: true, scheme: { select: { programme: { select: { departmentId: true } } } } } } },
  });
  if (!o) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const may = c.role === "ADMIN" || c.role === "PRINCIPAL" || o.facultyMembershipId === c.membershipId || readTeachersBefore(o.teachersBeforeJson).some((x) => x.membershipId === c.membershipId) || (c.role === "HOD" && (await headsDepartment(c, o.course.scheme.programme.departmentId)));
  if (!may) throw new AccessError("academics.refuseNotYours");
  return o;
}

const READERS = ["FACULTY", "HOD", "ADMIN", "PRINCIPAL"] as const;
const byRoll = (a: { rollNumber: number | null; name: string; id: string }, b: { rollNumber: number | null; name: string; id: string }) => (a.rollNumber ?? 9999) - (b.rollNumber ?? 9999) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/** Roll numbers and codes of students, the roll number being that of the division of their seat. */
async function peopleOf(ids: string[]) {
  const rows = await db.membership.findMany({ where: { id: { in: ids } }, select: { id: true, leftAt: true, studentCode: true, user: { select: { name: true, preferredName: true } }, academicSeat: { select: { prn: true, divisionId: true } }, enrollments: { where: { status: "ACTIVE", class: { division: { isNot: null } } }, select: { rollNumber: true, class: { select: { division: { select: { id: true } } } } } } } });
  return new Map(rows.map((r) => [r.id, { name: nameOf(r.user), left: r.leftAt !== null, code: r.academicSeat?.prn ?? r.studentCode, rollNumber: r.enrollments.find((e) => e.class.division?.id === r.academicSeat?.divisionId)?.rollNumber ?? null }]));
}

export async function registerRows(ctx: ActiveContext, offeringId: string): Promise<Register> {
  const c = await academicsCaller(ctx, READERS);
  const o = await readableOffering(c, offeringId);
  const [lectures, regs, divisions] = await Promise.all([
    db.lecture.findMany({
      where: { schoolId: c.schoolId, offeringId: o.id, OR: [{ cancelledAt: null }, { cancelReason: { not: null } }] },
      select: { id: true, dateKey: true, startMinute: true, endMinute: true, kind: true, topic: true, cancelledAt: true, cancelReason: true, facultyMembershipId: true, substituteMembershipId: true, offering: { select: { facultyMembershipId: true } }, labBatch: { select: { name: true } }, attendance: { select: { studentMembershipId: true, status: true } } },
      orderBy: [{ dateKey: "asc" }, { startMinute: "asc" }, { id: "asc" }],
    }),
    db.courseRegistration.findMany({ where: { schoolId: c.schoolId, offeringId: o.id }, select: { studentMembershipId: true, status: true } }),
    divisionNames([o.divisionId]),
  ]);
  const held = lectures.filter((l) => !l.cancelledAt && l.attendance.length);
  const marks = new Map<string, Record<string, string>>();
  for (const l of held) for (const a of l.attendance) marks.set(a.studentMembershipId, { ...marks.get(a.studentMembershipId), [l.id]: a.status });
  const here = new Set(regs.filter((r) => r.status === "REGISTERED").map((r) => r.studentMembershipId));
  const ids = [...new Set([...here, ...marks.keys()])];
  const [people, names, figures] = await Promise.all([
    peopleOf(ids),
    namesOf([o.facultyMembershipId, ...held.map((l) => l.substituteMembershipId ?? teacherOfLecture(l))]),
    attendanceRows(c.schoolId, o.termId, { offeringIds: [o.id] }),
  ]);
  const figureOf = new Map(figures.map((f) => [f.studentMembershipId, f]));
  const today = todayKey(c.timeZone);
  return {
    offeringId: o.id,
    courseCode: o.course.code,
    courseName: o.course.name,
    divisionName: o.divisionId ? (divisions.get(o.divisionId) ?? null) : null,
    termName: o.term.name,
    startsOn: o.term.startsOn,
    endsOn: o.term.endsOn,
    facultyName: o.facultyMembershipId ? (names.get(o.facultyMembershipId) ?? null) : null,
    classes: held.map((l) => ({ id: l.id, dateKey: l.dateKey, startMinute: l.startMinute, endMinute: l.endMinute, kind: l.kind as ClassKind, batch: l.labBatch?.name ?? null, topic: l.topic, takenBy: names.get(l.substituteMembershipId ?? teacherOfLecture(l) ?? "") ?? null, attended: l.attendance.filter((a) => a.status !== "ABSENT").length, marked: l.attendance.length })),
    notHeld: lectures.filter((l) => l.cancelledAt).map((l) => ({ id: l.id, dateKey: l.dateKey, startMinute: l.startMinute, endMinute: l.endMinute, kind: l.kind as ClassKind, reason: l.cancelReason! })),
    unmarked: lectures.filter((l) => !l.cancelledAt && !l.attendance.length && l.dateKey < today).length,
    students: ids
      .map((id): RegisterStudent => {
        const p = people.get(id)!;
        const own = marks.get(id) ?? {};
        const all = Object.values(own);
        const attended = all.filter((s) => s !== "ABSENT").length;
        return { id, name: p.name, rollNumber: here.has(id) ? p.rollNumber : null, studentCode: p.code, standing: p.left ? "LEFT" : here.has(id) ? "HERE" : "MOVED", marks: own, held: all.length, attended, percent: percentOf(attended, all.length), course: here.has(id) ? (figureOf.get(id) ?? null) : null };
      })
      .sort(byRoll),
  };
}

export type ShortageRow = CourseAttendance & { studentMembershipId: string; name: string; rollNumber: number | null; studentCode: string | null; divisionName: string | null };
export type ShortageList = { term: { id: string; name: string } | null; terms: { id: string; name: string }[]; rows: ShortageRow[] };

/**
 * Who stands below their programme's rule in a term, course by course, those excused among them and said to be so: the
 * list is what the attendance is, and the excuse is what was decided on it. Why somebody was excused is not on it.
 * One course's for its teacher, a head's departments', or the college's.
 */
export async function shortageList(ctx: ActiveContext, query: { termId?: string; offeringId?: string }): Promise<ShortageList> {
  const c = await academicsCaller(ctx, READERS);
  const offering = query.offeringId ? await readableOffering(c, query.offeringId) : null;
  if (!offering && c.role === "FACULTY") throw new AccessError("academics.refuseNotYours");
  const [terms, now] = await Promise.all([db.academicTerm.findMany({ where: { schoolId: c.schoolId }, select: { id: true, name: true }, orderBy: [{ startsOn: "desc" }, { id: "asc" }] }), currentTerm(c.schoolId, todayKey(c.timeZone))]);
  const wanted = offering?.termId ?? query.termId ?? now?.id;
  const term = terms.find((x) => x.id === wanted) ?? null;
  if (!term) return { term: null, terms, rows: [] };
  const all = await attendanceRows(c.schoolId, term.id, offering ? { offeringIds: [offering.id] } : c.role === "HOD" ? { departmentIds: (await hodDepartments(c)).map((d) => d.id) } : {});
  const short = all.filter((r) => !isEligible(r.percent, r.threshold, false));
  const offerings = await db.courseOffering.findMany({ where: { id: { in: [...new Set(short.map((r) => r.offeringId))] } }, select: { id: true, divisionId: true } });
  const [people, divisions] = await Promise.all([peopleOf([...new Set(short.map((r) => r.studentMembershipId))]), divisionNames(offerings.map((x) => x.divisionId))]);
  const divisionOf = new Map(offerings.map((x) => [x.id, x.divisionId ? (divisions.get(x.divisionId) ?? null) : null]));
  return {
    term,
    terms,
    rows: short
      .map((r) => ({ ...r, rollNumber: people.get(r.studentMembershipId)?.rollNumber ?? null, studentCode: people.get(r.studentMembershipId)?.code ?? null, divisionName: divisionOf.get(r.offeringId) ?? null }))
      .sort((a, b) => a.courseCode.localeCompare(b.courseCode) || (a.divisionName ?? "").localeCompare(b.divisionName ?? "") || byRoll({ ...a, id: a.studentMembershipId }, { ...b, id: b.studentMembershipId }) || a.offeringId.localeCompare(b.offeringId)),
  };
}

/** What a paper of a course is headed with. Whoever calls has proved the reader may see the course. */
export async function courseHeading(schoolId: string, offeringId: string): Promise<{ courseCode: string; courseName: string; divisionName: string | null; termName: string; facultyName: string | null }> {
  const o = await db.courseOffering.findFirstOrThrow({ where: { id: offeringId, schoolId }, select: { divisionId: true, facultyMembershipId: true, term: { select: { name: true } }, course: { select: { code: true, name: true } } } });
  const [divisions, names] = await Promise.all([divisionNames([o.divisionId]), namesOf([o.facultyMembershipId])]);
  return { courseCode: o.course.code, courseName: o.course.name, divisionName: divisions.get(o.divisionId ?? "") ?? null, termName: o.term.name, facultyName: names.get(o.facultyMembershipId ?? "") ?? null };
}

/** A term's courses for the office's choice of a register to print. */
export async function registerChoices(ctx: ActiveContext, termId: string | null): Promise<{ id: string; label: string }[]> {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  if (!termId) return [];
  const rows = await db.courseOffering.findMany({ where: { schoolId: c.schoolId, termId }, select: { id: true, divisionId: true, course: { select: { code: true, name: true } } }, orderBy: [{ course: { code: "asc" } }, { id: "asc" }] });
  const divisions = await divisionNames(rows.map((r) => r.divisionId));
  return rows.map((r) => ({ id: r.id, label: [r.course.code, r.course.name, r.divisionId ? divisions.get(r.divisionId) : null].filter(Boolean).join(" · ") }));
}
