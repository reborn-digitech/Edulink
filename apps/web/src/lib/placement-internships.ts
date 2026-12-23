import "server-only";
import { AICTE_INTERNSHIP_BTECH, INTERNSHIP_DIARY_DAY_HOURS, INTERNSHIP_RULE_KINDS, LAW_INTERNSHIP_WINDOWS, internshipKindsFor, internshipRuleFor, isLawInternshipKind, type InternshipPropose, type InternshipRuleKind, type InternshipRuleOf, type InternshipView } from "@edulink/contracts";
import { streamsOf } from "./streams";
import { db } from "./db";
import { audit } from "./audit";
import { notify, notifyGuardians } from "./notify";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { assertModuleOn } from "./modules";
import { readJson, writeJson } from "./json";
import { nameOf, spendTicket } from "./placement";
import { addDaysToKey, todayKey, zonedStartOfDay } from "./dates";
import { readPassingRules, zoneOf } from "./academics";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";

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

export async function internshipViews(rows: readonly Row[]): Promise<InternshipView[]> {
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.flatMap((r) => [r.studentMembershipId, r.facultyMembershipId].filter((x): x is string => Boolean(x))))];
  const members = await db.membership.findMany({ where: { id: { in: ids } }, select: { id: true, user: { select: { name: true, preferredName: true } } } });
  const name = new Map(members.map((m) => [m.id, nameOf(m.user)]));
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
    diary: readJson<{ on: string; hours: number; text: string }[]>(r.diary, []),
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

async function creditsSoFar(studentMembershipId: string, exceptId?: string): Promise<number> {
  const rows = await db.internship.findMany({ where: { studentMembershipId, status: "CREDITED", ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { credits: true } });
  return rows.reduce((a, r) => a + (r.credits ?? 0), 0);
}

/** A student's own internships, with the credits CREDITED so far and the rule their programme holds them to. */
export async function myInternships(studentMembershipId: string) {
  const rows = await db.internship.findMany({ where: { studentMembershipId }, orderBy: { fromKey: "desc" } });
  return { internships: await internshipViews(rows), creditsTotal: await creditsSoFar(studentMembershipId), rule: await internshipRuleOf(studentMembershipId) };
}

/** The states in the order a desk works through them, and how many rows one page holds. */
const DESK_ORDER: readonly string[] = ["PROPOSED", "SUBMITTED", "EVALUATED", "APPROVED", "CREDITED", "REFUSED"];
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
  const internships = await internshipViews(rows);
  // The rules the college's programmes follow (an archived one's left out) and those of the internships listed (a student with no seat is held to AICTE's): the sentences the staff read (TA-469).
  const programmes = await db.programme.findMany({ where: { schoolId: me.schoolId, archivedAt: null }, select: { regulator: true, stream: true, level: true } });
  const only = await onlyStreamOf(me.schoolId);
  const followed = programmes.map((p) => internshipRuleFor({ regulator: p.regulator, stream: p.stream ?? only, level: p.level, durationYears: 1, totalCredits: 1 }));
  const held = new Set<InternshipRuleKind>([...followed.map((r) => r.kind), ...internships.map((i) => i.rule)]);
  const ruleKinds = INTERNSHIP_RULE_KINDS.filter((k) => held.has(k));
  return { internships, total: ordered.length, page: current, pages, from: ids.length ? (current - 1) * INTERNSHIP_PAGE + 1 : 0, to: (current - 1) * INTERNSHIP_PAGE + ids.length, creditsTotal: null, rule: internshipRule, ruleKinds: ruleKinds.length ? ruleKinds : (["AICTE"] as InternshipRuleKind[]), uncapped: followed.some((r) => r.uncapped) || internships.some((i) => i.uncapped), canDecide: DECIDERS.includes(me.role) };
}

