/**
 * THE SHEETS FOR THE PERSON WHO COMPARES OUR ACCREDITATION TABLES WITH THE BOARD'S OWN FILES (23 December 2026).
 *
 *   npm run nba:sheet -- <a folder outside the repository>
 *
 * One page to print for each of the Board's files (NBA_FILES, packages/contracts/src/v1/nba-formats.ts): every line of ours
 * that the file can confirm, with where we read it, beside two empty columns. All of it comes from the tables themselves,
 * so a corrected table prints a corrected sheet; the test changes each value of a table in turn and looks for it here.
 *
 * The report stays shut to colleges until a person has done this and written a line for each file in NBA_COMPARISONS.
 * This script writes no such line, and nothing in it knows whether a sheet was filled in.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { NBA_FILES, NBA_FORMATS, NBA_FORMAT_FILES, NBA_OPEN_POINTS, nbaTable, nbaTableHashOf, type NbaBands, type NbaFile, type NbaFileKey, type NbaFormat, type NbaItem, type NbaRules, type NbaTable } from "@edulink/contracts";

export type NbaTables = Record<NbaFormat, NbaTable>;
export const tablesNow = (): NbaTables => ({ TIER1_2024: nbaTable("TIER1_2024"), TIER2_2025: nbaTable("TIER2_2025") });

const FORMAT: Record<NbaFormat, string> = { TIER1_2024: "Tier I, July 2024", TIER2_2025: "Tier II, January 2025" };
const FORMAT_FILE: Record<NbaFormat, NbaFileKey> = { TIER1_2024: "FORMAT_TIER1", TIER2_2025: "FORMAT_TIER2" };
/** The page of the criteria's own table, in the copy read. */
const CRITERIA_PAGE: Record<NbaFormat, number> = { TIER1_2024: 8, TIER2_2025: 11 };
const READ: Record<NbaFile["readAs"], string> = {
  COPY: "We did not open this file. We read a copy of it on another site, named below.",
  PASSAGES: "We did not open this file or a copy of it. We saw only passages of it that a search engine showed.",
  NOT_READ: "We did not open this file or a copy of it, and saw nothing of it.",
};
const ONE_COPY = "ONE COLLEGE'S FILLED COPY ALONE";

type Line = { code: string; ours: string; from: string; single?: boolean; look: string[] };
type Part = { heading: string; lines: Line[] };

const n = (x: number) => String(Math.round(x * 100) / 100);
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const back = (own: string, years: readonly number[]) => list(years.map((y) => (y === 0 ? own : `${own} minus ${y}`)));
const years = (xs: readonly number[]) => `Years read: ${back("CAY", xs)}, CAY being the report's own academic year.`;
const batches = (xs: readonly number[]) => `Batches read: ${back("LYG", xs)}, LYG being the last batch that finished.`;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const day = (d: { month: number; day: number }) => `${d.day} ${MONTHS[d.month - 1] ?? `month ${d.month}`}`;

const EDGE: Record<NbaBands["measure"], (edge: number) => string> = { PERCENT: (e) => `${n(e)} %`, STUDENTS_PER_TEACHER: (e) => `${n(e)} students to a teacher`, PAISE: (e) => `${e / 10_000_000} lakh rupees` };
const REACH: Record<NbaBands["reach"], string> = { AT_LEAST: "or more", AT_MOST: "or fewer" };
const bandWords = (b: NbaBands) => `Steps: ${b.steps.map((s) => `${EDGE[b.measure]?.(s.edge)} ${REACH[b.reach]}, ${n(s.marks)} marks`).join("; ")}; otherwise 0.${b.outOf === undefined ? "" : ` These steps share ${n(b.outOf)} of the item's marks.`}`;

