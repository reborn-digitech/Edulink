import "server-only";
import type { z } from "zod";
import {
  AQAR_ANSWER_WORDS,
  AQAR_PART_A_KIND,
  AQAR_POLICY_HEADS,
  AQAR_POLICY_WORDS,
  aqarPartASchema,
  FILING_TEXT,
  NAAC_CRITERIA,
  YEARLY_GREEN_ITEMS,
  wordsIn,
  type AccreditationView,
  type AqarLinkItem,
  type aqarSaveSchema,
  type AqarPartA,
  type AqarView,
  type NaacListCode,
  CLASS_ROOM_KINDS,
} from "@edulink/contracts";
import { readExitPoints } from "./academics";
import { AccessError } from "./access-error";
import { accreditationsOf } from "./accreditation-history";
import { answerKey, AQAR_FORMS, isShare, type AqarCount, type AqarFormCode, type AqarRow } from "./aqar-form";
import { audit } from "./audit";
import { cellsOfYear, firstOrder, satIn, SEAT_DAYS } from "./cells-of-year";
import { todayKey } from "./dates";
import { db } from "./db";
import { translator, type Translate, type TranslationKey } from "./i18n/dictionary";
import { getT } from "./i18n/server";
import { iqacActor } from "./iqac";
import type { FilingSection } from "./iqac-filings";
import type { Facts } from "./iqac-rules";
import { evaluate, FORMULAS, round2 } from "./iqac-rules";
import { readJson, readJsonArray } from "./json";
import { collegeZone, onRolls, rollOf, sessionsOf, type Span } from "./on-the-rolls";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { naacLevelsOut, ranIn } from "./programme-facts";
import { studentAid } from "./student-aid";

/**
 * THE YEARLY REPORT IN NAAC'S OWN ORDER (NAAC-01 and NAAC-33, 24 December 2026): what the college types for one year (the
 * plan and what came of it, the contributions, the funds, the links, the statement on the education policy, the answers),
 * and the sections the paper is made of. The typed part is one FilingWorksheet row a year, { partA, answers }; what the
 * records hold is counted when the report is made. iqac-filings.ts prints it.
 */
const L = FILING_TEXT.yearly;
const none = FILING_TEXT.notRecorded;
type Answers = Record<string, { text: string; byUserId: string; at: string }>;
type Stored = { partA: AqarPartA; answers: Answers };

/** The year's row as it stands. A part that no longer reads as the contract says is left out by itself. */
function readStored(raw: string | null | undefined): Stored {
  const held = readJson<{ partA?: Record<string, unknown>; answers?: Record<string, { text?: unknown; byUserId?: unknown; at?: unknown }> }>(raw, {});
  const partA = Object.fromEntries(Object.entries(aqarPartASchema.shape).flatMap(([key, schema]) => {
    const read = schema.safeParse(held.partA?.[key]);
    return read.success && read.data !== undefined ? [[key, read.data]] : [];
  })) as AqarPartA;
  const answers = Object.fromEntries(Object.entries(held.answers ?? {}).flatMap(([key, a]) => (typeof a?.text === "string" && a.text ? [[key, { text: a.text, byUserId: String(a.byUserId ?? ""), at: String(a.at ?? "") }]] : [])));
  return { partA, answers };
}
const rowKey = (schoolId: string, year: number) => ({ schoolId_kind_year_departmentId: { schoolId, kind: AQAR_PART_A_KIND, year, departmentId: "" } });
const storedOf = async (schoolId: string, year: number, client: Pick<typeof db, "filingWorksheet"> = db) => readStored((await client.filingWorksheet.findUnique({ where: rowKey(schoolId, year), select: { itemsJson: true } }))?.itemsJson);

/** The day the quality cell was set up, as typed in the report of the year; null where nothing is typed. */
export const typedCellDay = async (schoolId: string, year: number, client: Pick<typeof db, "filingWorksheet"> = db): Promise<string | null> => (await storedOf(schoolId, year, client)).partA.establishedOn ?? null;

