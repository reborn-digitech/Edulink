import "server-only";
import {
  COUNCIL_FILINGS,
  FILING_CATEGORY,
  FILING_TEXT as L,
  FILING_TITLE,
  SIGNED_FILINGS,
  NAAC_CRITERIA,
  NBA_COLLEGE_SCOPE,
  NEWER_LIST,
  OLDER_LIST,
  YEARLY_GREEN_ITEMS,
  SOCIAL_CATEGORIES,
  STREAM_PRESETS,
  APPROVAL_FILE_PURPOSE,
  newestLetterFirst,
  type CollegeFilingKind,
  type DisclosedCommittee,
  type DisclosedLetter,
  type DisclosureGoesOut,
  type MissingLine,
  type NaacFramework,
  type NaacListCode,
  type StreamCode,
  frameworkForKind,
} from "@edulink/contracts";
import { streamsOf } from "./streams";
import { db } from "./db";
import { resultsOfYears } from "./final-year-results";
import { AccessError } from "./tenancy";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { notify } from "./notify";
import { metricName, metricNamed } from "./naac-names";
import { noticeWord } from "./notice-dates";
import { toCsvValue } from "./csv";
import { readJsonArray } from "./json";
import { namesOf } from "./committee-members";
import { caseFileFor } from "./cases/access";
import { forSchool } from "./tenant-context";
import { approvedSeats } from "./approval-seats";
import { recordedCategory, type RecordedCategory } from "./category-seat";
import { gatherFacts, naacFacts, rankingOf, readEntered, WINDOW_SUM_INPUTS, type Entered, type GatheredFacts, type Ranking, type YearTeachers } from "./iqac-facts";
import { spendingOf } from "./iqac-facts/campus";
import { academicYears, MAX_WINDOW_YEARS } from "./iqac-facts/context";
import { seatYears } from "./iqac-facts/seats";
import { FORMULAS, evaluate, type Facts, nirfSubs, round2, shareBeforeCut, SURVEY_MIN_RESPONSES } from "./iqac-rules";
import { studentAid, type AidYear } from "./student-aid";
import { ticked } from "./iqac-facts/entered";
import { accreditationsOf } from "./accreditation-history";
import { outOfDate } from "./closed-records";
import { frameworkOf, iqacActor, iqacHash, lockCycles, writtenAnswers, type Desk, type Written } from "./iqac";
import { ownManualOf, type OwnManual } from "./naac-own-manual";
import type { AqarFormCode } from "./aqar-form";
import { aqarParts, type GreenRow, questionOfFigure, type SayWord } from "./aqar-part-a";
import { collegeZone, daySpan, onRolls, onStaff, rollOf, sessionsOf, staffDay, staffOf, yearOfStudyIn, yearSpan, yearsHere, type Span, type StaffPerson } from "./on-the-rolls";
import { lengthOnPaper, levelOnPaper, naacLevelsOut, programmeFactRows, ranIn } from "./programme-facts";
import { todayKey } from "./dates";
import { schoolZone } from "./school-zone";
import { placedBy } from "./teachers-there";
import { takeOwnUpload } from "./fresh-file";
import { deleteStoredFile } from "./storage";
import { ROLE_META, type Role } from "./constants";
import { translator, type Translate, type TranslationKey } from "./i18n/dictionary";
import { getLocale, getT } from "./i18n/server";
import { recordsDifferLines, recordsThatDiffer } from "./joining-day";
import type { CouncilBuild, ReturnOfYear } from "./council-filings";
import type { ActiveContext } from "./session";

/**
 * THE FILINGS (the IQAC module, 4 October 2026): the SSR's data, the yearly
 * AQAR, the IIQA, NIRF's data capture, AISHE's, the AICTE mandatory
 * disclosure and the university's affiliation return — each CUT FROM THE
 * LIVE ROWS at the moment it is generated and frozen in CollegeFiling.
 *
 * WHAT THE HASH IS OF. `body` is the file's source — the CSV text itself, or
 * the canonical JSON the PDF is drawn from — and `hash` is its SHA-256. A
 * PDF's own bytes carry its render time, so hashing them would make two
 * downloads of one filing disagree; the JSON is what the document says.
 * data:audit regenerates each filing from the rows and compares its figures
 * (drift since the filing is a WARN — the college's records moved on — and a
 * body that no longer matches its hash is a FAIL).
 *
 * BY STREAM (5 Oct 2026): which of them a college files is read from its
 * streams (council-filings.ts `assertFilingApplies`), and the councils'
 * returns — PCI, BCI, NCTE and NBA's SAR — are built there and frozen here
 * the same way.
 *
 * WHAT IS UNTESTED: every one of these against its portal. The AISHE and
 * NIRF sheets follow the data each format asks for, not a template the
 * portal accepts as an upload; the coordinator types them in.
 */

export type FilingSection = {
  heading: string;
  rows?: [string, string][];
  table?: { head: string[]; rows: (string | number)[][]; /** The column, or columns, that hold sentences. */ wide?: number | number[]; /** The share of each column, where `wide` does not do. */ widths?: number[] };
  paragraphs?: string[];
  /** Which of the paragraphs head the ones after them: set in bold, and never left alone at a page's end. */
  leads?: number[];
  /** The public page only: what it says in its reader's language, in place of the heading and the table above. */
  letters?: { list: DisclosedLetter[]; found: number };
  committees?: DisclosedCommittee[];
};
/** A head with nothing under it tells its reader nothing: a section whose table has no row says so in words, before its other lines. */
export function saysWhenEmpty(section: FilingSection): FilingSection {
  return section.table && !section.table.rows.length ? { ...section, table: undefined, paragraphs: [L.notRecorded, ...(section.paragraphs ?? [])] } : section;
}
export type FilingDocument = { title: string; subtitle: string; school: string; sections: FilingSection[]; footer: string; /** The published disclosure only: it shows the yearly ledger totals, which a person ticked. */ finance?: true };
export type BuiltFiling = { format: "PDF" | "CSV"; body: string; figures: Record<string, number>; /** A council's return only (R-21): the no-history values it read, JSON, for the generator to store. */ snapshot?: string; /** A NAAC paper only: the accreditation cycle it was made on. */ cycleId?: string | null; /** The engineering report in the Board's present formats: the row the paper was made from. */ nbaReportId?: string };

export const yearLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
export const windowOf = (y: number) => ({ from: `${y}-06-01`, to: `${y + 1}-05-31` });
/** A stored code in the product's own English word for it, as the papers are in English; empty stays empty. */
const inEnglish = translator("en", "COLLEGE");
export const said = (list: "institution.kind" | "college.nirf" | "iqac.designation" | "iqac.qualification" | "iqac.appointment", code: string | null | undefined) => (code ? inEnglish(`${list}.${code}` as TranslationKey) : "");
/** A day as a paper prints it, "31 March 2029". */
export const dayWords = (key: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));
const or = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? L.notRecorded : String(v));

export async function schoolProfile(schoolId: string) {
  return db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true, slug: true, kind: true, affiliatingUniversity: true, aisheCode: true, aicteApprovalRef: true, ugcApprovalRef: true, naacGrade: true, naacValidUntil: true, nirfCategory: true } });
}

export function profileRows(p: Awaited<ReturnType<typeof schoolProfile>>, grade?: [string, string][] | null): [string, string][] {
  return [
    [L.name, p.name],
    [L.kind, said("institution.kind", p.kind)],
    [L.university, or(p.affiliatingUniversity)],
    [L.aishe, or(p.aisheCode)],
    [L.aicte, or(p.aicteApprovalRef)],
    [L.ugc, or(p.ugcApprovalRef)],
    ...(grade ?? [[L.naacGrade, or(p.naacGrade)], [L.naacValid, or(p.naacValidUntil && dayWords(p.naacValidUntil.toISOString().slice(0, 10)))]] as [string, string][]),
    [L.nirfCategory, or(said("college.nirf", p.nirfCategory))],
  ];
}

/**
 * Programmes with intake, students on them, and results — what several filings share. The students are those on the
 * rolls in the span (a year's session, or a day), never those seated on the day the file is made. `only` narrows it to
 * the programmes named, and the count of students it could not place with them; `open` leaves out a programme closed by now.
 */
export async function programmeTable(schoolId: string, year: number, span: Span, zone: string, only?: ReadonlySet<string>, open = false) {
  const [programmes, roll, enrolments, records, seatsIn] = await Promise.all([
    // A programme closed since the year was running in it (as the NBA report reads them).
    db.programme.findMany({ where: { schoolId, ...(only ? { id: { in: [...only] } } : {}), ...(open ? { archivedAt: null } : {}), ...ranIn(year) }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, level: true, durationYears: true, months: true, intake: true, departmentId: true, regulator: true, stream: true } }),
    rollOf(schoolId, zone),
    db.programmeEnrolment.findMany({ where: { schoolId }, select: { studentMembershipId: true, programmeId: true, category: true } }),
    db.pupilRecord.findMany({ where: { schoolId, category: { not: null } }, select: { studentMembershipId: true, category: true } }),
    approvedSeats(schoolId),
  ]);
  // The student's own category is the record's. The enrolment's word is the fee group they were admitted under, which may
  // be the seat's (management), so it is only said beside those whose category is not on record.
  const category = new Map(records.map((r) => [r.studentMembershipId, recordedCategory(r.category)]));
  const feeGroup = new Map(enrolments.map((e) => [`${e.studentMembershipId}|${e.programmeId}`, e.category]));
  const today = todayKey(zone);
  const seated = roll.filter((s) => s.seat && s.seat.entryYear <= year && (!only || only.has(s.seat.programmeId)));
  const then = seated.filter((s) => onRolls(s, span));
  const rows = programmes.map((p) => {
    const on = then.filter((s) => s.seat!.programmeId === p.id);
    const students = on.map((s): CountedStudent => ({ id: s.id, gender: s.gender, category: category.get(s.id) ?? null, feeGroup: feeGroup.get(`${s.id}|${p.id}`) ?? null, yearOfStudy: yearOfStudyIn(s, year, today).year }));
    return { ...p, intake: seatsIn(p, year).seats, enrolled: on.length, admitted: on.filter((s) => s.seat!.entryYear === year).length, students };
  });
  return { rows, notes: { studentsClosedNoDay: seated.filter((s) => s.closedWithNoDay).length } };
}

/** One student of a programme, as the tables by category and sex count them. */
type CountedStudent = { id: string; gender: string | null; category: RecordedCategory | null; feeGroup: string | null; yearOfStudy: number };
/** Men, women, transgender students, those whose sex is not on record, and all of them. */
export const bySex = (xs: readonly { gender: string | null }[]) => {
  const of = (g: string) => xs.filter((x) => x.gender === g).length;
  return [of("M"), of("F"), of("T"), xs.length - of("M") - of("F") - of("T"), xs.length] as const;
};
export const SEX_HEAD = [L.male, L.female, L.transgender, L.genderNotOnRecord, L.total] as const;
/** The students in each category that has any, and last those with none on record, said also when there are none: so a table adds up. */
export function byCategory<T extends { category: RecordedCategory | null }>(xs: readonly T[]): [string, T[]][] {
  const named = [...SOCIAL_CATEGORIES, "NT" as const].map((c): [string, T[]] => [FILING_CATEGORY[c], xs.filter((x) => x.category === c)]);
  return [...named.filter(([, on]) => on.length > 0), [L.categoryNotOnRecord, xs.filter((x) => x.category === null)]];
}
const studentsOf = (programmes: readonly { students: CountedStudent[] }[]) => programmes.flatMap((p) => p.students);
/** The old words of those with no category on record: "OBC 15; OPEN 40". */
function oldWords(xs: readonly CountedStudent[]): string {
  const n = new Map<string, number>();
  for (const x of xs) if (x.category === null) n.set(x.feeGroup ?? L.noFeeGroup, (n.get(x.feeGroup ?? L.noFeeGroup) ?? 0) + 1);
  return [...n].sort(([a], [b]) => a.localeCompare(b, "en")).map(([w, k]) => `${w} ${k}`).join("; ");
}

/** The teachers in service in the span (a year, or a day), each person once. Experience is counted to `asOf`, so a past year's filing reads the same every time it is built. */
export async function facultyTable(schoolId: string, span: Span, asOf: Date, zone: string) {
  const people = (await staffOf(schoolId, ["FACULTY", "HOD", "PRINCIPAL"], zone)).filter((p) => onStaff(p, span));
  return people.map((p) => ({ person: p, name: p.name, designation: p.designation ? said("iqac.designation", p.designation) : inEnglish(ROLE_META[p.role as Role].labelKey), qualification: said("iqac.qualification", p.qualification), experience: round2(p.experienceBeforeYears + yearsHere(p, asOf)), appointment: said("iqac.appointment", p.appointment) }));
}

type Counted = { studentsNoAdmissionDay?: number; studentsClosedNoDay?: number; teachersNoJoiningDay?: number; teachersNoRecord?: number };
/** What a return says of its own count: whom it counts, and how many the record cannot place, one line each. */
export function countedLines(basis: [string, string][], c: Counted): [string, string][] {
  const unsure: [string, number][] = [[L.studentsNoAdmissionDay, c.studentsNoAdmissionDay ?? 0], [L.studentsClosedNoDay, c.studentsClosedNoDay ?? 0], [L.teachersNoJoiningDay, c.teachersNoJoiningDay ?? 0], [L.teachersNoRecord, c.teachersNoRecord ?? 0]];
  return [...basis, ...unsure.filter(([, n]) => n > 0).map(([k, n]): [string, string] => [k, String(n)])];
}
const undated = (people: readonly StaffPerson[]) => people.filter((p) => p.joined === null).length;

/** The final-year students who sat the year's regular examinations and those who passed (final-year-results.ts), of every programme or of those named. Nobody appeared: no such result is on record. */
async function resultsOf(schoolId: string, year: number, programmeIds?: readonly string[]) {
  const [r] = await resultsOfYears(schoolId, [year], programmeIds);
  return { appeared: r!.appeared, passed: r!.passed, heldBack: r!.heldBack };
}
/** The two figures as a filing keeps them; neither where nobody appeared. */
const resultFigures = (r: { appeared: number; passed: number }): Record<string, number> => (r.appeared ? { appeared: r.appeared, passed: r.passed } : {});

function evidenceCount(raw: string): number {
  try {
    const v = JSON.parse(raw) as { rows?: unknown[]; files?: unknown[] };
    return (v.rows?.length ?? 0) + (v.files?.length ?? 0);
  } catch {
    return 0;
  }
}

