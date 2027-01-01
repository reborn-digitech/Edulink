import "server-only";
import {
  APPROVAL_BODIES,
  APPROVAL_BODIES_OF,
  APPROVAL_FILE_PURPOSE,
  APPROVAL_KINDS_WITH_COURSES,
  APPROVALS_SHOWN,
  YEARLY_APPROVAL_KINDS,
  approvalStanding,
  letterCovers,
  usualDays,
  type Approval,
  type ApprovalBody,
  type ApprovalKind,
  type Approvals,
  type ApprovalSave,
  type ApprovalStandingView,
} from "@edulink/contracts";
import { AccessError } from "./access-error";
import { lettersToChase, sameTitle } from "./approval-reminders";
import { approvedSeats } from "./approval-seats";
import { audit } from "./audit";
import { collegeDesk, type Desk } from "./college-office";
import type { Role } from "./constants";
import { toCsv } from "./csv";
import { todayKey } from "./dates";
import { db } from "./db";
import { apprenticeshipLine } from "./aicte-typed";
import type { ExportFile } from "./export-file";
import { takeOwnUpload } from "./fresh-file";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import { getLocale, getT } from "./i18n/server";
import { yearEnd } from "./iqac-facts/context";
import { seatYears } from "./iqac-facts/seats";
import { RuleRefusal } from "./rule-refusal";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";

/**
 * THE APPROVALS REGISTER (24 Dec 2026): a college's letters, certificates and applications, each with its sessions, its
 * seats and its paper. The office and the quality coordinator write, the principal reads, nobody else opens it; it hangs
 * on no module, and a school has none.
 *
 * What stands for a session is `approvalStanding` of the contracts and nothing of this file's own. A letter that leaves a
 * course out says nothing of it: 0 is typed for a course that may admit nobody. Nothing here changes an admission: where
 * more were admitted than a letter allows, the page says so and everybody stays. A wrong entry is withdrawn with a
 * reason and never deleted. No student's details belong in it.
 */
type Tx = typeof db;
const READ: readonly Role[] = ["ADMIN", "IQAC", "PRINCIPAL"];
const WRITE: readonly Role[] = ["ADMIN", "IQAC"];

/** The session a day falls in, June to May, by the year it begins in. */
const sessionOn = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 6 ? 1 : 0);
export const sessionLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
/** The words of a coded value; the lists and the dictionaries are held together by tests/gap-letters.test.ts. */
const word = (t: Translate, group: "kind" | "body" | "purpose" | "state", code: string) => t(`approvals.${group}.${code}` as TranslationKey);

const LETTER = {
  id: true, kind: true, body: true, purpose: true, state: true, title: true, applicationNumber: true, appliedOn: true, letterNumber: true, letterDate: true,
  fromSession: true, toSession: true, validUntil: true, fileId: true, note: true, withdrawnReason: true,
  seats: { select: { programmeId: true, seats: true, programme: { select: { code: true, name: true } } } },
} as const;
const readLetters = (schoolId: string) => db.collegeApproval.findMany({ where: { schoolId }, select: LETTER });
type Letter = Awaited<ReturnType<typeof readLetters>>[number];

const DAY = 86_400_000;
const daysTo = (day: string, today: string) => Math.round((Date.parse(day) - Date.parse(today)) / DAY);

function letterView(l: Letter, today: string, openPoints: number): Approval {
  return {
    id: l.id, kind: l.kind, body: l.body, purpose: l.purpose, state: l.state, title: l.title, applicationNumber: l.applicationNumber, appliedOn: l.appliedOn,
    letterNumber: l.letterNumber, letterDate: l.letterDate, fromSession: l.fromSession, toSession: l.toSession, validUntil: l.validUntil,
    daysLeft: l.validUntil && l.state === "GRANTED" ? daysTo(l.validUntil, today) : null,
    fileId: l.fileId, note: l.note, withdrawnReason: l.withdrawnReason,
    seats: l.seats.map((s) => ({ programmeId: s.programmeId, code: s.programme.code, name: s.programme.name, seats: s.seats })).sort((a, b) => a.code.localeCompare(b.code)),
    openPoints,
  };
}

