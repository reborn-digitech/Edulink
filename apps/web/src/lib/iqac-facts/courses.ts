import "server-only";
import { db } from "../db";
import { factGroup } from "./context";

/** ACADEMICS: the programmes, their schemes and courses. The programmes are read once for the context, as the seats (seats.ts) are theirs too. */
export type ProgrammeRow = { id: string; code: string; intake: number };

export const readProgrammes = (schoolId: string): Promise<ProgrammeRow[]> => db.programme.findMany({ where: { schoolId, archivedAt: null }, select: { id: true, code: true, intake: true } });

export const courses = factGroup("courses", ["programmes", "programmesRevised", "cbcsProgrammes", "totalCourses", "newCourses"], async (c, { set }) => {
  const [schemes, taught] = await Promise.all([
    db.scheme.findMany({ where: { schoolId: c.schoolId }, select: { id: true, programmeId: true, effectiveYear: true } }),
    db.course.findMany({ where: { schoolId: c.schoolId }, select: { id: true, code: true, kind: true, schemeId: true } }),
  ]);
  set("programmes", c.programmes.length || null, { module: "ACADEMICS" });
  const schemeOf = new Map(schemes.map((s) => [s.id, s]));
  const revised = new Set(schemes.filter((s) => c.years.includes(s.effectiveYear)).map((s) => s.programmeId));
  set("programmesRevised", c.programmes.length ? revised.size : null, { module: "ACADEMICS" });
  const cbcs = new Set(taught.filter((x) => x.kind !== "CORE").map((x) => schemeOf.get(x.schemeId)?.programmeId).filter(Boolean));
  set("cbcsProgrammes", c.programmes.length ? cbcs.size : null, { module: "ACADEMICS" });
  set("totalCourses", taught.length || null, { module: "ACADEMICS" });
  const inWindow = (x: { schemeId: string }) => c.years.includes(schemeOf.get(x.schemeId)?.effectiveYear ?? -1);
  const olderCodes = new Set(taught.filter((x) => !inWindow(x)).map((x) => x.code));
  set("newCourses", taught.length ? taught.filter((x) => inWindow(x) && !olderCodes.has(x.code)).length : null, { module: "ACADEMICS" });
});
