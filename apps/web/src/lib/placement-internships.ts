import "server-only";
import {
  AICTE_INTERNSHIP_BTECH,
  INTERNSHIP_DIARY_DAY_HOURS,
  INTERNSHIP_KINDS,
  INTERNSHIP_MODES,
  INTERNSHIP_RULE_KINDS,
  LAW_INTERNSHIP_WINDOWS,
  PLACEMENT_SECTORS,
  internshipKindsFor,
  internshipRuleFor,
  isLawInternshipKind,
  markOfItems,
  type InternshipEdit,
  type InternshipEvaluate,
  type InternshipHost,
  type InternshipItemMark,
  type InternshipPropose,
  type InternshipRuleKind,
  type InternshipRuleOf,
  type InternshipView,
} from "@edulink/contracts";
import { streamsOf } from "./streams";
import { db } from "./db";
import { audit } from "./audit";
import { notify, notifyGuardians } from "./notify";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { assertModuleOn } from "./modules";
import { readJson, writeJson } from "./json";
import { nameOf, spendTicket } from "./placement";
import { addDaysToKey, dateKeyInZone, isDateKey, isoToDisplayDate, todayKey, zonedStartOfDay } from "./dates";
import { readPassingRules, zoneOf } from "./academics";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";
import type { TranslationKey } from "./i18n/dictionary";

/**
 * INTERNSHIPS UNDER THE AICTE POLICY (the placement module, 4 October 2026;
 * the rule and its source are AICTE_INTERNSHIP_BTECH in packages/contracts).
 *
 *   PROPOSED   the student names the company or institution, the kind
 *              (industry, research, the family's business), the dates, the
 *              hours and the window — after which semester
 *   APPROVED   the cell (TPO) or the HOD approves it, naming the faculty
 *              member who supervises; or REFUSED with a reason
 *   SUBMITTED  the student has kept the diary and handed in the report
 *   EVALUATED  the industry supervisor's grade, the faculty visit and the
 *              viva are recorded (the supervising faculty, the HOD or the cell)
 *   CREDITED   the cell or the HOD decides the credits — never computed from
 *              the hours here — and the programme's running total may not
 *              pass the policy's maximum. A family business needs the
 *              parent's declaration first.
 *
 * THE RULE IS THE STUDENT'S PROGRAMME'S (the owner's decision on TA-469 and
 * TA-495, 14 November 2026; internshipRuleFor in packages/contracts): the
 * 20 credits hold only where the programme's stored regulator is AICTE (and
 * for a student with no seat yet, as before); under any other regulator the
 * running total stops at the programme's total credits, as its scheme sets
 * them. Under either an internship may follow any semester of the programme:
 * the AICTE policy only suggests its schedule, which the forms and the
 * staff's pages say in words (RESEARCH-09, 22 December 2026). A law internship keeps its own windows.
 *
 *   CANCELLED  the student withdrew a proposal, or the cell or the HOD
 *              cancelled it with a reason before it was evaluated. The row
 *              stays and no count reads it: every count names the states it
 *              takes, and none of them names this one
 *
 * A CORRECTION (24 December 2026): the student corrects a proposal until it
 * is decided; from then on the cell or the HOD does, up to the credits, extends
 * it and names another supervising teacher. Every write takes the row's lock
 * first and judges the row it finds then, so that two at once lose nothing.
 *
 * `credits` has ONE WRITER, `evaluateInternship`; the exam cell reads it
 * through `internshipCredits` / `internshipCreditsForTerm` below.
 */

type Tx = typeof db;
const DECIDERS: readonly Role[] = ["TPO", "HOD"];
const EVALUATORS: readonly Role[] = ["TPO", "HOD", "FACULTY"];
const READERS: readonly Role[] = ["TPO", "HOD", "FACULTY", "ADMIN", "PRINCIPAL"];

async function staffOf(ctx: ActiveContext, roles: readonly Role[]) {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "PLACEMENT");
  return { schoolId: ctx.schoolId, membershipId: ctx.membershipId, userId: ctx.user.id, role: ctx.role };
}

/**
 * An HOD reads and decides the internships of their own department's
 * students (the academics module's Department they head, by the programme
 * of each student's seat); an HOD who heads no department yet reads the
 * college's. Null means "no narrowing".
 */
export async function hodStudents(me: { schoolId: string; membershipId: string; role: Role }): Promise<Set<string> | null> {
  if (me.role !== "HOD") return null;
  // Every department they head (one head may hold two, TA-275): the head told of a proposal finds it on this list.
  const depts = await db.department.findMany({ where: { schoolId: me.schoolId, hodMembershipId: me.membershipId }, select: { id: true } });
  if (depts.length === 0) return null;
  const seats = await db.studentProgramme.findMany({ where: { schoolId: me.schoolId, programme: { departmentId: { in: depts.map((d) => d.id) } } }, select: { studentMembershipId: true } });
  return new Set(seats.map((x) => x.studentMembershipId));
}

/** The head told of a student's proposal: the student's own; where none is on record, the heads with no department, whose list is the whole college's (hodStudents). */
async function headsWhoDecide(schoolId: string, studentMembershipId: string) {
  const heads = await db.membership.findMany({ where: { schoolId, role: "HOD", status: "ACTIVE", leftAt: null }, select: { id: true, userId: true, role: true } });
  const seat = await db.studentProgramme.findUnique({ where: { studentMembershipId }, select: { programme: { select: { departmentId: true } } } });
  const depts = await db.department.findMany({ where: { schoolId, hodMembershipId: { not: null } }, select: { id: true, hodMembershipId: true } });
  const own = heads.filter((h) => depts.some((d) => d.id === seat?.programme.departmentId && d.hodMembershipId === h.id));
  return own.length > 0 ? own : heads.filter((h) => !depts.some((d) => d.hodMembershipId === h.id));
}

type Row = Awaited<ReturnType<typeof db.internship.findFirstOrThrow>>;
type Detail = { city?: string; mode?: string; sector?: string; host?: InternshipHost };
/** `oneDay`: the single day of an old record, or of an installed phone, which has one box for it. */
type Visit = { on: string; mode: "ON_SITE" | "ONLINE" | "PHONE"; note: string; byUserId: string; oneDay?: true };
type DiaryDay = { on: string; hours: number; text: string };

const detailOf = (r: Row) => readJson<Detail>(r.detailJson, {});
const diaryOf = (r: Row) => readJson<DiaryDay[]>(r.diary, []);
/** The teacher's visits, oldest first. A row from before there could be several holds one day alone, which was a visit to the place. */
const visitsOf = (r: Row): Visit[] => (r.visitsJson ? readJson<Visit[]>(r.visitsJson, []) : r.facultyVisitAt ? [{ on: r.facultyVisitAt.toISOString().slice(0, 10), mode: "ON_SITE", note: "", byUserId: "", oneDay: true }] : []);
const known = <T extends string>(list: readonly T[], value: string | undefined): T | null => list.find((x) => x === value) ?? null;

/** Who reads: null for a guardian, who is shown neither the host's contact nor a typed reason or note. */
type Viewer = { role: string; membershipId: string } | null;
/** The contact of the person at the host, a private fact of somebody who is not at the college: the student's, the supervising teacher's and these desks' to read, and nobody else's. */
const HOST_READERS: readonly string[] = ["TPO", "IQAC"];
const readsHost = (r: Row, viewer: Viewer) => viewer !== null && (HOST_READERS.includes(viewer.role) || r.studentMembershipId === viewer.membershipId || r.facultyMembershipId === viewer.membershipId);

