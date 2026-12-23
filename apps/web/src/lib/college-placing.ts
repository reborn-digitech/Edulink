import "server-only";
import {
  SEAT_KINDS,
  SEAT_SHARES,
  SOCIAL_CATEGORIES,
  type AdmissionQuota,
  type CollegeCategory,
  type Placing,
  type PlacingResult,
  type PlacingRow,
  type SeatKind,
  type SeatShare,
  type SocialCategory,
} from "@edulink/contracts";
import { currentAcademicYear } from "./academic-year";
import { academicsCaller, nameOf } from "./academics";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { categoriesOffered, categoryWords, feeGroupFor, isReservedSeat, isSeatKind, isSeatShare, ownQuota, readAllotmentCells, recordedCategory, seatWords, shareWords } from "./category-seat";
import { parseCsvRecords } from "./csv";
import { dateKeyInZone } from "./dates";
import { db } from "./db";
import { LOCALES } from "@edulink/i18n";
import { translator, type Translate, type TranslationKey } from "./i18n/dictionary";
import { getT } from "./i18n/server";
import { onRolls, rollOf, yearSpan } from "./on-the-rolls";
import { correctFeeGroup, createEnrolment, reopenEnrolment, setEnrolmentSeat } from "./programme-enrolment";
import { collegePlace, putCategory } from "./pupil-records";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";

/**
 * CATEGORY AND SEAT, FILLED IN FOR STUDENTS WHO ARE ALREADY HERE (RANK-02, RANK-03; 23 December 2026). A student brought
 * in from a sheet has no enrolment in a programme, so no yearly fee is asked of them and no return counts them; one who was
 * admitted here has the old mixed word and neither fact. The office says each fact here, one by one, for many at once, or
 * from a sheet. The platform guesses nothing: what is not said stays "not on record".
 *
 * WHAT IS WRITTEN: the category on the student's record, and the seat through programme-enrolment.ts. The fee group of an
 * enrolment that exists is not written with them, so nothing said here changes a fee by the way. The one exception is
 * asked for by name: for a student the college enrolled here itself, with no application and so no fee offered, the
 * office may say that the fee group was wrong too, one student at a time, and is shown the other fee first.
 *
 * A student who left and is back on the roll (LEAVING-4) keeps the enrolment that the leaving closed. They are on the list
 * as not enrolled, and a seat said on this page opens it again.
 */
type Tx = typeof db;
const LANGUAGES = LOCALES.map((l) => l.code);

const PAGE = 50;
/** Lines written together. Each is about four statements, so a chunk stays well inside a transaction's five seconds. */
const CHUNK = 25;
/** Two thousand lines are some half a minute of writing; a longer list is sent in parts, and a part sent twice changes nothing. */
const MAX_LINES = 2000;

/* ------------------------------------------------------------ the students */

const FACTS = {
  id: true,
  studentCode: true,
  status: true,
  leftAt: true,
  user: { select: { name: true, preferredName: true } },
  academicSeat: { select: { programmeId: true, entryYear: true, yearOfStudy: true, status: true } },
  pupilRecord: { select: { category: true, ews: true } },
  programmeEnrolments: { orderBy: { createdAt: "desc" }, select: { programmeId: true, yearOfEntry: true, category: true, quota: true, seatKind: true, seatShare: true, placedAt: true, status: true, roundId: true } },
} as const;

type Enrolment = { programmeId: string; yearOfEntry: number; category: string; quota: string; seatKind: string | null; seatShare: string | null; placedAt: Date | null; status: string; roundId: string | null };
type Facts = {
  id: string;
  studentCode: string | null;
  name: string;
  left: boolean;
  seat: { programmeId: string; entryYear: number; yearOfStudy: number; status: string } | null;
  category: string | null;
  ews: boolean | null;
  enrolment: Enrolment | null;
  /** On the roll again with the enrolment that a leaving closed, and none running. */
  back: boolean;
  /** No application brought them in, so no fee was offered with the seat: the office may correct the fee group. */
  feeGroupOpen: boolean;
};

/** The enrolment that counts: the one in the programme of the student's seat, else the one that is running, else the latest. */
function enrolmentOf(seat: { programmeId: string } | null, all: Enrolment[]): Enrolment | null {
  return all.find((e) => e.programmeId === seat?.programmeId) ?? all.find((e) => e.status === "ACTIVE") ?? (seat ? null : (all[0] ?? null));
}

