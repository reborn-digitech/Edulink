import "server-only";
import { createHash } from "node:crypto";
import {
  academicYearOf,
  DEVELOPMENT_PLAN_KIND,
  goalTargetsSchema,
  isReviewedKind,
  QUALITY_REVIEW_KIND,
  REVIEWED_KINDS,
  sourceOfKind,
  type AuditDetail,
  type AuditSave,
  type DevelopmentPlan,
  type DevelopmentPlanSave,
  type GoalTargets,
  type MyActionReport,
  type MyActions,
  type QualityActionDone,
  type QualityActionSave,
  type QualityActionView,
  type QualityPlan,
} from "@edulink/contracts";
import { closingOf, correct, readDetail, RECORD_AND_HOUR, versionOf as activityVersion, whileOpen } from "./activity-record";
import { assertMayBeNamed, closedRoles, oneBreak, peopleToName, POINT_READERS, POINT_STAFF, POINT_WRITERS } from "./approval-points";
import { audit } from "./audit";
import { collegeDesk } from "./college-office";
import { addDaysToKey, todayKey } from "./dates";
import { db } from "./db";
import { takeOwnUpload } from "./fresh-file";
import { translator, type TranslationKey } from "./i18n/dictionary";
import { iqacActor } from "./iqac";
import { takeOffRegister } from "./iqac-facts/activities";
import { readJson } from "./json";
import { isModuleOn } from "./modules";
import { noticeDate } from "./notice-dates";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { AccessError } from "./tenancy";

/**
 * THE DEVELOPMENT PLAN, THE QUALITY CELL'S TARGETS AND THE FINDINGS OF AUDITS AND REVIEWS (NAAC-31 and NAAC-32,
 * 29 December 2026). Goals and findings are one table: a title, a person, a day, what was done and the day it was closed.
 * The audit itself is an activity of the register, whose period, auditors and grade stand in its detail; the plan's own
 * words are a FilingWorksheet row under its first year. No yearly report counts a goal or a finding, so neither closes
 * with one; an audit does, as any activity.
 */
type Tx = typeof db;
const DESK_PAGE = "/iqac/plan";
const MY_PAGE = "/staff/points";
const CLOSED_SHOWN_DAYS = 30;

