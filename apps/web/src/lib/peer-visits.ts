import "server-only";
import {
  OLDER_LIST,
  VISIT_ITEMS_MAX,
  VISIT_MAX_DAYS,
  VISIT_NAAC_CRITERIA,
  criterionOf,
  visitNbaCriteria,
  type PeerFramework,
  type VisitDetail,
  type VisitItemSave,
  type VisitItemView,
  type VisitList,
  type VisitSave,
  type VisitSummary,
  type VisitUpdate,
} from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { assertModuleOn } from "./modules";
import { readJson, writeJson } from "./json";
import { addDaysToKey, dateKeyInZone, todayKey } from "./dates";
import { schoolZone } from "./school-zone";
import { takeOwnUpload } from "./fresh-file";
import { deleteStoredFile } from "./storage";
import { translator } from "./i18n/dictionary";
import { nbaDepartments } from "./council-filings";
import { nbaProgrammesOf } from "./nba-what-if-facts";
import { confidentialMinutes, NOT_EVIDENCE } from "./iqac-confidential";
import { frameworkOf, rowsOn } from "./iqac";
import { ownManualOf } from "./naac-own-manual";
import { filesShownToHead } from "./visit-files";
import { getT } from "./i18n/server";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";

/**
 * THE PEER-TEAM VISIT FILE (the risks batch, R-2, 5 October 2026; module
 * IQAC). NAAC's peer team and NBA's expert team each come for two or three
 * days and ask, criterion by criterion, "where is the evidence?". This keeps
 * the visit's schedule and the evidence index in one place beside the SAR
 * pack, which is READ from the filings each time (never copied): for NAAC the
 * cycle's IIQA, SSR and AQARs with their state and hash and the cycle's CGPA;
 * for NBA the report of the programme visited for the visit's year, or its
 * department's, and its marks.
 *
 * AN EVIDENCE LINE points at what already exists — a filing, an IQAC file, a
 * metric's latest score, the NBA worksheet — or at a link or a note; each is
 * resolved on read, and a line whose target is gone says MISSING, so the
 * index cannot quietly point at nothing on the day.
 *
 * AFTER THE VISIT the file holds the team's report, its day and the outcome; what the team found is kept as points under
 * the visit (approval-points.ts), which a head of department does not read.
 *
 * AN NBA VISIT is for one programme and is asked nine criteria. One made before
 * 24 December 2026 names none: it stays the department's, with its ten.
 *
 * WHO. The IQAC writes any visit; an HOD writes and reads the NBA visits of
 * the department they head; the principal and the office read every visit.
 * Every write is audited.
 */

type Desk = { schoolId: string; userId: string; role: Role; membershipId: string; headOf: string[] };
const READERS = ["IQAC", "HOD", "PRINCIPAL", "ADMIN"];

async function deskOf(ctx: ActiveContext): Promise<Desk> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !READERS.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "IQAC");
  // Every department the HOD heads (TA-480: one person may head two).
  const headOf = ctx.role === "HOD" ? (await db.department.findMany({ where: { schoolId: ctx.schoolId, hodMembershipId: ctx.membershipId }, select: { id: true } })).map((x) => x.id) : [];
  return { schoolId: ctx.schoolId, userId: ctx.user.id, role: ctx.role, membershipId: ctx.membershipId, headOf };
}

/** Whether this desk may change this visit: the IQAC any, an HOD their own department's NBA visit. */
function canEdit(d: Desk, v: { framework: string; departmentId: string | null }): boolean {
  if (d.role === "IQAC") return true;
  return d.role === "HOD" && v.framework === "NBA" && !!v.departmentId && d.headOf.includes(v.departmentId);
}
function canRead(d: Desk, v: { framework: string; departmentId: string | null }): boolean {
  return d.role === "HOD" ? canEdit(d, v) : true;
}

type VisitRow = NonNullable<Awaited<ReturnType<typeof loadVisit>>>;
async function loadVisit(schoolId: string, visitId: string) {
  return db.peerTeamVisit.findFirst({ where: { id: visitId, schoolId }, include: { items: { orderBy: [{ kind: "asc" }, { dayKey: "asc" }, { startMinute: "asc" }, { position: "asc" }, { createdAt: "asc" }] } } });
}

/** The names of the visits' departments and programmes, by id. */
async function namesOf(schoolId: string, visits: { departmentId: string | null; programmeId: string | null }[]): Promise<Map<string, string>> {
  const asked = (ids: (string | null)[]) => ({ where: { schoolId, id: { in: [...new Set(ids.filter((x): x is string => Boolean(x)))] } }, select: { id: true, name: true } });
  const [departments, programmes] = await Promise.all([db.department.findMany(asked(visits.map((v) => v.departmentId))), db.programme.findMany(asked(visits.map((v) => v.programmeId)))]);
  return new Map([...departments, ...programmes].map((r) => [r.id, r.name]));
}