/** How many points still wait for an end under each of these letters. */
async function openPointsOf(schoolId: string, ids?: string[]): Promise<Map<string, number>> {
  const rows = await db.collegeApprovalPoint.groupBy({ by: ["approvalId"], where: { schoolId, closedOn: null, approvalId: ids ? { in: ids } : { not: null } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.approvalId!, r._count._all]));
}

/* ------------------------------------------------------------ what runs out */

/** The papers with a last day, nearest first, but for those a newer one has replaced: the same the reminders go by (lettersToChase). */
function runningOut(letters: readonly Letter[]): Letter[] {
  return lettersToChase(letters.filter((l) => l.state === "GRANTED").map((l) => ({ ...l, courses: l.seats.map((s) => s.programmeId) })))
    .sort((a, b) => a.validUntil!.localeCompare(b.validUntil!) || a.id.localeCompare(b.id));
}

/* -------------------------------------------- what the session is expected to hold */

type CollegeFacts = { state: string | null; naacGrade: string | null; naacUntil: string | null; aicte: string | null; ugc: string | null; zone: string };
async function collegeFacts(schoolId: string): Promise<CollegeFacts> {
  const s = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { region: true, timezone: true, naacGrade: true, naacValidUntil: true, aicteApprovalRef: true, ugcApprovalRef: true } });
  return { state: s.region, zone: s.timezone, naacGrade: s.naacGrade, naacUntil: s.naacValidUntil?.toISOString().slice(0, 10) ?? null, aicte: s.aicteApprovalRef, ugc: s.ugcApprovalRef };
}

/** Bodies whose letter for a course is looked for and named when it is not there: a course under the UGC has none, and "other" names nobody. */
const ASKS_A_LETTER = (regulator: string) => regulator !== "UGC" && regulator !== "OTHER" && (APPROVAL_BODIES as readonly string[]).includes(regulator);

function expected(letters: readonly Letter[], regulators: readonly string[], college: CollegeFacts, session: number, today: string): ApprovalStandingView[] {
  const view = (kind: ApprovalKind, body: ApprovalBody | null, of: readonly Letter[] = letters): ApprovalStandingView => {
    const s = approvalStanding(of, kind, body, session, today);
    const many = s.letter !== null && s.letter.fromSession !== session;
    return {
      kind, body, standing: s.standing, letterId: s.letter?.id ?? s.application?.id ?? null, title: s.letter?.title ?? "", endsOn: s.endsOn, daysLeft: s.daysLeft, appliedOn: s.appliedOn,
      usualDays: usualDays(kind, body, session, college.state),
      ...(kind === "COUNCIL_YEARLY" && body === "AICTE" ? { yearlyDataOpen: s.standing === "IN_FORCE" && many && s.appliedOn === null } : {}),
    };
  };
  /** The yearly letter; or, with none on file, the one given once that is in force. AICTE's own is wanted every year. */
  const yearlyOr = (yearly: ApprovalKind, once: ApprovalKind, body: ApprovalBody) => {
    const y = view(yearly, body);
    if ((y.standing !== "NOT_ON_FILE" && y.standing !== "PLANNED") || body === "AICTE") return y;
    const o = view(once, body);
    return o.standing === "IN_FORCE" ? o : y;
  };
  /** A line for each name where a kind has several that ran in this session, or run today before it begins: of two buildings, one certificate in force does not speak for the other. */
  const each = (kind: ApprovalKind): ApprovalStandingView[] => {
    const since = `${session}-06-01` < today ? `${session}-06-01` : today;
    const here = letters.filter((l) => l.kind === kind && l.state === "GRANTED" && letterCovers(l, session) && (l.validUntil === null || l.validUntil >= since));
    const names = here.map((l) => l.title).filter((x, i, all) => all.findIndex((y) => sameTitle(x, y)) === i);
    return names.length < 2 ? [view(kind, null)] : names.map((name) => view(kind, null, letters.filter((l) => sameTitle(l.title, name))));
  };
  const councils = [...new Set(regulators)].filter(ASKS_A_LETTER).sort((a, b) => APPROVAL_BODIES.indexOf(a as ApprovalBody) - APPROVAL_BODIES.indexOf(b as ApprovalBody));
  // The half-yearly fire certificate is Maharashtra's form; elsewhere it is looked for once the college keeps one.
  const maintenance = usualDays("FIRE_MAINTENANCE", null, session, college.state).length > 0 || letters.some((l) => l.kind === "FIRE_MAINTENANCE" && l.state !== "WITHDRAWN");
  return [
    ...councils.map((c) => yearlyOr("COUNCIL_YEARLY", "COUNCIL_FIRST", c as ApprovalBody)),
    yearlyOr("AFFILIATION_YEARLY", "AFFILIATION_PERMANENT", "UNIVERSITY"),
    ...each("FIRE_SAFETY"),
    ...(maintenance ? each("FIRE_MAINTENANCE") : []),
    ...each("OCCUPANCY"),
  ];
}