export const hashOf = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);
export const zoneOf = async (schoolId: string) => (await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })).timezone;
export const inTx = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => db.$tenantTransaction((raw) => work(raw as Tx));
const notFound = () => new AccessError("access.entryNotFound", "NOT_FOUND");
const leftTo = (dueOn: string, today: string) => Math.round((Date.parse(`${dueOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
const lockPlan = (tx: Tx, schoolId: string) => tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`quality-plan:${schoolId}`}))`;

const SELECT = { id: true, source: true, activityId: true, year: true, departmentId: true, title: true, targetsJson: true, ownerMembershipId: true, dueOn: true, action: true, fileId: true, closedOn: true, activity: { select: { title: true } }, owner: { select: { userId: true, status: true, leftAt: true, role: true, user: { select: { name: true, preferredName: true, disabledAt: true } } } } } as const;
type Row = { id: string; source: string; activityId: string | null; year: number | null; departmentId: string | null; title: string; targetsJson: string | null; ownerMembershipId: string | null; dueOn: string | null; action: string; fileId: string | null; closedOn: string | null };
type Found = Row & { activity: { title: string } | null; owner: { userId: string; status: string; leftAt: Date | null; role: string; user: { name: string; preferredName: string | null; disabledAt: Date | null } } | null };
const versionOf = (r: Row): string => hashOf([r.source, r.activityId, r.year, r.departmentId, r.title, r.targetsJson, r.ownerMembershipId, r.dueOn, r.action, r.fileId, r.closedOn]);
/** The nearest last day first; those with none after them, and those closed last. */
const inOrder = (a: Row, b: Row) => Number(a.closedOn !== null) - Number(b.closedOn !== null) || (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999") || a.title.localeCompare(b.title, "en") || a.id.localeCompare(b.id);
const readTargets = (raw: string | null): GoalTargets | null => {
  const read = goalTargetsSchema.safeParse(readJson<unknown>(raw ?? "null", null));
  return read.success ? read.data : null;
};

type Around = { today: string; closed: readonly string[]; departments: ReadonlyMap<string, string> };
async function around(schoolId: string): Promise<Around> {
  const [zone, closed, departments] = await Promise.all([zoneOf(schoolId), closedRoles(db, schoolId), db.department.findMany({ where: { schoolId }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true } })]);
  return { today: todayKey(zone), closed, departments: new Map(departments.map((d) => [d.id, d.name])) };
}
const view = (r: Found, a: Around): QualityActionView => ({
  id: r.id,
  source: r.source,
  activityId: r.activityId,
  of: r.activity?.title ?? null,
  year: r.year,
  departmentId: r.departmentId,
  departmentName: r.departmentId ? (a.departments.get(r.departmentId) ?? null) : null,
  title: r.title,
  targets: readTargets(r.targetsJson),
  ownerMembershipId: r.ownerMembershipId,
  ownerName: r.owner ? (r.owner.user.preferredName ?? r.owner.user.name) : null,
  ownerGone: Boolean(r.owner && (r.owner.status !== "ACTIVE" || r.owner.leftAt || r.owner.user.disabledAt || a.closed.includes(r.owner.role))),
  dueOn: r.dueOn,
  daysLeft: r.dueOn && !r.closedOn ? leftTo(r.dueOn, a.today) : null,
  action: r.action,
  fileId: r.fileId,
  closedOn: r.closedOn,
  version: versionOf(r),
});

/* The plan's own words ---------------------------------------------------------- */

type PlanWords = { toYear: number; vision: string; mission: string; approvedOn: string | null };
const planKey = (schoolId: string, year: number) => ({ schoolId, kind: DEVELOPMENT_PLAN_KIND, year, departmentId: "" });
function readPlan(row: { year: number; itemsJson: string }): PlanWords & { year: number; version: string } {
  const w = readJson<Partial<PlanWords>>(row.itemsJson, {});
  const words: PlanWords = { toYear: w.toYear ?? row.year, vision: w.vision ?? "", mission: w.mission ?? "", approvedOn: w.approvedOn ?? null };
  return { year: row.year, ...words, version: hashOf(words) };
}
/** Every plan of the college, the newest first. */
export const plansOf = async (schoolId: string, client: Pick<Tx, "filingWorksheet"> = db) => (await client.filingWorksheet.findMany({ where: { schoolId, kind: DEVELOPMENT_PLAN_KIND, departmentId: "" }, orderBy: { year: "desc" }, select: { year: true, itemsJson: true } })).map(readPlan);

export async function saveDevelopmentPlan(ctx: ActiveContext, input: DevelopmentPlanSave): Promise<{ changed: boolean }> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  const today = todayKey(await zoneOf(d.schoolId));
  if (input.approvedOn && input.approvedOn > today) throw new RuleRefusal("qualityPlan.refuseFuture", 422, undefined, "approvedOn");
  const words: PlanWords = { toYear: input.toYear, vision: oneBreak(input.vision), mission: oneBreak(input.mission), approvedOn: input.approvedOn };
  const key = planKey(d.schoolId, input.year);
  return inTx(async (tx) => {
    await lockPlan(tx, d.schoolId);
    const row = await tx.filingWorksheet.findUnique({ where: { schoolId_kind_year_departmentId: key }, select: { year: true, itemsJson: true } });
    const was = row ? readPlan(row) : null;
    if (was && was.version === hashOf(words)) return { changed: false };
    if (was && !input.version) throw new RuleRefusal("qualityPlan.refusePlanThere", 409, undefined, "year");
    if ((was?.version ?? undefined) !== input.version) throw new RuleRefusal("qualityPlan.refuseChanged", 409);
    // A goal's figures stay within its plan: a plan made shorter would leave them outside it.
    const goals = was ? await tx.qualityAction.findMany({ where: { schoolId: d.schoolId, source: "GOAL", year: input.year }, select: { targetsJson: true } }) : [];
    if (goals.some((g) => readTargets(g.targetsJson)?.years.some((y) => y.year > input.toYear))) throw new RuleRefusal("qualityPlan.refuseShorter", 409, undefined, "toYear");
    const itemsJson = JSON.stringify(words);
    await tx.filingWorksheet.upsert({ where: { schoolId_kind_year_departmentId: key }, create: { ...key, itemsJson, updatedByUserId: d.userId }, update: { itemsJson, updatedByUserId: d.userId } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: was ? "quality.plan.change" : "quality.plan.add", targetType: "FilingWorksheet", targetId: `${DEVELOPMENT_PLAN_KIND}:${input.year}`, meta: { year: input.year, toYear: input.toYear } }, tx);
    return { changed: true };
  });
}
/** A plan entered by mistake, once no goal stands in it. */
export async function removeDevelopmentPlan(ctx: ActiveContext, year: number): Promise<void> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  await inTx(async (tx) => {
    await lockPlan(tx, d.schoolId);
    if (await tx.qualityAction.count({ where: { schoolId: d.schoolId, source: "GOAL", year } })) throw new RuleRefusal("qualityPlan.refuseHasGoals", 409);
    if ((await tx.filingWorksheet.deleteMany({ where: planKey(d.schoolId, year) })).count === 0) throw notFound();
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "quality.plan.remove", targetType: "FilingWorksheet", targetId: `${DEVELOPMENT_PLAN_KIND}:${year}`, meta: { year } }, tx);
  });
}

