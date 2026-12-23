/**
 * What must always hold of the approvals register and of the case desk (24 December 2026), and of the day a teacher
 * joined, which two records keep, one function a rule, each reading one college's rows as they lie. The database cannot hold these rules itself: a point's one parent, the two
 * copies of a complaint's state, whose seat may be confirmed.
 *
 * A finding names rows by their ids and a case by its reference alone: the report of the audit is a file, and nobody's
 * name, no word of a complaint and not even its kind belongs in one.
 *
 * Read by `npm run data:audit` (tests/data-audit.test.ts) and by tests/gap-samples.test.ts, which breaks each rule on
 * purpose at a college of its own. Not a test file itself.
 */
import type { PrismaClient } from "@prisma/client";
import { complaintState, FILING_TEXT as L, SEAT_LETTER_KINDS } from "@edulink/contracts";
import { approvedSeats } from "@/lib/approval-seats";
import { parseCsvRecords } from "@/lib/csv";
import { NOT_EVIDENCE } from "@/lib/iqac-confidential";
import { rankingOf } from "@/lib/iqac-facts/nirf";
import { seatYears } from "@/lib/iqac-facts/seats";
import { todayKey } from "@/lib/dates";
import { dayKeyOf } from "@/lib/joining-day";
import { readJson } from "@/lib/json";
import { collegeZone } from "@/lib/on-the-rolls";

export type Read = { checked: number; wrong: string[] };

/** Two letters of one body, of one day, that give one course a different number of seats for one session: nobody can say which governs. */
export async function lettersThatDisagree(db: PrismaClient, schoolId: string): Promise<Read> {
  const letters = await db.collegeApproval.findMany({ where: { schoolId, state: "GRANTED", kind: { in: [...SEAT_LETTER_KINDS] } }, orderBy: { id: "asc" }, select: { id: true, body: true, letterDate: true, fromSession: true, toSession: true, seats: { select: { programmeId: true, seats: true } } } });
  const share = (a: (typeof letters)[number], b: (typeof letters)[number]) => (a.fromSession ?? -Infinity) <= (b.toSession ?? Infinity) && (b.fromSession ?? -Infinity) <= (a.toSession ?? Infinity);
  const wrong: string[] = [];
  for (const [i, a] of letters.entries()) {
    for (const b of letters.slice(i + 1)) {
      if (a.body !== b.body || a.letterDate !== b.letterDate || !share(a, b)) continue;
      const of = new Map(a.seats.map((s) => [s.programmeId, s.seats]));
      for (const s of b.seats) if (s.seats !== null && (of.get(s.programmeId) ?? s.seats) !== s.seats) wrong.push(`letters ${a.id} and ${b.id} of ${a.letterDate ?? "no date"} give course ${s.programmeId} ${of.get(s.programmeId)} and ${s.seats} seats`);
    }
  }
  return { checked: letters.length, wrong };
}

/** Every point stands under exactly one letter, return or visit, and under one of its own college. */
export async function pointsWithoutOneParent(db: PrismaClient, schoolId: string): Promise<Read> {
  const points = await db.collegeApprovalPoint.findMany({ where: { schoolId }, orderBy: { id: "asc" }, select: { id: true, approval: { select: { schoolId: true } }, filing: { select: { schoolId: true } }, visit: { select: { schoolId: true } } } });
  const wrong = points.flatMap((p) => {
    const parents = [p.approval, p.filing, p.visit].filter((x) => x !== null);
    if (parents.length !== 1) return [`point ${p.id} has ${parents.length} parents`];
    return parents[0]!.schoolId === schoolId ? [] : [`point ${p.id} stands under another college's paper`];
  });
  return { checked: points.length, wrong };
}

/** No paper of the approvals register and no student's attachment is named as evidence: of a score, of a figure, or on a line of a visit. */
export async function papersCitedAsEvidence(db: PrismaClient, schoolId: string): Promise<Read> {
  const papers = await db.iqacFile.findMany({ where: { schoolId, purpose: { in: NOT_EVIDENCE } }, select: { id: true, fileId: true } });
  if (papers.length === 0) return { checked: 0, wrong: [] };
  const [scores, cycles, lines] = await Promise.all([
    db.metricScore.findMany({ where: { schoolId }, select: { id: true, evidenceJson: true } }),
    db.accreditationCycle.findMany({ where: { schoolId }, select: { id: true, enteredJson: true } }),
    db.peerVisitItem.findMany({ where: { schoolId, linkKind: "FILE", linkId: { in: papers.map((p) => p.id) } }, select: { id: true } }),
  ]);
  const named = (json: string) => papers.some((p) => json.includes(JSON.stringify(p.fileId)));
  const wrong = [
    ...scores.filter((s) => named(s.evidenceJson)).map((s) => `score ${s.id}`),
    ...cycles.filter((c) => named(c.enteredJson)).map((c) => `the figures typed for cycle ${c.id}`),
    ...lines.map((l) => `line ${l.id} of a visit`),
  ].map((where) => `${where} names a paper that is never evidence`);
  return { checked: papers.length, wrong };
}