function summaryOf(d: Desk, v: { id: string; framework: string; title: string; year: number; fromDate: string; toDate: string; status: string; departmentId: string | null; programmeId: string | null; cycleId: string | null; outcome: string | null; cancelledReason: string | null; items: { kind: string }[] }, names: Map<string, string>): VisitSummary {
  return {
    id: v.id,
    framework: v.framework as PeerFramework,
    title: v.title,
    year: v.year,
    fromDate: v.fromDate,
    toDate: v.toDate,
    status: v.status as VisitSummary["status"],
    departmentId: v.departmentId,
    departmentName: v.departmentId ? (names.get(v.departmentId) ?? null) : null,
    programmeId: v.programmeId,
    programmeName: v.programmeId ? (names.get(v.programmeId) ?? null) : null,
    cycleId: v.cycleId,
    scheduleCount: v.items.filter((i) => i.kind === "SCHEDULE").length,
    evidenceCount: v.items.filter((i) => i.kind === "EVIDENCE").length,
    canEdit: canEdit(d, v),
    outcome: v.outcome,
    cancelledReason: v.status === "CANCELLED" ? v.cancelledReason : null,
  };
}

/** The visits the reader may see, the next first; what they may make. */
export async function listVisits(ctx: ActiveContext): Promise<VisitList> {
  const d = await deskOf(ctx);
  const rows = await db.peerTeamVisit.findMany({ where: { schoolId: d.schoolId, ...(d.role === "HOD" ? { framework: "NBA", departmentId: { in: d.headOf } } : {}) }, include: { items: { select: { kind: true } } }, orderBy: { fromDate: "desc" } });
  const names = await namesOf(d.schoolId, rows);
  const nba = await nbaDepartments(d.schoolId, undefined, "ALL");
  const cycles = d.role === "HOD" ? [] : await db.accreditationCycle.findMany({ where: { schoolId: d.schoolId }, orderBy: [{ status: "desc" }, { createdAt: "desc" }], select: { id: true, framework: true, windowFrom: true, windowTo: true } });
  return {
    visits: rows.map((r) => summaryOf(d, r, names)),
    canCreateNaac: d.role === "IQAC",
    nbaDepartments: (d.role === "IQAC" ? nba : d.role === "HOD" ? nba.filter((x) => d.headOf.includes(x.id)) : []).map((x) => ({ id: x.id, name: x.name })),
    cycles: cycles.map((c) => ({ id: c.id, label: `${c.framework} ${c.windowFrom}–${c.windowTo}` })),
    nbaProgrammes: d.role === "IQAC" || d.role === "HOD" ? (await nbaProgrammesOf(d)).map((p) => ({ id: p.id, code: p.code, name: p.name, departmentId: p.departmentId })) : [],
  };
}

function assertDates(from: string, to: string): void {
  if (to < from) throw new RuleRefusal("peerVisit.refuseDates", 422, undefined, "toDate");
  if (addDaysToKey(from, VISIT_MAX_DAYS) <= to) throw new RuleRefusal("peerVisit.refuseTooLong", 422, { days: VISIT_MAX_DAYS }, "toDate");
}

/**
 * A visit: NAAC by the IQAC with its cycle; NBA by the IQAC or the department's HOD for one undergraduate engineering
 * programme. A department that has none (diploma or master's courses alone) is visited as a department, with the ten
 * criteria: the Board has separate formats for those, which are not held here. Audited.
 */
export async function createVisit(ctx: ActiveContext, input: VisitSave): Promise<VisitDetail> {
  const d = await deskOf(ctx);
  assertDates(input.fromDate, input.toDate);
  let cycleId: string | null = null;
  let departmentId: string | null = null;
  let programmeId: string | null = null;
  if (input.framework === "NAAC") {
    if (d.role !== "IQAC") throw new AccessError("access.wrongRoleForThisAction");
    if (!input.cycleId) throw new RuleRefusal("peerVisit.refuseCycle", 422, undefined, "cycleId");
    const cycle = await db.accreditationCycle.findFirst({ where: { id: input.cycleId, schoolId: d.schoolId }, select: { id: true } });
    if (!cycle) throw new RuleRefusal("peerVisit.refuseCycle", 422, undefined, "cycleId");
    cycleId = cycle.id;
  } else {
    const allowed = (await nbaDepartments(d.schoolId, undefined, "ALL")).map((x) => x.id);
    const programmes = await nbaProgrammesOf(d);
    const programme = programmes.find((p) => p.id === input.programmeId);
    if (!input.departmentId && !programme && (input.programmeId || programmes.length > 0)) throw new RuleRefusal("peerVisit.refuseProgramme", 422, undefined, "programmeId");
    departmentId = input.departmentId || programme?.departmentId || null;
    if (!departmentId || !allowed.includes(departmentId)) throw new RuleRefusal("peerVisit.refuseDepartment", 422, undefined, "departmentId");
    if (!canEdit(d, { framework: "NBA", departmentId })) throw new AccessError("access.wrongRoleForThisAction");
    if (input.programmeId ? programme?.departmentId !== departmentId : programmes.some((p) => p.departmentId === departmentId)) throw new RuleRefusal("peerVisit.refuseProgramme", 422, undefined, "programmeId");
    programmeId = programme?.id ?? null;
  }
  const v = await db.peerTeamVisit.create({
    data: { schoolId: d.schoolId, framework: input.framework, cycleId, departmentId, programmeId, year: input.year, title: input.title, fromDate: input.fromDate, toDate: input.toDate, teamJson: writeJson(input.team), createdByUserId: d.userId },
    select: { id: true },
  });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "iqac.visit.create", targetType: "PeerTeamVisit", targetId: v.id, meta: { framework: input.framework, departmentId, programmeId } });
  return visitDetail(ctx, v.id);
}

