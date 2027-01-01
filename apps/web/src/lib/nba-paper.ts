import "server-only";
import { FILING_TEXT as L, LAB_ROOM_KINDS, NBA_PAPER_TEXT as W, NBA_PAPER_TITLE, nbaItem, nbaReportOpen, QUALITY_REVIEW_KIND, type NbaFigure } from "@edulink/contracts";
import { sessionWords } from "./approval-seats";
import { attainmentLines, creditHeadSections } from "./council-filings";
import { headTablesTaught, type HeadTable } from "./academics-credits";
import { formatDateKey } from "./dates";
import { db } from "./db";
import { citedTitle, onEntry, teachersOn } from "./research-items";
import { translator, type TranslationKey } from "./i18n/dictionary";
import { profileRows, schoolProfile, type FilingDocument, type FilingSection } from "./iqac-filings";
import { itemOfTyped, type NbaFacts } from "./nba-facts";
import { composeNba, nbaReadingFor, type NbaReading } from "./nba-report";
import { figureWords, formatWords, leftOutReason, yearOfFigureWords, type NbaWords } from "./nba-report-words";
import type { NbaFigureCode } from "./nba-rules";
import { yearSpan } from "./on-the-rolls";

/**
 * THE PRINTED ENGINEERING REPORT, in the Board's present formats: one paper a programme and year, in English as the Board
 * asks for it.
 *
 * WHAT A PAPER KEEPS (NbaKept, in CollegeFiling.snapshotJson) is all it was made from, and `nbaPaperOf` makes the paper
 * from that alone: so the page of a sent report shows what was sent, and the audit can make the same paper again and
 * compare it whole. Nothing here reads the records but `keepNba`.
 *
 * An open item is printed "Open", never 0. A figure the college typed is printed as typed by the college, wherever it stands.
 */

type AttainmentLine = Awaited<ReturnType<typeof attainmentLines>>[number];
export type NbaKept = {
  reading: NbaReading;
  college: { name: string; rows: [string, string][] };
  attainment: AttainmentLine[];
  /** What the platform holds beside the criteria the college judges itself. */
  register: { kind: string; title: string; year: number; indexing: string; by: string | null }[];
  activities: { kind: string; title: string; at: string; participants: number }[];
  labs: { name: string; capacity: number }[];
  /** The credits by head of each scheme taught in the year; absent from a paper made before they were kept. */
  creditHeads?: HeadTable[];
};

/** How many years before the report's own the register and the activities are printed for: the Board's tables look back three. */
const YEARS_BACK = 3;

