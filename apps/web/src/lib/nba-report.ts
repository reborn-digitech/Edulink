import "server-only";
import {
  NBA_COLLEGE_SCOPE,
  NBA_CRITERIA,
  NBA_FORMATS,
  NBA_ITEMS,
  NBA_TYPED_FIGURES,
  SEAT_KINDS,
  itemLabel,
  nbaAnswerRefusal,
  nbaCriterionOf,
  nbaFiguresSchema,
  nbaReportOpen,
  nbaSetUpSchema,
  type CouncilView,
  type MissingLine,
  type NbaAnswers,
  type NbaFigure,
  type NbaFiguresSave,
  type NbaFormat,
  type NbaReport,
  type NbaReportItem,
  type NbaScope,
  type NbaSetUp,
  type NbaSetUpSave,
  type worksheetSaveSchema,
} from "@edulink/contracts";
import type { z } from "zod";
import { AccessError } from "./access-error";
import { sessionWords } from "./approval-seats";
import { audit } from "./audit";
import type { Role } from "./constants";
import { assertFilingApplies, headsOf, readSnapshot, streamProgrammes, withOpenReturn, worksheetLocked, type ReturnOfYear } from "./council-filings";
import { todayKey } from "./dates";
import { db } from "./db";
import { everyAdmission } from "./final-year-results";
import type { TranslationKey } from "./i18n/dictionary";
import { getLocale, getT } from "./i18n/server";
import { iqacActor, type Desk } from "./iqac";
import { FIRST_YEAR_TYPED, itemsReading, nbaCollegeFacts, nbaReportFacts, nbaReportYear, nbaSuggested, readNbaReport, type NbaFacts, type NbaReportRow } from "./nba-facts";
import { approvalsPage, figureWords, formatWords, missingWords, notBegunWords, notReadWords, noteWords, openWords, saidWords, seatWords, workingWords, yearOfFigureWords, type NbaWords } from "./nba-report-words";
import { firstYearTeachers, nbaProgrammeMarks, type NbaFigureCode, type NbaWorkedItem } from "./nba-rules";
import { nbaTypedOver } from "./nba-what-if";
import { collegeZone, yearSpan } from "./on-the-rolls";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";

/**
 * THE ENGINEERING REPORT AS A WORKING PAPER, in the Board's present formats: a row a programme and year, and one a year
 * for the college's own part, Criterion 9 (scopeKey NBA_COLLEGE_SCOPE), which every programme's report shows.
 *
 * WHO. The quality coordinator sets a report up and writes all of it. A head of department writes the answers and types
 * the figures of their own department's programmes, and reads the college's part. The office and the principal read.
 *
 * NO WORKED MARK IS STORED: every reading takes the figures from nba-facts.ts and the sums from nba-rules.ts again. A row
 * holds only what the college says: the set-up, the marks and words by item, and the figures typed. A total is typed only
 * for a year of which no records are kept here; for any other it is refused, and one typed before is not read.
 *
 * THE LOCK is the councils' own (withOpenReturn): a report that is with the principal, or signed, is read-only, and is
 * drawn from what its paper kept (NbaReading), Criterion 9 included. The college's part has no paper of its own, so it
 * stays open for the next programme's report.
 *
 * THE GATE is nbaFormatsFor, asked by the report, its paper, the "what if" and the advice alike. A college is given a
 * format when a person has compared it with the Board's files (nbaReportOpen); until then only the sample colleges see it.
 * With no format open a door that names a programme answers as if there were none; with one open and the college on the
 * other, it says which format waits.
 */

const READERS: readonly Role[] = ["IQAC", "ADMIN", "PRINCIPAL", "HOD"];
const WRITERS: readonly Role[] = ["IQAC", "HOD"];
const SAMPLE_ADDRESS = "@demo.relay.test";
const round2 = (n: number) => Math.round((n + 1e-9) * 100) / 100;
const sum = (ns: readonly number[]) => round2(ns.reduce((a, b) => a + b, 0));

/* -------------------------------------------------------------------------- */
/* The gate                                                                    */
/* -------------------------------------------------------------------------- */

/** The tests' colleges, and the demonstration ones, known by an account at an address that takes no post: a college's own settings do not say it. */
async function isSampleCollege(schoolId: string): Promise<boolean> {
  const [school, demo] = await Promise.all([
    db.school.findUnique({ where: { id: schoolId }, select: { isTestFixture: true } }),
    db.membership.findFirst({ where: { schoolId, status: "ACTIVE", role: { in: ["ADMIN", "PRINCIPAL", "IQAC"] }, user: { email: { endsWith: SAMPLE_ADDRESS }, emailVerifiedAt: { not: null } } }, select: { id: true } }),
  ]);
  return Boolean(school?.isTestFixture || demo);
}
/** The formats this college may write a report in. */
export async function nbaFormatsFor(schoolId: string): Promise<NbaFormat[]> {
  const open = NBA_FORMATS.filter(nbaReportOpen);
  return open.length === NBA_FORMATS.length || !(await isSampleCollege(schoolId)) ? open : [...NBA_FORMATS];
}