/** The sums, one line a rule, with every number they use. */
function ruleLines(r: NbaRules): { items: readonly string[]; ours: string }[] {
  const [professor, associate, assistant] = r.ranks.sharesRequired;
  const [w1, w2, w3] = r.ranks.weights;
  const s = r.stayingOn;
  const t = r.trainingAttended;
  const p = r.programmesHeld;
  return [
    { items: [r.enrolment.item], ours: `First-year entrants ÷ approved seats, the mean of the years, and the mark by the item's steps. ${years(r.enrolment.yearsBack)} The other rule printed there, ${n(r.enrolment.shownBesideMarksAt100Percent)} × the mean ÷ 100, is only shown beside.` },
    { items: [r.passingInTime.item], ours: `${n(r.passingInTime.marksPerPercent)} marks for each percent of the mean of students who finished in the course's own time ÷ those admitted. The divisor is never below approved seats + all second-year entrants. ${batches(r.passingInTime.batchesBack)}` },
    { items: r.performance.items, ours: `First, second and third year of study, in that order: ${n(r.performance.marksPerPoint)} for each point of the mean of (mean grade point on ten × those who went on ÷ those who appeared). ${years(r.performance.yearsBack)}` },
    { items: [r.placement.item], ours: `${n(r.placement.marksPerPercent)} marks for each percent of the mean of (placed + higher study + own business) ÷ final-year students, with the divisor held up as in the item on passing in time. ${batches(r.placement.batchesBack)}` },
    { items: [r.studentsPerTeacher.item], ours: `Approved seats and second-year entrants, these up to ${n(r.studentsPerTeacher.lateralAtMostPercentOfSeats)} % of the seats, ÷ full-time teachers; the mean by the item's steps. Undergraduate years of study counted: ${list(r.studentsPerTeacher.ugYearsOfStudy.map(String))}; postgraduate: ${list(r.studentsPerTeacher.pgYearsOfStudy.map(String))}. ${years(r.studentsPerTeacher.yearsBack)}` },
    { items: [r.qualification.item, r.ranks.item, r.stayingOn.item, r.firstYearTeachers.item], ours: `Teachers required: students (in the first-year item, first-year seats) ÷ ${n(r.studentsToOneTeacherRequired)}.` },
    { items: [r.qualification.item], ours: `${n(r.qualification.factor)} × (${n(r.qualification.perDoctorate)} × doctorates + ${n(r.qualification.perMasters)} × those whose highest degree is an M.E. or M.Tech.) ÷ teachers required, the mean of the years. ${years(r.qualification.yearsBack)}` },
    { items: [r.ranks.item], ours: `Professors, associate and assistant professors required as ${n(professor)} : ${n(associate)} : ${n(assistant)}. (Professors ÷ required × ${n(w1)} + associates ÷ required × ${n(w2)} + assistants ÷ required × ${n(w3)}) × ${n(r.ranks.factor)}; no professor and no associate professor gives 0. ${years(r.ranks.yearsBack)}` },
    { items: [r.visiting.item], ours: `${n(r.visiting.marksForHavingAny)} mark for having visiting teachers, and ${n(r.visiting.marksPerYear)} for each year in which they taught ${n(r.visiting.hoursAYear)} hours or more. ${years(r.visiting.yearsBack)}` },
    { items: [s.item], ours: `Service in this college under 1 year, 1 to 2, 2 to 3, 3 to 4 and over 4 years weighs ${list(s.weightsByService.map(n))}: ${n(s.factor)} × the weighted teachers ÷ teachers required, each year at most ${n(s.mostAYear)}, then the mean. ${s.countsAlliedDepartments ? "Teachers of the allied departments count." : "The department's own teachers alone count."} ${years(s.yearsBack)}` },
    { items: [r.firstYearTeachers.item], ours: `(${n(r.firstYearTeachers.scienceWeight)} × teachers of science, humanities and management + ${n(r.firstYearTeachers.engineeringScienceWeight)} × teachers of engineering science) ÷ teachers required, in percent; the mean by the item's steps. ${years(r.firstYearTeachers.yearsBack)}` },
    { items: [t.item], ours: `Shown beside, no mark worked out: ${n(t.pointsShort)} points a teacher for a programme of 2 to 5 days and ${n(t.pointsLong)} for a longer one, at most ${n(t.mostATeacher)} a teacher a year; ${n(t.factor)} × the points ÷ half the teachers the department requires, at most ${n(t.mostAYear)} a year. ${years(t.yearsBack)}` },
    { items: [p.item], ours: `Shown beside, no mark worked out: ${n(p.marksEach)} marks for each programme held of ${n(p.fewestDays)} days or more, at most ${n(p.mostAYear)} a year. ${years(p.yearsBack)}` },
  ];
}

const dateLines = (t: NbaTable) => {
  const from = "Passages a search engine showed; a second search did not show them again.";
  return {
    teachers: [
      { code: "", ours: `A teacher counts for an academic year when joined by ${day(t.dates.teacherJoinedBy)} of it and still there on ${day(t.dates.teacherStillThereOn)} of the next calendar year. The others are listed with their dates and not counted.`, from, look: ["Who is a full-time teacher, and whether a teacher of first-year courses only is left out."] },
    ],
    report: [
      { code: "", ours: `A report that goes in by ${day(t.dates.reportForPreviousYearUntil)} is made for the academic year before the running one; after that day, for the running one.`, from, look: [] },
      { code: "", ours: "A programme of an autonomous college is reported in Tier I once its first autonomous batch is in the final year, and in Tier II until then.", from: "Passages a search engine showed, twice.", look: ["Whether Tier I is the only choice once an autonomous batch has passed out."] },
    ],
  };
};

