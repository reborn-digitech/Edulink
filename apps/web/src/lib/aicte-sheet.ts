import "server-only";
import {
  AICTE_FEW_ADMISSIONS,
  AICTE_FEWER_TEACHERS,
  AICTE_FEWEST_COMPUTERS,
  approvalStanding,
  aicteComputersNeeded,
  aicteFewAdmissions,
  aicteNormsCover,
  aicteStudentsPerComputer,
  aicteTeacherNorm,
  COUNCIL_NORM_SOURCES,
  PROGRAMME_LEVELS,
  type AicteField,
  type AictePoints,
  type AicteSheet,
  type ApprovalStandingView,
  type StreamCode,
} from "@edulink/contracts";
import { academicsSettings, aicteTeachers, departmentNeed, normProgrammes, SEATED_NOW } from "./academics";
import { aicteFieldOf } from "./academics-rules";
import { aicteTyped, apprenticeshipLine, longApprovalTests } from "./aicte-typed";
import { createPoint, tellNamed, type PointUnder } from "./approval-points";
import { sameTitle } from "./approval-reminders";
import { approvedSeats } from "./approval-seats";
import { approvals, sessionLabel } from "./approvals";
import { audit } from "./audit";
import { collegeDesk } from "./college-office";
import type { Role } from "./constants";
import { toCsv } from "./csv";
import { formatDateKey, todayKey } from "./dates";
import { db } from "./db";
import type { ExportFile } from "./export-file";
import type { Locale } from "./i18n/locales";
import { translator, type Translate, type TranslationKey } from "./i18n/dictionary";
import { getLocale, getT } from "./i18n/server";
import { readEntered } from "./iqac-facts/entered";
import { admissionsOf } from "./iqac-facts/seats";
import type { FilingDocument } from "./iqac-filings";
import { daySpan, isFullTime, onRolls, rollOf, serviceIn, sessionsOf, staffDay, teachersOfYear, yearSpan, type StaffPerson } from "./on-the-rolls";
import { roomsAgainstCouncil } from "./room-norms";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { streamsOf } from "./streams";
import { countAgainst, isVisiting, teachersThere } from "./teachers-there";
import { formatPaise } from "@edulink/i18n";
import { roomKindLabel } from "@/components/academics/parts";

/**
 * THE WORKING SHEET FOR AICTE (24 Dec 2026): what the council asks of one session beside what the college's records hold,
 * worked out each time it is opened and kept nowhere. It is the college's own reckoning and no form of the council's.
 *
 * It holds no number of its own. The papers and the seats are the register's (approvals.ts, approval-seats.ts), the
 * admitted admissionsOf's, the teachers asked aicteTeachers' and departmentNeed's, which the load page reads too, the
 * teachers there teachers-there.ts's, which the load page counts by too, the computers the figure the quality desk types, and every norm council-norms.ts's.
 * Since 29 December 2026 the rooms are room-norms.ts's, which the rooms page counts by too, and what the college types for
 * the session (its books, a charge, a penalty) and the tests for an approval of three years are aicte-typed.ts's.
 * The page, the door, the PDF and the spreadsheet are this one answer.
 *
 * WHO. The office and the quality coordinator make points of what is short; the principal reads; nobody else, and no school.
 */
type Tx = typeof db;
const READ: readonly Role[] = ["ADMIN", "IQAC", "PRINCIPAL"];
const WRITE: readonly Role[] = ["ADMIN", "IQAC"];
const RANKS = [["professor", "PROFESSOR"], ["associate", "ASSOCIATE_PROFESSOR"], ["assistant", "ASSISTANT_PROFESSOR"]] as const;
/** How far back the years of few admissions are looked for. */
const YEARS_BACK = 9;

const sum = (xs: readonly number[]) => xs.reduce((a, x) => a + x, 0);
const times = <T,>(rows: readonly T[], key: (row: T) => string): Map<string, number> => rows.reduce((m, r) => m.set(key(r), (m.get(key(r)) ?? 0) + 1), new Map<string, number>());
const percentOf = (part: number, whole: number) => (whole > 0 ? Math.round((part * 1000) / whole) / 10 : null);
const sessionOn = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 6 ? 1 : 0);

export async function aicteSheet(ctx: ActiveContext, asked: { session?: number } = {}): Promise<AicteSheet> {
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  return sheetIn(ctx, asked.session, t, locale);
}