/** Everything a paper is made from, read now. The caller has let its maker in. */
export async function keepNba(schoolId: string, programmeId: string, year: number): Promise<{ kept: NbaKept; reportId: string }> {
  const { reading, reportId } = await nbaReadingFor(schoolId, programmeId, year);
  const { from, to } = yearSpan(year);
  const { departmentId } = reading.programme!;
  // The department's teachers today, its head, and whoever taught in it in a year the report counts: an entry that names one of them is the department's too, as on its head's list.
  const [linked, headed] = await Promise.all([db.departmentFaculty.findMany({ where: { schoolId, departmentId }, select: { membershipId: true } }), db.department.findFirst({ where: { id: departmentId, schoolId }, select: { hodMembershipId: true } })]);
  const taught = (reading.facts?.teachers ?? []).flatMap((y) => [...y.counted, ...y.leftOut].filter((p) => p.departmentId === departmentId));
  const staff = [...new Set([...linked, ...taught].map((p) => p.membershipId).concat(headed?.hodMembershipId ?? []))];
  const [profile, offerings, register, activities] = await Promise.all([
    schoolProfile(schoolId),
    db.courseOffering.findMany({
      where: { schoolId, course: { scheme: { programmeId } }, term: { startsOn: { gte: from, lte: to } } },
      orderBy: [{ course: { semester: "asc" } }, { course: { code: "asc" } }, { id: "asc" }],
      select: { id: true, roomId: true, slots: { select: { roomId: true } }, course: { select: { code: true, name: true } } },
    }),
    db.researchItem.findMany({
      where: { schoolId, retractedOn: null, year: { gte: year - YEARS_BACK, lte: year }, OR: [{ departmentId }, ...onEntry(staff)] },
      orderBy: [{ year: "desc" }, { kind: "asc" }, { title: "asc" }, { id: "asc" }],
      select: { kind: true, title: true, year: true, indexing: true, detailJson: true, facultyMembershipId: true, facultyIdsJson: true },
    }),
    db.activity.findMany({ where: { schoolId, departmentId, kind: { not: QUALITY_REVIEW_KIND }, at: { gte: yearSpan(year - YEARS_BACK).from, lte: to } }, orderBy: [{ at: "desc" }, { title: "asc" }, { id: "asc" }], select: { kind: true, title: true, at: true, participants: true } }),
  ]);
  const rooms = [...new Set(offerings.flatMap((o) => [o.roomId, ...o.slots.map((s) => s.roomId)]).filter((r): r is string => r !== null))];
  const [attainment, creditHeads, labs] = await Promise.all([attainmentLines(offerings), headTablesTaught(schoolId, [programmeId], { from, to }), db.room.findMany({ where: { schoolId, id: { in: rooms }, kind: { in: LAB_ROOM_KINDS } }, orderBy: { name: "asc" }, select: { name: true, capacity: true } })]);
  const names = new Map((await db.membership.findMany({ where: { schoolId, id: { in: [...new Set(register.flatMap(teachersOn))] } }, select: { id: true, user: { select: { name: true } } } })).map((m) => [m.id, m.user.name]));
  return {
    kept: { reading, college: { name: profile.name, rows: profileRows(profile) }, attainment, register: register.map((r) => ({ kind: r.kind, title: citedTitle(r.title, r.detailJson), year: r.year, indexing: r.indexing, by: teachersOn(r).flatMap((id) => names.get(id) ?? []).join(", ") || null })), activities, labs, creditHeads },
    reportId,
  };
}

const t = translator("en");
const said = (list: "iqac.designation" | "iqac.qualification" | "iqac.researchKind" | "iqac.indexing" | "iqac.activityKind", code: string | null): string => (code ? t(`${list}.${code}` as TranslationKey) : L.notRecorded);
const day = (d: string | null) => (d ? formatDateKey(d, { day: "numeric", month: "short", year: "numeric" }, "en") : L.notRecorded);
const number = (n: number) => String(Math.round((n + 1e-9) * 100) / 100);

/** The words of one reading, for the paper: English, and no link. */
export const paperWords = (r: NbaReading): NbaWords => ({ t, locale: "en", today: r.today, role: null, courseName: (id) => r.courseNames[id] ?? "" });

