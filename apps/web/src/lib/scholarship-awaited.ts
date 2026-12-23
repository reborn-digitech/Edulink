import "server-only";
import { SCHOLARSHIP_ELIGIBLE_HEAD_KINDS } from "@edulink/contracts";
import { db } from "./db";
import { DEMAND_ORDER } from "./fees";
import { claimReceivable } from "./college-fees";
import { yearKeyOf } from "./college-office";
import { readJson } from "./json";

/**
 * WHAT THE STATE STILL OWES ON A STUDENT'S FEES: the one place it is worked out, for the ledger, the dues check, the
 * overdue lists, the reminders, the agenda and what a guardian is asked to pay online, so a student has one balance.
 *
 * EACH CLAIM AGAINST ITS OWN YEAR'S FEE. A year's claims still to be paid (`claimReceivable`) are set against that
 * year's unpaid demands with a head a scheme pays (tuition, development, examination), in due order, and against the
 * part of a balance carried into a later year that came from them, never more than a demand still owes.
 *
 * ONLY WHERE THE MONEY WILL GO. A hostel or mess bill and a library fine are the student's own: the State's money is
 * never put on them when it comes (scholarships.ts postDisbursement), so it is not counted against them while it is
 * awaited either. `demandsStatePays` answers both questions, so nobody's balance turns on the day the State pays.
 *
 * WHY: a college may not keep a student from an examination, a class, a hostel or a certificate because a scholarship
 * is late, nor make the student pay for the delay (Supreme Court, 15 January 2026, 2026 INSC 62, paragraph 45(viii)).
 *
 * Plain reads; the caller has bound the person and the school.
 */

type Row = { id: string; studentMembershipId: string; academicYearId: string; status: string; netPaise: number; paidPaise: number; linesJson: string; carriedToDemandId: string | null };
type Part = { yearKey: string; paise: number };

const owedOn = (d: Row) => Math.max(0, d.netPaise - d.paidPaise);

/**
 * WHICH OPEN DEMANDS A SCHOLARSHIP PAYS, in due order, and how much of each by the academic year whose claim pays it.
 * The one answer for what is awaited from the State and for where its money goes when it comes.
 */
export async function demandsStatePays(schoolId: string, studentIds: string[]): Promise<{ id: string; studentMembershipId: string; owedPaise: number; byYear: Map<string, number> }[]> {
  const [rows, years, heads, fines] = await Promise.all([
    db.feeDemand.findMany({ where: { schoolId, studentMembershipId: { in: studentIds }, status: { in: ["OPEN", "PART", "CARRIED"] } }, orderBy: DEMAND_ORDER, select: { id: true, studentMembershipId: true, academicYearId: true, status: true, netPaise: true, paidPaise: true, linesJson: true, carriedToDemandId: true } }),
    db.academicYear.findMany({ where: { schoolId }, select: { id: true, startDate: true } }),
    db.feeHead.findMany({ where: { schoolId, kind: { in: [...SCHOLARSHIP_ELIGIBLE_HEAD_KINDS] } }, select: { id: true } }),
    db.libraryFine.findMany({ where: { schoolId, demandId: { not: null }, member: { membershipId: { in: studentIds } } }, select: { demandId: true } }),
  ]);
  const yearKey = new Map(years.map((y) => [y.id, yearKeyOf(y.startDate)]));
  const covered = new Set(heads.map((h) => h.id));
  const fine = new Set(fines.map((f) => f.demandId));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const split = (d: Row, paise: number): Part[] => {
    if (fine.has(d.id)) return [];
    const lines = readJson<{ headId: string; grossPaise?: number }[]>(d.linesJson, []);
    // A balance carried from an earlier year has one line per old demand, the line's head being that demand's id
    // (fees-reports.ts carryForward): it is still that year's fee, and that year's claim is the one that pays it.
    const from = lines.map((l) => ({ old: byId.get(l.headId), paise: l.grossPaise ?? 0 })).filter((x): x is { old: Row; paise: number } => x.old?.carriedToDemandId === d.id);
    if (from.length > 0) return from.flatMap((x) => split(x.old, Math.min(x.paise, paise)));
    return lines.some((l) => covered.has(l.headId)) ? [{ yearKey: yearKey.get(d.academicYearId) ?? "", paise }] : [];
  };
  return rows.filter((d) => d.status !== "CARRIED" && owedOn(d) > 0).flatMap((d) => {
    const byYear = new Map<string, number>();
    for (const p of split(d, owedOn(d))) byYear.set(p.yearKey, Math.min(owedOn(d), (byYear.get(p.yearKey) ?? 0) + p.paise));
    return byYear.size > 0 ? [{ id: d.id, studentMembershipId: d.studentMembershipId, owedPaise: owedOn(d), byYear }] : [];
  });
}

/**
 * The scholarship still awaited on each open demand, by demand id, for these students or, with none named, everybody
 * at the college. A demand not in the answer has none. One read where nobody has a claim waiting (every school).
 */
export async function awaitedByDemand(schoolId: string, studentIds?: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (studentIds?.length === 0) return out;
  const claims = await db.scholarshipClaim.findMany({ where: { schoolId, status: { in: ["APPLIED", "SANCTIONED"] }, ...(studentIds ? { studentMembershipId: { in: studentIds } } : {}) }, select: { studentMembershipId: true, academicYear: true, status: true, expectedPaise: true, sanctionedPaise: true, disbursedPaise: true } });
  const pool = new Map<string, number>();
  const key = (studentId: string, yearKey: string) => `${studentId}|${yearKey}`;
  for (const c of claims) pool.set(key(c.studentMembershipId, c.academicYear), (pool.get(key(c.studentMembershipId, c.academicYear)) ?? 0) + claimReceivable(c));
  if (claims.length === 0) return out;
  for (const d of await demandsStatePays(schoolId, [...new Set(claims.map((c) => c.studentMembershipId))])) {
    for (const [yearKey, paise] of d.byYear) {
      const k = key(d.studentMembershipId, yearKey);
      const take = Math.min(pool.get(k) ?? 0, paise, d.owedPaise - (out.get(d.id) ?? 0));
      if (take <= 0) continue;
      pool.set(k, pool.get(k)! - take);
      out.set(d.id, (out.get(d.id) ?? 0) + take);
    }
  }
  return out;
}
