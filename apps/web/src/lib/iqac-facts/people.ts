import "server-only";
import { countedTeachers, leftOutOf, leftOutReason, onRolls, onStaff, rollOf, serviceIn, staffOf, teachersOfYear, yearSpan, yearsHere, type sessionsOf, type StaffPerson } from "../on-the-rolls";
import { factGroup, STAFF_ROLES, TEACHER_ROLES, type FactsContext, type UnsureCounts, type YearPeople, type YearTeachers } from "./context";

/**
 * THE STUDENTS ON THE ROLLS AND THE TEACHERS ON THE STAFF of each year (on-the-rolls.ts), and the figures cut from them.
 */

/** The people of each year begun, for the context every group reads. */
export async function readPeople(of: { schoolId: string; zone: string; autonomous: boolean; begun: number[]; sessions: Awaited<ReturnType<typeof sessionsOf>> }): Promise<Pick<FactsContext, "counted" | "rolls" | "fullTimeBy" | "staffBy" | "leftOut" | "teachersBy">> {
  const [students, teachers, people, named] = await Promise.all([rollOf(of.schoolId, of.zone), staffOf(of.schoolId, TEACHER_ROLES, of.zone), staffOf(of.schoolId, STAFF_ROLES, of.zone), leftOutOf(of.schoolId, of.begun)]);
  // NAAC's own count (extended profile 1.1): on the rolls in the year's odd semester; an autonomous college leaves its
  // diploma students out. The platform has no level for a doctoral or a certificate programme, so neither is told apart.
  const counted = of.autonomous ? students.filter((s) => s.seat?.level !== "DIPLOMA") : students;
  // By every place the person holds, for the groups that read a row by one of them (awards, mentoring groups).
  const leftOut = new Map([...named].map(([y, off]) => [y, new Map(people.flatMap((p) => { const why = leftOutReason(p, off); return why ? p.ids.map((i) => [i, why] as const) : []; }))]));
  const fullTimeBy = new Map(of.begun.map((y) => [y, countedTeachers(teachers, y, leftOut.get(y))]));
  // A teacher taken off a year is no teacher among its staff either; one who also holds an office place stays for that.
  const stillStaff = (p: StaffPerson, y: number) => onStaff(leftOutReason(p, leftOut.get(y)) === null ? p : { ...p, places: p.places.filter((x) => !TEACHER_ROLES.includes(x.role)) }, yearSpan(y));
  return {
    counted,
    rolls: new Map(of.begun.map((y) => [y, counted.filter((s) => onRolls(s, of.sessions.get(y)!.odd))])),
    fullTimeBy,
    staffBy: new Map(of.begun.map((y) => [y, people.filter((p) => stillStaff(p, y))])),
    leftOut,
    teachersBy: of.begun.map((y) => ({
      year: y,
      partYear: fullTimeBy.get(y)!.flatMap((p) => { const { part, joined, left } = serviceIn(p, y, of.sessions.get(y)!.session); return part ? [{ id: p.id, name: p.name, joined, left }] : []; }),
      takenOff: teachersOfYear(teachers, y).length - fullTimeBy.get(y)!.length,
    })),
  };
}

/** Every full-time teacher of the window, once. */
const fullTimeOf = (c: FactsContext): StaffPerson[] => [...new Map([...c.fullTimeBy.values()].flat().map((x) => [x.userId, x])).values()];

export const people = factGroup("people", ["studentYears", "studentsLatest", "fullTimeTeachers", "phdNetTeachers", "teachersLatest", "experienceTotalYears", "staffTotal", "teachersOnce", "doctoratesOnce", "teachersFirstYear", "teachersStayed"], (c, { set }) => {
  const studentYears = c.begun.reduce((a, y) => a + c.rolls.get(y)!.length, 0);
  set("studentYears", studentYears || null, { module: "STUDENTS" });
  set("studentsLatest", c.rolls.get(c.latest)?.length || null, { module: "STUDENTS" });

  // Year by year, as NAAC asks: a teacher who has left counts in the years they taught. The figures set against each
  // other over the window (posts, doctorates, support, training) are the average of its years; the student ratio and
  // the teaching experience are the latest year's.
  const fullTime = fullTimeOf(c);
  const qualified = (p: StaffPerson) => p.qualification === "PHD" || (p.netSetQualified && !c.autonomous && !c.opts.doctoratesOnly);
  const teachersPerYear = c.average((y) => c.fullTimeBy.get(y)!.length);
  set("fullTimeTeachers", teachersPerYear || null, { module: "FACULTY", evidence: fullTime.map((t) => ({ type: "Membership", id: t.id, label: t.name })) });
  set("phdNetTeachers", teachersPerYear ? c.average((y) => c.fullTimeBy.get(y)!.filter(qualified).length) : null, { module: "FACULTY", evidence: fullTime.filter(qualified).map((t) => ({ type: "FacultyRecord", id: t.id, label: t.name })) });
  const teachersNow = c.fullTimeBy.get(c.latest) ?? [];
  set("teachersLatest", teachersNow.length || null, { module: "FACULTY", evidence: teachersNow.map((t) => ({ type: "Membership", id: t.id, label: t.name })) });
  const experience = teachersNow.reduce((a, t) => a + yearsHere(t, c.now), 0);
  set("experienceTotalYears", teachersNow.length ? Math.round(experience * 10) / 10 : null, { module: "FACULTY" });
  // The manuals of 2023 also ask for each teacher of the period once ("without repeat count"), and for those of its first year who were there in every year since.
  const doctors = fullTime.filter((p) => p.qualification === "PHD");
  set("teachersOnce", fullTime.length || null, { module: "FACULTY" });
  set("doctoratesOnce", fullTime.length ? doctors.length : null, { module: "FACULTY", evidence: doctors.map((t) => ({ type: "FacultyRecord", id: t.id, label: t.name })) });
  const first = c.fullTimeBy.get(c.begun[0]!) ?? [];
  const stayed = first.filter((p) => c.begun.every((y) => c.fullTimeBy.get(y)!.some((x) => x.userId === p.userId)));
  set("teachersFirstYear", first.length || null, { module: "FACULTY" });
  set("teachersStayed", first.length ? stayed.length : null, { module: "FACULTY", evidence: stayed.map((t) => ({ type: "Membership", id: t.id, label: t.name })) });
  set("staffTotal", c.average((y) => c.staffBy.get(y)!.length) || null, { module: "STAFF" });
});

/** The people of each year of the window that has begun, and how many of them the record cannot place. */
export function peopleByYear(c: FactsContext): { byYear: YearPeople[]; teachersBy: YearTeachers[]; unsure: UnsureCounts } {
  const fullTime = fullTimeOf(c);
  return {
    byYear: c.begun.map((y) => ({ year: y, students: c.rolls.get(y)!.length, teachers: c.fullTimeBy.get(y)!.length, doctorates: c.fullTimeBy.get(y)!.filter((p) => p.qualification === "PHD").length, staff: c.staffBy.get(y)!.length })),
    teachersBy: c.teachersBy,
    unsure: {
      studentsNoAdmissionDay: new Set([...c.rolls.values()].flat().filter((s) => !s.joinedKnown).map((s) => s.id)).size,
      studentsClosedNoDay: c.counted.filter((s) => s.closedWithNoDay).length,
      teachersNoJoiningDay: fullTime.filter((p) => p.joined === null).length,
      teachersNoRecord: fullTime.filter((p) => !p.hasRecord).length,
    },
  };
}