/** THE PAPER, from what it keeps and nothing else. */
export function nbaPaperOf(kept: NbaKept): { document: FilingDocument; figures: Record<string, number> } {
  const { reading: r, college } = kept;
  const w = paperWords(r);
  const c = composeNba(w, r);
  const programme = r.programme!;
  const format = r.format!;
  const { totals } = c;
  const institution: FilingSection = {
    heading: L.institution,
    rows: [...college.rows, [L.year, sessionWords(r.year)], [W.programme, `${programme.code} ${programme.name}`], [W.department, programme.departmentName], [L.framework, formatWords(w, format)], [W.madeOn, day(r.today)]],
    ...(nbaReportOpen(format) ? {} : { paragraphs: [W.notCompared] }),
  };
  const sections: FilingSection[] = [
    institution,
    { heading: W.totals, rows: [[W.worked, number(totals.worked)], [W.typed, number(totals.typed)], [W.judged, number(totals.judged)], [W.all.replace("{max}", String(totals.max)), number(totals.all)], [W.openItems, String(totals.openItems)], [W.openMarks, number(totals.openMarks)]] },
    { heading: W.byCriterion, table: { head: [L.criterion, "", L.maxMarks, W.label.WORKED!, W.label.TYPED!, W.label.JUDGED!, W.openItems], rows: c.criteria.map((x) => [x.code, x.text, x.marks, x.worked, x.typed, x.judged, x.openItems]), wide: 1 } },
    { heading: W.byItem, table: { head: [W.item, "", L.maxMarks, W.mark, W.how], rows: c.items.map((i) => [i.code, i.text, i.marks, i.score ?? W.open, W.label[i.label] ?? i.label]), wide: 1 } },
    workings(c.items),
    ...c.criteria.map((x): FilingSection => ({ heading: `${L.criterion} ${x.code}, ${x.text}: ${W.answers}`, paragraphs: c.items.filter((i) => i.criterion === x.code && (i.markedBy === "JUDGED" || i.words)).map((i) => `${i.code} ${i.text}: ${i.words || W.notWritten}`) })).filter((s) => s.paragraphs!.length > 0),
    ...studentSections(w, r),
    ...typedSection(w, r),
    ...(r.facts?.teachers ?? []).flatMap((y) => teacherSections(w, y)),
    { heading: L.attainment, paragraphs: [L.attainmentNote], table: { head: [L.course, L.programmeName, L.coCount, L.coLevel, L.madeOf, L.poLevels], rows: kept.attainment.map((a) => [a.code, a.name, a.cos, a.coLevel ?? L.notRecorded, a.madeOf, a.pos || L.notRecorded]), wide: 5 } },
    ...creditHeadSections(kept.creditHeads ?? []),
    { heading: W.register, paragraphs: [W.registerNote], table: { head: [L.year, W.title, W.kind, W.indexedIn, W.who], rows: kept.register.map((x) => [x.year, x.title, said("iqac.researchKind", x.kind), said("iqac.indexing", x.indexing), x.by ?? ""]), wide: 1 } },
    { heading: W.activities, table: { head: [W.day, W.title, W.kind, W.participants], rows: kept.activities.map((x) => [day(x.at), x.title, said("iqac.activityKind", x.kind), x.participants]), wide: 1 } },
    { heading: W.labs, table: { head: [L.lab, W.seatsInRoom], rows: kept.labs.map((x) => [x.name, x.capacity]), wide: 0 } },
    { heading: W.missing, paragraphs: c.missing.map((m) => m.text) },
    { heading: W.said, paragraphs: [...c.said.map((m) => m.text), W.pan] },
    { heading: L.note, paragraphs: [W.notAScore] },
  ];
  return {
    document: { title: NBA_PAPER_TITLE[format], subtitle: `${college.name} · ${programme.code} ${programme.name} · ${sessionWords(r.year)}`, school: college.name, footer: `${college.name} · ${L.generatedFrom}`, sections: sections.filter((s) => !(s.table && s.table.rows.length === 0 && !s.rows) && !(s.paragraphs?.length === 0 && !s.rows && !s.table)) },
    figures: { totalMarks: totals.all, workedMarks: totals.worked, typedMarks: totals.typed, judgedMarks: totals.judged, openItems: totals.openItems, openMarks: totals.openMarks },
  };
}

/** How each mark is worked out: a line with the item's name and mark, which heads the lines after it. */
function workings(items: ReturnType<typeof composeNba>["items"]): FilingSection {
  const paragraphs: string[] = [];
  const leads: number[] = [];
  for (const i of items.filter((x) => x.markedBy !== "JUDGED")) {
    leads.push(paragraphs.length);
    paragraphs.push(`${i.code} ${i.text}: ${i.score === null ? W.open : `${number(i.score)} / ${i.marks}`}`, ...i.working.map((x) => x.words).filter(Boolean), ...i.open, ...i.notes);
  }
  return { heading: W.workings, paragraphs, leads };
}