/* ------------------------------------------------------- the courses of a session */

type Programme = { id: string; code: string; name: string; regulator: string; intake: number; archivedAt: Date | null; startYear: number | null };
const readProgrammes = (schoolId: string): Promise<Programme[]> => db.programme.findMany({ where: { schoolId }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, regulator: true, intake: true, archivedAt: true, startYear: true } });

/**
 * The seats and the letters behind them are `approvedSeats`', the one rule that admission and every return read too. The
 * council's column holds the lowest number of the councils that gave one.
 */
async function coursesIn(schoolId: string, zone: string, programmes: readonly Programme[], sessions: readonly number[]) {
  const [seatsOf, filled] = await Promise.all([approvedSeats(schoolId), seatYears(schoolId, sessions, zone)]);
  return sessions.map((session, i) => {
    const admittedIn = filled[i]!.byProgramme;
    // A course closed since then stays in the sessions it ran in; one first taught later stands in an earlier session only where a letter gives it seats then.
    const here = programmes.filter((p) => ((!p.archivedAt || p.archivedAt > yearEnd(session)) && ((p.startYear ?? session) <= session || seatsOf(p, session).from === "letter")) || admittedIn.has(p.id));
    return {
      session,
      courses: here.map((p) => {
        const { seats, from: seatsFrom, missing, given } = seatsOf(p, session);
        const councils = given.filter((g) => g.body !== "STATE" && g.body !== "UNIVERSITY").sort((a, b) => a.seats - b.seats);
        const from = { council: councils[0] ?? null, state: given.find((g) => g.body === "STATE") ?? null, university: given.find((g) => g.body === "UNIVERSITY") ?? null };
        const admitted = admittedIn.get(p.id) ?? 0;
        return { p, from, seats, seatsFrom, missing, admitted, over: seatsFrom === "letter" && admitted > seats };
      }),
    };
  });
}

/** The programmes to which the letters on file give seats in a session, with those seats and the students in the first year: the register's own two numbers, for the pages that admit. */
export async function letterSeatsIn(schoolId: string, session: number): Promise<{ programmeId: string; code: string; seats: number; admitted: number }[]> {
  const [zone, programmes] = await Promise.all([schoolZone(schoolId), readProgrammes(schoolId)]);
  const [year] = await coursesIn(schoolId, zone, programmes, [session]);
  return year!.courses.filter((x) => x.seatsFrom === "letter").map(({ p, seats, admitted }) => ({ programmeId: p.id, code: p.code, seats, admitted }));
}