/** The enrolment a leaving closed, of a student who is on the roll again in the programme it is in; nothing of theirs is running. */
function comeBack(m: { status: string; leftAt: Date | null; academicSeat: { programmeId: string; status: string } | null; programmeEnrolments: Enrolment[] }): boolean {
  const at = enrolmentOf(m.academicSeat, m.programmeEnrolments);
  return m.leftAt === null && m.status === "ACTIVE" && m.academicSeat?.status === "ACTIVE" && at?.programmeId === m.academicSeat.programmeId && at.status === "LEFT" && !m.programmeEnrolments.some((e) => e.status === "ACTIVE");
}

async function factsOf(client: Tx, schoolId: string, ids?: string[]): Promise<Facts[]> {
  const rows = await client.membership.findMany({ where: { schoolId, role: "STUDENT", ...(ids ? { id: { in: ids } } : {}) }, orderBy: [{ user: { name: "asc" } }, { id: "asc" }], select: FACTS });
  const admitted = await client.collegeApplication.findMany({ where: { schoolId, admittedMembershipId: ids ? { in: ids } : { not: null } }, select: { admittedMembershipId: true } });
  const applied = new Set(admitted.map((a) => a.admittedMembershipId));
  return rows.map((m) => ({
    id: m.id,
    studentCode: m.studentCode,
    name: nameOf(m.user),
    left: m.leftAt !== null || m.status !== "ACTIVE",
    seat: m.academicSeat,
    category: m.pupilRecord?.category?.trim() || null,
    ews: m.pupilRecord?.ews ?? null,
    enrolment: enrolmentOf(m.academicSeat, m.programmeEnrolments),
    back: comeBack(m),
    feeGroupOpen: !applied.has(m.id) && m.programmeEnrolments.length > 0 && m.programmeEnrolments.every((e) => !e.roundId),
  }));
}

/** The kinds of seat this college picks from: a seat reserved for one of Maharashtra's own groups is not offered in another State. */
const seatKindsOffered = (state: string | null): SeatKind[] => {
  const groups = (categoriesOffered(state) ?? []) as readonly string[];
  return SEAT_KINDS.filter((k) => !isReservedSeat(k) || groups.includes(k));
};

const FEE_SEATS = ["MANAGEMENT", "INSTITUTE", "NRI"];
/** The category on record is of another fee group than the enrolment's, and the office has not looked at the student here. */
function differs(s: Facts): boolean {
  const e = s.enrolment;
  if (!e || e.placedAt || FEE_SEATS.includes(e.category)) return false;
  const group = feeGroupFor(s.category, "OPEN");
  return group !== null && group !== e.category;
}

function missingOf(s: Facts): string[] {
  return [...(s.enrolment && !s.back ? [] : ["ENROLMENT"]), ...(recordedCategory(s.category) ? [] : ["CATEGORY"]), ...(s.enrolment?.seatKind ? [] : ["SEAT"])];
}

/** The year the college is running, by the year it starts in. */
async function runningYear(schoolId: string, zone: string): Promise<{ id: string | null; startYear: number }> {
  const year = await currentAcademicYear(schoolId);
  if (year) return { id: year.id, startYear: year.startDate.getUTCFullYear() };
  const today = dateKeyInZone(new Date(), zone);
  return { id: null, startYear: Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 6 ? 1 : 0) };
}

export type PlacingQuery = { year?: number; programmeId?: string; show?: "MISSING" | "DIFFERS" | "ALL"; q?: string; page?: number };

async function studentsOf(ctx: ActiveContext, query: PlacingQuery) {
  const c = await academicsCaller(ctx, ["ADMIN", "PRINCIPAL"]);
  const place = await collegePlace(c.schoolId);
  const [running, roll, everybody, programmes] = await Promise.all([
    runningYear(c.schoolId, c.timeZone),
    rollOf(c.schoolId, c.timeZone),
    factsOf(db, c.schoolId),
    db.programme.findMany({ where: { schoolId: c.schoolId }, select: { id: true, code: true } }),
  ]);
  const year = query.year ?? running.startYear;
  const span = yearSpan(year);
  const here = new Set(roll.filter((s) => onRolls(s, span)).map((s) => s.id));
  const codes = new Map(programmes.map((p) => [p.id, p.code]));
  const earliest = Math.max(Math.min(running.startYear, ...roll.map((s) => Number(s.joined.slice(0, 4)))), running.startYear - 9);
  const years = Array.from({ length: running.startYear - earliest + 1 }, (_, i) => running.startYear - i);
  const students = everybody.filter((s) => here.has(s.id) && (!query.programmeId || (s.enrolment ?? s.seat)?.programmeId === query.programmeId));
  const show = query.show ?? "MISSING";
  const find = query.q?.trim().toLowerCase() ?? "";
  const listed = students.filter(
    (s) => (show === "ALL" || (show === "DIFFERS" ? differs(s) : missingOf(s).length > 0)) && (!find || s.name.toLowerCase().includes(find) || (s.studentCode ?? "").toLowerCase().includes(find)),
  );
  return { c, state: place?.state ?? null, year, years, codes, students, listed };
}