/* The page ------------------------------------------------------------------------ */

/** The plan asked for by its first year, or the newest; the cell's own targets; and every audit and review with its findings. */
export async function qualityPlan(ctx: ActiveContext, asked: { year?: number } = {}): Promise<QualityPlan> {
  const d = await iqacActor(ctx, POINT_READERS);
  const canWrite = (POINT_WRITERS as readonly string[]).includes(d.role);
  const [a, plans, rows, audits, closes, people] = await Promise.all([
    around(d.schoolId),
    plansOf(d.schoolId),
    db.qualityAction.findMany({ where: { schoolId: d.schoolId }, select: SELECT }),
    db.activity.findMany({ where: { schoolId: d.schoolId, kind: { in: [...REVIEWED_KINDS] } }, orderBy: [{ at: "desc" }, { title: "asc" }, { id: "asc" }], select: RECORD_AND_HOUR }),
    closingOf(d.schoolId),
    canWrite ? peopleToName(ctx) : [],
  ]);
  const plan = asked.year === undefined ? plans[0] : plans.find((p) => p.year === asked.year);
  const sorted = [...rows].sort(inOrder);
  const said = (keep: (r: Found) => boolean) => sorted.filter(keep).map((r) => view(r, a));
  return {
    canWrite,
    plans: plans.map(({ year, toYear }) => ({ year, toYear })),
    plan: plan ? ({ ...plan, goals: said((r) => r.source === "GOAL" && r.year === plan.year) } satisfies DevelopmentPlan) : null,
    // A goal whose plan is not on record any more would stand nowhere: it is read with the cell's own.
    targets: said((r) => r.source === "GOAL" && (r.year === null || !plans.some((p) => p.year === r.year))),
    reviews: audits.map((x) => ({
      id: x.id,
      kind: x.kind,
      title: x.title,
      at: x.at,
      departmentId: x.departmentId,
      departmentName: x.departmentId ? (a.departments.get(x.departmentId) ?? null) : null,
      audit: readDetail(x.detailJson).audit,
      fileId: x.fileId,
      version: activityVersion(x),
      ...(x.kind === QUALITY_REVIEW_KIND ? { closedBy: null, closedAs: null } : closes(x)),
      findings: said((r) => r.activityId === x.id),
    })),
    loose: said((r) => r.source !== "GOAL" && r.activityId === null),
    departments: [...a.departments].map(([id, name]) => ({ id, name })),
    people,
    thisYear: academicYearOf(a.today),
  };
}