async function editable(ctx: ActiveContext, visitId: string): Promise<{ d: Desk; v: VisitRow }> {
  const d = await deskOf(ctx);
  const v = await loadVisit(d.schoolId, visitId);
  if (!v || !canRead(d, v)) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  if (!canEdit(d, v)) throw new AccessError("access.wrongRoleForThisAction");
  return { d, v };
}

/**
 * The title, the dates (no schedule line left outside them), the team, the status; once the visit has begun, the team's
 * report, its day and what came of the visit. A visit called off is CANCELLED with its reason and changes no more until
 * it is put back; one with a report or an outcome took place. Audited, by the names of the fields alone: neither the
 * outcome nor the reason is for the log.
 */
export async function updateVisit(ctx: ActiveContext, visitId: string, input: VisitUpdate): Promise<VisitDetail> {
  const { d, v } = await editable(ctx, visitId);
  const today = todayKey(await schoolZone(d.schoolId));
  const dropped = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const was = await lockVisit(tx, d, v.id);
    // The same press twice finds its own answer there; anybody else's is not written over.
    const same = input.status === was.status && (input.status !== "CANCELLED" || input.cancelledReason === was.cancelledReason);
    if (input.statusWas !== undefined && input.statusWas !== was.status && !same) throw new RuleRefusal("peerVisit.refuseChanged", 409);
    const besides = Object.keys(input).some((k) => !["status", "statusWas", "cancelledReason"].includes(k));
    if (was.status === "CANCELLED" && input.status !== "PLANNED" && (input.status !== "CANCELLED" || besides)) throw new RuleRefusal("peerVisit.refuseCancelled", 409);
    if (input.status === "CANCELLED") {
      if ((input.cancelledReason ?? "").length < 3) throw new RuleRefusal("peerVisit.refuseCancelReason", 422, undefined, "cancelledReason");
      if (was.reportOn || was.reportFileId || was.outcome || input.reportOn || input.reportFileId || input.outcome) throw new RuleRefusal("peerVisit.refuseCancelHeld", 409);
    }
    const from = input.fromDate ?? was.fromDate;
    const to = input.toDate ?? was.toDate;
    assertDates(from, to);
    if (await tx.peerVisitItem.count({ where: { schoolId: d.schoolId, visitId: v.id, kind: "SCHEDULE", OR: [{ dayKey: { lt: from } }, { dayKey: { gt: to } }] } })) throw new RuleRefusal("peerVisit.refuseScheduleOutside", 409, undefined, "fromDate");
    const after = await afterVisit(tx, d, was, input, from, today);
    await tx.peerTeamVisit.update({
      where: { id: v.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.fromDate !== undefined ? { fromDate: input.fromDate } : {}),
        ...(input.toDate !== undefined ? { toDate: input.toDate } : {}),
        ...(input.team !== undefined ? { teamJson: writeJson(input.team) } : {}),
        ...(input.status !== undefined ? { status: input.status, cancelledReason: input.status === "CANCELLED" ? input.cancelledReason! : null } : {}),
        ...after.data,
      },
    });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "iqac.visit.update", targetType: "PeerTeamVisit", targetId: v.id, meta: { fields: Object.keys(input).filter((k) => k !== "statusWas"), ...(input.status !== undefined ? { status: input.status } : {}) } }, tx);
    return after.dropped;
  });
  if (dropped) await deleteStoredFile(dropped).catch(() => {});
  return visitDetail(ctx, v.id);
}