/** A batch as the files name it, saying when the placement cell has not published it or its figures changed since. */
export const batchName = (b: { batchYear: number; state: "PUBLISHED" | "CHANGED" | "UNPUBLISHED" }) => (b.state === "PUBLISHED" ? String(b.batchYear) : `${b.batchYear} (${b.state === "CHANGED" ? L.changedSincePublished : L.notYetPublished})`);

const levelName = (l: { level: string; durationYears: number; months?: number | null }) => (l.level ? `${levelOnPaper(l.level)}, ${l.months ? lengthOnPaper(l) : `${l.durationYears} ${L.yearCourse}`}` : L.programmeNotOnRecord);

/** What stands beside a batch's placed count: the internships that are not in it, and the offers in it that nobody has marked. */
export const offersNotCounted = (batches: readonly { batchYear: number; internshipOffers: number; unmarkedOffers: number }[]): string[] =>
  batches.flatMap((b) => [...(b.internshipOffers ? [`${L.batch} ${b.batchYear}, ${L.internshipOffers}: ${b.internshipOffers}`] : []), ...(b.unmarkedOffers ? [`${L.batch} ${b.batchYear}, ${L.offersNotMarked}: ${b.unmarkedOffers}`] : [])]);

/** Read when a filing asks, as iqac-facts.ts reads the placement module. */
const filedBatches = async (schoolId: string, from: number, to: number, only?: { programmeIds: readonly string[] }) => (await import("./placement-analytics")).filedBatches(schoolId, from, to, only);

const csvOf = (head: string[], rows: (string | number)[][]) => [head, ...rows].map((r) => r.map(toCsvValue).join(",")).join("\r\n") + "\r\n";

/* -------------------------------------------------------------------------- */
/* Building a filing: one function for each paper, and one for each section    */
/* -------------------------------------------------------------------------- */

/** What every paper of the desk's own is built from: the college, the year, the cycle and its typed figures, and the filing's own clock. */
type Paper = Awaited<ReturnType<typeof paperOf>>;
type CsvRow = (string | number)[];

const CYCLE_FOR_PAPER = { id: true, framework: true, status: true, windowFrom: true, windowTo: true, enteredJson: true } as const;
const holdsYear = (c: { windowFrom: string; windowTo: string }, w: { from: string; to: string }) => c.windowFrom <= w.from && c.windowTo >= w.to;

/**
 * The cycle a paper is made on: the one named, else the one in use, else the newest. The yearly report is made on one
 * whose years hold its own, where the college has one: its questions were answered and its figures typed there, and a
 * cycle opened or reopened since has neither.
 */
async function cycleOfPaper(schoolId: string, kind: CollegeFilingKind, w: { from: string; to: string }, named: string | null) {
  const cycles = await db.accreditationCycle.findMany({ where: { schoolId }, orderBy: { createdAt: "desc" }, select: CYCLE_FOR_PAPER });
  const place = (c: (typeof cycles)[number]) => (c.id === named ? 0 : 1 + ["OPEN", "SUBMITTED", "CLOSED"].indexOf(c.status));
  cycles.sort((a, b) => place(a) - place(b));
  return (kind === "AQAR" ? cycles.find((c) => holdsYear(c, w)) : undefined) ?? cycles[0] ?? null;
}

export async function paperOf(schoolId: string, kind: CollegeFilingKind, year: number, cycleId: string | null) {
  const p = await schoolProfile(schoolId);
  const w = windowOf(year);
  const cycle = await cycleOfPaper(schoolId, kind, w, cycleId);
  const entered = readEntered(cycle?.enteredJson);
  // THE FILING'S OWN CLOCK (LIFECYCLE-8): every fact reader is handed the end of
  // the window the filing covers, never the day it is built, so an AQAR built in
  // May and rebuilt by the data audit years later reads the same figures — the
  // teachers' experience, the latest year counted, which surveys had closed.
  const asOf = new Date(`${kind === "SSR" && cycle ? cycle.windowTo : w.to}T23:59:59.999Z`);
  const zone = await collegeZone(schoolId);
  return { schoolId, kind, year, p, w, cycle, entered, asOf, zone, footer: `${p.name} · ${L.generatedFrom}` };
}

/**
 * Build a filing from the rows as they stand: the one function the generator
 * and the data audit share, so "regenerate and compare" compares like with like.
 */
export async function buildFiling(schoolId: string, kind: CollegeFilingKind, year: number, cycleId: string | null, departmentId: string | null = null, opts: CouncilBuild = {}): Promise<BuiltFiling> {
  // The councils' returns (5 Oct 2026): PCI, BCI, NCTE and an engineering department's NBA SAR (council-filings.ts).
  // A rebuild reads the no-history fields the year's filing froze; the generator reads them live and stores them (R-21).
  if ((COUNCIL_FILINGS as readonly string[]).includes(kind)) {
    const { councilDocument } = await import("./council-filings");
    const built = await councilDocument(schoolId, kind, year, departmentId, opts);
    return { format: "PDF", body: JSON.stringify(built.document), figures: built.figures, snapshot: JSON.stringify(built.snapshot ?? {}), nbaReportId: built.nbaReportId };
  }
  const paper = await paperOf(schoolId, kind, year, cycleId);
  if (kind === "SSR" || kind === "AQAR") return { ...(await naacPaper(paper, kind)), cycleId: paper.cycle?.id ?? null };
  if (kind === "AICTE_DISCLOSURE") {
    const doc = await disclosureDocument(schoolId, year, paper.asOf, "YEAR");
    return { format: "PDF", body: JSON.stringify(doc.document), figures: doc.figures };
  }
  if (kind === "IIQA") return iiqaPaper(paper);
  if (kind === "NIRF") return nirfPaper(paper);
  if (kind === "AISHE") return aishePaper(paper);
  return affiliationPaper(paper);
}

/* NAAC's self-study (SSR) and yearly report (AQAR) --------------------------- */

/** What the sections of a NAAC document share: its metric list, its window and the figures gathered over it. */
type NaacPaper = Paper & { kind: "SSR" | "AQAR"; fw: NaacFramework; /** The self-study of a college NAAC grades by a manual of its own says so. */ own: OwnManual | null; from: string; to: string; gathered: GatheredFacts; /** The typed figures the paper reads: a yearly one leaves out the sums of the whole window. */ typed: Entered };
/** A section and the figures it prints, for the filing's own row. */
type FiguredSection = { section: FilingSection; figures: Record<string, number> };

/** The metric list a NAAC paper is made on. With no cycle yet it is the list the college's first one will open on. */
function listOfPaper(kind: CollegeFilingKind, college: string, cycle: { framework: string } | null): NaacListCode {
  const older = frameworkForKind(college);
  const list = frameworkOf(cycle?.framework ?? NEWER_LIST[older] ?? older).code;
  return kind === "AQAR" ? OLDER_LIST[list] : list;
}

export async function naacContext(paper: Paper, kind: "SSR" | "AQAR"): Promise<NaacPaper> {
  const { p, w, cycle, entered } = paper;
  // The self-study follows the cycle's own list. The yearly report counts by the older one, whose rules NAAC's
  // yearly form still has: the council has not said that it follows the manuals of 2023. Its numbers are the form's (aqar-form.ts).
  const fw = frameworkOf(listOfPaper(kind, p.kind, cycle));
  // The SSR reads the cycle's five years; the AQAR the one academic year.
  const from = kind === "SSR" && cycle ? cycle.windowFrom : w.from;
  const to = kind === "SSR" && cycle ? cycle.windowTo : w.to;
  // A yearly AQAR takes from the cycle only the figures that are not five-year sums, and only from a cycle whose
  // window holds its year (TA-076); the year's own rows give the rest.
  const yearly: Entered = kind === "AQAR" ? (cycle && holdsYear(cycle, w) ? Object.fromEntries(Object.entries(entered).filter(([k]) => !(WINDOW_SUM_INPUTS as readonly string[]).includes(k))) as Entered : {}) : entered;
  const gathered = naacFacts(fw.code, await gatherFacts(paper.schoolId, from, to, yearly, paper.asOf, { doctoratesOnly: kind === "AQAR" }), kind === "AQAR");
  return { ...paper, kind, fw, own: await ownManualOf(paper.schoolId), from, to, gathered, typed: yearly };
}

async function naacPaper(paper: Paper, kind: "SSR" | "AQAR"): Promise<BuiltFiling> {
  const c = await naacContext(paper, kind);
  const { p, year, from, to } = c;
  const { before, metrics, figures, form } = kind === "AQAR" ? await yearlyOrder(c) : await selfStudyOrder(c);
  const seats = await seatSections(c);
  const doc: FilingDocument = { title: FILING_TITLE[kind], subtitle: `${p.name} · ${kind === "SSR" ? `${from} – ${to}` : yearLabel(year)}`, school: p.name, sections: [institutionSection(c, form, kind === "AQAR" ? await gradeOn(c.schoolId, to) : null), ...before, ...metrics, spendingSection(c), await studentsHelpedSection(c), ...seats, whoIsCountedSection(c), ...partYearSection(c), noteSection(c)], footer: paper.footer };
  return { format: "PDF", body: JSON.stringify(doc), figures };
}

/** The sections between the identity rows and the tables behind the shares, and the figures the filing's row keeps. */
type NaacOrder = { before: FilingSection[]; metrics: FilingSection[]; figures: Record<string, number>; /** The yearly report alone: the form its questions are from. */ form?: AqarFormCode };
async function selfStudyOrder(c: NaacPaper): Promise<NaacOrder> {
  const metrics = await metricSections(c);
  return { before: [], metrics: metrics.map((x) => x.section), figures: Object.assign({}, ...metrics.map((x) => x.figures)) };
}

/** The grade in force on the last day of a yearly report's year, from the accreditations the college has entered; null where it has entered none, and the profile's grade stands. */
async function gradeOn(schoolId: string, day: string): Promise<[string, string][] | null> {
  const naac = (await accreditationsOf(schoolId, day)).filter((x) => x.body === "NAAC");
  if (!naac.length) return null;
  const [held] = naac.filter((x) => (x.fromOn === null || x.fromOn <= day) && x.standing !== "ENDED").sort((a, b) => (b.fromOn ?? "").localeCompare(a.fromOn ?? "") || b.cycleNumber - a.cycleNumber || Number(b.reassessment) - Number(a.reassessment));
  return [[L.naacGradeOn.replace("{day}", dayWords(day)), held ? or(held.grade) : L.naacNoneOn], ...(held ? [[L.naacValid, or(held.toOn && dayWords(held.toOn))] as [string, string]] : [])];
}

const institutionSection = (c: NaacPaper, form?: AqarFormCode, grade?: [string, string][] | null): FilingSection => ({ heading: L.institution, rows: [...profileRows(c.p, grade), [c.kind === "SSR" ? L.window : L.year, c.kind === "SSR" ? `${dayWords(c.from)} – ${dayWords(c.to)}` : yearLabel(c.year)], [L.framework, form ? L.yearly.forms[form] : L.manualOf[c.fw.code]]], ...(c.own ? { paragraphs: [c.kind === "SSR" ? L.ownManual[c.own] : L.ownManualYearly] } : {}) });

/** What the coordinator wrote for each described metric of the paper's list. */
async function writtenFor(c: NaacPaper): Promise<Map<string, string>> {
  if (!c.cycle) return new Map();
  const text = (q: Written) => q.note || `${evidenceCount(q.evidenceJson)} ${L.evidence}`;
  return new Map([...(await writtenAnswers(c.cycle, c.kind))].map(([code, written]) => [code, written.map(text).join(" ")]));
}

/**
 * What was ticked for each green item of the yearly report, under the item's own number (NAAC-35): the older list's one
 * number for all of them answers none. Waste, and an item nobody ticked, take what the coordinator wrote for the same
 * metric on the autonomous list of 2023, which has these numbers too.
 */
async function greenItems(c: NaacPaper): Promise<{ figures: Record<string, number>; rows: (say: SayWord) => GreenRow[] }> {
  const figures: Record<string, number> = {};
  const wrote = c.cycle?.framework === "AUTONOMOUS_2023" ? await writtenAnswers(c.cycle, "SSR") : new Map<string, Written[]>();
  for (const x of YEARLY_GREEN_ITEMS) if (x.list && c.typed.options?.[x.list] !== undefined) figures[x.code] = Object.keys(x.kinds).filter((code) => ticked(c.typed, x.list, code)).length;
  const rows = (say: SayWord) => YEARLY_GREEN_ITEMS.map((x): GreenRow => {
    const there = x.list ? Object.entries(x.kinds).filter(([code]) => ticked(c.typed, x.list, code)).map(([code, words]) => say.tick(x.list, code, words)) : [];
    // Another clean source, a windmill say, counts on the autonomous list and is none of this item's kinds: it is named, not counted.
    const besides = x.list === "GREEN_ENERGY" && ticked(c.typed, x.list, "OTHER_CLEAN") ? say.word("greenOtherClean") : "";
    const answered = x.list ? c.typed.options?.[x.list] !== undefined : c.typed.options?.GREEN?.[x.facility] !== undefined;
    const written = (wrote.get(x.code) ?? []).map((q) => q.note).filter(Boolean).join(" ");
    const none = answered && !besides && !written ? say.word("greenNone") : "";
    const value = there.length ? `${there.length}: ${there.join("; ")}` : ticked(c.typed, "GREEN", x.facility) ? say.word(x.list ? "greenKindsNotSaid" : "greenInPlace") : none;
    return { code: x.code, text: x.text, kind: x.kind, value: [value, besides, written].filter(Boolean).join(". ") };
  });
  return { figures, rows };
}

/** The self-study's metrics, a section for each criterion: a counted one with its value, a described one with the coordinator's note. */
async function metricSections(c: NaacPaper): Promise<FiguredSection[]> {
  const ql = await writtenFor(c);
  return NAAC_CRITERIA.map((criterion) => {
    const figures: Record<string, number> = {};
    const rows: CsvRow[] = [];
    for (const m of c.fw.metrics.filter((x) => x.ki.split(".")[0] === criterion.code)) {
      if (m.kind === "QN" && m.formula) {
        const ev = evaluate(m.formula, c.gathered.facts, c.fw.code);
        // A figure that is not on record is no figure, rather than 0: the paper says "Not recorded", and so does its card by leaving it out.
        if (ev.value !== null) figures[m.code] = ev.value;
        rows.push([m.code, m.text, "QnM", m.weight, ev.value === null ? L.notRecorded : ev.value]);
      } else {
        rows.push([m.code, m.text, m.kind === "QN" ? "QnM" : "QlM", m.weight, ql.get(m.code) ?? L.notRecorded]);
      }
    }
    return { section: { heading: `${L.criterion} ${criterion.code}: ${criterion.name}`, table: { head: [L.number, L.metric, L.type, L.weight, L.value], rows, wide: 1 } }, figures };
  });
}