/* A goal or a finding --------------------------------------------------------------- */

/** Tells the person named, once: what stands in their name, on the page where they say what was done. */
async function tellNamed(schoolId: string, id: string, byUserId: string): Promise<void> {
  const row = await db.qualityAction.findFirst({ where: { id, schoolId, closedOn: null }, select: { source: true, title: true, dueOn: true, owner: { select: { userId: true } } } });
  if (!row?.owner || row.owner.userId === byUserId) return;
  await notify({
    userId: row.owner.userId,
    schoolId,
    kind: "SYSTEM",
    titleKey: row.source === "GOAL" ? "qualityPlan.notifGoal" : "qualityPlan.notifFinding",
    ...(row.dueOn ? { bodyKey: "qualityPlan.notifNamedBy" as const, bodyVars: { title: row.title, date: noticeDate(row.dueOn, "plain") } } : { bodyKey: "qualityPlan.notifNamed" as const, bodyVars: { title: row.title } }),
    url: MY_PAGE,
  }).catch((error) => console.error("[quality-plan] notice", error instanceof Error ? error.name : "failed"));
}

/** The figures as they are kept: nothing where none is said, the years in their order. */
function targetsToStore(t: GoalTargets | null, plan: { year: number; toYear: number } | null, thisYear: number): string | null {
  if (!t || (t.years.length === 0 && !t.start)) return null;
  if (!t.unit) throw new RuleRefusal("qualityPlan.refuseUnit", 422, undefined, "unit");
  if (plan && t.years.some((y) => y.year < plan.year || y.year > plan.toYear)) throw new RuleRefusal("qualityPlan.refuseYears", 422, undefined, "targets");
  if (t.years.some((y) => y.reached !== null && y.year > thisYear)) throw new RuleRefusal("qualityPlan.refuseReached", 422, undefined, "reached");
  return JSON.stringify({ unit: t.unit, start: t.start ? { year: t.start.year, value: t.start.value } : null, years: [...t.years].sort((a, b) => a.year - b.year).map((y) => ({ year: y.year, target: y.target, reached: y.reached })) });
}

/**
 * Write a goal or a finding, or put one right by its id and the version it was read with. The same words in the same
 * place are one: sent twice they stay one. One that is closed is opened again first, so that its day of closing is true.
 */