/** The visit held until the write that asks ends, so that its days, its status and its lines are read together. */
async function lockVisit(tx: typeof db, d: Desk, visitId: string) {
  await tx.$queryRaw`SELECT id FROM "PeerTeamVisit" WHERE id = ${visitId} AND "schoolId" = ${d.schoolId} FOR UPDATE`;
  return tx.peerTeamVisit.findFirstOrThrow({ where: { id: visitId, schoolId: d.schoolId }, select: { status: true, cancelledReason: true, fromDate: true, toDate: true, reportOn: true, reportFileId: true, outcome: true } });
}
/** A line written to or taken off a visit that still stands: never one called off meanwhile, nor a slot on a day the visit has just left. */
async function onStandingVisit<T>(d: Desk, visitId: string, work: (tx: typeof db) => Promise<T>, dayKey?: string): Promise<T> {
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const v = await lockVisit(tx, d, visitId);
    if (v.status === "CANCELLED") throw new RuleRefusal("peerVisit.refuseCancelled", 409);
    if (dayKey && (dayKey < v.fromDate || dayKey > v.toDate)) throw new RuleRefusal("peerVisit.refuseDayOutside", 422, undefined, "dayKey");
    return work(tx);
  });
}

/** The report, its day and the outcome as this change leaves them: none before the visit has begun, and no report of a day before it or still to come. */
async function afterVisit(tx: typeof db, d: Desk, was: { reportOn: string | null; reportFileId: string | null; outcome: string | null }, input: VisitUpdate, from: string, today: string): Promise<{ data: { reportOn?: string | null; reportFileId?: string | null; outcome?: string | null }; dropped: string | null }> {
  const reportOn = input.reportOn === undefined ? was.reportOn : input.reportOn;
  const outcome = input.outcome === undefined ? was.outcome : input.outcome?.replace(/\r\n?/g, "\n") || null;
  const reportFileId = input.reportFileId === undefined ? was.reportFileId : input.reportFileId || null;
  const typed = (["reportOn", "reportFileId", "outcome"] as const).find((k) => input[k] !== undefined);
  if (from > today && (typed || input.fromDate !== undefined) && (reportOn || reportFileId || outcome)) throw new RuleRefusal("peerVisit.refuseNotBegun", 409, undefined, typed ?? "fromDate");
  if (input.reportOn && input.reportOn > today) throw new RuleRefusal("approvalPoints.refuseFuture", 422, undefined, "reportOn");
  if (reportOn && reportOn < from && (input.reportOn !== undefined || input.fromDate !== undefined)) throw new RuleRefusal("peerVisit.refuseReportEarly", 422, undefined, input.reportOn !== undefined ? "reportOn" : "fromDate");
  let dropped: string | null = null;
  if (reportFileId !== was.reportFileId) {
    // A head who may not open the coordinator's report may not put another in its place either: they would not know what goes.
    if (was.reportFileId && !(await opensReport(tx, d, was.reportFileId))) throw new RuleRefusal("peerVisit.refuseReportHeld", 409, undefined, "reportFileId");
    if (reportFileId) await takeOwnUpload(d, reportFileId, { purpose: "APPROVAL", title: translator("en", "COLLEGE")("peerVisit.reportFile") }, tx);
    if (was.reportFileId && (await tx.iqacFile.deleteMany({ where: { schoolId: d.schoolId, fileId: was.reportFileId, purpose: "APPROVAL" } })).count > 0) dropped = was.reportFileId;
  }
  return {
    data: { ...(input.reportOn !== undefined ? { reportOn } : {}), ...(reportFileId !== was.reportFileId ? { reportFileId } : {}), ...(input.outcome !== undefined ? { outcome } : {}) },
    dropped,
  };
}
/** Whether files.ts opens a visit's report to this reader: the desk's roles any, a head of department only what they uploaded. */
const opensReport = async (client: Pick<typeof db, "iqacFile">, d: Desk, fileId: string): Promise<boolean> => d.role !== "HOD" || (await client.iqacFile.count({ where: { schoolId: d.schoolId, fileId, uploadedByUserId: d.userId } })) > 0;

