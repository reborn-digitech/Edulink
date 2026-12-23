import "server-only";
import { db } from "../db";
import { yearSpan } from "../on-the-rolls";
import { factGroup } from "./context";

/** The teachers who keep a mentoring group (ACADEMICS) in a term of the latest year begun, the year whose students the ratio divides, each PERSON once. */
export const mentors = factGroup("mentors", ["mentors"], async (c, { set }) => {
  const { from, to } = yearSpan(c.latest);
  const groups = await db.mentoringGroup.findMany({ where: { schoolId: c.schoolId, term: { startsOn: { gte: from, lte: to } } }, select: { facultyMembershipId: true }, distinct: ["facultyMembershipId"] });
  const keepers = groups.map((g) => g.facultyMembershipId).filter((id) => !c.leftOut.get(c.latest)?.has(id));
  const persons = keepers.length ? await db.membership.findMany({ where: { schoolId: c.schoolId, id: { in: keepers } }, select: { userId: true }, distinct: ["userId"] }) : [];
  set("mentors", persons.length || null, { module: "ACADEMICS" });
});