/* ------------------------------------------------------------- the register */

type Asked = { session?: number; kind?: string; body?: string; q?: string };

/** The newest first; one with no date of its own goes by the session it begins with. */
const dayOf = (l: Letter) => l.letterDate ?? l.appliedOn ?? (l.fromSession ? `${l.fromSession}-06-01` : "");
function found(letters: readonly Letter[], asked: Asked, t: Translate): Letter[] {
  const q = asked.q?.trim().toLowerCase();
  return letters
    .filter((l) => (!asked.kind || l.kind === asked.kind) && (!asked.body || l.body === asked.body))
    .filter((l) => !q || [l.title, l.letterNumber, l.applicationNumber, l.note, word(t, "kind", l.kind), word(t, "body", l.body), ...l.seats.flatMap((s) => [s.programme.code, s.programme.name])].some((x) => x?.toLowerCase().includes(q)))
    .sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || a.id.localeCompare(b.id));
}

/** The sessions a person may turn to: five back to the next one, and every session a letter speaks of (ten ahead at most). */
function sessionsShown(letters: readonly Letter[], now: number, asked: number): number[] {
  const spoken = letters.filter((l) => l.state !== "WITHDRAWN").flatMap((l) => [l.fromSession, l.toSession]).filter((y): y is number => y !== null && y <= now + 10);
  const from = Math.min(now - 5, ...spoken);
  const to = Math.max(now + 1, ...spoken);
  return [...new Set([...Array.from({ length: to - from + 1 }, (_, i) => from + i), asked])].sort((a, b) => b - a);
}

export async function approvals(ctx: ActiveContext, asked: Asked = {}): Promise<Approvals> {
  const desk = await collegeDesk(ctx, READ);
  const [college, letters, programmes, points, t] = await Promise.all([collegeFacts(desk.schoolId), readLetters(desk.schoolId), readProgrammes(desk.schoolId), openPointsOf(desk.schoolId), getT()]);
  const today = todayKey(college.zone);
  const now = sessionOn(today);
  const session = asked.session ?? now;
  const [{ courses }] = (await coursesIn(desk.schoolId, college.zone, programmes, [session])) as [Awaited<ReturnType<typeof coursesIn>>[number]];
  const running: ApprovalStandingView[] = runningOut(letters).map((l) => {
    const daysLeft = daysTo(l.validUntil!, today);
    return { kind: l.kind, body: l.body, standing: daysLeft < 0 ? "ENDED" : "IN_FORCE", letterId: l.id, title: l.title, endsOn: l.validUntil, daysLeft, appliedOn: l.appliedOn, usualDays: [] };
  });
  if (college.naacGrade && college.naacUntil) {
    const daysLeft = daysTo(college.naacUntil, today);
    running.push({ kind: "NAAC_GRADE", body: null, standing: daysLeft < 0 ? "ENDED" : "IN_FORCE", letterId: null, title: college.naacGrade, endsOn: college.naacUntil, daysLeft, appliedOn: null, usualDays: [] });
    running.sort((a, b) => a.endsOn!.localeCompare(b.endsOn!));
  }
  const list = found(letters, asked, t);
  const apprenticeship = await apprenticeshipLine(desk.schoolId, t, await getLocale());
  const given = (body: ApprovalBody) => letters.some((l) => l.body === body && l.state === "GRANTED");
  const place = (l: Letter) => APPROVAL_BODIES.indexOf(l.body as ApprovalBody);
  return {
    session,
    sessions: sessionsShown(letters, now, session),
    running,
    expected: expected(letters, courses.map((c) => c.p.regulator), college, session, today),
    courses: courses.map(({ p, from, seats, seatsFrom, missing, admitted, over }) => ({ programmeId: p.id, code: p.code, name: p.name, council: from.council?.seats ?? null, state: from.state?.seats ?? null, university: from.university?.seats ?? null, seats, seatsFrom, missing, admitted, over })),
    letters: list.slice(0, APPROVALS_SHOWN).sort((a, b) => place(a) - place(b)).map((l) => letterView(l, today, points.get(l.id) ?? 0)),
    lettersFound: list.length,
    typed: { aicte: given("AICTE") ? null : college.aicte, ugc: given("UGC") ? null : college.ugc },
    canWrite: WRITE.includes(desk.role),
    apprenticeship,
  };
}