function rowOf(s: Facts, codes: Map<string, string>): PlacingRow {
  const e = s.enrolment;
  const recorded = recordedCategory(s.category);
  return {
    studentMembershipId: s.id,
    name: s.name,
    studentCode: s.studentCode,
    programmeCode: codes.get((e ?? s.seat)?.programmeId ?? "") ?? null,
    yearOfEntry: e?.yearOfEntry ?? s.seat?.entryYear ?? null,
    yearOfStudy: s.seat?.yearOfStudy ?? null,
    left: s.left,
    enrolled: e !== null && !s.back,
    ...(s.back ? { back: true } : {}),
    ...(e && s.feeGroupOpen ? { feeGroupOpen: true } : {}),
    hasSeat: s.seat !== null,
    seatProgrammeCode: e && s.seat && s.seat.programmeId !== e.programmeId ? (codes.get(s.seat.programmeId) ?? null) : null,
    socialCategory: recorded,
    recordedAs: recorded ? null : s.category,
    ewsYes: s.ews === true && !recorded,
    seatKind: e?.seatKind ?? null,
    seatShare: e?.seatShare ?? null,
    quota: e?.quota ?? null,
    quotaOfRound: Boolean(e?.roundId),
    feeGroup: e?.category ?? null,
    differs: differs(s),
    missing: missingOf(s),
  };
}

/** GET /api/v1/academics/placing: the students of a year, and what is not on record of each. */
export async function placingDesk(ctx: ActiveContext, query: PlacingQuery): Promise<Placing> {
  const { state, year, years, codes, students, listed } = await studentsOf(ctx, query);
  const pages = Math.max(1, Math.ceil(listed.length / PAGE));
  const page = Math.min(query.page ?? 1, pages);
  return {
    year,
    years: years.includes(year) ? years : [...years, year].sort((a, b) => b - a),
    categories: categoriesOffered(state)?.slice() ?? null,
    seatKinds: seatKindsOffered(state),
    counts: {
      students: students.length,
      noEnrolment: students.filter((s) => !s.enrolment || s.back).length,
      noCategory: students.filter((s) => !recordedCategory(s.category)).length,
      noSeatKind: students.filter((s) => !s.enrolment?.seatKind).length,
      differs: students.filter(differs).length,
    },
    rows: listed.slice((page - 1) * PAGE, page * PAGE).map((s) => rowOf(s, codes)),
    total: listed.length,
    page,
    pages,
  };
}

/**
 * The students of today's roll whom no yearly fee is asked of, since they have no enrolment in a programme, or only the
 * one that their leaving closed before they came back. One whose enrolment was cancelled or completed is not among them.
 */
export async function studentsNotPlaced(schoolId: string, programmeId?: string): Promise<{ studentMembershipId: string; name: string }[]> {
  const rows = await db.membership.findMany({
    where: { schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null, programmeEnrolments: { none: { status: "ACTIVE" } }, ...(programmeId ? { academicSeat: { programmeId } } : {}) },
    orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
    select: { id: true, status: true, leftAt: true, user: { select: { name: true, preferredName: true } }, academicSeat: { select: { programmeId: true, status: true } }, programmeEnrolments: { select: { programmeId: true, yearOfEntry: true, category: true, quota: true, seatKind: true, seatShare: true, placedAt: true, status: true, roundId: true } } },
  });
  return rows.filter((m) => !enrolmentOf(m.academicSeat, m.programmeEnrolments) || comeBack(m)).map((m) => ({ studentMembershipId: m.id, name: nameOf(m.user) }));
}

/* ------------------------------------------------------------ what a save would do */

type Answers = { programmeId?: string; yearOfEntry?: number; socialCategory?: SocialCategory; seatKind?: SeatKind; seatShare?: SeatShare | null; quota?: "CAP" | "INSTITUTE"; feeGroupToo?: boolean };
type Wanted = Answers & { studentMembershipId: string; line: number | null };
type Refusal = { key: TranslationKey; status?: 409 | 422; vars?: Record<string, string | number>; field?: string };
type Decision = {
  category: SocialCategory | null;
  seat: { programmeId: string; yearOfEntry: number; seatKind: SeatKind; seatShare: SeatShare | null } | null;
  create: boolean;
  quota?: AdmissionQuota;
  /** The enrolment a leaving closed is opened again. */
  reopen?: boolean;
  /** The fee group, corrected because the office asked for it. */
  feeGroup?: CollegeCategory;
};
type Rules = {
  state: string | null;
  /** One student alone: an answer that is on record may be changed. For several at once, and from a sheet, blanks are filled and no more. */
  correct: boolean;
};

