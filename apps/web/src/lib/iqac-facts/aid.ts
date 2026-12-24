import "server-only";
import { naacLevelsOut } from "../programme-facts";
import { studentAid } from "../student-aid";
import { factGroup } from "./context";

/** SCHOLARSHIPS and the college's own fee concessions: the students helped, once a year each (NAAC metric 5.1.1). */
export const aid = factGroup("aid", ["scholarshipBeneficiaries"], async (c, { set }) => {
  // The years begun alone, as the students they are set against are counted: help for the coming year is often approved before it begins.
  const years = await studentAid(c.schoolId, c.begun, { without: naacLevelsOut(c.autonomous) });
  set("scholarshipBeneficiaries", years.reduce((a, y) => a + y.students.size, 0), { evidence: years.flatMap((y) => y.evidence) });
});