/* -------------------------------------------------------------------------- */
/* Which report                                                                */
/* -------------------------------------------------------------------------- */

type Course = NbaReport["courses"][number];
/** The Board accredits diploma, undergraduate and postgraduate programmes: a certificate and a doctorate have no report to wait for. */
const boardAccredits = (level: string) => level !== "CERTIFICATE" && level !== "DOCTORATE";
/** The engineering courses of a year, those since closed too, with their departments' names. */
async function engineeringCourses(schoolId: string, year: number): Promise<Course[]> {
  const [{ programmes }, departments] = await Promise.all([streamProgrammes(schoolId, "ENGINEERING", new Date(`${yearSpan(year).to}T23:59:59.999Z`)), db.department.findMany({ where: { schoolId }, select: { id: true, name: true } })]);
  const nameOf = new Map(departments.map((d) => [d.id, d.name]));
  return programmes.map((p) => ({ id: p.id, code: p.code, name: p.name, level: p.level, departmentId: p.departmentId, departmentName: nameOf.get(p.departmentId) ?? "" }));
}

/** The courses the documents page names, those no report is made for with the reason; nothing while no format is open to the college. */
export async function nbaProgrammeLines(schoolId: string): Promise<(Course & { none: string | null })[] | undefined> {
  const choices = await nbaFormatsFor(schoolId);
  if (!choices.length) return undefined;
  const [t, today] = [await getT(), todayKey(await collegeZone(schoolId))];
  const year = nbaReportYear(today);
  const waits = async (p: Course): Promise<string | null> => {
    const format = (await readNbaReport(inCollege(schoolId), { year, scopeKey: p.id }))?.format ?? (await nbaSuggested(schoolId, p.id, year))?.format;
    return !format || choices.includes(format) ? null : t("nbaReport.refuseFormatWaits", { format: formatWords({ t }, format) });
  };
  return Promise.all((await engineeringCourses(schoolId, year)).filter((p) => boardAccredits(p.level)).map(async (p) => ({ ...p, none: p.level === "UG" ? (choices.length === NBA_FORMATS.length ? null : await waits(p)) : t("nbaReport.refuseNoFormat") })));
}

/** `from`: what the format is told by, and so what the page may say of it. The college's part goes by its year's reports once there are some. */
type Suggested = { format: NbaFormat | null; from: "LETTERS" | "REPORTS"; setUp: NbaSetUp };
type At = {
  desk: Desk;
  key: string;
  /** Null for the college's part. */
  programme: Course | null;
  year: number;
  today: string;
  courses: Course[];
  choices: NbaFormat[];
  row: NbaReportRow | null;
  suggested: Suggested;
  of: ReturnOfYear;
};
/** The whole college's rows are the writer's to read here; a head is let in to their own programme before it is asked. */
const inCollege = (schoolId: string) => ({ schoolId, departmentIds: null });

async function programmeFor(desk: Desk, asked: string, courses: readonly Course[]): Promise<Course> {
  const row = await db.programme.findFirst({ where: { id: asked, schoolId: desk.schoolId }, select: { departmentId: true } });
  if (!row) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (desk.role === "HOD" && !(await headsOf(desk)).includes(row.departmentId)) throw new AccessError("nbaReport.refuseNotYourProgramme");
  const course = courses.find((c) => c.id === asked);
  if (!course) throw new RuleRefusal("nbaReport.refuseNotEngineering", 422, undefined, "programmeId");
  if (!boardAccredits(course.level)) throw new RuleRefusal("nbaReport.refuseNotAccredited", 422, undefined, "programmeId");
  if (course.level !== "UG") throw new RuleRefusal("nbaReport.refuseNoFormat", 422, undefined, "programmeId");
  return course;
}