/** A schedule slot inside the visit's days, or an evidence line whose target is this college's. Audited. */
export async function addVisitItem(ctx: ActiveContext, visitId: string, input: VisitItemSave): Promise<VisitDetail> {
  const { d, v } = await editable(ctx, visitId);
  if (v.items.length >= VISIT_ITEMS_MAX) throw new RuleRefusal("peerVisit.refuseTooMany", 409, { max: VISIT_ITEMS_MAX });
  const position = v.items.filter((i) => i.kind === input.kind).length;
  if (input.kind === "SCHEDULE") {
    if (input.endMinute <= input.startMinute) throw new RuleRefusal("peerVisit.refuseTimes", 422, undefined, "endMinute");
    const item = await onStandingVisit(d, v.id, (tx) => tx.peerVisitItem.create({ data: { schoolId: d.schoolId, visitId: v.id, kind: "SCHEDULE", dayKey: input.dayKey, startMinute: input.startMinute, endMinute: input.endMinute, activity: input.activity, venue: input.venue, ownerName: input.ownerName, position, createdByUserId: d.userId }, select: { id: true } }), input.dayKey);
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "iqac.visit.item", targetType: "PeerVisitItem", targetId: item.id, meta: { visitId: v.id, kind: "SCHEDULE" } });
    return visitDetail(ctx, v.id);
  }
  // A visit for one programme is asked the nine criteria of the Board's present formats; an older one keeps its ten.
  if (v.programmeId && !visitNbaCriteria(v).includes(criterionOf(input.criterion))) throw new RuleRefusal("peerVisit.refuseCriterion", 422, { last: visitNbaCriteria(v).length }, "criterion");
  let linkId: string | null = input.linkId?.trim() || null;
  let url: string | null = null;
  if (input.linkKind === "FILING") {
    // An HOD points at the reports they may open: their own department's NBA report.
    const f = linkId ? await db.collegeFiling.findFirst({ where: { id: linkId, schoolId: d.schoolId, ...(d.role === "HOD" ? { kind: "NBA_SAR", departmentId: { in: d.headOf } } : {}) }, select: { id: true } }) : null;
    if (!f) throw new RuleRefusal("peerVisit.refuseLink", 422, undefined, "linkId");
  } else if (input.linkKind === "FILE") {
    // Never a grievance's attachment (TA-305), which the evidence list keeps from the IQAC too (campaign S-9).
    const f = linkId ? await db.iqacFile.findFirst({ where: { id: linkId, schoolId: d.schoolId, AND: [{ purpose: { notIn: NOT_EVIDENCE } }, filesOpenTo(d)] }, select: { id: true, fileId: true } }) : null;
    if (!f) throw new RuleRefusal("peerVisit.refuseLink", 422, undefined, "linkId");
    // Nor the minutes of an ICC or anti-ragging committee's meeting (TA-304), which the IQAC never reads.
    if ((await confidentialMinutes(d.schoolId, [f.fileId])).has(f.fileId)) throw new RuleRefusal("peerVisit.refuseLink", 422, undefined, "linkId");
  } else if (input.linkKind === "METRIC") {
    // A metric's score belongs to a NAAC cycle, so on an NBA visit the line could only ever read as missing.
    if (v.framework !== "NAAC") throw new RuleRefusal("peerVisit.refuseMetric", 422, undefined, "linkKind");
    linkId = linkId ?? input.criterion;
    if (!/^\d{1,2}(\.\d{1,2}){1,3}$/.test(linkId)) throw new RuleRefusal("peerVisit.refuseLink", 422, undefined, "linkId");
  } else if (input.linkKind === "LINK") {
    if (!input.url || !/^https:\/\//i.test(input.url)) throw new RuleRefusal("peerVisit.refuseUrl", 422, undefined, "url");
    url = input.url;
    linkId = null;
  } else {
    // WORKSHEET (the visit's own NBA worksheet) and NOTE point at nothing to check now.
    if (input.linkKind === "WORKSHEET" && v.framework !== "NBA") throw new RuleRefusal("peerVisit.refuseWorksheet", 422, undefined, "linkKind");
    linkId = null;
  }
  const item = await onStandingVisit(d, v.id, (tx) => tx.peerVisitItem.create({ data: { schoolId: d.schoolId, visitId: v.id, kind: "EVIDENCE", criterion: input.criterion, title: input.title, linkKind: input.linkKind, linkId, url, note: input.note, position, createdByUserId: d.userId }, select: { id: true } }));
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "iqac.visit.item", targetType: "PeerVisitItem", targetId: item.id, meta: { visitId: v.id, kind: "EVIDENCE", linkKind: input.linkKind } });
  return visitDetail(ctx, v.id);
}

/** A line taken off the file. Audited. */
export async function removeVisitItem(ctx: ActiveContext, visitId: string, itemId: string): Promise<VisitDetail> {
  const { d, v } = await editable(ctx, visitId);
  const item = v.items.find((i) => i.id === itemId);
  if (!item) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  await onStandingVisit(d, v.id, (tx) => tx.peerVisitItem.delete({ where: { id: item.id } }));
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "iqac.visit.itemRemove", targetType: "PeerVisitItem", targetId: item.id, meta: { visitId: v.id, kind: item.kind } });
  return visitDetail(ctx, v.id);
}

/** The files a reader may open, as files.ts answers them: an HOD the research and activity papers and their own uploads. */
const filesOpenTo = (d: Desk) => (d.role === "HOD" ? { OR: [{ purpose: { in: ["RESEARCH", "ACTIVITY"] } }, { uploadedByUserId: d.userId }] } : {});