/** Which of NAAC's forms the college fills: the autonomous one, and among the affiliated ones the postgraduate one where a postgraduate programme ran in the year. */
async function formOf(schoolId: string, list: NaacListCode, kind: string, year: number): Promise<AqarFormCode> {
  if (list === "AUTONOMOUS" || (list !== "AFFILIATED_UG" && kind === "AUTONOMOUS_COLLEGE")) return "AUTONOMOUS";
  return (await db.programme.findFirst({ where: { schoolId, level: "PG", ...ranIn(year) }, select: { id: true } })) ? "AFFILIATED_PG" : "AFFILIATED_UG";
}
/** The form a report was made on, kept among its figures as a number so that its figures can be named later. */
const FORM_MARK: Record<AqarFormCode, number> = { AFFILIATED_UG: 1, AFFILIATED_PG: 2, AUTONOMOUS: 3 };
/** What NAAC's form asks under the number a figure of a finished report stands at; undefined for a report made before the form's order. */
export function questionOfFigure(figures: Record<string, number>, code: string): string | undefined {
  const form = (Object.keys(FORM_MARK) as AqarFormCode[]).find((f) => FORM_MARK[f] === figures.yearlyForm);
  const row = form && AQAR_FORMS[form].find((r) => r.code === code);
  return row ? `${row.text}${isShare(row) && !row.amount ? " (%)" : ""}` : form && YEARLY_GREEN_ITEMS.find((x) => x.code === code)?.text;
}

type YearlyWord = "exits" | "exitsAt" | "electives" | "electiveCourses" | "creditNumbers" | "ofAll" | "programmes" | "courses" | "students" | "reservedSeats" | "outgoing" | "appeared" | "teachers" | "posts" | "rooms" | "expenditure" | "computers";
type SharedWord = "notRecorded" | "greenKindsNotSaid" | "greenInPlace" | "greenNone" | "greenOtherClean";
/** The report's own words: in English on the paper, in the reader's language on the page (the dictionary's iqac.aqarWord and iqac.aqarOf). NAAC's questions are English on both. */
export type SayWord = {
  word: (key: YearlyWord | SharedWord, vars?: Record<string, string | number>) => string;
  /** The name of a number behind a share. */
  of: (fact: string) => string;
  /** One of the kinds ticked for a green item; `words` are NAAC's own. */
  tick: (list: string, code: string, words: string) => string;
};
const onPaper: SayWord = {
  word: (key, vars = {}) => Object.entries(vars).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), (key in L ? L[key as YearlyWord] : FILING_TEXT[key as SharedWord]) as string),
  of: (fact) => (L.of as Record<string, string>)[fact] ?? fact,
  tick: (_list, _code, words) => words,
};
const onPage = (t: Translate): SayWord => ({
  word: (key, vars) => t(`iqac.aqarWord.${key}` as TranslationKey, vars),
  of: (fact) => t(`iqac.aqarOf.${fact}` as TranslationKey),
  // An English reader sees the kind as the paper names it.
  tick: (list, code, words) => {
    const key = `iqac.tick.${list}.${code}` as TranslationKey;
    return t(key) === inEnglish(key) ? words : t(key);
  },
});
/** A line as it was counted: `value` is a number, so many of so many, or null where nothing is on record. */
type CountedLine = { no?: string; key: YearlyWord; at?: number; value: number | { n: number; of: number } | null };
const lineIn = (say: SayWord, l: CountedLine): Line => ({
  label: [l.no, say.word(l.key, l.at === undefined ? undefined : { n: l.at })].filter(Boolean).join(" "),
  value: l.value === null ? say.word("notRecorded") : typeof l.value === "number" ? String(l.value) : say.word("ofAll", l.value),
});
/** A green item of 7.1 as it was ticked; the value is empty where nobody answered it. */
export type GreenRow = { code: string; text: string; kind: "QnM" | "QlM"; value: string };

/** What iqac-filings.ts has gathered for the year. `written`: the cycle's answers by the older list's numbers. `green`: the rows of 7.1 read by their ticks. */
export type AqarSource = {
  schoolId: string; year: number; w: { from: string; to: string }; zone: string; list: NaacListCode; /** A cycle's years hold this one: its typed figures are the year's. */ held: boolean;
  p: { kind: string; naacGrade: string | null; naacValidUntil: Date | null };
  facts: Facts; written: ReadonlyMap<string, string>; green: { figures: Record<string, number>; rows: (say: SayWord) => GreenRow[] };
  yearWord: string; dayWords: (key: string) => string;
};
type Question = AqarView["questions"][number];
type Line = { label: string; value: string };

