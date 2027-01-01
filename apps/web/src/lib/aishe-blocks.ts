import "server-only";
import { AISHE_BLOCKS, AISHE_QUESTIONS, FILING_TEXT as L, HOSTEL_KINDS, type AisheAnswers, type AisheBlockCode } from "@edulink/contracts";
import { batchName, byCategory, bySex, dayWords, offersNotCounted, SEX_HEAD, yearLabel } from "./iqac-filings";
import { recordedCategory, type RecordedCategory } from "./category-seat";
import { cellsOfYear, firstOrder } from "./cells-of-year";
import { corpsLeftOn } from "./stream-summaries";
import { dateKeyInZone, todayKey } from "./dates";
import { db } from "./db";
import { resultsOfYears } from "./final-year-results";
import { translator, type Translate, type TranslationKey } from "./i18n/dictionary";
import type { Locale } from "./i18n/locales";
import { levelOnPaper } from "./programme-facts";
import { onRolls, rollOf, yearOfStudyIn, yearSpan, type RollStudent, type Span } from "./on-the-rolls";

/**
 * THE NATIONAL SURVEY'S OTHER BLOCKS (24 December 2026): what the college form asks beside the programmes, teachers and
 * scholarships of aishePaper. Each block is one function, which says what the sheet prints of it and what it still lacks.
 * The days are the survey's own (its reference dates for 2025-26): results are of the session before, everything else of
 * the session itself, and hostels are counted on the day the staff are.
 * Religion and disability are not held here, so no count of them is made (the owner's decision).
 */
export type SurveyLine = { field: string; fact: string; value: string };
/** What is lacking, as a sentence of the dictionary: the page says it in the reader's language and the sheet in English. `ask`: the block of the page's form that answers it, `list` where that is the block's own list. `date` and `other`: days the sentence names, which each reader has in words of their own language. */
export type SurveyGap = { key: TranslationKey; vars?: Record<string, string | number>; date?: string; ask?: AisheBlockCode; list?: true };
export type SurveyBlock = { code: AisheBlockCode; lines: SurveyLine[]; missing: SurveyGap[] };
export type SurveyBlocks = { blocks: SurveyBlock[]; warnings: SurveyGap[] };

type Student = { gender: string | null; category: RecordedCategory | null };
type Programme = { id: string; code: string; name: string; intake: number; enrolled: number; students: (Student & { yearOfStudy: number })[] };
export type SurveyInput = { schoolId: string; year: number; zone: string; session: Span; day: string; programmes: readonly Programme[]; answers: AisheAnswers };
type Ctx = SurveyInput & { /** Sex and category as the student's record has them. */ of: (membershipId: string) => Student; roll: readonly RollStudent[] };

const english = translator("en", "COLLEGE");
export const questionKey = (code: string) => `aisheSurvey.q.${code}` as TranslationKey;
export const blockKey = (code: AisheBlockCode) => `aisheSurvey.block.${code}` as TranslationKey;
const line = (field: string, fact: string, value: string | number): SurveyLine => ({ field, fact, value: String(value) });
const SEXES = SEX_HEAD.join(" / ");
const sexLine = (field: string, xs: readonly { gender: string | null }[], before = "") => line(field, `${before}${SEXES}`, bySex(xs).join(" / "));
const said = (answer: string | undefined) => (answer === "YES" ? L.surveyYes : answer === "NO" ? L.surveyNo : answer || L.notAnswered);

export async function aisheBlocks(input: SurveyInput): Promise<SurveyBlocks> {
  const [people, roll] = await Promise.all([db.pupilRecord.findMany({ where: { schoolId: input.schoolId }, select: { studentMembershipId: true, gender: true, category: true } }), rollOf(input.schoolId, input.zone)]);
  const records = new Map(people.map((r) => [r.studentMembershipId, r]));
  const c: Ctx = { ...input, roll, of: (id) => ({ gender: records.get(id)?.gender ?? null, category: recordedCategory(records.get(id)?.category) }) };
  const built = await Promise.all([enrolment(c), corps(c), hostels(c), foreignStudents(c), results(c), placement(c), cells(c), questionsAlone(c, "DIGITAL"), questionsAlone(c, "POLICY"), research(c), interns(c), apprentices(c), foreignCollaborations(c)]);
  return { blocks: [...built].sort((a, b) => AISHE_BLOCKS.indexOf(a.code) - AISHE_BLOCKS.indexOf(b.code)), warnings: formChecks(input.programmes) };
}