const no = (key: TranslationKey, field?: string, status: 409 | 422 = 422, vars?: Record<string, string | number>): Refusal => ({ key, field, status, vars });

/** What a save would do for one student. A closed enrolment is opened by a seat said on the page, and never by a sheet sent back as it was. */
function decide(s: Facts, w: Wanted, rules: Rules): Decision | Refusal {
  const d = decideFacts(s, w, rules);
  if (isRefusal(d) || d.create || !s.enrolment) return d;
  const reopen = s.back && w.line === null && w.seatKind !== undefined;
  if (!w.feeGroupToo) return { ...d, reopen };
  if (!rules.correct || !s.feeGroupOpen) return no("collegeOffice.refuseFeeGroupOffered", "feeGroupToo", 409);
  const seatKind = d.seat?.seatKind ?? s.enrolment.seatKind;
  const group = isSeatKind(seatKind) ? feeGroupFor(d.category ?? s.category, seatKind) : null;
  if (!group) return isSeatKind(seatKind) ? no("collegeOffice.refuseCategoryFirst", "socialCategory") : no("collegeOffice.refuseSeatKindFirst", "seatKind");
  return { ...d, reopen, ...(group === s.enrolment.category ? {} : { feeGroup: group }) };
}

function decideFacts(s: Facts, w: Answers, rules: Rules): Decision | Refusal {
  const offered = categoriesOffered(rules.state) as readonly string[] | null;
  let category: SocialCategory | null = null;
  const recorded = recordedCategory(s.category);
  if (w.socialCategory && w.socialCategory !== recorded) {
    if (!offered) return no("collegeOffice.stateFirst", "socialCategory");
    if (!offered.includes(w.socialCategory)) return no("collegeOffice.refuseCategoryOfState", "socialCategory");
    if (recorded && !rules.correct) return no("collegeOffice.refusePlacedAlready", "socialCategory", 409);
    category = w.socialCategory;
  }
  const e = s.enrolment;
  if (!e && w.seatKind && s.left) return no("collegeOffice.refusePlacingLeft", "seatKind");
  if (!e && w.seatKind && s.seat?.status !== "ACTIVE") return no("collegeOffice.refusePlacingSeatFirst", "programmeId");
  if (w.programmeId && w.programmeId !== (e ?? s.seat)?.programmeId) return no("collegeOffice.refusePlacingProgramme", "programmeId");
  if (w.yearOfEntry !== undefined && w.yearOfEntry !== (e?.yearOfEntry ?? s.seat?.entryYear)) return no("collegeOffice.refusePlacingYear", "yearOfEntry");

  const seatKind = w.seatKind ?? (isSeatKind(e?.seatKind) ? e.seatKind : null);
  if (w.seatShare && !seatKind) return no("collegeOffice.refuseShareAlone", "seatKind");
  if (!w.seatKind && w.seatShare === undefined && !w.quota) return { category, seat: null, create: false };
  if (!seatKind) return { category, seat: null, create: false };
  if (w.seatKind && w.seatKind !== e?.seatKind && isReservedSeat(w.seatKind)) {
    if (!offered) return no("collegeOffice.stateFirst", "seatKind");
    if (!offered.includes(w.seatKind)) return no("collegeOffice.refuseSeatOfState", "seatKind");
  }
  if (e) {
    const stands = isSeatShare(e.seatShare) ? e.seatShare : null;
    // A share is a part of its kind, so one kind's share is not carried over to another.
    const seatShare = w.seatShare !== undefined ? w.seatShare : e.seatKind === seatKind ? stands : null;
    // Who gave the seat is the round's to say where there is one. Else the office's: corrected for a student alone, and for several only where nothing is on record of it.
    const asked = !e.roundId && !ownQuota(seatKind) && (rules.correct || (e.quota !== "CAP" && e.quota !== "INSTITUTE")) && w.quota !== e.quota ? w.quota : undefined;
    if (e.seatKind === seatKind && stands === seatShare && !asked) return { category, seat: null, create: false };
    if (!rules.correct && ((e.seatKind && e.seatKind !== seatKind) || (stands && stands !== seatShare))) return no("collegeOffice.refusePlacedAlready", "seatKind", 409);
    return { category, seat: { programmeId: e.programmeId, yearOfEntry: e.yearOfEntry, seatKind, seatShare }, create: false, quota: asked };
  }
  if (!s.seat) return no("collegeOffice.refusePlacingSeatFirst", "programmeId");
  const quota = ownQuota(seatKind) ?? w.quota;
  if (!feeGroupFor(category ?? s.category, seatKind)) return no("collegeOffice.refuseCategoryFirst", "socialCategory");
  // Neither round nor application says it, and a State scholarship hangs on it, so it is asked and not assumed.
  if (!quota) return no("collegeOffice.refuseRoundFirst", "quota");
  return { category, seat: { programmeId: s.seat.programmeId, yearOfEntry: s.seat.entryYear, seatKind, seatShare: w.seatShare ?? null }, create: true, quota };
}
const isRefusal = (d: Decision | Refusal): d is Refusal => "key" in d;