/** The report asked for, once the caller may read it. */
async function reportAt(desk: Desk, asked: string, askedYear: number | undefined): Promise<At> {
  const { schoolId } = desk;
  await assertFilingApplies(schoolId, "NBA_SAR");
  const choices = await nbaFormatsFor(schoolId);
  if (!choices.length) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  const today = todayKey(await collegeZone(schoolId));
  const year = askedYear ?? nbaReportYear(today);
  const courses = (await engineeringCourses(schoolId, year)).filter((c) => c.level === "UG" || c.level === "PG" || c.id === asked);
  const programme = asked === NBA_COLLEGE_SCOPE ? null : await programmeFor(desk, asked, courses);
  const degrees = courses.filter((c) => c.level === "UG");
  if (!programme && desk.role === "HOD") {
    const own = await headsOf(desk);
    if (!degrees.some((c) => own.includes(c.departmentId))) throw new AccessError("councilFilings.refuseNotApplicable", "NOT_FOUND");
  }
  const key = programme?.id ?? NBA_COLLEGE_SCOPE;
  const row = await readNbaReport(inCollege(schoolId), { year, scopeKey: key });
  const suggested: Suggested = programme ? { ...(await nbaSuggested(schoolId, programme.id, year))!, from: "LETTERS" } : await suggestedCollegePart(schoolId, year, degrees);
  // One of the two formats may be compared before the other: a college on the other is told which one it waits for.
  const format = row?.format ?? suggested.format;
  if (format && !choices.includes(format)) throw new RuleRefusal("nbaReport.refuseFormatWaits", 409, { format: formatWords({ t: await getT() }, format) });
  return { desk, key, programme, year, today, courses, choices, row, suggested, of: { schoolId, kind: "NBA_SAR", year, departmentId: programme?.departmentId ?? null, programmeId: key } };
}

/** The college's part starts from the format its programmes' reports of the year are in, else from the letters, and counts every engineering degree course. */
async function suggestedCollegePart(schoolId: string, year: number, degrees: readonly Course[]): Promise<Suggested> {
  const formats = new Set((await reportsOf(schoolId, year, degrees)).map((r) => r.format));
  const format = formats.size === 1 ? [...formats][0]! : formats.size === 0 && degrees[0] ? ((await nbaSuggested(schoolId, degrees[0].id, year))?.format ?? null) : null;
  return { format, from: formats.size ? "REPORTS" : "LETTERS", setUp: nbaSetUpSchema.parse({ engineeringProgrammeIds: degrees.map((c) => c.id) }) };
}
const reportsOf = async (schoolId: string, year: number, courses: readonly Course[]): Promise<NbaReportRow[]> =>
  (await Promise.all(courses.map((c) => readNbaReport(inCollege(schoolId), { year, scopeKey: c.id })))).filter((r): r is NbaReportRow => r !== null);

/* -------------------------------------------------------------------------- */
/* Reading it                                                                  */
/* -------------------------------------------------------------------------- */

type Typed = NbaFigure[];
/** The items of one part, each with its mark, its label and what is said of it. */
function itemsOf(w: NbaWords, scope: NbaScope, format: NbaFormat, marks: Partial<Record<string, NbaWorkedItem>>, answers: NbaAnswers, typed: { items: readonly string[]; of: (item: string) => Typed }): NbaReportItem[] {
  return NBA_ITEMS[format]
    .filter((i) => nbaCriterionOf(i.code)!.scope === scope)
    .map((i) => {
      const worked = marks[i.code];
      const score = i.markedBy === "JUDGED" ? (answers[i.code]?.marks ?? null) : (worked?.marks ?? null);
      return {
        code: i.code,
        criterion: nbaCriterionOf(i.code)!.code,
        text: i.text,
        marks: i.marks,
        markedBy: i.markedBy,
        label: itemLabel(i, score, typed.items.includes(i.code)),
        score,
        words: answers[i.code]?.words ?? "",
        figure: worked?.figure ?? null,
        working: (worked?.working ?? []).map((l) => ({ year: l.year, parts: l.parts as Record<string, number>, result: l.result, words: workingWords(w, i.code, l) })),
        open: worked ? openWords(w, worked) : [],
        notes: worked ? noteWords(w, worked, typed.of(i.code)) : [],
      };
    });
}

/** The college's part as a report reads it, with what 9.1 is reckoned from. */
export type NbaCollegeReading = Pick<NbaReportRow, "format" | "answers" | "figures"> & { facts: Awaited<ReturnType<typeof nbaCollegeFacts>>; firstSessions: NbaSetUp["firstSessions"] };
/** 9.1 is reckoned over every engineering course, so a first session named in a course's own report counts here too, unless the college's part names another. */
async function collegePart(schoolId: string, row: Omit<NbaReportRow, "id">, degrees: readonly Course[]): Promise<NbaCollegeReading> {
  const named = (await reportsOf(schoolId, row.year, degrees)).flatMap((r) => r.setUp.firstSessions.filter((f) => f.programmeId === r.programmeId));
  const firstSessions = [...row.setUp.firstSessions, ...named.filter((f) => !row.setUp.firstSessions.some((x) => x.programmeId === f.programmeId))];
  const facts = await nbaCollegeFacts(schoolId, { year: row.year, format: row.format, engineeringProgrammeIds: row.setUp.engineeringProgrammeIds, firstSessions, figures: row.figures });
  return { format: row.format, answers: row.answers, figures: row.figures, facts, firstSessions };
}
const collegeItems = (w: NbaWords, year: number, p: NbaCollegeReading): NbaReportItem[] =>
  itemsOf(w, "COLLEGE", p.format, { "9.1": firstYearTeachers(p.format, year, p.facts.programmes, p.facts.teachers) }, p.answers, { items: [], of: () => p.figures.filter((f) => p.facts.typable.some((x) => sameFigure(x, f))) });