const notHere = () => new AccessError("access.entryNotFound", "NOT_FOUND");
async function viewOf(desk: Desk, id: string): Promise<Approval> {
  const [l, zone, points] = await Promise.all([db.collegeApproval.findFirst({ where: { id, schoolId: desk.schoolId }, select: LETTER }), db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { timezone: true } }), openPointsOf(desk.schoolId, [id])]);
  if (!l) throw notHere();
  return letterView(l, todayKey(zone.timezone), points.get(l.id) ?? 0);
}
export async function oneApproval(ctx: ActiveContext, id: string): Promise<Approval> {
  return viewOf(await collegeDesk(ctx, READ), id);
}

/** The courses a letter may name, closed ones too: old letters speak of them. */
export async function approvalCourses(ctx: ActiveContext): Promise<{ id: string; code: string; name: string; closed: boolean }[]> {
  const desk = await collegeDesk(ctx, WRITE);
  return (await readProgrammes(desk.schoolId)).map((p) => ({ id: p.id, code: p.code, name: p.name, closed: p.archivedAt !== null }));
}

/** The council of most of the programmes the college runs, which the form for a new letter starts with; null where none has a council whose letter is looked for. */
export async function ownCouncil(ctx: ActiveContext): Promise<ApprovalBody | null> {
  const desk = await collegeDesk(ctx, WRITE);
  const councils = (await readProgrammes(desk.schoolId)).filter((p) => !p.archivedAt && ASKS_A_LETTER(p.regulator)).map((p) => p.regulator as ApprovalBody);
  const times = (b: ApprovalBody) => councils.filter((x) => x === b).length;
  return APPROVAL_BODIES.filter((b) => times(b) > 0).sort((a, b) => times(b) - times(a))[0] ?? null;
}

/** The sessions a letter may begin or end with: ten ahead, back to the first year the contracts take, as every letter since the start is kept. */
export async function sessionChoices(ctx: ActiveContext): Promise<{ now: number; sessions: { year: number; label: string }[] }> {
  const desk = await collegeDesk(ctx, WRITE);
  const now = sessionOn(todayKey((await collegeFacts(desk.schoolId)).zone));
  return { now, sessions: Array.from({ length: now + 10 - 1950 + 1 }, (_, i) => now + 10 - i).map((year) => ({ year, label: sessionLabel(year) })) };
}

/* ----------------------------------------------------------------- writing */

const columnsOf = (i: ApprovalSave) => ({
  kind: i.kind, body: i.body, purpose: i.purpose, state: i.state, title: i.title, applicationNumber: i.applicationNumber || null, appliedOn: i.appliedOn, letterNumber: i.letterNumber || null, letterDate: i.letterDate,
  fromSession: i.fromSession, toSession: i.toSession, validUntil: i.validUntil, note: i.note,
});
type Columns = ReturnType<typeof columnsOf>;
const seatsKey = (seats: readonly { programmeId: string; seats: number | null }[]) => seats.map((s) => `${s.programmeId}:${s.seats}`).sort().join("|");
const same = (l: Letter, columns: Columns, seats: string) => (Object.keys(columns) as (keyof Columns)[]).every((k) => l[k] === columns[k]) && seatsKey(l.seats) === seats;