/** The NBA report and its written answers, on the reader's own page: the coordinator's page turns an HOD away. */
const nbaHref = (d: Desk, year: number, departmentId: string | null, programmeId?: string | null) => `${d.role === "HOD" ? "/hod/nba" : "/iqac/documents/nba"}?year=${year}${departmentId ? `&departmentId=${departmentId}` : ""}${programmeId ? `&programmeId=${programmeId}` : ""}`;
type FilingRow = { kind: string; year: number; departmentId: string | null; nbaReport: { programmeId: string | null } | null };
const FILING_SELECT = { id: true, kind: true, year: true, status: true, departmentId: true, nbaReport: { select: { programmeId: true } } } as const;
function filingHref(d: Desk, f: FilingRow): string | null {
  if (f.kind === "NBA_SAR") return nbaHref(d, f.year, f.departmentId, f.nbaReport?.programmeId);
  return d.role === "HOD" ? null : `/iqac/documents#${f.kind.toLowerCase()}`;
}

/** The Board's papers a visit reads: the department's, and for a programme's visit that programme's own, never another's. */
const nbaPapersOf = (v: { departmentId: string | null; programmeId: string | null }) => {
  const former = { departmentId: v.departmentId, nbaReportId: null };
  return v.programmeId ? { OR: [{ nbaReport: { scopeKey: v.programmeId } }, former] } : former;
};

type MetricRow = { metricCode: string; score: number | null };
/**
 * The metrics of a visit's cycle for its lines, on both lists where the cycle was moved. A number means another metric
 * on the list of 2023, and a line keeps the number alone, so the day it was made says which list it was linked under:
 * the older one until `movedAt`, when the first row of the new list was written. `same`: the numbers that mean the same
 * metric on both lists, a described one asked in the same words or a counted one of the same formula.
 */
async function metricsOfCycle(schoolId: string, cycle: { id: string; framework: string }, codes: string[]) {
  const fw = frameworkOf(cycle.framework);
  const older = frameworkOf(OLDER_LIST[fw.code]);
  const rowsOf = (list: typeof fw) => db.metricScore.findMany({ where: { schoolId, cycleId: cycle.id, metricCode: { in: codes }, ...rowsOn(list) }, orderBy: { computedAt: "desc" }, select: { metricCode: true, score: true } });
  const latest = (rows: MetricRow[]) => new Map([...rows].reverse().map((r) => [r.metricCode, r]));
  const present = latest(await rowsOf(fw));
  const moved = fw.edition ? await db.metricScore.findFirst({ where: { schoolId, cycleId: cycle.id, ...rowsOn(older) }, select: { id: true } }) : null;
  if (!moved) return { present, before: new Map<string, MetricRow>(), movedAt: null, same: new Set<string>() };
  const first = await db.metricScore.findFirst({ where: { schoolId, cycleId: cycle.id, ...rowsOn(fw) }, orderBy: { computedAt: "asc" }, select: { computedAt: true } });
  return { present, before: latest(await rowsOf(older)), movedAt: first?.computedAt ?? null, same: new Set(fw.metrics.filter((m) => m.was === m.code || (m.formula !== null && older.metrics.some((o) => o.code === m.code && o.formula === m.formula))).map((m) => m.code)) };
}