/** The blocks as rows of the sheet, then what is complete, what is not, and what the form would refuse. */
export function aisheRows({ blocks, warnings }: SurveyBlocks): (string | number)[][] {
  const text = (g: SurveyGap) => sentence(english, "en", g);
  const name = (b: SurveyBlock) => english(blockKey(b.code));
  const complete = blocks.filter((b) => !b.missing.length);
  return [
    ...blocks.flatMap((b) => b.lines.map((x) => [name(b), x.field, x.fact, x.value])),
    ...(complete.length ? [[L.surveyComplete, complete.map(name).join("; "), "", ""]] : []),
    ...blocks.flatMap((b) => b.missing.map((g) => [L.surveyIncomplete, name(b), "", text(g)])),
    ...warnings.map((g) => [L.surveyChecks, "", "", text(g)]),
    [L.note, L.surveyNotHeld, "", L.surveyNotHeldList],
  ];
}

/* The questions the college answers ------------------------------------------- */

/** A block's questions with their answers. One that hangs on another answered No is not asked. */
function questions(c: Ctx, block: AisheBlockCode): { lines: SurveyLine[]; missing: SurveyGap[] } {
  const answers = c.answers.policy ?? {};
  const asked = AISHE_QUESTIONS.filter((q) => q.block === block && !q.fromRecords && !(q.needs && answers[q.needs] === "NO"));
  const open = asked.filter((q) => !answers[q.code]).length;
  return { lines: asked.map((q) => line(english(questionKey(q.code)), "", said(answers[q.code]))), missing: open ? [{ key: "aisheSurvey.missAnswers", vars: { count: open }, ask: block }] : [] };
}
const questionsAlone = (c: Ctx, code: "DIGITAL" | "POLICY"): SurveyBlock => ({ code, ...questions(c, code) });

/**
 * "Do you have one? If yes, which?": Yes by itself where something is on record or listed, else as the college answered.
 * A No beside a list, and a Yes beside nothing, are said to be open.
 */
function whether(c: Ctx, question: string, has: boolean, none: TranslationKey, ask: AisheBlockCode, listed = false): { line: SurveyLine; missing: SurveyGap[] } {
  const answer = c.answers.policy?.[question];
  const words = english(questionKey(question));
  if (has) return { line: line(words, "", L.surveyYes), missing: answer === "NO" ? [{ key: "aisheSurvey.missContradiction", ask }] : [] };
  return { line: line(words, "", said(answer)), missing: answer === "NO" ? [] : answer === "YES" ? [{ key: none, ask, ...(listed ? { list: true as const } : {}) }] : [{ key: "aisheSurvey.missAnswers", vars: { count: 1 }, ask }] };
}

/** The committees the form asks about, by the kind the register keeps them under. */
const CELLS: Record<string, string> = { grievanceMechanism: "GRIEVANCE", equalOpportunityCell: "EQUAL_OPPORTUNITY", harassmentCell: "ICC", antiRaggingCell: "ANTI_RAGGING", qualityCell: "IQAC" };

/**
 * The cells and committees, from the college's own register: those that had members in the session (cells-of-year.ts, as
 * the yearly report counts them). Where nothing says since when one stood, it counts, and the day of its order is asked for. The vigilance cell has no kind in the register and is answered.
 */
