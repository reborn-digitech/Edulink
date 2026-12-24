import "server-only";
import { AICTE_ADJUNCT_PERCENT, aicteAdjunctsCounted, type AicteField } from "@edulink/contracts";
import { db } from "./db";
import { countedTeachers, leftOutOf, onStaff, staffOf, yearSpan, type StaffPerson } from "./on-the-rolls";

/**
 * THE TEACHERS THERE, AGAINST THE NUMBER AICTE ASKS (24 December 2026): the one count that its working sheet, the load page,
 * the head's and the principal's page and the phone read. A full-time teacher on the staff at any time in the session
 * counts; visiting ones only up to the share of the teachers asked that AICTE allows; part-time ones, those the college
 * took off the year's count and the principal do not.
 */
export const isVisiting = (p: Pick<StaffPerson, "appointment" | "designation">) => p.appointment === "VISITING" || p.designation === "VISITING_FACULTY";

/**
 * WHOSE A TEACHER IS, the one rule of the ratio, the councils' returns and the Board's report: the department they head,
 * else the one they belong to. Whoever heads several is counted in the one they belong to where they head it, and in the
 * first of the list otherwise, so in one department alone.
 */
export function placedBy(links: readonly { membershipId: string; departmentId: string }[], departments: readonly { id: string; hodMembershipId: string | null }[]): (p: Pick<StaffPerson, "ids" | "departmentId">) => string | null {
  const linkOf = new Map(links.map((l) => [l.membershipId, l.departmentId]));
  return (p) => {
    const headed = departments.filter((d) => d.hodMembershipId !== null && p.ids.includes(d.hodMembershipId)).map((d) => d.id);
    const linked = p.ids.flatMap((i) => linkOf.get(i) ?? []);
    const own = linked.length || !p.departmentId ? linked : [p.departmentId];
    return own.find((d) => headed.includes(d)) ?? headed[0] ?? own[0] ?? null;
  };
}

export async function teachersThere(schoolId: string, session: number, zone: string) {
  const [people, off, links, heads] = await Promise.all([
    staffOf(schoolId, ["FACULTY", "HOD", "PRINCIPAL"], zone),
    leftOutOf(schoolId, [session]),
    db.departmentFaculty.findMany({ where: { schoolId }, select: { membershipId: true, departmentId: true } }),
    db.department.findMany({ where: { schoolId, hodMembershipId: { not: null } }, orderBy: { code: "asc" }, select: { id: true, hodMembershipId: true } }),
  ]);
  const departmentOf = placedBy(links, heads);
  const span = yearSpan(session);
  const isPrincipal = (p: StaffPerson) => p.designation === "PRINCIPAL" || onStaff({ ...p, places: p.places.filter((x) => x.role === "PRINCIPAL") }, span);
  const here = people.filter((p) => onStaff(p, span));
  return {
    principals: here.filter(isPrincipal),
    teachers: here.filter((p) => !isPrincipal(p)),
    departmentOf,
    fullTimeOf: (some: readonly StaffPerson[]) => countedTeachers(some.filter((p) => !isVisiting(p)), session, off.get(session)),
  };
}
export type TeachersThere = Awaited<ReturnType<typeof teachersThere>>;

/** How many of these teachers count against what AICTE asks of the courses named, for one department or for the college. */
export function countAgainst(there: TeachersThere, staff: readonly StaffPerson[], asked: readonly { field: AicteField; teachers: number }[]) {
  const fullTime = there.fullTimeOf(staff);
  const visiting = staff.filter(isVisiting).length;
  const needed = asked.reduce((n, a) => n + a.teachers, 0);
  const fields = [...new Set(asked.map((a) => a.field))];
  // Courses of several kinds take the smallest of their shares.
  const visitingCounted = fields.length ? Math.min(...fields.map((f) => aicteAdjunctsCounted(f, visiting, needed))) : 0;
  const visitingPercent = fields.length ? Math.min(...fields.map((f) => AICTE_ADJUNCT_PERCENT[f])) : 0;
  return { fullTime, visiting, visitingCounted, visitingPercent, counted: fullTime.length + visitingCounted };
}