export async function proposeInternship(ctx: ActiveContext, input: InternshipPropose): Promise<InternshipView> {
  if (ctx.role !== "STUDENT" || !ctx.schoolId || !ctx.membershipId) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "PLACEMENT");
  if (input.to < input.from) throw new RuleRefusal("placement.refuseInternshipDates", 422, undefined, "to");
  // The kinds a college offers follow its streams (stream records, 5 Oct 2026): a law college's COURT, FIRM and
  // LEGAL_AID, which may sit after semester 8 or 10 too; a management college's SUMMER.
  if (!internshipKindsFor(await streamsOf(ctx.schoolId)).includes(input.kind)) throw new RuleRefusal("streamRecords.refuseInternshipKind", 422, undefined, "kind");
  // Any semester of the student's programme (TA-469, TA-495, and RESEARCH-09 for AICTE's, whose policy suggests a
  // schedule and lets a college vary it); a law internship keeps its own.
  const rule = await internshipRuleOf(ctx.membershipId);
  if (isLawInternshipKind(input.kind)) {
    if (!(LAW_INTERNSHIP_WINDOWS as readonly number[]).includes(input.windowSemester)) throw new RuleRefusal("placement.refuseLawInternshipWindow", 422, undefined, "windowSemester");
  } else if (!rule.windows.includes(input.windowSemester)) {
    throw new RuleRefusal("placement.refuseInternshipSemester", 422, { max: rule.windows.length }, "windowSemester");
  }
  const row = await db.internship.create({
    data: { schoolId: ctx.schoolId, studentMembershipId: ctx.membershipId, companyName: input.companyName, kind: input.kind, fromKey: input.from, toKey: input.to, hours: input.hours, windowSemester: input.windowSemester, supervisorName: input.supervisorName },
  });
  await audit({ schoolId: ctx.schoolId, actorUserId: ctx.user.id, action: "placement.internship.propose", targetType: "Internship", targetId: row.id, meta: { kind: input.kind, window: input.windowSemester, rule: rule.kind } });
  const told = [...(await db.membership.findMany({ where: { schoolId: ctx.schoolId, role: "TPO", status: "ACTIVE", leftAt: null }, select: { userId: true, role: true } })), ...(await headsWhoDecide(ctx.schoolId, ctx.membershipId))];
  await Promise.all(told.map((p) => notify({ userId: p.userId, schoolId: ctx.schoolId, kind: "SYSTEM", titleKey: "placement.notifInternshipProposed", titleVars: { company: input.companyName }, url: p.role === "HOD" ? "/hod/projects" : "/placement/internships" }).catch(() => undefined)));
  return (await internshipViews([row]))[0]!;
}

async function ownInternship(ctx: ActiveContext, id: string) {
  if (ctx.role !== "STUDENT" || !ctx.schoolId || !ctx.membershipId) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "PLACEMENT");
  const row = await db.internship.findFirst({ where: { id, studentMembershipId: ctx.membershipId } });
  if (!row) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
  return row;
}

/** A day in the diary: only while the internship is approved or submitted. */
export async function addDiaryEntry(ctx: ActiveContext, id: string, entry: { on: string; hours: number; text: string }): Promise<InternshipView> {
  const row = await ownInternship(ctx, id);
  if (!["APPROVED", "SUBMITTED"].includes(row.status)) throw new RuleRefusal("placement.refuseDiaryState", 409);
  if (entry.on < row.fromKey || entry.on > row.toKey) throw new RuleRefusal("placement.refuseDiaryDate", 422, undefined, "on");
  // A day's hours, all its entries together, stop at the cap the form's field shows (A3-journeys-22): the server's rule, not the browser's.
  const before = readJson<{ on: string; hours: number; text: string }[]>(row.diary, []);
  const that = before.filter((d) => d.on === entry.on).reduce((a, d) => a + (Number(d.hours) || 0), 0);
  if (!(entry.hours > 0) || that + entry.hours > INTERNSHIP_DIARY_DAY_HOURS) throw new RuleRefusal("placement.refuseDiaryHours", 422, { max: INTERNSHIP_DIARY_DAY_HOURS, date: entry.on, have: that }, "hours");
  const diary = [...before, entry].sort((a, b) => a.on.localeCompare(b.on));
  const updated = await db.internship.update({ where: { id }, data: { diary: writeJson(diary) } });
  return (await internshipViews([updated]))[0]!;
}