/* ------------------------------------------------------------ this year's fee */

type FeeBook = {
  structures: Map<string, { id: string; name: string; paise: number }>;
  plans: Map<string, { structureId: string; name: string; paise: number }>;
};
const FEE_LINES = { id: true, name: true, instalments: { select: { lines: { select: { amountPaise: true } } } } } as const;
const totalOf = (s: { instalments: { lines: { amountPaise: number }[] }[] }) => s.instalments.reduce((a, i) => a + i.lines.reduce((b, l) => b + l.amountPaise, 0), 0);
const structureKey = (programmeId: string | null, yearOfStudy: number | null, group: string | null) => `${programmeId}|${yearOfStudy}|${group}`;

async function feeBook(schoolId: string, academicYearId: string | null, ids: string[]): Promise<FeeBook> {
  if (!academicYearId) return { structures: new Map(), plans: new Map() };
  const [structures, plans] = await Promise.all([
    db.feeStructure.findMany({ where: { schoolId, academicYearId, programmeId: { not: null }, publishedAt: { not: null }, archivedAt: null }, select: { ...FEE_LINES, programmeId: true, yearOfStudy: true, category: true } }),
    db.studentFeePlan.findMany({ where: { schoolId, academicYearId, studentMembershipId: { in: ids } }, select: { studentMembershipId: true, structure: { select: FEE_LINES } } }),
  ]);
  return {
    structures: new Map(structures.map((s) => [structureKey(s.programmeId, s.yearOfStudy, s.category), { id: s.id, name: s.name, paise: totalOf(s) }])),
    plans: new Map(plans.map((p) => [p.studentMembershipId, { structureId: p.structure.id, name: p.structure.name, paise: totalOf(p.structure) }])),
  };
}

/* ------------------------------------------------------------ the save */

type Line = PlacingResult["lines"][number];

function lineOf(s: Facts, line: number | null, d: Decision, fees: FeeBook): Line {
  const category = d.category ?? recordedCategory(s.category);
  const seatKind = d.seat?.seatKind ?? s.enrolment?.seatKind ?? null;
  const feeGroup: string | null = d.create && d.seat ? feeGroupFor(category, d.seat.seatKind) : (d.feeGroup ?? s.enrolment?.category ?? null);
  const match = feeGroup ? fees.structures.get(structureKey((s.enrolment ?? s.seat)?.programmeId ?? null, s.seat?.yearOfStudy ?? null, feeGroup)) : undefined;
  const plan = fees.plans.get(s.id);
  const fee = (d.feeGroup ? (match ?? plan) : (plan ?? match)) ?? null;
  return {
    studentMembershipId: s.id,
    line,
    name: s.name,
    studentCode: s.studentCode,
    changes: [...(d.create || d.reopen ? ["ENROLMENT"] : []), ...(d.category ? ["CATEGORY"] : []), ...(d.seat && !d.create ? ["SEAT"] : []), ...(d.feeGroup ? ["FEE_GROUP"] : [])],
    socialCategory: category,
    seatKind,
    seatShare: d.seat ? d.seat.seatShare : (s.enrolment?.seatShare ?? null),
    feeGroup,
    feeName: fee?.name ?? null,
    feePaise: fee?.paise ?? null,
    ...(feeGroup && !fee && !s.seat ? { seatFirst: true } : {}),
    feeStays: Boolean(d.create && plan && plan.structureId !== match?.id),
    ...(d.feeGroup && plan && plan.structureId !== match?.id ? { feeMoves: true } : {}),
    otherGroup: isReservedSeat(seatKind) && category !== null && category !== "NT" && category !== seatKind,
  };
}

const isUnique = (error: unknown) => typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";