async function cells(c: Ctx): Promise<SurveyBlock> {
  // Taken here and not at the top: that file reads the reports, and the reports load this one.
  const { typedCellDay } = await import("./aqar-part-a");
  const [standing, reported] = await Promise.all([cellsOfYear(c.schoolId, Object.values(CELLS), c.session, c.zone), typedCellDay(c.schoolId, c.year)]);
  const asked = Object.entries(CELLS).map(([question, kind]) => whether(c, question, standing.some((r) => r.kind === kind), "aisheSurvey.missCell", "CELLS"));
  // The form asks the quality cell's own day.
  const quality = standing.filter((r) => r.kind === "IQAC");
  // The day typed for the year's own yearly report comes first there too, so that both papers print one day.
  const since = reported ?? firstOrder(quality, c.session);
  const undated = standing.some((r) => r.kind !== "IQAC" && !standing.some((s) => s.kind === r.kind && s.known));
  const typed = questions(c, "CELLS");
  const open = [...asked.flatMap((q) => q.missing), ...typed.missing];
  const unanswered = open.filter((g) => g.key === "aisheSurvey.missAnswers").length;
  // One sentence of each sort, however many of the questions it stands for.
  const others = (["aisheSurvey.missContradiction", "aisheSurvey.missCell"] as const).filter((key) => open.some((g) => g.key === key));
  return {
    code: "CELLS",
    lines: [...asked.map((q) => q.line), ...(quality.length ? [line(english("iqac.committeeKind.IQAC"), L.surveyCellDay, since ? dayWords(since) : L.notRecorded)] : []), ...typed.lines],
    missing: [
      ...(unanswered ? [{ key: "aisheSurvey.missAnswers", vars: { count: unanswered }, ask: "CELLS" } as const] : []),
      ...others.map((key) => ({ key, ask: "CELLS" }) as const),
      ...(undated ? [{ key: "aisheSurvey.missCellDay" } as const] : []),
      ...(quality.length && !since ? [{ key: "aisheSurvey.missCellBegan" } as const] : []),
    ],
  };
}

/* The students ----------------------------------------------------------------- */

const firstYears = (p: Programme) => p.students.filter((s) => s.yearOfStudy === 1).length;

function enrolment({ programmes }: Ctx): SurveyBlock {
  const all = programmes.flatMap((p) => p.students);
  const noCategory = all.filter((s) => s.category === null).length;
  const noSex = all.filter((s) => !["M", "F", "T"].includes(s.gender ?? "")).length;
  return {
    code: "ENROLMENT",
    lines: programmes.map((p) => line(`${p.code} ${p.name}`, L.surveyFirstYears, `${firstYears(p)} / ${p.intake || L.notRecorded}`)),
    missing: [...(all.length ? [] : [{ key: "aisheSurvey.missStudents" } as const]), ...(noCategory ? [{ key: "aisheSurvey.missCategory", vars: { count: noCategory } } as const] : []), ...(noSex ? [{ key: "aisheSurvey.missSex", vars: { count: noSex } } as const] : [])],
  };
}

/** The checks the form makes of the enrolment as it is typed in: the first year at most 10 per cent over the approved intake, and nobody enrolled only where the programme says so. A programme first taught in a later year is not asked about. */
function formChecks(programmes: readonly Programme[]): SurveyGap[] {
  return programmes.flatMap((p): SurveyGap[] => {
    const programme = `${p.code} ${p.name}`;
    if (!p.enrolled) return [{ key: "aisheSurvey.warnNobody", vars: { programme } }];
    const first = firstYears(p);
    if (!p.intake) return first ? [{ key: "aisheSurvey.warnNoIntake", vars: { programme, first } }] : [];
    return first * 10 > p.intake * 11 ? [{ key: "aisheSurvey.warnOverIntake", vars: { programme, first, intake: p.intake } }] : [];
  });
}