/** Which copy a line was read in. In Tier II the second copy prints marks and no rules, so a rule or a step rests on the first alone. */
function whereItem(format: NbaFormat, i: NbaItem): Pick<Line, "from" | "single"> {
  if (i.seen === "ONE_FILLED_COPY") return { from: `${ONE_COPY}, copy A page ${i.page}.${i.otherCopyMarks === undefined ? "" : ` Copy B prints ${n(i.otherCopyMarks)} marks.`}`, single: true };
  if (i.seen === "BLANK_COPY") return { from: `The blank format, copy A page ${i.page}.` };
  const steps = !i.bands ? "" : i.code === "5.1" ? " Its steps are in neither copy: taken from Tier I." : ` Its steps: ${ONE_COPY}, copy A.`;
  return { from: `Two filled copies, copy A page ${i.page}.${steps}`, ...(steps ? { single: true } : {}) };
}
const whereRule = (format: NbaFormat, t: NbaTable, items: readonly string[]): Pick<Line, "from" | "single"> => {
  const pages = [...new Set(t.items.filter((i) => items.includes(i.code)).map((i) => i.page))].sort((a, b) => a - b);
  const at = pages.length ? `copy A page ${list(pages.map(String))}` : "copy A";
  return format === "TIER2_2025" ? { from: `${ONE_COPY}, ${at}. Copy B gives marks and no rules.`, single: true } : { from: `The blank format, ${at}.` };
};

const MARKED: Record<NbaItem["markedBy"], string> = { WORKED: "worked out", TYPED: "from figures the college types", JUDGED: "the college's own mark" };
const TEACHER_ITEM = /^5\.|^9\.1$/;
const byCode = (a: string, b: string) => { const [x, y] = [a, b].map((c) => c.split(".").map(Number)) as [number[], number[]]; for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1); return 0; };

