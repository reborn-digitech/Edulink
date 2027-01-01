import "server-only";
import { caseDays, grievanceInquiryDays, nextCaseDay } from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import { db } from "../db";
import { complaintTimes, type ComplaintTimes } from "../grievance-limits";
import { forCaseDesk } from "../tenant-context";
import { notNamedIn } from "./access";
import { emptiedOf, pastItsYears } from "./purge";

/**
 * EVERY COUNT OF COMPLAINTS (24 Dec 2026): the quality cell's home, the principal's pages, the ragging squad's register,
 * the operator's count and NAAC's figure read them here, so that one complaint reads the same in all five. Whether it is
 * late stands in its case, which the database shows inside the case desk alone: read anywhere else, an inquiry that has
 * ended would silently be late again. What leaves this file is numbers, days and states, never a word, a step or a person.
 */
type Of = { schoolId: string; zone: string; now: Date };
/**
 * Whose eyes a count is for: whoever is named in a case, or made the complaint, never finds it in a number. WHOLE is for
 * the operator's count and NAAC's figure, which stand beside no kind, and for a person's own complaints, which are no count.
 */
export type SeenBy = { userId: string } | "WHOLE";
type Row = { id: string; kind: string; status: string; filedAt: Date; times: ComplaintTimes };

async function read(of: Of, where: Prisma.GrievanceWhereInput, by: SeenBy): Promise<Row[]> {
  const found = await forCaseDesk(() =>
    db.grievance.findMany({
      where: { ...where, schoolId: of.schoolId },
      orderBy: [{ filedAt: "desc" }, { id: "desc" }],
      select: {
        id: true, kind: true, status: true, filedAt: true, dueOn: true, resolvedAt: true,
        steps: { where: { code: "WITHDRAWN", struckAt: null }, select: { at: true } },
        // The two steps by which an inquiry is over, and no other.
        caseFile: { select: { receivedAt: true, closedAt: true, steps: { where: { struckAt: null, code: { in: ["INQUIRY_ENDED", "CONCILIATION_SETTLED"] } }, select: { code: true, at: true } } } },
      },
    }),
  );
  const shown = by === "WHOLE" ? null : new Set(await notNamedIn({ schoolId: of.schoolId, userId: by.userId }, found.map((g) => g.id)));
  return found.flatMap((g) => (shown && !shown.has(g.id) ? [] : [{ id: g.id, kind: g.kind, status: g.status, filedAt: g.filedAt, times: complaintTimes({ ...g, withdrawnAt: g.steps.at(-1)?.at }, g.caseFile, of.now, of.zone) }]));
}
const count = (rows: readonly Row[]) => ({ open: rows.filter((g) => g.times.waiting).length, late: rows.filter((g) => g.times.late).length });

/** The complaints of every kind that wait for a decision, and how many of them are past their day. */
export async function openComplaints(of: Of, by: SeenBy): Promise<{ open: number; late: number }> {
  return count(await read(of, { status: { in: ["OPEN", "ACKNOWLEDGED"] } }, by));
}

/** Of the complaints filed in a period: how many could be judged by now, and how many of those were settled in time. */
export async function settledInTime(of: Of, filedAt: { gte: Date; lt: Date }): Promise<{ filed: number; judged: number; inTime: number }> {
  const rows = await read(of, { filedAt }, "WHOLE");
  return { filed: rows.length, judged: rows.filter((g) => g.times.inTime !== null).length, inTime: rows.filter((g) => g.times.inTime).length };
}

/** The complaints to the anti-ragging committee as its squad reads them, the newest `most` of them, and the two counts over every one. */
export async function raggingComplaints(of: Of, by: { userId: string }, most: number): Promise<{ items: { id: string; filedAt: Date; status: string; dueOn: string; late: boolean }[]; open: number; late: number }> {
  const rows = await read(of, { committeeKind: "ANTI_RAGGING" }, by);
  return { items: rows.slice(0, most).map((g) => ({ id: g.id, filedAt: g.filedAt, status: g.status, dueOn: g.times.dueOn, late: g.times.late })), ...count(rows) };
}

