import { isDeepStrictEqual } from "node:util";
import type { PrismaClient } from "@prisma/client";
import { NBA_COLLEGE_SCOPE, type NbaFormat } from "@edulink/contracts";
import { readSnapshot } from "@/lib/council-filings";
import { iqacHash } from "@/lib/iqac";
import { readNbaReport } from "@/lib/nba-facts";
import { nbaPaperOf, paperWords } from "@/lib/nba-paper";
import { composeNba, nbaFormatsFor, nbaReadingFor } from "@/lib/nba-report";
import { nbaWhatIfTotals } from "@/lib/nba-what-if";
import { nbaToday } from "@/lib/nba-what-if-facts";

/**
 * THE AUDIT'S CHECKS OF THE ENGINEERING ACCREDITATION REPORT (23 December 2026), used by data-audit.test.ts and held on
 * planted faults by gap-rehearse.test.ts.
 *
 * A paper in a present format keeps all it was made from, so it is made again from that alone and compared whole; where it
 * comes out otherwise a rule or a word of ours has changed since, which is for a person to read (WARN), while its own rows
 * at odds with each other are a FAIL. One in the former format keeps no facts: its fingerprint is all there is to check.
 */
export type NbaFinding = { level: "FAIL" | "WARN"; detail: string };

type Paper = { year: number; status: string; body: string; hash: string; figuresJson: string; snapshotJson: string; nbaReportId: string | null; nbaReport: { year: number; scopeKey: string; format: string } | null };
type Printed = { sections?: { heading: string }[] };

export async function nbaPaperFindings(schoolId: string, f: Paper): Promise<NbaFinding[]> {
  if (iqacHash(f.body) !== f.hash) return [{ level: "FAIL", detail: `the engineering report of ${f.year}: its body is not the one its fingerprint was taken of` }];
  if (!f.nbaReportId || !f.nbaReport) return [];
  const { year, scopeKey } = f.nbaReport;
  const paper = `the engineering report of ${f.year} for programme ${scopeKey}`;
  const fail = (detail: string): NbaFinding => ({ level: "FAIL", detail: `${paper}: ${detail}` });
  const kept = readSnapshot(f.snapshotJson)?.nba;
  if (!kept) return [fail("it keeps no facts it could be made from again")];
  const r = kept.reading;
  if (r.year !== year || f.year !== year || r.programme?.id !== scopeKey) return [fail(`it keeps the facts of ${r.programme?.id ?? "no programme"} in ${r.year}`)];
  const out: NbaFinding[] = [];
  const again = nbaPaperOf(kept);
  const [was, now] = [JSON.parse(f.figuresJson) as Record<string, number>, again.figures];
  const moved = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((k) => was[k] !== now[k]).map((k) => `${k} ${was[k]} is now ${now[k]}`);
  if (JSON.stringify(again.document) !== f.body) {
    const [before, after] = [(JSON.parse(f.body) as Printed).sections ?? [], again.document.sections];
    const parts = [...new Set([...before, ...after].map((s) => s.heading))].filter((h) => !isDeepStrictEqual(before.filter((s) => s.heading === h), JSON.parse(JSON.stringify(after.filter((s) => s.heading === h)))));
    out.push({ level: "WARN", detail: `${paper}: made again from its own facts it differs in ${[...parts.map((h) => `"${h}"`), ...moved].join(", ") || "its title"}` });
  } else if (moved.length) out.push(fail(`its marks on file are not those it prints (${moved.join(", ")})`));
  // From the day it is sent its programme's part is closed (worksheetLocked), so what it keeps is what stands there still; returned, it is open again.
  if (["AWAITING_SIGNOFF", "SIGNED_OFF", "FILED"].includes(f.status)) {
    const row = await readNbaReport({ schoolId, departmentIds: null }, { year, scopeKey });
    const changed = (["format", "setUp", "answers", "figures"] as const).filter((k) => !isDeepStrictEqual(row?.[k], r[k]));
    if (changed.length) out.push(fail(`it is ${f.status}, and its programme's part was written again since (${changed.join(", ")})`));
  }
  return out;
}

/** The "what if" opens on today's figures, so before anything is changed there it has to read what the report's own page reads, item for item. */
export async function nbaWhatIfFindings(schoolId: string, programmeId: string, year: number): Promise<NbaFinding[]> {
  const [{ reading }, today] = await Promise.all([nbaReadingFor(schoolId, programmeId, year), nbaToday(schoolId, programmeId, year)]);
  const fail = (detail: string): NbaFinding => ({ level: "FAIL", detail: `the engineering report of ${year} for programme ${programmeId}: ${detail}` });
  if (!today) return [fail("the \"what if\" finds no such report")];
  const report = composeNba(paperWords(reading), reading);
  const whatIf = nbaWhatIfTotals(year, today.inputs, today.typedItems);
  const of = new Map(whatIf.items.map((i) => [i.code, i]));
  // A report whose college part is in another format, or not begun, has no Criterion 9 of its own to compare.
  const apart = report.items.filter((i) => i.score !== (of.get(i.code)?.marks ?? null) || i.label !== of.get(i.code)?.label).map((i) => `${i.code} ${i.score ?? "open"} (${i.label}) against ${of.get(i.code)?.marks ?? "open"} (${of.get(i.code)?.label ?? "none"})`);
  if (apart.length) return [fail(`the "what if" reads other marks: ${apart.slice(0, 5).join(", ")}`)];
  return report.items.length === whatIf.items.length && report.totals.all !== whatIf.total ? [fail(`the "what if" adds up to ${whatIf.total}, the report to ${report.totals.all}`)] : [];
}

export async function auditNbaReports(db: PrismaClient, schoolId: string): Promise<{ papers: number; former: number; compared: number; found: NbaFinding[] }> {
  const papers = await db.collegeFiling.findMany({ where: { schoolId, kind: "NBA_SAR" }, orderBy: { id: "asc" }, select: { year: true, status: true, body: true, hash: true, figuresJson: true, snapshotJson: true, nbaReportId: true, nbaReport: { select: { year: true, scopeKey: true, format: true } } } });
  const rows = await db.nbaReport.findMany({ where: { schoolId, scopeKey: { not: NBA_COLLEGE_SCOPE } }, orderBy: { id: "asc" }, select: { scopeKey: true, year: true, format: true } });
  // Where a format is shut to the college neither page draws the report, so there is nothing to compare.
  const open = rows.length ? await nbaFormatsFor(schoolId) : [];
  const drawn = rows.filter((r) => open.includes(r.format as NbaFormat));
  const found: NbaFinding[] = [];
  for (const f of papers) found.push(...(await nbaPaperFindings(schoolId, f)));
  for (const r of drawn) found.push(...(await nbaWhatIfFindings(schoolId, r.scopeKey, r.year)));
  return { papers: papers.filter((f) => f.nbaReportId).length, former: papers.filter((f) => !f.nbaReportId).length, compared: drawn.length, found };
}