const sameFigure = (a: Pick<NbaFigure, "item" | "year" | "figure" | "programmeId">, b: Pick<NbaFigure, "item" | "year" | "figure" | "programmeId">) => a.item === b.item && a.year === b.year && a.figure === b.figure && a.programmeId === b.programmeId;

/** GET /api/v1/iqac/council/nba?programmeId=&year=: a programme's report, or the college's part of the year. */
export async function nbaReportView(ctx: ActiveContext, query: { programmeId: string; year?: number }): Promise<CouncilView> {
  return draw(await reportAt(await iqacActor(ctx, READERS), query.programmeId, query.year));
}

/**
 * EVERYTHING A REPORT IS DRAWN FROM, read at one moment and plain data throughout: the page draws it live, and a paper
 * keeps it whole (nba-paper.ts), so that what was sent can be drawn again whatever the records say since.
 */
export type NbaReading = {
  year: number;
  /** The college's own day it was read on. */
  today: string;
  /** Null for the college's part. */
  programme: Course | null;
  format: NbaFormat | null;
  /** False: what stands here is suggested. */
  setUpDone: boolean;
  suggested: Pick<Suggested, "format" | "from">;
  setUp: NbaSetUp;
  answers: NbaAnswers;
  figures: NbaFigure[];
  courseNames: Record<string, string>;
  /** Null for the college's part, and while no format is chosen. */
  facts: NbaFacts | null;
  /** The college's part where it is written in this report's own format; `collegeFormat` null: it is not begun. */
  college: NbaCollegeReading | null;
  collegeFormat: NbaFormat | null;
};

async function read(at: At): Promise<NbaReading> {
  const { programme, year, row } = at;
  const { schoolId } = at.desk;
  const format = row?.format ?? at.suggested.format;
  const { setUp, figures, answers } = { setUp: at.suggested.setUp, figures: [], answers: {}, ...row };
  const degrees = at.courses.filter((c) => c.level === "UG");
  const names = await db.programme.findMany({ where: { schoolId }, select: { id: true, name: true } });
  const base = { year, today: at.today, programme, format, setUpDone: row !== null, suggested: { format: at.suggested.format, from: at.suggested.from }, setUp, answers, figures, courseNames: Object.fromEntries(names.map((c) => [c.id, c.name])) };
  if (!format) return { ...base, facts: null, college: null, collegeFormat: null };
  const nine = programme ? await readNbaReport(inCollege(schoolId), { year, scopeKey: NBA_COLLEGE_SCOPE }) : { year, format, setUp, figures, answers, scopeKey: at.key, programmeId: null, updatedByUserId: null, updatedAt: new Date(0) };
  const facts = programme && (await nbaReportFacts(schoolId, programme.id, { year, format, setUp, figures }, at.today))!;
  return { ...base, facts, college: nine?.format === format ? await collegePart(schoolId, nine, degrees) : null, collegeFormat: nine?.format ?? null };
}

/** The report a paper is asked for, once one can be made of it: its format open to the college, set up, and not the college's own part. */
async function reportToPrint(desk: Desk, programmeId: string, year: number) {
  const at = await reportAt(desk, programmeId, year);
  if (!at.programme) throw new RuleRefusal("nbaReport.refuseCollegePart", 422, undefined, "programmeId");
  return { at, programme: at.programme, reportId: setUpFirst(at.row).id };
}
export const nbaReportMayBeMade = async (desk: Desk, programmeId: string, year: number): Promise<Course> => (await reportToPrint(desk, programmeId, year)).programme;
/** What a paper is made from. The caller has let its maker in (nbaReportMayBeMade). */
export async function nbaReadingFor(schoolId: string, programmeId: string, year: number): Promise<{ reading: NbaReading; reportId: string }> {
  const { at, reportId } = await reportToPrint({ schoolId, userId: "", membershipId: "", role: "IQAC" }, programmeId, year);
  return { reading: await read(at), reportId };
}

/** The report's paper, of which there is one (generateFilingAs). */
const paperOf = (at: At) => db.collegeFiling.findFirst({ where: { schoolId: at.desk.schoolId, kind: "NBA_SAR", nbaReport: { schoolId: at.desk.schoolId, year: at.year, scopeKey: at.key } }, orderBy: { generatedAt: "desc" }, select: { id: true, status: true, generatedAt: true, snapshotJson: true } });