/** Each unit's students of the session, as the officer's desk keeps the roll. */
async function corps(c: Ctx): Promise<SurveyBlock> {
  const rows = await db.corpsEnrolment.findMany({ where: { schoolId: c.schoolId, enrolledOn: { lte: c.session.to } }, select: { corps: true, studentMembershipId: true, leftOn: true, student: { select: { leftAt: true } } } });
  const here = new Set(c.roll.filter((s) => onRolls(s, c.session)).map((s) => s.id));
  const out: SurveyBlock = { code: "CORPS", lines: [], missing: [] };
  let open = 0;
  for (const [unit, question] of [["NCC", "ncc"], ["NSS", "nss"]] as const) {
    const on = rows.filter((r) => r.corps === unit && here.has(r.studentMembershipId) && (corpsLeftOn(r, c.zone) ?? c.session.to) >= c.session.from);
    const q = whether(c, question, on.length > 0, "aisheSurvey.missUnitRoll", "CORPS");
    out.lines.push(q.line, ...(on.length ? [sexLine(L.surveyUnitRoll[unit], on.map((r) => c.of(r.studentMembershipId)))] : []));
    // One block, two units with an officer each: what is lacking names its unit, and the open questions are one line.
    for (const g of q.missing) {
      if (g.key === "aisheSurvey.missAnswers") open += 1;
      else out.missing.push({ ...g, key: on.length ? "aisheSurvey.missUnitContradiction" : g.key, vars: { unit } });
    }
  }
  if (open) out.missing.push({ key: "aisheSurvey.missAnswers", vars: { count: open }, ask: "CORPS" });
  return out;
}

/** Each hostel with its places and who lived there on the survey's day. A place is given up on its last day, as the hostel's own yearly table reads it. */
async function hostels(c: Ctx): Promise<SurveyBlock> {
  const { day, schoolId } = c;
  const [houses, residents, first] = await Promise.all([
    db.hostel.findMany({ where: { schoolId }, orderBy: { name: "asc" }, select: { id: true, name: true, kind: true, capacity: true } }),
    db.hostelAllotment.findMany({ where: { schoolId, fromDate: { lte: day }, OR: [{ toDate: null }, { toDate: { gt: day } }], expulsions: { none: { status: "APPROVED", effectiveOn: { lte: day } } } }, select: { membershipId: true, room: { select: { hostelId: true } } } }),
    db.hostelAllotment.findFirst({ where: { schoolId }, orderBy: { fromDate: "asc" }, select: { fromDate: true } }),
  ]);
  const known = first !== null && first.fromDate <= day;
  const q = whether(c, "hostel", houses.length > 0, "aisheSurvey.missHostels", "HOSTELS");
  const kind = (k: string) => ((HOSTEL_KINDS as readonly string[]).includes(k) ? english(`hostel.hostel${k}` as TranslationKey) : k);
  return {
    code: "HOSTELS",
    lines: [q.line, ...houses.map((h) => line(h.name, `${L.surveyHostel} ${dayWords(day)}`, `${kind(h.kind)} / ${h.capacity || L.notRecorded} / ${known ? new Set(residents.filter((r) => r.room.hostelId === h.id).map((r) => r.membershipId)).size : L.notRecorded}`))],
    missing: [...q.missing, ...houses.filter((h) => !h.capacity).map((h): SurveyGap => ({ key: "aisheSurvey.missCapacity", vars: { hostel: h.name } })), ...(houses.length && !known ? [{ key: "aisheSurvey.missResidents", date: day } as const] : [])],
  };
}

/* Results, placement and internships -------------------------------------------- */