/** The report (which moves an approved internship to SUBMITTED) or, for a family business, the parent's declaration — each an upload ticket of the student's. */
export async function attachInternshipFile(ctx: ActiveContext, id: string, input: { kind: "REPORT" | "DECLARATION"; fileId: string | null }, opts: { storedFileId?: string | null } = {}): Promise<InternshipView> {
  const row = await ownInternship(ctx, id);
  if (input.kind === "DECLARATION" && row.kind !== "FAMILY_BUSINESS") throw new RuleRefusal("placement.refuseDeclarationKind", 422, undefined, "kind");
  if (input.kind === "REPORT" && !["APPROVED", "SUBMITTED"].includes(row.status)) throw new RuleRefusal("placement.refuseReportState", 409);
  const fileId = opts.storedFileId ?? (await spendTicket(ctx.user.id, input.fileId, "fileId"));
  if (!fileId) throw new RuleRefusal("placement.refuseTicket", 422, undefined, "fileId");
  const updated = await db.internship.update({
    where: { id },
    data: input.kind === "REPORT" ? { reportFileId: fileId, status: row.status === "APPROVED" ? "SUBMITTED" : row.status } : { parentDeclarationFileId: fileId },
  });
  await audit({ schoolId: row.schoolId, actorUserId: ctx.user.id, action: "placement.internship.file", targetType: "Internship", targetId: id, meta: { kind: input.kind } });
  return (await internshipViews([updated]))[0]!;
}

/** The cell or the HOD approves (naming the supervising faculty member) or refuses a proposed internship. */
export async function decideInternship(ctx: ActiveContext, id: string, input: { approve: boolean; facultyMembershipId: string | null; reason: string }): Promise<InternshipView> {
  const me = await staffOf(ctx, DECIDERS);
  const row = await db.internship.findFirst({ where: { id, schoolId: me.schoolId } });
  if (!row) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
  const department = await hodStudents(me);
  if (department && !department.has(row.studentMembershipId)) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
  if (row.status !== "PROPOSED") throw new RuleRefusal("placement.refuseInternshipDecided", 409);
  if (input.approve) {
    if (!input.facultyMembershipId) throw new RuleRefusal("placement.refuseNeedSupervisor", 422, undefined, "facultyMembershipId");
    const fac = await db.membership.findFirst({ where: { id: input.facultyMembershipId, schoolId: me.schoolId, role: { in: ["FACULTY", "HOD"] }, status: "ACTIVE", leftAt: null }, select: { id: true } });
    if (!fac) throw new RuleRefusal("placement.refuseNeedSupervisor", 422, undefined, "facultyMembershipId");
  } else if (input.reason.trim().length < 3) throw new RuleRefusal("placement.refuseNeedReason", 422, undefined, "reason");
  const updated = await db.internship.update({
    where: { id },
    data: input.approve ? { status: "APPROVED", facultyMembershipId: input.facultyMembershipId, decidedByUserId: me.userId, decidedAt: new Date() } : { status: "REFUSED", refusedReason: input.reason.trim(), decidedByUserId: me.userId, decidedAt: new Date() },
  });
  await audit({ schoolId: me.schoolId, actorUserId: me.userId, action: input.approve ? "placement.internship.approve" : "placement.internship.refuse", targetType: "Internship", targetId: id });
  if (input.approve && row.kind === "FAMILY_BUSINESS") await askForDeclaration(row.studentMembershipId, me.schoolId, row.companyName);
  const student = await db.membership.findUnique({ where: { id: row.studentMembershipId }, select: { userId: true } });
  if (student) await notify({ userId: student.userId, schoolId: me.schoolId, kind: "SYSTEM", titleKey: input.approve ? "placement.notifInternshipApproved" : "placement.notifInternshipRefused", titleVars: { company: row.companyName }, body: input.approve ? undefined : input.reason, url: "/student/placement" }).catch(() => undefined);
  return (await internshipViews([updated]))[0]!;
}