/** THE ONE PLACE a reading becomes items, marks, totals and sentences: the page's, the list's and the paper's. */
export function composeNba(w: NbaWords, r: NbaReading) {
  const { t } = w;
  const { format, figures, facts, college, suggested } = r;
  const missing: MissingLine[] = [...(r.setUpDone ? [] : [{ text: t("nbaReport.missSetUp"), href: null }]), ...(suggested.format ? [] : [suggested.from === "REPORTS" ? { text: t("nbaReport.missOneFormat"), href: null } : { text: t("nbaReport.missAutonomy"), href: approvalsPage(w) }])];
  const said: MissingLine[] = [...(format && !nbaReportOpen(format) ? [{ text: t("nbaReport.saidNotCompared"), href: null }] : []), ...(r.setUpDone && suggested.format && suggested.format !== format ? [{ text: t(suggested.from === "REPORTS" ? "nbaReport.saidFormatOfReports" : "nbaReport.saidFormat", { format: formatWords(w, suggested.format) }), href: null }] : [])];
  let items: NbaReportItem[] = [];
  let seats: NbaFacts["seats"] = [];
  let teachers: NbaFacts["teachers"] = [];
  let typable: Pick<NbaFigure, "item" | "year" | "figure" | "programmeId">[] = [];
  if (format && facts) {
    const typedOf = (item: string) => facts.typed.filter((f) => itemsReading(format, r.year, f, facts.figures.programmes).includes(item));
    items = [
      ...itemsOf(w, "PROGRAMME", format, nbaProgrammeMarks(format, r.year, facts.figures), r.answers, { items: facts.itemsWithTypedYears, of: typedOf }),
      ...(college ? collegeItems(w, r.year, college) : itemsOf(w, "COLLEGE", format, {}, {}, { items: [], of: () => [] })),
    ];
    ({ seats, teachers, typable } = facts);
    missing.push(...missingWords(w, facts), ...(college ? [] : [{ text: t(r.collegeFormat ? "nbaReport.missCollegeFormat" : "nbaReport.missCollege"), href: null }]));
    said.push(...saidWords(w, facts, r.setUp));
  } else if (college) {
    items = collegeItems(w, r.year, college);
    ({ seats, typable } = college.facts);
    missing.push(...seatWords(w, seats));
    said.push({ text: t("nbaReport.saidCourses", { courses: college.facts.programmes.map((x) => w.courseName(x.id)).join(", ") }), href: null }, ...notBegunWords(w, seats, college.firstSessions));
  }
  const typableNow = typable.map((f) => ({ ...f, needsNoRecords: NBA_TYPED_FIGURES[f.figure].needsNoRecords, value: figures.find((x) => sameFigure(x, f))?.value ?? null }));
  // What is only taken off, and may be left blank, is not asked for.
  const toType = typableNow.filter((f) => f.value === null && f.figure !== "MOVED_OUT" && f.figure !== "LEFT_WITH_CERTIFICATE").length;
  said.push(...notReadWords(w, figures.filter((f) => !typable.some((x) => sameFigure(x, f)))));
  if (r.setUpDone && toType) missing.push({ text: t("nbaReport.missFigures", { count: toType }), href: null });

  const criteria = NBA_CRITERIA.filter((c) => items.some((i) => i.criterion === c.code)).map((c) => ({ code: c.code, text: c.text, marks: c.marks, scope: c.scope as string, ...totalsOf(items.filter((i) => i.criterion === c.code)) }));
  const { worked, typed, judged, openItems } = totalsOf(items);
  const totals = { worked, typed, judged, openItems, all: sum([worked, typed, judged]), max: sum(items.map((i) => i.marks)), openMarks: sum(items.filter((i) => i.score === null).map((i) => i.marks)) };
  return { items, criteria, totals, seats: seats.map(({ programmeId, year, seats: n, known, notBegun, missing: letters }) => ({ programmeId, year, seats: n, known, notBegun, missing: letters })), teachers, typable: typableNow, missing, said };
}