/** The whole file: the schedule, the evidence index resolved, the SAR pack read from the filings, what a line may point at. */
export async function visitDetail(ctx: ActiveContext, visitId: string): Promise<VisitDetail> {
  const d = await deskOf(ctx);
  const v = await loadVisit(d.schoolId, visitId);
  if (!v || !canRead(d, v)) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  const names = await namesOf(d.schoolId, [v]);

  // The pack, from the filings as they stand.
  const packKinds = v.framework === "NAAC" ? ["IIQA", "SSR", "AQAR"] : ["NBA_SAR"];
  const filingRows = await db.collegeFiling.findMany({
    where: { schoolId: d.schoolId, kind: { in: packKinds }, ...(v.framework === "NAAC" ? { OR: [{ cycleId: v.cycleId }, { cycleId: null }] } : { ...nbaPapersOf(v), year: v.year }) },
    orderBy: [{ kind: "asc" }, { year: "desc" }, { generatedAt: "desc" }],
    select: { ...FILING_SELECT, hash: true, generatedAt: true, figuresJson: true },
  });
  // The programme's own report stands before its department's former one of the same year.
  filingRows.sort((a, b) => Number(!a.nbaReport) - Number(!b.nbaReport));
  const latest = new Map<string, (typeof filingRows)[number]>();
  for (const f of filingRows) if (!latest.has(`${f.kind}|${f.year}`)) latest.set(`${f.kind}|${f.year}`, f);
  const pack = [...latest.values()];
  const missing = packKinds.filter((k) => !pack.some((f) => f.kind === k));
  let figure: number | null = null;
  const cycle = v.framework === "NAAC" && v.cycleId ? await db.accreditationCycle.findFirst({ where: { id: v.cycleId, schoolId: d.schoolId }, select: { id: true, cgpa: true, framework: true } }) : null;
  // No score at a college NAAC grades by a manual of its own, also where one was stored before.
  const own = cycle ? await ownManualOf(d.schoolId) : null;
  if (cycle && !own) figure = cycle.cgpa;
  if (v.framework === "NBA") {
    const sar = pack.find((f) => f.kind === "NBA_SAR");
    const total = sar ? readJson<Record<string, number>>(sar.figuresJson, {}).totalMarks : undefined;
    figure = typeof total === "number" ? total : null;
  }

  // The evidence lines, each resolved against what it points at today.
  const evidence = v.items.filter((i) => i.kind === "EVIDENCE");
  const filingIds = evidence.filter((i) => i.linkKind === "FILING" && i.linkId).map((i) => i.linkId!);
  const fileIds = evidence.filter((i) => i.linkKind === "FILE" && i.linkId).map((i) => i.linkId!);
  const metricCodes = evidence.filter((i) => i.linkKind === "METRIC" && i.linkId).map((i) => i.linkId!);
  // The minutes of an ICC or anti-ragging committee's meeting are never offered (TA-304).
  const withheld = await confidentialMinutes(d.schoolId);
  const t = await getT();
  const [linkedFilings, linkedFiles, metrics, worksheet, report, allFilings, allFiles] = await Promise.all([
    filingIds.length ? db.collegeFiling.findMany({ where: { schoolId: d.schoolId, id: { in: filingIds } }, select: FILING_SELECT }) : [],
    fileIds.length ? db.iqacFile.findMany({ where: { schoolId: d.schoolId, id: { in: fileIds }, purpose: { notIn: NOT_EVIDENCE } }, select: { id: true, title: true, fileId: true, purpose: true, uploadedByUserId: true } }) : [],
    metricCodes.length && cycle ? metricsOfCycle(d.schoolId, cycle, metricCodes) : null,
    v.framework === "NBA" ? db.filingWorksheet.findFirst({ where: { schoolId: d.schoolId, kind: "NBA_SAR", year: v.year, departmentId: v.departmentId ?? "" }, select: { id: true } }) : null,
    v.programmeId ? db.nbaReport.findFirst({ where: { schoolId: d.schoolId, year: v.year, scopeKey: v.programmeId }, select: { programmeId: true } }) : null,
    db.collegeFiling.findMany({ where: { schoolId: d.schoolId, ...(v.framework === "NBA" ? { kind: "NBA_SAR", ...nbaPapersOf(v) } : { kind: { not: "NBA_SAR" } }) }, orderBy: [{ year: "desc" }, { generatedAt: "desc" }], take: 60, select: { id: true, kind: true, year: true, status: true } }),
    // The picker never lists a grievance's attachment, whose title is its kind (TA-305).
    db.iqacFile.findMany({ where: { schoolId: d.schoolId, AND: [{ purpose: { notIn: NOT_EVIDENCE } }, filesOpenTo(d)], ...(withheld.size ? { fileId: { notIn: [...withheld] } } : {}) }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, title: true } }),
  ]);
  const filingOf = new Map(linkedFilings.map((f) => [f.id, f]));
  const fileOf = new Map(linkedFiles.map((f) => [f.id, f]));
  const shown = d.role === "HOD" ? await filesShownToHead(d, fileIds) : null;
  const scoreText = (m: MetricRow) => (own ? "—" : (m.score ?? "—"));
  const metricOf = (code: string, linkedAt: Date): VisitItemView["resolved"] => {
    if (metrics?.movedAt && linkedAt < metrics.movedAt && !metrics.same.has(code)) {
      const m = metrics.before.get(code);
      return m ? { ok: true, label: t("peerVisit.metricOlder", { code, score: scoreText(m) }), href: null } : { ok: false, label: code, href: null };
    }
    const m = metrics?.present.get(code);
    return m ? { ok: true, label: `${code} · ${scoreText(m)}`, href: `/iqac/predictor#metric-${code.replace(/\./g, "-")}` } : { ok: false, label: code, href: null };
  };

  const item = (i: VisitRow["items"][number]): VisitItemView => {
    let resolved: VisitItemView["resolved"] = null;
    if (i.kind === "EVIDENCE") {
      if (i.linkKind === "FILING") {
        const f = i.linkId ? filingOf.get(i.linkId) : undefined;
        resolved = f ? { ok: true, label: `${f.kind} ${f.year} · ${f.status}`, href: filingHref(d, f) } : { ok: false, label: "", href: null };
      } else if (i.linkKind === "FILE") {
        const f = i.linkId ? fileOf.get(i.linkId) : undefined;
        // A file the head may not open is named to them, with no link they would be refused at.
        const opens = f && (d.role !== "HOD" || f.uploadedByUserId === d.userId || f.purpose === "RESEARCH" || f.purpose === "ACTIVITY" || shown?.has(f.id));
        resolved = f ? { ok: true, label: f.title, href: opens ? `/api/files/${f.fileId}` : null } : { ok: false, label: "", href: null };
      } else if (i.linkKind === "METRIC") {
        resolved = i.linkId ? metricOf(i.linkId, i.createdAt) : { ok: false, label: "", href: null };
      } else if (i.linkKind === "WORKSHEET") {
        resolved = report || worksheet ? { ok: true, label: `NBA ${v.year}`, href: nbaHref(d, v.year, v.departmentId, report?.programmeId) } : { ok: false, label: "", href: null };
      } else if (i.linkKind === "LINK") {
        resolved = { ok: Boolean(i.url), label: i.url ?? "", href: i.url };
      } else {
        resolved = { ok: true, label: "", href: null };
      }
    }
    return { id: i.id, kind: i.kind as VisitItemView["kind"], dayKey: i.dayKey, startMinute: i.startMinute, endMinute: i.endMinute, activity: i.activity, venue: i.venue, ownerName: i.ownerName, criterion: i.criterion, title: i.title, linkKind: (i.linkKind as VisitItemView["linkKind"]) ?? null, linkId: i.linkId, url: i.url, note: i.note, resolved };
  };
  const evidenceViews = evidence.map(item).sort((a, b) => a.criterion.localeCompare(b.criterion, "en", { numeric: true }));
  const criteria: readonly string[] = v.framework === "NAAC" ? VISIT_NAAC_CRITERIA : visitNbaCriteria(v);
  return {
    ...summaryOf(d, v, names),
    reportOn: v.reportOn,
    reportHeld: v.reportFileId !== null,
    reportFileId: v.reportFileId && (await opensReport(db, d, v.reportFileId)) ? v.reportFileId : null,
    team: readJson<{ name: string; role: string }[]>(v.teamJson, []).filter((m) => typeof m?.name === "string").map((m) => ({ name: m.name, role: typeof m.role === "string" ? m.role : "" })),
    schedule: v.items.filter((i) => i.kind === "SCHEDULE").map(item),
    evidence: evidenceViews,
    pack: {
      filings: pack.map((f) => ({ id: f.id, kind: f.kind, year: f.year, status: f.status, hash: f.hash, generatedAt: f.generatedAt.toISOString(), href: filingHref(d, f) ?? "" })),
      missing,
      figure,
      coverage: criteria.map((c) => ({ criterion: c, lines: evidenceViews.filter((e) => criterionOf(e.criterion) === c).length, missing: evidenceViews.filter((e) => criterionOf(e.criterion) === c && e.resolved && !e.resolved.ok).length })),
    },
    options: {
      filings: allFilings.map((f) => ({ id: f.id, label: `${f.kind} ${f.year} · ${f.status}` })),
      files: allFiles.map((f) => ({ id: f.id, label: f.title })),
    },
  };
}