/** The amounts behind the shares of criterion 4: the yearly report asks for its year's own, the self-study for each year and their sum. */
function spendingSection(c: NaacPaper): FilingSection {
  const spent = spendingOf(c.typed, paperYears(c));
  const line = (name: string, a: { total: number | null; infra: number | null; maintenance: number | null }) => [name, or(a.total), or(a.infra), or(a.maintenance)];
  return {
    heading: L.spending,
    table: { head: [L.financialYear, L.spentTotal, L.spentInfra, L.spentMaintenance], rows: [...spent.years.map((y) => line(yearLabel(y.year), y)), ...(c.kind === "SSR" ? [line(L.allYears, spent.sum)] : [])] },
    paragraphs: [L.spendingNote],
  };
}

/** Whom metric 5.1.1 counts, a government's help and the college's own apart, as the yearly report asks for them. */
async function studentsHelpedSection(c: NaacPaper): Promise<FilingSection> {
  const years = await studentAid(c.schoolId, c.gathered.byYear.map((y) => y.year), { without: naacLevelsOut(c.p.kind === "AUTONOMOUS_COLLEGE") }); // the years begun and the students, as the metric counts them
  const other = years.some((y) => y.other.size > 0);
  const line = (name: string, of: (count: (y: AidYear) => number) => number) => [name, of((y) => y.government.size), of((y) => y.institution.size), ...(other ? [of((y) => y.other.size)] : []), of((y) => y.students.size)];
  return {
    heading: L.studentsHelped,
    table: { head: [L.year, L.helpedByGovernment, L.helpedByInstitution, ...(other ? [L.helpedByOther] : []), L.helpedOnce], rows: [...years.map((y) => line(yearLabel(y.year), (count) => count(y))), ...(c.kind === "SSR" ? [line(L.allYears, (count) => years.reduce((a, y) => a + count(y), 0))] : [])] },
    paragraphs: [L.helpedNote],
  };
}

const paperYears = (c: NaacPaper) => academicYears(c.from, c.to).slice(0, MAX_WINDOW_YEARS);

/**
 * The students NAAC and the ranking count in a year (iqac-facts/people.ts: the rolls of the odd semester, without the
 * levels of naacLevelsOut), each with their category and sex, so that a table of them adds up to the number printed
 * beside it; and how many the levels left out have.
 */
async function countedByCategory(schoolId: string, year: number, zone: string, autonomous: boolean) {
  const out = naacLevelsOut(autonomous);
  const [roll, sessions, records] = await Promise.all([rollOf(schoolId, zone), sessionsOf(schoolId, [year]), db.pupilRecord.findMany({ where: { schoolId, category: { not: null } }, select: { studentMembershipId: true, category: true } })]);
  const category = new Map(records.map((r) => [r.studentMembershipId, recordedCategory(r.category)]));
  const on = roll.filter((s) => onRolls(s, sessions.get(year)!.odd));
  return {
    counted: on.filter((s) => !out.includes(s.seat?.level ?? "")).map((s) => ({ gender: s.gender, category: category.get(s.id) ?? null })),
    leftOut: out.map((level) => ({ level, students: on.filter((s) => s.seat?.level === level).length })),
  };
}
/** "Doctorate 2; Certificate 1". */
const levelsWithStudents = (levels: readonly { level: string; students: number }[]) => levels.map((l) => `${inEnglish(`academics.level${l.level}` as TranslationKey)} ${l.students}`).join("; ");

/** The seats and the admissions of each year begun, which metrics 2.1.1 and 2.1.2 divide, and the latest year's students by category. */
async function seatSections({ schoolId, from, to, zone, gathered, p }: NaacPaper): Promise<FilingSection[]> {
  const begun = gathered.byYear.map((y) => y.year);
  const latest = begun.at(-1);
  if (latest === undefined) return [];
  const years = await seatYears(schoolId, begun, zone);
  const sum = (f: (y: (typeof years)[number]) => number) => years.reduce((a, y) => a + f(y), 0);
  const filled = (y: { setAside: number | null; filled: number; noKind: number; seats: number }) => (y.noKind ? L.seatsNoKind.replace("{n}", String(y.noKind)).replace("{of}", String(y.seats)) : y.setAside === null ? L.notRecorded : y.filled);
  // The total is of the years whose rounds have a seat table, as the share above is (iqac-facts/seats.ts).
  const tabled = years.filter((y) => y.setAside !== null);
  const all = (tabled.length ? tabled : years).reduce((a, y) => ({ setAside: tabled.length ? (a.setAside ?? 0) + y.setAside! : null, filled: a.filled + y.filled, noKind: a.noKind + y.noKind, seats: a.seats + y.seats }), { setAside: null as number | null, filled: 0, noKind: 0, seats: 0 });
  const window = academicYears(from, to).slice(0, MAX_WINDOW_YEARS).length;
  const { counted, leftOut } = await countedByCategory(schoolId, latest, zone, p.kind === "AUTONOMOUS_COLLEGE");
  const others = leftOut.filter((l) => l.students > 0);
  return [
    {
      heading: L.seatsByYear,
      rows: [...(begun.length < window ? [[L.yearsCounted, L.yearsCountedOf.replace("{n}", String(begun.length)).replace("{of}", String(window))] as [string, string]] : []), [L.note, L.seatsBasis]],
      table: { head: [L.year, L.intake, L.admittedFirstYear, L.reservedSetAside, L.reservedFilled], rows: [...years.map((y) => [yearLabel(y.year), y.approved, y.admitted, y.setAside ?? L.notRecorded, filled(y)]), [L.allYears, sum((y) => y.approved), sum((y) => y.admitted), all.setAside ?? L.notRecorded, filled(all)]] },
    },
    { heading: `${L.studentsByCategory}, ${yearLabel(latest)}`, table: { head: [L.category, ...SEX_HEAD], rows: byCategory(counted).map(([word, on]) => [word, ...bySex(on)]), wide: 0 }, ...(others.length ? { paragraphs: [`${L.studentsNotInTable}: ${levelsWithStudents(others)}`] } : {}) },
  ];
}

/** The yearly numbers the shares above are cut from, for the college to check against its own approved lists. */
function whoIsCountedSection({ gathered }: NaacPaper): FilingSection {
  const sum = (f: (y: (typeof gathered.byYear)[number]) => number) => gathered.byYear.reduce((a, y) => a + f(y), 0);
  return {
    heading: L.whoIsCounted,
    rows: countedLines([[L.countedStudentsOdd, String(sum((y) => y.students))], [L.countedTeachersYear, String(sum((y) => y.teachers))], ...takenOffLine(gathered.teachersBy)], gathered.unsure),
    table: { head: [L.year, L.students, L.teachersYearly, L.doctoratesYearly, L.staffYearly], rows: [...gathered.byYear.map((y) => [yearLabel(y.year), y.students, y.teachers, y.doctorates, y.staff]), [L.allYears, sum((y) => y.students), sum((y) => y.teachers), sum((y) => y.doctorates), sum((y) => y.staff)]] },
  };
}

/** What the registers' figures leave out and which shares were cut, so that the college reads it before NAAC does. */
function leftOutLines({ kind, gathered, fw }: NaacPaper): string[] {
  const left = (fact: string, reason: string, label: string) => (gathered.reasons[fact]?.startsWith(reason) ? [`${label}: ${gathered.reasons[fact].slice(reason.length)}`] : []);
  const cut = fw.metrics.flatMap((m) => {
    const before = m.formula ? shareBeforeCut(m.formula, gathered.facts) : null;
    return before === null ? [] : [`${m.code} (${before}%)`];
  });
  // Every form of the yearly report asks for the workshops, which the older lists of an affiliated college do not.
  const asked = [...new Set([...fw.metrics.flatMap((m) => (m.formula ? FORMULAS[m.formula].inputs : [])), ...(kind === "AQAR" ? ["iprWorkshops"] : [])])];
  const elsewhere = asked.flatMap((k) => (gathered.reasons[k]?.startsWith("attended:") ? [`${inEnglish(`iqac.fact.${k}` as TranslationKey)} ${gathered.reasons[k].slice("attended:".length)}`] : []));
  return [...left("mous", "agreements:", L.agreementsLeftOut), ...(elsewhere.length ? [`${L.attendedLeftOut}: ${elsewhere.join("; ")}`] : []), ...left("valueAddedCourses", "courses:", L.coursesLeftOut), ...left(fw.metrics.some((m) => m.formula === "TEACHERS_IN_FDP_PCT") ? "teachersInFdp" : "staffInFdp", "trainings:", L.trainingsLeftOut), ...(gathered.facts.valueAddedParticipants && fw.metrics.some((m) => m.formula === "VALUE_ADDED_ENROLMENT_PCT") ? [L.eachCourse] : []), ...(cut.length ? [`${L.sharesCut}: ${cut.join(", ")}`] : [])];
}

const takenOffLine = (years: readonly YearTeachers[]): [string, string][] => {
  const n = years.reduce((a, y) => a + y.takenOff, 0);
  return n ? [[L.teachersTakenOff, String(n)]] : [];
};
const leftText = (t: YearTeachers["partYear"][number]) => t.left ?? L.notLeftInYear;

/** By name, each teacher counted who served part of a year, for the college to take off those it does not count. */
function partYearSection({ gathered }: NaacPaper): FilingSection[] {
  const rows = gathered.teachersBy.flatMap((y) => y.partYear.map((t) => [yearLabel(y.year), t.name, or(t.joined), leftText(t)]));
  return rows.length ? [{ heading: L.partYearTeachers, table: { head: [L.year, L.facultyName, L.joinedOn, L.leftOn], rows, wide: 1 } }] : [];
}

function noteSection(c: NaacPaper): FilingSection {
  const { gathered } = c;
  const noResult = gathered.facts.outgoingPassed !== undefined ? gathered.reasons.outgoingPassed : undefined;
  const unmarked = gathered.reasons.placed;
  const studying = gathered.reasons.outgoing;
  const held = gathered.reasons.passed;
  return { heading: L.note, paragraphs: [...(noResult?.startsWith("results:") ? [`${L.noFinalResult}: ${noResult.slice("results:".length)}`] : []), ...(unmarked?.startsWith("unmarked:") ? [`${L.offersNotMarked}: ${unmarked.slice("unmarked:".length)}`] : []), ...(studying?.startsWith("studying:") ? [`${L.stillStudying}: ${studying.slice("studying:".length).split(",").join(", ")}`] : []), ...(held?.startsWith("held:") ? [`${L.resultsHeldBack}: ${held.slice("held:".length)}`] : []), ...leftOutLines(c), L.notAScore] };
}

/* The yearly report in the order of NAAC's own form (aqar-part-a.ts), 24 December 2026 */

/** A paper's figures for a reader: which of NAAC's forms it was made on is kept among them and is none. */
const shownFigures = (figures: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(figures).filter(([key]) => key !== "yearlyForm"));
/** The year's amounts as they were typed. A share needs the year's total too; an amount that is asked for itself does not. */
function withSpending(c: NaacPaper): Facts {
  const [year] = spendingOf(c.typed, paperYears(c)).years;
  const facts = c.gathered.facts;
  return { ...facts, infraLakhs: year?.infra ?? facts.infraLakhs ?? null, maintenanceLakhs: year?.maintenance ?? facts.maintenanceLakhs ?? null };
}
const yearlySource = async (c: NaacPaper) =>
  aqarParts({ schoolId: c.schoolId, year: c.year, w: c.w, zone: c.zone, list: c.fw.code, held: c.cycle !== null && holdsYear(c.cycle, c.w), p: c.p, facts: withSpending(c), written: await writtenFor(c), green: await greenItems(c), yearWord: yearLabel(c.year), dayWords });
async function yearlyOrder(c: NaacPaper): Promise<NaacOrder> {
  const { before, criteria, figures, form } = await yearlySource(c);
  return { before, metrics: criteria, figures, form };
}
/** What the page of the yearly report shows: the parts of the paper as they would be printed now, on the cycle the paper would be made on. */
export async function yearlyParts(schoolId: string, year: number): ReturnType<typeof aqarParts> {
  return yearlySource(await naacContext(await paperOf(schoolId, "AQAR", year, null), "AQAR"));
}
/** The metric list and the college's kind, which say with the year which of NAAC's forms it fills. */
export async function yearlyFormOf(schoolId: string, year: number): Promise<[NaacListCode, string]> {
  const { p, cycle } = await paperOf(schoolId, "AQAR", year, null);
  return [listOfPaper("AQAR", p.kind, cycle), p.kind];
}

/** Whom a year's figures count, as the CSV papers say it: the students of the odd semester, the teachers of the year. */
const whoIsCountedLines = (year: number, unsure: Counted, teachers: YearTeachers[]) => {
  const latest = teachers.slice(-1);
  return [...countedLines([[L.countedStudentsOdd, yearLabel(year)], [L.countedTeachersYear, yearLabel(year)], ...takenOffLine(latest)], unsure), ...latest.flatMap((y) => y.partYear.map((t): [string, string] => [`${L.partYearTeachers}: ${t.name}`, `${L.joinedOn}: ${or(t.joined)}; ${L.leftOn}: ${leftText(t)}`]))];
};

/* NAAC's first letter (IIQA) -------------------------------------------------- */

async function iiqaPaper({ schoolId, year, p, w, entered, asOf }: Paper): Promise<BuiltFiling> {
  const gathered = await gatherFacts(schoolId, `${year - 4}-06-01`, w.to, entered, asOf);
  // A draft, and a report the principal sent back or has not signed, are not reports filed (NAAC-19).
  const aqars = await db.collegeFiling.findMany({ where: { schoolId, kind: "AQAR", status: "FILED" }, orderBy: { year: "asc" }, select: { year: true }, distinct: ["year"] });
  // The letter speaks of its own year, as the students and the teachers beside it do: not of every year gathered above.
  const ofYear = await db.programme.count({ where: { schoolId, ...ranIn(year) } });
  const notFiled = [4, 3, 2, 1, 0].map((n) => year - n).filter((y) => !aqars.some((a) => a.year === y));
  const figures = { students: gathered.facts.studentsLatest ?? 0, fullTimeTeachers: gathered.facts.teachersLatest ?? 0, programmes: ofYear, aqarsFiled: aqars.length };
  const rows: CsvRow[] = [
    ...profileRows(p).map(([k, v]) => [L.institution, k, v]),
    [L.programmes, L.programmes, figures.programmes],
    [L.students, L.students, figures.students],
    [L.faculty, L.fullTimeTeachers, figures.fullTimeTeachers],
    [FILING_TITLE.AQAR, L.aqarsFiled, aqars.map((a) => yearLabel(a.year)).join("; ") || L.notRecorded],
    ...(notFiled.length ? [[FILING_TITLE.AQAR, L.aqarsNotFiled, notFiled.map(yearLabel).join("; ")]] : []),
    [FILING_TITLE.AQAR, L.aqarsAsked, L.aqarsAskedText],
    [L.sssMean, L.sssMean, gathered.facts.sssMean ?? L.notRecorded],
    ...whoIsCountedLines(year, gathered.unsure, gathered.teachersBy).map(([k, v]) => [L.whoIsCounted, k, v]),
  ];
  return { format: "CSV", body: csvOf([L.section, L.field, L.value], rows), figures };
}