/** The sections of the report between the identity rows and the tables behind the shares, with their figures, the form they are in, and the same as the page shows it to a reader. */
export async function aqarParts(s: AqarSource): Promise<{ before: FilingSection[]; criteria: FilingSection[]; figures: Record<string, number>; form: AqarFormCode; view: (t: Translate) => Omit<AqarView, "year" | "canEdit" | "locked"> }> {
  const [form, stored, cell, aishe, counts, policy, rooms] = await Promise.all([formOf(s.schoolId, s.list, s.p.kind, s.year), storedOf(s.schoolId, s.year), qualityCell(s), aisheLine(s), countsOf(s), policyCounts(s), db.room.groupBy({ by: ["kind"], where: { schoolId: s.schoolId }, _count: { _all: true } })]);
  const { partA } = stored;
  // One given after the year is another report's.
  const entered = (await accreditationsOf(s.schoolId, s.w.to)).filter((x) => x.body === "NAAC");
  const cycles = entered.filter((x) => x.fromOn === null || x.fromOn <= s.w.to).reverse();
  const profile = extendedProfile(s, form, rooms.reduce((a, r) => a + ((CLASS_ROOM_KINDS as string[]).includes(r.kind) ? r._count._all : 0), 0) || null);
  const { questions, figures, printed } = answered(s, form, stored.answers, counts, onPaper);
  const members = cell.members.map((m) => ({ name: m.name, as: seatWords(inEnglish, m) }));
  const policyWords = policyWordsOf(partA);
  // The page of the website a question of the form asks for goes with its figure.
  const cellOf = (q: Question) => {
    const said = q.beside ? `${q.value}. ${L.added}: ${q.answer}` : q.fromCycle ? `${q.value} (${L.ofCycle})` : (printed[q.code] ?? (q.value || none));
    const page = partA.links?.[q.code as AqarLinkItem];
    return page ? [said === none ? "" : said, `${L.webPage}: ${page}`].filter((x) => x !== "").join(". ") : said;
  };
  const criteria = NAAC_CRITERIA.map((c): FilingSection => ({
    heading: `${FILING_TEXT.criterion} ${c.code}: ${c.name} (${L.partB})`,
    table: { head: [FILING_TEXT.number, FILING_TEXT.metric, FILING_TEXT.type, L.numbers, L.share], rows: questions.filter((q) => q.criterion === c.code).map((q) => [q.code, q.text, q.kind, q.numbers, cellOf(q)]), widths: [0.9, 4, 0.8, 3, 3.3] },
  }));
  return {
    before: [...partASections(s, form, partA, { ...cell, members }, aishe, cycles, entered.length > 0), policySection(partA, policy.map((l) => lineIn(onPaper, l))), { heading: L.extended, rows: profile.map((l): [string, string] => { const { label, value } = lineIn(onPaper, l); return [label, value]; }), paragraphs: [L.roomsNote] }],
    criteria,
    figures: { ...figures, iqacMeetings: cell.meetings.length, yearlyForm: FORM_MARK[form] },
    form,
    view: (t) => {
      const say = onPage(t);
      return { ...(s.held ? {} : { noCycle: true }), partA, policyWords, members: cell.members.map((m) => ({ name: m.name, as: seatWords(t, m) })), meetings: cell.meetings, orderedOn: cell.orderedOn, policyCounts: policy.map((l) => lineIn(say, l)), profile: profile.map((l) => lineIn(say, l)), questions: answered(s, form, stored.answers, counts, say).questions };
    },
  };
}

/* Part A ---------------------------------------------------------------------- */

const inEnglish = translator("en", "COLLEGE");
/** Rupees as the form writes them, the paise only where there are some. */
const amount = (paise: number) => (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });

type Seated = { name: string; seat: string; role: string };
/** What a college types for the three commonest seats, by the dictionary's word for each. */
const TYPED_SEATS: Record<string, TranslationKey> = { chair: "iqac.aqarSeat.CHAIR", chairperson: "iqac.aqarSeat.CHAIR", chairman: "iqac.aqarSeat.CHAIR", coordinator: "iqac.aqarSeat.COORDINATOR", "co-ordinator": "iqac.aqarSeat.COORDINATOR", member: "iqac.committeeSeat.MEMBER" };
/** The seat, then what the college typed beside it: a plain member's typed word stands alone. */
function seatWords(t: Translate, m: Seated): string {
  const typed = TYPED_SEATS[m.role.trim().toLowerCase()];
  // In English what was typed stands as it was typed.
  const role = typed && t(typed) !== inEnglish(typed) ? t(typed) : m.role;
  return [m.seat === "MEMBER" && m.role ? "" : t(`iqac.committeeSeat.${m.seat}` as TranslationKey), role].filter(Boolean).join(", ");
}

/** The quality cell of the year: the members on its list, without those whose own days say they did not sit in the year, and the days it met. Whoever left stays on record with the day (committee-members.ts saveNames); a name taken off before that was so is not known, and the paper says it. */
async function qualityCell({ schoolId, w, zone }: AqarSource): Promise<{ members: Seated[]; meetings: string[]; /** The day of the order that made it, from the committees page. */ orderedOn: string | null }> {
  const orderedOn = firstOrder(await cellsOfYear(schoolId, ["IQAC"], w, zone), w);
  const cells = await db.committee.findMany({ where: { schoolId, kind: "IQAC" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { membersJson: true, members: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { name: true, seat: true, role: true, ...SEAT_DAYS } }, meetings: { where: { state: null, at: { gte: w.from, lte: w.to } }, orderBy: { at: "asc" }, select: { at: true } } } });
  // A cell kept before its members had rows of their own has its old list.
  const members = cells.flatMap((c) => (c.members.length ? c.members.filter((m) => satIn(m, w, zone)) : readJsonArray<{ name: string; role?: string }>(c.membersJson).map((m) => ({ name: m.name, seat: "MEMBER", role: m.role ?? "" }))));
  return {
    members: members.map(({ name, seat, role }) => ({ name, seat, role })),
    meetings: cells.flatMap((c) => c.meetings.map((m) => m.at)).sort(),
    orderedOn,
  };
}

/** Item 14 says yes only for a survey of the year that is marked as filed. */
async function aisheLine({ schoolId, year, yearWord, dayWords }: AqarSource): Promise<string> {
  const filed = await db.collegeFiling.findFirst({ where: { schoolId, kind: "AISHE", year, status: "FILED" }, orderBy: { generatedAt: "desc" }, select: { filedOn: true } });
  if (!filed) return none;
  return filed.filedOn ? L.aisheFiledOn.replace("{year}", yearWord).replace("{day}", dayWords(filed.filedOn)) : L.aisheFiled.replace("{year}", yearWord);
}