export async function saveQualityAction(ctx: ActiveContext, input: QualityActionSave): Promise<{ id: string; changed: boolean }> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  const thisYear = academicYearOf(todayKey(await zoneOf(d.schoolId)));
  const out = await inTx(async (tx) => {
    await lockPlan(tx, d.schoolId);
    const before = input.id ? await tx.qualityAction.findFirst({ where: { id: input.id, schoolId: d.schoolId }, select: SELECT }) : null;
    if (input.id && !before) throw notFound();
    let source = before?.source ?? "GOAL";
    const activityId = before ? before.activityId : input.activityId;
    if (!before && activityId) {
      // Held against the audit's removal, which asks for its findings under the same row.
      await tx.$queryRaw`SELECT id FROM "Activity" WHERE id = ${activityId} AND "schoolId" = ${d.schoolId} FOR UPDATE`;
      const of = await tx.activity.findFirst({ where: { id: activityId, schoolId: d.schoolId }, select: { kind: true } });
      if (!of || !isReviewedKind(of.kind)) throw notFound();
      source = sourceOfKind(of.kind);
    }
    const goal = source === "GOAL";
    const year = goal ? input.year : null;
    const plan = year === null ? null : ((await plansOf(d.schoolId, tx)).find((p) => p.year === year) ?? null);
    if (year !== null && !plan) throw new RuleRefusal("qualityPlan.refuseNoPlan", 422, undefined, "year");
    const data = { source, activityId, year, departmentId: input.departmentId, title: input.title, targetsJson: goal ? targetsToStore(input.targets, plan, thisYear) : null, ownerMembershipId: input.ownerMembershipId, dueOn: input.dueOn };
    const fields = (Object.keys(data) as (keyof typeof data)[]).filter((k) => !before || before[k] !== data[k]);
    if (before && fields.length === 0) return { id: before.id, changed: false, tell: false };
    if (before && input.version !== versionOf(before)) throw new RuleRefusal("qualityPlan.refuseChanged", 409);
    if (before?.closedOn) throw new RuleRefusal("qualityPlan.refuseClosed", 409);
    if (data.departmentId && data.departmentId !== before?.departmentId && !(await tx.department.findFirst({ where: { id: data.departmentId, schoolId: d.schoolId }, select: { id: true } }))) throw new RuleRefusal("qualityPlan.refuseDepartment", 422, undefined, "departmentId");
    const twin = await tx.qualityAction.findFirst({ where: { schoolId: d.schoolId, source, activityId, year, departmentId: data.departmentId, title: data.title, closedOn: null, ...(before ? { id: { not: before.id } } : {}) }, select: SELECT });
    if (twin && !before && (Object.keys(data) as (keyof typeof data)[]).every((k) => twin[k] === data[k])) return { id: twin.id, changed: false, tell: false };
    if (twin) throw new RuleRefusal("qualityPlan.refuseTwice", 409, undefined, "title");
    // Somebody who has left may stay on a row whose other words are put right; nobody gone is named anew.
    if (data.ownerMembershipId && data.ownerMembershipId !== before?.ownerMembershipId) await assertMayBeNamed(tx, d.schoolId, data.ownerMembershipId);
    const row = before ? await tx.qualityAction.update({ where: { id: before.id }, data, select: { id: true } }) : await tx.qualityAction.create({ data: { schoolId: d.schoolId, ...data, createdByUserId: d.userId }, select: { id: true } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: before ? "quality.action.change" : "quality.action.add", targetType: "QualityAction", targetId: row.id, meta: { source, dueOn: data.dueOn, named: Boolean(data.ownerMembershipId), ...(before ? { fields: fields.map((f) => f.replace(/Json$/, "")) } : {}) } }, tx);
    return { id: row.id, changed: true, tell: Boolean(data.ownerMembershipId) && (!before || before.ownerMembershipId !== data.ownerMembershipId || before.dueOn !== data.dueOn) };
  });
  if (out.tell) await tellNamed(d.schoolId, out.id, d.userId);
  return { id: out.id, changed: out.changed };
}

/** The proof beside what was done: a fresh upload of the caller's, kept with the activities' papers. One put in place of another leaves the first among the quality desk's documents, as it may be cited there. */
async function proofOf(tx: Tx, who: { schoolId: string; userId: string; membershipId: string }, asked: string | null | undefined, was: string | null): Promise<string | null> {
  if (asked === undefined || asked === was) return was;
  return asked === null ? null : takeOwnUpload(who, asked, { purpose: "ACTIVITY", title: translator("en", "COLLEGE")("qualityPlan.proofTitle") }, tx);
}
const lockRow = (tx: Tx, schoolId: string, id: string) => tx.$queryRaw`SELECT id FROM "QualityAction" WHERE id = ${id} AND "schoolId" = ${schoolId} FOR UPDATE`;