/* The ranking's data (NIRF) --------------------------------------------------- */

/** The marks the published formulas give, or null where the college's own list of marks is not held (RANK-09). */
type Marks = ReturnType<typeof nirfSubs> | null;

async function nirfPaper({ schoolId, year, zone, p }: Paper): Promise<BuiltFiling> {
  const r = await rankingOf(schoolId, year);
  const marks = r.estimated ? nirfSubs(r.inputs) : null;
  const notes = whoIsCountedLines(year, r.unsure, r.teachersBy);
  const rows: CsvRow[] = [...(marks ? [] : [[L.note, "", L.noEstimate, L.noEstimateText]]), ...nirfStrengthRows(r), ...nirfCategoryRows(r, await countedByCategory(schoolId, year, zone, p.kind === "AUTONOMOUS_COLLEGE")), ...nirfFacultyRows(r, marks), ...nirfGraduationRows(r, marks), ...(await nirfBatchRows(schoolId, year)), ...nirfWomenRows(r, marks), ...notes.map(([k, v]) => [L.note, "", k, v])];
  // A mark that cannot be worked out is left out: a nought would read as a mark given.
  const given = Object.entries(marks ?? {}).filter((m): m is [string, number] => m[1] !== null);
  const figures = { faculty: r.inputs.faculty ?? 0, students: r.students ?? 0, ...Object.fromEntries(given) };
  return { format: "CSV", body: csvOf([L.parameter, L.sub, L.fact, L.value], rows), figures };
}

const shareOr = (x: number | null) => (x === null ? L.notRecorded : round2(x));

const markRow = (parameter: string, sub: "FSR" | "FQE" | "GUE" | "GPH" | "WD", marks: Marks): CsvRow[] => (marks ? [[parameter, sub, L.score, marks[sub] ?? L.notRecorded]] : []);

const nirfStrengthRows = ({ inputs, students }: Ranking): CsvRow[] => [
  ["TLR", "SS", L.intake, inputs.intake ?? L.notRecorded],
  ["TLR", "SS", L.enrolled, students ?? L.notRecorded],
];

/** The students enrolled by their own category, and the levels that stand in none of the lines of seats and students. */
const nirfCategoryRows = ({ levelsOut }: Ranking, { counted, leftOut }: Awaited<ReturnType<typeof countedByCategory>>): CsvRow[] => {
  const others = leftOut.filter((l) => l.students > 0 || levelsOut.includes(l.level));
  return [...byCategory(counted).map(([word, on]): CsvRow => ["TLR", "SS", word, on.length]), ...(others.length ? [["TLR", "SS", L.levelsNotCounted, levelsWithStudents(others)]] : [])];
};

/** The teachers counted, and how many full-time ones are not, by why. */
const nirfFacultyRows = ({ inputs, notCounted }: Ranking, marks: Marks): CsvRow[] => [
  ["TLR", "FSR", L.fullTimeTeachers, inputs.faculty ?? L.notRecorded],
  ...([[L.teachersNoMasters, notCounted.noMasters], [L.teachersNoQualification, notCounted.noQualification], [L.teachersOneSemester, notCounted.oneSemester]] as const).filter(([, n]) => n > 0).map(([words, n]): CsvRow => ["TLR", "FSR", words, n]),
  ...markRow("TLR", "FSR", marks),
  ["TLR", "FQE", L.phdPct, shareOr(inputs.phdPct)],
  ...markRow("TLR", "FQE", marks),
];

/** Who finished in the stated time, batch by batch, and the average over the batches on record (RANK-08). */
const nirfGraduationRows = ({ inputs, batches }: Ranking, marks: Marks): CsvRow[] => {
  const counted = batches.filter((b) => b.admitted > 0);
  const notKnown = batches.reduce((a, b) => a + b.notKnown, 0);
  const heldBack = batches.reduce((a, b) => a + b.heldBack, 0);
  return [
    ...counted.map((b): CsvRow => ["GO", "GUE", `${L.finishedInTime} ${b.batchYear}`, `${b.admitted} / ${b.finished}`]),
    ["GO", "GUE", L.finishedInTimePct, shareOr(inputs.passInTimePct)],
    ["GO", "GUE", L.yearsCounted, L.batchesCounted.replace("{n}", String(counted.length)).replace("{of}", String(batches.length))],
    ...batches.flatMap((b) => b.noFinals.map((p): CsvRow => ["GO", "GUE", `${L.noFinals}: ${p.code} ${b.batchYear}`, p.students])),
    ...(notKnown ? [["GO", "GUE", L.finishNotKnown, notKnown]] : []),
    ...(heldBack ? [["GO", "GUE", L.finishHeldBack, heldBack]] : []),
    ...markRow("GO", "GUE", marks),
    ...markRow("GO", "GPH", marks),
  ];
};

/**
 * The three batches the score above is worked out from (rankingOf: the year each of the three years ends in), so the
 * lines and the score agree; each batch by level and length of course, as the ranking's own tables take it, and beside it
 * the internships left out and the offers nobody has marked.
 */
async function nirfBatchRows(schoolId: string, year: number): Promise<CsvRow[]> {
  const batches = await filedBatches(schoolId, year - 1, year + 1);
  return batches.flatMap((s): CsvRow[] => [
    // A published batch that has no student on record now is still named, with the figures as they stand.
    ...(s.levels.length ? [] : [["GO", "GPH", `${L.batch} ${batchName(s)}: ${L.outgoing} / ${L.placed} / ${L.higher} / ${L.median}`, `${s.finalYear} / ${s.placed} / ${s.higherStudies} / ${s.medianSalaryRupees ?? L.notRecorded}`] as CsvRow]),
    ...s.levels.map((l): CsvRow => ["GO", "GPH", `${L.batch} ${batchName(s)}, ${levelName(l)}: ${L.outgoing} / ${L.placed} / ${L.higher} / ${L.median}`, `${l.finalYear} / ${l.placed} / ${l.higherStudies} / ${l.medianSalaryRupees ?? L.notRecorded}`]),
    ...offersNotCounted([s]).map((line): CsvRow => ["GO", "GPH", ...line.split(": ")]),
  ]);
}

const nirfWomenRows = ({ inputs }: Ranking, marks: Marks): CsvRow[] => [
  ["OI", "WD", L.womenStudents, shareOr(inputs.womenStudentsPct)],
  ["OI", "WD", L.womenFaculty, shareOr(inputs.womenFacultyPct)],
  ...markRow("OI", "WD", marks),
];

/* The higher-education survey (AISHE) and the university's return -------------- */

/**
 * The survey and the university's return count the students of the year's session, and the staff in service on the
 * survey's own day, 31 December (today, while that day is still ahead).
 */
export async function surveyDay({ schoolId, year, zone }: Pick<Paper, "schoolId" | "year" | "zone">): Promise<{ session: Span; day: string }> {
  const session = (await sessionsOf(schoolId, [year])).get(year)!.session;
  return { session, day: staffDay(year, todayKey(zone)) };
}

type TableProgramme = Awaited<ReturnType<typeof programmeTable>>["rows"][number];
type TableTeacher = Awaited<ReturnType<typeof facultyTable>>[number];

async function aishePaper(paper: Paper): Promise<BuiltFiling> {
  const { schoolId, year, p, asOf, zone } = paper;
  const { session, day } = await surveyDay(paper);
  const { rows: programmes, notes } = await programmeTable(schoolId, year, session, zone);
  const faculty = await facultyTable(schoolId, daySpan(day), asOf, zone);
  const nonTeaching = (await nonTeachingOn(schoolId, day, zone, faculty)).length;
  const yl = yearLabel(year);
  const [help] = await studentAid(schoolId, [year]);
  const { aisheRows } = await import("./aishe-blocks");
  const rows: CsvRow[] = [
    ...profileRows(p).map(([k, v]) => [L.institution, k, "", v]),
    ...aisheProgrammeRows(programmes),
    ...(await programmeFactRows(schoolId, year, zone, programmes, L.programmes)),
    ...aisheCategoryRows(programmes),
    ...aisheTeacherRows(faculty),
    [L.nonTeaching, L.nonTeaching, L.count, nonTeaching],
    ...(await aishePostRows(schoolId, day)),
    ...(await aisheScholarshipRows(help!)),
    ...aisheRows(await surveyBlocks(paper, programmes, session, day)),
    ...countedLines([[L.countedStudentsYear, yl], [L.countedTeachersDay, dayWords(day)]], { ...notes, teachersNoJoiningDay: undated(faculty.map((f) => f.person)) }).map(([k, v]) => [L.whoIsCounted, k, "", v]),
  ];
  const figures = { programmes: programmes.length, enrolled: programmes.reduce((a, x) => a + x.enrolled, 0), categoryNotOnRecord: studentsOf(programmes).filter((s) => s.category === null).length, teachers: faculty.length, nonTeaching, scholarships: help!.scholars.size };
  return { format: "CSV", body: csvOf([L.section, L.field, L.fact, L.value], rows), figures };
}

/** The survey's other blocks (aishe-blocks.ts), from the same programmes, session and day as the sheet's own lines. */
async function surveyBlocks({ schoolId, year, zone }: Paper, programmes: readonly TableProgramme[], session: Span, day: string) {
  const [{ aisheBlocks }, { readAisheAnswers }] = await Promise.all([import("./aishe-blocks"), import("./aishe-answers")]);
  return aisheBlocks({ schoolId, year, zone, session, day, programmes, answers: (await readAisheAnswers(schoolId, year)).answers });
}

/** The same blocks for the survey's own page, before any sheet is made. */
export async function surveyBlocksOf(schoolId: string, year: number) {
  const paper = await paperOf(schoolId, "AISHE", year, null);
  const { session, day } = await surveyDay(paper);
  return surveyBlocks(paper, (await programmeTable(schoolId, year, session, paper.zone)).rows, session, day);
}

/** Each programme with its students by sex. */
const aisheProgrammeRows = (programmes: readonly TableProgramme[]): CsvRow[] =>
  programmes.map((x) => [L.programmes, `${x.code} ${x.name} (${levelOnPaper(x.level)}, ${lengthOnPaper(x)})`, [L.intake, L.enrolled, ...SEX_HEAD.slice(0, 4)].join(" / "), [x.intake, x.enrolled, ...bySex(x.students).slice(0, 4)].join(" / ")]);

/**
 * The survey's block 3: each year of study of each programme by the student's own category and sex, then the college's
 * totals, every group by itself, with the Other Backward total the school returns use. SEBC stays outside that total
 * until the survey's manual has been read for it.
 */
function aisheCategoryRows(programmes: readonly TableProgramme[]): CsvRow[] {
  const table = (field: string, xs: readonly CountedStudent[]): CsvRow[] => byCategory(xs).map(([word, on]) => [L.studentsByCategory, field, `${word}: ${SEX_HEAD.join(" / ")}`, bySex(on).join(" / ")]);
  const all = studentsOf(programmes);
  const backward = all.filter((x) => x.category !== null && ["OBC", "SBC", "VJ", "NT_B", "NT_C", "NT_D", "NT"].includes(x.category));
  const words = oldWords(all);
  return [
    ...programmes.flatMap((p) => [...new Set(p.students.map((s) => s.yearOfStudy))].sort((a, b) => a - b).flatMap((y) => table(`${p.code} · ${L.yearOfStudy} ${y}`, p.students.filter((s) => s.yearOfStudy === y)))),
    ...table(L.allProgrammes, all),
    [L.note, L.allProgrammes, L.otherBackwardTotal, bySex(backward).join(" / ")],
    ...(words ? [[L.note, L.allProgrammes, L.categoryOldWords, words]] : []),
  ];
}

function aisheTeacherRows(faculty: readonly TableTeacher[]): CsvRow[] {
  const by = faculty.reduce<Record<string, number>>((a, f) => {
    // A teacher who is not a regular one is returned under their own kind of appointment.
    const kindOf = f.appointment && f.person.appointment !== "REGULAR" ? `${f.designation} (${f.appointment})` : f.designation;
    return { ...a, [kindOf]: (a[kindOf] ?? 0) + 1 };
  }, {});
  return Object.entries(by).map(([d, n]) => [L.faculty, d, L.count, n]);
}

/** The survey's block 6: the posts sanctioned by its day by rank, and the other staff's by group; where the register holds none the sheet says so, never 0. */
async function aishePostRows(schoolId: string, day: string): Promise<CsvRow[]> {
  const { ranks, groups } = await (await import("./staff-posts")).postStrengthOn(schoolId, day);
  if (ranks.length === 0) return [[L.surveyPosts, L.note, "", L.surveyPostsEmpty]];
  type Counted = { sanctioned: number; filled: number; vacant: number };
  const line = (name: string, s: Counted): CsvRow => [L.surveyPosts, name, L.surveyPostsCount, `${s.sanctioned} / ${s.filled} / ${s.vacant}`];
  const teaching = ranks.filter((r) => r.staffKind === "TEACHING");
  const sum = (key: keyof Counted) => teaching.reduce((a, r) => a + r[key], 0);
  return [
    ...teaching.map((r) => line(said("iqac.designation", r.designation), r)),
    ...(teaching.length ? [line(L.surveyPostsTeaching, { sanctioned: sum("sanctioned"), filled: sum("filled"), vacant: sum("vacant") })] : []),
    ...groups.map((g) => line(g.group ? L.surveyPostsGroup[g.group as keyof typeof L.surveyPostsGroup] : L.surveyPostsNoGroup, g)),
    [L.surveyPosts, L.note, "", L.surveyPostsNote],
  ];
}

/**
 * The survey asks for each student with a scholarship once, by sex and category; the college's own fee concessions are
 * no scholarship there. The lines by scheme stand beneath and say that they can add up to more.
 */
