import "server-only";
import { NBA_COLLEGE_SCOPE, nbaAnswerRefusal, nbaItem, type NbaFormat, type NbaWhatIf } from "@edulink/contracts";
import { headsOf, streamProgrammes } from "./council-filings";
import { todayKey } from "./dates";
import { db } from "./db";
import type { Desk } from "./iqac";
import { nbaCollegeFacts, nbaReportFacts, nbaReportYear, nbaSuggested, readNbaReport, type NbaFacts, type NbaReportRow } from "./nba-facts";
import { nbaFormatsFor } from "./nba-report";
import { collegeZone } from "./on-the-rolls";

/**
 * TODAY'S FIGURES OF A PROGRAMME'S REPORT, FOR THE "WHAT IF" AND THE ADVICE: the readings of nba-facts.ts, with the set-up,
 * the answers and the typed figures of the report's row where there is one and the suggested set-up where there is none.
 * Nothing is stored and no mark is worked out here.
 */

/** Whether a format is open to the college, by the report's own gate (nbaFormatsFor), so that the "what if" and the report never disagree. Where it is not, the former rules answer. */
export const nbaFormatShown = async (schoolId: string, format: NbaFormat): Promise<boolean> => (await nbaFormatsFor(schoolId)).includes(format);

export type NbaProgrammeName = { id: string; code: string; name: string; departmentId: string };

/** The undergraduate engineering programmes a reader may ask about: a head those of their own departments, the desk all. */
export async function nbaProgrammesOf(desk: Desk): Promise<NbaProgrammeName[]> {
  const { programmes } = await streamProgrammes(desk.schoolId, "ENGINEERING");
  const own = desk.role === "HOD" ? await headsOf(desk) : null;
  return programmes.filter((p) => p.level === "UG" && (own === null || own.includes(p.departmentId))).map((p) => ({ id: p.id, code: p.code, name: p.name, departmentId: p.departmentId }));
}

/** Those the page offers on the present format: none while every format is shut. */
export async function nbaWhatIfProgrammes(desk: Desk): Promise<NbaProgrammeName[]> {
  return (await nbaFormatsFor(desk.schoolId)).length ? nbaProgrammesOf(desk) : [];
}

const readerOf = (schoolId: string) => ({ schoolId, departmentIds: null });
/** With no letter of autonomy on file a college is taken as an affiliated one, and `said` is false so that the page says it. */
async function setUpOf(schoolId: string, programmeId: string, year: number): Promise<{ row: NbaReportRow | null; format: NbaFormat; said: boolean; setUp: NbaReportRow["setUp"] } | null> {
  const row = await readNbaReport(readerOf(schoolId), { year, scopeKey: programmeId });
  if (row) return { row, format: row.format, said: true, setUp: row.setUp };
  const suggested = await nbaSuggested(schoolId, programmeId, year);
  return suggested && { row, format: suggested.format ?? "TIER2_2025", said: suggested.format !== null, setUp: suggested.setUp };
}

/** The year a programme's page opens on: the latest with a report, else the one a report going in today is for. */
export async function nbaDefaultYear(schoolId: string, programmeId: string): Promise<number> {
  const latest = await db.nbaReport.findFirst({ where: { schoolId, scopeKey: programmeId }, orderBy: { year: "desc" }, select: { year: true } });
  return latest?.year ?? nbaReportYear(todayKey(await collegeZone(schoolId)));
}

/** The format of a programme's report for a year, before any figure is read. */
export const nbaFormatOf = async (schoolId: string, programmeId: string, year: number): Promise<NbaFormat | null> => (await setUpOf(schoolId, programmeId, year))?.format ?? null;

/** `setUpDone` false: no report of the year stands, so nothing can be typed in it yet. */
export type NbaToday = { inputs: NbaWhatIf; formatSaid: boolean; setUpDone: boolean; typedItems: string[]; facts: NbaFacts };

/** `format`: the one a saved scenario was made on, whatever the report uses since. Null for a programme that has no such report. */
export async function nbaToday(schoolId: string, programmeId: string, year: number, onFormat?: NbaFormat): Promise<NbaToday | null> {
  const of = await setUpOf(schoolId, programmeId, year);
  if (!of) return null;
  const format = onFormat ?? of.format;
  const [facts, collegeRow, every] = await Promise.all([
    nbaReportFacts(schoolId, programmeId, { year, format, setUp: of.setUp, figures: of.row?.figures ?? [] }),
    readNbaReport(readerOf(schoolId), { year, scopeKey: NBA_COLLEGE_SCOPE }),
    streamProgrammes(schoolId, "ENGINEERING", new Date(`${year + 1}-05-31T23:59:59.999Z`)),
  ]);
  if (!facts) return null;
  // The college's part says which of its programmes are engineering; until it is written, those of the stream.
  const engineering = collegeRow?.setUp.engineeringProgrammeIds.length ? collegeRow.setUp.engineeringProgrammeIds : every.programmes.filter((p) => p.level === "UG").map((p) => p.id);
  const college = await nbaCollegeFacts(schoolId, { year, format, engineeringProgrammeIds: engineering, firstSessions: [...(collegeRow?.setUp.firstSessions ?? []), ...of.setUp.firstSessions], figures: collegeRow?.figures ?? [] });
  // A mark is read only on the format it was given on: one number is another item in the other.
  const judged = [of.row, collegeRow].flatMap((row) =>
    row?.format !== format
      ? []
      : Object.entries(row.answers).flatMap(([code, a]) => {
          const ofCollege = code.startsWith("9.");
          const item = nbaItem(format, code);
          return ofCollege === (row === collegeRow) && item?.markedBy === "JUDGED" && a.marks !== null && nbaAnswerRefusal(format, code, a) === null ? [[code, a.marks] as const] : [];
        }),
  );
  return {
    inputs: { format, programmeId, programmes: plain(facts.figures.programmes), performance: facts.figures.performance as NbaWhatIf["performance"], teachers: facts.figures.teachers as NbaWhatIf["teachers"], college: { programmes: plain(college.programmes), teachers: college.teachers as NbaWhatIf["teachers"] }, judged: Object.fromEntries(judged) },
    formatSaid: of.said,
    setUpDone: of.row !== null,
    typedItems: facts.itemsWithTypedYears,
    facts,
  };
}
const plain = (programmes: NbaFacts["figures"]["programmes"]): NbaWhatIf["programmes"] => programmes.map((p) => ({ ...p, batches: p.batches as NbaWhatIf["teachers"] }));