/** One transaction's lines, decided again on what stands inside it: another person of the office may have filled one in since. */
async function write(schoolId: string, userId: string, wanted: Wanted[], rules: Rules): Promise<Map<string, { facts: Facts; decision: Decision | Refusal }>> {
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const facts = new Map((await factsOf(tx, schoolId, wanted.map((w) => w.studentMembershipId))).map((s) => [s.id, s]));
    const out = new Map<string, { facts: Facts; decision: Decision | Refusal }>();
    for (const w of wanted) {
      const s = facts.get(w.studentMembershipId);
      if (!s) continue;
      const decision = decide(s, w, rules);
      out.set(s.id, { facts: s, decision });
      if (isRefusal(decision)) continue;
      if (decision.category) await putCategory(tx, { schoolId, studentMembershipId: s.id, category: decision.category, userId });
      const at = { schoolId, studentMembershipId: s.id };
      if (decision.reopen) await reopenEnrolment(tx, { ...at, programmeId: s.enrolment!.programmeId });
      if (decision.seat && decision.create) await createEnrolment(tx, { ...at, ...decision.seat, round: null, category: decision.category ?? s.category, quota: decision.quota, filledIn: true });
      else if (decision.seat) await setEnrolmentSeat(tx, { ...at, programmeId: decision.seat.programmeId, seatKind: decision.seat.seatKind, seatShare: decision.seat.seatShare, quota: decision.quota === "CAP" || decision.quota === "INSTITUTE" ? decision.quota : undefined });
      if (decision.feeGroup) await correctFeeGroup(tx, { ...at, programmeId: s.enrolment!.programmeId, feeGroup: decision.feeGroup });
      const changed = [...(decision.create || decision.reopen ? ["enrolment"] : []), ...(decision.category ? ["category"] : []), ...(decision.seat && !decision.create ? ["seat"] : []), ...(decision.feeGroup ? ["feeGroup"] : [])];
      // That something was filled in, and never what: a category is said in the record alone.
      if (changed.length) await audit({ schoolId, actorUserId: userId, action: "academics.placing", targetType: "Membership", targetId: s.id, meta: { changed } }, tx);
    }
    return out;
  });
}

async function writeOrRefuse(schoolId: string, userId: string, wanted: Wanted[], rules: Rules): ReturnType<typeof write> {
  try {
    return await write(schoolId, userId, wanted, rules);
  } catch (error) {
    // Two of the office at once: the second is told so, and the rest of its lines are written without that one.
    if (!isUnique(error)) throw error;
    if (wanted.length > 1) {
      const out: Awaited<ReturnType<typeof write>> = new Map();
      for (const w of wanted) for (const [id, v] of await writeOrRefuse(schoolId, userId, [w], rules)) out.set(id, v);
      return out;
    }
    const [facts] = await factsOf(db, schoolId, [wanted[0]!.studentMembershipId]);
    return new Map(facts ? [[facts.id, { facts, decision: no("collegeOffice.refuseEnrolledAlready", undefined, 409) }]] : []);
  }
}

async function settle(ctx: ActiveContext, wanted: Wanted[], opts: { preview: boolean; correct: boolean; refused?: PlacingResult["refused"] }): Promise<PlacingResult> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const [place, running, t] = await Promise.all([collegePlace(c.schoolId), runningYear(c.schoolId, c.timeZone), getT()]);
  const rules: Rules = { state: place?.state ?? null, correct: opts.correct };
  const ids = wanted.map((w) => w.studentMembershipId);
  const known = new Map((await factsOf(db, c.schoolId, ids)).map((s) => [s.id, s]));
  // Another college's student, and an id of nobody's, are the same answer.
  if (ids.some((id) => !known.has(id))) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  const fees = await feeBook(c.schoolId, running.id, ids);
  const done = new Map<string, { facts: Facts; decision: Decision | Refusal }>();
  if (opts.preview) {
    for (const w of wanted) {
      const facts = known.get(w.studentMembershipId)!;
      done.set(facts.id, { facts, decision: decide(facts, w, rules) });
    }
  } else {
    for (let i = 0; i < wanted.length; i += CHUNK) for (const [id, v] of await writeOrRefuse(c.schoolId, c.userId, wanted.slice(i, i + CHUNK), rules)) done.set(id, v);
  }
  const result: PlacingResult = { preview: opts.preview, placed: 0, changed: 0, unchanged: 0, lines: [], refused: [...(opts.refused ?? [])] };
  for (const w of wanted) {
    const { facts, decision } = done.get(w.studentMembershipId)!;
    if (isRefusal(decision)) {
      if (wanted.length === 1 && w.line === null) throw new RuleRefusal(decision.key, decision.status, decision.vars, decision.field);
      result.refused.push({ line: w.line, studentMembershipId: facts.id, name: facts.name, reason: t(decision.key, decision.vars) });
      continue;
    }
    const line = lineOf(facts, w.line, decision, fees);
    if (line.changes.length === 0) result.unchanged += 1;
    else if (decision.create || decision.reopen) result.placed += 1;
    else result.changed += 1;
    if (line.changes.length || wanted.length === 1) result.lines.push(line);
  }
  result.refused.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  return result;
}