async function draw(at: At): Promise<CouncilView> {
  const { desk, programme, year, row } = at;
  const [t, locale, locked, paper, written] = await Promise.all([getT(), getLocale(), worksheetLocked(at.of), paperOf(at), db.nbaReport.findMany({ where: { schoolId: desk.schoolId, scopeKey: at.key }, orderBy: { year: "desc" }, select: { year: true } })]);
  // Once sent, the page shows what was sent. A paper that kept nothing readable leaves the records to speak.
  const r = (locked && readSnapshot(paper?.snapshotJson)?.nba?.reading) || (await read(at));
  const { format } = r;
  const { items, totals, missing, ...drawn } = composeNba({ t, locale, today: r.today, role: desk.role, courseName: (id) => r.courseNames[id] ?? "" }, r);
  const canWrite = row !== null && !locked && (programme ? WRITERS : ["IQAC"]).includes(desk.role);
  return {
    kind: "NBA_SAR",
    year,
    departmentId: programme?.departmentId ?? null,
    departmentName: programme?.departmentName ?? null,
    departments: [],
    figures: {},
    items: items.map((i) => ({ code: i.code, marks: i.marks, computed: i.markedBy !== "JUDGED", score: i.score, answer: null, note: i.words, itemLabel: i.label })),
    total: format ? { computed: sum([totals.worked, totals.typed]), self: totals.judged, max: totals.max } : null,
    canEdit: canWrite,
    signedOff: locked === "SIGNED_OFF",
    withPrincipal: locked === "WITH_PRINCIPAL",
    updatedAt: row?.updatedAt.toISOString() ?? null,
    programmeId: at.key,
    format,
    missing,
    report: {
      scope: at.key,
      programme,
      year,
      suggestedYear: nbaReportYear(at.today),
      years: written.map((r) => r.year),
      format,
      suggestedFormat: at.suggested.format,
      formatChoices: at.choices,
      compared: format !== null && nbaReportOpen(format),
      setUpDone: row !== null,
      canSetUp: desk.role === "IQAC" && !locked,
      setUp: r.setUp,
      courses: at.courses.filter((c) => (programme ? c.level === "UG" || c.level === "PG" : c.level === "UG")),
      items,
      totals,
      ...drawn,
      paper: paper && { id: paper.id, status: paper.status, generatedAt: paper.generatedAt.toISOString() },
    },
  };
}
const totalsOf = (items: readonly NbaReportItem[]) => {
  const of = (label: string) => sum(items.filter((i) => i.label === label).map((i) => i.score ?? 0));
  return { worked: of("WORKED"), typed: of("TYPED"), judged: of("JUDGED"), openItems: items.filter((i) => i.score === null).length };
};

/* -------------------------------------------------------------------------- */
/* Writing it                                                                  */
/* -------------------------------------------------------------------------- */

/** The college's part is the coordinator's alone; a programme's its own head's too, whom reportAt has let in. */
const writable = async (ctx: ActiveContext, programmeId: string, year: number): Promise<At> => {
  const desk = await iqacActor(ctx, WRITERS);
  if (programmeId === NBA_COLLEGE_SCOPE && desk.role !== "IQAC") throw new AccessError("nbaReport.refuseCollegePart");
  return reportAt(desk, programmeId, year);
};

type Stored = { format: string; scopeJson: string; answersJson: string; figuresJson: string };
const storedOf = (r: Pick<NbaReportRow, "format" | "setUp" | "answers" | "figures">): Stored => ({ format: r.format, scopeJson: JSON.stringify(r.setUp), answersJson: JSON.stringify(r.answers), figuresJson: JSON.stringify(r.figures) });

type NbaReportAction = "iqac.nbaReport.setUp" | "iqac.nbaReport.answers" | "iqac.nbaReport.figures";
/**
 * THE ONE WRITER of a report's row: under the return's lock, over the row as it stands there, so that two people who save
 * different items keep both. Saved again with nothing changed it keeps its hour, and a paper made from it is not behind it.
 */
async function write(at: At, change: (row: NbaReportRow | null) => Pick<NbaReportRow, "format" | "setUp" | "answers" | "figures">, did: { action: NbaReportAction; meta: Record<string, unknown> }): Promise<void> {
  const { schoolId, userId } = at.desk;
  const id = await withOpenReturn(at.of, async (tx) => {
    const before = await readNbaReport(inCollege(schoolId), { year: at.year, scopeKey: at.key }, tx);
    const next = storedOf(change(before));
    if (before && JSON.stringify(storedOf(before)) === JSON.stringify(next)) return before.id;
    // The hour is read here, by the same clock as the paper's (olderThanAnswers).
    const data = { ...next, updatedByUserId: userId, updatedAt: new Date() };
    if (before) return (await tx.nbaReport.update({ where: { id: before.id }, data, select: { id: true } })).id;
    return (await tx.nbaReport.create({ data: { schoolId, year: at.year, scopeKey: at.key, programmeId: at.programme?.id ?? null, ...data }, select: { id: true } })).id;
  });
  await audit({ schoolId, actorUserId: userId, action: did.action, targetType: "NbaReport", targetId: id, meta: { year: at.year, scope: at.key, ...did.meta } });
}
const setUpFirst = (row: NbaReportRow | null): NbaReportRow => {
  if (!row) throw new RuleRefusal("nbaReport.refuseNotSetUp", 409);
  return row;
};
const redraw = async (at: At): Promise<CouncilView> => draw(await reportAt(at.desk, at.key, at.year));