/** What the lists alone cannot see: the body of the kind, the sessions of a yearly letter, seats where seats belong, days not still to come. */
async function assertSound(schoolId: string, i: ApprovalSave, today: string): Promise<void> {
  if (!APPROVAL_BODIES_OF[i.kind].includes(i.body)) throw new RuleRefusal("approvals.refuseBody", 422, undefined, "body");
  if (YEARLY_APPROVAL_KINDS.includes(i.kind) && i.fromSession === null) throw new RuleRefusal("approvals.refuseNoSession", 422, undefined, "fromSession");
  if (YEARLY_APPROVAL_KINDS.includes(i.kind) && i.toSession === null) throw new RuleRefusal("approvals.refuseNoSession", 422, undefined, "toSession");
  if (i.letterDate && i.letterDate > today) throw new RuleRefusal("approvals.refuseAhead", 422, undefined, "letterDate");
  if (i.appliedOn && i.appliedOn > today) throw new RuleRefusal("approvals.refuseAhead", 422, undefined, "appliedOn");
  if (i.seats.length === 0) return;
  if (!APPROVAL_KINDS_WITH_COURSES.includes(i.kind)) throw new RuleRefusal("approvals.refuseSeatsHere", 422, undefined, "seats");
  if (i.seats.some((s) => (s.seats === null) !== (i.kind === "NBA_AWARD"))) throw new RuleRefusal(i.kind === "NBA_AWARD" ? "approvals.refuseSeatsHere" : "approvals.refuseSeatsBlank", 422, undefined, "seats");
  const known = await db.programme.count({ where: { schoolId, id: { in: i.seats.map((s) => s.programmeId) } } });
  if (known !== i.seats.length) throw notHere();
  // Without a first session the number would be read back into every year before the letter was written.
  if (i.kind !== "NBA_AWARD" && i.fromSession === null) throw new RuleRefusal("approvals.refuseSeatsNoSession", 422, undefined, "fromSession");
}

/** Two letters of one body and one day that give a course different numbers for one session: neither could be called the later. */
function assertOneNumber(letters: readonly Letter[], i: ApprovalSave, own: string | null): void {
  if (i.state !== "GRANTED" || !i.letterDate) return;
  const overlap = (l: Letter) => (l.toSession === null || i.fromSession === null || l.toSession >= i.fromSession) && (i.toSession === null || l.fromSession === null || i.toSession >= l.fromSession);
  for (const l of letters) {
    if (l.id === own || l.state !== "GRANTED" || l.body !== i.body || l.letterDate !== i.letterDate || !overlap(l)) continue;
    const other = l.seats.find((s) => s.seats !== null && i.seats.some((x) => x.programmeId === s.programmeId && x.seats !== null && x.seats !== s.seats));
    if (other) throw new RuleRefusal("approvals.refuseTwoNumbers", 409, { course: other.programme.code }, "seats");
  }
}

/**
 * Enter a letter, or put one right (`id`). One college's register is written by one person at a time, so that the same
 * letter sent twice, or by two people at once, is one row: the second finds the first and changes nothing.
 */