/** The evidence index and the schedule as CSV for the team's table (audited). */
export async function visitIndexCsv(ctx: ActiveContext, visitId: string): Promise<{ filename: string; rows: Record<string, unknown>[]; headers: string[] }> {
  const v = await visitDetail(ctx, visitId);
  const d = await deskOf(ctx);
  const zone = await schoolZone(d.schoolId);
  const rows: Record<string, unknown>[] = [
    ...v.schedule.map((s) => ({ section: "schedule", day: s.dayKey ?? "", time: s.startMinute !== null && s.endMinute !== null ? `${hhmm(s.startMinute)}-${hhmm(s.endMinute)}` : "", criterion: "", title: s.activity, where_or_link: s.venue, who_or_state: s.ownerName })),
    ...v.evidence.map((e) => ({ section: "evidence", day: "", time: "", criterion: e.criterion, title: e.title, where_or_link: e.resolved?.href ?? e.url ?? "", who_or_state: e.resolved ? (e.resolved.ok ? e.resolved.label || "ok" : "MISSING") : "" })),
    ...v.pack.filings.map((f) => ({ section: "sar_pack", day: dateKeyInZone(new Date(f.generatedAt), zone), time: "", criterion: "", title: `${f.kind} ${f.year}`, where_or_link: f.href, who_or_state: `${f.status} sha256:${f.hash.slice(0, 12)}` })),
  ];
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "iqac.visit.export", targetType: "PeerTeamVisit", targetId: v.id, meta: { rows: rows.length } });
  return { filename: `visit-${v.framework.toLowerCase()}-${v.fromDate}.csv`, rows, headers: ["section", "day", "time", "criterion", "title", "where_or_link", "who_or_state"] };
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