type Course = { id: string; code: string; intake: number; durationYears: number };
type FiledPaper = { year: number; format: string; body: string; snapshotJson: string };
type Table = { head: string[]; rows: (string | number)[][] };
const tablesOf = (f: FiledPaper): Table[] => (f.format === "CSV" ? [] : (readJson<{ sections?: { table?: Table }[] }>(f.body, {}).sections ?? []).flatMap((s) => (s.table ? [s.table] : [])));

/** The seats a paper gives course by course: kept beside it by a council's return and by the Board's report, and read off the paper itself in the others. Null: the report left that year open. */
function seatsByCourse(f: FiledPaper, courses: readonly Course[]): { course: Course; year: number; seats: number | null }[] {
  const kept = readJson<{ intake?: Record<string, number>; nba?: { reading?: { facts?: { seats?: { programmeId: string; year: number; seats: number; known: boolean }[] } | null } } }>(f.snapshotJson, {});
  const of = (id: string) => courses.filter((p) => p.id === id);
  const board = kept.nba?.reading?.facts?.seats ?? [];
  if (board.length) return board.flatMap((s) => of(s.programmeId).map((course) => ({ course, year: s.year, seats: s.known ? s.seats : null })));
  if (Object.keys(kept.intake ?? {}).length) return Object.entries(kept.intake!).flatMap(([id, seats]) => of(id).map((course) => ({ course, year: f.year, seats })));
  const lines: [string, string | number][] = [];
  if (f.format === "CSV") {
    const { records } = parseCsvRecords(f.body);
    if (records[0]?.[0] === L.programmeCode && records[0][2] === L.intake) lines.push(...records.slice(1).map((r): [string, string] => [r[0] ?? "", r[2] ?? ""]));
    // The survey's sheet: the course by its code and name, and its figures in one field, the seats first.
    else lines.push(...records.flatMap((r): [string, string][] => (r[0] === L.programmes && r[2]?.startsWith(`${L.intake} /`) ? [[courses.find((p) => r[1]!.startsWith(`${p.code} `))?.code ?? "", r[3]!.split(" / ")[0]!]] : [])));
  }
  for (const t of tablesOf(f)) {
    const [code, seats] = [t.head.indexOf(L.programmeCode), t.head.indexOf(L.intake)];
    if (code >= 0 && seats >= 0) lines.push(...t.rows.map((r): [string, string | number] => [String(r[code]), r[seats]!]));
  }
  return lines.flatMap(([code, seats]) => (seats === "" ? [] : courses.filter((p) => p.code === code).map((course) => ({ course, year: f.year, seats: Number(seats) }))));
}

/** The seats a paper gives only as one number for the whole college: a year of NAAC's reports, or the ranking's strength of every year of study. */
function seatsOfCollege(f: FiledPaper & { kind: string }, courses: readonly Course[]): { years: number[]; seats: number; now: (schoolId: string) => Promise<number | null> }[] {
  if (f.kind === "NIRF") {
    const line = parseCsvRecords(f.body).records.find((r) => r[1] === "SS" && r[2] === L.intake);
    const longest = Math.max(1, ...courses.map((p) => p.durationYears));
    return line && Number.isFinite(Number(line[3])) ? [{ years: Array.from({ length: longest }, (_, i) => f.year - i), seats: Number(line[3]), now: async (schoolId) => (await rankingOf(schoolId, f.year)).inputs.intake }] : [];
  }
  const byYear = tablesOf(f).find((t) => t.head[0] === L.year && t.head[1] === L.intake)?.rows ?? [];
  return byYear.flatMap((r) => (/^\d{4}-\d{2}$/.test(String(r[0])) ? [{ years: [Number(String(r[0]).slice(0, 4))], seats: Number(r[1]), now: async (schoolId: string) => (await seatYears(schoolId, [Number(String(r[0]).slice(0, 4))], await collegeZone(schoolId)))[0]!.approved }] : []));
}