async function aisheScholarshipRows(help: AidYear): Promise<CsvRow[]> {
  const records = help.scholars.size ? await db.pupilRecord.findMany({ where: { studentMembershipId: { in: [...help.scholars] } }, select: { studentMembershipId: true, gender: true, category: true } }) : [];
  const of = new Map(records.map((r) => [r.studentMembershipId, r]));
  const scholars = [...help.scholars].map((who) => ({ gender: of.get(who)?.gender ?? null, category: recordedCategory(of.get(who)?.category) ?? L.notRecorded }));
  const line = (name: string, who: typeof scholars) => [L.scholarships, name, `${L.count} / ${L.male} / ${L.female}`, `${who.length} / ${who.filter((s) => s.gender === "M").length} / ${who.filter((s) => s.gender === "F").length}`];
  return [
    line(L.scholarsOnce, scholars),
    ...[...new Set(scholars.map((s) => s.category))].sort().map((c) => line(`${L.category} ${c}`, scholars.filter((s) => s.category === c))),
    ...[...help.byScheme].sort(([a], [b]) => a.localeCompare(b)).map(([scheme, n]) => [L.scholarships, scheme, L.count, n]),
    ...(help.byScheme.size > 1 ? [[L.scholarships, L.note, "", L.scholarsNote]] : []),
  ];
}

/** The non-teaching staff in service on the day. The quality coordinator is counted here unless they teach; each person once. */
export async function nonTeachingOn(schoolId: string, day: string, zone: string, faculty: readonly Pick<TableTeacher, "person">[]): Promise<StaffPerson[]> {
  const teaching = new Set(faculty.map((f) => f.person.userId));
  return (await staffOf(schoolId, ["ADMIN", "ACCOUNTS", "LIBRARIAN", "WARDEN", "DRIVER", "EXAM_CONTROLLER", "TPO", "IQAC", "SUPPORT"], zone)).filter((x) => onStaff(x, daySpan(day)) && !teaching.has(x.userId));
}

async function affiliationPaper(paper: Paper): Promise<BuiltFiling> {
  const { schoolId, year, zone } = paper;
  const { session, day } = await surveyDay(paper);
  const { rows: programmes, notes } = await programmeTable(schoolId, year, session, zone);
  // Leaving writes the date and keeps the department link, so the link is read for those in service on the day alone.
  const [links, people] = await Promise.all([db.departmentFaculty.findMany({ where: { schoolId }, select: { membershipId: true, departmentId: true } }), staffOf(schoolId, ["FACULTY", "HOD", "PRINCIPAL"], zone)]);
  const inService = people.filter((p) => onStaff(p, daySpan(day)));
  const teachersIn = (departmentId: string) => inService.filter((p) => links.some((l) => l.departmentId === departmentId && p.ids.includes(l.membershipId)));
  const res = await resultsOf(schoolId, year);
  const rows: CsvRow[] = programmes.map((x) => [x.code, x.name, x.intake, x.admitted, x.enrolled, teachersIn(x.departmentId).length]);
  for (const [word, on] of byCategory(studentsOf(programmes))) rows.push([L.studentsByCategory, word, "", "", on.length, ""]);
  rows.push([L.results, `${L.appeared} / ${L.passed}`, "", "", res.appeared ? `${res.appeared} / ${res.passed}` : L.notRecorded, ""]);
  if (res.heldBack) rows.push([L.results, L.resultsHeldBack, "", "", res.heldBack, ""]);
  for (const [k, v] of countedLines([[L.countedStudentsYear, yearLabel(year)], [L.countedTeachersDay, dayWords(day)]], { ...notes, teachersNoJoiningDay: undated(inService.filter((p) => links.some((l) => p.ids.includes(l.membershipId)))) })) rows.push([L.whoIsCounted, k, "", "", v, ""]);
  const figures = { programmes: programmes.length, intake: programmes.reduce((a, x) => a + x.intake, 0), admitted: programmes.reduce((a, x) => a + x.admitted, 0), ...resultFigures(res) };
  return { format: "CSV", body: csvOf([L.programmeCode, L.programmeName, L.intake, L.admitted, L.enrolled, L.faculty], rows), figures };
}

/**
 * Whether a programme is the AICTE's to disclose (TA-272): one approved by the AICTE, or one of a stream that brings
 * the disclosure under its own council (a PCI pharmacy programme); never one the college files under the UGC (the
 * management stream's BBA) or under a council whose stream does not bring the disclosure (a BCI law degree).
 */
function underAicte(p: { regulator: string; stream: string | null }, streams: readonly StreamCode[]): boolean {
  if (p.regulator === "AICTE") return true;
  if (p.regulator === "UGC") return false;
  const stream = p.stream ?? (streams.length === 1 ? streams[0]! : null);
  return !!stream && stream in STREAM_PRESETS && (STREAM_PRESETS[stream as StreamCode].filings as readonly string[]).includes("AICTE_DISCLOSURE");
}

type DisclosedProgramme = { id: string; departmentId: string; regulator: string; stream: string | null; archivedAt: Date | null };
/**
 * Whose the disclosure is: the technical programmes of the years it covers and, where the college runs others beside them,
 * the departments of each (null at a college of technical programmes alone, whose page is the whole college's).
 *
 * Pharmacy answers to the Pharmacy Council alone, so beside engineering or management it is left out; a college whose only
 * programmes of the disclosure are pharmacy's keeps the page its stream brings.
 *
 * `open`: the page anyone can read is of the programmes open on the day it is published; the filing is of those of its year.
 */
export async function disclosureScope(schoolId: string, year: number, open: boolean) {
  const streams = await streamsOf(schoolId);
  const all: DisclosedProgramme[] = await db.programme.findMany({ where: { schoolId, OR: [{ archivedAt: null }, { archivedAt: { gt: new Date(`${year - 2}-06-01T00:00:00.000Z`) } }] }, select: { id: true, departmentId: true, regulator: true, stream: true, archivedAt: true } });
  // One closed within the year had its last students and their teachers in it.
  const ran = new Set((await db.programme.findMany({ where: { schoolId, ...(open ? { archivedAt: null } : {}), ...ranIn(year) }, select: { id: true } })).map((p) => p.id));
  const running = all.filter((p) => ran.has(p.id));
  const pharmacy = (p: DisclosedProgramme) => (p.stream ?? streams.join()) === "PHARMACY";
  const pharmacyAlone = !running.some((p) => underAicte(p, streams) && !pharmacy(p));
  const technical = (p: DisclosedProgramme) => underAicte(p, streams) && (pharmacyAlone || !pharmacy(p));
  const theirs = (p: DisclosedProgramme) => technical(p) && !(open && p.archivedAt);
  return {
    // Named only where the tables would otherwise take other programmes' students.
    only: all.every(theirs) ? undefined : { programmeIds: all.filter(theirs).map((p) => p.id) },
    departments: running.every(technical) ? null : { technical: new Set(running.filter(technical).map((p) => p.departmentId)), any: new Set(running.map((p) => p.departmentId)) },
  };
}

type FacultyRow = Awaited<ReturnType<typeof facultyTable>>[number];
/**
 * The teachers of the technical departments, a person's department read as the ratio and the councils' returns read it
 * (placedBy, teachers-there.ts) among those that run a course, and how many have none that says whose they are. The
 * principal stands in the list whatever department they come from, as the head of the whole college; one who was
 * principal before the span is read by their department like anybody else.
 */
export async function technicalFaculty(schoolId: string, faculty: FacultyRow[], departments: { technical: ReadonlySet<string>; any: ReadonlySet<string> }, span: Span): Promise<{ rows: FacultyRow[]; unplaced: number }> {
  const [headed, links] = await Promise.all([
    db.department.findMany({ where: { schoolId, hodMembershipId: { not: null }, id: { in: [...departments.any] } }, orderBy: { code: "asc" }, select: { id: true, hodMembershipId: true } }),
    db.departmentFaculty.findMany({ where: { schoolId }, select: { membershipId: true, departmentId: true } }),
  ]);
  const departmentOf = placedBy(links, headed);
  const placed = faculty.map((row) => ({ row, of: [departmentOf(row.person)].filter((d): d is string => d !== null && departments.any.has(d)) }));
  const head = (x: (typeof placed)[number]) => onStaff({ ...x.row.person, places: x.row.person.places.filter((place) => place.role === "PRINCIPAL") }, span);
  return { rows: placed.filter((x) => head(x) || x.of.some((d) => departments.technical.has(d))).map((x) => x.row), unplaced: placed.filter((x) => x.of.length === 0 && !head(x)).length };
}

/**
 * The disclosure's finance section. The audited statement the council asks for is not attached to the page, and the page says so.
 * `totals`: a person of the college ticked the yearly totals of its own ledger when publishing. They are of academic
 * years that are over, named as not audited, with no payer, receipt or person; a head with nothing entered reads as not
 * recorded, never as nothing spent.
 */
async function financeSection(schoolId: string, today: string, totals: boolean): Promise<FilingSection> {
  if (!totals) return { heading: L.finance, paragraphs: [L.financeNotAttached] };
  const [{ financeTable }, { yearKeyOf }] = await Promise.all([import("./accounts"), import("./college-office")]);
  const over = new Set((await db.academicYear.findMany({ where: { schoolId, endDate: { lt: new Date(`${today}T00:00:00.000Z`) } }, select: { startDate: true } })).map((y) => yearKeyOf(y.startDate)));
  // Five asked for, as the running year and one opened ahead stand before the three that are over.
  const years = (await financeTable(schoolId, 5)).years.filter((y) => over.has(y.academicYear)).slice(0, 3);
  const inr = (paise: number) => Math.round(paise / 100).toLocaleString("en-IN");
  const entered = (paise: number) => (paise === 0 ? L.notRecorded : inr(paise));
  const library = (y: (typeof years)[number]) => (y.unheadedPaise > 0 ? L.financeNoHeads : y.libraryByHeadPaise === null ? L.notRecorded : inr(y.libraryByHeadPaise));
  if (!years.length) return { heading: L.finance, paragraphs: [L.financeNoYear, L.financeNotAttached] };
  return {
    heading: L.financeTotals,
    table: { head: [L.year, L.financeFees, L.financeScholarships, L.financeSalaries, L.financePurchases, L.financeLibrary], rows: years.map((y) => [y.academicYear, entered(y.feesCollectedPaise), entered(y.scholarshipsDisbursedPaise), entered(y.salariesPaise), entered(y.purchasesPaise), library(y)]) },
    paragraphs: [L.financeBasis, ...(years.some((y) => y.universityCollectedPaise > 0) ? [L.financeUniversity] : []), L.financeNotAttached],
  };
}

/** AICTE's approval letters of a college as the register has them now. A letter of another kind or body, and one not granted, is not for the public. */
const PUBLIC_LETTERS = { body: "AICTE", kind: { in: ["COUNCIL_FIRST", "COUNCIL_YEARLY"] }, state: "GRANTED" };
const LETTERS_LISTED = 200;
/** By the session a letter begins with, the newest first; one that names none goes by its date. */
async function lettersToShow(schoolId: string): Promise<{ list: DisclosedLetter[]; found: number }> {
  const rows = await db.collegeApproval.findMany({ where: { schoolId, ...PUBLIC_LETTERS }, select: { id: true, kind: true, body: true, state: true, appliedOn: true, validUntil: true, fromSession: true, toSession: true, letterNumber: true, letterDate: true, fileId: true } });
  const begins = (l: (typeof rows)[number]) => l.fromSession ?? (l.letterDate ? Number(l.letterDate.slice(0, 4)) : 0);
  rows.sort((a, b) => begins(b) - begins(a) || newestLetterFirst(a, b));
  return { list: rows.slice(0, LETTERS_LISTED).map(({ id, kind, fromSession, toSession, letterNumber, letterDate, fileId }) => ({ id, kind, fromSession, toSession, letterNumber, letterDate, fileId })), found: rows.length };
}