/** The final-year students of the session before who sat, and those who passed, by programme as the form asks, category and sex (final-year-results.ts). A programme with final-year students and no result is named: the totals are without it. */
async function results(c: Ctx): Promise<SurveyBlock> {
  const of = c.year - 1;
  const [r] = await resultsOfYears(c.schoolId, [of]);
  const students = r!.finalists.map((f) => ({ ...c.of(f.student), passed: f.passed, programmeId: f.programmeId }));
  const held = r!.heldBack ? [line(L.note, yearLabel(of), `${L.resultsHeldBack}: ${r!.heldBack}`)] : [];
  if (!students.length) return { code: "RESULTS", lines: [line(L.surveyAppeared, yearLabel(of), L.notRecorded), ...held], missing: [{ key: "aisheSurvey.missResults", vars: { year: yearLabel(of) } }] };
  const programmes = await db.programme.findMany({ where: { schoolId: c.schoolId }, orderBy: { code: "asc" }, select: { id: true, code: true } });
  const sat = programmes.filter((p) => students.some((s) => s.programmeId === p.id));
  const today = todayKey(c.zone);
  const inFinalYear = new Set(c.roll.filter((s) => s.seat && s.seat.entryYear <= of && onRolls(s, yearSpan(of)) && yearOfStudyIn(s, of, today).year === s.seat.durationYears).map((s) => s.seat!.programmeId));
  const without = programmes.filter((p) => inFinalYear.has(p.id) && !sat.includes(p)).map((p) => p.code);
  const table = (field: string, xs: typeof students, programme = "") => [...byCategory(xs).map(([word, on]) => sexLine(field, on, `${yearLabel(of)}, ${programme}${word}: `)), sexLine(field, xs, `${yearLabel(of)}, ${programme}${L.surveyAllCategories}: `)];
  const both = (xs: typeof students, programme?: string) => [...table(L.surveyAppeared, xs, programme), ...table(L.surveyPassed, xs.filter((s) => s.passed), programme)];
  const unknown = students.filter((s) => s.category === null || s.gender === null).length;
  return {
    code: "RESULTS",
    lines: [...sat.flatMap((p) => both(students.filter((s) => s.programmeId === p.id), `${p.code}, `)), ...both(students, `${L.allProgrammes}, `), ...held, line(L.note, "", L.surveyEwsNote)],
    missing: [...(without.length ? [{ key: "aisheSurvey.missResultsOf", vars: { year: yearLabel(of), programmes: without.join(", ") } } as const] : []), ...(unknown ? [{ key: "aisheSurvey.missResultFacts", vars: { count: unknown } } as const] : [])],
  };
}

/** The batch that finishes with the session, by sex, with the average the form asks for and the median its manual does: both of each student's best yearly pay. */
async function placement(c: Ctx): Promise<SurveyBlock> {
  const batchYear = c.year + 1;
  const { batchTable, filedBatches } = await import("./placement-analytics");
  const q = questions(c, "PLACEMENT");
  const [batch] = await filedBatches(c.schoolId, batchYear, batchYear);
  const { placed } = await batchTable(c.schoolId, batchYear);
  const noCell = c.answers.policy?.placementCell === "NO";
  // No cell and nobody placed: the form asks no more, though the batch had students.
  if (!batch || (noCell && !placed.size)) return { code: "PLACEMENT", lines: q.lines, missing: [...q.missing, ...(noCell ? [] : [{ key: "aisheSurvey.missPlacement", vars: { year: batchYear } } as const])] };
  const pays = [...placed.values()].filter((p): p is number => p !== null);
  const name = `${L.batch} ${batchName(batch)}`;
  return {
    code: "PLACEMENT",
    lines: [
      ...q.lines,
      sexLine(L.placed, [...placed.keys()].map(c.of), `${name}: `),
      line(L.surveyAverage, name, pays.length ? Math.round(pays.reduce((a, p) => a + p, 0) / pays.length) : L.notRecorded),
      line(L.median, name, batch.medianSalaryRupees ?? L.notRecorded),
      ...offersNotCounted([batch]).map((x) => line(L.note, "", x)),
    ],
    missing: [
      ...q.missing,
      ...(noCell ? [{ key: "aisheSurvey.missContradiction", ask: "PLACEMENT" } as const] : []),
      ...(batch.state === "PUBLISHED" ? [] : [{ key: "aisheSurvey.missPublished", vars: { year: batchYear } } as const]),
      ...(pays.length < placed.size ? [{ key: "aisheSurvey.missPay", vars: { count: placed.size - pays.length } } as const] : []),
    ],
  };
}

/** An internship's length in whole months, to the nearest one. */
const monthsOf = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) + 86_400_000) / 86_400_000 / 30.4375);