/** What was done, by the desk; with a day it is closed on it, and without one a closed row is opened again. */
export async function finishQualityAction(ctx: ActiveContext, id: string, input: QualityActionDone): Promise<{ changed: boolean; closed: boolean }> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  const today = todayKey(await zoneOf(d.schoolId));
  const action = oneBreak(input.action);
  const out = await inTx(async (tx) => {
    await lockRow(tx, d.schoolId, id);
    const was = await tx.qualityAction.findFirst({ where: { id, schoolId: d.schoolId }, select: SELECT });
    if (!was) throw notFound();
    const to = { action, closedOn: input.closedOn, fileId: input.fileId === undefined ? was.fileId : input.fileId };
    if (to.action === was.action && to.closedOn === was.closedOn && to.fileId === was.fileId) return { changed: false, tell: false };
    if (input.version !== versionOf(was)) throw new RuleRefusal("qualityPlan.refuseChanged", 409);
    if (to.closedOn && to.closedOn > today) throw new RuleRefusal("qualityPlan.refuseFuture", 422, undefined, "closedOn");
    if (to.closedOn && action.length < 2) throw new RuleRefusal("qualityPlan.refuseNoAction", 422, undefined, "action");
    to.fileId = await proofOf(tx, d, input.fileId, was.fileId);
    await tx.qualityAction.update({ where: { id }, data: to });
    const verb = to.closedOn && !was.closedOn ? "quality.action.close" : was.closedOn && !to.closedOn ? "quality.action.open" : "quality.action.done";
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: verb, targetType: "QualityAction", targetId: id, meta: { source: was.source, closedOn: to.closedOn, paper: Boolean(to.fileId) } }, tx);
    return { changed: true, tell: verb === "quality.action.open" };
  });
  if (out.tell) await tellNamed(d.schoolId, id, d.userId);
  return { changed: out.changed, closed: input.closedOn !== null };
}

/** Taken off for good, one entered by mistake. The log keeps that it stood. */
export async function removeQualityAction(ctx: ActiveContext, id: string): Promise<void> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  await inTx(async (tx) => {
    const row = await tx.qualityAction.findFirst({ where: { id, schoolId: d.schoolId }, select: { source: true, closedOn: true } });
    if (!row || (await tx.qualityAction.deleteMany({ where: { id, schoolId: d.schoolId } })).count === 0) throw notFound();
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "quality.action.remove", targetType: "QualityAction", targetId: id, meta: { source: row.source, closed: row.closedOn !== null } }, tx);
  });
}

/* An audit or a review ----------------------------------------------------------------- */

const saidOf = (a: AuditDetail): AuditDetail => ({ ...(a.from ? { from: a.from } : {}), ...(a.to ? { to: a.to } : {}), ...(a.auditors?.length ? { auditors: a.auditors } : {}), ...(a.grade ? { grade: a.grade } : {}), ...(a.covers ? { covers: oneBreak(a.covers) } : {}) });
/** The audit's words put into the row's detail, whatever else the register says of it kept. */
function withAudit(raw: string | null, a: AuditDetail): string | null {
  const { audit: _was, ...rest } = readJson<Record<string, unknown>>(raw ?? "{}", {});
  void _was;
  const all = { ...rest, ...(Object.keys(a).length ? { audit: a } : {}) };
  return Object.keys(all).length ? JSON.stringify(all) : null;
}