/**
 * The grade, the visit and the viva — by the supervising faculty member, the
 * HOD or the cell — and, last, the credits (the cell or the HOD alone): only
 * once the report is in, the grade and the viva are recorded and, for a
 * family business, the parent's declaration; and never past the maximum of
 * the rule the student's programme follows (20 for an engineering programme or a
 * diploma under AICTE, none for an MBA or an MCA under it, the programme's
 * total credits under another regulator: TA-469, TA-495, RESEARCH-09).
 */
export async function evaluateInternship(ctx: ActiveContext, id: string, input: { industryGrade?: string | null; facultyVisitOn?: string | null; vivaMarks?: number | null; credits?: number | null }): Promise<InternshipView> {
  const me = await staffOf(ctx, EVALUATORS);
  const row = await db.internship.findFirst({ where: { id, schoolId: me.schoolId } });
  if (!row) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
  if (me.role === "FACULTY" && row.facultyMembershipId !== me.membershipId) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
  const department = await hodStudents(me);
  if (department && !department.has(row.studentMembershipId) && row.facultyMembershipId !== me.membershipId) throw new AccessError("placement.noSuchInternship", "NOT_FOUND");
  if (!["SUBMITTED", "EVALUATED"].includes(row.status)) throw new RuleRefusal("placement.refuseEvaluateState", 409);
  const next = {
    industryGrade: input.industryGrade !== undefined ? input.industryGrade : row.industryGrade,
    facultyVisitAt: input.facultyVisitOn !== undefined ? (input.facultyVisitOn ? new Date(`${input.facultyVisitOn}T00:00:00Z`) : null) : row.facultyVisitAt,
    vivaMarks: input.vivaMarks !== undefined ? input.vivaMarks : row.vivaMarks,
  };
  const evaluated = next.industryGrade !== null && next.vivaMarks !== null;
  let credited: { credits: number } | null = null;
  if (input.credits !== undefined && input.credits !== null) {
    if (!DECIDERS.includes(me.role)) throw new AccessError("access.wrongRoleForThisAction");
    if (!evaluated || !row.reportFileId) throw new RuleRefusal("placement.refuseCreditIncomplete", 409);
    if (row.kind === "FAMILY_BUSINESS" && !row.parentDeclarationFileId) throw new RuleRefusal("placement.refuseNeedDeclaration", 409);
    // Credited once it has ended (A3-journeys-22): from its last day, by the college's own calendar.
    if (todayKey(await zoneOf(me.schoolId)) < row.toKey) throw new RuleRefusal("placement.refuseCreditBeforeEnd", 409, { date: row.toKey });
    const before = await creditsSoFar(row.studentMembershipId, row.id);
    const rule = await internshipRuleOf(row.studentMembershipId);
    if (!rule.uncapped && before + input.credits > rule.creditsMax) throw new RuleRefusal(rule.kind === "AICTE" ? "placement.refuseCreditsOverMax" : "placement.refuseCreditsOverTotal", 409, { max: rule.creditsMax, have: before });
    credited = { credits: input.credits };
  }
  const updated = await db.$tenantTransaction(async (raw) =>
    (raw as Tx).internship.update({
      where: { id },
      data: {
        ...next,
        status: credited ? "CREDITED" : evaluated ? "EVALUATED" : row.status,
        ...(credited ? { credits: credited.credits, creditedAt: new Date(), creditedByUserId: me.userId } : {}),
      },
    }),
  );
  await audit({ schoolId: me.schoolId, actorUserId: me.userId, action: credited ? "placement.internship.credit" : "placement.internship.evaluate", targetType: "Internship", targetId: id, meta: { grade: next.industryGrade, viva: next.vivaMarks, credits: credited?.credits ?? null } });
  return (await internshipViews([updated]))[0]!;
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