async function sheetIn(ctx: ActiveContext, asked: number | undefined, t: Translate, locale: Locale): Promise<AicteSheet> {
  const desk = await collegeDesk(ctx, READ);
  const { schoolId } = desk;
  const register = await approvals(ctx, asked === undefined ? {} : { session: asked });
  const session = register.session;
  const [{ timezone: zone }, all, letters] = await Promise.all([
    db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } }),
    normProgrammes(schoolId, true),
    db.collegeApproval.findMany({ where: { schoolId, state: { not: "WITHDRAWN" }, kind: { in: ["COUNCIL_YEARLY", "STRUCTURAL"] } }, select: { id: true, kind: true, body: true, state: true, title: true, letterDate: true, fromSession: true, toSession: true, validUntil: true, appliedOn: true, applicationNumber: true } }),
  ]);
  const today = todayKey(zone);
  // The register's own list of the session, but for this session and later ones without the programmes closed since, as the load page has it.
  const listed = new Set(register.courses.map((c) => c.programmeId));
  const running = all.filter((p) => listed.has(p.id) && (session < sessionOn(today) || !p.archivedAt));
  const mine = running.filter((p) => p.regulator === "AICTE");

  const council = approvalStanding(letters, "COUNCIL_YEARLY", "AICTE", session, today);
  const papers = papersOf(register.expected, letters, session, today);
  const { courses, notCompared } = await coursesOf(schoolId, zone, session, mine, register.courses);
  const students = await studentsIn(schoolId, zone, session, today);
  const { departments, teachers } = await teachersOf(schoolId, zone, session, all, running, students);
  const computers = await computersOf(schoolId, session, mine, students);
  const typed = await aicteTyped(schoolId, session);
  const [rooms, longApproval, apprenticeship, streams] = await Promise.all([roomsOf(schoolId, session), mine.length ? longApprovalTests(schoolId, zone, session, typed, t, locale) : [], apprenticeshipLine(schoolId, t, locale), streamsOf(schoolId)]);
  const sheet: Omit<AicteSheet, "shortfalls"> = {
    session,
    sessions: register.sessions,
    underAicte: mine.length > 0,
    normsCover: aicteNormsCover(session),
    approval: register.expected.find((e) => e.kind === "COUNCIL_YEARLY" && e.body === "AICTE") ?? null,
    standsUnder: council.application?.id ?? council.letter?.id ?? null,
    papers,
    courses,
    notCompared,
    departments,
    teachers,
    computers,
    canWrite: WRITE.includes(desk.role),
    applicationNumber: letters.find((l) => l.id === council.application?.id)?.applicationNumber ?? letters.find((l) => l.id === council.letter?.id)?.applicationNumber ?? null,
    rooms,
    typed,
    longApproval,
    apprenticeship,
  };
  if (!sheet.underAicte) return { ...sheet, papers: [], rooms: null, shortfalls: [] };
  const open = await db.collegeApprovalPoint.findMany({ where: { schoolId, kind: "SHORTFALL", closedOn: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, text: true } });
  return { ...sheet, shortfalls: shortfallsOf(sheet, t, locale, streams).map(({ code, subject, detail, subjects }) => ({ code, text: `${subject}: ${detail}`, pointId: open.find((p) => isOf(p.text, subjects))?.id ?? null })) };
}

/* ------------------------------------------------------------------- rooms */

/** What the rooms page counts, without its programme by programme lines; null where the college has no room on record, as nothing is then known to be short. */
async function roomsOf(schoolId: string, session: number): Promise<NonNullable<AicteSheet["rooms"]> | null> {
  const rows = await db.room.findMany({ where: { schoolId }, select: { kind: true, areaSqm: true, departmentId: true, projector: true } });
  const council = rows.length ? await roomsAgainstCouncil(schoolId, session, rows) : null;
  if (!council?.kinds.length) return null;
  return {
    kinds: council.kinds.map(({ kind, asked, there, largeEnough, notMeasured, toMeasure, short }) => ({ kind, asked, there, largeEnough, notMeasured, toMeasure, short })),
    areas: council.areas.map(({ kind, askedSqm, measuredSqm, notMeasured, shortSqm }) => ({ kind, askedSqm, measuredSqm, notMeasured, shortSqm })),
  };
}

/* ------------------------------------------------------------------ papers */

type Letter = { id: string; kind: string; body: string; state: string; title: string; letterDate: string | null; fromSession: number | null; toSession: number | null; validUntil: string | null; appliedOn: string | null };
/**
 * The papers of Annexure 2.1 that the register keeps by kind: the fire and the occupancy certificates, a line for each
 * building as the register has them, and the structural one, which only an old building needs.
 */
function papersOf(expected: readonly ApprovalStandingView[], letters: readonly Letter[], session: number, today: string): AicteSheet["papers"] {
  const structural = letters.filter((l) => l.kind === "STRUCTURAL");
  const names = structural.map((l) => l.title).filter((x, i, all) => all.findIndex((y) => sameTitle(x, y)) === i);
  return [
    ...expected.filter((e) => e.kind === "FIRE_SAFETY" || e.kind === "OCCUPANCY").map((e) => ({ ...e, onlyOld: false })),
    ...(names.length ? names : [""]).map((title) => {
      const s = approvalStanding(structural.filter((l) => sameTitle(l.title, title)), "STRUCTURAL", null, session, today);
      return { kind: "STRUCTURAL", body: null, standing: s.standing, letterId: s.letter?.id ?? s.application?.id ?? null, title, endsOn: s.endsOn, daysLeft: s.daysLeft, appliedOn: s.appliedOn, usualDays: [], onlyOld: true };
    }),
  ];
}
/** A paper by its kind, and by its name too where several of the kind stand in the list. */
const paperName = (papers: AicteSheet["papers"], p: AicteSheet["papers"][number], t: Translate) => [t(`approvals.kind.${p.kind}` as TranslationKey), papers.filter((x) => x.kind === p.kind).length > 1 ? p.title : ""].filter(Boolean).join(", ");

/* ------------------------------------------------------------------- seats */