/** "2 months", "1 year 1 month": a length without the part it does not have. */
const lengthWords = (months: number): string => {
  const [years, rest] = [Math.floor(months / 12), months % 12];
  return [years ? `${years} ${years === 1 ? L.surveyYear : L.surveyYears}` : "", rest ? `${rest} ${rest === 1 ? L.surveyMonth : L.surveyMonths}` : ""].filter(Boolean).join(" ") || L.surveyUnderMonth;
};

/**
 * The internships that began in the year, by level, length and sex, and how many of those students had a job offer from
 * the internship's last day on. As in the project figure of the accreditation (iqac-facts/projects.ts): one approved but
 * not judged counts while the year runs, and afterwards it is named as lacking.
 */
async function interns(c: Ctx): Promise<SurveyBlock> {
  const span = yearSpan(c.year);
  const over = todayKey(c.zone) > span.to;
  const q = questions(c, "INTERNS");
  const all = await db.internship.findMany({ where: { schoolId: c.schoolId, fromKey: { gte: span.from, lte: span.to }, status: { in: ["APPROVED", "SUBMITTED", "EVALUATED", "CREDITED"] } }, select: { studentMembershipId: true, fromKey: true, toKey: true, status: true } });
  const counted = all.filter((i) => !over || i.status === "EVALUATED" || i.status === "CREDITED");
  const ids = [...new Set(counted.map((i) => i.studentMembershipId))];
  const [offers, seats] = await Promise.all([
    db.offer.findMany({ where: { schoolId: c.schoolId, studentMembershipId: { in: ids }, declinedAt: null }, select: { studentMembershipId: true, kind: true, createdAt: true } }),
    db.studentProgramme.findMany({ where: { schoolId: c.schoolId, studentMembershipId: { in: ids } }, select: { studentMembershipId: true, entryYear: true, programme: { select: { level: true } } } }),
  ]);
  // A graduate who has since begun another course here has that course's seat, whose level is not the intern's.
  const level = new Map(seats.filter((s) => s.entryYear <= c.year).map((s) => [s.studentMembershipId, s.programme.level]));
  const { isInternshipOffer } = await import("./placement-rules");
  const groups = new Map<string, Map<string, boolean>>();
  for (const i of counted) {
    const months = monthsOf(i.fromKey, i.toKey);
    const key = `${levelOnPaper(level.get(i.studentMembershipId) ?? "") || L.surveyNoLevel}, ${lengthWords(months)}`;
    const group = groups.get(key) ?? new Map<string, boolean>();
    const after = offers.some((o) => o.studentMembershipId === i.studentMembershipId && !isInternshipOffer(o) && dateKeyInZone(o.createdAt, c.zone) >= i.toKey);
    group.set(i.studentMembershipId, (group.get(i.studentMembershipId) ?? false) || after);
    groups.set(key, group);
  }
  const noCell = c.answers.policy?.internshipCell === "NO";
  return {
    code: "INTERNS",
    lines: [
      ...q.lines,
      ...[...groups].sort(([a], [b]) => a.localeCompare(b, "en")).flatMap(([key, group]) => [sexLine(key, [...group.keys()].map(c.of), `${L.surveyInterns}: `), sexLine(key, [...group].filter(([, after]) => after).map(([who]) => c.of(who)), `${L.surveyInternsPlaced}: `)]),
      ...(ids.length ? [line(L.surveyInternsOnce, "", ids.length)] : []),
    ],
    missing: [...q.missing, ...(all.length || noCell ? [] : [{ key: "aisheSurvey.missInterns", vars: { year: yearLabel(c.year) } } as const]), ...(all.length > counted.length && !noCell ? [{ key: "aisheSurvey.missInternsJudged", vars: { count: all.length - counted.length } } as const] : [])],
  };
}

/* Research, partners and foreign countries ---------------------------------------- */