const PHONE_WORD = String.raw`(?:(?<![\p{L}\p{M}])(?:ph|phone|mob|mobile|tel|telephone|whatsapp|cell|contact|call|m|मोबाइल|मोबाईल|मो|फोन|फ़ोन|दूरध्वनी|भ्रमणध्वनी)\.?\s*(?:(?:no|number|नं|क्र)\.?\s*)?[:-]?\s*)?`;
/** An address of mail with the word before it, a link, and a run of figures with the word before it. */
const MAIL_OR_LINK = /(?:(?<![\p{L}\p{M}])(?:e-?mail|ईमेल|ई-मेल)\s*[:-]?\s*)?[^\s,;:()]*@[^\s,;()]+|(?:https?:\/\/|www\.|wa\.me\/)[^\s,;()]+/giu;
const FIGURES = new RegExp(PHONE_WORD + String.raw`\(?\+?[\d०-९](?:[\s().–-]*[\d०-९])+\)?`, "giu");
const YEARS_AND_DAYS = /\d{4}-\d{2}-\d{2}|\d{1,2}[.-]\d{1,2}[.-]\d{4}|(?:19|20)\d\d(?:\s*[–-]\s*\d\d(?!\d))?/g;
/** The number of a paper with its year, "1234-2010". Ten figures that begin as a mobile does, or eleven after a nought, are a telephone however they are broken. */
const NUMBER_AND_YEAR = /^\(?(\d{1,8})\s*[–-]\s*((?:19|20)\d\d)\)?$/;
const numberOfAPaper = (figures: string) => {
  const [, before, year] = NUMBER_AND_YEAR.exec(figures.trim()) ?? [];
  return before !== undefined && Number(year) <= new Date().getFullYear() && !(before.length === 6 && /^[6-9]/.test(before)) && !(before.length === 7 && before.startsWith("0"));
};
/** Seven figures or more are a telephone, unless they are years or days ("2024-2026") or a paper's number with its year. */
function aPhone(run: string): boolean {
  const figures = run.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966));
  return figures.replace(/\D/g, "").length >= 7 && !numberOfAPaper(figures) && figures.replace(YEARS_AND_DAYS, "").replace(/\D/g, "").length > 2;
}
/** A member from outside is typed by hand, and a phone number or an address of mail typed beside the name stays with the college, in Devanagari digits too. */
function withoutContact(text: string): string {
  const left = text.replace(MAIL_OR_LINK, "").replace(FIGURES, (run) => {
    if (!aPhone(run)) return run;
    // A bracket whose other half stands outside the number stays, so that the pair goes or stays together.
    const [opened, closed] = [run.split("(").length, run.split(")").length];
    return opened > closed ? "(" : closed > opened ? ")" : "";
  });
  if (left === text) return text;
  return left.replace(/\([\s,;:./&-]*\)/g, "").replace(/\(\s*[,;]\s*/g, "(").replace(/(?:\s*[,;/]){2,}/g, ",").replace(/\s+/g, " ").replace(/^[\s,;:/&–-]+|[\s,;:/&–-]+$/g, "");
}
/** The college's committees by name and seat, from the one list the college keeps. */
async function committeesToShow(schoolId: string): Promise<DisclosedCommittee[]> {
  const committees = await db.committee.findMany({ where: { schoolId, kind: { in: ["GRIEVANCE", "ANTI_RAGGING", "ICC", "IQAC", "GOVERNING_BODY", "CDC"] } }, orderBy: [{ kind: "asc" }, { name: "asc" }, { id: "asc" }], select: { id: true, kind: true, name: true, membersJson: true } });
  const names = await namesOf(schoolId, committees.map((c) => c.id));
  const members = (c: (typeof committees)[number]) => names.get(c.id) ?? readJsonArray<{ name: string; role?: string }>(c.membersJson).map((m) => ({ name: m.name, seat: "MEMBER", role: m.role ?? "" }));
  return committees.map((c) => ({ kind: c.kind, name: withoutContact(c.name), members: members(c).map((m) => ({ name: withoutContact(m.name), seat: m.seat, role: withoutContact(m.role) })).filter((m) => m.name) }));
}
/** The members in the document's own English, for its table. */
function membersLine(c: DisclosedCommittee): string {
  const t = translator("en", "COLLEGE");
  return c.members.map((m) => {
    const as = [m.seat === "MEMBER" ? "" : t(`iqac.committeeSeat.${m.seat}` as TranslationKey), m.role].filter(Boolean).join(", ");
    return as ? `${m.name} (${as})` : m.name;
  }).join("; ");
}

/**
 * The AICTE disclosure, for the filing and the public page: no student's record, no PAN, no contact detail. The filing is of its
 * year ("YEAR"); the page anyone can read is of the day it is published, so nobody who has left is named on it. Its
 * teachers, results and placement are those of the programmes it lists (disclosureScope); the committees are the college's.
 * The page alone lists AICTE's letters, whose papers its door opens. Harassment and ragging are on it by their committees
 * and never by a number of complaints.
 */
export async function disclosureDocument(schoolId: string, year: number, asOf: Date = new Date(), of: "YEAR" | "TODAY" = "TODAY", opts: { finance?: boolean } = {}): Promise<{ document: FilingDocument; figures: Record<string, number> }> {
  const p = await schoolProfile(schoolId);
  const zone = await collegeZone(schoolId);
  const today = todayKey(zone);
  const session = of === "YEAR" ? (await sessionsOf(schoolId, [year])).get(year)!.session : daySpan(today);
  const scope = await disclosureScope(schoolId, year, of === "TODAY");
  const inService = of === "YEAR" ? yearSpan(year) : daySpan(today);
  const [{ rows: programmes, notes }, everybody, committees, batches, finance] = await Promise.all([
    programmeTable(schoolId, year, session, zone, scope.only && new Set(scope.only.programmeIds), of === "TODAY"),
    facultyTable(schoolId, inService, asOf, zone),
    committeesToShow(schoolId),
    filedBatches(schoolId, year - 2, year + 1, scope.only),
    financeSection(schoolId, today, opts.finance === true),
  ]);
  const letters = of === "TODAY" ? await lettersToShow(schoolId) : null;
  const { rows: faculty, unplaced } = scope.departments ? await technicalFaculty(schoolId, everybody, scope.departments, inService) : { rows: everybody, unplaced: 0 };
  const results = await Promise.all([year - 2, year - 1, year].map(async (y) => ({ y, ...(await resultsOf(schoolId, y, scope.only?.programmeIds)) })));
  // A college of technical programmes alone names all its teachers, also beside a programme closed since: only the figures leave that one out.
  const scopeLine: [string, string][] = scope.departments ? [[L.disclosureScope, L.disclosureScopeText]] : scope.only ? [[L.disclosureFigures, L.disclosureFiguresText]] : [];
  // That none of these programmes is running is a fact of its own, and nothing that the college has left out.
  const ofThese = (s: FilingSection): FilingSection => (programmes.length || s.table?.rows.length ? s : { heading: s.heading, paragraphs: [L.noneOpen, ...(s.paragraphs ?? [])] });
  const beside = offersNotCounted(batches);
  const held = results.flatMap((r) => (r.heldBack ? [`${yearLabel(r.y)}, ${L.resultsHeldBack}: ${r.heldBack}`] : []));
  // On the page anyone can open, the middle of one or two salaries is a person's own pay: held back as an exit survey's average is.
  const median = (s: (typeof batches)[number]) => (s.medianSalaryRupees === null ? L.notRecorded : of === "TODAY" && s.placed < SURVEY_MIN_RESPONSES ? L.medianOfFew : s.medianSalaryRupees);
  const document: FilingDocument = {
    title: FILING_TITLE.AICTE_DISCLOSURE,
    subtitle: `${p.name} · ${yearLabel(year)}`,
    school: p.name,
    footer: `${p.name} · ${L.generatedFrom}`,
    sections: ([
      { heading: L.institution, rows: profileRows(p) },
      ...(letters?.found ? [{ heading: "", letters }] : []),
      ofThese({ heading: L.programmes, table: { head: [L.programmeCode, L.programmeName, L.level, L.duration, L.intake, L.enrolled], rows: programmes.map((x) => [x.code, x.name, levelOnPaper(x.level), lengthOnPaper(x), x.intake, x.enrolled]), wide: 1 } }),
      ofThese({ heading: L.faculty, table: { head: [L.facultyName, L.designation, L.qualification, L.experience, L.appointment], rows: faculty.map((f) => [f.name, f.designation, f.qualification || L.notRecorded, f.experience, f.appointment || L.notRecorded]), wide: 0 }, ...(unplaced ? { paragraphs: [`${L.teachersNoDepartment}: ${unplaced}`] } : {}) }),
      { heading: L.results, table: { head: [L.year, L.appeared, L.passed, L.passPct], rows: results.map((r) => r.appeared ? [yearLabel(r.y), r.appeared, r.passed, round2((r.passed / r.appeared) * 100)] : [yearLabel(r.y), L.notRecorded, L.notRecorded, L.notRecorded]) }, ...(held.length ? { paragraphs: held } : {}) },
      { heading: L.placement, table: { head: [L.batch, L.outgoing, L.placed, L.higher, L.median], rows: batches.map((s) => [batchName(s), s.finalYear, s.placed, s.higherStudies, median(s)]) }, ...(beside.length ? { paragraphs: beside } : {}) },
      { heading: L.committees, table: { head: [L.committee, L.members], rows: committees.map((c) => [c.name, membersLine(c)]), wide: 1 }, ...(of === "TODAY" ? { committees } : {}) },
      finance,
      { heading: L.whoIsCounted, rows: [...scopeLine, ...(of === "YEAR" ? countedLines([[L.countedStudentsYear, yearLabel(year)], [L.countedTeachersYear, yearLabel(year)]], { ...notes, teachersNoJoiningDay: undated(faculty.map((f) => f.person)) }) : [[L.countedStudentsDay, dayWords(today)], [L.countedTeachersDay, dayWords(today)]] satisfies [string, string][])] },
      // The open page says of the committees itself that none is on record.
    ] satisfies FilingSection[] as FilingSection[]).map((s) => (s.committees ? s : saysWhenEmpty(s))),
    ...(finance.table ? { finance: true as const } : {}),
  };
  const figures = { programmes: programmes.length, intake: programmes.reduce((a, x) => a + x.intake, 0), faculty: faculty.length, committees: committees.length, ...resultFigures({ appeared: results.reduce((a, r) => a + r.appeared, 0), passed: results.reduce((a, r) => a + r.passed, 0) }) };
  return { document, figures };
}

/* -------------------------------------------------------------------------- */
/* The desk's doors                                                            */
/* -------------------------------------------------------------------------- */

const FILING_SELECT = { id: true, kind: true, year: true, format: true, generatedAt: true, hash: true, status: true, checked: true, principalNote: true, signedOffAt: true, figuresJson: true, departmentId: true, filedOn: true, approvedOn: true, fileId: true, nbaReportId: true, cycle: { select: { framework: true } } } as const;
type FilingRow = { id: string; kind: string; year: number; format: string; generatedAt: Date; hash: string; status: string; checked: boolean; principalNote: string; signedOffAt: Date | null; figuresJson: string; departmentId: string | null; filedOn: string | null; approvedOn: string | null; fileId: string | null; nbaReportId: string | null };
/** `nba`: what is told of a paper of the engineering report in the Board's present formats; a former one, a department's, has none of it. */
const filingView = (f: FilingRow, nba: NbaTold | undefined) => ({ id: f.id, kind: f.kind as CollegeFilingKind, year: f.year, format: f.format as "PDF" | "CSV", generatedAt: f.generatedAt.toISOString(), hash: f.hash, status: f.status as never, checked: f.checked, principalNote: f.principalNote, signedOffAt: f.signedOffAt?.toISOString() ?? null, figures: JSON.parse(f.figuresJson) as Record<string, number>, departmentId: f.departmentId, filedOn: f.filedOn, approvedOn: f.approvedOn, receiptFileId: f.fileId, ...nba });
type NbaTold = { programmeId: string | null; reportFormat: string; itemLabels?: Record<string, string>; missing?: MissingLine[] };

/** The programme, the format, the label of each item and what was missing, by paper: from what the paper keeps, in the reader's language. */
async function nbaTold(desk: Desk, rows: readonly FilingRow[]): Promise<Map<string, NbaTold>> {
  const papers = rows.filter((f) => f.nbaReportId);
  if (!papers.length) return new Map();
  const [{ readSnapshot }, { composeNba }, { paperWords }, { readNbaReport }] = await Promise.all([import("./council-filings"), import("./nba-report"), import("./nba-paper"), import("./nba-facts")]);
  const [t, locale, kept] = await Promise.all([getT(), getLocale(), db.collegeFiling.findMany({ where: { schoolId: desk.schoolId, id: { in: papers.map((f) => f.id) } }, select: { id: true, snapshotJson: true } })]);
  const told = await Promise.all(
    papers.map(async (f): Promise<[string, NbaTold][]> => {
      const reading = readSnapshot(kept.find((k) => k.id === f.id)?.snapshotJson)?.nba?.reading;
      if (reading) {
        const { items, missing } = composeNba({ ...paperWords(reading), t, locale, role: desk.role }, reading);
        return [[f.id, { programmeId: reading.programme!.id, reportFormat: reading.format!, itemLabels: Object.fromEntries(items.map((i) => [i.code, i.label])), missing }]];
      }
      const row = await readNbaReport({ schoolId: desk.schoolId, departmentIds: null }, { id: f.nbaReportId! });
      return row ? [[f.id, { programmeId: row.programmeId, reportFormat: row.format }]] : [];
    }),
  );
  return new Map(told.flat());
}

/**
 * A paper's figures by their names: a metric's short name after its number, the words of any other. The yearly report
 * numbers the green items of 7.1 as the autonomous list of 2023 does (NAAC-35), whatever list the college is on; a report
 * made while it still had the older list's numbers has no 7.1.6 and keeps the names of its own list, and one made on
 * NAAC's form (24 December 2026) names its figures by the form's own questions, in English as NAAC has them.
 */
function figureNames(t: Translate, f: { kind: CollegeFilingKind; figures: Record<string, number> }, list: NaacListCode): Record<string, string> {
  const green: NaacListCode = f.kind === "AQAR" && "7.1.6" in f.figures ? "AUTONOMOUS_2023" : list;
  return Object.fromEntries(
    Object.keys(f.figures).flatMap((key) => {
      const words = `councilFilings.figure.${key}` as TranslationKey;
      const of = key.startsWith("7.1.") ? green : list;
      const asked = f.kind === "AQAR" ? questionOfFigure(f.figures, key) : undefined;
      if (asked) return [[key, `${key} ${asked}`]];
      const name = metricName(t, of, key) ? metricNamed(t, of, key) : t(words);
      return name === words ? [] : [[key, name]];
    }),
  );
}

export async function listFilings(ctx: ActiveContext) {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN", "PRINCIPAL"]);
  const rows = await db.collegeFiling.findMany({ where: { schoolId: desk.schoolId }, orderBy: { generatedAt: "desc" }, take: 200, select: FILING_SELECT });
  const nba = await nbaTold(desk, rows);
  const views = rows.map((f) => filingView(f, nba.get(f.id)));
  const [t, locale, differ] = await Promise.all([getT(), getLocale(), recordsThatDiffer(desk.schoolId)]);
  const subjects = await subjectsOfFilings(desk.schoolId, views, t);
  const kind = (await db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { kind: true } })).kind;
  return { items: views.map((f, i) => ({ ...f, figures: shownFigures(f.figures), figureNames: figureNames(t, f, listOfPaper(f.kind, kind, rows[i]!.cycle)), ...(subjects.get(f.id) ? { subject: subjects.get(f.id) } : {}) })), canGenerate: desk.role === "IQAC" || desk.role === "ADMIN", canSignOff: desk.role === "PRINCIPAL", recordsDiffer: recordsDifferLines(t, locale, differ, true) };
}

type FilingAsked = { kind: CollegeFilingKind; year: number; cycleId: string | null; departmentId?: string | null; programmeId?: string | null; again?: boolean };

export async function generateFiling(ctx: ActiveContext, input: FilingAsked) {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN"]);
  await generateFilingAs(desk, input);
  return listFilings(ctx);
}

/**
 * Generate one filing. The college's streams must bring the kind (5 Oct 2026:
 * a law college is answered 404 for the AICTE disclosure). An NBA SAR is one
 * per year and engineering programme (`programmeId`: the Board's present
 * formats) or, in the former format, per department: a draft or a returned
 * one is rebuilt in place (its id kept), and one with the principal, signed
 * off or filed is not made again (409).
 */