type Programme = Awaited<ReturnType<typeof normProgrammes>>[number];
/** A kind of course can be in AICTE's table and this level of it not: a diploma in management has no row. */
const hasNorm = (p: Programme) => {
  const field = aicteFieldOf(p);
  const level = PROGRAMME_LEVELS.find((l) => l === p.level);
  return Boolean(field && level && aicteTeacherNorm(field, level));
};
async function coursesOf(schoolId: string, zone: string, session: number, mine: readonly Programme[], rows: Awaited<ReturnType<typeof approvals>>["courses"]): Promise<Pick<AicteSheet, "courses" | "notCompared">> {
  if (!mine.length) return { courses: [], notCompared: [] };
  const years = Array.from({ length: YEARS_BACK + 1 }, (_, i) => session - i);
  const [seatsIn, admissions, beyond] = await Promise.all([
    approvedSeats(schoolId),
    admissionsOf(schoolId, years, zone),
    db.collegeApplication.findMany({ where: { schoolId, status: "ADMITTED", supernumeraryAt: { not: null }, round: { intakeYear: session } }, select: { programmeId: true } }),
  ]);
  const now = sessionOn(todayKey(zone));
  const admittedIn = times(admissions, (a) => `${a.programmeId}|${a.year}`);
  const supernumerary = times(beyond, (a) => a.programmeId);
  const courses = mine.map((p) => {
    const row = rows.find((c) => c.programmeId === p.id)!;
    // A year with nobody on record is a year not entered, as in the teachers' three years: it ends the run and counts for nothing.
    const few = (year: number) => {
      const admitted = admittedIn.get(`${p.id}|${year}`) ?? 0;
      return admitted > 0 && aicteFewAdmissions(admitted, seatsIn(p, year).seats);
    };
    // A session under way or still to come may have admitted nobody yet: it is passed over, as the page's note says.
    let year = session;
    while (year >= now && !admittedIn.has(`${p.id}|${year}`)) year -= 1;
    const from = year;
    while (year >= session - YEARS_BACK && few(year)) year -= 1;
    return { programmeId: p.id, code: p.code, name: p.name, seats: row.seats === 0 && row.seatsFrom === "typed" ? null : row.seats, seatsFrom: row.seatsFrom, missing: row.missing, admitted: row.admitted, supernumerary: supernumerary.get(p.id) ?? 0, percent: row.admitted > 0 ? percentOf(row.admitted, row.seats) : null, few: few(session), fewYears: from - year };
  });
  return { courses: courses.sort((a, b) => a.code.localeCompare(b.code)), notCompared: mine.filter((p) => !hasNorm(p)).map((p) => ({ code: p.code, name: p.name })) };
}

/** The students of each programme: those seated today for this session and a later one, as the load page counts them; for a session gone by, those on its rolls on 31 December. */
async function studentsIn(schoolId: string, zone: string, session: number, today: string): Promise<Map<string, number>> {
  if (session >= sessionOn(today)) return new Map((await db.studentProgramme.groupBy({ by: ["programmeId"], where: { schoolId, ...SEATED_NOW }, _count: { _all: true } })).map((r) => [r.programmeId, r._count._all]));
  const span = daySpan(staffDay(session, today));
  return times((await rollOf(schoolId, zone)).filter((s) => s.seat && onRolls(s, span)), (s) => s.seat!.programmeId);
}

/* ---------------------------------------------------------------- teachers */