/** POST /api/v1/academics/placing: one student, or many who share an answer. */
export async function placeStudents(ctx: ActiveContext, input: { students: (Answers & { studentMembershipId: string })[]; preview?: boolean }): Promise<PlacingResult> {
  // The same student twice in one call is one student: the last word is the answer.
  const wanted = [...new Map(input.students.map((s) => [s.studentMembershipId, { ...s, line: null }])).values()];
  return settle(ctx, wanted, { preview: input.preview === true, correct: wanted.length === 1 });
}

/* ------------------------------------------------------------ the sheet */

const HEAD = [
  "collegeOffice.placingCode",
  "collegeOffice.placingName",
  "collegeOffice.placingProgramme",
  "collegeOffice.placingYearOfEntry",
  "collegeOffice.feeGroup",
  "collegeOffice.socialCategory",
  "collegeOffice.seatKind",
  "collegeOffice.seatShare",
  "collegeOffice.placingRound",
] as const satisfies readonly TranslationKey[];
const ROUND_KEY = { CAP: "collegeOffice.placingRoundCAP", INSTITUTE: "collegeOffice.placingRoundINSTITUTE" } as const satisfies Record<"CAP" | "INSTITUTE", TranslationKey>;

/** The list as a sheet, in the reader's language: what is on record filled in, and the rest blank. */
export async function placingSheet(ctx: ActiveContext, query: PlacingQuery): Promise<{ filename: string; headers: string[]; rows: Record<string, string>[] }> {
  const { c, year, codes, listed } = await studentsOf(ctx, query);
  const t = await getT();
  const headers = HEAD.map((k) => t(k));
  const rows = listed.map((s) => {
    const r = rowOf(s, codes);
    const cells = [
      r.studentCode ?? "",
      r.name,
      r.programmeCode ?? "",
      r.yearOfEntry === null ? "" : String(r.yearOfEntry),
      r.feeGroup ? t(`collegeOffice.cat${r.feeGroup}` as TranslationKey) : "",
      r.socialCategory ? categoryWords(t, r.socialCategory) : "",
      r.seatKind ? seatWords(t, r.seatKind) : "",
      shareWords(t, r.seatShare),
      r.quota === "CAP" || r.quota === "INSTITUTE" ? t(ROUND_KEY[r.quota]) : "",
    ];
    return Object.fromEntries(headers.map((h, i) => [h, cells[i]!]));
  });
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.placing.sheet", targetType: "School", targetId: c.schoolId, meta: { year, students: rows.length } });
  return { filename: `category-and-seat-${year}.csv`, headers, rows };
}