function partASections({ p, dayWords }: AqarSource, form: AqarFormCode, a: AqarPartA, cell: { members: { name: string; as: string }[]; meetings: string[]; orderedOn: string | null }, aishe: string, cycles: AccreditationView[], later: boolean): FilingSection[] {
  const link = (item: keyof NonNullable<AqarPartA["links"]>) => a.links?.[item] ?? none;
  const valid = p.naacValidUntil?.toISOString().slice(0, 10);
  const listed = (heading: string, table: FilingSection["table"], empty: boolean, paragraphs?: string[]): FilingSection => (empty ? { heading, paragraphs: [none] } : { heading, table, ...(paragraphs ? { paragraphs } : {}) });
  return [
    {
      heading: L.partA,
      rows: [
        [L.website, link("3")],
        [L.lastReport, link("3-AQAR")],
        [L.calendar, link("4")],
        // Cycle by cycle in a table of its own, where the college has entered its cycles; the profile's grade is the one in force now, so it stands for this year only where none is entered.
        ...(cycles.length ? [] : [[L.accreditation, later ? L.accreditationLater : p.naacGrade ? [p.naacGrade, valid && dayWords(valid)].filter(Boolean).join(", ") : none] as [string, string]]),
        // The day typed here stands; with none, the order's own, which the national survey prints too.
        [L.established, a.establishedOn || cell.orderedOn ? dayWords((a.establishedOn || cell.orderedOn)!) : none],
        [L.compositionLink, link("8")],
        [L.meetings, String(cell.meetings.length)],
        ...(cell.meetings.length ? [[L.meetingDays, cell.meetings.map(dayWords).join("; ")] as [string, string]] : []),
        [L.minutes, link("9")],
        [L.cellFunds, !a.cellFunds ? none : a.cellFunds.received ? [L.yes, a.cellFunds.amountPaise !== null && `INR ${amount(a.cellFunds.amountPaise)}`].filter(Boolean).join(", ") : L.no],
        [L.approved, a.approvedBy ? L.approvedOn.replace("{body}", () => a.approvedBy!.body).replace("{day}", dayWords(a.approvedBy.on)) : none],
        [L.aishe, aishe],
      ],
    },
    ...(cycles.length
      ? [{ heading: L.accreditationCycles, table: { head: [L.cycle, L.grade, L.points, L.validFrom, L.validUntil], rows: cycles.map((x) => [x.reassessment ? `${x.cycleNumber} (${L.reassessment})` : String(x.cycleNumber), x.grade ?? none, x.points === null ? none : x.points.toFixed(2), x.fromOn ? dayWords(x.fromOn) : none, x.toOn ? dayWords(x.toOn) : none]) } }]
      : []),
    listed(form === "AUTONOMOUS" ? L.fundsStatus : L.funds, { head: [L.scheme, L.agency, L.awardYear, L.amount], rows: (a.funds ?? []).map((f) => [f.scheme, f.agency, f.year, amount(f.amountPaise)]), wide: 0 }, !a.funds?.length),
    listed(L.composition, { head: [FILING_TEXT.facultyName, L.seat], rows: cell.members.map((m) => [m.name, m.as]), wide: 0 }, !cell.members.length, [L.compositionNote]),
    { heading: L.contributions, paragraphs: a.contributions?.length ? a.contributions.map((x, i) => `${i + 1}. ${x}`) : [none] },
    listed(L.plan, { head: [L.planAction, L.planOutcome], rows: (a.plan ?? []).map((x) => [x.action, x.outcome || none]) }, !a.plan?.length),
  ];
}

/* The education policy and the extended profile --------------------------------- */

const policyWordsOf = (a: AqarPartA) => AQAR_POLICY_HEADS.reduce((n, head) => n + wordsIn(a.policy?.[head] ?? ""), 0);

function policySection(a: AqarPartA, counts: Line[]): FilingSection {
  const said = AQAR_POLICY_HEADS.flatMap((head) => [L.policyHeads[head], a.policy?.[head] || none]);
  return {
    heading: L.policy,
    rows: counts.map((l): [string, string] => [l.label, l.value]),
    paragraphs: [...said, L.policyNote],
    leads: AQAR_POLICY_HEADS.map((_, i) => i * 2),
  };
}

/** So many of so many; of none, nothing is on record. */
const ofAll = (n: number, of: number) => (of ? { n, of } : null);

/** Counted for the coordinator to write from: the exits, the electives and the credit bank numbers. The programmes, courses and students are those the extended profile counts (iqac-facts), so that one paper gives one number. */
async function policyCounts({ schoolId, year, zone, p }: AqarSource): Promise<CountedLine[]> {
  const [programmes, courses, roll, sessions, banked] = await Promise.all([
    db.programme.findMany({ where: { schoolId, ...ranIn(year) }, select: { id: true, durationYears: true, exitPoints: true } }),
    db.course.findMany({ where: { schoolId, scheme: { programme: ranIn(year) } }, select: { kind: true, scheme: { select: { programmeId: true } } } }),
    rollOf(schoolId, zone),
    sessionsOf(schoolId, [year]),
    db.pupilRecord.findMany({ where: { schoolId, abcId: { not: null } }, select: { studentMembershipId: true, abcId: true } }),
  ]);
  const early = programmes.map((p) => [...new Set(readExitPoints(p.exitPoints).map((e) => e.afterYear).filter((y) => y < p.durationYears))]);
  const years = [...new Set(early.flat())].sort((a, b) => a - b);
  const elective = courses.filter((c) => c.kind !== "CORE");
  const out = naacLevelsOut(p.kind === "AUTONOMOUS_COLLEGE");
  const odd: Span = sessions.get(year)!.odd;
  const students = roll.filter((x) => onRolls(x, odd) && !out.includes(x.seat?.level ?? ""));
  const numbered = new Set(banked.filter((r) => r.abcId!.trim()).map((r) => r.studentMembershipId));
  return [
    { key: "exits", value: ofAll(early.filter((e) => e.length).length, programmes.length) },
    ...years.map((y): CountedLine => ({ key: "exitsAt", at: y, value: early.filter((e) => e.includes(y)).length })),
    { key: "electives", value: ofAll(new Set(elective.map((c) => c.scheme.programmeId)).size, programmes.length) },
    { key: "electiveCourses", value: ofAll(elective.length, courses.length) },
    { key: "creditNumbers", value: ofAll(students.filter((x) => numbered.has(x.id)).length, students.length) },
  ];
}

