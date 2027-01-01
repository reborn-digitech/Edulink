import "server-only";
import { db } from "./db";
import { departmentsOfMember } from "./academics";
import { notify } from "./notify";
import { nameOf } from "./placement";

/**
 * WHAT A TEACHER WHO LEAVES STILL GUIDES: internships whose teacher can still be changed (placement-internships.ts
 * changeInternshipTeacher) and projects with no final marks. The office reads it on the leaving's page; the placement
 * cell and the heads, who name another teacher, are told once, when the leaving is recorded or kept for a later day.
 */
export type Guiding = { internships: number; projects: number };

export async function openGuiding(schoolId: string, membershipIds: readonly string[]): Promise<Map<string, Guiding>> {
  if (!membershipIds.length) return new Map();
  const [internships, projects] = await Promise.all([
    db.internship.groupBy({ by: ["facultyMembershipId"], where: { schoolId, facultyMembershipId: { in: [...membershipIds] }, status: { in: ["APPROVED", "SUBMITTED", "EVALUATED"] } }, _count: true }),
    db.project.groupBy({ by: ["guideMembershipId"], where: { schoolId, guideMembershipId: { in: [...membershipIds] }, marks: null }, _count: true }),
  ]);
  const out = new Map<string, Guiding>();
  const at = (id: string) => out.get(id) ?? out.set(id, { internships: 0, projects: 0 }).get(id)!;
  for (const r of internships) at(r.facultyMembershipId!).internships = r._count;
  for (const r of projects) at(r.guideMembershipId).projects = r._count;
  return out;
}

/** The placement cell, and the heads of the leaver's departments; with none of those there, every head. A failed notice is logged and never undoes the leaving. */
export async function tellToGuideInstead(schoolId: string, membershipId: string): Promise<void> {
  try {
    const open = (await openGuiding(schoolId, [membershipId])).get(membershipId);
    if (!open) return;
    const [leaver, departments, staff] = await Promise.all([
      db.membership.findFirstOrThrow({ where: { id: membershipId, schoolId }, select: { user: { select: { name: true, preferredName: true } } } }),
      departmentsOfMember(schoolId, membershipId),
      db.membership.findMany({ where: { schoolId, role: { in: ["TPO", "HOD"] }, status: "ACTIVE", leftAt: null, id: { not: membershipId } }, select: { id: true, userId: true, role: true } }),
    ]);
    const heading = new Set((await db.department.findMany({ where: { schoolId, id: { in: departments } }, select: { hodMembershipId: true } })).map((d) => d.hodMembershipId));
    const heads = staff.filter((m) => m.role === "HOD");
    const theirs = heads.filter((m) => heading.has(m.id));
    const told = new Map([...(theirs.length ? theirs : heads).map((m) => [m.userId, "/hod/projects"] as const), ...staff.filter((m) => m.role === "TPO").map((m) => [m.userId, "/placement/internships"] as const)]);
    for (const [userId, url] of told) await notify({ userId, schoolId, kind: "SYSTEM", titleKey: "people.guideLeavingTitle", titleVars: { name: nameOf(leaver.user) }, bodyKey: "people.guideLeavingBody", bodyVars: open, url });
  } catch (error) {
    console.error("[open-guiding] nobody was told to name another guide", error instanceof Error ? error.name : "error");
  }
}