/** The times of a person's own complaints, by their id, for their own page. */
export async function ownTimes(of: Of, byMembershipId: string): Promise<Map<string, ComplaintTimes>> {
  return new Map((await read(of, { byMembershipId }, "WHOLE")).map((g) => [g.id, g.times]));
}

export type MonthFigures = { filed: number; resolved: number; withinLimit: number; overdue: number; escalated: number; open: number };
/** `reference` and `nextOn` are those of a harassment or a ragging complaint's case: that it exists, and its next legal day. */
export type DeskRow = Row & { reference: string | null; nextOn: string | null };
/**
 * The grievance desk: the newest `most` complaints with every older one still waiting or on appeal, and those of the month asked for,
 * and the month's figures over every row. Whoever is named in a case finds neither its row nor its number.
 */
export async function deskComplaints(of: Of, by: { userId: string }, filedInMonth: { gte: Date; lt: Date }, most: number): Promise<{ rows: DeskRow[]; /** A case is never withdrawn here, so the ordinary ones alone count it. */ ordinary: MonthFigures & { withdrawn: number }; apart: ({ kind: "RAGGING" | "HARASSMENT" } & MonthFigures)[] }> {
  const newest = await db.grievance.findMany({ where: { schoolId: of.schoolId }, orderBy: [{ filedAt: "desc" }, { id: "desc" }], take: most, select: { id: true } });
  const rows = await read(of, { OR: [{ id: { in: newest.map((g) => g.id) } }, { status: { in: ["OPEN", "ACKNOWLEDGED", "ESCALATED"] } }, { filedAt: filedInMonth }] }, by);
  const cases = await forCaseDesk(() =>
    db.caseFile.findMany({
      where: { schoolId: of.schoolId, grievanceId: { in: rows.filter((g) => grievanceInquiryDays(g.kind) !== null).map((g) => g.id) } },
      select: { grievanceId: true, kind: true, reference: true, receivedAt: true, closedAt: true, holdCode: true, school: { select: { timezone: true } }, steps: { where: { struckAt: null, at: { lte: of.now } }, select: { code: true, at: true } } },
    }),
  );
  const caseOf = new Map(cases.map((c) => [c.grievanceId, c]));
  const old = cases.filter((c) => pastItsYears(c, of.now)).flatMap((c) => c.grievanceId ?? []);
  const emptied = old.length > 0 ? await emptiedOf({ schoolId: of.schoolId, id: { in: old } }) : new Set<string>();
  const inMonth = rows.filter((g) => g.filedAt >= filedInMonth.gte && g.filedAt < filedInMonth.lt);
  const month = (takes: (kind: string) => boolean): MonthFigures => {
    const filed = inMonth.filter((g) => takes(g.kind));
    return {
      filed: filed.length,
      resolved: filed.filter((g) => g.status === "RESOLVED").length,
      withinLimit: filed.filter((g) => g.times.inTime).length,
      overdue: filed.filter((g) => g.times.late).length,
      escalated: filed.filter((g) => g.status === "ESCALATED").length,
      // Every one that waits, whenever it was filed.
      open: rows.filter((g) => takes(g.kind) && g.times.waiting).length,
    };
  };
  return {
    rows: rows.flatMap((g) => {
      const c = caseOf.get(g.id);
      // Emptied after its years (purge.ts): it is counted for ever and listed no more, as nobody can say any longer from whom it was kept.
      if (emptied.has(g.id)) return [];
      return { ...g, reference: c?.reference ?? null, nextOn: (c && g.times.waiting && nextCaseDay(caseDays(c, c.steps, of.zone))?.dueOn) || null };
    }),
    ordinary: { ...month((kind) => grievanceInquiryDays(kind) === null), withdrawn: inMonth.filter((g) => g.status === "WITHDRAWN").length },
    apart: (["RAGGING", "HARASSMENT"] as const).map((kind) => ({ kind, ...month((k) => k === kind) })),
  };
}