const plain = (cell: string) => cell.trim().replace(/^'/, "").replace(/\s+/g, " ").toLowerCase();

/** Cells copied out of a spreadsheet stand apart by tabs; a name with a comma in it ("Patil, Ravi") stays one cell. */
const fromTabs = (text: string) => text.split(/\r?\n/).map((l) => l.split("\t").map((x) => (x.includes(",") && !/^".*"$/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join(",")).join("\n");

/** Every word this platform prints for a code, in each language it speaks, back to the code. */
function wordList<T extends string>(codes: readonly T[], say: (t: Translate, code: T) => string): Map<string, T> {
  const out = new Map<string, T>();
  for (const code of codes) {
    out.set(plain(code), code);
    out.set(plain(code.replace(/_/g, " ")), code);
    for (const locale of LANGUAGES) out.set(plain(say(translator(locale, "COLLEGE"), code)), code);
  }
  return out;
}

/** POST /api/v1/academics/placing/sheet: the list pasted back. It fills blanks; a line that cannot be read is refused by its number. */
export async function placeFromSheet(ctx: ActiveContext, input: { text: string; preview?: boolean }): Promise<PlacingResult> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const t = await getT();
  const { records, lineNumbers } = parseCsvRecords(input.text.includes("\t") ? fromTabs(input.text) : input.text);
  const refused: PlacingResult["refused"] = [];
  const headings = new Set<string>(LANGUAGES.flatMap((l) => HEAD.map((k) => plain(translator(l, "COLLEGE")(k)))));
  const categories = wordList(SOCIAL_CATEGORIES, categoryWords);
  const kinds = wordList(SEAT_KINDS, seatWords);
  const shares = wordList(SEAT_SHARES, shareWords);
  const rounds = wordList(["CAP", "INSTITUTE"] as const, (say, r) => say(ROUND_KEY[r]));
  const nobody = new Set(LANGUAGES.map((l) => plain(translator(l, "COLLEGE")("collegeOffice.seatShareNone"))));

  const lines: { line: number; code: string; name: string; programme: string; year: string; answers: Answers; bareNT: string | null }[] = [];
  const seen = new Set<string>();
  const refuse = (line: number, name: string | null, key: TranslationKey, vars?: Record<string, string | number>) => void refused.push({ line, studentMembershipId: null, name: name || null, reason: t(key, vars) });
  for (const [i, raw] of records.entries()) {
    const line = lineNumbers[i] ?? i + 1;
    const cells = raw.map((x) => x.trim().replace(/^'/, ""));
    if (cells.every((x) => !x)) continue;
    if (lines.length === 0 && refused.length === 0 && headings.has(plain(cells[0] ?? "")) && headings.has(plain(cells[1] ?? ""))) continue;
    const [code = "", name = "", programme = "", year = "", , category = "", seat = "", share = "", round = ""] = cells;
    if (!code) { refuse(line, name, "collegeOffice.sheetNoCode"); continue; }
    if (seen.has(code.toUpperCase())) { refuse(line, name, "collegeOffice.sheetTwice", { code }); continue; }
    seen.add(code.toUpperCase());
    const answers: Answers = {};
    let bareNT: string | null = null;
    // The platform's own words first, then the CET Cell's, which one reader alone knows.
    if (category) {
      const read = categories.get(plain(category)) ?? readAllotmentCells(category, "").socialCategory;
      // NT from before the groups were told apart is only what a record already says: it is no answer to fill in, and is refused below where the record does not say it.
      if (!read && !/^nt$/i.test(category) && !LANGUAGES.some((l) => plain(categoryWords(translator(l, "COLLEGE"), "NT")) === plain(category))) { refuse(line, name, "collegeOffice.sheetCategory", { word: category.slice(0, 40) }); continue; }
      if (read) answers.socialCategory = read;
      else bareNT = category.slice(0, 40);
    }
    if (seat) {
      const read = kinds.get(plain(seat));
      const allotted = read ? { seatKind: read, seatShare: null } : readAllotmentCells("", seat);
      if (!allotted.seatKind) { refuse(line, name, "collegeOffice.sheetSeat", { word: seat.slice(0, 40) }); continue; }
      answers.seatKind = allotted.seatKind;
      if (allotted.seatShare) answers.seatShare = allotted.seatShare;
    }
    if (share && !nobody.has(plain(share))) {
      const read = shares.get(plain(share));
      if (!read) { refuse(line, name, "collegeOffice.sheetShare", { word: share.slice(0, 40) }); continue; }
      answers.seatShare = read;
    }
    if (round) {
      const read = rounds.get(plain(round));
      if (!read) { refuse(line, name, "collegeOffice.sheetRound", { word: round.slice(0, 40) }); continue; }
      answers.quota = read;
    }
    lines.push({ line, code, name, programme, year, answers, bareNT });
    if (lines.length > MAX_LINES) throw new RuleRefusal("collegeOffice.sheetTooLong", 422, { max: MAX_LINES }, "text");
  }
  if (lines.length === 0 && refused.length === 0) throw new RuleRefusal("collegeOffice.sheetEmpty", 422, undefined, "text");

  const [students, programmes] = await Promise.all([
    lines.length ? db.membership.findMany({ where: { schoolId: c.schoolId, role: "STUDENT", studentCode: { in: lines.flatMap((l) => [l.code, l.code.toUpperCase()]) } }, select: { id: true, studentCode: true, pupilRecord: { select: { category: true } } } }) : [],
    db.programme.findMany({ where: { schoolId: c.schoolId }, select: { id: true, code: true } }),
  ]);
  const byCode = new Map(students.map((s) => [s.studentCode!.toUpperCase(), s]));
  const programmeOf = new Map(programmes.map((p) => [plain(p.code), p.id]));
  const wanted: Wanted[] = [];
  for (const l of lines) {
    const student = byCode.get(l.code.toUpperCase());
    if (!student) { refuse(l.line, l.name, "collegeOffice.sheetNoStudent", { code: l.code.slice(0, 40) }); continue; }
    if (l.bareNT && recordedCategory(student.pupilRecord?.category) !== "NT") { refuse(l.line, l.name, "collegeOffice.sheetCategory", { word: l.bareNT }); continue; }
    const programmeId = l.programme ? programmeOf.get(plain(l.programme)) : undefined;
    if (l.programme && !programmeId) { refuse(l.line, l.name, "collegeOffice.refusePlacingProgramme"); continue; }
    if (l.year && !/^\d{4}$/.test(l.year)) { refuse(l.line, l.name, "collegeOffice.refusePlacingYear"); continue; }
    wanted.push({ studentMembershipId: student.id, line: l.line, ...l.answers, ...(programmeId ? { programmeId } : {}), ...(l.year ? { yearOfEntry: Number(l.year) } : {}) });
  }
  return settle(ctx, wanted, { preview: input.preview === true, correct: false, refused });
}