const BATCH_FIGURES: readonly NbaFigureCode[] = ["FIRST_YEAR_ENTRANTS", "SUPERNUMERARY_ENTRANTS", "MOVED_OUT", "LATERAL_ENTRANTS", "MULTIPLE_ENTRANTS", "LEFT_WITH_CERTIFICATE", "GRADUATED_IN_TIME"];
/** The approved seats behind every sum, and the programme's own batches by the way their students came in. */
function studentSections(w: NbaWords, r: NbaReading): FilingSection[] {
  if (!r.facts) return [];
  const { figures, seats, programmeId } = r.facts;
  const batches = Object.entries(figures.programmes.find((p) => p.id === programmeId)?.batches ?? {}).filter(([, f]) => f && BATCH_FIGURES.some((code) => code in f)).sort(([a], [b]) => Number(b) - Number(a));
  const typed = (year: number, code: NbaFigureCode) => r.facts!.typed.some((f) => f.year === year && f.figure === code && f.programmeId === undefined);
  return [
    { heading: W.seats, table: { head: [W.programme, W.session, W.approvedSeats, W.seatsFrom], rows: seats.map((s) => [w.courseName(s.programmeId), sessionWords(s.year), s.known ? s.seats : W.open, s.notBegun ? W.notBegun : s.known ? W.byLetter : W.noLetter.replace("{n}", String(s.seats))]), wide: 3 } },
    { heading: W.entries, paragraphs: [W.entriesNote], table: { head: [W.batch, ...BATCH_FIGURES.map((f) => figureWords(w, f))], rows: batches.map(([year, f]) => [sessionWords(Number(year)), ...BATCH_FIGURES.map((code) => { const n = f![code]; return n === undefined ? "–" : n === null ? W.notOnRecord : typed(Number(year), code) ? `${n} (${W.label.TYPED})` : n; })]) } },
  ];
}

/** Every figure the college typed and the report reads, by itself, so that no reader takes one for a record. */
function typedSection(w: NbaWords, r: NbaReading): FilingSection[] {
  const typed: readonly NbaFigure[] = [...(r.facts?.typed ?? []), ...(r.college?.figures.filter((f) => r.college!.facts.typable.some((x) => x.item === f.item && x.figure === f.figure && x.year === f.year)) ?? [])];
  if (!typed.length || !r.format) return [];
  const { format } = r;
  // Under the item the page asks each under, in the items' order.
  const lines = typed.map((f) => ({ f, item: itemOfTyped(format, r.year, f, r.facts?.figures.programmes ?? []) })).sort((a, b) => a.item.localeCompare(b.item));
  return [{ heading: W.typedFigures, paragraphs: [W.typedFiguresNote], table: { head: [W.item, W.figure, W.session, L.value], rows: lines.map(({ f, item }) => [`${item} ${nbaItem(format, item)?.text ?? ""}`, `${f.programmeId ? `${w.courseName(f.programmeId)}: ` : ""}${figureWords(w, f.figure)}`, yearOfFigureWords(w, f.figure, f.year), f.value]), wide: 0 } }];
}

function teacherSections(w: NbaWords, y: NbaFacts["teachers"][number]): FilingSection[] {
  const heading = W.teachers.replace("{year}", sessionWords(y.year));
  if (!y.held) return [{ heading, paragraphs: [W.noTeachers] }];
  const person = (p: NbaFacts["teachers"][number]["counted"][number]) => [p.name, said("iqac.designation", p.designation), said("iqac.qualification", p.qualification), day(p.joined)];
  return [
    { heading, table: { head: [L.facultyName, L.designation, L.qualification, W.joined], rows: y.counted.map(person), wide: 0 } },
    ...(y.leftOut.length ? [{ heading: W.notCounted.replace("{year}", sessionWords(y.year)), table: { head: [L.facultyName, L.designation, L.qualification, W.joined, W.left, W.why], rows: y.leftOut.map((p) => [...person(p), p.left ? day(p.left) : "", leftOutReason(w, y, p.why)]), wide: 5 } }] : []),
  ];
}
