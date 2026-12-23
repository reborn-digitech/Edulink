import "server-only";
import { db } from "../db";
import { todayKey } from "../dates";
import { readJsonArray } from "../json";
import { activityEvidence, headsOf, ofKinds } from "./activities";
import { factGroup, keyIn, yearEnd, yearStart } from "./context";

/** Finished, as the law colleges' summary counts them (stream-summaries.ts); and, while the year still runs, under way. */
const FINISHED = ["EVALUATED", "CREDITED"];
const UNDER_WAY = ["APPROVED", "SUBMITTED"];

/**
 * Project work: internships, projects and field projects of the latest year (NAAC 1.3.2, students who did the work, shown
 * by a report or a certificate). A proposal nobody approved and one the college refused count for nobody. The evidence
 * is the rows counted.
 */
export const projects = factGroup("projects", ["projectStudents", "projectProgrammes"], async (c, { set }) => {
  const ly = { from: yearStart(c.latest), to: yearEnd(c.latest) };
  const [fromKey, toKey] = [ly.from.toISOString().slice(0, 10), ly.to.toISOString().slice(0, 10)];
  const today = todayKey(c.zone);
  // Read over the whole window, for the programmes below; the students are the latest year's.
  const window = { from: yearStart(c.begun[0] ?? c.latest), to: ly.to };
  const [allInternships, allDone] = await Promise.all([
    db.internship.findMany({ where: { schoolId: c.schoolId, fromKey: { gte: window.from.toISOString().slice(0, 10), lte: toKey }, status: { in: [...FINISHED, ...UNDER_WAY] } }, select: { id: true, studentMembershipId: true, companyName: true, fromKey: true, status: true } }),
    db.project.findMany({ where: { schoolId: c.schoolId, createdAt: { gte: window.from, lte: ly.to } }, select: { id: true, title: true, studentMembershipIds: true, createdAt: true } }),
  ]);
  const counts = (i: { fromKey: string; status: string }) => FINISHED.includes(i.status) || (i.fromKey >= fromKey && today <= toKey);
  const internships = allInternships.filter((i) => i.fromKey >= fromKey && counts(i));
  const done = allDone.filter((p) => p.createdAt >= ly.from);
  const students = new Set([...internships.map((i) => i.studentMembershipId), ...done.flatMap((p) => readJsonArray<string>(p.studentMembershipIds))]);
  // The programmes with such work in the period, by the students who did it (1.3.3 of the autonomous manual, 2023).
  const worked = new Set([...allInternships.filter(counts).map((i) => i.studentMembershipId), ...allDone.flatMap((p) => readJsonArray<string>(p.studentMembershipIds))]);
  const offered = new Set(c.programmes.map((p) => p.id));
  const programmes = new Set(c.counted.filter((s) => worked.has(s.id)).map((s) => s.seat?.programmeId).filter((id): id is string => !!id && offered.has(id)));
  set("projectProgrammes", c.programmes.length ? programmes.size : null, { module: "ACADEMICS" });
  // A field project entered ahead of its day has not been done yet.
  const field = ofKinds(c.activities, "FIELD_PROJECT").filter((a) => keyIn(a.at, fromKey, toKey) && a.at <= today);
  set("projectStudents", students.size + headsOf(field), { evidence: [...internships.map((i) => ({ type: "Internship", id: i.id, label: i.companyName })), ...done.map((p) => ({ type: "Project", id: p.id, label: p.title })), ...activityEvidence(field)] });
});