/** An audit (an activity of the register) or the quality cell's own review, written here with its period, auditors, grade and what it looked at, or put right. */
export async function saveAudit(ctx: ActiveContext, input: AuditSave): Promise<{ id: string; changed: boolean }> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  const today = todayKey(await zoneOf(d.schoolId));
  if (input.at > today) throw new RuleRefusal("qualityPlan.refuseFuture", 422, undefined, "at");
  const said = saidOf(input.audit);
  const checkDepartment = async (tx: Tx, was: string | null) => {
    if (input.departmentId && input.departmentId !== was && !(await tx.department.findFirst({ where: { id: input.departmentId, schoolId: d.schoolId }, select: { id: true } }))) throw new RuleRefusal("qualityPlan.refuseDepartment", 422, undefined, "departmentId");
  };
  const keep = (tx: Tx, fileId: string) => takeOwnUpload(d, fileId, { purpose: "ACTIVITY", title: input.title }, tx);
  if (!input.id) {
    return inTx(async (tx) => {
      await lockPlan(tx, d.schoolId);
      const twin = await tx.activity.findFirst({ where: { schoolId: d.schoolId, kind: input.kind, title: input.title, at: input.at }, orderBy: { id: "asc" }, select: { id: true, departmentId: true, detailJson: true, fileId: true } });
      // A paper sent for one that has none is new: it is not dropped in silence.
      if (twin && (!input.fileId || twin.fileId) && twin.departmentId === input.departmentId && JSON.stringify(readDetail(twin.detailJson).audit) === JSON.stringify(said)) return { id: twin.id, changed: false };
      if (twin) throw new RuleRefusal("qualityPlan.refuseAuditTwice", 409, undefined, "title");
      await checkDepartment(tx, null);
      const row = await tx.activity.create({ data: { schoolId: d.schoolId, kind: input.kind, title: input.title, at: input.at, departmentId: input.departmentId, detailJson: withAudit(null, said), fileId: input.fileId ? await keep(tx, input.fileId) : null, createdByUserId: d.userId }, select: { id: true } });
      await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "iqac.activity.add", targetType: "Activity", targetId: row.id, meta: { kind: input.kind, at: input.at } }, tx);
      return { id: row.id, changed: true };
    });
  }
  const was = await db.activity.findFirst({ where: { id: input.id, schoolId: d.schoolId, kind: { in: [...REVIEWED_KINDS] } }, select: RECORD_AND_HOUR });
  if (!was) throw notFound();
  const write = async (tx: Tx) => {
    await checkDepartment(tx, was.departmentId);
    const fileId = input.fileId === undefined || input.fileId === was.fileId ? undefined : input.fileId === null ? null : await keep(tx, input.fileId);
    const fields = await correct(tx, d.schoolId, was, input.version ?? "", { title: input.title, at: input.at, departmentId: input.departmentId, detailJson: withAudit(was.detailJson, said), ...(fileId === undefined ? {} : { fileId }) });
    if (fields.length) await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "iqac.activity.change", targetType: "Activity", targetId: was.id, meta: { kind: was.kind, at: input.at, fields } }, tx);
    return { id: was.id, changed: fields.length > 0 };
  };
  // No report counts the cell's own review, so none closes it.
  return was.kind === QUALITY_REVIEW_KIND ? inTx(write) : whileOpen(d.schoolId, was.createdAt, [was.at, input.at], write);
}
export async function removeAudit(ctx: ActiveContext, id: string): Promise<void> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  const was = await db.activity.findFirst({ where: { id, schoolId: d.schoolId, kind: { in: [...REVIEWED_KINDS] } }, select: RECORD_AND_HOUR });
  if (!was) throw notFound();
  const take = (tx: Tx) => takeOffRegister(d, was, "iqac.activity.remove", tx);
  await (was.kind === QUALITY_REVIEW_KIND ? inTx(take) : whileOpen(d.schoolId, was.createdAt, [was.at], take));
}

/* The person named, and a head ------------------------------------------------------------ */

/** The goals and the findings that name the reader, whatever their staff role; none while the quality cell is switched off, as nobody can close one then. */
export async function myActions(ctx: ActiveContext): Promise<MyActions> {
  const d = await collegeDesk(ctx, POINT_STAFF);
  if (!(await isModuleOn(d.schoolId, "IQAC"))) return { items: [] };
  const a = await around(d.schoolId);
  const rows = await db.qualityAction.findMany({ where: { schoolId: d.schoolId, ownerMembershipId: d.membershipId, OR: [{ closedOn: null }, { closedOn: { gte: addDaysToKey(a.today, -CLOSED_SHOWN_DAYS) } }] }, select: SELECT });
  return { items: [...rows].sort(inOrder).map((r) => { const { id, source, of, title, targets, dueOn, daysLeft, action, fileId, closedOn } = view(r, a); return { id, source, of, title, targets, dueOn, daysLeft, action, fileId, closedOn }; }) };
}