/** A return already filed whose seats are not those of the letters on file now: the letter was typed later, or the return is wrong. The college decides which. */
export async function filedSeatsUnlikeLetters(db: PrismaClient, schoolId: string): Promise<Read> {
  const filed = await db.collegeFiling.findMany({ where: { schoolId, status: "FILED" }, orderBy: { id: "asc" }, select: { id: true, kind: true, year: true, generatedAt: true, format: true, body: true, snapshotJson: true } });
  const [courses, letters, seatsIn] = await Promise.all([
    db.programme.findMany({ where: { schoolId }, select: { id: true, code: true, intake: true, durationYears: true } }),
    db.collegeApproval.findMany({ where: { schoolId }, select: { id: true, createdAt: true } }),
    approvedSeats(schoolId, db as unknown as Parameters<typeof approvedSeats>[1]),
  ]);
  const typedOn = new Map(letters.map((l) => [l.id, l.createdAt]));
  let checked = 0;
  const wrong: string[] = [];
  for (const f of filed) {
    for (const { course, year, seats } of seatsByCourse(f, courses)) {
      const now = seatsIn(course, year);
      if (now.from !== "letter") continue;
      checked += 1;
      if (seats !== now.seats) wrong.push(`${f.kind} ${f.year} (${f.id}) was filed with ${seats ?? "no"} seats for course ${course.id} in ${year}, and the letter ${typedOn.get(now.approvalId!)! > f.generatedAt ? "typed later" : "on file"} gives ${now.seats}`);
    }
    for (const { years, seats, now } of seatsOfCollege(f, courses)) {
      // With no letter for any of its years the number is the one typed, and no letter disagrees with it.
      if (!years.some((y) => courses.some((p) => seatsIn(p, y).from === "letter"))) continue;
      checked += 1;
      const today = await now(schoolId);
      if (seats !== today) wrong.push(`${f.kind} ${f.year} (${f.id}) was filed with ${seats} seats in all for ${years.join(", ")}, and with the letters on file they are ${today ?? "none"}`);
    }
  }
  return { checked, wrong };
}

/** What the five years took away: a complaint keeps its row with no word in it, and a matter of discipline its row without the charge. */
const emptied = (c: { charge: string; grievance: { text: string } | null; kind: string }) => (c.kind === "DISCIPLINE" ? c.charge === "" : c.grievance?.text === "");