/** POST /api/v1/iqac/council/nba with a programme named: the items given replace those codes' marks and words, the rest stand. */
export async function saveNbaAnswers(ctx: ActiveContext, input: z.infer<typeof worksheetSaveSchema> & { programmeId: string }): Promise<CouncilView> {
  const at = await writable(ctx, input.programmeId, input.year);
  const scope: NbaScope = at.programme ? "PROGRAMME" : "COLLEGE";
  await write(
    at,
    (before) => {
      const row = setUpFirst(before);
      const answers: NbaAnswers = { ...row.answers };
      for (const it of input.items) {
        const part = nbaCriterionOf(it.code)?.scope;
        if (part && part !== scope) throw new RuleRefusal(part === "COLLEGE" ? "nbaReport.refuseCollegePart" : "nbaReport.refuseProgrammePart", 422, undefined, "items");
        const refused = it.answer !== null ? "NO_SUCH_ITEM" : nbaAnswerRefusal(row.format, it.code, { marks: it.score });
        if (refused) throw new RuleRefusal(({ NO_SUCH_ITEM: "councilFilings.refuseItem", MARK_NOT_TYPED_HERE: "councilFilings.refuseComputed", ABOVE_THE_MOST: "councilFilings.refuseScore" } as const)[refused], 422, undefined, "items");
        if (it.score === null && it.note === "") delete answers[it.code];
        else answers[it.code] = { marks: it.score, words: it.note };
      }
      return { ...row, answers };
    },
    { action: "iqac.nbaReport.answers", meta: { codes: input.items.map((i) => i.code) } },
  );
  return redraw(at);
}

/** The typed figures with those of one save laid over them; a null takes one back. */
function withTyped(kept: NbaFigure[], typed: NbaFiguresSave["figures"]): NbaFigure[] {
  let figures = kept;
  for (const { value, ...f } of typed) {
    const here = figures.findIndex((x) => sameFigure(x, f));
    if (value === null) figures = figures.filter((_, i) => i !== here);
    else figures = here < 0 ? [...figures, { ...f, value }] : figures.map((x, i) => (i === here ? { ...x, value } : x));
  }
  return figures;
}

/** A part typed as more than its whole, as 500 moved out of 106 who entered, is refused at its box with both numbers. One that stood so before holds back no other figure. */
async function refuseImpossible({ figures: f }: NbaFacts, typed: NbaFiguresSave["figures"]): Promise<void> {
  const batches = f.programmes.find((p) => p.id === f.programmeId)?.batches ?? {};
  for (const o of nbaTypedOver({ batches, performance: f.performance, teachers: f.teachers })) {
    const at = (codes: readonly string[]) => typed.findIndex((x) => x.value !== null && x.programmeId === undefined && x.year === o.year && codes.includes(x.figure) && (o.item === null || x.item === o.item));
    const [part, whole] = [at(o.parts), at(o.whole)];
    if (part < 0 && whole < 0) continue;
    const t = await getT();
    const said = (codes: readonly NbaFigureCode[]) => codes.map((code) => figureWords({ t }, code)).join(" + ");
    throw new RuleRefusal("nbaReport.refusePart", 422, { part: said(o.parts), year: yearOfFigureWords({ t }, o.parts[0]!, o.year), value: o.value, whole: said(o.whole), most: o.most }, `figures.${part < 0 ? whole : part}`);
  }
}

/** POST /api/v1/iqac/council/nba/figures: what the college types. `value` null takes a figure back, also one that is no longer asked. */
export async function saveNbaFigures(ctx: ActiveContext, input: NbaFiguresSave): Promise<CouncilView> {
  const at = await writable(ctx, input.programmeId, input.year);
  const row = setUpFirst(at.row);
  const facts = at.programme && (await nbaReportFacts(at.desk.schoolId, at.programme.id, { ...row, figures: withTyped(row.figures, input.figures) }))!;
  const { typable } = facts
    ? facts
    : await nbaCollegeFacts(at.desk.schoolId, { ...row, engineeringProgrammeIds: row.setUp.engineeringProgrammeIds, firstSessions: row.setUp.firstSessions });
  const refused = input.figures.find((f) => f.value !== null && !typable.some((x) => sameFigure(x, f)));
  if (refused) {
    const t = await getT();
    throw new RuleRefusal("nbaReport.refuseFigure", 422, { figure: figureWords({ t }, refused.figure), year: yearOfFigureWords({ t }, refused.figure, refused.year) }, "figures");
  }
  if (facts) await refuseImpossible(facts, input.figures);
  await write(
    at,
    (before) => {
      const kept = setUpFirst(before);
      return { ...kept, figures: nbaFiguresSchema.parse(withTyped(kept.figures, input.figures)) };
    },
    { action: "iqac.nbaReport.figures", meta: { figures: input.figures.map((f) => `${f.item} ${f.figure} ${f.year}`) } },
  );
  return redraw(at);
}