/** Our lines of one format that one of the files can confirm. */
function partsOf(key: NbaFileKey, format: NbaFormat, t: NbaTable): Part[] {
  const look = (code: string) => NBA_OPEN_POINTS.filter((p) => p.format === format && p.item === code).map((p) => p.look);
  const items = (of: (code: string) => boolean): Line[] => t.items.filter((i) => of(i.code)).map((i) => ({ code: i.code, ours: `${i.text}: ${n(i.marks)} marks, ${MARKED[i.markedBy]}.${i.bands ? ` ${bandWords(i.bands)}` : ""}`, ...whereItem(format, i), look: look(i.code) }));
  const rules = (of: (code: string) => boolean): Line[] => ruleLines(t.rules).filter((r) => r.items.some(of)).map((r) => ({ code: list(r.items), ours: r.ours, ...whereRule(format, t, r.items), look: [] }));
  const dates = dateLines(t);
  if (key === "TEACHER_GUIDELINES") return [{ heading: "Which teachers count", lines: dates.teachers }, { heading: "The items reckoned from teachers", lines: items((c) => TEACHER_ITEM.test(c)) }, { heading: "Their sums", lines: rules((c) => TEACHER_ITEM.test(c)) }];
  if (key === "QUESTIONS_AND_ANSWERS") return [{ heading: "Which year, and which format", lines: dates.report }, { heading: "Which teachers count", lines: dates.teachers }];
  const heads: Line[] = t.headings.map((h) => ({ code: h.code, ours: `${h.text}: ${n(h.marks)} marks, those of the items under it added up.`, from: "The items under it.", look: [] }));
  return [
    { heading: "The criteria", lines: t.criteria.map((c) => ({ code: c.code, ours: `${c.text}: ${n(c.marks)} marks, ${c.scope === "PROGRAMME" ? "written for each programme" : c.scope === "COLLEGE" ? "written once for the whole college" : c.scope}.`, from: `Copy A page ${CRITERIA_PAGE[format]}.`, look: [] })) },
    { heading: "The items", lines: [...heads, ...items(() => true)].sort((a, b) => byCode(a.code, b.code)) },
    { heading: "The sums", lines: rules(() => true) },
    // The manual and the evaluation guidelines were not read: a date or a choice they name is worth as much as the formats' own.
    ...(key === FORMAT_FILE[format] ? [] : [{ heading: "Which year, which format and which teachers", lines: [...dates.report, ...dates.teachers] }]),
  ];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const box = (label: string) => `<tr><th scope="row">${esc(label)}</th><td></td></tr>`;

/** One file's sheet, as a page to print. Pure: the tables are handed in. */
export function comparisonSheet(key: NbaFileKey, tables: NbaTables): string {
  const file: NbaFile = NBA_FILES[key];
  const formats = NBA_FORMATS.filter((f) => NBA_FORMAT_FILES[f].includes(key));
  const row = (l: Line) => `<tr${l.single ? ' class="one"' : ""}><th scope="row">${esc(l.code)}</th><td>${esc(l.ours)}${l.look.map((x) => `<p class="look">Look for: ${esc(x)}</p>`).join("")}</td><td>${esc(l.from)}</td><td></td><td></td></tr>`;
  const table = (p: Part) => `<h3>${esc(p.heading)}</h3>\n<table class="lines"><thead><tr><th scope="col">Item</th><th scope="col">As we have it</th><th scope="col">Where we read it</th><th scope="col">Same (tick)</th><th scope="col">What the Board's file says, if other, and its page</th></tr></thead><tbody>\n${p.lines.map(row).join("\n")}\n</tbody></table>`;
  const copies = [...new Set(formats.map((f) => FORMAT_FILE[f]))].flatMap((k) => (NBA_FILES[k] as NbaFile).copies.map((c, i) => `<li>${esc(formats.length > 1 ? `${NBA_FILES[k].edition}, ` : "")}copy ${"AB"[i] ?? i + 1}: ${esc(c.what)} ${esc(c.address)}<br>sha256 ${esc(c.sha256)}</li>`));
  const record = (f: NbaFormat) => `<h3>For ${esc(FORMAT[f])}</h3>\n<table class="record"><tbody>${box("The file's name, as it was on the site")}${box("Its sha256 (shasum -a 256 <the file>)")}${box("The day")}${box("Your own name")}${box("The table's mark when you had finished (print this sheet again after a correction)")}</tbody></table>\n<p>The table's mark as this sheet was printed: <code>${nbaTableHashOf(tables[f])}</code></p>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(`To compare: ${file.title}`)}</title>
<style>
@page { size: A4 landscape; margin: 12mm; }
body { font: 10pt/1.35 system-ui, sans-serif; color: #000; background: #fff; max-width: 273mm; margin: 0 auto; padding: 4mm; }
h1 { font-size: 15pt; margin: 0 0 2mm; } h2 { font-size: 13pt; margin: 8mm 0 2mm; } h3 { font-size: 11pt; margin: 5mm 0 1mm; break-after: avoid; }
table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { break-inside: avoid; }
th, td { border: 1px solid #555; padding: 1.5mm; text-align: left; vertical-align: top; overflow-wrap: anywhere; } thead th { background: #eee; }
.lines th:nth-child(1) { width: 14mm; } .lines thead th:nth-child(3) { width: 48mm; } .lines thead th:nth-child(4) { width: 14mm; } .lines thead th:nth-child(5) { width: 68mm; }
.one > td:nth-child(3) { border-left: 2mm solid #000; font-weight: 600; } .look { margin: 1mm 0 0; font-style: italic; }
.record { break-inside: avoid; } .record th { width: 90mm; } .record td { height: 9mm; } li { overflow-wrap: anywhere; }
</style></head><body>
<h1>${esc(file.title)}</h1>
<p>Edition: ${esc(file.edition)}. On nbaind.org it is named <strong>${esc(file.fileName)}</strong>. For: ${esc(formats.map((f) => FORMAT[f]).join("; "))}.</p>
<p>${esc(READ[file.readAs])} Open the Board's own file in a browser, and go down the lines below: tick what is the same, and write what the file says where it is not. If a newer file has taken its place on the site, compare with that one and write its name.</p>
<p>A heavy bar beside "Where we read it" marks a line that rests on one college's filled copy: look at those first.</p>
<h2>What we read</h2>
<ul>${copies.join("\n")}</ul>
${formats.map((f) => `<h2>${esc(FORMAT[f])}</h2>\n${partsOf(key, f, tables[f]).map(table).join("\n")}`).join("\n")}
<h2>When you have finished</h2>
<p>Have the table corrected first, then print this sheet again. What you write here goes into NBA_COMPARISONS in packages/contracts/src/v1/nba-formats.ts, in your name and only after you have read the file yourself. A format opens to colleges when each of its files has its line; a table changed after that shuts it again.</p>
${formats.map(record).join("\n")}
</body></html>
`;
}

export const sheetName = (key: NbaFileKey) => `compare-${key.toLowerCase().replaceAll("_", "-")}.html`;

if (process.argv[1]?.endsWith("nba-sheet.ts")) {
  const folder = process.argv[2];
  if (!folder) {
    console.error("Name a folder for the sheets: npm run nba:sheet -- <folder>");
    process.exit(1);
  }
  mkdirSync(resolve(folder), { recursive: true });
  for (const key of Object.keys(NBA_FILES) as NbaFileKey[]) {
    const to = join(resolve(folder), sheetName(key));
    writeFileSync(to, comparisonSheet(key, tablesNow()));
    console.log(to);
  }
}