/** The complaint's state is the one its case's steps, orders and finding give. A case of before the case desk with nothing written on it since keeps the state its complaint had. */
export async function complaintsUnlikeTheirCase(db: PrismaClient, schoolId: string): Promise<Read> {
  const cases = await db.caseFile.findMany({
    where: { schoolId, grievanceId: { not: null } },
    orderBy: { id: "asc" },
    select: { reference: true, kind: true, charge: true, findingCode: true, receivedAt: true, closedAt: true, createdAt: true, createdByUserId: true, grievance: { select: { status: true, text: true } }, steps: { orderBy: [{ at: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { code: true, at: true, struckAt: true, partyId: true } }, orders: { select: { actionCode: true, state: true } } },
  });
  const wrong = cases.flatMap((c) => {
    if (emptied(c)) return [];
    const status = c.grievance!.status;
    const untouched = c.steps.length === 0 && c.orders.length === 0 && (c.findingCode === null || c.findingCode === "NOT_RECORDED");
    if (untouched && c.findingCode === "NOT_RECORDED") return c.closedAt && ["RESOLVED", "ESCALATED"].includes(status) ? [] : [`case ${c.reference}: closed before the case desk, and its complaint reads ${status}`];
    // Made by the update, long after its complaint and by nobody. A case made since is written with its complaint, which starts open.
    const old = c.createdByUserId === null && c.createdAt.getTime() - c.receivedAt.getTime() > 60_000;
    if (untouched && old && ["ACKNOWLEDGED", "ESCALATED"].includes(status)) return [];
    const want = complaintState(c.steps, c.orders, c.findingCode);
    return status === want ? [] : [`case ${c.reference}: its complaint reads ${status}, its steps give ${want}`];
  });
  return { checked: cases.length, wrong };
}

/** Every harassment and every ragging complaint has its case, and every such case somebody it happened to, unless its time is over and it was emptied. A matter of discipline has only the student it is about. */
export async function casesWithoutTheirPeople(db: PrismaClient, schoolId: string): Promise<Read> {
  const [without, cases] = await Promise.all([
    db.grievance.findMany({ where: { schoolId, kind: { in: ["HARASSMENT", "RAGGING"] }, caseFile: null }, orderBy: { id: "asc" }, select: { id: true } }),
    db.caseFile.findMany({ where: { schoolId, kind: { not: "DISCIPLINE" } }, orderBy: { id: "asc" }, select: { reference: true, kind: true, charge: true, grievance: { select: { text: true } }, parties: { where: { part: { in: ["COMPLAINANT", "AFFECTED"] } }, select: { id: true } } } }),
  ]);
  const wrong = [
    ...without.map((g) => `complaint ${g.id} has no case`),
    ...cases.flatMap((c) => (!c.grievance ? [`case ${c.reference} has no complaint`] : c.parties.length === 0 && !emptied(c) ? [`case ${c.reference} names nobody it happened to`] : [])),
  ];
  return { checked: without.length + cases.length, wrong };
}

/** Of the seats held now: none confirmed on the internal committee for the principal, a head of department or the office, by any post they hold here; and none anywhere without an account. */
export async function seatsConfirmedWrongly(db: PrismaClient, schoolId: string): Promise<Read> {
  // A term ends the day after its last day, with nobody marking it as left.
  const today = todayKey(await collegeZone(schoolId));
  const [seats, heads] = await Promise.all([
    db.committeeMember.findMany({ where: { schoolId, confirmedAt: { not: null }, leftAt: null, OR: [{ termEndsOn: null }, { termEndsOn: { gte: today } }] }, orderBy: { id: "asc" }, select: { id: true, committee: { select: { kind: true } }, member: { select: { userId: true } } } }),
    db.department.findMany({ where: { schoolId, hodMembershipId: { not: null } }, select: { hodMembershipId: true } }),
  ]);
  const posts = await db.membership.findMany({ where: { schoolId, status: "ACTIVE", leftAt: null, OR: [{ role: { in: ["PRINCIPAL", "HOD", "ADMIN"] } }, { id: { in: heads.map((d) => d.hodMembershipId!) } }] }, select: { userId: true } });
  const barred = new Set(posts.map((p) => p.userId));
  const wrong = seats.flatMap((s) => {
    if (!s.member) return [`seat ${s.id} is confirmed and has no account`];
    return s.committee.kind === "ICC" && barred.has(s.member.userId) ? [`seat ${s.id} of the internal committee is confirmed for a principal, a head of department or the office`] : [];
  });
  return { checked: seats.length, wrong };
}

/** The day a teacher joined is one fact in two records (lib/joining-day.ts). Two days that differ already are shown to the office on both forms and never settled by the code, so they are named here and not failed. */
export async function joiningDaysThatDiffer(db: PrismaClient, schoolId: string): Promise<Read> {
  const records = await db.facultyRecord.findMany({ where: { schoolId, joinedOn: { not: null } }, orderBy: { id: "asc" }, select: { membershipId: true, joinedOn: true, membership: { select: { staffRecord: { select: { joinedOn: true } } } } } });
  const both = records.flatMap((r) => (r.membership.staffRecord?.joinedOn ? [{ ...r, staffDay: dayKeyOf(r.membership.staffRecord.joinedOn) }] : []));
  return { checked: both.length, wrong: both.filter((r) => r.joinedOn !== r.staffDay).map((r) => `member ${r.membershipId} joined on ${r.joinedOn} by the faculty record and on ${r.staffDay} by the staff record`) };
}

/** Every rule by the name the report gives it. `drift`: named and not failed. */
export const APPROVAL_AND_CASE_RULES: { check: string; drift?: true; read: (db: PrismaClient, schoolId: string) => Promise<Read> }[] = [
  { check: "approval-letters", read: lettersThatDisagree },
  { check: "approval-points", read: pointsWithoutOneParent },
  { check: "approval-papers", read: papersCitedAsEvidence },
  { check: "approval-filed-seats", drift: true, read: filedSeatsUnlikeLetters },
  { check: "case-state", read: complaintsUnlikeTheirCase },
  { check: "case-people", read: casesWithoutTheirPeople },
  { check: "case-seats", read: seatsConfirmedWrongly },
  { check: "joining-day", drift: true, read: joiningDaysThatDiffer },
];