/** The register's items of the year (a calendar year belongs to the academic year it starts, as in every accreditation figure), without those taken back, and the agreements that ran in the session. */
async function research(c: Ctx): Promise<SurveyBlock> {
  const q = questions(c, "RESEARCH");
  const [items, agreements] = await Promise.all([
    db.researchItem.groupBy({ by: ["kind"], where: { schoolId: c.schoolId, year: c.year, retractedOn: null, kind: { in: ["PUBLICATION", "PATENT", "PROJECT", "CONSULTANCY"] } }, _count: { _all: true } }),
    db.researchItem.findMany({ where: { schoolId: c.schoolId, kind: "MOU", retractedOn: null, year: { lte: c.year } }, select: { year: true, endsOn: true } }),
  ]);
  const count = (kind: string) => items.find((i) => i.kind === kind)?._count._all ?? 0;
  const running = agreements.filter((a) => a.endsOn === null || a.endsOn >= c.session.from).length;
  const inYear = `${L.surveyRegister} ${c.year}`;
  return {
    code: "RESEARCH",
    lines: [...q.lines, line(L.surveyPublications, inYear, count("PUBLICATION")), line(L.surveyPatents, inYear, count("PATENT")), line(L.surveyProjects, inYear, count("PROJECT")), line(L.surveyConsultancy, inYear, count("CONSULTANCY")), line(L.surveyAgreements, yearLabel(c.year), running)],
    missing: q.missing,
  };
}

function apprentices(c: Ctx): SurveyBlock {
  const q = questions(c, "APPRENTICES");
  const list = c.answers.industryPartners ?? [];
  const programme = c.answers.policy?.apprenticeshipProgramme;
  return {
    code: "APPRENTICES",
    lines: [...q.lines, ...list.map((p) => line(`${L.surveyPartner}: ${p.name}`, `${L.programmeName} / ${L.surveySince}`, `${p.programme || L.notRecorded} / ${p.since ?? L.notRecorded}`))],
    missing: [...q.missing, ...(programme === "YES" && !list.length ? [{ key: "aisheSurvey.missPartners", ask: "APPRENTICES", list: true } as const] : []), ...(programme === "NO" && list.length ? [{ key: "aisheSurvey.missContradiction", ask: "APPRENTICES" } as const] : [])],
  };
}

const countries = new Intl.DisplayNames(["en-IN"], { type: "region" });

function foreignStudents(c: Ctx): SurveyBlock {
  const list = c.answers.foreignStudents ?? [];
  const q = whether(c, "foreignStudents", list.length > 0, "aisheSurvey.missForeignStudents", "FOREIGN_STUDENTS", true);
  return { code: "FOREIGN_STUDENTS", lines: [q.line, ...list.map((s) => line(countries.of(s.country) ?? s.country, `${L.male} / ${L.female} / ${L.total}`, `${s.men} / ${s.women} / ${s.men + s.women}`))], missing: q.missing };
}

function foreignCollaborations(c: Ctx): SurveyBlock {
  const list = c.answers.foreignCollaborations ?? [];
  const q = whether(c, "foreignCollaborations", list.length > 0, "aisheSurvey.missCollaborations", "FOREIGN_COLLABORATIONS", true);
  return { code: "FOREIGN_COLLABORATIONS", lines: [q.line, ...list.map((s) => line(s.name, `${L.surveyCountry} / ${L.surveyArea} / ${L.surveyStudents}`, `${countries.of(s.country) ?? s.country} / ${s.area || L.notRecorded} / ${s.students ?? L.notRecorded}`))], missing: q.missing };
}

/** A gap as a sentence. A day in it is in words, as the sheet's own lines have it. */
const sentence = (t: Translate, locale: Locale, g: SurveyGap) => t(g.key, g.date ? { ...g.vars, date: locale === "en" ? dayWords(g.date) : new Intl.DateTimeFormat(`${locale}-IN-u-nu-latn`, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${g.date}T00:00:00Z`)) } : g.vars);
/** What a gap says to its reader, and where on the survey's page it is answered. */
export const gapWords = (t: Translate, locale: Locale, year: number, g: SurveyGap) => ({ text: sentence(t, locale, g), href: g.ask ? `/iqac/documents/survey?year=${year}#survey-${g.list ? "list-" : ""}${g.ask}` : null });