function detailView(r: Row, viewer: Viewer, zone: string, withdrawn: boolean): Partial<InternshipView> {
  const d = detailOf(r);
  const kindKnown = (INTERNSHIP_KINDS as readonly string[]).includes(r.kind);
  const staff = viewer !== null && viewer.role !== "STUDENT";
  const cancelled = r.status === "CANCELLED";
  return {
    kindNow: r.kind as InternshipView["kindNow"],
    ...(kindKnown ? {} : { kind: "INDUSTRY" as const }),
    city: d.city ?? null,
    mode: known(INTERNSHIP_MODES, d.mode),
    sector: known(PLACEMENT_SECTORS, d.sector),
    stipendPaise: r.stipendPaise,
    companyId: r.companyId,
    ...(d.host && readsHost(r, viewer) ? { host: d.host } : {}),
    certificateFileId: r.certificateFileId,
    daysConfirmed: r.daysConfirmed,
    visits: visitsOf(r).map((v) => ({ on: v.on, mode: v.mode, ...(staff ? { note: v.note } : {}) })),
    itemMarks: readJson<InternshipItemMark[]>(r.itemMarksJson, []),
    updatedAt: r.updatedAt.toISOString(),
    ...(cancelled ? { status: "REFUSED" as const, cancelledOn: dateKeyInZone(r.cancelledAt ?? r.updatedAt, zone), ...(viewer ? { cancelledReason: r.cancelledReason ?? "", cancelledByStudent: withdrawn } : {}) } : {}),
  };
}

/** The account that signs in today for each of these: one joined into another is that other. */
async function accountsNow(userIds: readonly string[]): Promise<Map<string, string>> {
  const now = new Map(userIds.map((x) => [x, x]));
  for (let ask = [...new Set(userIds)]; ask.length > 0; ) {
    const joined = new Map((await db.user.findMany({ where: { id: { in: ask }, mergedIntoUserId: { not: null } }, select: { id: true, mergedIntoUserId: true } })).map((x) => [x.id, x.mergedIntoUserId!]));
    for (const [first, last] of now) if (joined.has(last)) now.set(first, joined.get(last)!);
    ask = [...new Set(joined.values())];
  }
  return now;
}

export async function internshipViews(rows: readonly Row[], viewer: Viewer = null): Promise<InternshipView[]> {
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.flatMap((r) => [r.studentMembershipId, r.facultyMembershipId].filter((x): x is string => Boolean(x))))];
  const members = await db.membership.findMany({ where: { id: { in: ids } }, select: { id: true, userId: true, user: { select: { name: true, preferredName: true } } } });
  const name = new Map(members.map((m) => [m.id, nameOf(m.user)]));
  const userOf = new Map(members.map((m) => [m.id, m.userId]));
  const cancellers = await accountsNow(rows.flatMap((r) => (r.status === "CANCELLED" && r.cancelledByUserId ? [r.cancelledByUserId] : [])));
  const zone = await zoneOf(rows[0]!.schoolId);
  const rules = await internshipRulesOf(rows.map((r) => r.studentMembershipId));
  return rows.map((r) => ({
    id: r.id,
    studentMembershipId: r.studentMembershipId,
    studentName: name.get(r.studentMembershipId) ?? "",
    companyName: r.companyName,
    kind: r.kind as InternshipView["kind"],
    from: r.fromKey,
    to: r.toKey,
    hours: r.hours,
    credits: r.credits,
    windowSemester: r.windowSemester,
    supervisorName: r.supervisorName,
    facultyMembershipId: r.facultyMembershipId,
    facultyName: r.facultyMembershipId ? (name.get(r.facultyMembershipId) ?? null) : null,
    diary: diaryOf(r),
    hasReport: Boolean(r.reportFileId),
    reportFileId: r.reportFileId,
    industryGrade: (r.industryGrade as InternshipView["industryGrade"]) ?? null,
    facultyVisitAt: r.facultyVisitAt?.toISOString() ?? null,
    vivaMarks: r.vivaMarks,
    status: r.status as InternshipView["status"],
    needsDeclaration: r.kind === "FAMILY_BUSINESS",
    hasDeclaration: Boolean(r.parentDeclarationFileId),
    declarationFileId: r.parentDeclarationFileId,
    creditedAt: r.creditedAt?.toISOString() ?? null,
    rule: rules.get(r.studentMembershipId)?.kind ?? "AICTE",
    creditsMax: rules.get(r.studentMembershipId)?.creditsMax ?? AICTE_INTERNSHIP_BTECH.creditsMax,
    ...(rules.get(r.studentMembershipId)?.uncapped ? { uncapped: true } : {}),
    ...detailView(r, viewer, zone, r.cancelledByUserId !== null && cancellers.get(r.cancelledByUserId) === userOf.get(r.studentMembershipId)),
  }));
}

/**
 * The rule each student's internships are held to, by the regulator of their seat's programme and its scheme's total
 * credits (TA-469, TA-495). The total is read as the exam cell reads it for a finished programme (readPassingRules, as
 * programmeFinished does). No seat: the AICTE rule, as before. A programme with no stream is of the college's only one,
 * where it has one, as the councils' norms read it (academics.ts).
 */
export async function internshipRulesOf(studentMembershipIds: readonly string[]): Promise<Map<string, InternshipRuleOf>> {
  const ids = [...new Set(studentMembershipIds)];
  const seats = ids.length ? await db.studentProgramme.findMany({ where: { studentMembershipId: { in: ids } }, select: { studentMembershipId: true, schoolId: true, programme: { select: { regulator: true, durationYears: true, stream: true, level: true } }, scheme: { select: { passingRules: true } } } }) : [];
  const only = new Map(await Promise.all([...new Set(seats.map((s) => s.schoolId))].map(async (id) => [id, await onlyStreamOf(id)] as const)));
  const bySeat = new Map(seats.map((s) => [s.studentMembershipId, internshipRuleFor({ regulator: s.programme.regulator, stream: s.programme.stream ?? only.get(s.schoolId), level: s.programme.level, durationYears: s.programme.durationYears, totalCredits: readPassingRules(s.scheme.passingRules).totalCredits })]));
  return new Map(ids.map((id) => [id, bySeat.get(id) ?? internshipRuleFor(null)]));
}
const onlyStreamOf = async (schoolId: string) => { const streams = await streamsOf(schoolId); return streams.length === 1 ? streams[0]! : null; };
export async function internshipRuleOf(studentMembershipId: string): Promise<InternshipRuleOf> {
  return (await internshipRulesOf([studentMembershipId])).get(studentMembershipId) ?? internshipRuleFor(null);
}

export const internshipRule = { creditsMin: AICTE_INTERNSHIP_BTECH.creditsMin, creditsMax: AICTE_INTERNSHIP_BTECH.creditsMax, hoursMin: AICTE_INTERNSHIP_BTECH.hoursMin, hoursMax: AICTE_INTERNSHIP_BTECH.hoursMax, windows: [...AICTE_INTERNSHIP_BTECH.windows] };