/** The person named says what was done, with a paper; the desk reads it and closes the row, so nobody closes their own. The desk is told of the first words. */
export async function reportMyAction(ctx: ActiveContext, id: string, input: MyActionReport): Promise<void> {
  const d = await collegeDesk(ctx, POINT_STAFF, "IQAC");
  const action = oneBreak(input.action);
  const first = await inTx(async (tx) => {
    await lockRow(tx, d.schoolId, id);
    const was = await tx.qualityAction.findFirst({ where: { id, schoolId: d.schoolId, ownerMembershipId: d.membershipId }, select: SELECT });
    if (!was) throw notFound();
    const keeps = input.fileId === undefined || input.fileId === was.fileId;
    if (action === was.action && keeps) return false;
    if (was.closedOn) throw new RuleRefusal("qualityPlan.refuseClosedMine", 409);
    if (oneBreak(input.lastAction) !== was.action) throw new RuleRefusal("qualityPlan.refuseWords", 409, undefined, "action");
    const fileId = await proofOf(tx, d, input.fileId, was.fileId);
    await tx.qualityAction.update({ where: { id }, data: { action, fileId } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "quality.action.done", targetType: "QualityAction", targetId: id, meta: { source: was.source, paper: Boolean(fileId), byNamed: true } }, tx);
    return was.action === "";
  });
  if (first) await tellDesk(d.schoolId, { titleKey: "qualityPlan.notifDone", bodyKey: "qualityPlan.notifDoneBody" }, d.userId);
}

/** The goals and the findings of a head's own departments, to read. */
export async function actionsOfDepartments(schoolId: string, departmentIds: readonly string[]): Promise<QualityActionView[]> {
  if (departmentIds.length === 0) return [];
  const a = await around(schoolId);
  return (await db.qualityAction.findMany({ where: { schoolId, departmentId: { in: [...departmentIds] } }, select: SELECT })).sort(inOrder).map((r) => view(r, a));
}

/** The paper beside a goal or a finding that names the reader now, whoever uploaded it. files.ts asks. */
export const proofForNamed = async (fileId: string, schoolId: string, membershipId: string): Promise<boolean> => (await db.qualityAction.count({ where: { schoolId, fileId, ownerMembershipId: membershipId } })) > 0;

/* Somebody leaves ---------------------------------------------------------------------------- */

/** The open goals and findings of a member of staff who leaves are nobody's, taken from them in the leaving's own transaction. How many there were. */
export async function actionsOfLeaver(tx: Tx, schoolId: string, membershipId: string): Promise<number> {
  return (await tx.qualityAction.updateMany({ where: { schoolId, ownerMembershipId: membershipId, closedOn: null }, data: { ownerMembershipId: null } })).count;
}
/** And the office and the coordinator are told to name another. */
export async function tellActionsToNameAnother(schoolId: string, count: number): Promise<void> {
  if (count === 0 || !(await isModuleOn(schoolId, "IQAC"))) return;
  await tellDesk(schoolId, { ...(count === 1 ? { titleKey: "qualityPlan.notifLeftOne" as const } : { titleKey: "qualityPlan.notifLeftMany" as const, titleVars: { count } }), bodyKey: "qualityPlan.notifLeftBody" });
}

type Words = { titleKey: TranslationKey; titleVars?: Record<string, string | number>; bodyKey: TranslationKey; bodyVars?: Record<string, string | number> };
export async function tellDesk(schoolId: string, words: Words, but?: string, url = DESK_PAGE): Promise<void> {
  const desk = await db.membership.findMany({ where: { schoolId, status: "ACTIVE", leftAt: null, role: { in: [...POINT_WRITERS] } }, select: { userId: true } });
  for (const userId of new Set(desk.map((m) => m.userId))) if (userId !== but) await notify({ userId, schoolId, kind: "SYSTEM", ...words, url }).catch((error) => console.error("[quality-plan] notice", error instanceof Error ? error.name : "failed"));
}