export async function saveApproval(ctx: ActiveContext, input: ApprovalSave): Promise<Approval> {
  const desk = await collegeDesk(ctx, WRITE);
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { timezone: true } });
  await assertSound(desk.schoolId, input, todayKey(timezone));
  const columns = columnsOf(input);
  const seats = seatsKey(input.seats);
  const t = await getT();
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`approvals:${desk.schoolId}`}))`;
    const letters = await tx.collegeApproval.findMany({ where: { schoolId: desk.schoolId }, select: LETTER });
    const was = input.id ? letters.find((l) => l.id === input.id) : letters.find((l) => same(l, columns, seats));
    if (input.id && !was) throw notHere();
    if (was?.state === "WITHDRAWN") throw new RuleRefusal("approvals.refuseWithdrawn", 409);
    // The same letter entered again brings its paper if the first came without one, and never replaces it.
    const wanted = input.fileId === undefined || input.fileId === was?.fileId || (!input.id && (was?.fileId || !input.fileId)) ? was?.fileId ?? null : input.fileId;
    if (columns.state === "GRANTED" && !columns.letterNumber && !columns.letterDate && !wanted) throw new RuleRefusal("approvals.refuseNothingGiven", 422, undefined, "letterNumber");
    const unchanged = was !== undefined && same(was, columns, seats);
    if (unchanged && wanted === was.fileId) return { id: was.id, how: null };
    assertOneNumber(letters, input, was?.id ?? null);
    const fileId = wanted && wanted !== was?.fileId ? await takeOwnUpload(desk, wanted, { purpose: APPROVAL_FILE_PURPOSE, title: columns.title || word(t, "kind", columns.kind) }, tx) : wanted;
    const rows = input.seats.map((s) => ({ schoolId: desk.schoolId, programmeId: s.programmeId, seats: s.seats }));
    if (!was) return { id: (await tx.collegeApproval.create({ data: { schoolId: desk.schoolId, ...columns, fileId, createdByUserId: desk.userId, seats: { create: rows } }, select: { id: true } })).id, how: "approvals.add" };
    await tx.collegeApproval.update({ where: { id: was.id }, data: { ...columns, fileId } });
    if (seatsKey(was.seats) !== seats) {
      await tx.collegeApprovalSeat.deleteMany({ where: { approvalId: was.id, schoolId: desk.schoolId } });
      await tx.collegeApprovalSeat.createMany({ data: rows.map((r) => ({ ...r, approvalId: was.id })) });
    }
    return { id: was.id, how: "approvals.change", before: { state: was.state, letterNumber: was.letterNumber, validUntil: was.validUntil, sessions: [was.fromSession, was.toSession], seats: seatWords(was), fileId: was.fileId } };
  });
  const after = await viewOf(desk, done.id);
  if (done.how) await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: done.how, targetType: "CollegeApproval", targetId: done.id, meta: { kind: after.kind, body: after.body, state: after.state, letterNumber: after.letterNumber, validUntil: after.validUntil, sessions: [after.fromSession, after.toSession], seats: after.seats.map((s) => `${s.code}: ${s.seats ?? ""}`).join("; "), ...(done.before ? { before: done.before } : {}) } });
  return after;
}
const seatWords = (l: Letter) => l.seats.map((s) => (s.seats === null ? s.programme.code : `${s.programme.code}: ${s.seats}`)).sort().join("; ");

/**
 * A wrong entry taken back with its reason. Withdrawn again: nothing changes, and the first reason stays. It waits for a
 * save under way and a save waits for it (the same lock), so that a change begun before cannot grant the entry again.
 */
export async function withdrawApproval(ctx: ActiveContext, id: string, reason: string): Promise<Approval> {
  const desk = await collegeDesk(ctx, WRITE);
  const today = todayKey(await schoolZone(desk.schoolId));
  const { was, taken, points } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`approvals:${desk.schoolId}`}))`;
    const was = await tx.collegeApproval.findFirst({ where: { id, schoolId: desk.schoolId }, select: { state: true } });
    if (!was) throw notHere();
    const taken = await tx.collegeApproval.updateMany({ where: { id, schoolId: desk.schoolId, state: { not: "WITHDRAWN" } }, data: { state: "WITHDRAWN", withdrawnReason: reason } });
    // What stood open under a wrong entry is asked no longer: the person named and the reminders are done with it.
    const points = taken.count > 0 ? await tx.collegeApprovalPoint.updateMany({ where: { schoolId: desk.schoolId, approvalId: id, closedOn: null }, data: { result: "DROPPED", closedOn: today } }) : { count: 0 };
    return { was, taken, points: points.count };
  });
  if (taken.count > 0) await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "approvals.withdraw", targetType: "CollegeApproval", targetId: id, meta: { was: was.state, reason, ...(points ? { pointsClosed: points } : {}) } });
  return viewOf(desk, id);
}