async function creditsSoFar(studentMembershipId: string, exceptId?: string, tx: Pick<Tx, "internship"> = db): Promise<number> {
  const rows = await tx.internship.findMany({ where: { studentMembershipId, status: "CREDITED", ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { credits: true } });
  return rows.reduce((a, r) => a + (r.credits ?? 0), 0);
}

/** A student's own internships, with the credits CREDITED so far and the rule their programme holds them to. */
export async function myInternships(studentMembershipId: string) {
  const rows = await db.internship.findMany({ where: { studentMembershipId }, orderBy: { fromKey: "desc" } });
  return { internships: await internshipViews(rows, { role: "STUDENT", membershipId: studentMembershipId }), creditsTotal: await creditsSoFar(studentMembershipId), rule: await internshipRuleOf(studentMembershipId) };
}

/** The states in the order a desk works through them, and how many rows one page holds. */
const DESK_ORDER: readonly string[] = ["PROPOSED", "SUBMITTED", "EVALUATED", "APPROVED", "CREDITED", "REFUSED", "CANCELLED"];
const INTERNSHIP_PAGE = 500;

/** The staff's list: the cell, the HOD, the office and the principal read the college's; a faculty member the internships they supervise. */
export async function listInternships(ctx: ActiveContext, page = 1, supervisedOnly = false) {
  const me = await staffOf(ctx, READERS);
  const department = await hodStudents(me);
  // What waits for this desk comes first: ordered by the state's name, five hundred approved and credited rows hid every
  // new proposal and report. The order is worked out over every row, and one page of them is then read whole.
  const all = await db.internship.findMany({
    where: { schoolId: me.schoolId, ...(me.role === "FACULTY" || supervisedOnly ? { facultyMembershipId: me.membershipId } : {}), ...(department ? { studentMembershipId: { in: [...department] } } : {}) },
    orderBy: [{ fromKey: "desc" }, { id: "asc" }],
    select: { id: true, status: true },
  });
  const rank = (status: string) => (DESK_ORDER.includes(status) ? DESK_ORDER.indexOf(status) : DESK_ORDER.length);
  const ordered = all.map((r, at) => ({ ...r, at })).sort((a, b) => rank(a.status) - rank(b.status) || a.at - b.at);
  const pages = Math.max(1, Math.ceil(ordered.length / INTERNSHIP_PAGE));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
  const ids = ordered.slice((current - 1) * INTERNSHIP_PAGE, current * INTERNSHIP_PAGE).map((r) => r.id);
  const found = new Map((ids.length ? await db.internship.findMany({ where: { id: { in: ids } } }) : []).map((r) => [r.id, r]));
  const rows = ids.map((id) => found.get(id)).filter((r): r is Row => Boolean(r));
  const internships = await internshipViews(rows, me);
  // The rules the college's programmes follow (an archived one's left out) and those of the internships listed (a student with no seat is held to AICTE's): the sentences the staff read (TA-469).
  const programmes = await db.programme.findMany({ where: { schoolId: me.schoolId, archivedAt: null }, select: { regulator: true, stream: true, level: true } });
  const only = await onlyStreamOf(me.schoolId);
  const followed = programmes.map((p) => internshipRuleFor({ regulator: p.regulator, stream: p.stream ?? only, level: p.level, durationYears: 1, totalCredits: 1 }));
  const held = new Set<InternshipRuleKind>([...followed.map((r) => r.kind), ...internships.map((i) => i.rule)]);
  const ruleKinds = INTERNSHIP_RULE_KINDS.filter((k) => held.has(k));
  return { internships, total: ordered.length, page: current, pages, from: ids.length ? (current - 1) * INTERNSHIP_PAGE + 1 : 0, to: (current - 1) * INTERNSHIP_PAGE + ids.length, creditsTotal: null, rule: internshipRule, ruleKinds: ruleKinds.length ? ruleKinds : (["AICTE"] as InternshipRuleKind[]), uncapped: followed.some((r) => r.uncapped) || internships.some((i) => i.uncapped), canDecide: DECIDERS.includes(me.role) };
}

/** The dates, the kind and the semester of a proposal or of a correction; on a correction only what changes is judged, so that an old row with another mistake can still be mended. */
type ProposalRules = { kinds: readonly string[]; rule: InternshipRuleOf };
const proposalRules = async (schoolId: string, studentMembershipId: string): Promise<ProposalRules> => ({ kinds: internshipKindsFor(await streamsOf(schoolId)), rule: await internshipRuleOf(studentMembershipId) });
function checkProposal({ kinds, rule }: ProposalRules, next: { from: string; to: string; kind: string; windowSemester: number }, was?: Row): void {
  if (!isDateKey(next.from)) throw new RuleRefusal("placement.refuseInternshipDates", 422, undefined, "from");
  if (!isDateKey(next.to) || next.to < next.from) throw new RuleRefusal("placement.refuseInternshipDates", 422, undefined, "to");
  // The kinds a college offers follow its streams (stream records, 5 Oct 2026): a law college's COURT, FIRM and
  // LEGAL_AID, which may sit after semester 8 or 10 too; a management college's SUMMER.
  if (was?.kind !== next.kind && !kinds.includes(next.kind)) throw new RuleRefusal("streamRecords.refuseInternshipKind", 422, undefined, "kind");
  // Any semester of the student's programme (TA-469, TA-495, and RESEARCH-09 for AICTE's, whose policy suggests a
  // schedule and lets a college vary it); a law internship keeps its own.
  if (was && was.kind === next.kind && was.windowSemester === next.windowSemester) return;
  if (isLawInternshipKind(next.kind)) {
    if (!(LAW_INTERNSHIP_WINDOWS as readonly number[]).includes(next.windowSemester)) throw new RuleRefusal("placement.refuseLawInternshipWindow", 422, undefined, "windowSemester");
  } else if (!rule.windows.includes(next.windowSemester)) {
    throw new RuleRefusal("placement.refuseInternshipSemester", 422, { max: rule.windows.length }, "windowSemester");
  }
}

/** The details as they will stand: what was not sent stays, null clears. */
function nextDetail(was: Detail, input: Pick<InternshipEdit, "city" | "mode" | "sector" | "host">): string | null {
  const next: Detail = { ...was };
  if (input.city !== undefined) next.city = input.city || undefined;
  if (input.mode !== undefined) next.mode = input.mode ?? undefined;
  if (input.sector !== undefined) next.sector = input.sector ?? undefined;
  if (input.host !== undefined) next.host = input.host ?? undefined;
  return Object.values(next).some((v) => v !== undefined) ? writeJson(next) : null;
}

const tell = (userId: string, schoolId: string, titleKey: TranslationKey, titleVars: Record<string, string>, url: string, body?: string) => notify({ userId, schoolId, kind: "SYSTEM", titleKey, titleVars, body, url }).catch(() => undefined);
/** The student of an internship, once. */
async function tellStudent(row: Row, titleKey: TranslationKey, body?: string, vars: Record<string, string> = {}) {
  const student = await db.membership.findFirst({ where: { id: row.studentMembershipId, leftAt: null }, select: { userId: true } });
  if (student) await tell(student.userId, row.schoolId, titleKey, { company: row.companyName, ...vars }, "/student/placement", body);
}
/** A supervising teacher, unless they are the one who did it or have left. */
async function tellTeacher(row: Row, facultyMembershipId: string | null, byUserId: string, titleKey: TranslationKey) {
  if (!facultyMembershipId) return;
  const teacher = await db.membership.findFirst({ where: { id: facultyMembershipId, leftAt: null }, select: { userId: true } });
  if (teacher && teacher.userId !== byUserId) await tell(teacher.userId, row.schoolId, titleKey, { company: row.companyName }, "/faculty/supervision");
}
/** Whoever decides a student's proposals: the cell and the head of the student's department. */
async function tellDeciders(row: Row, titleKey: TranslationKey) {
  const told = [...(await db.membership.findMany({ where: { schoolId: row.schoolId, role: "TPO", status: "ACTIVE", leftAt: null }, select: { userId: true, role: true } })), ...(await headsWhoDecide(row.schoolId, row.studentMembershipId))];
  await Promise.all(told.map((p) => tell(p.userId, row.schoolId, titleKey, { company: row.companyName }, p.role === "HOD" ? "/hod/projects" : "/placement/internships")));
}

/**
 * The row under its lock, and what is done with it: of two writes at one moment the second waits here and reads what the
 * first left. `withStudents` locks every internship of the student, in one order: the credits are held to their total.
 */
async function underLock<T>(row: Pick<Row, "id" | "schoolId" | "studentMembershipId">, work: (tx: Tx, now: Row) => Promise<T>, withStudents = false): Promise<T> {
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    if (withStudents) await tx.$queryRaw`SELECT "id" FROM "Internship" WHERE "studentMembershipId" = ${row.studentMembershipId} AND "schoolId" = ${row.schoolId} ORDER BY "id" FOR UPDATE`;
    else await tx.$queryRaw`SELECT "id" FROM "Internship" WHERE "id" = ${row.id} AND "schoolId" = ${row.schoolId} FOR UPDATE`;
    const now = await tx.internship.findFirst({ where: { id: row.id, schoolId: row.schoolId } });
    if (!now) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
    return work(tx, now);
  });
}