/** Each form numbers the same facts in its own way. */
function extendedProfile({ facts }: AqarSource, form: AqarFormCode, rooms: number | null): CountedLine[] {
  const of = { programmes: facts.programmes, courses: facts.totalCourses, students: facts.studentsLatest, reservedSeats: facts.reservedEarmarked, outgoing: facts.outgoing, appeared: facts.examAppeared, teachers: facts.teachersLatest, posts: facts.sanctionedPosts, rooms, expenditure: facts.nonSalaryLakhs, computers: facts.computers } as const;
  const order: [string, keyof typeof of][] = form === "AUTONOMOUS"
    ? [["1.1", "programmes"], ["2.1", "students"], ["2.2", "outgoing"], ["2.3", "appeared"], ["3.1", "courses"], ["3.2", "teachers"], ["3.3", "posts"], ["4.1", "reservedSeats"], ["4.2", "rooms"], ["4.3", "computers"], ["4.4", "expenditure"]]
    : [["1.1", "courses"], ["2.1", "students"], ["2.2", "reservedSeats"], ["2.3", "outgoing"], ["3.1", "teachers"], ["3.2", "posts"], ["4.1", "rooms"], ["4.2", "expenditure"], ["4.3", "computers"]];
  return order.map(([no, key]) => ({ no, key, value: of[key] === null || of[key] === undefined ? null : round2(of[key]) }));
}

/* Part B ---------------------------------------------------------------------- */

/** The plain numbers no metric list asks for. A project counts while it runs: from the year it was granted in to its last day. */
async function countsOf({ schoolId, year, w, p, facts }: AqarSource): Promise<Record<AqarCount, number | null>> {
  const [projects, records, aid] = await Promise.all([
    db.researchItem.findMany({ where: { schoolId, kind: "PROJECT", retractedOn: null, OR: [{ year }, { year: { lt: year }, endsOn: { gte: w.from } }] }, select: { departmentId: true, facultyMembershipId: true, facultyIdsJson: true, amountLakhs: true } }),
    db.facultyRecord.findMany({ where: { schoolId, departmentId: { not: null } }, select: { membershipId: true, departmentId: true } }),
    // The students as 5.1.1 counts them.
    studentAid(schoolId, [year], { without: naacLevelsOut(p.kind === "AUTONOMOUS_COLLEGE") }),
  ]);
  const departmentOf = new Map(records.map((r) => [r.membershipId, r.departmentId]));
  const helped = aid[0];
  return {
    fundedDepartments: new Set(projects.filter((x) => (x.amountLakhs ?? 0) > 0).map((x) => x.departmentId ?? (x.facultyMembershipId && departmentOf.get(x.facultyMembershipId))).filter(Boolean)).size,
    teachersWithProjects: new Set(projects.flatMap((x) => [x.facultyMembershipId, ...readJsonArray<string>(x.facultyIdsJson ?? "[]")]).filter(Boolean)).size,
    helpedByGovernment: helped ? helped.government.size : null,
    helpedByOthers: helped ? new Set([...helped.institution, ...helped.other]).size : null,
    higherStudies: facts.higherStudies ?? null,
  };
}

/** The numbers a share is worked out from, by name; nothing for a plain number, which is the value itself. */
function numbersOf(row: AqarRow, facts: Facts, counts: Record<AqarCount, number | null>, say: SayWord): string {
  const spec = row.formula && FORMULAS[row.formula];
  if (!spec || (spec.inputs.length < 2 && !row.first)) return "";
  // Of an affiliated college's outgoing students those who passed are the ones counted (iqac-rules.ts PROGRESSION_PCT).
  const inputs = spec.inputs.map((k) => (k === "outgoing" && spec.extra?.includes("outgoingPassed") && facts.outgoingPassed !== undefined ? "outgoingPassed" : k));
  const read = [...(row.first ? [[row.first, counts[row.first]] as const] : []), ...inputs.map((k) => [k, facts[k] ?? null] as const)].filter(([k]) => k !== "windowYears");
  if (read.every(([, v]) => v === null)) return "";
  return read.map(([k, v]) => `${say.of(k)}: ${v === null ? say.word("notRecorded") : round2(v)}`).join("; ");
}

