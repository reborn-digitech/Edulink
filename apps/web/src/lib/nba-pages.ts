import "server-only";
import { createHash } from "node:crypto";
import type { NbaTileFigures } from "@edulink/contracts";
import { db } from "./db";

/**
 * What the pages of the engineering report read beside the report itself (nba-report.ts): the papers of the former
 * format, which are a department's, and the state of the newest year's papers for the homes' tile, web and phone alike.
 */

/** What a box held when the page was drawn, so that only what the reader changed is sent and a page left open undoes nobody else's. */
export const storedMark = (...held: (string | number | null)[]): string => createHash("sha256").update(JSON.stringify(held.map((x) => (typeof x === "string" ? plain(x) : x)))).digest("base64url").slice(0, 16);
/** A browser sends every line's end as two characters; the row keeps one. */
export const plain = (words: string): string => words.replace(/\r\n?/g, "\n").trim();

export const FORMER_SHOWN = 30;
export type FormerPaper = { id: string; departmentId: string | null; departmentName: string; year: number; status: string; generatedAt: string };
/** The papers of the former format, the newest first; `departmentIds` null: the whole college's. */
export async function formerPapers(schoolId: string, departmentIds: readonly string[] | null): Promise<{ papers: FormerPaper[]; cut: boolean }> {
  const [rows, departments] = await Promise.all([
    db.collegeFiling.findMany({ where: { schoolId, kind: "NBA_SAR", nbaReportId: null, ...(departmentIds ? { departmentId: { in: [...departmentIds] } } : {}) }, orderBy: [{ year: "desc" }, { generatedAt: "desc" }], take: FORMER_SHOWN + 1, select: { id: true, departmentId: true, year: true, status: true, generatedAt: true } }),
    db.department.findMany({ where: { schoolId }, select: { id: true, name: true } }),
  ]);
  const nameOf = new Map(departments.map((d) => [d.id, d.name]));
  return { papers: rows.slice(0, FORMER_SHOWN).map((r) => ({ ...r, departmentName: nameOf.get(r.departmentId ?? "") ?? "", generatedAt: r.generatedAt.toISOString() })), cut: rows.length > FORMER_SHOWN };
}

/** The papers of the newest year that has one; null while none is made. A course's paper stands for itself, a former one for its department, and not beside the present reports of that department's courses. */
export async function nbaTile(schoolId: string): Promise<NbaTileFigures | null> {
  const rows = await db.collegeFiling.findMany({ where: { schoolId, kind: "NBA_SAR" }, orderBy: [{ year: "desc" }, { generatedAt: "desc" }], take: 200, select: { status: true, year: true, departmentId: true, figuresJson: true, nbaReport: { select: { programmeId: true } } } });
  const newest = rows[0];
  if (!newest) return null;
  const ofYear = rows.filter((r) => r.year === newest.year);
  const renewed = new Set(ofYear.filter((r) => r.nbaReport).map((r) => r.departmentId));
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of ofYear) {
    if (!r.nbaReport && renewed.has(r.departmentId)) continue;
    const of = r.nbaReport ? `course ${r.nbaReport.programmeId}` : `department ${r.departmentId ?? ""}`;
    if (!latest.has(of)) latest.set(of, r);
  }
  const papers = [...latest.values()];
  const only = papers.length === 1 ? papers[0]! : null;
  const open = only?.nbaReport ? (JSON.parse(only.figuresJson) as Record<string, number>).openItems : undefined;
  return { year: newest.year, papers: papers.length, signedOff: papers.filter((r) => r.status === "SIGNED_OFF" || r.status === "FILED").length, status: only?.status ?? null, openItems: open ?? null, byCourse: papers.some((r) => r.nbaReport) };
}