export async function generateFilingAs(desk: Desk, input: FilingAsked): Promise<string> {
  const { assertFilingApplies, formerClosed, lockReturn, nbaDepartments, refuseNbaDepartment } = await import("./council-filings");
  await assertFilingApplies(desk.schoolId, input.kind, input.year);
  if (input.cycleId && !(await db.accreditationCycle.findFirst({ where: { id: input.cycleId, schoolId: desk.schoolId }, select: { id: true } }))) throw new AccessError("iqac.refuseNoCycle", "NOT_FOUND");
  const programmeId = input.kind === "NBA_SAR" ? (input.programmeId ?? null) : null;
  const departmentId = programmeId ? await departmentOfReport(desk, programmeId, input.year) : input.kind === "NBA_SAR" ? (input.departmentId ?? null) : null;
  if (!programmeId && formerClosed(input.kind)) throw new RuleRefusal("councilFilings.refuseFormer", 409);
  // While the present formats are open the form asks for a course, so that is the box to name.
  if (input.kind === "NBA_SAR" && !programmeId && !departmentId && (await (await import("./nba-report")).nbaFormatsFor(desk.schoolId)).length) throw new RuleRefusal("councilFilings.refuseCourse", 422, undefined, "programmeId");
  if (input.kind === "NBA_SAR" && !programmeId && (!departmentId || !(await nbaDepartments(desk.schoolId)).some((d) => d.id === departmentId))) return refuseNbaDepartment(desk.schoolId, departmentId);
  // A year already filed is not made again by accident (A3-journeys-35): a second draft beside the filed one only when asked.
  if (!departmentId && !input.again && (await db.collegeFiling.findFirst({ where: { schoolId: desk.schoolId, kind: input.kind, year: input.year, status: "FILED" }, select: { id: true } }))) throw new RuleRefusal("iqac.refuseFiledAgain", 409, { year: yearLabel(input.year) }, "again");
  // Generated from the rows as they stand, with the no-history values it read frozen beside the body (R-21).
  // The paper's hour is read before it is built, so an answer saved meanwhile is later than the paper (EXTRA-Q02); and
  // once no save of its answers is under way, which would carry an earlier hour than the paper and not be in it.
  const own: ReturnOfYear = { schoolId: desk.schoolId, kind: input.kind, year: input.year, departmentId, ...(programmeId ? { programmeId } : {}) };
  const generatedAt = await hourAfterSaves(own);
  const built = await buildFiling(desk.schoolId, input.kind, input.year, input.cycleId, departmentId, { snapshot: "live", programmeId });
  const nbaReportId = built.nbaReportId ?? null;
  // A NAAC paper keeps the cycle it was made on, which need not be the one named: it is built again on that one, and holds that one's dates.
  const data = { generatedAt, cycleId: built.cycleId ?? input.cycleId, format: built.format, body: built.body, hash: iqacHash(built.body), figuresJson: JSON.stringify(built.figures), snapshotJson: built.snapshot ?? "{}", generatedByUserId: desk.userId };
  // ONE SAR PER DEPARTMENT AND YEAR, CHECKED WITH THE WRITE (TA-307): the find and the rebuild or insert under a lock of
  // that return's year, and the rebuild only while the SAR is still a draft or returned, so two generations at once
  // leave one row and a generation never rebuilds a SAR the principal signed in between.
  const row = departmentId
    ? await db.$tenantTransaction(async (raw) => {
        const tx = raw as typeof db;
        await lockReturn(tx, own);
        // By the report for a paper of the present formats, so that two programmes of one department never share one; never one of the other format.
        const sar = await tx.collegeFiling.findFirst({ where: { schoolId: desk.schoolId, kind: "NBA_SAR", year: input.year, nbaReportId, ...(nbaReportId ? {} : { departmentId }) }, orderBy: { generatedAt: "desc" }, select: { id: true, status: true } });
        if (!sar) return tx.collegeFiling.create({ data: { schoolId: desk.schoolId, kind: input.kind, year: input.year, departmentId, nbaReportId, ...data }, select: { id: true } });
        const rebuilt = await tx.collegeFiling.updateMany({ where: { id: sar.id, status: { in: ["DRAFT", "RETURNED"] } }, data: { ...data, status: "DRAFT" } });
        if (rebuilt.count !== 1) throw new RuleRefusal(nbaReportId ? "nbaReport.refuseTaken" : "councilFilings.refuseSarTaken", 409);
        return { id: sar.id };
      })
    : await db.collegeFiling.create({ data: { schoolId: desk.schoolId, kind: input.kind, year: input.year, departmentId, ...data }, select: { id: true } });
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.filing.generate", targetType: "CollegeFiling", targetId: row.id, meta: { kind: input.kind, year: input.year, ...(departmentId ? { departmentId } : {}), ...(programmeId ? { programmeId } : {}) } });
  return row.id;
}

/** The department a programme's paper is filed under, once the programme has a report that may be made (404, 409 or 422 otherwise, as the report's own page says). */
async function departmentOfReport(desk: Desk, programmeId: string, year: number): Promise<string> {
  const { nbaReportMayBeMade } = await import("./nba-report");
  return (await nbaReportMayBeMade(desk, programmeId, year)).departmentId;
}

/** The hour once every save of the return's answers, and of the college's part a programme's report prints, that was under way has ended. */
async function hourAfterSaves(own: ReturnOfYear): Promise<Date> {
  const { lockReturn } = await import("./council-filings");
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await lockReturn(tx, own);
    if (own.programmeId) await lockReturn(tx, { ...own, programmeId: NBA_COLLEGE_SCOPE });
    return new Date();
  });
}

/** The return a paper belongs to, for its lock and its answers' hour: a department's, or a programme's where it was made from a report in the present formats. */
async function returnOf(schoolId: string, f: { kind: string; year: number; departmentId: string | null; nbaReportId: string | null }): Promise<ReturnOfYear> {
  const { readNbaReport } = await import("./nba-facts");
  const report = f.nbaReportId ? await readNbaReport({ schoolId, departmentIds: null }, { id: f.nbaReportId }) : null;
  return { schoolId, kind: f.kind as CollegeFilingKind, year: f.year, departmentId: f.departmentId, ...(report ? { programmeId: report.scopeKey } : {}) };
}

/**
 * The file: CSV text as stored, or the PDF drawn from the stored JSON. A head of department opens one kind alone: the
 * paper of a programme of a department they head. Every other file is to them as one that does not exist.
 */
export async function filingFile(ctx: ActiveContext, filingId: string): Promise<{ filename: string; mime: string; bytes: Buffer }> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN", "PRINCIPAL", "HOD"]);
  const f = await db.collegeFiling.findFirst({ where: { id: filingId, schoolId: desk.schoolId }, select: { kind: true, year: true, format: true, body: true, nbaReportId: true } });
  if (!f || (desk.role === "HOD" && !(await ofOwnProgramme(desk, f.nbaReportId)))) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  // Two programmes of one department have a paper each: the file's name tells them apart.
  const code = f.nbaReportId ? (await db.programme.findFirst({ where: { schoolId: desk.schoolId, nbaReports: { some: { id: f.nbaReportId } } }, select: { code: true } }))?.code.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : "";
  const name = [f.kind.toLowerCase(), code, yearLabel(f.year)].filter(Boolean).join("-");
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.filing.download", targetType: "CollegeFiling", targetId: filingId, meta: { kind: f.kind } });
  if (f.format === "CSV") return { filename: `${name}.csv`, mime: "text/csv; charset=utf-8", bytes: Buffer.from(f.body, "utf8") };
  const { renderFilingPdf } = await import("./iqac-pdf");
  return { filename: `${name}.pdf`, mime: "application/pdf", bytes: await renderFilingPdf(JSON.parse(f.body) as FilingDocument) };
}

async function ofOwnProgramme(desk: Desk, nbaReportId: string | null): Promise<boolean> {
  if (!nbaReportId) return false;
  const [{ headsOf }, { readNbaReport }] = await Promise.all([import("./council-filings"), import("./nba-facts")]);
  const report = await readNbaReport({ schoolId: desk.schoolId, departmentIds: await headsOf(desk) }, { id: nbaReportId });
  return Boolean(report?.programmeId);
}

/** The locks under which the dates of a self-study's cycle change, and the activities of its years (activity-record.ts whileOpen): held while it is sent, which closes both. */
async function lockWindow(tx: typeof db, schoolId: string, cycleId: string | null): Promise<void> {
  const { lockReturn } = await import("./council-filings");
  await lockCycles(tx, schoolId);
  const cycle = cycleId ? await tx.accreditationCycle.findFirst({ where: { id: cycleId, schoolId }, select: { windowFrom: true, windowTo: true } }) : null;
  for (const year of cycle ? academicYears(cycle.windowFrom, cycle.windowTo) : []) await lockReturn(tx, { schoolId, kind: "AQAR", year, departmentId: null });
}

/** The IQAC sends a NAAC document or an NBA report to the principal: the head-approval pattern's ask. */
export async function submitFiling(ctx: ActiveContext, filingId: string) {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN"]);
  const f = await db.collegeFiling.findFirst({ where: { id: filingId, schoolId: desk.schoolId }, select: { id: true, kind: true, year: true, departmentId: true, status: true, nbaReportId: true, cycleId: true, body: true, submittedAt: true } });
  if (!f) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (!SIGNED_FILINGS.includes(f.kind as CollegeFilingKind)) throw new RuleRefusal("iqac.refuseNoSignoff", 422);
  if (f.status !== "DRAFT" && f.status !== "RETURNED") return listFilings(ctx);
  const { formerClosed, lockReturn, olderThanAnswers } = await import("./council-filings");
  // A former paper that was returned is replaced by a report in the present format, once that is open to every college.
  if (!f.nbaReportId && formerClosed(f.kind as CollegeFilingKind)) throw new RuleRefusal("councilFilings.refuseFormer", 409);
  // Nobody to sign it off, nothing is sent (A3-journeys-36): it would wait in AWAITING_SIGNOFF for no one.
  const heads = await db.membership.findMany({ where: { schoolId: desk.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null }, select: { userId: true } });
  if (heads.length === 0) throw new RuleRefusal("iqac.refuseNoPrincipal", 409);
  // Sent only while still a draft or returned (TA-307, as QA-34 made the sign-off): a second press landing after the
  // principal signed changes nothing. Under the return's lock, which saving its answers takes too, and never a paper
  // older than its answers (EXTRA-Q02): the principal would sign one mark while the page shows another.
  const own = await returnOf(desk.schoolId, f);
  const sent = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await lockReturn(tx, own);
    if (f.kind === "SSR") await lockWindow(tx, desk.schoolId, f.cycleId);
    const paper = await tx.collegeFiling.findFirst({ where: { id: f.id, schoolId: desk.schoolId, status: { in: ["DRAFT", "RETURNED"] } }, select: { generatedAt: true } });
    if (!paper) return { count: 0 };
    // The college's part is printed in a programme's paper too: what it says now goes to the principal, not what it said.
    if ((await olderThanAnswers(tx, own, paper.generatedAt)) || (own.programmeId && (await olderThanAnswers(tx, { ...own, programmeId: NBA_COLLEGE_SCOPE }, paper.generatedAt)))) throw new RuleRefusal("councilFilings.refuseOlderThanAnswers", 409);
    return tx.collegeFiling.updateMany({ where: { id: f.id, schoolId: desk.schoolId, status: { in: ["DRAFT", "RETURNED"] } }, data: { status: "AWAITING_SIGNOFF", submittedAt: new Date() } });
  });
  if (sent.count !== 1) return listFilings(ctx);
  // From here on nobody corrects an activity that a NAAC paper counts, nor the dates it is made over, so it is held
  // against the records now, and is the desk's again where it is behind them: the principal would sign 600 at a camp
  // that the register, closed by this very sending, gives as 60. An engineering report is measured by its own answers.
  if (f.kind !== "NBA_SAR") {
    let same = false;
    try {
      same = (await buildFiling(desk.schoolId, f.kind as CollegeFilingKind, f.year, f.cycleId)).body === f.body;
    } finally {
      if (!same) await db.collegeFiling.updateMany({ where: { id: f.id, schoolId: desk.schoolId, status: "AWAITING_SIGNOFF" }, data: { status: f.status, submittedAt: f.submittedAt } });
    }
    if (!same) throw new RuleRefusal("iqac.refuseOlderThanRecords", 409);
  }
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.filing.submit", targetType: "CollegeFiling", targetId: f.id, meta: { kind: f.kind } });
  const bodyVars = await paperNamed(desk.schoolId, f);
  for (const h of heads) await notify({ userId: h.userId, schoolId: desk.schoolId, kind: "SYSTEM", titleKey: "iqac.notifySignoffTitle", bodyKey: `iqac.notifySignoffPaper${bodyVars.of ? "Of" : ""}`, bodyVars, url: "/principal/accreditation" });
  return listFilings(ctx);
}

/** A paper's own title for a notice: its kind in the reader's words, the course or the department an engineering report is of, and its year. */
async function paperNamed(schoolId: string, f: { kind: string; year: number; departmentId: string | null; nbaReportId: string | null }): Promise<{ paper: string; year: string; of?: string }> {
  const [report, department] = await Promise.all([
    f.nbaReportId ? db.nbaReport.findFirst({ where: { id: f.nbaReportId, schoolId }, select: { programme: { select: { code: true, name: true } } } }) : null,
    f.departmentId ? db.department.findFirst({ where: { id: f.departmentId, schoolId }, select: { name: true } }) : null,
  ]);
  const of = report?.programme ? `${report.programme.code} ${report.programme.name}` : department?.name;
  return { paper: noticeWord(`iqac.filingKind.${f.kind}` as TranslationKey), year: yearLabel(f.year), ...(of ? { of } : {}) };
}

/** The principal signs off or returns with a note; the decision is the audit row (the decision log reads it). */
export async function signOffFiling(ctx: ActiveContext, filingId: string, input: { decision: "SIGN" | "RETURN"; note: string }) {
  const desk = await iqacActor(ctx, ["PRINCIPAL"]);
  const f = await db.collegeFiling.findFirst({ where: { id: filingId, schoolId: desk.schoolId }, select: { id: true, kind: true, year: true, departmentId: true, status: true, generatedAt: true, generatedByUserId: true, nbaReportId: true } });
  if (!f) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (f.status !== "AWAITING_SIGNOFF") throw new RuleRefusal("iqac.refuseNotAwaiting", 409);
  if (input.decision === "RETURN" && !input.note) throw new RuleRefusal("iqac.refuseReturnNote", 422, undefined, "note");
  // A paper sent before the answers locked with it (EXTRA-Q02) may be behind them: it is returned and made again. The
  // college's part stays open for the next programme's report, so what is written there after the sending holds nothing back.
  const { olderThanAnswers } = await import("./council-filings");
  if (input.decision === "SIGN" && (await olderThanAnswers(db, await returnOf(desk.schoolId, f), f.generatedAt))) throw new RuleRefusal("councilFilings.refuseSignOlder", 409);
  // One decision (QA-34): a SIGN and a RETURN sent at once both read AWAITING_SIGNOFF and both wrote, leaving a RETURNED
  // filing with signedOffAt set, two decisions in the log and the IQAC told both. The decision is now a conditional
  // update that matches only while the filing waits (the row's lock serialises the two); the loser is refused as not
  // waiting, and a return clears any sign-off.
  const decided = await db.collegeFiling.updateMany({ where: { id: f.id, schoolId: desk.schoolId, status: "AWAITING_SIGNOFF" }, data: input.decision === "SIGN" ? { status: "SIGNED_OFF", signedOffAt: new Date(), signedOffByUserId: desk.userId, principalNote: input.note } : { status: "RETURNED", signedOffAt: null, signedOffByUserId: null, principalNote: input.note } });
  if (decided.count !== 1) throw new RuleRefusal("iqac.refuseNotAwaiting", 409);
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: input.decision === "SIGN" ? "iqac.filing.signoff" : "iqac.filing.return", targetType: "CollegeFiling", targetId: f.id, meta: { kind: f.kind } });
  const bodyVars = await paperNamed(desk.schoolId, f);
  if (f.generatedByUserId) await notify({ userId: f.generatedByUserId, schoolId: desk.schoolId, kind: "SYSTEM", titleKey: input.decision === "SIGN" ? "iqac.notifySignedTitle" : "iqac.notifyReturnedTitle", bodyKey: `iqac.${input.note ? "notifySignedPaper" : "notifySignedPlain"}${bodyVars.of ? "Of" : ""}`, bodyVars, url: "/iqac/documents" });
  return listFilings(ctx);
}