async function teachersOf(schoolId: string, zone: string, session: number, all: readonly Programme[], running: readonly Programme[], students: ReadonlyMap<string, number>): Promise<Pick<AicteSheet, "departments" | "teachers">> {
  const [needs, settings, rows, there, sessions] = await Promise.all([
    aicteTeachers(schoolId, [...running], session),
    academicsSettings(schoolId),
    db.department.findMany({ where: { schoolId }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
    teachersThere(schoolId, session, zone),
    sessionsOf(schoolId, [session]),
  ]);
  const needOf = new Map(rows.flatMap((d) => { const need = departmentNeed(all.filter((p) => p.departmentId === d.id), needs, students, settings.studentsPerFaculty); return need ? [[d.id, need] as const] : []; }));
  const { teachers, departmentOf } = there;
  const withCourse = new Set(running.map((p) => p.departmentId));
  // The teachers of a department whose programmes are all of other councils are not AICTE's. Those of a department with no
  // programme at all are: the first year's mathematics and physics are taught from there.
  const ours = (p: StaffPerson) => { const d = departmentOf(p); return !d || needOf.has(d) || !withCourse.has(d); };
  const staff = teachers.filter(ours);
  const ranked = staff.filter((p) => !isVisiting(p));

  const asked = [...needOf.values()].flatMap((n) => n.asked);
  const { fullTime, visiting, visitingCounted, visitingPercent, counted } = countAgainst(there, staff, asked);
  const needed = sum([...needOf.values()].map((n) => n.needed));
  const at = (rank: string) => fullTime.filter((p) => p.designation === rank).length;
  const neededAt = (key: (typeof RANKS)[number][0]) => sum(asked.map((a) => a.byRank?.[key] ?? 0));
  const spare = Math.max(0, at("ASSOCIATE_PROFESSOR") - neededAt("associate"));
  const ranks = RANKS.map(([key, rank]) => {
    const missing = Math.max(0, neededAt(key) - at(rank));
    const standIn = rank === "PROFESSOR" ? Math.min(missing, spare) : 0;
    return { rank, needed: neededAt(key), there: at(rank), standIn, short: missing - standIn };
  });
  return {
    departments: rows.flatMap((d) => {
      const need = needOf.get(d.id);
      if (!need) return [];
      const courses = all.filter((p) => p.departmentId === d.id && needs.has(p.id)).map((p) => {
        const n = needs.get(p.id)!;
        const share = n.quarterFewer ? 100 - AICTE_FEWER_TEACHERS.percentFewer : 100;
        return { code: p.code, seatsByYear: n.seatsByYear, seats: n.seats, seatsPerTeacher: n.seatsPerTeacher, exact: Math.round((n.seats * share) / n.seatsPerTeacher) / 100, teachers: n.teachers, quarterFewer: n.quarterFewer, filledPercent: n.lastThreeYears ? percentOf(n.lastThreeYears.admitted, n.lastThreeYears.seats) : null };
      });
      return [{ departmentId: d.id, code: d.code, name: d.name, courses, others: need.others, needed: need.needed, there: countAgainst(there, staff.filter((p) => departmentOf(p) === d.id), need.asked).counted }];
    }),
    teachers: {
      needed,
      fullTime: fullTime.length,
      visiting,
      visitingCounted,
      visitingLeftOut: visiting - visitingCounted,
      visitingPercent,
      counted,
      short: Math.max(0, needed - counted),
      ranks,
      noRank: fullTime.filter((p) => !RANKS.some(([, rank]) => rank === p.designation)).length,
      partTime: ranked.filter((p) => !isFullTime(p)).length,
      takenOff: teachersOfYear(ranked, session).length - fullTime.length,
      unplaced: fullTime.filter((p) => { const d = departmentOf(p); return !d || !needOf.has(d); }).length,
      elsewhere: there.fullTimeOf(teachers.filter((p) => !ours(p))).length,
      principals: there.principals.map((p) => p.name),
      partOfYear: fullTime.flatMap((p) => { const { part, joined, left } = serviceIn(p, session, sessions.get(session)!.session); return part ? [{ name: p.name, joinedOn: joined, leftOn: left }] : []; }),
    },
  };
}

/* --------------------------------------------------------------- computers */

/** The platform keeps BCA and MCA in the management stream, whose numbers for teachers are theirs too; for computers an MCA asks more than an MBA, and only its name tells it apart. */
const computerField = (p: Programme): AicteField | null => (aicteFieldOf(p) === "MANAGEMENT" && /\bM\.?\s?C\.?\s?A\b|computer application/i.test(`${p.code} ${p.name}`) ? "COMPUTER_APPLICATIONS" : aicteFieldOf(p));
async function computersOf(schoolId: string, session: number, mine: readonly Programme[], students: ReadonlyMap<string, number>): Promise<AicteSheet["computers"]> {
  const courses = mine.flatMap((p) => {
    const field = computerField(p);
    const level = PROGRAMME_LEVELS.find((l) => l === p.level);
    const studentsPerComputer = field && level ? aicteStudentsPerComputer(field, level) : null;
    return field && level && studentsPerComputer ? [{ code: p.code, field, level, students: students.get(p.id) ?? 0, studentsPerComputer }] : [];
  });
  // The quality desk types it for a cycle: the latest one that had begun by the session and has a number.
  const cycles = await db.accreditationCycle.findMany({ where: { schoolId, windowFrom: { lte: yearSpan(session).to } }, orderBy: [{ windowTo: "desc" }, { createdAt: "desc" }], select: { windowFrom: true, windowTo: true, enteredJson: true } });
  const typed = cycles.map((c) => ({ ...c, computers: readEntered(c.enteredJson).COMPUTERS?.value ?? null })).find((c) => c.computers !== null);
  const needed = aicteComputersNeeded(courses).computers;
  return { needed, there: typed?.computers ?? null, typedFor: typed ? { from: typed.windowFrom, to: typed.windowTo } : null, short: typed ? Math.max(0, needed - typed.computers!) : null, students: sum(courses.map((c) => c.students)), courses: courses.map(({ code, students: n, studentsPerComputer }) => ({ code, students: n, studentsPerComputer })).sort((a, b) => a.code.localeCompare(b.code)) };
}

/* -------------------------------------------------------- what is short, and its points */

/** `subject` names the shortfall and does not change with its number; `subjects` is the same in every language, as a point is written in the language of whoever made it. */
type Shortfall = { code: string; subject: string; detail: string; subjects: string[] };
const EVERY = ["en", "hi", "mr"] as const satisfies readonly Locale[];
const isOf = (text: string, subjects: readonly string[]) => subjects.some((s) => text.startsWith(`${s}:`));

function shortfallsOf(sheet: Omit<AicteSheet, "shortfalls">, t: Translate, locale: Locale, streams: readonly StreamCode[]): Shortfall[] {
  const { teachers, computers } = sheet;
  const line = (code: string, what: (t: Translate) => string, detail: string): Shortfall => {
    const subject = (of: Translate) => of("aicteSheet.pointSubject", { session: sessionLabel(sheet.session), what: what(of) });
    return { code, subject: subject(t), detail, subjects: EVERY.map((l) => subject(translator(l, "COLLEGE"))) };
  };
  const papers = sheet.papers
    // A structural certificate nobody entered, or only planned, may be of a building that needs none.
    .filter((p) => p.standing !== "IN_FORCE" && !(p.onlyOld && (p.standing === "NOT_ON_FILE" || p.standing === "PLANNED")))
    .map((p) => line(["PAPER", p.kind, ...(sheet.papers.filter((x) => x.kind === p.kind).length > 1 ? [p.title] : [])].join(":"), (of) => paperName(sheet.papers, p, of), (p.standing === "ENDED" || p.standing === "ENDS_BEFORE") && p.endsOn ? t(p.standing === "ENDED" ? "aicteSheet.paperEnded" : "aicteSheet.paperEndsBefore", { date: formatDateKey(p.endsOn, { dateStyle: "medium" }, locale) }) : t(p.standing === "APPLIED" ? "aicteSheet.paperApplied" : "aicteSheet.paperMissing")));
  const ranks = teachers.ranks
    .filter((r) => r.short > 0)
    .map((r) => line(`RANK:${r.rank}`, (of) => of(`iqac.designation.${r.rank}` as TranslationKey), r.standIn ? t("aicteSheet.shortStandIn", { short: r.short, needed: r.needed, there: r.there, standIn: r.standIn }) : t("aicteSheet.shortOf", { short: r.short, needed: r.needed, there: r.there })));
  // What the ranks do not already say: teachers of a diploma, of other councils' programmes, or a rank not on record.
  const more = teachers.short - sum(teachers.ranks.map((r) => r.short));
  return [
    ...papers,
    ...ranks,
    ...(more > 0 ? [line("TEACHERS", (of) => of("aicteSheet.whatTeachers"), t("aicteSheet.shortTeachers", { short: more, needed: teachers.needed, there: teachers.counted }))] : []),
    ...(computers.short ? [line("COMPUTERS", (of) => of("aicteSheet.whatComputers"), t("aicteSheet.shortComputers", { short: computers.short, needed: computers.needed, there: computers.there! }))] : []),
    ...(sheet.rooms?.kinds ?? []).filter((k) => k.short > 0).map((k) => line(`ROOMS:${k.kind}`, (of) => of("aicteSheet.whatRooms", { kind: roomKindLabel(k.kind, of, streams) }), t(k.toMeasure > 0 ? "aicteSheet.shortRoomsMeasure" : "aicteSheet.shortRooms", { short: k.short, needed: k.asked, there: k.largeEnough, measure: k.toMeasure }))),
    ...(sheet.rooms?.areas ?? []).filter((a) => a.shortSqm).map((a) => line(`AREA:${a.kind}`, (of) => of("aicteSheet.whatArea", { kind: roomKindLabel(a.kind, of, streams) }), t("aicteSheet.shortArea", { short: a.shortSqm!, needed: a.askedSqm, there: a.measuredSqm }))),
  ];
}

/**
 * The shortfalls picked, as points under the letter, return or visit named. They are worked out again here, so a line that
 * is no longer short is refused. One that is an open point already, under whatever letter, on whatever day and with
 * whatever number it was made, stays as it is, as the page shows it: pressed twice, or by two people at once who chose
 * different letters, it is one point. So the lock and the look are the college's and not the letter's.
 */
export async function aictePoints(ctx: ActiveContext, input: AictePoints): Promise<{ added: number; standing: number }> {
  const desk = await collegeDesk(ctx, WRITE);
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const sheet = await sheetIn(ctx, input.session, t, locale);
  const short = new Map(sheet.underAicte ? shortfallsOf(sheet, t, locale, await streamsOf(desk.schoolId)).map((s) => [s.code, s]) : []);
  const picked = [...new Set(input.codes)].map((code) => short.get(code));
  if (picked.some((s) => !s)) throw new RuleRefusal("aicteSheet.refuseGone", 409);
  const under: PointUnder = input.approvalId ? { approvalId: input.approvalId } : input.filingId ? { filingId: input.filingId } : { visitId: input.visitId! };
  const receivedOn = todayKey((await db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { timezone: true } })).timezone);
  const made = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`aicte-points:${desk.schoolId}`}))`;
    const open = await tx.collegeApprovalPoint.findMany({ where: { schoolId: desk.schoolId, kind: "SHORTFALL", closedOn: null }, select: { text: true } });
    const ids: string[] = [];
    for (const s of picked) {
      if (open.some((p) => isOf(p.text, s!.subjects))) continue;
      ids.push((await createPoint(tx, desk, under, { kind: "SHORTFALL", text: `${s!.subject}: ${s!.detail}`, receivedOn, dueOn: input.dueOn, ownerMembershipId: input.ownerMembershipId })).id);
    }
    return ids;
  });
  if (input.ownerMembershipId && made.length) await tellNamed(desk.schoolId, made);
  return { added: made.length, standing: picked.length - made.length };
}

/* ------------------------------------------------- the PDF and the spreadsheet */

type Line = { part: string; item: string; asked: string | number; there: string | number; short: string | number; remark: string };
/** The words of a department's or a programme's sums, which the page prints too. */
export function needWords(t: Translate, c: AicteSheet["departments"][number]["courses"][number]): string {
  const seats = new Set(c.seatsByYear.map((y) => y.seats)).size > 1 ? `${c.seatsByYear.map((y) => y.seats).join(" + ")} = ${c.seats}` : String(c.seats);
  const how = c.exact === c.teachers ? t("aicteSheet.needLine", { code: c.code, seats, norm: c.seatsPerTeacher, teachers: c.teachers }) : t("aicteSheet.needLineRounded", { code: c.code, seats, norm: c.seatsPerTeacher, exact: c.exact, teachers: c.teachers });
  const why = c.quarterFewer ? t("aicteSheet.quarterFewer", { percent: c.filledPercent ?? 0 }) : c.quarterFewer === null ? t("aicteSheet.admissionsNotKnown") : "";
  return [how, why].filter(Boolean).join(" ");
}
export const serviceWords = (t: Translate, p: AicteSheet["teachers"]["partOfYear"][number], day: (key: string) => string) => [p.joinedOn ? t("aicteSheet.joined", { date: day(p.joinedOn) }) : null, p.leftOn ? t("aicteSheet.left", { date: day(p.leftOn) }) : null].filter(Boolean).join(", ");
/** One kind of room in words, for the page and the files: what is short, what must be measured first, or that it is enough. */
export const roomWords = (t: Translate, k: { short: number; toMeasure: number }): string => [k.short ? t("collegeRooms.short", { n: k.short }) : "", k.toMeasure ? t("collegeRooms.toMeasure", { n: k.toMeasure }) : ""].filter(Boolean).join("; ") || t("collegeRooms.enough");
export const areaWords = (t: Translate, a: { shortSqm: number | null }): string => (a.shortSqm === null ? t("collegeRooms.areaUnknown") : a.shortSqm > 0 ? t("collegeRooms.shortArea", { n: a.shortSqm }) : t("collegeRooms.enough"));
/** The library as typed: a number nobody typed is not printed. */
export const bookLines = (t: Translate, s: Pick<AicteSheet, "typed">): { label: string; n: number }[] => (["titles", "volumes", "journals", "eJournals"] as const).flatMap((k) => { const n = s.typed?.books?.[k]; return n === undefined ? [] : [{ label: t(`aicteSheet.book.${k}`), n }]; });
/** The charge and the penalty of the session, each as one sentence. */
export const moneyLines = (t: Translate, s: Pick<AicteSheet, "typed">, day: (key: string) => string, locale: Locale): { part: "charge" | "penalty"; text: string }[] =>
  (["charge", "penalty"] as const).flatMap((part) => {
    const m = s.typed?.[part];
    if (!m) return [];
    return [{ part, text: [t(`aicteSheet.${part}Line`, { amount: formatPaise(m.amountPaise, locale) }), m.reference ? t("aicteSheet.moneyReference", { reference: m.reference }) : t("aicteSheet.moneyNoReference"), m.paidOn ? t("aicteSheet.moneyPaid", { date: day(m.paidOn) }) : t("aicteSheet.moneyNotPaid"), "reason" in m ? t("aicteSheet.penaltyReason", { reason: String(m.reason) }) : ""].filter(Boolean).join(" ") }];
  });
export const testWords = (t: Translate, met: boolean | null): string => t(met === null ? "aicteSheet.testUnknown" : met ? "aicteSheet.testMet" : "aicteSheet.testNotMet");
/** AICTE's own approval and then the papers it asks for, each with its name: the page's list and the files'. */
export const paperLines = (t: Translate, s: Pick<AicteSheet, "session" | "approval" | "papers">) => [...(s.approval ? [{ ...s.approval, onlyOld: false, name: t("aicteSheet.approvalLine", { session: sessionLabel(s.session) }) }] : []), ...s.papers.map((p) => ({ ...p, name: paperName(s.papers, p, t) }))];
/** The lines under the table of ranks: who counts, who does not, and how many. */
export function teacherNotes(t: Translate, sheet: Pick<AicteSheet, "session" | "teachers">): string[] {
  const { teachers: x } = sheet;
  const standIn = sum(x.ranks.map((r) => r.standIn));
  return [
    ...(x.visiting ? [t("aicteSheet.visitingLine", { counted: x.visitingCounted, all: x.visiting, percent: x.visitingPercent, left: x.visitingLeftOut })] : []),
    ...(standIn ? [t("aicteSheet.standInLine", { n: standIn })] : []),
    ...(x.noRank ? [t("aicteSheet.noRankLine", { n: x.noRank })] : []),
    ...(x.unplaced ? [t("aicteSheet.unplacedLine", { n: x.unplaced })] : []),
    ...(x.elsewhere ? [t("aicteSheet.elsewhereLine", { n: x.elsewhere })] : []),
    ...(x.partTime ? [t("aicteSheet.partTimeLine", { n: x.partTime })] : []),
    ...(x.takenOff ? [t("aicteSheet.takenOffLine", { n: x.takenOff })] : []),
    x.principals.length ? t("aicteSheet.principalLine", { names: x.principals.join(", ") }) : t("aicteSheet.principalNone", { session: sessionLabel(sheet.session) }),
  ];
}

function linesOf(sheet: AicteSheet, t: Translate, locale: Locale, streams: readonly StreamCode[]): Line[] {
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const line = (part: string, item: string, more: Partial<Line> = {}): Line => ({ part, item, asked: "", there: "", short: "", remark: "", ...more });
  const { teachers, computers } = sheet;
  const [papers, seats, staff, departments, machines, short] = (["papersTitle", "seatsTitle", "teachersTitle", "departmentsTitle", "computersTitle", "shortTitle"] as const).map((k) => t(`aicteSheet.${k}`)) as [string, string, string, string, string, string];
  return [
    ...paperLines(t, sheet).map((p) => line(papers, p.name, { there: t(`approvals.standing.${p.standing}` as TranslationKey), remark: [p.endsOn ? t(p.standing === "ENDED" ? "approvals.ended" : "approvals.ends", { date: day(p.endsOn) }) : "", p.onlyOld ? t("aicteSheet.onlyOld") : ""].filter(Boolean).join(". ") })),
    ...sheet.courses.map((c) =>
      line(seats, `${c.name} (${c.code})`, {
        asked: c.seats ?? t("approvals.noLimit"),
        there: c.admitted,
        remark: [c.percent === null ? "" : `${t("aicteSheet.colFilled")}: ${c.percent} %`, c.supernumerary ? `${t("aicteSheet.colSupernumerary")}: ${c.supernumerary}` : "", c.fewYears ? `${t("aicteSheet.colFewYears", { percent: AICTE_FEW_ADMISSIONS.belowPercent })}: ${c.fewYears}` : "", c.missing.length ? t("approvals.missing", { bodies: c.missing.map((b) => t(`approvals.body.${b}` as TranslationKey)).join(", ") }) : ""].filter(Boolean).join("; "),
      }),
    ),
    ...(sheet.notCompared.length ? [line(seats, notComparedWords(t, sheet))] : []),
    ...(teachers.needed
      ? [
          ...teachers.ranks.map((r) => line(staff, t(`iqac.designation.${r.rank}` as TranslationKey), { asked: r.needed, there: r.there, short: r.short })),
          line(staff, t("aicteSheet.allTeachers"), { asked: teachers.needed, there: teachers.counted, short: teachers.short }),
          ...teacherNotes(t, sheet).map((note) => line(staff, note)),
          ...teachers.partOfYear.map((p) => line(staff, p.name, { remark: `${t("aicteSheet.partYearTitle")}: ${serviceWords(t, p, day)}` })),
        ]
      : [line(staff, t("aicteSheet.teachersNone"))]),
    ...sheet.departments.map((d) => line(departments, d.name, { asked: d.needed, there: d.there, remark: [...d.courses.map((c) => needWords(t, c)), d.others ? t("aicteSheet.othersLine", { n: d.others }) : ""].filter(Boolean).join(" ") })),
    ...computers.courses.map((c) => line(machines, t("aicteSheet.studentsLine", { code: c.code, students: c.students, per: c.studentsPerComputer }))),
    line(machines, t("aicteSheet.computersAll"), { asked: computers.needed, there: computers.there ?? t("aicteSheet.notTyped"), short: computers.short ?? "", remark: computersFrom(t, computers) }),
    ...(sheet.rooms
      ? [
          ...sheet.rooms.kinds.map((k) => line(t("aicteSheet.roomsTitle"), roomKindLabel(k.kind, t, streams), { asked: k.asked, there: k.there, short: k.short, remark: [k.there ? t("aicteSheet.largeEnough", { n: k.largeEnough }) : "", k.toMeasure ? t("collegeRooms.toMeasure", { n: k.toMeasure }) : ""].filter(Boolean).join("; ") })),
          ...sheet.rooms.areas.map((a) => line(t("aicteSheet.roomsTitle"), `${roomKindLabel(a.kind, t, streams)} (${t("aicteSheet.sqm")})`, { asked: a.askedSqm, there: a.measuredSqm > 0 ? a.measuredSqm : "–", short: a.shortSqm ?? "", remark: a.shortSqm === null ? t("collegeRooms.areaUnknown") : "" })),
        ]
      : [line(t("aicteSheet.roomsTitle"), t("aicteSheet.roomsNone"))]),
    ...(bookLines(t, sheet).length ? bookLines(t, sheet).map((b) => line(t("aicteSheet.booksTitle"), b.label, { there: b.n })) : [line(t("aicteSheet.booksTitle"), t("aicteSheet.booksNone"))]),
    ...(sheet.applicationNumber ? [line(t("aicteSheet.moneyTitle"), t("aicteSheet.applicationLine", { number: sheet.applicationNumber }))] : []),
    ...moneyLines(t, sheet, day, locale).map((m) => line(t("aicteSheet.moneyTitle"), m.text)),
    ...(sheet.longApproval ?? []).map((x) => line(t("aicteSheet.longTitle"), t(`aicteSheet.test.${x.code}` as TranslationKey), { there: testWords(t, x.met), remark: x.text })),
    ...(sheet.apprenticeship ? [line(t("aicteSheet.apprenticeTitle"), sheet.apprenticeship.text)] : []),
    ...(sheet.shortfalls.length ? sheet.shortfalls.map((s) => line(short, s.text)) : [line(short, t("aicteSheet.shortNone"))]),
  ];
}
export const notComparedWords = (t: Translate, sheet: Pick<AicteSheet, "notCompared">) => t("aicteSheet.notCompared", { courses: sheet.notCompared.map((c) => c.code).join(", ") });
export const computersFrom = (t: Translate, c: AicteSheet["computers"]) => (c.typedFor ? t("aicteSheet.typedFor", { from: sessionLabel(Number(c.typedFor.from.slice(0, 4))), to: sessionLabel(sessionOn(c.typedFor.to)) }) : t("aicteSheet.computersNone"));
/** Whose numbers these are, and whether they are of the session. */
export const editionWords = (t: Translate, sheet: Pick<AicteSheet, "session" | "normsCover">): string[] => [t("aicteSheet.edition", { edition: COUNCIL_NORM_SOURCES.AICTE_HANDBOOK.title }), ...(sheet.normsCover ? [] : [t("aicteSheet.editionOld", { session: sessionLabel(sheet.session) })])];
export const computersNote = (t: Translate) => t("aicteSheet.computersBody", { least: AICTE_FEWEST_COMPUTERS.college, laboratory: AICTE_FEWEST_COMPUTERS.departmentLaboratory });

/** The sentences that on the page tell the desk what to type or where to enter it. On paper each says only what is so (`aicteSheet.paper`). */
const SAID_ON_PAPER = ["intro", "editionOld", "computersNone", "notTyped", "booksNone", "testRankNone", "testRankOld", "testAutonomy"] as const;
const onPaper = (t: Translate): Translate => {
  const own = new Map<TranslationKey, TranslationKey>(SAID_ON_PAPER.map((k) => [`aicteSheet.${k}`, `aicteSheet.paper.${k}`]));
  return (key, vars) => t(own.get(key) ?? key, vars);
};

/** The PDF is in English, as the platform's other papers about a council are; the spreadsheet in the reader's language. */
export async function aicteSheetFile(ctx: ActiveContext, asked: { session?: number; format: "pdf" | "csv" | "xlsx" }): Promise<{ pdf: Buffer; filename: string } | ExportFile> {
  const [said, locale] = asked.format === "pdf" ? [translator("en", "COLLEGE"), "en" as const] : await Promise.all([getT(), getLocale()]);
  const t = onPaper(said);
  const sheet = await sheetIn(ctx, asked.session, t, locale);
  const lines = sheet.underAicte ? linesOf(sheet, t, locale, await streamsOf(ctx.schoolId)) : [{ part: t("aicteSheet.seatsTitle"), item: t("aicteSheet.noneTitle", { session: sessionLabel(sheet.session) }), asked: "", there: "", short: "", remark: "" }];
  const heads = [t("aicteSheet.colItem"), t("aicteSheet.colAskedOrApproved"), t("aicteSheet.colThere"), t("aicteSheet.colShort")];
  const name = `working-sheet-aicte-${sessionLabel(sheet.session)}`;
  await audit({ schoolId: ctx.schoolId!, actorUserId: ctx.user.id, action: "approvals.aicteSheet", targetType: "School", targetId: ctx.schoolId!, meta: { session: sheet.session, format: asked.format } });
  if (asked.format !== "pdf") {
    const headers = [t("aicteSheet.colPart"), ...heads, t("aicteSheet.colRemark")];
    const first = [t("aicteSheet.title"), [t("aicteSheet.docFooter"), ...editionWords(t, sheet)].join(" "), "", "", "", ""];
    const rows = [first, ...lines.map((l) => [l.part, l.item, l.asked, l.there, l.short, l.remark])];
    // The byte-order mark is what makes Excel read Hindi and Marathi words as they are written.
    return { filename: `${name}.csv`, csv: `\uFEFF${toCsv(rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i]]))), headers)}` };
  }
  const { renderFilingPdf } = await import("./iqac-pdf");
  const school = (await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId! }, select: { name: true } })).name;
  return { filename: `${name}.pdf`, pdf: await renderFilingPdf(documentOf(sheet, lines, heads, school, t)) };
}

export function documentOf(sheet: AicteSheet, lines: readonly Line[], heads: string[], school: string, t: Translate): FilingDocument {
  const parts = [...new Set(lines.map((l) => l.part))];
  return {
    title: t("aicteSheet.title"),
    subtitle: `${school} · ${sessionLabel(sheet.session)}`,
    school,
    sections: [
      { heading: t("aicteSheet.docFrom"), paragraphs: [t("aicteSheet.intro"), ...editionWords(t, sheet)] },
      ...parts.map((part) => ({
        heading: part,
        table: { head: heads, wide: 0, rows: lines.filter((l) => l.part === part).map((l) => [l.remark ? `${l.item}\n${l.remark}` : l.item, l.asked, l.there, l.short]) },
        ...(part === t("aicteSheet.computersTitle") ? { paragraphs: [computersNote(t)] } : part === t("aicteSheet.papersTitle") ? { paragraphs: [t("aicteSheet.papersBody")] } : {}),
      })),
    ],
    footer: t("aicteSheet.docFooter"),
  };
}
