import "server-only";
import { db } from "./db";
import { yearKeyOf } from "./college-office";

/**
 * THE STUDENTS HELPED WITH THEIR FEES IN A YEAR, for the returns and the accreditation figures: those with a
 * scholarship sanctioned or paid, and those with the college's own concession approved and not withdrawn. A student is
 * counted once a year however many schemes help them, so the kinds of help below can add up to more than `students`.
 */
export type AidYear = {
  year: number;
  /** Everybody helped, each once. */
  students: Set<string>;
  /** Those with a scholarship on record, each once: the national survey asks for these alone. */
  scholars: Set<string>;
  /** By a government's scheme; by the college's concession or its alumni's fund; by a scheme the record only calls "other". */
  government: Set<string>;
  institution: Set<string>;
  other: Set<string>;
  /** How many hold a claim under each scheme: a student with two stands under both. */
  byScheme: Map<string, number>;
  /** The rows behind it. A concession's own reason is private to the student's fees, so it is never a label. */
  evidence: { type: string; id: string; label: string }[];
};

/** `without`: the levels whose students NAAC does not count (naacLevelsOut), so that none of them stands among those helped either. */
export async function studentAid(schoolId: string, years: readonly number[], { without = [] }: { without?: readonly string[] } = {}): Promise<AidYear[]> {
  if (!years.length) return [];
  const among = without.length ? { NOT: { student: { academicSeat: { programme: { level: { in: [...without] } } } } } } : {};
  const label = new Map(years.map((y) => [yearKeyOf(new Date(Date.UTC(y, 5, 1))), y]));
  const [claims, concessions] = await Promise.all([
    db.scholarshipClaim.findMany({ where: { schoolId, ...among, academicYear: { in: [...label.keys()] }, status: { in: ["SANCTIONED", "DISBURSED"] } }, orderBy: { id: "asc" }, select: { id: true, studentMembershipId: true, academicYear: true, scheme: true, alumniGiftId: true } }),
    db.feeConcession.findMany({ where: { schoolId, ...among, revokedAt: null, approvalStatus: "APPROVED", value: { gt: 0 }, year: { startDate: { gte: new Date(Date.UTC(Math.min(...years), 0, 1)) } } }, orderBy: { id: "asc" }, select: { id: true, studentMembershipId: true, year: { select: { startDate: true } } } }),
  ]);
  const out = new Map(years.map((year): [number, AidYear] => [year, { year, students: new Set(), scholars: new Set(), government: new Set(), institution: new Set(), other: new Set(), byScheme: new Map(), evidence: [] }]));
  for (const c of claims) {
    const of = out.get(label.get(c.academicYear)!)!;
    const giver = c.alumniGiftId ? of.institution : c.scheme === "OTHER" ? of.other : of.government;
    for (const who of [of.students, of.scholars, giver]) who.add(c.studentMembershipId);
    of.byScheme.set(c.scheme, (of.byScheme.get(c.scheme) ?? 0) + 1);
    of.evidence.push({ type: "ScholarshipClaim", id: c.id, label: `${c.scheme} ${c.academicYear}` });
  }
  for (const c of concessions) {
    const key = yearKeyOf(c.year.startDate);
    const of = out.get(label.get(key) ?? NaN);
    if (!of) continue;
    for (const who of [of.students, of.institution]) who.add(c.studentMembershipId);
    of.evidence.push({ type: "FeeConcession", id: c.id, label: "FEE_CONCESSION " + key });
  }
  return years.map((y) => out.get(y)!);
}