export async function proposeInternship(ctx: ActiveContext, input: InternshipPropose): Promise<InternshipView> {
  if (ctx.role !== "STUDENT" || !ctx.schoolId || !ctx.membershipId) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "PLACEMENT");
  const rules = await proposalRules(ctx.schoolId, ctx.membershipId);
  checkProposal(rules, input);
  const [schoolId, studentMembershipId] = [ctx.schoolId, ctx.membershipId];
  // The same company for the same days, still waiting, is a second press of one form: one proposal, told once.
  const { row, made } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "Membership" WHERE "id" = ${studentMembershipId} AND "schoolId" = ${schoolId} FOR UPDATE`;
    const same = await tx.internship.findFirst({ where: { schoolId, studentMembershipId, status: "PROPOSED", companyName: input.companyName, kind: input.kind, fromKey: input.from, toKey: input.to } });
    if (same) return { row: same, made: false };
    const created = await tx.internship.create({
      data: { schoolId, studentMembershipId, companyName: input.companyName, kind: input.kind, fromKey: input.from, toKey: input.to, hours: input.hours, windowSemester: input.windowSemester, supervisorName: input.supervisorName, detailJson: nextDetail({}, input), stipendPaise: input.stipendPaise ?? null },
    });
    return { row: created, made: true };
  });
  if (!made) return (await internshipViews([row], { role: "STUDENT", membershipId: studentMembershipId }))[0]!;
  await audit({ schoolId: ctx.schoolId, actorUserId: ctx.user.id, action: "placement.internship.propose", targetType: "Internship", targetId: row.id, meta: { kind: input.kind, window: input.windowSemester, rule: rules.rule.kind } });
  await tellDeciders(row, "placement.notifInternshipProposed");
  return (await internshipViews([row], { role: "STUDENT", membershipId: ctx.membershipId }))[0]!;
}

async function ownInternship(ctx: ActiveContext, id: string) {
  if (ctx.role !== "STUDENT" || !ctx.schoolId || !ctx.membershipId) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "PLACEMENT");
  const row = await db.internship.findFirst({ where: { id, studentMembershipId: ctx.membershipId } });
  if (!row) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
  return { row, me: { role: "STUDENT" as const, membershipId: ctx.membershipId, userId: ctx.user.id } };
}

/** The staff's row: any of the college's for the cell, a head's own departments', a teacher's own; where `supervised` says so, what a head supervises in another department too. */
async function deskInternship(ctx: ActiveContext, id: string, roles: readonly Role[], supervised = false) {
  const me = await staffOf(ctx, roles);
  const row = await db.internship.findFirst({ where: { id, schoolId: me.schoolId } });
  if (!row) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
  const supervises = supervised && row.facultyMembershipId === me.membershipId;
  if (me.role === "FACULTY" && !supervises) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
  const department = await hodStudents(me);
  if (department && !department.has(row.studentMembershipId) && !supervises) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
  return { me, row };
}

async function supervisorOf(schoolId: string, facultyMembershipId: string | null): Promise<string> {
  const found = facultyMembershipId ? await db.membership.findFirst({ where: { id: facultyMembershipId, schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null }, select: { id: true } }) : null;
  if (!found) throw new RuleRefusal("placement.refuseNeedSupervisor", 422, undefined, "facultyMembershipId");
  return found.id;
}

/** A day in the diary: only while the internship is approved or submitted, within its dates and never a day that has not come. */
export async function addDiaryEntry(ctx: ActiveContext, id: string, entry: DiaryDay): Promise<InternshipView> {
  const { row: found, me } = await ownInternship(ctx, id);
  const today = todayKey(await zoneOf(found.schoolId));
  const updated = await underLock(found, async (tx, row) => {
    if (!["APPROVED", "SUBMITTED"].includes(row.status)) throw new RuleRefusal("placement.refuseDiaryState", 409);
    if (!isDateKey(entry.on) || entry.on < row.fromKey || entry.on > row.toKey) throw new RuleRefusal("placement.refuseDiaryDate", 422, undefined, "on");
    if (entry.on > today) throw new RuleRefusal("placement.refuseDiaryAhead", 422, undefined, "on");
    // A day's hours, all its entries together, stop at the cap the form's field shows (A3-journeys-22): the server's rule, not the browser's.
    const before = diaryOf(row);
    // The same words about the same day are a second press of one form, not a second entry.
    if (before.some((d) => d.on === entry.on && Number(d.hours) === entry.hours && d.text === entry.text)) return row;
    const that = before.filter((d) => d.on === entry.on).reduce((a, d) => a + (Number(d.hours) || 0), 0);
    if (!(entry.hours > 0) || that + entry.hours > INTERNSHIP_DIARY_DAY_HOURS) throw new RuleRefusal("placement.refuseDiaryHours", 422, { max: INTERNSHIP_DIARY_DAY_HOURS, date: isoToDisplayDate(entry.on), have: that }, "hours");
    const diary = [...before, { on: entry.on, hours: entry.hours, text: entry.text }].sort((a, b) => a.on.localeCompare(b.on));
    return tx.internship.update({ where: { id }, data: { diary: writeJson(diary) } });
  });
  return (await internshipViews([updated], me))[0]!;
}

/**
 * A day written by mistake, taken off by the student until the internship is evaluated: without this a wrong day stayed
 * for good and held the dates where they were (holdRecordedDays). It is named by all it says, so that a second press
 * takes no other entry of that day.
 */
export async function removeDiaryEntry(ctx: ActiveContext, id: string, entry: DiaryDay): Promise<InternshipView> {
  const { row: found, me } = await ownInternship(ctx, id);
  // A form sends a line break as two characters.
  const plain = (text: string) => text.replace(/\r\n/g, "\n");
  const updated = await underLock(found, async (tx, row) => {
    if (!["APPROVED", "SUBMITTED"].includes(row.status)) throw new RuleRefusal("placement.refuseDiaryState", 409);
    const diary = diaryOf(row);
    const at = diary.findIndex((d) => d.on === entry.on && Number(d.hours) === entry.hours && plain(d.text) === plain(entry.text));
    if (at < 0) throw new RuleRefusal("placement.refuseDiaryGone", 409);
    return tx.internship.update({ where: { id }, data: { diary: writeJson(diary.filter((_, n) => n !== at)) } });
  });
  await audit({ schoolId: found.schoolId, actorUserId: ctx.user.id, action: "placement.internship.diary.remove", targetType: "Internship", targetId: id, meta: { on: entry.on } });
  return (await internshipViews([updated], me))[0]!;
}

/**
 * The report (which moves an approved internship to SUBMITTED), the host's certificate, or, for a family business, the
 * parent's declaration: each an upload ticket of the student's. A certificate often comes after the credits: one may
 * still be added then, and one that is there is no longer replaced.
 */
export async function attachInternshipFile(ctx: ActiveContext, id: string, input: { kind: "REPORT" | "DECLARATION" | "CERTIFICATE"; fileId: string | null }, opts: { storedFileId?: string | null } = {}): Promise<InternshipView> {
  const { row: found, me } = await ownInternship(ctx, id);
  const judge = (row: Row) => {
    if (row.status === "CANCELLED") throw new RuleRefusal("placement.refuseInternshipCancelled", 409);
    if (input.kind === "DECLARATION" && row.kind !== "FAMILY_BUSINESS") throw new RuleRefusal("placement.refuseDeclarationKind", 422, undefined, "kind");
    if (input.kind === "REPORT" && !["APPROVED", "SUBMITTED"].includes(row.status)) throw new RuleRefusal("placement.refuseReportState", 409);
    if (input.kind === "CERTIFICATE" && !["APPROVED", "SUBMITTED", "EVALUATED", "CREDITED"].includes(row.status)) throw new RuleRefusal("placement.refuseCertificateState", 409);
    if (input.kind === "CERTIFICATE" && row.status === "CREDITED" && row.certificateFileId) throw new RuleRefusal("placement.refuseCertificateCredited", 409);
  };
  // Judged before the ticket is spent, so that a refusal leaves the upload usable, and again under the lock.
  judge(found);
  const fileId = opts.storedFileId ?? (await spendTicket(ctx.user.id, input.fileId, "fileId"));
  if (!fileId) throw new RuleRefusal("placement.refuseTicket", 422, undefined, "fileId");
  const updated = await underLock(found, async (tx, row) => {
    judge(row);
    return tx.internship.update({
      where: { id },
      data: input.kind === "REPORT" ? { reportFileId: fileId, status: row.status === "APPROVED" ? "SUBMITTED" : row.status } : input.kind === "CERTIFICATE" ? { certificateFileId: fileId } : { parentDeclarationFileId: fileId },
    });
  });
  await audit({ schoolId: found.schoolId, actorUserId: ctx.user.id, action: "placement.internship.file", targetType: "Internship", targetId: id, meta: { kind: input.kind } });
  return (await internshipViews([updated], me))[0]!;
}

/** The cell or the HOD approves (naming the supervising faculty member) or refuses a proposed internship. */
export async function decideInternship(ctx: ActiveContext, id: string, input: { approve: boolean; facultyMembershipId: string | null; reason: string }): Promise<InternshipView> {
  const { me, row: found } = await deskInternship(ctx, id, DECIDERS);
  if (found.status !== "PROPOSED") throw new RuleRefusal("placement.refuseInternshipDecided", 409);
  const teacher = input.approve ? await supervisorOf(me.schoolId, input.facultyMembershipId) : null;
  if (!input.approve && input.reason.trim().length < 3) throw new RuleRefusal("placement.refuseNeedReason", 422, undefined, "reason");
  const updated = await underLock(found, async (tx, row) => {
    if (row.status !== "PROPOSED") throw new RuleRefusal("placement.refuseInternshipDecided", 409);
    return tx.internship.update({
      where: { id },
      data: input.approve ? { status: "APPROVED", facultyMembershipId: teacher, decidedByUserId: me.userId, decidedAt: new Date() } : { status: "REFUSED", refusedReason: input.reason.trim(), decidedByUserId: me.userId, decidedAt: new Date() },
    });
  });
  await audit({ schoolId: me.schoolId, actorUserId: me.userId, action: input.approve ? "placement.internship.approve" : "placement.internship.refuse", targetType: "Internship", targetId: id });
  if (input.approve && updated.kind === "FAMILY_BUSINESS") await askForDeclaration(updated.studentMembershipId, me.schoolId, updated.companyName);
  await tellStudent(updated, input.approve ? "placement.notifInternshipApproved" : "placement.notifInternshipRefused", input.approve ? undefined : input.reason);
  if (input.approve) await tellTeacher(updated, teacher, me.userId, "placement.notifInternshipSupervise");
  return (await internshipViews([updated], me))[0]!;
}

/* ------------------------------------------------------------- corrections */

/** What was recorded inside the dates must stay inside them: the days of the diary, the visits and the days confirmed. */
function holdRecordedDays(row: Row, from: string, to: string) {
  const outside = diaryOf(row).find((d) => d.on < from || d.on > to);
  if (outside) throw new RuleRefusal("placement.refuseDatesDiary", 409, { date: isoToDisplayDate(outside.on) }, outside.on < from ? "from" : "to");
  // A visit is on the first day or later. One that already stood before it does not stop another correction.
  const visit = from > row.fromKey ? visitsOf(row).find((v) => v.on < from) : undefined;
  if (visit) throw new RuleRefusal("placement.refuseDatesVisit", 409, { date: isoToDisplayDate(visit.on) }, "from");
  if (row.daysConfirmed !== null && row.daysConfirmed > daysIn(from, to)) throw new RuleRefusal("placement.refuseDatesConfirmed", 409, { days: row.daysConfirmed }, "to");
}
/** Days from the first to the last, both counted. */
const daysIn = (from: string, to: string) => (to < from ? 0 : Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1);

/** The facts the credits were given on. The rest (where, how, the pay, whom to ask) may still be written once they are given. */
const CREDITED_ON = ["companyName", "kind", "from", "to", "hours", "windowSemester", "supervisorName"] as const;

/**
 * A correction. The student's own while the proposal waits; after that the cell's or the HOD's, who tell the student by
 * it. Only what is sent changes, and `seen` refuses a form opened before somebody else changed the row.
 */
export async function editInternship(ctx: ActiveContext, id: string, input: InternshipEdit): Promise<InternshipView> {
  const { row: found, me } = ctx.role === "STUDENT" ? await ownInternship(ctx, id) : await deskInternship(ctx, id, DECIDERS);
  const { seen, ...asked } = input;
  const state = (row: Row) => {
    if (row.status === "CANCELLED") throw new RuleRefusal("placement.refuseInternshipCancelled", 409);
    if (row.status === "REFUSED") throw new RuleRefusal("placement.refuseInternshipRefused", 409);
    if (me.role === "STUDENT" && row.status !== "PROPOSED") throw new RuleRefusal("placement.refuseEditDecided", 409);
  };
  state(found);
  if (!Object.values(asked).some((v) => v !== undefined)) throw new RuleRefusal("placement.refuseNothingToChange", 422);
  // The company of the list is the cell's word, and one of the companies this cell works with.
  if (asked.companyId !== undefined) {
    if (me.role !== "TPO") throw new AccessError("access.wrongRoleForThisAction");
    if (asked.companyId && !(await db.company.findFirst({ where: { id: asked.companyId, OR: [{ tenantLinks: { some: { schoolId: found.schoolId } } }, { createdBySchoolId: found.schoolId }] }, select: { id: true } }))) throw new RuleRefusal("placement.refuseCompanyNotListed", 422, undefined, "companyId");
  }
  // The contact at the host is written by whoever reads it.
  if (asked.host !== undefined && !readsHost(found, me)) throw new AccessError("access.wrongRoleForThisAction");
  const rules = await proposalRules(found.schoolId, found.studentMembershipId);
  const { before, after, changed } = await underLock(found, async (tx, row) => {
    state(row);
    if (seen && seen !== row.updatedAt.toISOString()) throw new RuleRefusal("placement.refuseInternshipChanged", 409);
    const next = { companyName: asked.companyName ?? row.companyName, kind: (asked.kind ?? row.kind) as string, from: asked.from ?? row.fromKey, to: asked.to ?? row.toKey, hours: asked.hours ?? row.hours, windowSemester: asked.windowSemester ?? row.windowSemester, supervisorName: asked.supervisorName ?? row.supervisorName };
    const was = { companyName: row.companyName, kind: row.kind, from: row.fromKey, to: row.toKey, hours: row.hours, windowSemester: row.windowSemester, supervisorName: row.supervisorName };
    const facts = CREDITED_ON.filter((k) => next[k] !== was[k]);
    if (row.status === "CREDITED" && facts.length) throw new RuleRefusal("placement.refuseEditCredited", 409);
    if (facts.length) checkProposal(rules, next, row);
    if (facts.includes("from") || facts.includes("to")) holdRecordedDays(row, next.from, next.to);
    const detailJson = nextDetail(detailOf(row), asked);
    const stipendPaise = asked.stipendPaise === undefined ? row.stipendPaise : asked.stipendPaise;
    // The link says which company of the list the one named here is: another name by the student or the head, who are not shown it, ends it.
    const companyId = asked.companyId !== undefined ? asked.companyId : me.role !== "TPO" && next.companyName !== row.companyName ? null : row.companyId;
    const names = [...facts, ...(detailJson !== nextDetail(detailOf(row), {}) ? ["details"] : []), ...(stipendPaise !== row.stipendPaise ? ["stipend"] : []), ...(companyId !== row.companyId ? ["company"] : [])];
    if (names.length === 0) return { before: row, after: row, changed: names };
    return { before: row, changed: names, after: await tx.internship.update({ where: { id }, data: { companyName: next.companyName, kind: next.kind, fromKey: next.from, toKey: next.to, hours: next.hours, windowSemester: next.windowSemester, supervisorName: next.supervisorName, detailJson, stipendPaise, companyId } }) };
  });
  if (changed.length) {
    await audit({ schoolId: after.schoolId, actorUserId: ctx.user.id, action: "placement.internship.edit", targetType: "Internship", targetId: id, meta: { changed, ...(before.fromKey !== after.fromKey || before.toKey !== after.toKey ? { was: `${before.fromKey} ${before.toKey}` } : {}) } });
    // Which company of the list it is, is the cell's own bookkeeping: nothing the student should look at again.
    if (me.role !== "STUDENT" && changed.some((c) => c !== "company")) await tellStudent(after, "placement.notifInternshipCorrected");
    if (after.kind === "FAMILY_BUSINESS" && before.kind !== after.kind && after.status !== "PROPOSED" && !after.parentDeclarationFileId) await askForDeclaration(after.studentMembershipId, after.schoolId, after.companyName);
  }
  return (await internshipViews([after], me))[0]!;
}

/** The host gave more time: a later last day, and the hours that go with it. The old day stands in the log. */
export async function extendInternship(ctx: ActiveContext, id: string, input: { to: string; hours?: number }): Promise<InternshipView> {
  const { me, row: found } = await deskInternship(ctx, id, DECIDERS);
  const { old, after } = await underLock(found, async (tx, row) => {
    if (!["APPROVED", "SUBMITTED"].includes(row.status)) throw new RuleRefusal("placement.refuseExtendState", 409);
    // A second press of the same form finds it done.
    if (input.to === row.toKey && (input.hours === undefined || input.hours === row.hours)) return { old: row, after: row };
    if (!isDateKey(input.to) || input.to <= row.toKey) throw new RuleRefusal("placement.refuseExtendDate", 422, { date: isoToDisplayDate(row.toKey) }, "to");
    return { old: row, after: await tx.internship.update({ where: { id }, data: { toKey: input.to, hours: input.hours ?? row.hours } }) };
  });
  if (old !== after) {
    await audit({ schoolId: me.schoolId, actorUserId: me.userId, action: "placement.internship.extend", targetType: "Internship", targetId: id, meta: { was: old.toKey, to: after.toKey, hoursWere: old.hours, hours: after.hours } });
    await tellStudent(after, "placement.notifInternshipExtended", undefined, { date: isoToDisplayDate(after.toKey) });
    await tellTeacher(after, after.facultyMembershipId, me.userId, "placement.notifSupervisedExtended");
  }
  return (await internshipViews([after], me))[0]!;
}

/**
 * The student withdraws a proposal; the cell or the HOD cancels an internship with a reason, until it is evaluated. The
 * row stays, with its diary and its files, and is counted nowhere. `undo` is for one a desk cancelled by mistake: it goes
 * back to where it stood, which its report and its teacher tell.
 */
export async function cancelInternship(ctx: ActiveContext, id: string, input: { reason: string; undo?: boolean }): Promise<InternshipView> {
  const { row: found, me } = ctx.role === "STUDENT" ? await ownInternship(ctx, id) : await deskInternship(ctx, id, DECIDERS);
  if (input.undo) {
    if (me.role === "STUDENT") throw new AccessError("access.wrongRoleForThisAction");
    const student = await db.membership.findUnique({ where: { id: found.studentMembershipId }, select: { userId: true } });
    const by = found.cancelledByUserId;
    const canceller = by ? (await accountsNow([by])).get(by) : null;
    const back = await underLock(found, async (tx, row) => {
      if (row.status !== "CANCELLED") return null;
      if ((row.cancelledByUserId === by ? canceller : row.cancelledByUserId) === student?.userId) throw new RuleRefusal("placement.refuseUndoWithdrawn", 409);
      return tx.internship.update({ where: { id }, data: { status: row.reportFileId ? "SUBMITTED" : row.facultyMembershipId ? "APPROVED" : "PROPOSED", cancelledReason: null, cancelledAt: null, cancelledByUserId: null } });
    });
    if (!back) throw new RuleRefusal("placement.refuseNotCancelled", 409);
    await audit({ schoolId: back.schoolId, actorUserId: me.userId, action: "placement.internship.uncancel", targetType: "Internship", targetId: id });
    await tellStudent(back, "placement.notifInternshipRestored");
    await tellTeacher(back, back.facultyMembershipId, me.userId, "placement.notifSupervisedRestored");
    return (await internshipViews([back], me))[0]!;
  }
  const reason = input.reason.trim();
  const { after, done } = await underLock(found, async (tx, row) => {
    if (row.status === "CANCELLED") return { after: row, done: false };
    if (me.role === "STUDENT" ? row.status !== "PROPOSED" : !["PROPOSED", "APPROVED", "SUBMITTED"].includes(row.status)) throw new RuleRefusal(me.role === "STUDENT" ? "placement.refuseWithdrawState" : "placement.refuseCancelState", 409);
    if (reason.length < 3) throw new RuleRefusal("placement.refuseNeedReason", 422, undefined, "reason");
    return { done: true, after: await tx.internship.update({ where: { id }, data: { status: "CANCELLED", cancelledReason: reason, cancelledAt: new Date(), cancelledByUserId: me.userId } }) };
  });
  if (done) {
    await audit({ schoolId: after.schoolId, actorUserId: me.userId, action: "placement.internship.cancel", targetType: "Internship", targetId: id });
    if (me.role === "STUDENT") await tellDeciders(after, "placement.notifInternshipWithdrawn");
    else {
      await tellStudent(after, "placement.notifInternshipCancelled", reason);
      await tellTeacher(after, after.facultyMembershipId, me.userId, "placement.notifSupervisedCancelled");
    }
  }
  return (await internshipViews([after], me))[0]!;
}

/** Another supervising teacher, until the credits are given: the one named reads and marks it from then on, the one before no longer does. */
export async function changeInternshipTeacher(ctx: ActiveContext, id: string, input: { facultyMembershipId: string }): Promise<InternshipView> {
  const { me, row: found } = await deskInternship(ctx, id, DECIDERS);
  const teacher = await supervisorOf(me.schoolId, input.facultyMembershipId);
  const { old, after } = await underLock(found, async (tx, row) => {
    if (!["APPROVED", "SUBMITTED", "EVALUATED"].includes(row.status)) throw new RuleRefusal("placement.refuseTeacherState", 409);
    return { old: row.facultyMembershipId, after: row.facultyMembershipId === teacher ? row : await tx.internship.update({ where: { id }, data: { facultyMembershipId: teacher } }) };
  });
  if (old !== teacher) {
    await audit({ schoolId: me.schoolId, actorUserId: me.userId, action: "placement.internship.teacher", targetType: "Internship", targetId: id, meta: { was: old, facultyMembershipId: teacher } });
    await tellTeacher(after, teacher, me.userId, "placement.notifInternshipSupervise");
    await tellTeacher(after, old, me.userId, "placement.notifSupervisedMoved");
    await tellStudent(after, "placement.notifInternshipTeacher");
  }
  return (await internshipViews([after], me))[0]!;
}

/** The visits as they will stand; `facultyVisitOn` is the one day an installed phone and the older form send. */
function nextVisits(row: Row, input: InternshipEvaluate, byUserId: string, today: string): Visit[] {
  let visits = visitsOf(row);
  if (input.removeVisit) {
    const at = input.removeVisit.at;
    if (visits[at]?.on !== input.removeVisit.on || (input.removeVisit.mode && visits[at].mode !== input.removeVisit.mode)) throw new RuleRefusal("placement.refuseVisitGone", 409);
    visits = visits.filter((_, i) => i !== at);
  }
  const more: Visit[] = [];
  if (input.visit) more.push({ ...input.visit, byUserId });
  if (input.facultyVisitOn) {
    // That phone's box holds the last day on record and is sent only when it was changed: where the day is one it wrote, or the one of an old record, it was wrong.
    const last = visits[visits.length - 1];
    if (last?.oneDay && last.on !== input.facultyVisitOn) visits = visits.slice(0, -1);
    if (!visits.some((v) => v.on === input.facultyVisitOn)) more.push({ on: input.facultyVisitOn, mode: "ON_SITE", note: "", byUserId, oneDay: true });
  }
  // Blank on such a phone takes the day off, while there is one alone; of several it cannot say which.
  if (input.facultyVisitOn === null && visits.length > 1) throw new RuleRefusal("placement.refuseVisitWhich", 409, undefined, "facultyVisitOn");
  if (input.facultyVisitOn === null) visits = [];
  for (const v of more) {
    const field = input.visit ? "visitOn" : "facultyVisitOn";
    if (!isDateKey(v.on) || v.on < row.fromKey) throw new RuleRefusal("placement.refuseVisitBefore", 422, { date: isoToDisplayDate(row.fromKey) }, field);
    if (v.on > today) throw new RuleRefusal("placement.refuseVisitAhead", 422, undefined, field);
    // Sent twice, it is one visit.
    if (!visits.some((x) => x.on === v.on && x.mode === v.mode && x.note === v.note)) visits = [...visits, v];
  }
  return [...visits].sort((a, b) => a.on.localeCompare(b.on));
}

const FACTS_READ = ["industryGrade", "vivaMarks", "daysConfirmed", "itemMarks"] as const;
/** Alike as they are written: the parts of an item in one order. */
const alike = (a: unknown, b: unknown) => {
  const plain = (v: unknown) => writeJson(Array.isArray(v) ? (v as InternshipItemMark[]).map((i) => [i.item, i.marks, i.outOf]) : (v ?? null));
  return plain(a) === plain(b);
};

/**
 * The visits, the days of attendance confirmed, the host's grade, the marks
 * by item and the viva — by the supervising faculty member, the HOD or the
 * cell — and, last, the credits (the cell or the HOD alone): only
 * once the report is in, the grade and the viva are recorded and, for a
 * family business, the parent's declaration; and never past the maximum of
 * the rule the student's programme follows (20 for an engineering programme or a
 * diploma under AICTE, none for an MBA or an MCA under it, the programme's
 * total credits under another regulator: TA-469, TA-495, RESEARCH-09).
 *
 * Visits and days are recorded from the approval on, while the work is done;
 * the marks wait for the report. Where there are marks by item the mark
 * given is theirs (markOfItems), so that the two can never differ.
 */
export async function evaluateInternship(ctx: ActiveContext, id: string, sent: InternshipEvaluate): Promise<InternshipView> {
  const { me, row: found } = await deskInternship(ctx, id, EVALUATORS, true);
  const today = todayKey(await zoneOf(me.schoolId));
  const rule = await internshipRuleOf(found.studentMembershipId);
  const followed = sent.visit !== undefined || sent.removeVisit !== undefined || sent.facultyVisitOn !== undefined || sent.daysConfirmed !== undefined;
  const judged = [sent.industryGrade, sent.vivaMarks, sent.credits, sent.itemMarks].some((v) => v !== undefined && v !== null);
  // The supervisor, the head and the cell mark one internship: what a page sends back as it read it is not a change, and what somebody changed since is not written over.
  const was = sent.was ?? {};
  const input = { ...sent };
  for (const f of FACTS_READ) if (was[f] !== undefined && alike(sent[f], was[f])) delete input[f];
  const items = input.itemMarks;
  if (items && new Set(items.map((i) => i.item.toLowerCase())).size < items.length) throw new RuleRefusal("placement.refuseItemTwice", 422, undefined, "itemName");
  const updated = await underLock(
    found,
    async (tx, row) => {
      // Handed to another teacher a moment ago: it is no longer this one's to write.
      if (me.role === "FACULTY" && row.facultyMembershipId !== me.membershipId) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
      if (row.status === "CREDITED" && (followed || judged)) throw new RuleRefusal("placement.refuseEvaluateCredited", 409);
      if (!(row.status === "APPROVED" && followed && !judged) && !["SUBMITTED", "EVALUATED"].includes(row.status)) throw new RuleRefusal("placement.refuseEvaluateState", 409);
      const stands = { industryGrade: row.industryGrade, vivaMarks: row.vivaMarks, daysConfirmed: row.daysConfirmed, itemMarks: readJson<InternshipItemMark[]>(row.itemMarksJson, []) };
      const unseen = (f: (typeof FACTS_READ)[number], next: unknown) => was[f] !== undefined && !alike(stands[f], was[f]) && !alike(stands[f], next);
      // Marks by item give the mark of 100 too, so one typed since the page was read is not theirs to replace unseen.
      if (FACTS_READ.some((f) => input[f] !== undefined && unseen(f, input[f])) || (items?.length && unseen("vivaMarks", markOfItems(items)))) throw new RuleRefusal("placement.refuseInternshipChanged", 409);
      const visits = nextVisits(row, input, me.userId, today);
      const daysConfirmed = input.daysConfirmed === undefined ? row.daysConfirmed : input.daysConfirmed;
      const lastDay = today < row.toKey ? today : row.toKey;
      const most = daysIn(row.fromKey, lastDay);
      if (input.daysConfirmed && today < row.fromKey) throw new RuleRefusal("placement.refuseDaysEarly", 422, { date: isoToDisplayDate(row.fromKey) }, "daysConfirmed");
      if (input.daysConfirmed !== undefined && daysConfirmed !== null && daysConfirmed > most) throw new RuleRefusal("placement.refuseDaysConfirmed", 422, { max: most, from: isoToDisplayDate(row.fromKey), to: isoToDisplayDate(lastDay) }, "daysConfirmed");
      const itemMarks = items ?? stands.itemMarks;
      const ofItems = markOfItems(itemMarks);
      if (ofItems !== null && input.vivaMarks !== undefined && input.vivaMarks !== null && input.vivaMarks !== ofItems && input.vivaMarks !== row.vivaMarks) throw new RuleRefusal("placement.refuseMarkOfItems", 422, { marks: ofItems }, "vivaMarks");
      const next = {
        industryGrade: input.industryGrade !== undefined ? input.industryGrade : row.industryGrade,
        vivaMarks: ofItems ?? (input.vivaMarks !== undefined ? input.vivaMarks : row.vivaMarks),
      };
      const evaluated = next.industryGrade !== null && next.vivaMarks !== null;
      let credited: { credits: number } | null = null;
      if (input.credits !== undefined && input.credits !== null) {
        if (!DECIDERS.includes(me.role)) throw new AccessError("access.wrongRoleForThisAction");
        if (!evaluated || !row.reportFileId) throw new RuleRefusal("placement.refuseCreditIncomplete", 409);
        if (row.kind === "FAMILY_BUSINESS" && !row.parentDeclarationFileId) throw new RuleRefusal("placement.refuseNeedDeclaration", 409);
        // Credited once it has ended (A3-journeys-22): from its last day, by the college's own calendar.
        if (today < row.toKey) throw new RuleRefusal("placement.refuseCreditBeforeEnd", 409, { date: isoToDisplayDate(row.toKey) });
        const before = await creditsSoFar(row.studentMembershipId, row.id, tx);
        if (!rule.uncapped && before + input.credits > rule.creditsMax) throw new RuleRefusal(rule.kind === "AICTE" ? "placement.refuseCreditsOverMax" : "placement.refuseCreditsOverTotal", 409, { max: rule.creditsMax, have: before });
        credited = { credits: input.credits };
      }
      const last = visits[visits.length - 1];
      return tx.internship.update({
        where: { id },
        data: {
          ...next,
          daysConfirmed,
          ...(input.visit || input.removeVisit || input.facultyVisitOn !== undefined ? { visitsJson: visits.length ? writeJson(visits) : null, facultyVisitAt: last ? new Date(`${last.on}T00:00:00Z`) : null } : {}),
          ...(items ? { itemMarksJson: items.length ? writeJson(items) : null } : {}),
          status: credited ? "CREDITED" : evaluated ? "EVALUATED" : row.status,
          ...(credited ? { credits: credited.credits, creditedAt: new Date(), creditedByUserId: me.userId } : {}),
        },
      });
    },
    true,
  );
  const credits = updated.status === "CREDITED" ? updated.credits : null;
  await audit({ schoolId: me.schoolId, actorUserId: me.userId, action: credits !== null ? "placement.internship.credit" : judged ? "placement.internship.evaluate" : "placement.internship.follow", targetType: "Internship", targetId: id, meta: { grade: updated.industryGrade, viva: updated.vivaMarks, credits, visits: visitsOf(updated).length, days: updated.daysConfirmed, items: items?.length ?? null } });
  return (await internshipViews([updated], me))[0]!;
}

/* ------------------------------------------------- what the exam cell reads */

/** Every CREDITED internship of a student, for the credit statement. */
export async function internshipCredits(studentMembershipId: string): Promise<{ internshipId: string; windowSemester: number; credits: number; hours: number; creditedAt: Date }[]> {
  const rows = await db.internship.findMany({ where: { studentMembershipId, status: "CREDITED", credits: { not: null }, creditedAt: { not: null } }, orderBy: { creditedAt: "asc" }, select: { id: true, windowSemester: true, credits: true, hours: true, creditedAt: true } });
  return rows.map((r) => ({ internshipId: r.id, windowSemester: r.windowSemester, credits: r.credits!, hours: r.hours, creditedAt: r.creditedAt! }));
}

/**
 * The credits that belong to one academic term's credit push: each CREDITED internship goes to the first of the
 * college's terms ending on or after the day it was credited, by the college's own clock (TA-091). Before, only a
 * credit given between the term's startsOn and endsOn in UTC counted, so one given in the vacation between two terms
 * — where the policy's windows put internships — or before 05:30 on a term's first day reached no push at all.
 */
export async function internshipCreditsForTerm(studentMembershipId: string, termId: string): Promise<number> {
  const term = await db.academicTerm.findUnique({ where: { id: termId }, select: { schoolId: true, endsOn: true } });
  if (!term) return 0;
  const zone = await zoneOf(term.schoolId);
  // The term before this one by its end: what was credited after it ended is this term's.
  const before = await db.academicTerm.findFirst({ where: { schoolId: term.schoolId, endsOn: { lt: term.endsOn } }, orderBy: { endsOn: "desc" }, select: { endsOn: true } });
  const from = before ? zonedStartOfDay(addDaysToKey(before.endsOn, 1), zone) : undefined;
  const to = zonedStartOfDay(addDaysToKey(term.endsOn, 1), zone);
  const rows = await db.internship.findMany({ where: { studentMembershipId, status: "CREDITED", creditedAt: { ...(from ? { gte: from } : {}), lt: to } }, select: { credits: true } });
  return rows.reduce((a, r) => a + (r.credits ?? 0), 0);
}

/** A guardian's view of a child's internships (the caller has checked the PLACEMENT grant). */
export async function childInternships(studentMembershipId: string): Promise<InternshipView[]> {
  return internshipViews(await db.internship.findMany({ where: { studentMembershipId }, orderBy: { fromKey: "desc" } }));
}

/** Tells a minor's family, too, when an internship in the family's business is approved: the declaration is theirs to sign. */
export async function askForDeclaration(studentMembershipId: string, schoolId: string, company: string): Promise<void> {
  await notifyGuardians(studentMembershipId, (name) => ({ schoolId, kind: "SYSTEM", titleKey: "placement.notifDeclaration", titleVars: { name, company }, url: "/parent/placement" }), "PLACEMENT").catch(() => undefined);
}