/** Every question of the form in its order: the records' own figure, else what was typed for this year, else what was written for the cycle. */
function answered(s: AqarSource, form: AqarFormCode, answers: Answers, counts: Record<AqarCount, number | null>, say: SayWord): { questions: Question[]; figures: Record<string, number>; /** The rows whose cell is a plain number. */ printed: Record<string, number> } {
  const printed: Record<string, number> = {};
  const named: Record<string, number> = { ...s.green.figures };
  const of = (code: string) => answers[answerKey(form, code)]?.text ?? "";
  const counted = (q: Pick<Question, "code" | "text" | "kind">, numbers: string, value: string): Question => {
    const answer = of(q.code);
    // A figure of the records stands, and what the college adds is said beside it.
    return { code: q.code, criterion: q.code.slice(0, 1), kind: q.kind, text: q.text, numbers, value: value || answer, answer, beside: Boolean(value && answer), fromCycle: false };
  };
  const rows = AQAR_FORMS[form].map((row): Question => {
    if (row.kind === "QlM") {
      const before = [...new Set((row.written ?? []).map((code) => s.written.get(code)).filter(Boolean))].join(" ");
      const answer = of(row.code);
      return { code: row.code, criterion: row.code.slice(0, 1), kind: "QlM", text: row.text, numbers: "", value: answer || before, answer, beside: false, fromCycle: !answer && Boolean(before) };
    }
    const worked = row.formula ? evaluate(row.formula, s.facts, s.list).value : row.count ? counts[row.count] : null;
    const amount = row.amount ? (s.facts[row.amount] ?? null) : null;
    const value = row.amount ? amount : worked;
    if (row.formula && value !== null) named[row.code] = value;
    const share = isShare(row) && worked !== null ? `${worked} %` : "";
    if (value !== null && !isShare(row)) printed[row.code] = value;
    const said = amount !== null ? `${round2(amount)}${share && ` (${share})`}` : row.amount || value === null ? "" : share || String(value);
    return counted(row, numbersOf(row, s.facts, counts, say), said);
  });
  const greens = s.green.rows(say).map((q): Question => {
    const answer = of(q.code);
    return q.kind === "QlM" ? { ...q, criterion: "7", numbers: "", value: answer || q.value, answer, beside: false, fromCycle: !answer && Boolean(q.value) } : counted(q, "", q.value);
  });
  const questions = [...rows, ...greens].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  return { questions, printed, figures: Object.fromEntries(questions.flatMap((q) => (q.code in named ? [[q.code, named[q.code]!]] : []))) };
}

/* The desk's doors -------------------------------------------------------------- */

/** The year asked for, else the last one that is over, which the report is for. */
async function yearAsked(schoolId: string, asked?: number): Promise<number> {
  const today = todayKey(await collegeZone(schoolId));
  const now = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 6 ? 1 : 0);
  if (asked !== undefined && asked > now) throw new RuleRefusal("iqac.countedRefuseYear", 422, undefined, "year");
  return asked ?? now - 1;
}
const returnOf = (schoolId: string, year: number) => ({ schoolId, kind: "AQAR" as const, year, departmentId: null });

/** What the college has typed for a year's report, and everything the report would print beside it today. */
export async function yearlyReport(ctx: ActiveContext, asked?: number): Promise<AqarView> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN", "PRINCIPAL"]);
  const year = await yearAsked(desk.schoolId, asked);
  const [{ worksheetLocked }, { yearlyParts }] = await Promise.all([import("./council-filings"), import("./iqac-filings")]);
  const [locked, parts, t] = await Promise.all([worksheetLocked(returnOf(desk.schoolId, year)), yearlyParts(desk.schoolId, year), getT()]);
  return { year, canEdit: desk.role !== "PRINCIPAL" && !locked, locked, ...parts.view(t) };
}