/** POST /api/v1/iqac/council/nba/set-up: the coordinator confirms the format and what is counted. The first save makes the report. */
export async function saveNbaSetUp(ctx: ActiveContext, input: NbaSetUpSave): Promise<CouncilView> {
  await iqacActor(ctx, ["IQAC"]);
  const at = await writable(ctx, input.programmeId, input.year);
  const { year, format } = input;
  if (!at.choices.includes(format)) throw new RuleRefusal("nbaReport.refuseFormatShut", 422, undefined, "format");
  // What was sent, and no more: a part left out stands.
  const parts = Object.fromEntries((Object.keys(nbaSetUpSchema.shape) as (keyof NbaSetUp)[]).flatMap((k) => (input[k] === undefined ? [] : [[k, input[k]]]))) as Partial<NbaSetUp>;
  await checkParts(at, parts, year);
  await write(
    at,
    (before) => {
      if (before && before.format !== format && Object.keys(before.answers).length > 0) throw new RuleRefusal("nbaReport.refuseFormatAnswered", 409);
      const setUp = nbaSetUpSchema.parse({ ...(before?.setUp ?? at.suggested.setUp), ...parts });
      checkCourses(at, setUp, parts);
      return { format, setUp, answers: before?.answers ?? {}, figures: before?.figures ?? [] };
    },
    { action: "iqac.nbaReport.setUp", meta: { format, parts: Object.keys(parts) } },
  );
  return redraw(at);
}

const refuse = (key: TranslationKey, field: keyof NbaSetUp, vars?: Record<string, string | number>): never => {
  throw new RuleRefusal(key, 422, vars, field);
};
const twice = (xs: readonly string[]) => new Set(xs).size !== xs.length;

/** What the set-up names is this college's own. Another college's ids and ones that were never given are refused alike. */
async function checkParts(at: At, parts: Partial<NbaSetUp>, year: number): Promise<void> {
  const { schoolId } = at.desk;
  if (!at.programme && (parts.alliedDepartmentIds?.length || parts.seatKindsAboveApproved?.length || parts.teachersTakenOff?.length)) throw new RuleRefusal("nbaReport.refuseProgrammePart", 422);
  if (parts.alliedDepartmentIds?.length) {
    const ids = [...new Set(parts.alliedDepartmentIds)];
    const known = await db.department.count({ where: { schoolId, id: { in: ids } } });
    if (known !== ids.length || ids.includes(at.programme!.departmentId)) refuse("nbaReport.refuseDepartment", "alliedDepartmentIds");
  }
  if (parts.seatKindsAboveApproved?.some((k) => !(SEAT_KINDS as readonly string[]).includes(k))) refuse("nbaReport.refuseSeatKind", "seatKindsAboveApproved");
  if (parts.teachersTakenOff?.length) {
    const ids = [...new Set(parts.teachersTakenOff.map((x) => x.membershipId))];
    const known = await db.membership.count({ where: { schoolId, id: { in: ids }, role: { in: ["FACULTY", "HOD", "PRINCIPAL"] } } });
    if (known !== ids.length || twice(parts.teachersTakenOff.map((x) => `${x.membershipId}|${x.year}`))) refuse("nbaReport.refuseTeacher", "teachersTakenOff");
  }
  if (parts.firstSessions?.length) {
    if (twice(parts.firstSessions.map((f) => f.programmeId))) refuse("nbaReport.refuseFirstSession", "firstSessions");
    if (parts.firstSessions.some((f) => f.year > year)) refuse("nbaReport.refuseFirstYear", "firstSessions", { from: FIRST_YEAR_TYPED, to: year });
    // As the report counts them: a cancelled admission is none, and a graduate now in the master's was admitted here first.
    const { admissions } = await everyAdmission(schoolId);
    const named = parts.firstSessions.find((f) => admissions.some((a) => a.programmeId === f.programmeId && a.status !== "CANCELLED" && a.entryYear < f.year));
    if (named) refuse("nbaReport.refuseFirstSessionRecords", "firstSessions", { course: at.courses.find((c) => c.id === named.programmeId)?.name ?? "", year: sessionWords(named.year) });
  }
}
/** The courses named stand in the report's own department or one counted with it; for the college's part, in any. */
function checkCourses(at: At, setUp: NbaSetUp, parts: Partial<NbaSetUp>): void {
  const departments = at.programme && [at.programme.departmentId, ...setUp.alliedDepartmentIds];
  const may = at.courses.filter((c) => (at.programme ? c.level === "UG" || c.level === "PG" : c.level === "UG") && (!departments || departments.includes(c.departmentId))).map((c) => c.id);
  if (parts.engineeringProgrammeIds?.some((id) => !may.includes(id))) refuse("nbaReport.refuseCourse", "engineeringProgrammeIds");
  const counted = [...setUp.engineeringProgrammeIds, at.key];
  if (parts.firstSessions?.some((f) => !counted.includes(f.programmeId))) refuse("nbaReport.refuseFirstSession", "firstSessions");
}
