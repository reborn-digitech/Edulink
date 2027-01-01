import "server-only";
import { academicYearOf, academicYearWindow, researchCountsIn } from "@edulink/contracts";
import { db } from "./db";

/**
 * WHICH PAPER HOLDS A RECORD, in one place for the activity register (activity-record.ts) and the research register
 * (research-items.ts). A paper made after a record was written down, whose years hold it, closes it: once it is filed,
 * for good; while the principal has it, until it is returned; and once it is signed, until the same paper is made again.
 */

type Tx = typeof db;
export type Standing = "PRINCIPAL" | "SIGNED" | "FILED";
/** `year` is the yearly report's; `years` the first and the last a self-study is over; `to` the last day of either. */
export type Holder = { kind: "AQAR" | "SSR"; standing: Standing; year: string; years: string; to: string };
const STANDING: Partial<Record<string, Standing>> = { AWAITING_SIGNOFF: "PRINCIPAL", SIGNED_OFF: "SIGNED", FILED: "FILED" };
/** The hardest to open is told first. */
const FIRST: Record<Standing, number> = { FILED: 0, PRINCIPAL: 1, SIGNED: 2 };
export const hardestFirst = (holders: readonly Holder[]): Holder[] => [...holders].sort((a, b) => FIRST[a.standing] - FIRST[b.standing]);

/** The papers that hold a record: `at` is the day of an activity, or the year an entry of the research register counts in. */
export type HoldersOf = (at: string | number, writtenAt: Date) => Holder[];

/** Every NAAC paper of the college with the days it is over, and whether the same paper was made again after it was signed. */
async function papersOf(schoolId: string, client: Tx) {
  const papers = await client.collegeFiling.findMany({ where: { schoolId, kind: { in: ["AQAR", "SSR"] } }, orderBy: { generatedAt: "asc" }, select: { id: true, kind: true, year: true, status: true, generatedAt: true, signedOffAt: true, cycle: { select: { id: true, windowFrom: true, windowTo: true } } } });
  // A self-study from before a paper kept its cycle, made with none named, was made from the newest one of its hour, or over its own year.
  const cycles = papers.some((p) => p.kind === "SSR" && !p.cycle) ? await client.accreditationCycle.findMany({ where: { schoolId }, orderBy: { createdAt: "desc" }, select: { id: true, windowFrom: true, windowTo: true, createdAt: true } }) : [];
  const made = papers.map((p) => {
    const cycle = p.kind === "SSR" ? (p.cycle ?? cycles.find((c) => c.createdAt <= p.generatedAt)) : undefined;
    const own = academicYearWindow(p.year);
    return { ...p, paper: cycle ? cycle.id : `${p.kind} ${p.year}`, from: cycle?.windowFrom ?? own.from, to: cycle?.windowTo ?? own.to };
  });
  return made.map((p) => ({ ...p, again: made.some((q) => q.paper === p.paper && q.generatedAt > p.generatedAt && q.generatedAt >= (p.signedOffAt ?? p.generatedAt)) }));
}
const closingOnly = (papers: Awaited<ReturnType<typeof papersOf>>) =>
  papers.flatMap((p) => {
    const standing = STANDING[p.status];
    return standing && !(standing === "SIGNED" && p.again) ? [{ ...p, standing }] : [];
  });

/** Whether a signed copy is no longer the one to file: the same paper was made again after the signature, so the records it held have been open since, or a later copy is signed too. */
export async function outOfDate(schoolId: string, filingId: string, client: Tx = db): Promise<boolean> {
  // NAAC's first letter (IIQA) holds no record of the registers, and is made again as a new copy of its year too.
  const letter = await client.collegeFiling.findFirst({ where: { id: filingId, schoolId, kind: "IIQA" }, select: { year: true, generatedAt: true } });
  if (letter) return (await client.collegeFiling.count({ where: { schoolId, kind: "IIQA", year: letter.year, generatedAt: { gt: letter.generatedAt } } })) > 0;
  const papers = await papersOf(schoolId, client);
  const p = papers.find((x) => x.id === filingId);
  return Boolean(p && (p.again || papers.some((q) => q.paper === p.paper && q.generatedAt > p.generatedAt && (q.status === "SIGNED_OFF" || q.status === "FILED"))));
}

/** The yearly reports made on a cycle that stand closed, hardest first: `year` as printed, `from` and `to` the year's own days. */
export async function yearlyReportsOn(schoolId: string, cycleId: string, client: Tx = db): Promise<{ standing: Standing; year: string; from: string; to: string }[]> {
  const papers = closingOnly(await papersOf(schoolId, client)).filter((p) => p.kind === "AQAR" && p.cycle?.id === cycleId);
  return papers.sort((a, b) => FIRST[a.standing] - FIRST[b.standing]).map((p) => ({ standing: p.standing, year: researchCountsIn(p.year), from: p.from, to: p.to }));
}

export async function holdersOf(schoolId: string, client: Tx = db): Promise<HoldersOf> {
  const closing = closingOnly(await papersOf(schoolId, client));
  return (at, writtenAt) => {
    const holds = (p: (typeof closing)[number]) => (typeof at === "string" ? at >= p.from && at <= p.to : at >= academicYearOf(p.from) && at <= academicYearOf(p.to));
    return hardestFirst(closing.filter((p) => p.generatedAt >= writtenAt && holds(p)).map((p) => ({ kind: p.kind as Holder["kind"], standing: p.standing, to: p.to, year: researchCountsIn(p.year), years: `${researchCountsIn(academicYearOf(p.from))} – ${researchCountsIn(academicYearOf(p.to))}` })));
  };
}

/** The lock that sending a report takes (submitFiling), for every year a change touches, the earliest first: neither passes the other. */
export async function lockYears(tx: Tx, schoolId: string, years: readonly number[]): Promise<void> {
  const { lockReturn } = await import("./council-filings");
  for (const year of [...new Set(years)].sort((a, b) => a - b)) await lockReturn(tx, { schoolId, kind: "AQAR", year, departmentId: null });
}