export async function saveYearlyReport(ctx: ActiveContext, input: z.infer<typeof aqarSaveSchema>): Promise<AqarView> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN"]);
  const year = await yearAsked(desk.schoolId, input.year);
  const [{ withOpenReturn }, { yearlyFormOf }] = await Promise.all([import("./council-filings"), import("./iqac-filings")]);
  const form = await formOf(desk.schoolId, ...(await yearlyFormOf(desk.schoolId, year)), year);
  const known = new Set([...AQAR_FORMS[form].map((r) => r.code), "7.1.2", "7.1.3", "7.1.4", "7.1.5", "7.1.7"]);
  for (const a of input.answers ?? []) {
    if (!known.has(a.code)) throw new AccessError("iqac.refuseNoYearlyQuestion", "NOT_FOUND");
    const words = wordsIn(a.text);
    if (words > AQAR_ANSWER_WORDS.most) throw new RuleRefusal("iqac.aqarRefuseWords", 422, { code: a.code, words, most: AQAR_ANSWER_WORDS.most }, `answer.${a.code}`);
  }
  const partA = input.partA ?? {};
  const policyWords = policyWordsOf(partA);
  if (policyWords > AQAR_POLICY_WORDS) throw new RuleRefusal("iqac.aqarRefusePolicyWords", 422, { words: policyWords, most: AQAR_POLICY_WORDS }, "policy");
  const today = todayKey(await collegeZone(desk.schoolId));
  if (partA.approvedBy && partA.approvedBy.on > today) throw new RuleRefusal("iqac.aqarRefuseFutureDay", 422, undefined, "approvedOn");
  if (partA.establishedOn && partA.establishedOn > today) throw new RuleRefusal("iqac.aqarRefuseFutureDay", 422, undefined, "establishedOn");
  // Under the lock of the year's return, as the councils' worksheets are saved: two people at once each keep their part,
  // and nothing is written once the report is with the principal, signed off or filed.
  const written = await withOpenReturn(returnOf(desk.schoolId, year), async (tx) => {
    const before = await tx.filingWorksheet.findUnique({ where: rowKey(desk.schoolId, year), select: { itemsJson: true } });
    const now = new Date();
    const held = readStored(before?.itemsJson);
    // A page left open undoes nobody else's words: what the writer saw must still be what is kept.
    const as = (part: AqarPartA, key: string) => JSON.stringify(part[key as keyof AqarPartA] ?? null);
    if (input.was && Object.keys(partA).some((key) => as(held.partA, key) !== as(input.was!, key) && as(held.partA, key) !== as(partA, key))) throw new RuleRefusal("iqac.aqarRefuseChanged", 409);
    if ((input.answers ?? []).some((a) => { const kept = held.answers[answerKey(form, a.code)]?.text ?? ""; return a.was !== undefined && kept !== a.was && kept !== a.text; })) throw new RuleRefusal("iqac.aqarRefuseChanged", 409);
    const answers = { ...held.answers };
    const changed = (input.answers ?? []).filter((a) => (answers[answerKey(form, a.code)]?.text ?? "") !== a.text);
    for (const a of changed) {
      if (a.text) answers[answerKey(form, a.code)] = { text: a.text, byUserId: desk.userId, at: now.toISOString() };
      else delete answers[answerKey(form, a.code)];
    }
    const itemsJson = JSON.stringify({ partA: { ...held.partA, ...partA }, answers });
    // Saved again with nothing changed, the answers keep their hour: a report made from them is not behind them.
    if (itemsJson === JSON.stringify(held)) return false;
    await tx.filingWorksheet.upsert({ where: rowKey(desk.schoolId, year), create: { schoolId: desk.schoolId, kind: AQAR_PART_A_KIND, year, departmentId: "", itemsJson, updatedAt: now, updatedByUserId: desk.userId }, update: { itemsJson, updatedAt: now, updatedByUserId: desk.userId } });
    return true;
  });
  if (written) await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.aqar.save", targetType: "FilingWorksheet", targetId: `${AQAR_PART_A_KIND}:${year}`, meta: { year, parts: Object.keys(partA), codes: (input.answers ?? []).map((a) => a.code) } });
  return yearlyReport(ctx, year);
}
