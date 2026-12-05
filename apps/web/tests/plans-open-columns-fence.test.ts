/**
 * WHO MAY ENROLL AND AT WHAT PRICE HAS ONE WRITER (decision 0012; R1.2 item 9; invariant 7). The School row is writable by its own
 * tenant's session at database level (prisma/rls.sql, the School policy), and the house's School writers build their
 * `data` apart from the call (setSchoolTerms, bulkTerms), so a scan of the call's parentheses alone would miss a write.
 * So the rule is wider: no file under src that makes a School write (a create, update, updateMany or upsert through the
 * client, or an INSERT or UPDATE of "School" in SQL) names a switch of who may enroll or a plan-price column, but the operator's
 * writer of these columns, src/lib/school-terms.ts. A source walk, src only (the fixture scripts set ZZ schools apart).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const WEB = join(__dirname, "..");
const SRC = join(WEB, "src");
const COLUMNS = ["studentPlanOpen", "teacherPlanOpen", "studentPlanDiscountBps", "studentPlanMonthPaise", "studentPlanYearPaise", "teacherPlanDiscountBps", "teacherPlanMonthPaise", "teacherPlanYearPaise"];
const THE_WRITER = "src/lib/school-terms.ts";

/** A School write in a file's text: the client's school model written, or "School" inserted into or updated in SQL. */
const SCHOOL_WRITE = [/\.school\s*\.\s*(create|createMany|update|updateMany|upsert)\s*\(/, /\b(INSERT\s+INTO|UPDATE)\s+"School"/i];
const NAMES_A_COLUMN = new RegExp(`\\b(${COLUMNS.join("|")})\\b`);

/** The files that make a School write and name one of the columns, each by its path from apps/web. */
function fenceViolations(files: { path: string; text: string }[]): string[] {
  return files
    .filter((f) => SCHOOL_WRITE.some((re) => re.test(f.text)) && NAMES_A_COLUMN.test(f.text))
    .map((f) => f.path)
    .sort();
}

function sourceFiles(dir: string, out: { path: string; text: string }[] = []): { path: string; text: string }[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push({ path: relative(WEB, full), text: readFileSync(full, "utf-8") });
  }
  return out;
}

describe("the plan switches' and plan prices' one writer", () => {
  it("no file under src that writes a School names a plan switch or a plan-price column, but the operator's writer of them", () => {
    expect(fenceViolations(sourceFiles(SRC))).toEqual([THE_WRITER]);
  });

  it("the rule refuses a second file that names a column beside a School write, however it builds its data", () => {
    const writer = { path: THE_WRITER, text: readFileSync(join(WEB, THE_WRITER), "utf-8") };
    const second = { path: "src/lib/elsewhere.ts", text: 'const data = { studentPlanOpen: true };\nawait db.school.updateMany({ where: { id }, data });\n' };
    const bySql = { path: "src/lib/by-sql.ts", text: 'await tx.$executeRaw`UPDATE "School" SET "studentPlanDiscountBps" = ${bps} WHERE "id" = ${id}`;\n' };
    const readerOnly = { path: "src/lib/reader.ts", text: "const s = await db.school.findUnique({ where: { id }, select: { studentPlanOpen: true } });\n" };
    expect(fenceViolations([writer, second, bySql, readerOnly])).toEqual(["src/lib/by-sql.ts", "src/lib/elsewhere.ts", THE_WRITER]);
  });
});