/**
 * The desk's mark that the filing went in on the portal: the day it did, the day the council approved it and the portal's
 * receipt. What is left out stays, so a caller that knows no days leaves them "not recorded". submittedAt and signedOffAt
 * are our own principal's and say nothing of the council.
 */
export async function markFiled(ctx: ActiveContext, filingId: string, input: { fileId?: string | null; filedOn?: string | null; approvedOn?: string | null }) {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN"]);
  const today = todayKey(await schoolZone(desk.schoolId));
  const dropped = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.$queryRaw`SELECT id FROM "CollegeFiling" WHERE id = ${filingId} AND "schoolId" = ${desk.schoolId} FOR UPDATE`;
    const f = await tx.collegeFiling.findFirst({ where: { id: filingId, schoolId: desk.schoolId }, select: { id: true, kind: true, status: true, filedOn: true, approvedOn: true, fileId: true } });
    if (!f) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
    if (SIGNED_FILINGS.includes(f.kind as CollegeFilingKind) && f.status !== "SIGNED_OFF" && f.status !== "FILED") throw new RuleRefusal("iqac.refuseNotSigned", 409);
    // The records a signed paper held were opened when it was made again, so it no longer says what the register does.
    if (f.status === "SIGNED_OFF" && (await outOfDate(desk.schoolId, f.id, tx))) throw new RuleRefusal("iqac.refuseNewerCopy", 409);
    const filedOn = input.filedOn === undefined ? f.filedOn : input.filedOn;
    const approvedOn = input.approvedOn === undefined ? f.approvedOn : input.approvedOn;
    if (filedOn && filedOn > today) throw new RuleRefusal("approvalPoints.refuseFuture", 422, undefined, "filedOn");
    if (approvedOn && approvedOn > today) throw new RuleRefusal("approvalPoints.refuseFuture", 422, undefined, "approvedOn");
    if (approvedOn && !filedOn) throw new RuleRefusal("iqac.refuseApprovedNotFiled", 422, undefined, "filedOn");
    if (approvedOn && filedOn && approvedOn < filedOn) throw new RuleRefusal("iqac.refuseApprovedEarly", 422, undefined, "approvedOn");
    const receipt = input.fileId && input.fileId !== f.fileId ? await takeOwnUpload(desk, input.fileId, { purpose: "APPROVAL", title: `${f.kind} ${translator("en", "COLLEGE")("iqac.receiptField")}` }, tx) : f.fileId;
    const fields = [...(filedOn !== f.filedOn ? ["filedOn"] : []), ...(approvedOn !== f.approvedOn ? ["approvedOn"] : []), ...(receipt !== f.fileId ? ["receipt"] : [])];
    if (f.status === "FILED" && fields.length === 0) return null;
    await tx.collegeFiling.update({ where: { id: f.id }, data: { status: "FILED", checked: true, filedOn, approvedOn, fileId: receipt } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.filing.filed", targetType: "CollegeFiling", targetId: f.id, meta: { kind: f.kind, ...(fields.length ? { fields } : {}) } }, tx);
    // A receipt put in place of another goes; one stored before 24 Dec 2026 stays, as it may be cited as evidence.
    if (!f.fileId || receipt === f.fileId) return null;
    return (await tx.iqacFile.deleteMany({ where: { schoolId: desk.schoolId, fileId: f.fileId, purpose: "APPROVAL" } })).count > 0 ? f.fileId : null;
  });
  if (dropped) await deleteStoredFile(dropped).catch(() => {});
  return listFilings(ctx);
}

/** How many points stand open and closed under each of the college's returns, for the pages that lead to them (approval-points.ts keeps the list). */
export async function pointsPerFiling(schoolId: string): Promise<Map<string, PointCount>> {
  const rows = await db.collegeApprovalPoint.groupBy({ by: ["filingId"], where: { schoolId, filingId: { not: null } }, _count: { _all: true, closedOn: true } });
  return new Map(rows.map((r) => [r.filingId!, { open: r._count._all - r._count.closedOn, closed: r._count.closedOn }]));
}
export type PointCount = { open: number; closed: number };

/** The departments these returns are of, by id: an NBA report is one a department, and two of one year read alike without it. */
export async function departmentsOfFilings(schoolId: string, filings: { departmentId: string | null }[]): Promise<Map<string, string>> {
  const ids = [...new Set(filings.flatMap((f) => (f.departmentId ? [f.departmentId] : [])))];
  if (ids.length === 0) return new Map();
  return new Map((await db.department.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, name: true } })).map((d) => [d.id, d.name]));
}

/**
 * What each engineering report among these is of, by its own id: a programme's in the Board's present formats, a
 * department's in the former one, which is named so once a present format is open to the college. No other return is in it.
 */
export async function subjectsOfFilings(schoolId: string, filings: { id: string; kind: string; departmentId: string | null; programmeId?: string | null }[], t: Translate): Promise<Map<string, string>> {
  const reports = filings.filter((f) => f.kind === "NBA_SAR");
  if (!reports.length) return new Map();
  const [{ nbaFormatsFor }, departments, programmes] = await Promise.all([import("./nba-report"), departmentsOfFilings(schoolId, reports), db.programme.findMany({ where: { schoolId, id: { in: reports.flatMap((f) => (f.programmeId ? [f.programmeId] : [])) } }, select: { id: true, code: true, name: true } })]);
  const former = (await nbaFormatsFor(schoolId)).length ? [t("nbaReport.former")] : [];
  return new Map(
    reports.map((f) => {
      const programme = programmes.find((p) => p.id === f.programmeId);
      return [f.id, programme ? `${programme.code} ${programme.name}` : [f.departmentId ? departments.get(f.departmentId) : undefined, ...(f.programmeId ? [] : former)].filter(Boolean).join(" · ")];
    }),
  );
}

/* -------------------------------------------------------------------------- */
/* The public disclosure                                                       */
/* -------------------------------------------------------------------------- */

/** Whether the AICTE disclosure is this college's, by its streams or by one course under AICTE (filingsOf): a page that draws the disclosure's card asks first. */
export async function disclosureApplies(schoolId: string): Promise<boolean> {
  const { filingsOf } = await import("./council-filings");
  return (await filingsOf(schoolId)).includes("AICTE_DISCLOSURE");
}

export async function disclosureState(ctx: ActiveContext) {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN", "PRINCIPAL"]);
  if (!(await disclosureApplies(desk.schoolId))) throw new AccessError("councilFilings.refuseNotApplicable", "NOT_FOUND");
  const [row, school] = await Promise.all([db.disclosurePage.findUnique({ where: { schoolId: desk.schoolId }, select: { publishedAt: true, snapshotJson: true } }), db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { slug: true } })]);
  const live = row?.publishedAt ? (JSON.parse(row.snapshotJson) as Partial<FilingDocument>) : null;
  return { publishedAt: row?.publishedAt?.toISOString() ?? null, slug: school.slug, url: `/public/disclosure/${school.slug}`, finance: live?.finance === true, goesOut: await goesOut(desk.schoolId, live) };
}

/** The session a publishing on a day is of. */
const disclosedYear = (now: Date) => (now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1);

/** What a publishing now would list of letters and committees, for the college to read first, and whether the page now up lists something else: a letter, a committee, or a programme closed or renamed since. */
async function goesOut(schoolId: string, live: Partial<FilingDocument> | null): Promise<DisclosureGoesOut> {
  const year = disclosedYear(new Date());
  const [letters, committees, scope] = await Promise.all([lettersToShow(schoolId), committeesToShow(schoolId), disclosureScope(schoolId, year, true)]);
  const open = await db.programme.findMany({ where: { schoolId, archivedAt: null, ...(scope.only ? { id: { in: scope.only.programmeIds } } : {}), ...ranIn(year) }, orderBy: { code: "asc" }, select: { code: true, name: true } });
  const up = {
    letters: live?.sections?.find((s) => s.letters)?.letters ?? { list: [], found: 0 },
    committees: live?.sections?.find((s) => s.committees)?.committees ?? null,
    programmes: live?.sections?.find((s) => s.heading === L.programmes)?.table?.rows.map((r) => [r[0], r[1]]) ?? [],
  };
  return { letters: letters.list, lettersFound: letters.found, committees, behind: live !== null && JSON.stringify(up) !== JSON.stringify({ letters, committees, programmes: open.map((p) => [p.code, p.name]) }) };
}

/** A page still published at a college whose streams no longer bring the disclosure (TA-265): the desk's card offers its take-down. */
export async function leftoverDisclosure(ctx: ActiveContext): Promise<{ publishedAt: string; slug: string; url: string } | null> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN", "PRINCIPAL"]);
  const row = await db.disclosurePage.findUnique({ where: { schoolId: desk.schoolId }, select: { publishedAt: true, schoolSlug: true } });
  return row?.publishedAt ? { publishedAt: row.publishedAt.toISOString(), slug: row.schoolSlug, url: `/public/disclosure/${row.schoolSlug}` } : null;
}

/**
 * Publish (a fresh snapshot from the rows) or take the page down. The office's and the IQAC's. `finance` prints the yearly
 * ledger totals, and is asked again at every publishing: it is kept in the snapshot alone, never carried to the next one.
 */
export async function setDisclosure(ctx: ActiveContext, publish: boolean, { finance = false, now = new Date() }: { finance?: boolean; now?: Date } = {}) {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN"]);
  // The streams gate publishing only (TA-265): a page published before the streams stopped bringing the disclosure
  // can still be taken down, as publishedDisclosure's own comment promises.
  const applies = await disclosureApplies(desk.schoolId);
  if (publish && !applies) throw new AccessError("councilFilings.refuseNotApplicable", "NOT_FOUND");
  const school = await db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { slug: true } });
  if (publish) {
    const { document } = await disclosureDocument(desk.schoolId, disclosedYear(now), now, "TODAY", { finance });
    const snapshotJson = JSON.stringify(document);
    await db.disclosurePage.upsert({ where: { schoolId: desk.schoolId }, create: { schoolId: desk.schoolId, schoolSlug: school.slug, publishedAt: now, snapshotJson, hash: iqacHash(snapshotJson) }, update: { schoolSlug: school.slug, publishedAt: now, snapshotJson, hash: iqacHash(snapshotJson) } });
  } else {
    await db.disclosurePage.updateMany({ where: { schoolId: desk.schoolId }, data: { publishedAt: null } });
  }
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: publish ? "iqac.disclosure.publish" : "iqac.disclosure.unpublish", targetType: "School", targetId: desk.schoolId, meta: publish && finance ? { finance: true } : {} });
  if (!applies) return { publishedAt: null, slug: school.slug, url: `/public/disclosure/${school.slug}`, finance: false };
  return disclosureState(ctx);
}

/** For the signed-out page: the published snapshot by the college's slug, or null. Reads one row the policy opens to anyone. */
export async function publishedDisclosure(slug: string): Promise<FilingDocument | null> {
  // The gate by stream is on publishing (setDisclosure); a signed-out reader cannot read the college's row to
  // ask again, so a page published before a change of streams stands until the desk takes it down (5 Oct 2026).
  const row = await db.disclosurePage.findFirst({ where: { schoolSlug: slug, publishedAt: { not: null } }, select: { snapshotJson: true } });
  return row ? (JSON.parse(row.snapshotJson) as FilingDocument) : null;
}

/** The papers a visitor may open of the page that is live: of each letter it names, while the register has that letter as granted and with the paper the college saw when it published. */
async function openPapers(slug: string): Promise<{ schoolId: string; papers: Map<string, string> } | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  const row = await db.disclosurePage.findFirst({ where: { schoolSlug: slug, publishedAt: { not: null } }, select: { schoolId: true, snapshotJson: true } });
  const named = ((row && (JSON.parse(row.snapshotJson) as Partial<FilingDocument>).sections) ?? []).flatMap((s) => s.letters?.list ?? []).filter((l) => l.fileId);
  if (!row || named.length === 0) return null;
  // The visitor has no session: the register is read as the page's own college, whoever asks.
  const held = await forSchool(row.schoolId, () => db.collegeApproval.findMany({ where: { schoolId: row.schoolId, id: { in: named.map((l) => l.id) }, ...PUBLIC_LETTERS }, select: { id: true, fileId: true } }));
  return { schoolId: row.schoolId, papers: new Map(held.flatMap((l) => (l.fileId && named.some((x) => x.id === l.id && x.fileId === l.fileId) ? [[l.id, l.fileId]] : []))) };
}

/** The letters of the live page whose papers open, so that the page offers no link that would find nothing. */
export async function lettersThatOpen(slug: string): Promise<Set<string>> {
  return new Set((await openPapers(slug))?.papers.keys());
}

/** The letters of the live page that the college has withdrawn since it was published: the page stays as published, and their lines say so. */
export async function lettersWithdrawn(slug: string): Promise<Set<string>> {
  const row = await db.disclosurePage.findFirst({ where: { schoolSlug: slug, publishedAt: { not: null } }, select: { schoolId: true, snapshotJson: true } });
  const named = ((row && (JSON.parse(row.snapshotJson) as Partial<FilingDocument>).sections) ?? []).flatMap((s) => (s.letters?.list ?? []).map((l) => l.id));
  if (!row || named.length === 0) return new Set();
  // The visitor has no session: the register is read as the page's own college, whoever asks.
  const gone = await forSchool(row.schoolId, () => db.collegeApproval.findMany({ where: { schoolId: row.schoolId, id: { in: named }, state: "WITHDRAWN" }, select: { id: true } }));
  return new Set(gone.map((l) => l.id));
}

/** The stored file of one letter of the live page, or null: a letter withdrawn or not on the page, a page taken down, and every file that is not a paper of the register. */
export async function publicLetterFile(slug: string, letterId: string): Promise<string | null> {
  const open = await openPapers(slug);
  const fileId = open?.papers.get(letterId);
  if (!open || !fileId) return null;
  return forSchool(open.schoolId, async () => {
    if ((await caseFileFor(fileId, null)) !== "NOT_A_CASE_FILE") return null;
    return (await db.iqacFile.count({ where: { schoolId: open.schoolId, fileId, purpose: APPROVAL_FILE_PURPOSE } })) === 1 ? fileId : null;
  });
}