/* ----------------------------------------------------------- the spreadsheets */

const sheetOf = (filename: string, headers: string[], rows: (string | number | null)[][]): ExportFile => ({
  filename,
  // The byte-order mark is what makes Excel read Hindi and Marathi words as they are written.
  csv: `\uFEFF${toCsv(rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""]))), headers)}`,
});

/** The register as it was searched, all of it, or the seats by course and session with the numbers of the letters behind them. */
export async function approvalsSheet(ctx: ActiveContext, asked: Asked & { sheet: "letters" | "seats" }): Promise<ExportFile> {
  const desk = await collegeDesk(ctx, READ);
  const [college, letters, t] = await Promise.all([collegeFacts(desk.schoolId), readLetters(desk.schoolId), getT()]);
  const today = todayKey(college.zone);
  const file = asked.sheet === "seats" ? await seatsSheet(desk, college.zone, letters, sessionOn(today), t) : await lettersSheet(desk, found(letters, asked, t), t);
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "approvals.export", targetType: "School", targetId: desk.schoolId, meta: { sheet: asked.sheet } });
  return file;
}

async function lettersSheet(desk: Desk, letters: readonly Letter[], t: Translate): Promise<ExportFile> {
  const points = await openPointsOf(desk.schoolId);
  const headers = [t("approvals.colBody"), t("approvals.fieldKind"), t("approvals.fieldTitle"), t("approvals.fieldPurpose"), t("approvals.fieldState"), t("approvals.fieldApplicationNumber"), t("approvals.fieldAppliedOn"), t("approvals.fieldLetterNumber"), t("approvals.fieldLetterDate"), t("approvals.fieldFrom"), t("approvals.fieldTo"), t("approvals.fieldValidUntil"), t("approvals.colSeats"), t("approvals.colPaper"), t("approvals.colOpenPoints"), t("approvals.fieldNote"), t("approvals.colWithdrawnReason")];
  return sheetOf("approvals.csv", headers, letters.map((l) => [word(t, "body", l.body), word(t, "kind", l.kind), l.title, word(t, "purpose", l.purpose), word(t, "state", l.state), l.applicationNumber, l.appliedOn, l.letterNumber, l.letterDate, l.fromSession === null ? "" : sessionLabel(l.fromSession), l.toSession === null ? "" : sessionLabel(l.toSession), l.validUntil, seatWords(l), t(l.fileId ? "pupilRecord.yes" : "pupilRecord.no"), points.get(l.id) ?? 0, l.note, l.withdrawnReason]));
}

async function seatsSheet(desk: Desk, zone: string, letters: readonly Letter[], now: number, t: Translate): Promise<ExportFile> {
  const sessions = sessionsShown(letters, now, now).reverse();
  const years = await coursesIn(desk.schoolId, zone, await readProgrammes(desk.schoolId), sessions);
  const number = (x: { letter: string | null } | null) => x?.letter ?? "";
  const headers = [t("approvals.colSession"), t("approvals.colCode"), t("approvals.colCourse"), t("approvals.colCouncil"), t("approvals.colCouncilLetter"), t("approvals.colState"), t("approvals.colStateLetter"), t("approvals.colUniversity"), t("approvals.colUniversityLetter"), t("approvals.colSeatsUsed"), t("approvals.colSeatsFrom"), t("approvals.colMissing"), t("approvals.colAdmitted")];
  return sheetOf("approved-seats.csv", headers, years.flatMap(({ session, courses }) => courses.map((c) => [sessionLabel(session), c.p.code, c.p.name, c.from.council?.seats ?? null, number(c.from.council), c.from.state?.seats ?? null, number(c.from.state), c.from.university?.seats ?? null, number(c.from.university), c.seats, t(c.seatsFrom === "letter" ? "approvals.fromLetter" : "approvals.fromTyped"), c.missing.map((b) => word(t, "body", b)).join(", "), c.admitted])));
}
