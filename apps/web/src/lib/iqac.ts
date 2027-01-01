import "server-only";
import type { Prisma } from "@prisma/client";
import { spreadHeldPan, writePan } from "./pan";
import { collegeZone, isFullTime, leftOutOf as teachersTakenOff, leftOutReason, staffOf } from "./on-the-rolls";
import { carryJoiningDay, dayKeyOf, joiningDay, recordsDifferLines, recordsThatDiffer } from "./joining-day";
import { lockTeacher, readFromRows } from "./teacher-history-record";
import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import {
  applicableFilings,
  NAAC_FRAMEWORKS,
  REGULATOR_CALENDAR,
  REGULATOR_DEADLINES,
  deadlineApplies,
  deadlineWindows,
  windowFiled,
  withNotices,
  LATER_SURVEY_KINDS,
  SURVEY_QUESTIONS,
  ACTIVITY_MARKS,
  AWARENESS_SUBJECTS,
  IQAC_ENTERED_INPUTS,
  IQAC_OPTION_LISTS,
  GRIEVANCE_LIMIT_WORKING_DAYS,
  grievanceAboutSchema,
  frameworkForKind,
  NAAC_FORMULA_IDS,
  NAAC_SCALES,
  SCHOLARSHIP_SCHEMES,
  NEWER_LIST,
  OLDER_LIST,
  academicYearOf,
  type ActivityMark,
  type NaacFramework,
  type NaacListCode,
  type NaacMetric,
  type IqacMetricView,
  type IqacPredictor,
  type IqacCycle,
  type IqacOptionList,
  type IqacOverview,
  type RegulatorNoticeDates,
  type SelectionMode,
  type StreamCode,
  type DeskSurveyKind,
  type LaterSurveyKind,
  type SurveyKind,
  type CommitteeKind,
  type CommitteeMemberChange,
  type CommitteeMemberPick,
  type Voice,
  COMMITTEE_STAFF_ROLES,
  isReviewedKind,
  QUALITY_REVIEW_KIND,
} from "@edulink/contracts";
import type { z } from "zod";
import type {
  activityChangeSchema,
  activitySaveSchema,
  committeeChangeSchema,
  committeeMeetingChangeSchema,
  committeeMeetingSaveSchema,
  committeeSaveSchema,
  committeesSchema,
  facultyRecordSaveSchema,
  grievanceActionSchema,
  grievanceAddSchema,
  grievanceDeskSchema,
  grievanceFileSchema,
  ombudspersonSaveSchema,
  researchItemCheckSchema,
  researchItemSaveSchema,
  researchItemUpdateSchema,
  surveySaveSchema,
  iqacScoreSchema,
  iqacYearlyAnswerSchema,
  iqacInputsSaveSchema,
  iqacCycleCreateSchema,
  iqacCycleDatesSchema,
  iqacCycleReopenSchema,
  actionTakenSaveSchema,
} from "@edulink/contracts";
import { db } from "./db";
import { forSchool } from "./tenant-context";
import { AccessError } from "./tenancy";
import { RuleRefusal } from "./rule-refusal";
import { assertCollege, assertModuleOn, isModuleOn } from "./modules";
import { audit } from "./audit";
import { pagingOf, pageWith, rowsOf } from "./list-page";
import { notify } from "./notify";
import { addDaysToKey, dateKeyInZone, isoToDisplayDate, parseTeachingDays, todayKey, zonedStartOfDay } from "./dates";
import { appealMyComplaint, casesOfOldComplaints, COMPLAINT_ROLES, fileComplaint, isComplaintKind } from "./cases/party";
import { deskComplaints, openComplaints, ownTimes } from "./cases/totals";
import { deleteStoredFile } from "./storage";
import { closedDayKeys, listHolidays } from "./holidays";
import { readJsonArray } from "./json";
import { getLocale, getT } from "./i18n/server";
import { labelSaid } from "./said";
import type { Translate, TranslationKey } from "./i18n/dictionary";
import { sealingAvailable } from "./secret-box";
import { readFeesSecretKey } from "./env";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";
import { collegesWithAicteProgramme, streamsOf } from "./streams";
import { councilWindows, enteredNotices } from "./regulator-calendar";
import { applicationFor, yearlyApplications } from "./approval-reminders";
import {
  FORMULAS,
  COUNTED_ANSWERS,
  NOT_LAST_YEAR,
  SURVEY_MIN_RESPONSES,
  addWorkingDays,
  type WorkingCalendar,
  aggregate,
  bandText,
  cgpaOf,
  cheapest,
  countedIn,
  evaluate,
  gradeOf,
  leftOutBySheet,
  nextBand,
  overallMean,
  round2,
  scaleOf,
  shareBeforeCut,
  shownAsNone,
  totalWeight,
  weightedScore,
  type Facts,
} from "./iqac-rules";
import { yearsToType } from "./iqac-facts/campus";
import { GREEN_KINDS } from "./iqac-facts/entered";
import { figuresTooLarge, spentTooLarge } from "./iqac-facts/parts";
import { ranIn } from "./programme-facts";
import { seatYears } from "./iqac-facts/seats";
import { academicYears, documentsBehind, gatherFacts, MAX_WINDOW_YEARS, naacFacts, rankingBasis, rankingOf, readEntered, type Entered, type EvidenceRow, type FactReason, type FactSource } from "./iqac-facts";
import { agreementInForce, coursesByName, longEnough, ofUnit, takeOffRegister } from "./iqac-facts/activities";
import { lockYears, yearlyReportsOn } from "./closed-records";
import { assertLastDay, closingOf, correct, detailAfter, detailToStore, headCount, menAndWomen, namedOn, readDetail, RECORD_AND_HOUR, versionOf, whileOpen, type Recorded } from "./activity-record";
import { academicYearAt } from "./iqac-facts/context";
import { gainAhead, nirfScore } from "./accreditation-insights";
import { ownManualOf, ownManualSentence } from "./naac-own-manual";
import { committeeSeatsOf, confirm, correctMember, iccWarnings, isCaseCommittee, leave, listedMembers, mayGo, minutesOf, orderDayOpen, pastMembers, pick, saveNames, seatIsConfirmed, sittingMembers, staffToPick, takeOff, takeOverOldList, type CaseCommittee } from "./committee-members";
import { collegeFacts, kindsAsked, meetingWarnings, ruleOf, seatWarnings } from "./committee-rules";
import { assertCallable, meetingDaysOpen, meetingGround, meetingVersion, meetingView, recordAfter, recordOf, recordText, seatsOf, meetingsShown, sitOn, tellOfMeeting, toldOf, whyNobodyTold, type MeetingRow } from "./committee-meetings";
import { MEMBER_CONFIRM_OPEN } from "./committee-confirm";
import { takeOwnUpload } from "./fresh-file";
import { ABOUT, againstOf, benchesOf, peopleAsked, satNames } from "./grievance-bench";
import { sentKind } from "./grievance-kinds";
import { accountsOf, addToComplaint, appealComplaint, COMMITTEE_PAGE, commentsOf, HEAD, officeOf, sayWhomAbout, ombudspersonOf, statusSent, stepPaper, STEPS_READ, stepsOf, takeBackMyStep, tellOfNewMember, withdrawComplaint, workComplaint, writeOmbudsperson } from "./grievance-steps";
import { freshersHere } from "./fresher-mentors";
import { keepsPortal, portalEntry } from "./committee-portal";
import { assertNotHeld, checkRetraction, checkTeachers, citationTotals, cleanDetail, detailOf, entryWithDoi, isBookOrPaper, kindSent, lockRegister, onEntry, patentYears, publicationsByTeacher, researcherIdsOf, teachersOn, type ResearchTx } from "./research-items";
import { CONFIDENTIAL_COMMITTEES, confidentialMinutes, NOT_EVIDENCE } from "./iqac-confidential";

/**
 * THE IQAC DESK (module IQAC, role IQAC; the owner's plan of 4 October 2026).
 *
 * WHO. The IQAC coordinator keeps the accreditation file: opens a NAAC
 * cycle, recomputes the predictor, scores the qualitative metrics with
 * evidence, runs the surveys, and generates the filings (lib/iqac-filings.ts).
 * The office (ADMIN) keeps the committees and their minutes, the faculty
 * records and the grievance line, and may do what the coordinator does; the
 * principal reads everything and signs off the NAAC documents. A faculty
 * member keeps their own research items; the HOD reads the department's and
 * records its activities. A student gives course feedback, answers the SSS
 * and the exit survey, and files grievances; an alumnus answers the alumni
 * survey; faculty answer the teachers' survey.
 *
 * NEVER A PROMISE. Every page that shows a score says that the platform does
 * not score for NAAC; the quantitative readings are against NAAC's benchmark
 * sheet or, on the older lists, the platform's own benchmarks
 * (lib/iqac-rules.ts), and the qualitative ones are the coordinator's
 * provisional judgement.
 *
 * ONE WRITER of the stored CGPA: `writeCycleCgpa`, called by the
 * recomputation and by a qualitative score; data:audit recomputes it from
 * the MetricScore rows.
 */

type Tx = typeof db;
export const DESK_READ: readonly Role[] = ["IQAC", "ADMIN", "PRINCIPAL"];
export const DESK_WRITE: readonly Role[] = ["IQAC", "ADMIN"];
export const TEACHERS: readonly Role[] = ["FACULTY", "HOD"];

export type Desk = { schoolId: string; userId: string; role: Role; membershipId: string };

/** The session at a college with IQAC on, in one of `roles`; refused before anything is read. */
export async function iqacActor(ctx: ActiveContext, roles: readonly Role[]): Promise<Desk> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "IQAC");
  return { schoolId: ctx.schoolId, userId: ctx.user.id, role: ctx.role, membershipId: ctx.membershipId };
}

async function zoneOf(schoolId: string): Promise<string> {
  return (await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
}

/* -------------------------------------------------------------------------- */
/* Evidence files                                                              */
/* -------------------------------------------------------------------------- */

/**
 * A file the caller uploaded (POST /api/v1/uploads gave them a ticket), now
 * the college's: the ticket is spent and an IqacFile row says who may read it
 * (lib/files.ts). A file already registered at this college is accepted as it
 * stands — citing the same minutes twice is not a second upload.
 */
export async function spendFile(desk: Desk, fileId: string | null | undefined, purpose: string, title: string): Promise<string | null> {
  if (!fileId) return null;
  const known = await db.iqacFile.findFirst({ where: { fileId, schoolId: desk.schoolId }, select: { fileId: true } });
  if (known) return known.fileId;
  const spent = await db.uploadTicket.updateMany({ where: { fileId, userId: desk.userId, consumedAt: null }, data: { consumedAt: new Date() } });
  if (spent.count === 0) throw new RuleRefusal("iqac.refuseFile", 422, undefined, "fileId");
  await db.iqacFile.create({ data: { schoolId: desk.schoolId, fileId, title: title.slice(0, 200), purpose, uploadedByUserId: desk.userId, uploadedByMembershipId: desk.membershipId } });
  return fileId;
}

/** A file already stored by the web form (storeAttachments), registered the same way. */
export async function registerStoredFile(ctx: ActiveContext, fileId: string, purpose: string, title: string): Promise<void> {
  if (!ctx.schoolId || !ctx.membershipId) throw new AccessError("access.wrongRoleForThisAction");
  await db.iqacFile.create({ data: { schoolId: ctx.schoolId, fileId, title: title.slice(0, 200), purpose, uploadedByUserId: ctx.user.id, uploadedByMembershipId: ctx.membershipId } });
}

export async function uploadEvidence(ctx: ActiveContext, input: { fileId: string; title: string }) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  await spendFile(desk, input.fileId, "EVIDENCE", input.title);
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.evidence.upload", targetType: "IqacFile", targetId: input.fileId, meta: { title: input.title } });
  return listEvidence(ctx);
}

const EVIDENCE_PAGE = 200;
export async function listEvidence(ctx: ActiveContext, page = 1) {
  const desk = await iqacActor(ctx, DESK_READ);
  // Nor a letter or a reply of the approvals register (24 Dec 2026).
  // Never a grievance's attachment: its title is the kind (RAGGING, HARASSMENT) and its uploader the
  // student who filed it, which the grievance desk keeps from the IQAC (campaign S-9).
  // Nor the minutes of an ICC or anti-ragging committee's meeting, which are never cited as evidence (TA-304).
  const withheld = await confidentialMinutes(desk.schoolId);
  const where = { schoolId: desk.schoolId, purpose: { notIn: NOT_EVIDENCE }, ...(withheld.size ? { fileId: { notIn: [...withheld] } } : {}) };
  const before = (page - 1) * EVIDENCE_PAGE;
  const all = await db.iqacFile.count({ where });
  const rows = await db.iqacFile.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: before, take: EVIDENCE_PAGE, select: { fileId: true, title: true, createdAt: true, uploadedByUserId: true } });
  const users = await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.uploadedByUserId))] } }, select: { id: true, name: true } });
  const name = new Map(users.map((u) => [u.id, u.name]));
  return { items: rows.map((r) => ({ fileId: r.fileId, title: r.title, uploadedAt: r.createdAt.toISOString(), by: name.get(r.uploadedByUserId) ?? "" })), notShown: Math.max(0, all - before - rows.length) };
}

/** The stored files behind these ids that a score, a figure or an activity may name: never one that is no evidence. */
async function filesNamed(schoolId: string, fileIds: string[]): Promise<{ fileId: string; title: string }[]> {
  if (!fileIds.length) return [];
  return db.iqacFile.findMany({ where: { schoolId, fileId: { in: fileIds }, purpose: { notIn: NOT_EVIDENCE } }, select: { fileId: true, title: true } });
}

/** The files a score or the entered figures may cite: never the minutes of an ICC or anti-ragging committee (TA-304), so naming one is refused as an unknown file is. */
async function filesCitable(schoolId: string, fileIds: string[]): Promise<{ fileId: string; title: string }[]> {
  const withheld = await confidentialMinutes(schoolId, fileIds);
  return (await filesNamed(schoolId, fileIds)).filter((f) => !withheld.has(f.fileId));
}

/* -------------------------------------------------------------------------- */
/* Cycles and the predictor                                                    */
/* -------------------------------------------------------------------------- */

type CycleRow = { id: string; schoolId: string; framework: string; institutionType: string; windowFrom: string; windowTo: string; status: string; cgpa: number | null; cgpaComputedAt: Date | null; enteredJson: string };
const CYCLE_SELECT = { id: true, schoolId: true, framework: true, institutionType: true, windowFrom: true, windowTo: true, status: true, cgpa: true, cgpaComputedAt: true, enteredJson: true } as const;

export function frameworkOf(code: string): NaacFramework {
  return NAAC_FRAMEWORKS[(code in NAAC_FRAMEWORKS ? code : "AFFILIATED_UG") as NaacListCode];
}

type ScoreRow = { metricCode: string; kind: string; value: number | null; score: number | null; provisional: boolean; evidenceJson: string; note: string; computedAt: Date; runId: string; scoredByUserId: string | null };

/**
 * The rows of one edition's list. A number means another question on another list (2.2.1 was the learners' levels and
 * is now the student-teacher ratio), and a cycle that was moved keeps the rows of both: those of 2023 begin their run's
 * name with the edition. What is written for the yearly report alone begins with YEARLY_RUN and is a row of no list, so
 * that no score, count or trend reads it.
 */
const YEARLY_RUN = "aqar:";
const NEWER_ROWS = { runId: { startsWith: "2023:" } };
export const rowsOn = (fw: Pick<NaacFramework, "edition">) => (fw.edition ? { runId: { startsWith: `${fw.edition}:` } } : { NOT: { OR: [NEWER_ROWS, { runId: { startsWith: YEARLY_RUN } }] } });
export const runOn = (fw: Pick<NaacFramework, "edition">, run: string) => (fw.edition ? `${fw.edition}:${run}` : run);

/** The latest row of every metric of a cycle on this list (optionally as it stood at `asOf`). */
async function latestScores(cycleId: string, fw: NaacFramework, asOf?: Date): Promise<Map<string, ScoreRow>> {
  const rows = await db.metricScore.findMany({ where: { cycleId, ...rowsOn(fw), ...(asOf ? { computedAt: { lte: asOf } } : {}) }, orderBy: { computedAt: "asc" }, select: { metricCode: true, kind: true, value: true, score: true, provisional: true, evidenceJson: true, note: true, computedAt: true, runId: true, scoredByUserId: true } });
  const out = new Map<string, ScoreRow>();
  for (const r of rows) out.set(r.metricCode, r);
  return out;
}

/** The list without the metrics that can have no score, as these rows stand. */
const countedOf = (fw: NaacFramework, latest: Map<string, ScoreRow>) => countedIn(fw, new Set([...latest].filter(([, r]) => leftOutBySheet(r as { kind: NaacMetric["kind"] }, r.value, r.score)).map(([code]) => code)));
const cgpaOn = (fw: NaacFramework, latest: Map<string, ScoreRow>) => cgpaOf(countedOf(fw, latest), new Map([...latest].map(([k, v]) => [k, v.score])));

/** THE ONE WRITER of AccreditationCycle.cgpa: the CGPA of the latest score of every metric; none at a college NAAC grades by a manual of its own. */
export async function writeCycleCgpa(cycleId: string, client: Tx = db): Promise<number | null> {
  const cycle = await client.accreditationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { framework: true, schoolId: true } });
  const fw = frameworkOf(cycle.framework);
  const cgpa = (await ownManualOf(cycle.schoolId)) ? null : cgpaOn(fw, await latestScores(cycleId, fw));
  await client.accreditationCycle.update({ where: { id: cycleId }, data: { cgpa, cgpaComputedAt: new Date() } });
  return cgpa;
}

/** The CGPA the cycle's MetricScore rows give, for data:audit and the trend. */
export async function cgpaFromRows(cycleId: string, framework: string, asOf?: Date): Promise<number> {
  const fw = frameworkOf(framework);
  return cgpaOn(fw, await latestScores(cycleId, fw, asOf));
}

/** The years of the window that had begun when the figures were last counted: "3 of 5 years counted". */
function yearsCounted(c: Pick<CycleRow, "windowFrom" | "windowTo" | "cgpaComputedAt">): { counted: number; of: number } {
  const years = academicYears(c.windowFrom, c.windowTo).slice(0, MAX_WINDOW_YEARS);
  const latest = academicYearAt(c.cgpaComputedAt ?? new Date());
  return { counted: years.filter((y) => y <= latest).length, of: years.length };
}

/** A cycle as every page reads it. `ownManual`: the sentence of a college NAAC grades by a manual of its own, whose score and grade are then never shown, also where one was stored before. */
export function cycleView(c: CycleRow, scored: number, ownManual: string | null): IqacCycle {
  const fw = frameworkOf(c.framework);
  const cgpa = ownManual ? null : c.cgpa;
  return {
    id: c.id,
    framework: OLDER_LIST[fw.code],
    ...(fw.edition ? { edition: fw.edition, list: fw.code } : {}),
    years: yearsCounted(c),
    ...(ownManual ? { ownManual } : {}),
    institutionType: c.institutionType,
    windowFrom: c.windowFrom,
    windowTo: c.windowTo,
    status: c.status as IqacCycle["status"],
    cgpa,
    grade: cgpa === null ? null : gradeOf(cgpa),
    computedAt: c.cgpaComputedAt?.toISOString() ?? null,
    metricCount: fw.metrics.length,
    scoredCount: ownManual ? 0 : scored,
  };
}

/** How many metrics have a score: on an older list a figure that is missing reads 0 and was always counted here. */
export const scoredOn = (fw: Pick<NaacFramework, "edition">, latest: Map<string, { score: number | null }>) => (fw.edition ? [...latest.values()].filter((r) => r.score !== null).length : latest.size);

async function cycleOf(desk: Desk, cycleId: string): Promise<CycleRow> {
  const c = await db.accreditationCycle.findFirst({ where: { id: cycleId, schoolId: desk.schoolId }, select: CYCLE_SELECT });
  if (!c) throw new AccessError("iqac.refuseNoCycle", "NOT_FOUND");
  return c;
}

/** The cycle in use first ("OPEN" sorts after "CLOSED"), also where an older one was reopened: the pages read the first. */
export async function listCycles(ctx: ActiveContext) {
  const desk = await iqacActor(ctx, DESK_READ);
  const rows = await db.accreditationCycle.findMany({ where: { schoolId: desk.schoolId }, orderBy: [{ status: "desc" }, { createdAt: "desc" }], select: CYCLE_SELECT });
  const own = await ownManualSentence(desk.schoolId);
  const items = await Promise.all(rows.map(async (c) => cycleView(c, scoredOn(frameworkOf(c.framework), await latestScores(c.id, frameworkOf(c.framework))), own)));
  return { items, canEdit: DESK_WRITE.includes(desk.role) };
}

/** A window ends after it starts and covers at most five years. */
function assertWindow(input: { windowFrom: string; windowTo: string }): void {
  if (input.windowTo <= input.windowFrom) throw new RuleRefusal("iqac.refuseWindow", 422, undefined, "windowTo");
  const days = (Date.parse(input.windowTo) - Date.parse(input.windowFrom)) / 86_400_000;
  // A day that does not exist gives NaN, which is never above the cap (TA-071): refused as the cap is.
  if (!Number.isFinite(days) || days > 5 * 366 + 2) throw new RuleRefusal("iqac.refuseWindow", 422, undefined, "windowTo");
}
/** One change at a time to which of a college's cycles is open and to its window. */
export const lockCycles = (tx: Tx, schoolId: string) => tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`iqac-cycle:${schoolId}`}))`;

/** Open a cycle over a window of one to five academic years; one open cycle at a time. With `fromCycleId` it starts with what was written in that earlier cycle. */
export async function openCycle(ctx: ActiveContext, input: z.infer<typeof iqacCycleCreateSchema>) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  assertWindow(input);
  const school = await db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { kind: true } });
  // A new cycle opens on the council's list of 2023; the yearly report keeps the older one (iqac-filings.ts).
  const older = frameworkForKind(school.kind);
  const framework = NEWER_LIST[older] ?? older;
  // ONE OPEN CYCLE, CHECKED WITH THE WRITE (TA-307): the check and the insert under the college's own lock, so two
  // presses at once cannot both find none open and both create one (the scenario cap's pattern, iqac-insights.ts).
  const cycle = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await lockCycles(tx, desk.schoolId);
    const open = await tx.accreditationCycle.findFirst({ where: { schoolId: desk.schoolId, status: "OPEN" }, select: { id: true } });
    if (open) throw new RuleRefusal("iqac.refuseOpenCycle", 409);
    const made = await tx.accreditationCycle.create({ data: { schoolId: desk.schoolId, framework, institutionType: school.kind, windowFrom: input.windowFrom, windowTo: input.windowTo, createdByUserId: desk.userId }, select: { id: true } });
    return { ...made, ...(input.fromCycleId ? { carried: await carryAnswers(tx, desk.schoolId, input.fromCycleId, { id: made.id, framework }) } : {}) };
  });
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.cycle.open", targetType: "AccreditationCycle", targetId: cycle.id, meta: { ...input, ...(cycle.carried ? { carried: cycle.carried } : {}) } });
  await recompute(desk, cycle.id);
  return listCycles(ctx);
}

/**
 * What the coordinator wrote in an earlier cycle, into the one being opened: the newest answer of each described metric
 * with its score and evidence, and the typed figures. What was written for the yearly report alone stays: it is that
 * year's. A number means another question on another list, so an answer goes only to the metric that asks the same; the
 * older list's own rows go as they are, for the yearly report.
 */
async function carryAnswers(tx: Tx, schoolId: string, fromId: string, to: { id: string; framework: string }): Promise<string[]> {
  const last = await tx.accreditationCycle.findFirst({ where: { id: fromId, schoolId }, select: { framework: true, enteredJson: true } });
  if (!last) throw new AccessError("iqac.refuseNoCycle", "NOT_FOUND");
  const [was, now] = [frameworkOf(last.framework), frameworkOf(to.framework)];
  const newest = async (where: Prisma.MetricScoreWhereInput) => new Map((await tx.metricScore.findMany({ where: { schoolId, cycleId: fromId, kind: "QL", ...where }, orderBy: { computedAt: "asc" } })).map((r) => [r.metricCode, r]));
  const written = await newest(rowsOn(was));
  const asked = (m: NaacMetric) => (was.code === now.code ? m.code : NEWER_LIST[was.code] === now.code ? m.was : was.metrics.find((x) => x.kind === "QL" && x.text === m.text)?.code);
  const at = new Date();
  const carried = now.metrics.filter((m) => m.kind === "QL").flatMap((m) => {
    const row = written.get(asked(m) ?? "");
    return row ? [{ ...row, metricCode: m.code, runId: runOn(now, `ql_${at.getTime().toString(36)}`), computedAt: at }] : [];
  });
  const older = now.edition && OLDER_LIST[was.code] === OLDER_LIST[now.code] ? [...(await newest(rowsOn(frameworkOf(OLDER_LIST[was.code])))).values()] : [];
  const rows = [...carried, ...older];
  if (rows.length) await tx.metricScore.createMany({ data: rows.map((r) => ({ ...r, id: undefined, cycleId: to.id })) });
  await tx.accreditationCycle.update({ where: { id: to.id }, data: { enteredJson: last.enteredJson } });
  return carried.map((r) => r.metricCode);
}

/** New dates for an open cycle; the figures are counted again over them. Refused once a self-study report is with the principal, signed off or filed: it prints them; and while a yearly report made on the cycle holds them. The IIQA counts five years of its own and prints none of them. */
export async function changeCycleDates(ctx: ActiveContext, cycleId: string, input: z.infer<typeof iqacCycleDatesSchema>) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  assertWindow(input);
  await cycleOf(desk, cycleId);
  const { windowFrom, windowTo } = input;
  const changed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await lockCycles(tx, desk.schoolId);
    const cycle = await tx.accreditationCycle.findFirstOrThrow({ where: { id: cycleId, schoolId: desk.schoolId }, select: { status: true, windowFrom: true, windowTo: true } });
    if (cycle.status !== "OPEN") throw new RuleRefusal("iqac.refuseClosedCycle", 409);
    if (cycle.windowFrom === windowFrom && cycle.windowTo === windowTo) return false;
    if (await tx.collegeFiling.count({ where: { schoolId: desk.schoolId, cycleId, kind: "SSR", status: { in: ["AWAITING_SIGNOFF", "SIGNED_OFF", "FILED"] } } })) throw new RuleRefusal("iqac.refuseDatesHeld", 409);
    // A yearly report takes its written answers from the cycle that holds its year: while the principal has it no date moves,
    // and one that is signed or filed keeps its year in the cycle, or out of it, as it was made.
    await lockYears(tx, desk.schoolId, [cycle, { windowFrom, windowTo }].flatMap((c) => academicYears(c.windowFrom, c.windowTo)));
    const holdsYear = (c: { windowFrom: string; windowTo: string }, y: { from: string; to: string }) => c.windowFrom <= y.from && c.windowTo >= y.to;
    const yearly = (await yearlyReportsOn(desk.schoolId, cycleId, tx)).find((r) => r.standing === "PRINCIPAL" || holdsYear(cycle, r) !== holdsYear({ windowFrom, windowTo }, r));
    if (yearly) throw new RuleRefusal(yearly.standing === "PRINCIPAL" ? "iqac.refuseDatesSent" : "iqac.refuseDatesYear", 409, { year: yearly.year });
    // Closed meanwhile, it stays as it was closed.
    if ((await tx.accreditationCycle.updateMany({ where: { id: cycleId, status: "OPEN" }, data: { windowFrom, windowTo } })).count === 0) throw new RuleRefusal("iqac.refuseClosedCycle", 409);
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.cycle.dates", targetType: "AccreditationCycle", targetId: cycleId, meta: { from: [cycle.windowFrom, cycle.windowTo], to: [windowFrom, windowTo] } }, tx);
    return true;
  });
  if (changed) await recompute(desk, cycleId);
  return listCycles(ctx);
}

/** A closed cycle open again, with everything in it: by whoever may close one, never beside another open one. The reason is for the log. */
export async function reopenCycle(ctx: ActiveContext, cycleId: string, input: z.infer<typeof iqacCycleReopenSchema>) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  await cycleOf(desk, cycleId);
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await lockCycles(tx, desk.schoolId);
    const open = await tx.accreditationCycle.findFirst({ where: { schoolId: desk.schoolId, status: "OPEN" }, select: { id: true } });
    if (open?.id === cycleId) return;
    if (open) throw new RuleRefusal("iqac.refuseReopen", 409);
    await tx.accreditationCycle.update({ where: { id: cycleId }, data: { status: "OPEN" } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.cycle.reopen", targetType: "AccreditationCycle", targetId: cycleId, meta: { reason: input.reason } }, tx);
  });
  return listCycles(ctx);
}

/**
 * Recompute every quantitative metric of a cycle from the rows: one MetricScore
 * per metric under one run id, then the CGPA. Run by the desk's button, by
 * opening a cycle, and after the entered figures change.
 */
async function recompute(desk: Desk, cycleId: string, now = new Date()): Promise<void> {
  const cycle = await cycleOf(desk, cycleId);
  if (cycle.status === "CLOSED") throw new RuleRefusal("iqac.refuseClosedCycle", 409);
  const fw = frameworkOf(cycle.framework);
  const entered = readEntered(cycle.enteredJson);
  const gathered = naacFacts(fw.code, await gatherFacts(desk.schoolId, cycle.windowFrom, cycle.windowTo, entered, now));
  const years = academicYears(cycle.windowFrom, cycle.windowTo).slice(0, MAX_WINDOW_YEARS);
  const runId = runOn(fw, `run_${now.getTime().toString(36)}_${randomBytes(4).toString("hex")}`);
  // A college NAAC grades by a manual of its own keeps the figures and is given no score on them.
  const own = await ownManualOf(desk.schoolId);
  const data = fw.metrics
    .filter((m) => m.kind === "QN" && m.formula)
    .map((m) => {
      const spec = FORMULAS[m.formula!];
      const ev = evaluate(m.formula!, gathered.facts, fw.code);
      const inputs = [...spec.inputs, ...(spec.extra ?? []).filter((k) => gathered.facts[k] !== undefined)].map((k) => ({ key: k, value: gathered.facts[k] ?? null, source: gathered.source[k] ?? "MISSING", reason: gathered.reasons[k] ?? null }));
      const rows = uniqueEvidence(spec.inputs.flatMap((k) => gathered.evidence[k] ?? [])).slice(0, 50);
      return { schoolId: desk.schoolId, cycleId, metricCode: m.code, kind: "QN", runId, value: ev.value, score: own ? null : ev.score, provisional: true, evidenceJson: JSON.stringify({ rows, files: documentsBehind(entered, gathered.source, spec.inputs, years), inputs }), computedAt: now };
    });
  await db.metricScore.createMany({ data });
  const cgpa = await writeCycleCgpa(cycleId);
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.cycle.compute", targetType: "AccreditationCycle", targetId: cycleId, meta: { metrics: data.length, cgpa } });
}

export async function recomputeCycle(ctx: ActiveContext, cycleId: string) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  await recompute(desk, cycleId);
  return predictorFor(ctx, cycleId);
}

/**
 * An open cycle moved from the older list to the council's list of 2023. A cycle keeps the list it was opened on until
 * the coordinator does this, once and one way; the rows of the older list stay, for the yearly report. What was written
 * for a question the new list asks in the same words goes with it, with its score; a question that was joined with
 * another or is new waits for the coordinator.
 */
export async function moveCycle(ctx: ActiveContext, cycleId: string) {
  const desk = await iqacActor(ctx, ["IQAC"]);
  const cycle = await cycleOf(desk, cycleId);
  if (cycle.status !== "OPEN") throw new RuleRefusal("iqac.refuseClosedCycle", 409);
  const from = frameworkOf(cycle.framework);
  const next = NEWER_LIST[from.code];
  if (!next) throw new RuleRefusal("iqac.refuseMoved", 409);
  const to = frameworkOf(next);
  const written = await latestScores(cycleId, from);
  // The text as last corrected, also where that was written for the yearly report alone: the row carried is the newest and would print in its place.
  const answers = await writtenAnswers(cycle, "AQAR");
  const runId = runOn(to, `ql_${Date.now().toString(36)}`);
  const carried = to.metrics.flatMap((m) => {
    const row = m.was ? written.get(m.was) : undefined;
    const said = (m.was && answers.get(m.was)?.[0]) || row;
    return row && said ? [{ schoolId: desk.schoolId, cycleId, metricCode: m.code, kind: "QL", runId, value: row.value, score: row.score, provisional: true, evidenceJson: said.evidenceJson, note: said.note, scoredByUserId: row.scoredByUserId }] : [];
  });
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // Two presses at once: the second finds the list already changed and carries nothing twice.
    const moved = await tx.accreditationCycle.updateMany({ where: { id: cycleId, status: "OPEN", framework: cycle.framework }, data: { framework: to.code } });
    if (moved.count === 0) throw new RuleRefusal("iqac.refuseMoved", 409);
    if (carried.length) await tx.metricScore.createMany({ data: carried });
  });
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.cycle.move", targetType: "AccreditationCycle", targetId: cycleId, meta: { from: from.code, to: to.code, carried: carried.map((r) => r.metricCode) } });
  await recompute(desk, cycleId);
  return predictorFor(ctx, cycleId);
}

/** For the fixture script and the tests: recompute as the school's own IQAC run, with no session. */
export async function recomputeAsSystem(schoolId: string, cycleId: string, actorUserId: string, now = new Date()): Promise<number> {
  await recompute({ schoolId, userId: actorUserId, role: "IQAC", membershipId: "" }, cycleId, now);
  return (await db.accreditationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { cgpa: true } })).cgpa ?? 0;
}

/** Score a qualitative metric 0–4. Evidence is required: at least one registered file or one register row of this college. */
export async function scoreQualitative(ctx: ActiveContext, cycleId: string, code: string, input: z.infer<typeof iqacScoreSchema>) {
  const desk = await iqacActor(ctx, ["IQAC"]);
  return scoreQualitativeAs(desk, cycleId, code, input).then(() => predictorFor(ctx, cycleId));
}

export async function scoreQualitativeAs(desk: Desk, cycleId: string, code: string, input: z.infer<typeof iqacScoreSchema>): Promise<void> {
  const cycle = await cycleOf(desk, cycleId);
  if (cycle.status !== "OPEN") throw new RuleRefusal("iqac.refuseClosedCycle", 409);
  // Where no score is shown none is taken.
  if (await ownManualOf(desk.schoolId)) throw new RuleRefusal("iqac.refuseOwnManual", 409);
  const fw = frameworkOf(cycle.framework);
  const metric = fw.metrics.find((m) => m.code === code);
  if (!metric) throw new AccessError("iqac.refuseNoMetric", "NOT_FOUND");
  if (metric.kind !== "QL") throw new RuleRefusal("iqac.refuseNotQualitative", 422);
  const { files, rows } = await evidenceGiven(desk, input);
  if (files.length + rows.length === 0) throw new RuleRefusal("iqac.refuseNoEvidence", 422, undefined, "fileIds");
  await db.metricScore.create({ data: { schoolId: desk.schoolId, cycleId, metricCode: code, kind: "QL", runId: runOn(fw, `ql_${Date.now().toString(36)}`), value: input.score, score: input.score, provisional: true, evidenceJson: JSON.stringify({ rows, files, inputs: [] }), note: input.note, scoredByUserId: desk.userId } });
  const cgpa = await writeCycleCgpa(cycleId);
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.metric.score", targetType: "AccreditationCycle", targetId: cycleId, meta: { metric: code, score: input.score, files: files.length, rows: rows.length, cgpa } });
}

/** The files and the register rows a described metric's answer cites, each checked to be this college's own. */
async function evidenceGiven(desk: Desk, input: Pick<z.infer<typeof iqacScoreSchema>, "fileIds" | "evidence">): Promise<{ files: string[]; rows: EvidenceRow[] }> {
  const files = await filesCitable(desk.schoolId, input.fileIds);
  if (files.length !== new Set(input.fileIds).size) throw new RuleRefusal("iqac.refuseFile", 422, undefined, "fileIds");
  const rows: EvidenceRow[] = [];
  for (const e of input.evidence) {
    const label = await evidenceLabel(desk.schoolId, e.type, e.id);
    if (!label) throw new RuleRefusal("iqac.refuseEvidenceRow", 422, undefined, "evidence");
    rows.push({ type: e.type, id: e.id, label });
  }
  return { files: files.map((f) => f.fileId), rows };
}

/* The yearly report's described questions ------------------------------------- */

export type Written = { metricCode: string; note: string; evidenceJson: string; computedAt: Date };
/** The older list's questions this described metric answers. */
const olderQuestions = (m: NaacMetric): readonly string[] => m.yearly ?? (m.was ? [m.was] : []);

/**
 * What the coordinator wrote for each described metric of a paper's list: the self-study's is the cycle's own. The
 * yearly report asks the older questions, so on a cycle of 2023 it takes the write-up of every new metric that answers
 * one, where all of them are written and none was written for the older question since.
 */
export async function writtenAnswers(cycle: Pick<CycleRow, "id" | "framework">, paper: "SSR" | "AQAR"): Promise<Map<string, Written[]>> {
  const list = frameworkOf(cycle.framework);
  const latestOn = async (where: Prisma.MetricScoreWhereInput) => new Map((await db.metricScore.findMany({ where: { cycleId: cycle.id, kind: "QL", ...where }, orderBy: { computedAt: "asc" }, select: { metricCode: true, note: true, evidenceJson: true, computedAt: true } })).map((q): [string, Written] => [q.metricCode, q]));
  const fw = paper === "AQAR" ? frameworkOf(OLDER_LIST[list.code]) : list;
  // The older list's rows with those written for the yearly report alone.
  const own = await latestOn(paper === "AQAR" ? { NOT: NEWER_ROWS } : rowsOn(list));
  const out = new Map([...own].map(([code, q]) => [code, [q]]));
  if (list.code === fw.code) return out;
  const rows = await latestOn(rowsOn(list));
  for (const m of fw.metrics.filter((x) => x.kind === "QL")) {
    const asked = list.metrics.filter((x) => olderQuestions(x).includes(m.code)).map((x) => rows.get(x.code));
    const written = asked.filter((q): q is Written => q !== undefined);
    const before = own.get(m.code);
    if (!written.length || (before && (written.length < asked.length || written.every((q) => q.computedAt < before.computedAt)))) continue;
    out.set(m.code, written);
  }
  return out;
}

/** The described questions written for the yearly report alone: all of them at a college NAAC grades by a manual of its own, elsewhere those the cycle's list has no place for. */
function yearlyQuestions(cycle: Pick<CycleRow, "framework">, own: boolean): NaacMetric[] {
  const list = frameworkOf(cycle.framework);
  const older = frameworkOf(OLDER_LIST[list.code]);
  if (!own && list.code === older.code) return [];
  const answered = new Set(own ? [] : list.metrics.flatMap(olderQuestions));
  return older.metrics.filter((m) => m.kind === "QL" && !answered.has(m.code));
}

/** Those questions as the page shows them, each with what the report would print today and what it cites. */
async function yearlyView(cycle: CycleRow, own: boolean): Promise<Pick<IqacPredictor, "yearly">> {
  const questions = yearlyQuestions(cycle, own);
  if (!questions.length) return {};
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const written = await writtenAnswers(cycle, "AQAR");
  const cited = new Map(questions.map((m) => [m.code, citedBy(written.get(m.code) ?? [])]));
  const named = [...new Set([...cited.values()].flatMap((e) => e.files))];
  const titles = new Map((await filesNamed(cycle.schoolId, named)).map((f) => [f.fileId, f.title]));
  // As with a score's evidence: no link to a file that is, or has become, the minutes of an ICC or anti-ragging committee (TA-304).
  const shut = await confidentialMinutes(cycle.schoolId, named);
  return {
    yearly: questions.map((m) => {
      const { rows, files } = cited.get(m.code)!;
      return { code: m.code, text: m.text, note: (written.get(m.code) ?? []).map((q) => q.note).filter(Boolean).join(" "), evidence: rows.map((r) => ({ ...r, label: evidenceWords(t, r, locale) })), files: files.filter((f) => !shut.has(f)).map((f) => ({ fileId: f, title: titles.get(f) ?? f })) };
    }),
  };
}

function citedBy(written: readonly Written[]): { rows: EvidenceRow[]; files: string[] } {
  const all = written.map((q) => readEvidence(q.evidenceJson));
  return { rows: uniqueEvidence(all.flatMap((e) => e.rows)), files: [...new Set(all.flatMap((e) => e.files))] };
}

/** Write one of those questions: the answer and its evidence, and no score. */
export async function writeYearlyAnswer(ctx: ActiveContext, cycleId: string, code: string, input: z.infer<typeof iqacYearlyAnswerSchema>): Promise<IqacPredictor> {
  const desk = await iqacActor(ctx, ["IQAC"]);
  const cycle = await cycleOf(desk, cycleId);
  if (cycle.status !== "OPEN") throw new RuleRefusal("iqac.refuseClosedCycle", 409);
  if (!yearlyQuestions(cycle, Boolean(await ownManualOf(desk.schoolId))).some((m) => m.code === code)) throw new AccessError("iqac.refuseNoYearlyQuestion", "NOT_FOUND");
  const given = await evidenceGiven(desk, input);
  // A corrected answer keeps what it cited, unless something else is cited now.
  const { files, rows } = given.files.length + given.rows.length ? given : citedBy((await writtenAnswers(cycle, "AQAR")).get(code) ?? []);
  if (files.length + rows.length === 0) throw new RuleRefusal("iqac.refuseYearlyEvidence", 422, undefined, "fileIds");
  await db.metricScore.create({ data: { schoolId: desk.schoolId, cycleId, metricCode: code, kind: "QL", runId: `${YEARLY_RUN}ql_${Date.now().toString(36)}`, evidenceJson: JSON.stringify({ rows, files, inputs: [] }), note: input.note, scoredByUserId: desk.userId } });
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.yearly.write", targetType: "AccreditationCycle", targetId: cycleId, meta: { metric: code, files: files.length, rows: rows.length } });
  return predictorFor(ctx, cycleId);
}

async function evidenceLabel(schoolId: string, type: string, id: string): Promise<string | null> {
  switch (type) {
    case "ResearchItem":
      return (await db.researchItem.findFirst({ where: { id, schoolId }, select: { title: true } }))?.title ?? null;
    case "Activity": {
      const a = await db.activity.findFirst({ where: { id, schoolId }, select: { title: true, at: true } });
      return a ? `${a.title} (${a.at})` : null;
    }
    case "CommitteeMeeting": {
      const m = await db.committeeMeeting.findFirst({ where: { id, schoolId, state: null }, select: { at: true, committee: { select: { name: true } } } });
      return m ? `${m.committee.name} (${m.at})` : null;
    }
    case "Survey":
      return (await db.survey.findFirst({ where: { id, schoolId }, select: { title: true } }))?.title ?? null;
    case "ActionTakenReport": {
      const a = await db.actionTakenReport.findFirst({ where: { id, schoolId }, select: { survey: { select: { title: true } } } });
      return a?.survey.title ?? null;
    }
    case "Filing": {
      const f = await db.collegeFiling.findFirst({ where: { id, schoolId }, select: { kind: true, year: true } });
      return f ? `${f.kind} ${f.year}` : null;
    }
    default:
      return null;
  }
}

/**
 * The figures the platform does not hold, entered with evidence; the cycle is recomputed. A figure may be typed a year
 * at a time (`byYear`), and what the college says it does is a tick with its document or its link (`options`): both are
 * kept beside the figures of the window, and what a save does not name stays as it was.
 */
export async function saveEnteredInputs(ctx: ActiveContext, cycleId: string, input: z.infer<typeof iqacInputsSaveSchema>) {
  const desk = await iqacActor(ctx, ["IQAC"]);
  const cycle = await cycleOf(desk, cycleId);
  if (cycle.status !== "OPEN") throw new RuleRefusal("iqac.refuseClosedCycle", 409);
  const { values, fileIds, byYear = [], options = [] } = input;
  const files = await filesCitable(desk.schoolId, fileIds);
  if (files.length !== new Set(fileIds).size) throw new RuleRefusal("iqac.refuseFile", 422, undefined, "fileIds");
  if ([...values, ...byYear].some((v) => v.value !== null) && files.length === 0) throw new RuleRefusal("iqac.refuseNoDocument", 422, undefined, "fileIds");
  const shown = [...new Set(options.flatMap((o) => (o.fileId ? [o.fileId] : [])))];
  if (shown.length && (await filesCitable(desk.schoolId, shown)).length !== shown.length) throw new RuleRefusal("iqac.refuseFile", 422, undefined, "fileIds");
  const by = { byUserId: desk.userId, at: new Date().toISOString() };
  const cited = files.map((f) => f.fileId);
  const counted = values.some((v) => v.value !== null) ? await wholesOf(desk.schoolId, cycle) : null;
  const saved = new Set(values.map((v) => v.key));
  // The figures, the years and the ticks are three forms over one column, so the row is read and written under a lock:
  // two saves at once would otherwise leave only the later one's.
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`iqac-entered:${cycleId}`}))`;
    const row = await tx.accreditationCycle.findUniqueOrThrow({ where: { id: cycleId }, select: { enteredJson: true } });
    const entered = readEntered(row.enteredJson);
    for (const v of values) entered[v.key] = { value: v.value, ...by, fileIds: cited };
    for (const v of byYear) entered.byYear = { ...entered.byYear, [v.key]: { ...entered.byYear?.[v.key], [v.year]: { value: v.value, ...by, fileIds: cited } } };
    for (const o of options) entered.options = { ...entered.options, [o.list]: { ...entered.options?.[o.list], [o.code]: { on: o.on, fileId: o.fileId, link: o.link, ...by } } };
    // Only what this save names is held to its whole: a year typed before the rule waits until it is typed again.
    for (const year of new Set(byYear.map((v) => v.year))) {
      const over = spentTooLarge((key) => entered.byYear?.[key]?.[year]?.value ?? null);
      if (over) throw new RuleRefusal(over.why, 422, { total: over.total }, `${over.key}.${year}`);
    }
    const over = counted ? figuresTooLarge((key) => entered[key]?.value ?? null, counted).find((x) => x.of.some((key) => saved.has(key))) : undefined;
    if (over) throw new RuleRefusal(over.why, 422, { total: over.total }, over.key);
    await tx.accreditationCycle.update({ where: { id: cycleId }, data: { enteredJson: JSON.stringify(entered) } });
  });
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.inputs.save", targetType: "AccreditationCycle", targetId: cycleId, meta: { keys: values.map((v) => v.key), files: files.length, ...(byYear.length ? { years: byYear.map((v) => `${v.key} ${v.year}`) } : {}), ...(options.length ? { options: options.map((o) => `${o.list} ${o.code} ${o.on ? "on" : "off"}`) } : {}) } });
  await recompute(desk, cycleId);
  return predictorFor(ctx, cycleId);
}

/** What the records count of the cycle's courses and sanctioned seats: the wholes some typed figures are a part of. */
async function wholesOf(schoolId: string, cycle: Pick<CycleRow, "windowFrom" | "windowTo">): Promise<{ courses: number; seats: number }> {
  const window = academicYears(cycle.windowFrom, cycle.windowTo).slice(0, MAX_WINDOW_YEARS);
  const begun = window.filter((y) => y <= academicYearAt(new Date()));
  // The courses of the programmes that ran in the cycle's years, as the form beside it counts them (iqac-facts/courses.ts).
  const [courses, years] = await Promise.all([db.course.count({ where: { schoolId, scheme: { programme: ranIn(window[0]!, window.at(-1)!) } } }), collegeZone(schoolId).then((zone) => seatYears(schoolId, begun, zone))]);
  return { courses, seats: years.reduce((a, y) => a + y.approved, 0) };
}

const termOf = (d: Date) => {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const start = m >= 6 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")} ${m >= 6 && m <= 11 ? "I" : "II"}`;
};

function whyOf(t: Translate, fw: NaacFramework, m: NaacMetric, row: ScoreRow | undefined, inputs: IqacMetricView["inputs"]): string {
  if (m.without) return t(m.without === "NOT_HELD" ? "iqac.whyNotHeld" : "iqac.whyOtherFigure");
  if (!row) return t(m.kind === "QL" ? "iqac.whyNotScored" : "iqac.whyNotComputed");
  if (m.kind === "QL") {
    const ev = readEvidence(row.evidenceJson);
    return t("iqac.whyQualitative", { score: String(row.score ?? 0), n: ev.rows.length + ev.files.length });
  }
  // A figure that is not on record is named before one that is counted and is 0: with no teachers on record it is not the papers that are missing.
  const none = (fact: string, reason: string) => t(fw.edition ? "iqac.whyNoFigure" : "iqac.whyMissing", { fact, reason });
  const missing = inputs.find((i) => i.source === "MISSING");
  if (row.value === null && missing) return none(missing.label, missing.reason ?? "");
  const formula = m.formula!;
  const facts: Facts = Object.fromEntries(inputs.map((i) => [i.key, i.value]));
  if (row.value === null) {
    // Everything is on record, so it is the figure to divide by that is 0: the one of which a single unit more gives a value.
    const whole = inputs.find((i) => i.value === 0 && evaluate(formula, { ...facts, [i.key]: 1 }, fw.code).value !== null);
    if (whole) return none(whole.label, t("iqac.reasonNothingToDivide"));
    if (formula === "EXAMS_OF_THE_REST_PCT") return t("iqac.whyNobodyLeft");
  }
  const vars = { value: String(row.value ?? 0), score: String(row.score ?? 0) };
  const cut = shareBeforeCut(formula, facts);
  const cutToo = cut === null ? [] : [t("iqac.whyShareCut", { value: cut })];
  const scale = scaleOf(formula, fw.code);
  if (NAAC_SCALES[fw.code]?.[formula]) {
    if (row.value === null) return t("iqac.notScored");
    // One paper among 300 teachers earns 1 for a figure above 0: "0" beside it would read as a mistake.
    const value = shownAsNone(formula, facts) ? t("iqac.lessThanShown") : vars.value;
    return [t(row.score === null ? "iqac.whySheetSilent" : "iqac.whySheet", { ...vars, value, top: bandText(scale, 4) }), ...cutToo].join(" ");
  }
  switch (scale.type) {
    case "percent":
      return [t("iqac.whyPercent", { ...vars, benchmark: scale.benchmark }), ...cutToo].join(" ");
    case "count":
      return t("iqac.whyCount", { ...vars, benchmark: scale.benchmark });
    case "lowBetter":
      return t("iqac.whyRatio", { ...vars, benchmark: scale.benchmark });
    case "linearLow":
      return t("iqac.whyLinearLow", { ...vars, zeroAt: scale.zeroAt });
    case "options":
      return t("iqac.whyOptions", vars);
    case "bands":
    case "steps":
      return t("iqac.whyBands", vars);
    case "direct":
      return t("iqac.whyDirect", vars);
  }
}

function readEvidence(raw: string): { rows: EvidenceRow[]; files: string[]; inputs: { key: string; value: number | null; source: FactSource; reason: FactReason | null }[] } {
  try {
    const v = JSON.parse(raw) as Partial<{ rows: EvidenceRow[]; files: string[]; inputs: { key: string; value: number | null; source: FactSource; reason: FactReason | null }[] }>;
    return { rows: uniqueEvidence(v.rows ?? []), files: v.files ?? [], inputs: v.inputs ?? [] };
  } catch {
    return { rows: [], files: [], inputs: [] };
  }
}

/**
 * One line per row of evidence. A metric whose formula reads two facts drawn
 * from the same rows ("placed" over "outgoing", both the placement table's
 * batches) listed each batch twice, and the predictor drew two list items
 * with one key, 18 times a page (the walk of 4 October). Read as well as
 * written, so a cycle computed before this still shows once.
 */
export function uniqueEvidence<R extends { type: string; id: string }>(rows: R[]): R[] {
  const seen = new Set<string>();
  return rows.filter((r) => {
    // A teacher counted for the doctorate is the same person as the one counted on the staff: both rows name the place on the rolls.
    const key = `${r.type === "FacultyRecord" ? "Membership" : r.type}:${r.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The green campus is ticked, kind by kind, and typed nowhere. */
const ANSWERED_BY_TICKS: ReadonlySet<string> = new Set(["greenOptions", ...GREEN_KINDS.map((k) => k.fact)]);

/** A row of evidence in the reader's words, where what is stored is a code and a year. */
function evidenceWords(t: Translate, r: EvidenceRow, locale: string): string {
  if (r.type === "PlacementTable") return t("iqac.evidencePlacement", { year: r.id });
  const [, scheme = "", year = ""] = r.type === "ScholarshipClaim" || r.type === "FeeConcession" ? (/^([A-Z][A-Z0-9_]*) (\S+)$/.exec(r.label) ?? []) : [];
  if (r.type === "FeeConcession" && year) return `${t("iqac.evidenceConcession")}, ${year}`;
  return (SCHOLARSHIP_SCHEMES as readonly string[]).includes(scheme) ? `${t(`collegeOffice.scheme${scheme}` as TranslationKey)}, ${year}` : labelSaid(t, r.label, locale);
}

/** A sentence with a number in it, in its form for one where there is one. */
const counted = (t: Translate, key: "iqac.reasonAgreements" | "iqac.reasonCourses" | "iqac.reasonNoLetter", n: number) => t(n === 1 ? `${key}One` : key, { n });

function reasonText(t: Translate, reason: FactReason | null, fact: string): string | null {
  if (!reason) return null;
  if (reason === "entered" && ANSWERED_BY_TICKS.has(fact)) return t("iqac.reasonGreen");
  if (reason === "entered") return t("iqac.reasonEntered");
  if (reason === "zero") return t("iqac.reasonZero");
  if (reason.startsWith("years:")) return t("iqac.reasonYears", { years: reason.slice("years:".length).split(",").map((y) => `${y}-${String((Number(y) + 1) % 100).padStart(2, "0")}`).join(", ") });
  if (reason.startsWith("results:")) return t("iqac.reasonNoResult", { n: Number(reason.slice("results:".length)) });
  if (reason.startsWith("agreements:")) return counted(t, "iqac.reasonAgreements", Number(reason.slice("agreements:".length)));
  if (reason.startsWith("courses:")) return counted(t, "iqac.reasonCourses", Number(reason.slice("courses:".length)));
  if (reason.startsWith("trainings:")) return t("iqac.activityDetail.reasonTrainings", { n: Number(reason.slice("trainings:".length)) });
  if (reason.startsWith("attended:")) return t("iqac.activityDetail.reasonAttended", { n: Number(reason.slice("attended:".length)) });
  if (reason.startsWith("letters:")) return counted(t, "iqac.reasonNoLetter", Number(reason.slice("letters:".length)));
  if (reason.startsWith("unmarked:")) return t("iqac.reasonUnmarkedOffers", { n: Number(reason.slice("unmarked:".length)) });
  if (reason.startsWith("held:")) return t("iqac.reasonHeldBack", { n: Number(reason.slice("held:".length)) });
  if (reason.startsWith("studying:")) return t(fact === "competitiveQualified" ? "iqac.reasonYearsNotOver" : "iqac.reasonStudying", { years: reason.slice("studying:".length).split(",").map((y) => (fact === "competitiveQualified" ? `${Number(y) - 1}-${y.slice(2)}` : y)).join(", ") });
  if (reason.startsWith("passed:")) return t("iqac.reasonPassedOver", { titles: reason.slice("passed:".length) });
  if (reason.startsWith("steps:")) {
    const [counted = "", notShown = ""] = reason.slice("steps:".length).split("|").map((codes) => codes.split(",").filter(Boolean).map((code) => t(`iqac.step.${code}` as TranslationKey)).join("; "));
    return t(notShown === "" ? "iqac.reasonStepsAll" : counted === "" ? "iqac.reasonStepsNone" : "iqac.reasonSteps", { counted, notShown });
  }
  if (reason.startsWith("seats:")) {
    const [n, of] = reason.slice("seats:".length).split("/").map(Number);
    return t("iqac.reasonSeatsNoKind", { n: n!, of: of! });
  }
  const mod = reason.slice("module:".length);
  return t("iqac.reasonModule", { module: t(`iqac.source.${mod}` as TranslationKey) });
}

/** The predictor as the page reads it: criteria → KIs → metrics, each with its value, score, why and evidence. */
export async function predictorFor(ctx: ActiveContext, cycleId: string): Promise<IqacPredictor> {
  const desk = await iqacActor(ctx, DESK_READ);
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const cycle = await cycleOf(desk, cycleId);
  const fw = frameworkOf(cycle.framework);
  const latest = await latestScores(cycleId, fw);
  const own = await ownManualSentence(desk.schoolId);
  const entered = readEntered(cycle.enteredJson);
  const evidenceFiles = [...new Set([...latest.values()].flatMap((r) => readEvidence(r.evidenceJson).files))];
  // A file named as evidence before it was, or became, the minutes of an ICC or anti-ragging committee has no link here (TA-304).
  const shut = await confidentialMinutes(desk.schoolId, [...evidenceFiles, ...Object.values(entered.options ?? {}).flatMap((l) => Object.values(l ?? {}).flatMap((o) => (o.fileId ? [o.fileId] : [])))]);
  const typed = {
    entered: IQAC_ENTERED_INPUTS.map((k) => ({ key: k, label: t(`iqac.entered.${k}` as TranslationKey), value: entered[k]?.value ?? null })),
    ...typedBesides(entered, shut),
    spendingYears: await yearsToType(desk.schoolId, cycle.windowFrom, cycle.windowTo),
    ...(await yearlyView(cycle, own !== null)),
    canEdit: desk.role === "IQAC" && cycle.status === "OPEN",
  };
  // One figure is a sum over the courses, so its line says whom it counts more than once (NAAC-17).
  const said = (i: { key: string; value: number | null; reason: FactReason | null }) => [reasonText(t, i.reason, i.key), i.key === "valueAddedParticipants" && i.value ? t("iqac.reasonEachCourse") : null].filter(Boolean).join(" ") || null;
  const inputsOf = (ev: ReturnType<typeof readEvidence>) => ev.inputs.map((i) => ({ key: i.key, label: t(`iqac.fact.${i.key}` as TranslationKey), value: i.value, source: i.source, reason: said(i) }));
  if (own) {
    const records = new Map([...latest.values()].flatMap((r) => inputsOf(readEvidence(r.evidenceJson))).map((i) => [i.key, i]));
    return { cycle: cycleView(cycle, 0, own), criteria: [], nextBand: null, cheapest: [], trend: [], records: [...records.values()], ...typed };
  }
  const counted = countedOf(fw, latest);
  const total = totalWeight(counted);
  const scores = new Map([...latest].map(([k, v]) => [k, v.score]));
  const allFiles = await filesNamed(desk.schoolId, evidenceFiles);
  // The figures' documents were once all kept under the one title "inputs".
  const fileTitle = new Map(allFiles.map((f) => [f.fileId, f.title === "inputs" ? t("iqac.enteredFileField") : f.title]));
  const metricViews = new Map<string, IqacMetricView>();
  for (const m of fw.metrics) {
    const row = latest.get(m.code);
    const ev = row ? readEvidence(row.evidenceJson) : { rows: [], files: [], inputs: [] };
    const inputs = inputsOf(ev);
    const facts: Facts = Object.fromEntries(ev.inputs.map((i) => [i.key, i.value]));
    const gain = m.without ? 0 : gainAhead(m, facts, row?.score ?? null, total, fw);
    const unit = m.kind === "QL" || !m.formula ? t("iqac.unit.step") : t(`iqac.unit.${FORMULAS[m.formula].unit}` as TranslationKey);
    metricViews.set(m.code, {
      code: m.code,
      ki: m.ki,
      kind: m.kind,
      weight: m.weight,
      text: m.text,
      // An installed phone knows the older formulas alone.
      formula: NAAC_FORMULA_IDS.find((id) => id === m.formula) ?? null,
      window: m.window,
      value: row?.value ?? null,
      score: row?.score ?? null,
      provisional: row?.provisional ?? true,
      why: whyOf(t, fw, m, row, inputs),
      inputs,
      evidence: ev.rows.map((r) => ({ ...r, label: evidenceWords(t, r, locale) })),
      files: ev.files.filter((f) => !shut.has(f)).map((f) => ({ fileId: f, title: fileTitle.get(f) ?? f })),
      note: row?.note ?? "",
      computedAt: row?.computedAt.toISOString() ?? null,
      gainPerUnit: gain,
      unit,
    });
  }
  const criteria = fw.criteria.map((c) => {
    const kis = fw.keyIndicators.filter((k) => k.criterion === c.code).map((k) => {
      const ms = fw.metrics.filter((m) => m.ki === k.code);
      const taking = counted.metrics.filter((m) => m.ki === k.code);
      return { code: k.code, name: k.name, weight: k.weight, score: weightedScore(taking, scores), ...(taking.length ? {} : { noScore: true }), metrics: ms.map((m) => metricViews.get(m.code)!) };
    });
    return { code: c.code, name: c.name, weight: c.weight, score: weightedScore(counted.metrics.filter((m) => m.ki.split(".")[0] === c.code), scores), kis };
  });
  const cgpa = cycle.cgpa ?? 0;
  // The trend: the CGPA as each run left it, the last run of each term. The other runs are not read: every save adds
  // one, and a cycle of a hundred asked for a hundred connections at once, and the page answered with an error.
  const runs = await db.metricScore.groupBy({ by: ["runId"], where: { cycleId, ...rowsOn(fw) }, _max: { computedAt: true } });
  const lastOfTerm = new Map(runs.map((r) => r._max.computedAt!).sort((a, b) => a.getTime() - b.getTime()).map((at) => [termOf(at), at]));
  const trend = await Promise.all([...lastOfTerm].map(async ([term, at]) => ({ term, cgpa: await cgpaFromRows(cycleId, cycle.framework, at), computedAt: at.toISOString() })));
  return {
    cycle: cycleView(cycle, scoredOn(fw, latest), null),
    criteria,
    nextBand: cycle.cgpa === null ? null : nextBand(cgpa),
    cheapest: cheapest([...metricViews.values()]).map((m) => ({ code: m.code, text: m.text, gainPerUnit: m.gainPerUnit, unit: m.unit })),
    trend,
    ...typed,
  };
}

/** What was typed a year at a time and what was ticked, for the forms to show again; absent where the cycle holds none. */
function typedBesides(entered: Entered, shut: ReadonlySet<string>): Pick<IqacPredictor, "enteredByYear" | "options"> {
  const years = IQAC_ENTERED_INPUTS.flatMap((key) => Object.entries(entered.byYear?.[key] ?? {}).map(([year, f]) => ({ key, year: Number(year), value: f.value })));
  const ticks = (Object.keys(IQAC_OPTION_LISTS) as IqacOptionList[]).flatMap((list) => Object.entries(entered.options?.[list] ?? {}).map(([code, o]) => ({ list, code, on: o.on, fileId: o.fileId && !shut.has(o.fileId) ? o.fileId : null, link: o.link ?? null })));
  return { ...(years.length ? { enteredByYear: years } : {}), ...(ticks.length ? { options: ticks } : {}) };
}

/** Close a cycle (after the visit): read-only until it is opened again (reopenCycle). */
export async function closeCycle(ctx: ActiveContext, cycleId: string) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  await cycleOf(desk, cycleId);
  // Two presses at once: one closes and is logged.
  if ((await db.accreditationCycle.updateMany({ where: { id: cycleId, schoolId: desk.schoolId, status: { not: "CLOSED" } }, data: { status: "CLOSED" } })).count) {
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.cycle.close", targetType: "AccreditationCycle", targetId: cycleId, meta: {} });
  }
  return listCycles(ctx);
}

/* -------------------------------------------------------------------------- */
/* Research register                                                           */
/* -------------------------------------------------------------------------- */

/** The departments whose HOD this membership is (academics' Department.hodMembershipId), and their faculty. */
export async function departmentOf(schoolId: string, membershipId: string): Promise<{ departmentIds: string[]; facultyIds: string[] }> {
  const departments = await db.department.findMany({ where: { schoolId, hodMembershipId: membershipId }, select: { id: true } });
  const ids = departments.map((d) => d.id);
  const faculty = ids.length ? await db.departmentFaculty.findMany({ where: { schoolId, departmentId: { in: ids } }, select: { membershipId: true } }) : [];
  return { departmentIds: ids, facultyIds: [...faculty.map((f) => f.membershipId), membershipId] };
}

/** The departments a teacher belongs to (DepartmentFaculty) or heads. */
async function departmentsOfTeacher(schoolId: string, membershipId: string): Promise<string[]> {
  const [headed, member] = await Promise.all([
    db.department.findMany({ where: { schoolId, hodMembershipId: membershipId }, select: { id: true } }),
    db.departmentFaculty.findMany({ where: { schoolId, membershipId }, select: { departmentId: true } }),
  ]);
  return [...headed.map((d) => d.id), ...member.map((m) => m.departmentId)];
}

/** `open`: the entry to correct, whose page is sent whatever page was asked. */
export async function researchRegister(ctx: ActiveContext, page?: number, open?: string) {
  const actor = await iqacActor(ctx, [...DESK_READ, ...TEACHERS]);
  let where: Record<string, unknown> = { schoolId: actor.schoolId };
  let scope: "MINE" | "DEPARTMENT" | "COLLEGE" = "COLLEGE";
  let staff: string[] = [];
  if (actor.role === "FACULTY") {
    where = { schoolId: actor.schoolId, OR: onEntry([actor.membershipId]) };
    scope = "MINE";
  } else if (actor.role === "HOD") {
    const d = await departmentOf(actor.schoolId, actor.membershipId);
    staff = d.facultyIds;
    where = { schoolId: actor.schoolId, OR: [...onEntry(d.facultyIds), ...(d.departmentIds.length ? [{ departmentId: { in: d.departmentIds } }] : [])] };
    scope = "DEPARTMENT";
  }
  // Every item is read, for the averages below are made from them all; one page of them is sent.
  const items = await db.researchItem.findMany({ where, orderBy: [{ year: "desc" }, { createdAt: "desc" }, { id: "desc" }], select: { id: true, kind: true, title: true, indexing: true, year: true, amountLakhs: true, facultyMembershipId: true, facultyIdsJson: true, detailJson: true, checkedAt: true, retractedOn: true, updatedAt: true, departmentId: true, fileId: true, endsOn: true, _count: { select: { activities: true } } } });
  const named = new Map(items.map((i) => [i.id, teachersOn(i)]));
  const [people, zone] = await Promise.all([db.membership.findMany({ where: { schoolId: actor.schoolId, id: { in: [...new Set([...named.values()].flat())] } }, select: { id: true, user: { select: { name: true } } } }), zoneOf(actor.schoolId)]);
  const nameOf = new Map(people.map((p) => [p.id, p.user.name]));
  // The department's own teachers with an entry, and whoever stands first on one filed under it: a colleague of another department on a paper is not one more teacher of this one.
  const teacherIds = new Set(items.flatMap((i) => named.get(i.id)!.filter((id) => id === i.facultyMembershipId || staff.includes(id))));
  const teachers = scope === "COLLEGE" ? await db.membership.count({ where: { schoolId: actor.schoolId, role: { in: [...TEACHERS] }, status: "ACTIVE", leftAt: null } }) : scope === "MINE" ? 1 : Math.max(1, teacherIds.size);
  // A retracted paper stays on the list and leaves every count.
  const counted = items.filter((i) => i.retractedOn === null);
  const pubs = counted.filter((i) => i.kind === "PUBLICATION").length;
  const books = counted.filter(isBookOrPaper).length;
  const desk = DESK_WRITE.includes(actor.role);
  // The years the averages cover, so that the page can say it: every year on the register (the items come newest year
  // first), so that the dean's desk names the same ones.
  const paging = pagingOf(items.length, pageWith(items, open) ?? page);
  return {
    paging,
    items: rowsOf(items, paging).map((i) => {
      const own = i.facultyMembershipId === actor.membershipId;
      const faculty = named.get(i.id)!.flatMap((id) => (nameOf.has(id) ? [{ id, name: nameOf.get(id)! }] : []));
      return {
        id: i.id, ...kindSent(i.kind), title: i.title, indexing: i.indexing as never, year: i.year, amountLakhs: i.amountLakhs, facultyMembershipId: i.facultyMembershipId, facultyName: (i.facultyMembershipId && nameOf.get(i.facultyMembershipId)) || null, departmentId: i.departmentId, fileId: i.fileId, mine: own, ...(i.kind === "MOU" ? { endsOn: i.endsOn, activities: i._count.activities } : {}),
        ...(i.detailJson ? { detail: detailOf(i.detailJson) } : {}), faculty, checkedOn: i.checkedAt ? dateKeyInZone(i.checkedAt, zone) : null, retractedOn: i.retractedOn, canEdit: actor.role !== "PRINCIPAL", canRemove: desk || own, updatedAt: i.updatedAt.toISOString(),
      };
    }),
    perTeacher: { teachers, publications: teachers ? round2(pubs / teachers) : 0, books: teachers ? round2(books / teachers) : 0, fromYear: items.at(-1)?.year ?? null, toYear: items[0]?.year ?? null },
    scope,
    agreementsNotCounted: items.filter((i) => i.kind === "MOU" && i._count.activities === 0).length,
    canCheck: desk,
    notChecked: items.filter((i) => i.checkedAt === null).length,
    retracted: items.length - counted.length,
    patentYears: patentYears(items),
    citations: citationTotals(items),
  };
}

/**
 * THE DEPARTMENT IS CHECKED, not stored as sent (owner's item 14, 1 Nov 2026): ResearchItem.departmentId has no
 * foreign key, and the HOD's register reads every item filed under their department, so an unchecked id let a
 * teacher place their item in any department's register. The desk names any department of this college; a
 * teacher one they belong to or head. Anything else is 422 on departmentId.
 */
async function checkResearchDepartment(actor: Desk, departmentId: string | null): Promise<void> {
  if (!departmentId) return;
  const department = await db.department.findFirst({ where: { id: departmentId, schoolId: actor.schoolId }, select: { id: true } });
  const own = department && TEACHERS.includes(actor.role) ? (await departmentsOfTeacher(actor.schoolId, actor.membershipId)).includes(department.id) : Boolean(department);
  if (!own) throw new RuleRefusal("iqac.refuseDepartment", 422, undefined, "departmentId");
}

/** What holds for an entry however it is written. */
function checkResearchFacts(i: { kind: string; indexing: string; year: number; endsOn: string | null }): void {
  if (i.kind === "PUBLICATION" && i.indexing === "NONE") throw new RuleRefusal("iqac.refuseIndexing", 422, undefined, "indexing");
  if (i.endsOn && i.kind !== "MOU") throw new RuleRefusal("iqac.refuseEndsOn", 422, undefined, "endsOn");
  if (i.endsOn && i.endsOn < `${i.year}-01-01`) throw new RuleRefusal("iqac.refuseEndsBefore", 422, undefined, "endsOn");
}

/** Tells teachers, other than whoever did it, what was done to an entry they are on. */
async function tellTeachers(actor: Desk, membershipIds: readonly string[], titleKey: "papers.notifyNamed" | "papers.notifyRetracted" | "papers.notifyJoined" | "papers.notifyTakenOff", title: string): Promise<void> {
  const people = membershipIds.length ? await db.membership.findMany({ where: { id: { in: [...membershipIds] }, schoolId: actor.schoolId, status: "ACTIVE", leftAt: null }, select: { userId: true, role: true, facultyRecord: { select: { publicProfileAt: true } } } }) : [];
  // A teacher's public page is a copy of the day it was published (faculty-profile.ts), and none but the teacher publishes it anew.
  const vars = { title: title.slice(0, 120) };
  const words = (p: (typeof people)[number]) => (titleKey === "papers.notifyRetracted" ? { titleKey, bodyKey: p.facultyRecord?.publicProfileAt ? ("papers.notifyRetractedPage" as const) : ("papers.notifyRetractedBody" as const), bodyVars: vars } : { titleKey, titleVars: vars });
  await Promise.all(people.filter((p) => p.userId !== actor.userId).map((p) => notify({ userId: p.userId, schoolId: actor.schoolId, kind: "SYSTEM", ...words(p), url: p.role === "HOD" ? "/hod/research" : "/faculty/research" }).catch(() => undefined)));
}

/** Every teacher on an entry opens its document (files.ts), so a teacher attaches only what they uploaded themselves, or keeps the one that is there. */
async function researchFile(actor: Desk, fileId: string | null, title: string, held: string | null = null): Promise<string | null> {
  if (fileId && fileId !== held && TEACHERS.includes(actor.role)) {
    const known = await db.iqacFile.findFirst({ where: { fileId, schoolId: actor.schoolId }, select: { uploadedByUserId: true } });
    if (known && known.uploadedByUserId !== actor.userId) throw new RuleRefusal("iqac.refuseFile", 422, undefined, "fileId");
  }
  return spendFile(actor, fileId, "RESEARCH", title);
}

/** The same entry sent again within this time is a second press of the button. */
const SAME_PRESS_MS = 60_000;

/** A teacher's own item (always theirs, with the colleagues they name), or the desk's for any teacher of the college. */
export async function addResearchItem(ctx: ActiveContext, input: z.infer<typeof researchItemSaveSchema>) {
  const actor = await iqacActor(ctx, [...DESK_WRITE, ...TEACHERS]);
  const kind = input.detailKind ?? input.kind;
  const facts = { kind, title: input.title, indexing: kind === "PUBLICATION" ? input.indexing : "NONE", year: input.year, amountLakhs: input.amountLakhs, endsOn: input.endsOn ?? null };
  const first = TEACHERS.includes(actor.role) ? actor.membershipId : input.facultyMembershipId;
  const named = await checkTeachers(db, actor.schoolId, [...(first ? [first] : []), ...(input.facultyIds ?? [])], facts);
  checkResearchFacts({ ...facts, indexing: input.indexing });
  await checkResearchDepartment(actor, input.departmentId);
  const detailJson = cleanDetail(kind, input.detail ?? {}, { today: todayKey(await zoneOf(actor.schoolId)), amountLakhs: input.amountLakhs });
  checkRetraction(kind, null, detailJson, "");
  const fileId = await researchFile(actor, input.fileId, input.title);
  const told = await db.$tenantTransaction(async (raw) => {
    const tx = raw as ResearchTx;
    await lockRegister(tx, actor.schoolId);
    const there = await entryWithDoi(tx, actor.schoolId, detailJson);
    if (there) {
      const were = teachersOn(there);
      const now = [...were, ...named.filter((id) => !were.includes(id))];
      if (!input.joinDoi) throw new RuleRefusal("papers.refuseDoiThere", 409, { title: there.title }, "detail.doi");
      if (!named.length) throw new RuleRefusal("papers.refuseJoinNobody", 422, undefined, "facultyMembershipId");
      if (now.length === were.length) return null;
      await checkTeachers(tx, actor.schoolId, now, there, were);
      await assertNotHeld(tx, actor.schoolId, there, there);
      await tx.researchItem.update({ where: { id: there.id }, data: { ...teachersKept(now), fileId: there.fileId ?? fileId, checkedAt: null, checkedByUserId: null } });
      await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.research.update", targetType: "ResearchItem", targetId: there.id, meta: { joined: now.length - were.length } }, tx);
      return { title: there.title, joined: were, named: now.filter((id) => !were.includes(id)) };
    }
    const again = await tx.researchItem.findFirst({ where: { schoolId: actor.schoolId, ...facts, ...teachersKept(named), departmentId: input.departmentId, detailJson, createdByUserId: actor.userId, createdAt: { gte: new Date(Date.now() - SAME_PRESS_MS) } }, select: { id: true, fileId: true } });
    if (again) {
      if (fileId && !again.fileId) await tx.researchItem.update({ where: { id: again.id }, data: { fileId } });
      return null;
    }
    const row = await tx.researchItem.create({ data: { schoolId: actor.schoolId, ...facts, ...teachersKept(named), departmentId: input.departmentId, fileId, detailJson, createdByUserId: actor.userId, createdAt: new Date() }, select: { id: true } });
    await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.research.add", targetType: "ResearchItem", targetId: row.id, meta: { kind, year: input.year } }, tx);
    return { title: input.title, joined: [], named };
  });
  if (told) {
    await tellTeachers(actor, told.named, "papers.notifyNamed", told.title);
    await tellTeachers(actor, told.joined, "papers.notifyJoined", told.title);
  }
  return researchRegister(ctx);
}

/** The first teacher in the column every count began with, and all of them beside it where there is more than one. */
const teachersKept = (ids: readonly string[]) => ({ facultyMembershipId: ids[0] ?? null, facultyIdsJson: ids.length > 1 ? JSON.stringify(ids) : null });

const RESEARCH_ROW = { id: true, kind: true, title: true, indexing: true, year: true, amountLakhs: true, facultyMembershipId: true, facultyIdsJson: true, departmentId: true, fileId: true, endsOn: true, detailJson: true, retractedOn: true, createdAt: true, updatedAt: true } as const;

/** An entry the caller may correct: the desk any of the college's, a teacher one they are on, a head the department's too. Anybody else's is not found. */
async function researchToCorrect(tx: ResearchTx, actor: Desk, itemId: string, d: Awaited<ReturnType<typeof departmentOf>> | null) {
  const item = await tx.researchItem.findFirst({ where: { id: itemId, schoolId: actor.schoolId }, select: RESEARCH_ROW });
  const on = item ? teachersOn(item) : [];
  const heads = Boolean(d && item && (on.some((id) => d.facultyIds.includes(id)) || (item.departmentId && d.departmentIds.includes(item.departmentId))));
  if (!item || !(DESK_WRITE.includes(actor.role) || on.includes(actor.membershipId) || heads)) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  // Whoever has the whole say over its teachers: the first one, and the head of the department the entry belongs to. A colleague on it, or that colleague's head, has it over their own.
  const own = Boolean(item && (on[0] === actor.membershipId || (d && ((on[0] && d.facultyIds.includes(on[0])) || (item.departmentId && d.departmentIds.includes(item.departmentId))))));
  return { item, on, heads, own };
}

/**
 * Correct an entry. What a return has counted is closed while the principal has that return, once it is signed until it is
 * made again, and once it is filed (closed-records.ts); what came after it (a journal's name, a new count of citations, a
 * retraction) is still written, as these are asked or happen later.
 */
export async function updateResearchItem(ctx: ActiveContext, itemId: string, input: z.infer<typeof researchItemUpdateSchema>) {
  const actor = await iqacActor(ctx, [...DESK_WRITE, ...TEACHERS]);
  const department = actor.role === "HOD" ? await departmentOf(actor.schoolId, actor.membershipId) : null;
  const { item: before } = await researchToCorrect(db, actor, itemId, department);
  if (input.departmentId && input.departmentId !== before.departmentId) await checkResearchDepartment(actor, input.departmentId);
  const today = todayKey(await zoneOf(actor.schoolId));
  const newFile = input.fileId ? await researchFile(actor, input.fileId, input.title ?? before.title, before.fileId) : input.fileId;
  const told = await db.$tenantTransaction(async (raw) => {
    const tx = raw as ResearchTx;
    await lockRegister(tx, actor.schoolId);
    const { item, on, heads, own } = await researchToCorrect(tx, actor, itemId, department);
    if (input.seen && input.seen !== item.updatedAt.toISOString()) throw new RuleRefusal("papers.refuseChanged", 409);
    const kind = input.kind === undefined && !input.detailKind ? item.kind : (input.detailKind ?? input.kind)!;
    const pick = <T>(sent: T | undefined, held: T): T => (sent === undefined ? held : sent);
    const indexing = pick<string>(input.indexing, item.indexing);
    const facts = { kind, title: pick(input.title, item.title), indexing: kind === "PUBLICATION" ? indexing : "NONE", year: pick(input.year, item.year), amountLakhs: pick(input.amountLakhs, item.amountLakhs), endsOn: pick(input.endsOn, item.endsOn) };
    checkResearchFacts({ ...facts, indexing });
    const named = await checkTeachers(tx, actor.schoolId, input.facultyIds ?? on, facts, on);
    if (item.kind === "MOU" && kind !== "MOU" && (await tx.activity.count({ where: { schoolId: actor.schoolId, agreementId: item.id } })) > 0) throw new RuleRefusal("papers.refuseAgreementUsed", 409, undefined, "kind");
    if (input.facultyIds && TEACHERS.includes(actor.role)) {
      const off = on.filter((id) => !named.includes(id));
      // An entry of the department's that names nobody may stay so.
      if ((!named.length && on.length) || (!heads && on[0] === actor.membershipId && named[0] !== actor.membershipId)) throw new RuleRefusal("papers.refuseOwnName", 422, undefined, "facultyIds");
      if (!own && (named[0] !== on[0] || off.some((id) => id !== actor.membershipId && !department?.facultyIds.includes(id)))) throw new RuleRefusal("papers.refuseOthersName", 422, undefined, "facultyIds");
    }
    const retractedOn = pick(input.retractedOn, item.retractedOn);
    const held = detailOf(item.detailJson);
    if (!retractedOn) delete held.retractedReason;
    const detailJson = cleanDetail(kind, input.detail ?? held, { today, amountLakhs: facts.amountLakhs });
    checkRetraction(kind, retractedOn, detailJson, today);
    const was = { kind: item.kind, title: item.title, indexing: item.indexing, year: item.year, amountLakhs: item.amountLakhs, endsOn: item.endsOn };
    const countedDiffers = (Object.keys(was) as (keyof typeof was)[]).filter((k) => was[k] !== facts[k]);
    const teachersDiffer = named.join() !== on.join();
    const departmentId = pick(input.departmentId, item.departmentId);
    if (countedDiffers.length || teachersDiffer) {
      const daysDiffer = item.kind === "MOU" && (item.year !== facts.year || item.endsOn !== facts.endsOn);
      const under = daysDiffer ? await tx.activity.findMany({ where: { schoolId: actor.schoolId, agreementId: item.id }, orderBy: [{ at: "asc" }, { createdAt: "asc" }], select: { title: true, at: true, createdAt: true } }) : [];
      await assertNotHeld(tx, actor.schoolId, item, facts, { under, lastDayAlone: item.kind === "MOU" && countedDiffers.join() === "endsOn" && !teachersDiffer });
      // As no activity is entered under an agreement that is not in force on its day, none is left behind by it either.
      const outside = under.find((a) => agreementInForce(item, a.at) && !agreementInForce(facts, a.at));
      if (outside) throw new RuleRefusal("papers.refuseAgreementDays", 409, { title: outside.title, date: isoToDisplayDate(outside.at) }, facts.endsOn && outside.at > facts.endsOn ? "endsOn" : "year");
    }
    // A journal typed on money given for a conference makes a paper of it: that is another count, and a closed year keeps its own.
    if (isBookOrPaper(item) !== isBookOrPaper({ ...facts, detailJson })) await assertNotHeld(tx, actor.schoolId, item, facts, { moves: true });
    if (retractedOn !== item.retractedOn || (facts.kind === "PROJECT" && departmentId !== item.departmentId)) await assertNotHeld(tx, actor.schoolId, item, facts, { sentOnly: true });
    const there = await entryWithDoi(tx, actor.schoolId, detailJson, item.id);
    if (there) throw new RuleRefusal("papers.refuseDoiOther", 409, { title: there.title }, "detail.doi");
    const fileId = pick(newFile, item.fileId);
    const changed = [...countedDiffers, ...(teachersDiffer ? ["teachers"] : []), ...(detailJson !== item.detailJson ? ["details"] : []), ...(retractedOn !== item.retractedOn ? ["retractedOn"] : []), ...(departmentId !== item.departmentId ? ["department"] : []), ...(fileId !== item.fileId ? ["file"] : [])];
    if (!changed.length) return null;
    // Checked as it stood: whatever is written now has not been.
    await tx.researchItem.update({ where: { id: item.id }, data: { ...facts, ...(teachersDiffer ? teachersKept(named) : {}), detailJson, retractedOn, departmentId, fileId, checkedAt: null, checkedByUserId: null } });
    await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.research.update", targetType: "ResearchItem", targetId: item.id, meta: { fields: changed } }, tx);
    return { title: facts.title, named: named.filter((id) => !on.includes(id)), off: on.filter((id) => !named.includes(id)), retracted: retractedOn && !item.retractedOn ? on.filter((id) => named.includes(id)) : [] };
  });
  if (told) {
    await tellTeachers(actor, told.named, "papers.notifyNamed", told.title);
    await tellTeachers(actor, told.off, "papers.notifyTakenOff", told.title);
    await tellTeachers(actor, told.retracted, "papers.notifyRetracted", told.title);
  }
  return researchRegister(ctx);
}

/** The quality desk has seen the paper and what is written of it agrees; or takes that back. Only of the entry as it was read. */
export async function checkResearchItem(ctx: ActiveContext, itemId: string, input: z.infer<typeof researchItemCheckSchema>) {
  const actor = await iqacActor(ctx, DESK_WRITE);
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as ResearchTx;
    await lockRegister(tx, actor.schoolId);
    const item = await tx.researchItem.findFirst({ where: { id: itemId, schoolId: actor.schoolId }, select: { id: true, checkedAt: true, updatedAt: true } });
    if (!item) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
    if ((item.checkedAt !== null) === input.checked) return;
    if (input.seen && input.seen !== item.updatedAt.toISOString()) throw new RuleRefusal("papers.refuseChanged", 409);
    await tx.researchItem.update({ where: { id: item.id }, data: input.checked ? { checkedAt: new Date(), checkedByUserId: actor.userId } : { checkedAt: null, checkedByUserId: null } });
    await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.research.check", targetType: "ResearchItem", targetId: item.id, meta: { checked: input.checked } }, tx);
  });
  return researchRegister(ctx);
}

export async function removeResearchItem(ctx: ActiveContext, itemId: string) {
  const actor = await iqacActor(ctx, [...DESK_WRITE, ...TEACHERS]);
  const gone = await db.$tenantTransaction(async (raw) => {
    const tx = raw as ResearchTx;
    await lockRegister(tx, actor.schoolId);
    const item = await tx.researchItem.findFirst({ where: { id: itemId, schoolId: actor.schoolId }, select: { id: true, kind: true, title: true, year: true, endsOn: true, createdAt: true, facultyMembershipId: true, facultyIdsJson: true } });
    if (!item || (TEACHERS.includes(actor.role) && item.facultyMembershipId !== actor.membershipId)) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
    await assertNotHeld(tx, actor.schoolId, item, null);
    // An agreement taken off would leave the activities done under it naming none, and nobody told.
    const deleted = await tx.researchItem.deleteMany({ where: { id: item.id, activities: { none: {} } } });
    if (deleted.count === 0) {
      const under = await tx.activity.count({ where: { schoolId: actor.schoolId, agreementId: item.id } });
      if (under === 0) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
      throw new RuleRefusal(under === 1 ? "iqac.activityDetail.refuseAgreementUsedOne" : "iqac.activityDetail.refuseAgreementUsed", 409, { n: under });
    }
    await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.research.remove", targetType: "ResearchItem", targetId: item.id, meta: {} }, tx);
    return item;
  });
  await tellTeachers(actor, teachersOn(gone), "papers.notifyTakenOff", gone.title);
  return researchRegister(ctx);
}

/* -------------------------------------------------------------------------- */
/* Activities                                                                  */
/* -------------------------------------------------------------------------- */

/** Activity.theme holds a skill, a mark, or the subject of an awareness programme; the last two go out by their own names, as an installed phone reads `theme` by the list of skills. */
const themeAndMark = (stored: string | null) => {
  const mark = (ACTIVITY_MARKS as readonly string[]).includes(stored ?? "") ? (stored as ActivityMark) : null;
  const awareness = (AWARENESS_SUBJECTS as readonly string[]).includes(stored ?? "") ? stored : null;
  return { theme: (mark || awareness ? null : stored) as never, mark, awareness };
};

/** Which activities a person reads: the desk all, a head of department the department's and their own. The quality cell's own reviews are no activity of the register's: they stand on the page of the plan (quality-plan.ts). */
async function activitiesOf(actor: Desk): Promise<{ where: { schoolId: string; kind: { not: string }; OR?: Record<string, unknown>[] }; facultyIds: string[]; departmentIds: string[] }> {
  if (actor.role !== "HOD") return { where: { schoolId: actor.schoolId, kind: { not: QUALITY_REVIEW_KIND } }, facultyIds: [], departmentIds: [] };
  const d = await departmentOf(actor.schoolId, actor.membershipId);
  return { where: { schoolId: actor.schoolId, kind: { not: QUALITY_REVIEW_KIND }, OR: [{ departmentId: { in: d.departmentIds } }, { createdByUserId: actor.userId }] }, ...d };
}

/** The register, newest first: the whole of it, or the academic year asked for. What the councils leave out is counted over the whole of it either way, as a course may run again in another year. `open`: the activity to correct, whose page is sent whatever page was asked. */
export async function listActivities(ctx: ActiveContext, year?: number, page?: number, open?: string) {
  const actor = await iqacActor(ctx, [...DESK_READ, "HOD"]);
  const canEdit = [...DESK_WRITE, "HOD"].includes(actor.role);
  const { where, facultyIds } = await activitiesOf(actor);
  const staff = actor.role === "HOD" ? (await db.membership.findMany({ where: { id: { in: facultyIds }, schoolId: actor.schoolId, status: "ACTIVE", leftAt: null }, orderBy: { user: { name: "asc" } }, select: { id: true, user: { select: { name: true } } } })).map((m) => ({ id: m.id, name: m.user.name })) : undefined;
  const agreements = canEdit ? await db.researchItem.findMany({ where: { schoolId: actor.schoolId, kind: "MOU" }, orderBy: [{ title: "asc" }, { year: "asc" }], select: { id: true, title: true, year: true, endsOn: true } }) : undefined;
  const all = await db.activity.findMany({ where, orderBy: [{ at: "desc" }, { createdAt: "desc" }, { id: "desc" }], select: { id: true, kind: true, title: true, at: true, endsOn: true, participants: true, theme: true, hours: true } });
  const asked = year === undefined ? all : all.filter((a) => academicYearOf(a.at) === year);
  const paging = pagingOf(asked.length, pageWith(asked, open) ?? page);
  const rows = await db.activity.findMany({ where: { schoolId: actor.schoolId, id: { in: rowsOf(asked, paging).map((a) => a.id) } }, orderBy: [{ at: "desc" }, { createdAt: "desc" }, { id: "desc" }], select: RECORD_AND_HOUR });
  // The students of an NSS or NCC unit are read on the unit's own page, with their hours.
  const people = await db.membership.findMany({ where: { schoolId: actor.schoolId, id: { in: [...new Set(rows.filter((a) => !ofUnit(a)).flatMap(namedOn))] } }, select: { id: true, user: { select: { name: true } } } });
  const nameOf = new Map(people.map((p) => [p.id, p.user.name]));
  const closed = await closingOf(actor.schoolId);
  return {
    paging,
    items: rows.map((a) => {
      const { detail, parts } = readDetail(a.detailJson);
      return { id: a.id, kind: a.kind as never, title: a.title, at: a.at, participants: a.participants, staffParticipants: namedOn(a).length, ...themeAndMark(a.theme), departmentId: a.departmentId, fileId: a.fileId, agreementId: a.agreementId, hours: a.hours, endsOn: a.endsOn, detail, version: versionOf(a), ...closed(a), ...(ofUnit(a) ? {} : { people: namedOn(a).flatMap((id) => (nameOf.has(id) ? [{ membershipId: id, name: nameOf.get(id)!, part: parts[id] ?? null }] : [])) }) };
    }),
    canEdit,
    agreements,
    staff,
    coursesNotCounted: coursesByName(all.filter((a) => a.kind === "VALUE_ADDED_COURSE")).leftOut.length,
    trainingsNotCounted: all.filter((a) => a.kind === "FDP" && !longEnough(a)).length,
    years: [...new Set(all.map((a) => academicYearOf(a.at)))].sort((a, b) => b - a),
    notShown: asked.length - paging.to,
  };
}

type UnderAgreement = { agreementId?: string | null; at: string };
/** Whether the activity names an agreement that has not been asked about for this day. */
const namesAnew = (a: UnderAgreement, was: Pick<Recorded, "agreementId" | "at"> | null): boolean => Boolean(a.agreementId) && !(was && was.agreementId === a.agreementId && was.at === a.at);
async function assertAgreement(client: typeof db, schoolId: string, a: UnderAgreement): Promise<void> {
  const agreement = await client.researchItem.findFirst({ where: { id: a.agreementId!, schoolId, kind: "MOU" }, select: { year: true, endsOn: true } });
  if (!agreement) throw new RuleRefusal("iqac.refuseAgreement", 422, undefined, "agreementId");
  if (!agreementInForce(agreement, a.at)) throw new RuleRefusal("iqac.refuseAgreementDay", 422, undefined, "agreementId");
}
/** Asked again under the register's lock, which a change of the agreement's days takes too: neither passes the other. */
const underAgreement = (schoolId: string, a: UnderAgreement, was: Pick<Recorded, "agreementId" | "at"> | null) => async (tx: typeof db) => {
  if (!namesAnew(a, was)) return;
  await lockRegister(tx as ResearchTx, schoolId);
  await assertAgreement(tx, schoolId, a);
};

/** What an activity may say, whether it is new or corrected; `was` is the one that stands, whose people, agreement and department are not asked about again where they stay. Returns the columns that both writes fill alike. */
async function checkedActivity(actor: Desk, input: Omit<z.infer<typeof activitySaveSchema>, "fileId" | "departmentId"> & { departmentId?: string | null }, was: Recorded | null) {
  if (input.kind === "CAPACITY_BUILDING" && !input.theme) throw new RuleRefusal("iqac.refuseTheme", 422, undefined, "theme");
  if (input.kind === "CAPACITY_BUILDING" && input.mark) throw new RuleRefusal("iqac.refuseMark", 422, undefined, "mark");
  if (input.awareness && (input.kind === "CAPACITY_BUILDING" || input.mark)) throw new RuleRefusal("casePapers.refuseAwareness", 422, undefined, "awareness");
  if (input.kind === "VALUE_ADDED_COURSE" && !input.hours) throw new RuleRefusal("iqac.refuseNoHours", 422, undefined, "hours");
  if (input.kind !== "VALUE_ADDED_COURSE" && input.hours) throw new RuleRefusal("iqac.refuseHours", 422, undefined, "hours");
  assertLastDay(input.at, input.endsOn === undefined ? was?.endsOn : input.endsOn);
  if (namesAnew(input, was)) await assertAgreement(db, actor.schoolId, input);
  const ids = [...new Set(input.participantMembershipIds)];
  const found = ids.length ? await db.membership.findMany({ where: { id: { in: ids }, schoolId: actor.schoolId }, select: { id: true } }) : [];
  if (found.length !== ids.length) throw new RuleRefusal("iqac.refuseParticipants", 422, undefined, "participantMembershipIds");
  let departmentId = input.departmentId ?? null;
  if (actor.role === "HOD") {
    const d = await departmentOf(actor.schoolId, actor.membershipId);
    const already = new Set(was ? namedOn(was) : []);
    if (ids.some((id) => !d.facultyIds.includes(id) && !already.has(id))) throw new RuleRefusal("iqac.refuseDepartmentStaff", 422, undefined, "participantMembershipIds");
    if (!(departmentId && d.departmentIds.includes(departmentId))) departmentId = was ? was.departmentId : (d.departmentIds[0] ?? null);
  } else if (departmentId && departmentId !== was?.departmentId && !(await db.department.findFirst({ where: { id: departmentId, schoolId: actor.schoolId }, select: { id: true } }))) throw new RuleRefusal("iqac.refuseDepartment", 422, undefined, "departmentId");
  const before = readDetail(was?.detailJson ?? null).detail;
  const detail = input.detail ?? before;
  // A head count that is sent as it stood was typed by nobody where it was the people named, or the men and the women
  // together: it follows them, so that one taken off is not counted still.
  const follows = was && input.participants === was.participants ? (was.participants === namedOn(was).length ? 0 : was.participants === menAndWomen(before) && menAndWomen(detail) > 0 ? menAndWomen(detail) : null) : null;
  return {
    ids,
    data: {
      kind: input.kind,
      title: input.title,
      at: input.at,
      participants: headCount(follows ?? input.participants, ids.length, detail),
      participantIdsJson: JSON.stringify(ids),
      theme: input.kind === "CAPACITY_BUILDING" ? input.theme : (input.mark ?? input.awareness ?? null),
      hours: input.hours ?? null,
      agreementId: input.agreementId ?? null,
      departmentId,
    },
  };
}

export async function addActivity(ctx: ActiveContext, input: z.infer<typeof activitySaveSchema>) {
  const actor = await iqacActor(ctx, [...DESK_WRITE, "HOD"]);
  const { ids, data } = await checkedActivity(actor, input, null);
  const fileId = await spendFile(actor, input.fileId, "ACTIVITY", input.title);
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await underAgreement(actor.schoolId, input, null)(tx);
    const row = await tx.activity.create({ data: { schoolId: actor.schoolId, ...data, endsOn: input.endsOn ?? null, detailJson: detailToStore(input.detail ?? {}, ids), fileId, createdByUserId: actor.userId }, select: { id: true } });
    await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.activity.add", targetType: "Activity", targetId: row.id, meta: { kind: input.kind, at: input.at } }, tx);
  });
  return listActivities(ctx);
}

/** The activity a person may put right: the desk any, a head of department the department's and their own, as they add them; never one that holds the hours of the NSS or NCC unit's students, which is the unit's page's. */
async function activityToMend(actor: Desk, activityId: string): Promise<Recorded & { createdAt: Date }> {
  const a = await db.activity.findFirst({ where: { ...(await activitiesOf(actor)).where, id: activityId }, select: RECORD_AND_HOUR });
  if (!a) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (ofUnit(a)) throw new RuleRefusal("iqac.refuseUnitActivity", 409);
  return a;
}

/** Correct an activity while the years it was and will be in are open (activity-record.ts). */
export async function updateActivity(ctx: ActiveContext, activityId: string, input: z.infer<typeof activityChangeSchema>) {
  const actor = await iqacActor(ctx, [...DESK_WRITE, "HOD"]);
  const was = await activityToMend(actor, activityId);
  const { ids, data } = await checkedActivity(actor, { ...input, departmentId: input.departmentId === undefined ? was.departmentId : input.departmentId }, was);
  const fileId = input.fileId === undefined ? undefined : await spendFile(actor, input.fileId, "ACTIVITY", input.title);
  await whileOpen(actor.schoolId, was.createdAt, [was.at, input.at], async (tx) => {
    // An audit's findings stand under it on the page of the plan, which shows the audits alone.
    if (isReviewedKind(was.kind) && !isReviewedKind(data.kind) && (await tx.qualityAction.count({ where: { schoolId: actor.schoolId, activityId: was.id } }))) throw new RuleRefusal("qualityPlan.refuseKind", 409, undefined, "kind");
    const fields = await correct(tx, actor.schoolId, was, input.version, { ...data, ...(input.endsOn === undefined ? {} : { endsOn: input.endsOn }), ...(fileId === undefined ? {} : { fileId }), detailJson: detailAfter(input.detail, was.detailJson, ids) });
    if (fields.length) await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.activity.change", targetType: "Activity", targetId: was.id, meta: { kind: data.kind, at: data.at, fields } }, tx);
  }, underAgreement(actor.schoolId, input, was));
  return listActivities(ctx);
}

/** Take off an activity entered wrongly, by whoever may correct it and for as long. One of the NSS or NCC unit is removed on the unit's page, as its students' hours go with it. */
export async function removeActivity(ctx: ActiveContext, activityId: string) {
  const actor = await iqacActor(ctx, [...DESK_WRITE, "HOD"]);
  const a = await activityToMend(actor, activityId);
  await whileOpen(actor.schoolId, a.createdAt, [a.at], (tx) => takeOffRegister(actor, a, "iqac.activity.remove", tx));
  return listActivities(ctx);
}

/* -------------------------------------------------------------------------- */
/* Committees and minutes                                                      */
/* -------------------------------------------------------------------------- */

/** Whoever may open the committees' page: the desk, and a sitting member of the internal or the anti-ragging committee, of any staff role. Without a seat the others are shown no committee. */
const committeeActor = (ctx: ActiveContext) => iqacActor(ctx, COMMITTEE_STAFF_ROLES);

/** A member as the page and the door give one; what is the office's and the head's alone, or a working committee's, is left out elsewhere. */
type CommitteeMemberView = { name: string; role: string; membershipId: string | null; memberId?: string; seat?: string; startsOn?: string | null; termEndsOn?: string | null; confirmed?: boolean; account?: boolean; since?: string | null; version?: string };
/** A committee's own name and order day, as a reader had them before them. */
const committeeVersion = (c: { name: string; orderedOn: string | null }) => iqacHash(JSON.stringify([c.name, c.orderedOn])).slice(0, 24);

/** `all`: the committee whose meetings are asked for to the first. */
export async function listCommittees(ctx: ActiveContext, all?: string) {
  return committeesFor(await committeeActor(ctx), all);
}
async function committeesFor(actor: Desk, all?: string): Promise<z.infer<typeof committeesSchema>> {
  const desk = DESK_READ.includes(actor.role);
  const mine = desk ? null : await committeeSeatsOf(actor);
  const committees = mine?.length === 0 ? [] : await db.committee.findMany({ where: { schoolId: actor.schoolId, ...(mine ? { kind: { in: mine } } : {}) }, orderBy: [{ kind: "asc" }, { termFrom: { sort: "desc", nulls: "last" } }, { name: "asc" }, { id: "asc" }], select: { id: true, kind: true, name: true, orderedOn: true, membersJson: true, termFrom: true, termTo: true, createdAt: true } });
  const { shown, earlier } = await meetingsShown(actor.schoolId, committees.map((c) => c.id), all);
  const rows = committees.map((c) => ({ ...c, meetings: shown.get(c.id) ?? [] }));
  const listed = await listedMembers(actor.schoolId, rows.map((c) => c.id));
  // Names and seats are everybody's; whose account it is, the last day and the confirmation are the office's and the head's.
  const office = actor.role === "ADMIN" || actor.role === "PRINCIPAL";
  const membersOf = (c: (typeof rows)[number]): CommitteeMemberView[] => {
    const list = listed.get(c.id);
    if (!list) return readJsonArray<{ name: string; role: string; membershipId: string | null }>(c.membersJson);
    // No case opens by a seat of these, so its days are for whoever reads the page.
    if (!isCaseCommittee(c.kind)) return list.map((m) => ({ name: m.name, role: m.role, membershipId: m.membershipId, memberId: m.memberId, seat: m.seat, since: m.since, startsOn: m.startsOn, termEndsOn: m.termEndsOn, account: m.membershipId !== null, version: m.version, ...(office && seatIsConfirmed(c.kind) ? { confirmed: m.confirmed } : {}) }));
    return list.map((m) => ({ name: m.name, role: m.role, membershipId: office ? m.membershipId : null, memberId: m.memberId, seat: m.seat, startsOn: m.startsOn, ...(office ? { termEndsOn: m.termEndsOn, confirmed: m.confirmed, account: m.membershipId !== null } : {}) }));
  };
  // What an ICC or an anti-ragging committee decided and its minutes are its members' (committee-members.ts `minutesOf`):
  // everybody else sees that its meetings were held and their dates (TA-304).
  const minutes = await minutesOf(actor);
  // What the rules ask of each and the list does not show: the office's and the head's to mend.
  const [facts, zone] = await Promise.all([collegeFacts(actor.schoolId), zoneOf(actor.schoolId)]);
  const [seats, today] = [await seatsOf(actor.schoolId, rows, zone), todayKey(zone)];
  const rules = new Map(rows.map((c) => [c.id, ruleOf(c.kind, facts)] as const));
  const keeps = (kind: string) => (isCaseCommittee(kind) ? minutes(kind).write : actor.role === "ADMIN" || (actor.role === "IQAC" && kind === "IQAC"));
  const meetingsOf = (c: (typeof rows)[number]) => {
    const reader = { seats: seats.get(c.id) ?? [], rule: rules.get(c.id) ?? null, today, shut: isCaseCommittee(c.kind) && !minutes(c.kind).read, keeps: keeps(c.kind) };
    const called = c.meetings.filter((m) => m.state !== null).map((m) => {
      const { calledOffWhy } = recordOf(m);
      const notReached = sitOn(reader.seats, m.at, today).filter((s) => !s.userId).map((s) => s.name);
      const nobodyTold = whyNobodyTold(reader.seats, m, today);
      return { ...meetingView(m, reader), state: m.state!, ...(reader.shut ? {} : { ...(calledOffWhy ? { calledOffWhy } : {}), ...(nobodyTold ? { noticeOn: null, nobodyTold } : {}), ...(m.state === "CALLED" && notReached.length ? { notReached } : {}) }) };
    });
    const asked = reader.rule?.quorum;
    return {
      meetings: c.meetings.filter((m) => m.state === null).map((m) => meetingView(m, reader)),
      ...(earlier.get(c.id) ? { earlier: earlier.get(c.id) } : {}),
      ...(called.length ? { called } : {}),
      ...(asked && reader.keeps ? { quorumRule: "half" in asked ? { half: true } : { least: asked.least } } : {}),
    };
  };
  const warnings = new Map(
    office
      ? await Promise.all(
          rows.map(async (c) => {
            const members = listed.get(c.id) ?? [];
            const rule = rules.get(c.id);
            const met = c.meetings.filter((m) => m.state === null).map((m) => m.at);
            return [c.id, c.kind === "ICC" ? await iccWarnings(actor.schoolId, members) : rule ? [...(await seatWarnings(actor.schoolId, rule, members)), ...meetingWarnings(rule, met, c.orderedOn ?? dateKeyInZone(c.createdAt, zone), today)] : []] as const;
          }),
        )
      : [],
  );
  const past = desk ? await pastMembers(actor.schoolId, rows.filter((c) => !isCaseCommittee(c.kind) && c.kind !== "STUDENT_COUNCIL").map((c) => c.id)) : new Map<string, never>();
  const missingKinds = office ? kindsAsked(facts).filter((k) => !rows.some((c) => c.kind === k)) : [];
  const seesPortal = rows.some((c) => c.kind === "ICC") && (await keepsPortal(actor));
  const portals = new Map(seesPortal ? await Promise.all(rows.filter((c) => c.kind === "ICC").map(async (c) => [c.id, (await portalEntry(actor.schoolId, c.id))!] as const)) : []);
  return {
    items: rows.map((c) => ({
      id: c.id,
      kind: c.kind as CommitteeKind,
      name: c.name,
      orderedOn: c.orderedOn,
      ...(c.termFrom ? { termFrom: c.termFrom } : {}),
      ...(c.termTo ? { termTo: c.termTo } : {}),
      version: committeeVersion(c),
      members: membersOf(c),
      ...(past.get(c.id)?.length ? { past: past.get(c.id) } : {}),
      ...meetingsOf(c),
      canMinute: keeps(c.kind),
      ...(isCaseCommittee(c.kind) && !minutes(c.kind).read ? { minutesShut: true } : {}),
      ...(warnings.get(c.id)?.length ? { warnings: warnings.get(c.id) } : {}),
      ...(office && c.kind !== "STUDENT_COUNCIL" ? { ruled: c.kind === "ICC" || Boolean(rules.get(c.id)) } : {}),
      ...(office && rules.get(c.id)?.names ? { seatNames: rules.get(c.id)!.names as Record<string, string> } : {}),
      ...(portals.has(c.id) ? { portal: portals.get(c.id) } : {}),
    })),
    canEdit: actor.role === "ADMIN",
    ...(missingKinds.length ? { missingKinds } : {}),
  };
}

export async function saveCommittee(ctx: ActiveContext, input: z.infer<typeof committeeSaveSchema>) {
  const actor = await iqacActor(ctx, ["ADMIN"]);
  // The student council is kept on its own page with its members' accounts (council-notices.ts `saveCouncil`, its one writer):
  // a committee written here names its members as text, which would take away the council's right to post (risks batch 5A).
  if (input.kind === "STUDENT_COUNCIL") throw new RuleRefusal("councilNotices.refuseKeptOnCouncilPage", 422, undefined, "kind");
  await assertOwnMembers(actor.schoolId, input.members);
  await assertOrdered(actor.schoolId, input.orderedOn);
  const id = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    // The same committee sent twice, by a slow page or a second press, is one: the first is on the list already.
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`committee:${actor.schoolId}`}))`;
    const twin = await tx.committee.findFirst({ where: { schoolId: actor.schoolId, kind: input.kind, name: input.name, createdAt: { gte: new Date(Date.now() - SAME_PRESS_MS) } }, select: { id: true } });
    if (twin) return null;
    const c = await tx.committee.create({ data: { schoolId: actor.schoolId, kind: input.kind, name: input.name, orderedOn: input.orderedOn ?? null }, select: { id: true } });
    if (input.members.length) await saveNames(tx, actor, c.id, input.members);
    return c.id;
  });
  if (!id) return listCommittees(ctx);
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.committee.save", targetType: "Committee", targetId: id, meta: { kind: input.kind, members: input.members.length } });
  return listCommittees(ctx);
}

/** An order is given before it is kept: a day to come is a slip of the pen. */
async function assertOrdered(schoolId: string, orderedOn: string | null | undefined): Promise<void> {
  if (orderedOn && orderedOn > todayKey(await zoneOf(schoolId))) throw new RuleRefusal("approvals.refuseAhead", 422, undefined, "orderedOn");
}

/** An account named on the list is of somebody who is at the college now. */
async function assertOwnMembers(schoolId: string, members: readonly { membershipId: string | null }[]): Promise<void> {
  const ids = members.map((m) => m.membershipId).filter((x): x is string => !!x);
  if (ids.length && (await db.membership.count({ where: { id: { in: ids }, schoolId, status: "ACTIVE", leftAt: null } })) !== new Set(ids).size) throw new RuleRefusal("iqac.refuseParticipants", 422, undefined, "members");
}

/** A new name, the day of the order and, from the door, the new list of a committee that works no cases. The members of the two that do are picked and marked as left one at a time. */
export async function changeCommittee(ctx: ActiveContext, committeeId: string, input: z.infer<typeof committeeChangeSchema>) {
  const actor = await iqacActor(ctx, ["ADMIN"]);
  const c = await db.committee.findFirst({ where: { id: committeeId, schoolId: actor.schoolId }, select: { kind: true } });
  if (!c) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (c.kind === "STUDENT_COUNCIL") throw new RuleRefusal("councilNotices.refuseKeptOnCouncilPage", 422, undefined, "kind");
  const { name, members } = input;
  if (members && isCaseCommittee(c.kind)) throw new RuleRefusal("iqac.refuseMembersOneByOne", 422, undefined, "members");
  if (members) await assertOwnMembers(actor.schoolId, members);
  await assertOrdered(actor.schoolId, input.orderedOn);
  const changed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.$queryRaw`SELECT id FROM "Committee" WHERE id = ${committeeId} FOR UPDATE`;
    const was = await tx.committee.findFirst({ where: { id: committeeId, schoolId: actor.schoolId }, select: { id: true, kind: true, name: true, orderedOn: true, membersJson: true, createdAt: true } });
    if (!was) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
    const to = { name, orderedOn: input.orderedOn === undefined ? was.orderedOn : input.orderedOn };
    const same = committeeVersion(was) === committeeVersion(to);
    if (!same && input.version !== undefined && input.version !== committeeVersion(was)) throw new RuleRefusal("iqac.refuseCommitteeChanged", 409);
    if (to.orderedOn !== was.orderedOn) await orderDayOpen(tx, actor.schoolId, was.kind, was);
    if (members) await saveNames(tx, actor, committeeId, members);
    else if (!isCaseCommittee(c.kind)) await takeOverOldList(tx, actor.schoolId, was);
    if (!same) await tx.committee.update({ where: { id: committeeId }, data: to });
    return !same || Boolean(members);
  });
  if (!changed) return listCommittees(ctx);
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.committee.save", targetType: "Committee", targetId: committeeId, meta: { kind: c.kind, ...(members ? { members: members.length } : {}) } });
  return listCommittees(ctx);
}

/**
 * Take away a committee entered twice or by mistake. One that has met stays, with its minutes, until its meetings are
 * removed. The internal and the anti-ragging committee stay as well while anybody is on the list, for good once a member
 * was confirmed, as a hearing names who sat, and while a complaint of its kind has no other committee to go to; the
 * grievance committee stays while a hearing names one of its members, confirmed or not (`mayGo`). The one refusal names
 * all of these, so that it tells nobody that there is a complaint.
 */
export async function removeCommittee(ctx: ActiveContext, committeeId: string) {
  const actor = await iqacActor(ctx, ["ADMIN"]);
  const c = await db.committee.findFirst({ where: { id: committeeId, schoolId: actor.schoolId }, select: { kind: true, name: true } });
  if (!c) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (c.kind === "STUDENT_COUNCIL") throw new RuleRefusal("councilNotices.refuseKeptOnCouncilPage", 422, undefined, "kind");
  const works = isCaseCommittee(c.kind);
  if (works) {
    const alone = (await db.committee.count({ where: { schoolId: actor.schoolId, kind: c.kind } })) === 1;
    if (alone && (await db.grievance.count({ where: { schoolId: actor.schoolId, kind: c.kind === "ICC" ? "HARASSMENT" : "RAGGING" } })) > 0) throw new RuleRefusal("iqac.refuseCommitteeOnRecord", 409);
  }
  const gone = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await mayGo(tx, actor.schoolId, committeeId, c.kind);
    return tx.committee.deleteMany({ where: { id: committeeId, schoolId: actor.schoolId, meetings: { none: {} }, ...(works ? { members: { none: { OR: [{ leftAt: null }, { confirmedAt: { not: null } }] } } } : seatIsConfirmed(c.kind) ? { members: { none: { confirmedAt: { not: null } } } } : {}) } });
  });
  // A member once confirmed has read complaints, and their hearings name who sat.
  if (gone.count === 0) throw new RuleRefusal(seatIsConfirmed(c.kind) ? "iqac.refuseCommitteeOnRecord" : "iqac.refuseCommitteeHasMeetings", 409);
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.committee.remove", targetType: "Committee", targetId: committeeId, meta: { kind: c.kind, name: c.name } });
  return listCommittees(ctx);
}

/* The members of the internal and the anti-ragging committee, one at a time (24 Dec 2026; committee-members.ts) ------- */

/** The office or the principal at a college, also while the quality module is off: a case already open goes on then, and so must marking a member as left. */
async function memberActor(ctx: ActiveContext, role: "ADMIN" | "PRINCIPAL"): Promise<Desk> {
  if (!ctx.schoolId || !ctx.membershipId || ctx.role !== role) throw new AccessError("access.wrongRoleForThisAction");
  await assertCollege(ctx.schoolId);
  return { schoolId: ctx.schoolId, userId: ctx.user.id, role, membershipId: ctx.membershipId };
}

/** One change of a member, written, logged as any change of a committee and told at once to everybody who sits on it, so that nobody can clear or fill the bench unseen. Pressed twice it is logged and told once. */
async function changeMember(actor: Desk, what: "Picked" | "Confirmed" | "Left", work: (tx: Tx) => Promise<string | null>, meta: Record<string, string> = {}): Promise<void> {
  const memberId = await db.$tenantTransaction((raw) => work(raw as unknown as Tx));
  if (!memberId) return;
  const m = await db.committeeMember.findUniqueOrThrow({ where: { id: memberId }, select: { name: true, seat: true, termEndsOn: true, member: { select: { userId: true, status: true, leftAt: true } }, committee: { select: { kind: true, name: true } } } });
  // The days a seat of the grievance committee was confirmed for: its row forgets them when a longer term is entered (tellOfNewMember).
  if (what === "Confirmed" && m.committee.kind === "GRIEVANCE") meta = { ...meta, from: todayKey(await zoneOf(actor.schoolId)), until: m.termEndsOn ?? "" };
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: `iqac.member.${what.toLowerCase()}`, targetType: "CommitteeMember", targetId: memberId, meta: { kind: m.committee.kind, name: m.name, seat: m.seat, ...meta } });
  // A seat that opens no case is told to the one who has it, once; confirmed on the grievance committee, with the page it opens.
  if (!isCaseCommittee(m.committee.kind)) {
    if (m.member?.status === "ACTIVE" && !m.member.leftAt && m.member.userId !== actor.userId) await notify({ userId: m.member.userId, schoolId: actor.schoolId, kind: "SYSTEM", titleKey: what === "Left" ? "iqac.notifySeatEnded" : what === "Confirmed" ? "iqac.notifySeatConfirmed" : "iqac.notifySeatGiven", titleVars: { name: m.committee.name }, ...(what === "Confirmed" ? { url: COMMITTEE_PAGE } : {}) });
    if (what === "Confirmed" && m.committee.kind === "GRIEVANCE") await tellOfNewMember(actor, memberId);
    return;
  }
  const page = "/admin/committees";
  const sitting = await sittingMembers(actor.schoolId, m.committee.kind as CaseCommittee);
  const told = new Map<string, string | undefined>(sitting.map((s) => [s.userId, page]));
  // Whoever is confirmed for a later first day does not sit yet, and hears of it all the same.
  if (what === "Confirmed" && m.member) told.set(m.member.userId, page);
  // With the last member gone nobody sits to hear of it: the principal is told each time, and so is whoever is marked as
  // left while still at the college, for whom that page has shut.
  if (what === "Left") {
    for (const h of await db.membership.findMany({ where: { schoolId: actor.schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null }, select: { userId: true } })) told.set(h.userId, page);
    if (m.member?.status === "ACTIVE" && !m.member.leftAt && !told.has(m.member.userId)) told.set(m.member.userId, undefined);
  }
  // The principal hears that nobody is left; whoever left, only of their own leaving.
  const last = what === "Left" && m.member !== null && sitting.length === 0;
  for (const [userId, url] of told)
    if (userId !== actor.userId) await notify({ userId, schoolId: actor.schoolId, kind: "SYSTEM", titleKey: last && url ? "iqac.notifyLastMemberLeft" : `iqac.notifyMember${what}`, titleVars: { name: m.name }, body: m.committee.name, url });
}

/** The two that work cases go on while the quality module is off; the others are part of it. The council is kept on its own page. */
async function assertMembersKept(schoolId: string, committeeId: string): Promise<void> {
  const c = await db.committee.findFirst({ where: { id: committeeId, schoolId }, select: { kind: true } });
  if (!c) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (c.kind === "STUDENT_COUNCIL") throw new RuleRefusal("councilNotices.refuseKeptOnCouncilPage", 422);
  if (!isCaseCommittee(c.kind)) await assertModuleOn(schoolId, "IQAC");
}

/** The office adds a member: a colleague by account, anybody else by name. */
export async function pickMember(ctx: ActiveContext, committeeId: string, member: CommitteeMemberPick) {
  const actor = await memberActor(ctx, "ADMIN");
  await assertMembersKept(actor.schoolId, committeeId);
  await changeMember(actor, "Picked", async (tx) => (await pick(tx, actor, committeeId, member)).id);
  return committeesFor(actor);
}

/** Of this committee, or refused as unknown: the address names both. */
async function assertMemberOf(schoolId: string, committeeId: string, memberId: string): Promise<void> {
  if (!(await db.committeeMember.findFirst({ where: { id: memberId, committeeId, schoolId }, select: { id: true } }))) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
}

/** The principal's confirmation, from which the seat opens cases. */
export async function confirmMember(ctx: ActiveContext, committeeId: string, memberId: string) {
  const actor = await memberActor(ctx, "PRINCIPAL");
  if (!MEMBER_CONFIRM_OPEN) throw new RuleRefusal("iqac.confirmNotOpen", 409);
  await assertMemberOf(actor.schoolId, committeeId, memberId);
  await changeMember(actor, "Confirmed", async (tx) => ((await confirm(tx, actor, memberId)) ? memberId : null));
  return committeesFor(actor);
}

/** The office marks a member as left; the seat opens nothing from this minute. */
export async function memberLeft(ctx: ActiveContext, committeeId: string, memberId: string) {
  const actor = await memberActor(ctx, "ADMIN");
  await assertMembersKept(actor.schoolId, committeeId);
  await assertMemberOf(actor.schoolId, committeeId, memberId);
  await changeMember(actor, "Left", async (tx) => ((await leave(tx, actor, memberId)) ? memberId : null));
  return committeesFor(actor);
}

/** The office puts a member right, of a committee that works no cases: the seat, the words, the days. */
export async function changeCommitteeMember(ctx: ActiveContext, committeeId: string, memberId: string, input: CommitteeMemberChange) {
  const actor = await memberActor(ctx, "ADMIN");
  await assertMembersKept(actor.schoolId, committeeId);
  await assertMemberOf(actor.schoolId, committeeId, memberId);
  if (await db.$tenantTransaction((raw) => correctMember(raw as unknown as Tx, actor, memberId, input))) await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.member.change", targetType: "CommitteeMember", targetId: memberId, meta: { seat: input.seat } });
  return committeesFor(actor);
}

/** The office takes off a member entered by mistake, of a committee that works no cases. */
export async function removeCommitteeMember(ctx: ActiveContext, committeeId: string, memberId: string) {
  const actor = await memberActor(ctx, "ADMIN");
  await assertMembersKept(actor.schoolId, committeeId);
  await assertMemberOf(actor.schoolId, committeeId, memberId);
  const kind = await db.$tenantTransaction((raw) => takeOff(raw as unknown as Tx, actor, memberId));
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.member.remove", targetType: "CommitteeMember", targetId: memberId, meta: { kind } });
  return committeesFor(actor);
}

/** The colleagues the office's form offers. */
export async function memberChoices(ctx: ActiveContext) {
  const actor = await iqacActor(ctx, ["ADMIN"]);
  return staffToPick(actor.schoolId);
}

/**
 * The committee whose meeting this person may write: the office any, the IQAC its own cell's, a sitting member of the
 * internal or the anti-ragging committee that committee's, which from its first confirmed member is theirs alone
 * (`minutesOf`). To let the office type those minutes without reading them, its role is let through here.
 */
async function committeeToMinute(actor: Desk, committeeId: string) {
  const c = await db.committee.findFirst({ where: { id: committeeId, schoolId: actor.schoolId }, select: { id: true, kind: true, name: true } });
  if (!c) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  const works = isCaseCommittee(c.kind);
  if (works ? (await minutesOf(actor))(c.kind).write : actor.role === "ADMIN" || (actor.role === "IQAC" && c.kind === "IQAC")) return c;
  if (actor.role === "ADMIN") throw new AccessError("iqac.refuseMembersMinutes");
  if (actor.role === "IQAC") throw new AccessError("iqac.refuseOnlyIqacMinutes");
  if (actor.role === "PRINCIPAL") throw new AccessError("access.wrongRoleForThisAction");
  throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
}

/** A meeting goes on record once it was held: the returns and the peer-visit file count these days. */
async function assertHeld(schoolId: string, at: string): Promise<void> {
  if (at > todayKey(await zoneOf(schoolId))) throw new RuleRefusal("approvals.refuseAhead", 422, undefined, "at");
}

/** Minutes of a meeting: the office for any committee, the IQAC for its own cell's, a sitting member for theirs. */
export async function addMeeting(ctx: ActiveContext, committeeId: string, input: z.infer<typeof committeeMeetingSaveSchema>) {
  const actor = await committeeActor(ctx);
  const c = await committeeToMinute(actor, committeeId);
  // The minutes of the two committees are taken only from whoever has just uploaded them: another file's id, sent as their
  // minutes, would open that file to the members and shut it to everybody else.
  if (!input.call) await assertHeld(actor.schoolId, input.at);
  const works = isCaseCommittee(c.kind);
  const title = `${c.name} ${input.at}`;
  const zone = await zoneOf(actor.schoolId);
  if (input.call) return callMeeting(ctx, actor, c, input, zone);
  const known = works ? null : await spendFile(actor, input.minutesFileId, "MINUTES", title);
  const m = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.$queryRaw`SELECT id FROM "Committee" WHERE id = ${committeeId} FOR UPDATE`;
    // Its own notice and agenda are on that one; a second entry would leave it called for good.
    if (await tx.committeeMeeting.findFirst({ where: { committeeId, state: "CALLED", at: input.at }, select: { id: true } })) throw new RuleRefusal("iqac.refuseRecordCalled", 409, undefined, "at");
    const recordJson = recordText(recordAfter({}, input, { ...(await meetingGround(actor.schoolId, committeeId, zone, tx)), at: input.at }));
    const twin = input.minutesFileId ? null : await tx.committeeMeeting.findFirst({ where: { committeeId, state: null, at: input.at, actionTaken: input.actionTaken, recordJson, minutesFileId: null, createdByUserId: actor.userId, createdAt: { gte: new Date(Date.now() - SAME_PRESS_MS) } }, select: { id: true } });
    if (twin) return null;
    const minutesFileId = works && input.minutesFileId ? await takeOwnUpload(actor, input.minutesFileId, { purpose: "MINUTES", title }, tx) : known;
    return tx.committeeMeeting.create({ data: { schoolId: actor.schoolId, committeeId, at: input.at, minutesFileId, actionTaken: input.actionTaken, recordJson, createdByUserId: actor.userId }, select: { id: true } });
  });
  if (!m) return listCommittees(ctx);
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.meeting.add", targetType: "CommitteeMeeting", targetId: m.id, meta: { committee: c.kind, at: input.at } });
  return listCommittees(ctx);
}

/** A meeting to come: one row for a day and hour, and one notice, however often it is pressed. */
async function callMeeting(ctx: ActiveContext, actor: Desk, c: { id: string; kind: string; name: string }, input: z.infer<typeof committeeMeetingSaveSchema>, zone: string) {
  const { row, record, ground } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.$queryRaw`SELECT id FROM "Committee" WHERE id = ${c.id} FOR UPDATE`;
    const ground = await meetingGround(actor.schoolId, c.id, zone, tx);
    const record = recordAfter({}, { time: input.time, place: input.place, agenda: input.agenda }, { ...ground, at: input.at });
    assertCallable(c.kind, input.at, record, ground.today);
    const called = await tx.committeeMeeting.findMany({ where: { committeeId: c.id, state: "CALLED", at: input.at }, select: { recordJson: true } });
    if (called.some((m) => recordOf(m).time === record.time)) return { row: null, record, ground };
    return { row: await tx.committeeMeeting.create({ data: { schoolId: actor.schoolId, committeeId: c.id, at: input.at, state: "CALLED", noticeOn: toldOf(ground.seats, input.at, ground.today, actor.userId).size ? ground.today : null, recordJson: recordText(record), createdByUserId: actor.userId }, select: { id: true } }), record, ground };
  });
  if (row) {
    await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.meeting.call", targetType: "CommitteeMeeting", targetId: row.id, meta: { committee: c.kind, at: input.at } });
    await tellOfMeeting(actor, c, ground.seats, "Called", { at: input.at, record }, ground.today);
  }
  return listCommittees(ctx);
}

/**
 * An ICC's or an anti-ragging committee's minutes that its meeting no longer names. The IQAC is refused such a file only
 * while a meeting names it (iqac-confidential.ts), so its row goes in the same step. Answers the file to delete, if any.
 */
async function dropConfidentialMinutes(tx: Tx, schoolId: string, committeeKind: string, fileId: string | null): Promise<string | null> {
  if (!fileId || !CONFIDENTIAL_COMMITTEES.has(committeeKind)) return null;
  if (await tx.committeeMeeting.findFirst({ where: { schoolId, minutesFileId: fileId }, select: { id: true } })) return null;
  return (await tx.iqacFile.deleteMany({ where: { schoolId, fileId, purpose: "MINUTES" } })).count ? fileId : null;
}

/** The meeting as it stands, held until the step ends: of two people changing it at once, the second must see the first one's minutes, or they stay behind with no meeting naming them. */
async function lockMeeting(tx: Tx, committeeId: string, meetingId: string): Promise<MeetingRow & { createdAt: Date }> {
  const [m] = await tx.$queryRaw<(MeetingRow & { createdAt: Date })[]>`SELECT "id", "at", "state", "noticeOn", "minutesFileId", "actionTaken", "recordJson", "createdAt" FROM "CommitteeMeeting" WHERE "id" = ${meetingId} AND "committeeId" = ${committeeId} FOR UPDATE`;
  if (!m) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  return m;
}

/** Put a meeting right: its day, what was decided, who came, and minutes that came later. The minutes stay when none are sent. One that was called is changed, called off, or recorded as held here. */
export async function changeMeeting(ctx: ActiveContext, committeeId: string, meetingId: string, input: z.infer<typeof committeeMeetingChangeSchema>) {
  const actor = await committeeActor(ctx);
  const c = await committeeToMinute(actor, committeeId);
  if (!(await db.committeeMeeting.findFirst({ where: { id: meetingId, committeeId, schoolId: actor.schoolId }, select: { id: true } }))) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  const zone = await zoneOf(actor.schoolId);
  const works = isCaseCommittee(c.kind);
  const title = `${c.name} ${input.at}`;
  if (input.state === "HELD") await assertHeld(actor.schoolId, input.at);
  const known = works || input.minutesFileId === undefined ? input.minutesFileId : await spendFile(actor, input.minutesFileId, "MINUTES", title);
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    const m = await lockMeeting(tx, committeeId, meetingId);
    const [was, ground] = [recordOf(m), await meetingGround(actor.schoolId, committeeId, zone, tx)];
    const off = input.state === "CALLED_OFF";
    // Called off, the day, the hour and the agenda stay as the members had them.
    const at = off ? m.at : input.at;
    const record = off ? { ...was, ...(input.calledOffWhy ? { calledOffWhy: input.calledOffWhy } : {}) } : recordAfter(was, { ...input, calledOffWhy: undefined }, { ...ground, at });
    const to = { at, state: off ? "CALLED_OFF" : input.state === "HELD" ? null : m.state, minutesFileId: off || known === undefined ? m.minutesFileId : known, actionTaken: off ? m.actionTaken : input.actionTaken, recordJson: recordText(record) };
    // A second press finds everything as it asked.
    if (meetingVersion(m) === meetingVersion(to)) return null;
    if (m.state === "CALLED_OFF") throw new RuleRefusal("iqac.refuseCalledOff", 409);
    if (m.state === null && off) throw new RuleRefusal("iqac.refuseHeldAlready", 409);
    if (input.version !== undefined && input.version !== meetingVersion(m)) throw new RuleRefusal("iqac.refuseMeetingChanged", 409);
    if (to.state === "CALLED") {
      assertCallable(c.kind, at, record, ground.today);
      const tells = m.at !== at || JSON.stringify([was.time, was.place, ...(works ? [] : [was.agenda])]) !== JSON.stringify([record.time, record.place, ...(works ? [] : [record.agenda])]);
      await tx.committeeMeeting.update({ where: { id: meetingId }, data: { ...to, minutesFileId: null, ...(tells ? { noticeOn: toldOf(ground.seats, at, ground.today, actor.userId).size ? ground.today : null } : {}) } });
      return { action: "iqac.meeting.change", at, dropped: null, tell: tells ? { what: "Moved" as const, record, ground } : null };
    }
    if (off) {
      // A member whose account was entered after the call hears of it now.
      const told = toldOf(ground.seats, at, ground.today, actor.userId).size > 0;
      await tx.committeeMeeting.update({ where: { id: meetingId }, data: { ...to, ...(told ? { noticeOn: ground.today } : {}) } });
      return { action: "iqac.meeting.callOff", at, dropped: null, tell: { what: "Off" as const, record, ground } };
    }
    if (at > ground.today) throw new RuleRefusal("approvals.refuseAhead", 422, undefined, "at");
    if (m.state === null && m.at !== at) await meetingDaysOpen(tx, actor.schoolId, c.kind, [m.at, at], m.createdAt);
    // Fresh from whoever sends them, as in addMeeting; the minutes already there may be named again.
    const minutesFileId = works && known && known !== m.minutesFileId ? await takeOwnUpload(actor, known, { purpose: "MINUTES", title }, tx) : known;
    await tx.committeeMeeting.update({ where: { id: meetingId }, data: { at, state: null, minutesFileId, actionTaken: input.actionTaken, recordJson: to.recordJson } });
    const dropped = minutesFileId === undefined || minutesFileId === m.minutesFileId ? null : await dropConfidentialMinutes(tx, actor.schoolId, c.kind, m.minutesFileId);
    return { action: m.state === null ? "iqac.meeting.change" : "iqac.meeting.add", at, dropped, tell: null };
  });
  if (!done) return listCommittees(ctx);
  const { dropped } = done;
  // Its row is gone, so nobody reads it any more; a failure here must not take the change, or its new minutes, back.
  if (dropped) await deleteStoredFile(dropped).catch(() => {});
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: done.action, targetType: "CommitteeMeeting", targetId: meetingId, meta: { committee: c.kind, at: done.at } });
  if (done.tell) await tellOfMeeting(actor, c, done.tell.ground.seats, done.tell.what, { at: done.at, record: done.tell.record }, done.tell.ground.today);
  return listCommittees(ctx);
}

/** Take away a meeting entered twice or by mistake. One that is called is called off instead, as its members have the notice. */
export async function removeMeeting(ctx: ActiveContext, committeeId: string, meetingId: string) {
  const actor = await committeeActor(ctx);
  const c = await committeeToMinute(actor, committeeId);
  const { at, dropped } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    const m = await lockMeeting(tx, committeeId, meetingId);
    if (m.state === "CALLED") throw new RuleRefusal("iqac.refuseRemoveCalled", 409);
    if (m.state === null) await meetingDaysOpen(tx, actor.schoolId, c.kind, [m.at], m.createdAt);
    await tx.committeeMeeting.delete({ where: { id: meetingId } });
    return { at: m.at, dropped: await dropConfidentialMinutes(tx, actor.schoolId, c.kind, m.minutesFileId) };
  });
  if (dropped) await deleteStoredFile(dropped).catch(() => {});
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.meeting.remove", targetType: "CommitteeMeeting", targetId: meetingId, meta: { committee: c.kind, at } });
  return listCommittees(ctx);
}

/* -------------------------------------------------------------------------- */
/* Surveys                                                                     */
/* -------------------------------------------------------------------------- */

const ANONYMOUS = (kind: string) => kind !== "COURSE_FEEDBACK";
/** Who answers each kind: an EMPLOYER's form is transcribed by the desk. */
const RESPONDENT_ROLE: Record<SurveyKind, Role | null> = { SSS: "STUDENT", COURSE_FEEDBACK: "STUDENT", EXIT: "STUDENT", ALUMNI: "ALUMNUS", PARENT: "PARENT", TEACHER: "FACULTY", EMPLOYER: null, RAGGING: "STUDENT" };
/** What the quality desk runs, reads and counts: every survey but the first-years' on ragging, which the anti-ragging committee has (ragging-surveys.ts). */
export const AT_THE_DESK = { kind: { not: "RAGGING" } } as const;

export function statusOf(s: { opensOn: string; closesOn: string; closedAt: Date | null }, today: string): "UPCOMING" | "OPEN" | "CLOSED" {
  if (s.closedAt || s.closesOn < today) return "CLOSED";
  return s.opensOn > today ? "UPCOMING" : "OPEN";
}

export const SURVEY_SELECT = { id: true, kind: true, title: true, opensOn: true, closesOn: true, offeringId: true, closedAt: true, openedNoticeAt: true, remindedAt: true, salt: true, schoolId: true, questionsJson: true, _count: { select: { responses: { where: COUNTED_ANSWERS } } }, atr: { select: { publishedAt: true, text: true, fileId: true } } } as const;
export type SurveyRow = { id: string; kind: string; title: string; opensOn: string; closesOn: string; offeringId: string | null; closedAt: Date | null; openedNoticeAt: Date | null; remindedAt: Date | null; salt: string; schoolId: string; questionsJson: string; _count: { responses: number }; atr: { publishedAt: Date | null; text: string; fileId: string | null } | null };

/** The version of a survey's title and days, sent back with a correction (iqac-surveys.ts changeSurvey). */
export const surveyVersion = (s: { title: string; opensOn: string; closesOn: string }): string => iqacHash(JSON.stringify([s.title, s.opensOn, s.closesOn])).slice(0, 24);

/** One survey for the quality desk, whose lists hold no later kind (AT_THE_DESK). */
export function surveyView(s: SurveyRow, today: string) {
  return { id: s.id, kind: s.kind as DeskSurveyKind, title: s.title, opensOn: s.opensOn, closesOn: s.closesOn, offeringId: s.offeringId, status: statusOf(s, today), responses: s._count.responses, anonymous: ANONYMOUS(s.kind), atrPublishedAt: s.atr?.publishedAt?.toISOString() ?? null, version: surveyVersion(s), toldAt: s.openedNoticeAt?.toISOString() ?? null, remindedAt: s.remindedAt?.toISOString() ?? null };
}

/** The last year of the programme, by the seat's own year of study: a lateral entrant's seat starts at the second year, so the year of entry would tell it wrong. */
export const inLastYear = (seat: { yearOfStudy: number; programme: { durationYears: number } }) => seat.yearOfStudy >= seat.programme.durationYears;

/**
 * The exit survey was offered to every student before 23 December 2026. Their answers are anonymous, so which of them
 * came from an earlier year can be told only while the survey still has its salt: asked once, just before the close
 * wipes it, and kept as a mark on the answer that names nobody.
 */
async function setAsideEarlierYears(s: { id: string; schoolId: string; kind: string; salt: string }): Promise<void> {
  if (s.kind !== "EXIT" || !s.salt) return;
  await forSchool(s.schoolId, async () => {
    const hashes = await earlierYearHashes(s);
    if (hashes.length) await db.surveyResponse.updateMany({ where: { surveyId: s.id, schoolId: s.schoolId, respondentHash: { in: hashes } }, data: { source: NOT_LAST_YEAR } });
  });
}
async function earlierYearHashes(s: { id: string; schoolId: string; salt: string }): Promise<string[]> {
  const seats = await db.studentProgramme.findMany({ where: { schoolId: s.schoolId }, select: { studentMembershipId: true, yearOfStudy: true, programme: { select: { durationYears: true } } } });
  return seats.filter((x) => !inLastYear(x)).map((x) => respondentHash(s.id, x.studentMembershipId, s.salt));
}

/** How many of an exit survey's answers are left out as an earlier year's, or will be when it closes: a number alone, so that the desk knows why its count drops. */
async function leftOutOf(s: SurveyRow): Promise<{ leftOut?: number }> {
  if (s.kind !== "EXIT") return {};
  const earlier = s.closedAt || !s.salt ? { source: NOT_LAST_YEAR } : { respondentHash: { in: await earlierYearHashes(s) } };
  const leftOut = await db.surveyResponse.count({ where: { surveyId: s.id, ...earlier } });
  return leftOut > 0 ? { leftOut } : {};
}

/**
 * A survey past its closing date is closed the way the button closes it (TA-306): closedAt set and the salt
 * wiped, so its answers cannot be matched to people afterwards even with the database and the key. Run by
 * the nightly accounts:tidy (jobs.ts) and on the desk's first read of the college's surveys, so the wipe
 * does not wait for somebody to press Close on a survey the list already shows as closed.
 */
export async function closeLapsedSurveys(now: Date = new Date(), scope: { schoolIds?: string[]; surveyIds?: string[] } = {}): Promise<number> {
  // UTC's tomorrow bounds every zone's today; each candidate is then held to its own college's day.
  const rows = await db.survey.findMany({ where: { closedAt: null, closesOn: { lt: addDaysToKey(todayKey("UTC", now), 1) }, ...(scope.schoolIds ? { schoolId: { in: scope.schoolIds } } : {}), ...(scope.surveyIds ? { id: { in: scope.surveyIds } } : {}) }, select: { id: true, schoolId: true, closesOn: true, kind: true, salt: true } });
  const today = new Map<string, string>();
  let closed = 0;
  for (const r of rows) {
    if (!today.has(r.schoolId)) today.set(r.schoolId, todayKey(await zoneOf(r.schoolId), now));
    if (r.closesOn >= today.get(r.schoolId)!) continue;
    await setAsideEarlierYears(r);
    const done = await db.survey.updateMany({ where: { id: r.id, closedAt: null }, data: { closedAt: now, salt: "" } });
    if (done.count === 1) {
      closed += 1;
      await audit({ schoolId: r.schoolId, actorUserId: null, action: "iqac.survey.close", targetType: "Survey", targetId: r.id, meta: { lapsed: true } });
    }
  }
  return closed;
}

const SURVEYS_LISTED = 200;
export async function listSurveys(ctx: ActiveContext, page = 1) {
  const desk = await iqacActor(ctx, DESK_READ);
  await closeLapsedSurveys(new Date(), { schoolIds: [desk.schoolId] });
  const today = todayKey(await zoneOf(desk.schoolId));
  const before = (page - 1) * SURVEYS_LISTED;
  const [all, rows] = await Promise.all([db.survey.count({ where: { schoolId: desk.schoolId, ...AT_THE_DESK } }), db.survey.findMany({ where: { schoolId: desk.schoolId, ...AT_THE_DESK }, orderBy: [{ opensOn: "desc" }, { createdAt: "desc" }, { id: "desc" }], skip: before, take: SURVEYS_LISTED, select: SURVEY_SELECT })]);
  return { items: await Promise.all(rows.map(async (s) => ({ ...surveyView(s, today), ...(await leftOutOf(s)) }))), canEdit: DESK_WRITE.includes(desk.role), notShown: Math.max(0, all - before - rows.length) };
}

/** Course feedback that is open or about to open. */
export const FEEDBACK_NOT_OVER = (today: string) => ({ kind: "COURSE_FEEDBACK", closedAt: null, closesOn: { gte: today } });
/** Surveys of a college are opened one after the other, one course's or a whole term's, so that no course is asked twice at once. */
export async function lockSurveyOpening(tx: Tx, schoolId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`survey-open:${schoolId}`}))`;
}

export async function createSurvey(ctx: ActiveContext, input: z.infer<typeof surveySaveSchema>) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  // NO KEY, NO ANONYMOUS SURVEY (G4-3, risks batch 5 Oct 2026; 08's recommended option). Without FEES_SECRET_KEY the
  // respondent hash is keyed on the survey's salt alone, which sits in the same row: anyone with the database could
  // hash each member against it until the survey closes and match answers to people. Opening one is refused with a
  // sentence; a survey already open keeps the salt-only hash it was opened with (respondentHash) until it closes.
  if (ANONYMOUS(input.kind) && !readFeesSecretKey().ok) throw new RuleRefusal("riskDecisions.refuseSurveyNoKey", 409);
  if (input.closesOn < input.opensOn) throw new RuleRefusal("iqac.refuseSurveyDays", 422, undefined, "closesOn");
  if (input.kind === "COURSE_FEEDBACK") {
    if (!input.offeringId) throw new RuleRefusal("iqac.refuseOffering", 422, undefined, "offeringId");
    const o = await db.courseOffering.findFirst({ where: { id: input.offeringId, schoolId: desk.schoolId }, select: { id: true } });
    if (!o) throw new RuleRefusal("iqac.refuseOffering", 422, undefined, "offeringId");
  }
  // One that is over when it is opened would be closed for good at the next look (closeLapsedSurveys).
  const today = todayKey(await zoneOf(desk.schoolId));
  if (input.closesOn < today) throw new RuleRefusal("surveyDesk.refusePast", 422, undefined, "closesOn");
  const facts = { kind: input.kind, title: input.title, opensOn: input.opensOn, closesOn: input.closesOn, offeringId: input.kind === "COURSE_FEEDBACK" ? input.offeringId : null };
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockSurveyOpening(tx, desk.schoolId);
    // A button pressed twice opens one survey: two would ask everybody twice.
    if (await tx.survey.findFirst({ where: { schoolId: desk.schoolId, ...facts, closedAt: null, createdByUserId: desk.userId, createdAt: { gte: new Date(Date.now() - SAME_PRESS_MS) } }, select: { id: true } })) return;
    // One course is asked about in one survey at a time, as for a whole term (openTermFeedback).
    const open = facts.offeringId ? await tx.survey.findFirst({ where: { schoolId: desk.schoolId, offeringId: facts.offeringId, ...FEEDBACK_NOT_OVER(today) }, orderBy: [{ closesOn: "desc" }, { id: "asc" }], select: { title: true, closesOn: true } }) : null;
    if (open) throw new RuleRefusal("surveyDesk.refuseCourseOpen", 409, { title: open.title, date: isoToDisplayDate(open.closesOn) }, "offeringId");
    const s = await tx.survey.create({ data: { schoolId: desk.schoolId, ...facts, termId: input.termId, questionsJson: JSON.stringify(SURVEY_QUESTIONS[input.kind]), salt: randomBytes(16).toString("hex"), createdByUserId: desk.userId }, select: { id: true } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.survey.open", targetType: "Survey", targetId: s.id, meta: { kind: input.kind, closesOn: input.closesOn } }, tx);
  });
  return listSurveys(ctx);
}

/** Close a survey now; the salt is wiped, so no answer can be matched to a person afterwards even with the database in hand. */
export async function closeSurvey(ctx: ActiveContext, surveyId: string) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  const s = await db.survey.findFirst({ where: { id: surveyId, schoolId: desk.schoolId, ...AT_THE_DESK }, select: { id: true, schoolId: true, kind: true, salt: true, closedAt: true } });
  if (!s) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (!s.closedAt) {
    await setAsideEarlierYears(s);
    const done = await db.survey.updateMany({ where: { id: surveyId, closedAt: null }, data: { closedAt: new Date(), salt: "" } });
    if (done.count === 1) await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.survey.close", targetType: "Survey", targetId: surveyId, meta: {} });
  }
  return listSurveys(ctx);
}

/**
 * The college's own working days from a day on (G4-17, risks batch 5 Oct 2026): its teaching week and the closing
 * holidays of the next year, for the grievance limit and any other count of working days (iqac-rules.ts addWorkingDays).
 */
export async function workingCalendar(schoolId: string, fromKey: string): Promise<WorkingCalendar> {
  const [school, spans] = await Promise.all([db.school.findUnique({ where: { id: schoolId }, select: { teachingDays: true } }), listHolidays(schoolId, { fromKey, toKey: addDaysToKey(fromKey, 366) })]);
  return { teachingDays: parseTeachingDays(school?.teachingDays), closed: closedDayKeys(spans) };
}

/**
 * The respondent's hash: HMAC-SHA256 of the survey and the membership under
 * a key derived from the operator's FEES_SECRET_KEY (kept out of the
 * database) and the survey's own salt. With the key absent (a development
 * machine), the salt alone, which is wiped at close.
 */
export function respondentHash(surveyId: string, membershipId: string, salt: string): string {
  const read = readFeesSecretKey();
  const key = read.ok ? Buffer.from(hkdfSync("sha256", read.key, Buffer.from(salt || "closed"), Buffer.from("iqac-respondent"), 32)) : Buffer.from(salt || "closed");
  return createHmac("sha256", key).update(`${surveyId}:${membershipId}`).digest("hex");
}

/** Who may read a survey's aggregates: the desk always; for course feedback, the offering's own teacher and the department's HOD. */
async function mayReadResults(ctx: ActiveContext, survey: { kind: string; offeringId: string | null }): Promise<Desk> {
  const actor = await iqacActor(ctx, [...DESK_READ, ...TEACHERS]);
  if (DESK_READ.includes(actor.role)) return actor;
  if (survey.kind !== "COURSE_FEEDBACK" || !survey.offeringId) throw new AccessError("access.wrongRoleForThisAction");
  const o = await db.courseOffering.findFirst({ where: { id: survey.offeringId, schoolId: actor.schoolId }, select: { facultyMembershipId: true } });
  if (o?.facultyMembershipId === actor.membershipId) return actor;
  if (actor.role === "HOD" && o?.facultyMembershipId && (await departmentOf(actor.schoolId, actor.membershipId)).facultyIds.includes(o.facultyMembershipId)) return actor;
  throw new AccessError("access.wrongRoleForThisAction");
}

export async function surveyResults(ctx: ActiveContext, surveyId: string) {
  if (!ctx.schoolId) throw new AccessError("access.wrongRoleForThisAction");
  const pre = await db.survey.findFirst({ where: { id: surveyId, schoolId: ctx.schoolId, ...AT_THE_DESK }, select: { kind: true, offeringId: true } });
  if (!pre) {
    await iqacActor(ctx, [...DESK_READ, ...TEACHERS]);
    throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  }
  const actor = await mayReadResults(ctx, pre);
  const t = await getT();
  await closeLapsedSurveys(new Date(), { schoolIds: [actor.schoolId], surveyIds: [surveyId] });
  const s = (await db.survey.findFirst({ where: { id: surveyId, schoolId: actor.schoolId }, select: SURVEY_SELECT }))!;
  const today = todayKey(await zoneOf(actor.schoolId));
  const responses = await db.surveyResponse.findMany({ where: { surveyId, ...COUNTED_ANSWERS }, select: { answersJson: true } });
  const answers = responses.map((r) => JSON.parse(r.answersJson) as Record<string, number>);
  // Totals only once the survey is CLOSED (TA-072), as the predictor's SSS mean already is (iqac-facts.ts, S-17): an
  // open survey's figures move answer by answer, and two readings one response apart give that respondent's answers.
  const suppressed = answers.length < SURVEY_MIN_RESPONSES || statusOf(s, today) !== "CLOSED";
  const questions = readJsonArray<string>(s.questionsJson);
  const agg = aggregate(questions, suppressed ? [] : answers);
  return {
    survey: { ...surveyView(s, today), ...(await leftOutOf(s)) },
    questions: agg.map((q) => ({ code: q.code, label: questionLabel(t, s.kind, q.code), mean: q.mean, counts: q.counts })),
    overall: suppressed ? null : overallMean(answers),
    suppressed,
    // A report not published yet is the desk's draft, and no teacher's to read.
    atr: s.atr && (s.atr.publishedAt || DESK_READ.includes(actor.role)) ? { text: s.atr.text, fileId: s.atr.fileId, publishedAt: s.atr.publishedAt?.toISOString() ?? null } : null,
  };
}

export function questionLabel(t: Translate, kind: string, code: string): string {
  return kind === "SSS" ? t(`iqac.sss.${code}` as TranslationKey) : t(`iqac.q.${code}` as TranslationKey);
}

/** The action-taken report on a survey; `publish` shows it to everyone the survey asked. */
export async function saveActionTaken(ctx: ActiveContext, surveyId: string, input: z.infer<typeof actionTakenSaveSchema>) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  const s = await db.survey.findFirst({ where: { id: surveyId, schoolId: desk.schoolId, ...AT_THE_DESK }, select: { id: true, title: true } });
  if (!s) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  const fileId = await spendFile(desk, input.fileId, "ATR", s.title);
  // A later save keeps the file unless a new one is sent, and a report already published keeps its first date (TA-308).
  const before = await db.actionTakenReport.findUnique({ where: { surveyId }, select: { publishedAt: true } });
  const data = { text: input.text, ...(fileId ? { fileId } : {}), publishedAt: input.publish ? (before?.publishedAt ?? new Date()) : null };
  const row = await db.actionTakenReport.upsert({ where: { surveyId }, create: { schoolId: desk.schoolId, surveyId, createdByUserId: desk.userId, ...data }, update: data, select: { id: true } });
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: input.publish ? "iqac.atr.publish" : "iqac.atr.save", targetType: "ActionTakenReport", targetId: row.id, meta: { surveyId } });
  return surveyResults(ctx, surveyId);
}

/** The mark of an answer typed in from paper, where a person's own carries the hash of who gave it. */
export const PAPER = "paper_";
/** Paper answers are typed, corrected and taken back while the survey runs and not after: a closed one's averages stand. Read under the survey's lock, so that a close cannot pass it. */
export async function openToPaper(tx: Tx, schoolId: string, surveyId: string, today: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Survey" WHERE id = ${surveyId} AND "schoolId" = ${schoolId} FOR UPDATE`;
  const s = await tx.survey.findFirst({ where: { id: surveyId, schoolId }, select: { opensOn: true, closesOn: true, closedAt: true } });
  if (!s) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  const status = statusOf(s, today);
  if (status !== "OPEN") throw new RuleRefusal(status === "CLOSED" ? "surveyDesk.refusePaperClosed" : "surveyDesk.refusePaperEarly", 409);
}

/** An employer's (or any paper) form, typed in by the desk: a response of its own, with where it came from. */
export async function transcribeResponse(ctx: ActiveContext, surveyId: string, input: { answers: Record<string, number>; source: string }) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  const s = await db.survey.findFirst({ where: { id: surveyId, schoolId: desk.schoolId, ...AT_THE_DESK }, select: SURVEY_SELECT });
  if (!s) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (s.kind !== "EMPLOYER" && s.kind !== "PARENT") throw new RuleRefusal("iqac.refuseTranscribe", 422);
  const answers = checkedAnswers(readJsonArray<string>(s.questionsJson), input.answers);
  const today = todayKey(await zoneOf(desk.schoolId));
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await openToPaper(tx, desk.schoolId, surveyId, today);
    await tx.surveyResponse.create({ data: { schoolId: desk.schoolId, surveyId, respondentHash: `${PAPER}${randomBytes(12).toString("hex")}`, answersJson: JSON.stringify(answers), source: input.source } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.survey.transcribe", targetType: "Survey", targetId: surveyId, meta: { kind: s.kind } }, tx);
  });
  return surveyResults(ctx, surveyId);
}

export function checkedAnswers(questions: string[], answers: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const q of questions) {
    const v = answers[q];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 4) throw new RuleRefusal("iqac.refuseAnswers", 422, undefined, "answers");
    out[q] = v;
  }
  return out;
}

/**
 * The offering's INDIRECT attainment, for the academics builder's
 * `attainmentForOffering`: the mean answer to "the course met its stated
 * outcomes" across the offering's course-feedback surveys, on NBA's
 * three-level scale (0–4 × ¾). Null with fewer than SURVEY_MIN_RESPONSES.
 * Only CLOSED surveys count (TA-072, as surveyResults): the teacher reads this
 * in the course file, and a mean that moved answer by answer would give each
 * student's answer to two readings one response apart.
 */
export async function indirectAttainment(offeringId: string): Promise<{ level: number | null; mean: number | null; responses: number }> {
  const rows = await db.survey.findMany({ where: { offeringId, kind: "COURSE_FEEDBACK" }, select: { id: true, schoolId: true, opensOn: true, closesOn: true, closedAt: true } });
  const first = rows[0];
  const today = first ? todayKey(await zoneOf(first.schoolId)) : "";
  const surveys = rows.filter((s) => statusOf(s, today) === "CLOSED");
  const responses = surveys.length ? await db.surveyResponse.findMany({ where: { surveyId: { in: surveys.map((s) => s.id) } }, select: { answersJson: true } }) : [];
  const values = responses.map((r) => (JSON.parse(r.answersJson) as Record<string, number>).OUTCOMES).filter((v): v is number => typeof v === "number");
  if (values.length < SURVEY_MIN_RESPONSES) return { level: null, mean: null, responses: values.length };
  const mean = round2(values.reduce((a, b) => a + b, 0) / values.length);
  return { level: round2((mean * 3) / 4), mean, responses: values.length };
}

/**
 * The academics module's seam (academics-coursefile.ts `indirectAttainment`):
 * the course-exit level for each course outcome of an offering. The course
 * feedback asks once whether the course met its stated outcomes, so every
 * outcome of the course takes the offering's one indirect level; an empty map
 * below five answers, which leaves the attainment direct-only.
 */
export async function indirectLevelsByOutcome(offeringId: string): Promise<Map<string, number>> {
  const { level } = await indirectAttainment(offeringId);
  if (level === null) return new Map();
  const o = await db.courseOffering.findUnique({ where: { id: offeringId }, select: { course: { select: { outcomes: true } } } });
  const outcomes = readJsonArray<{ code?: string }>(o?.course.outcomes).map((x) => x.code).filter((c): c is string => !!c);
  return new Map(outcomes.map((code) => [code, level]));
}

/* -------------------------------------------------------------------------- */
/* The respondent's side: the student's voice                                   */
/* -------------------------------------------------------------------------- */

const VOICE_ROLES: readonly Role[] = ["STUDENT", "ALUMNUS", "FACULTY", "HOD"];

async function eligibleSurveys(actor: Desk, today: string): Promise<SurveyRow[]> {
  const kinds: SurveyKind[] = actor.role === "STUDENT" ? ["SSS", "EXIT", "COURSE_FEEDBACK", "RAGGING"] : actor.role === "ALUMNUS" ? ["ALUMNI"] : ["TEACHER"];
  const rows = await db.survey.findMany({ where: { schoolId: actor.schoolId, kind: { in: kinds }, opensOn: { lte: today }, closesOn: { gte: today }, closedAt: null }, orderBy: { closesOn: "asc" }, select: SURVEY_SELECT });
  if (actor.role !== "STUDENT") return rows;
  const offerings = rows.filter((s) => s.kind === "COURSE_FEEDBACK" && s.offeringId).map((s) => s.offeringId!);
  // A current registration only: a student who DROPPED the course neither sees nor answers its feedback (owner's item 14).
  const mine = offerings.length ? new Set((await db.courseRegistration.findMany({ where: { studentMembershipId: actor.membershipId, offeringId: { in: offerings }, status: "REGISTERED" }, select: { offeringId: true } })).map((r) => r.offeringId)) : new Set<string>();
  // The exit survey is the outgoing batch's: a student in the last year of the programme, not one who has left it early.
  const seat = rows.some((s) => s.kind === "EXIT") ? await db.studentProgramme.findUnique({ where: { studentMembershipId: actor.membershipId }, select: { yearOfStudy: true, status: true, programme: { select: { durationYears: true } } } }) : null;
  const leaving = seat !== null && seat.status !== "EXITED" && inLastYear(seat);
  const fresher = rows.some((s) => s.kind === "RAGGING") && (await freshersHere(actor.schoolId, new Date(), [actor.membershipId])).has(actor.membershipId);
  return rows.filter((s) => (s.kind === "RAGGING" ? fresher : s.kind === "EXIT" ? leaving : s.kind !== "COURSE_FEEDBACK" || (s.offeringId && mine.has(s.offeringId))));
}

export async function myVoice(ctx: ActiveContext): Promise<Voice> {
  if (ctx.role === "PARENT") return parentVoice(ctx);
  return voiceOf(await iqacActor(ctx, VOICE_ROLES));
}

/** The surveys open to this person and the complaints they made: a student's of every kind, a member of staff's of harassment and ragging. */
async function voiceOf(actor: Desk): Promise<Voice> {
  const t = await getT();
  const zone = await zoneOf(actor.schoolId);
  const now = new Date();
  const surveys = VOICE_ROLES.includes(actor.role) ? await eligibleSurveys(actor, todayKey(zone, now)) : [];
  const hashes = surveys.map((s) => respondentHash(s.id, actor.membershipId, s.salt));
  const answered = new Set((await db.surveyResponse.findMany({ where: { surveyId: { in: surveys.map((s) => s.id) }, respondentHash: { in: hashes } }, select: { surveyId: true } })).map((r) => r.surveyId));
  const files = actor.role !== "ALUMNUS";
  const grievances = files ? await db.grievance.findMany({ where: { byMembershipId: actor.membershipId }, orderBy: { filedAt: "desc" }, select: { ...HEAD, text: true, steps: STEPS_READ } }) : [];
  const accounts = await accountsOf(grievances.map((g) => g.by?.userId));
  const [benches, sat] = [await benchesOf(actor.schoolId, grievances, now), await satNames(actor.schoolId, grievances.flatMap((g) => g.steps))];
  const times = files ? await ownTimes({ schoolId: actor.schoolId, zone, now }, actor.membershipId) : new Map<string, never>();
  const view = <K extends SurveyKind>(s: SurveyRow) => ({ id: s.id, kind: s.kind as K, title: s.title, closesOn: s.closesOn, answered: answered.has(s.id), questions: readJsonArray<string>(s.questionsJson).map((code) => ({ code, label: questionLabel(t, s.kind, code) })) });
  const later = (s: SurveyRow) => (LATER_SURVEY_KINDS as readonly string[]).includes(s.kind);
  return {
    surveys: surveys.filter((s) => !later(s)).map((s) => view<DeskSurveyKind>(s)),
    ...(surveys.some(later) ? { moreSurveys: surveys.filter(later).map((s) => view<LaterSurveyKind>(s)) } : {}),
    grievances: grievances.flatMap((g) => {
      const at = times.get(g.id);
      // Harassment and ragging stand on the page as cases, with the steps of a case.
      const more = isComplaintKind(g.kind) ? {} : { ...stepsOf(g, g.steps, accounts, { zone, now, for: "STUDENT", bench: benches.get(g.id), sat }), about: { asked: g.againstIdsJson !== null, membershipIds: againstOf(g) } };
      return at ? [{ id: g.id, ...sentKind(g.kind), text: g.text, status: statusSent(g.status) as never, filedAt: g.filedAt.toISOString(), filedOn: todayKey(zone, g.filedAt), dueOn: at.dueOn, overdue: at.late, response: g.response, escalatedAt: g.escalatedAt?.toISOString() ?? null, ...more }] : [];
    }),
    canFileGrievance: actor.role === "STUDENT",
    ...(actor.role === "STUDENT" ? { ombudsperson: (await ombudspersonOf(actor.schoolId)).ombudsperson, aboutPeople: await peopleAsked(actor.schoolId, actor, now) } : {}),
  };
}

/** Why an answer was not taken: this person's stands already, or the survey was removed while they answered (iqac-surveys.ts removeSurvey). */
const refusedAnswer = (error: unknown): Error => ((error as { code?: string } | null)?.code === "P2003" ? new AccessError("iqac.refuseNotYourSurvey", "NOT_FOUND") : new RuleRefusal("iqac.refuseAnswered", 409));

/** One answer per person per survey; an anonymous survey stores no membership id at all. */
export async function answerSurvey(ctx: ActiveContext, surveyId: string, answers: Record<string, number>) {
  if (ctx.role === "PARENT") return answerAsParent(ctx, surveyId, answers);
  const actor = await iqacActor(ctx, VOICE_ROLES);
  const today = todayKey(await zoneOf(actor.schoolId));
  const survey = (await eligibleSurveys(actor, today)).find((s) => s.id === surveyId);
  if (!survey) throw new AccessError("iqac.refuseNotYourSurvey", "NOT_FOUND");
  const role = RESPONDENT_ROLE[survey.kind as SurveyKind];
  if (role && role !== actor.role && !(role === "FACULTY" && actor.role === "HOD")) throw new AccessError("iqac.refuseNotYourSurvey", "NOT_FOUND");
  const clean = checkedAnswers(readJsonArray<string>(survey.questionsJson), answers);
  const hash = respondentHash(survey.id, actor.membershipId, survey.salt);
  try {
    await db.surveyResponse.create({ data: { schoolId: actor.schoolId, surveyId, respondentHash: hash, respondentMembershipId: ANONYMOUS(survey.kind) ? null : actor.membershipId, answersJson: JSON.stringify(clean) } });
  } catch (error) {
    throw refusedAnswer(error);
  }
  // No audit row names the respondent of an anonymous survey: the log would undo the anonymity.
  if (!ANONYMOUS(survey.kind)) await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.survey.answer", targetType: "Survey", targetId: surveyId, meta: {} });
  return myVoice(ctx);
}

/* -------------------------------------------------------------------------- */
/* The parents' and the employers' voice (G-5, 4 Oct 2026)                      */
/* -------------------------------------------------------------------------- */

/**
 * PARENT and EMPLOYER were survey kinds nobody could answer: the voice doors
 * took students, alumni and faculty, and both kinds were "transcribed by the
 * desk". Now a guardian answers the open PARENT surveys of each college or
 * school a child of theirs is at, through the same voice doors (a guardian
 * belongs to no school, so the surveys are those of the children's schools,
 * with IQAC on); and anyone the desk hands a link — an employer, a parent
 * without an account — answers one survey once through a signed link,
 * signed out, rate-limited at the door. Both are anonymous as the kinds are:
 * the respondent hash is keyed as the members' is and no name is kept.
 */
const LINK_KINDS: readonly SurveyKind[] = ["EMPLOYER", "PARENT"];

async function parentSchools(ctx: ActiveContext): Promise<string[]> {
  const rows = await db.guardianship.findMany({ where: { parentUserId: ctx.user.id, status: "ACTIVE" }, select: { studentSchoolId: true }, distinct: ["studentSchoolId"] });
  const out: string[] = [];
  for (const r of rows) if (await isModuleOn(r.studentSchoolId, "IQAC")) out.push(r.studentSchoolId);
  return out;
}

async function openParentSurveys(ctx: ActiveContext): Promise<SurveyRow[]> {
  const out: SurveyRow[] = [];
  for (const schoolId of await parentSchools(ctx)) {
    const today = todayKey(await zoneOf(schoolId));
    out.push(...(await db.survey.findMany({ where: { schoolId, kind: "PARENT", opensOn: { lte: today }, closesOn: { gte: today }, closedAt: null }, orderBy: { closesOn: "asc" }, select: SURVEY_SELECT })));
  }
  return out;
}

async function parentVoice(ctx: ActiveContext) {
  const t = await getT();
  const surveys = await openParentSurveys(ctx);
  const hashes = surveys.map((s) => respondentHash(s.id, `parent:${ctx.user.id}`, s.salt));
  const answered = new Set(surveys.length ? (await db.surveyResponse.findMany({ where: { surveyId: { in: surveys.map((s) => s.id) }, respondentHash: { in: hashes } }, select: { surveyId: true } })).map((r) => r.surveyId) : []);
  return {
    surveys: surveys.map((s) => ({ id: s.id, kind: s.kind as DeskSurveyKind, title: s.title, closesOn: s.closesOn, answered: answered.has(s.id), questions: readJsonArray<string>(s.questionsJson).map((code) => ({ code, label: questionLabel(t, s.kind, code) })) })),
    grievances: [],
    canFileGrievance: false,
  };
}

async function answerAsParent(ctx: ActiveContext, surveyId: string, answers: Record<string, number>) {
  const survey = (await openParentSurveys(ctx)).find((s) => s.id === surveyId);
  if (!survey) throw new AccessError("iqac.refuseNotYourSurvey", "NOT_FOUND");
  const clean = checkedAnswers(readJsonArray<string>(survey.questionsJson), answers);
  try {
    await db.surveyResponse.create({ data: { schoolId: survey.schoolId, surveyId, respondentHash: respondentHash(survey.id, `parent:${ctx.user.id}`, survey.salt), respondentMembershipId: null, answersJson: JSON.stringify(clean), source: "parent" } });
  } catch (error) {
    throw refusedAnswer(error);
  }
  return parentVoice(ctx);
}

/** The link's signing key: derived from the operator's key and the survey's salt, so closing the survey (which wipes the salt) kills every link. */
function linkKey(salt: string): Buffer {
  const read = readFeesSecretKey();
  return read.ok ? Buffer.from(hkdfSync("sha256", read.key, Buffer.from(salt || "closed"), Buffer.from("iqac-survey-link"), 32)) : Buffer.from(`link:${salt || "closed"}`);
}
const linkSig = (salt: string, schoolId: string, surveyId: string, nonce: string) => createHmac("sha256", linkKey(salt)).update(`${schoolId}.${surveyId}.${nonce}`).digest("base64url");

/** The desk makes one link for one respondent of an EMPLOYER or PARENT survey: one answer per link. */
export async function makeSurveyLink(ctx: ActiveContext, surveyId: string): Promise<{ token: string; path: string }> {
  const desk = await iqacActor(ctx, DESK_WRITE);
  const s = await db.survey.findFirst({ where: { id: surveyId, schoolId: desk.schoolId }, select: { id: true, kind: true, salt: true, closedAt: true } });
  if (!s) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (!LINK_KINDS.includes(s.kind as SurveyKind)) throw new RuleRefusal("iqac.refuseLinkKind", 422);
  if (s.closedAt || !s.salt) throw new RuleRefusal("iqac.refuseLinkClosed", 409);
  const nonce = randomBytes(12).toString("base64url");
  const token = `${desk.schoolId}.${s.id}.${nonce}.${linkSig(s.salt, desk.schoolId, s.id, nonce)}`;
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.survey.link", targetType: "Survey", targetId: s.id, meta: { kind: s.kind } });
  return { token, path: `/survey/${token}` };
}

type LinkedSurvey = { survey: SurveyRow; nonce: string };

/** A link read back: the survey it was signed for, open today, or null for anything else (a forged, closed or wrong link reads the same). */
async function linkedSurvey(token: string): Promise<LinkedSurvey | null> {
  const parts = token.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^[A-Za-z0-9_-]{8,64}$/.test(p))) return null;
  const [schoolId, surveyId, nonce, sig] = parts as [string, string, string, string];
  return forSchool(schoolId, async () => {
    const survey = await db.survey.findFirst({ where: { id: surveyId, schoolId }, select: SURVEY_SELECT });
    if (!survey || !LINK_KINDS.includes(survey.kind as SurveyKind) || !survey.salt) return null;
    const want = Buffer.from(linkSig(survey.salt, schoolId, surveyId, nonce));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    if (statusOf(survey, todayKey(await zoneOf(schoolId))) !== "OPEN") return null;
    return { survey, nonce };
  });
}

/** What a signed-out respondent sees: the survey's title and questions, and whether this link has been answered. */
export async function linkSurveyView(token: string, t: Translate): Promise<{ title: string; kind: SurveyKind; closesOn: string; answered: boolean; questions: { code: string; label: string }[] } | null> {
  const linked = await linkedSurvey(token);
  if (!linked) return null;
  const { survey, nonce } = linked;
  const answered = await forSchool(survey.schoolId, () => db.surveyResponse.findFirst({ where: { surveyId: survey.id, respondentHash: respondentHash(survey.id, `link:${nonce}`, survey.salt) }, select: { id: true } }));
  return { title: survey.title, kind: survey.kind as SurveyKind, closesOn: survey.closesOn, answered: Boolean(answered), questions: readJsonArray<string>(survey.questionsJson).map((code) => ({ code, label: questionLabel(t, survey.kind, code) })) };
}

/** A signed-out respondent answers once through their link. */
export async function answerByLink(token: string, answers: Record<string, number>, t: Translate) {
  const linked = await linkedSurvey(token);
  if (!linked) throw new AccessError("iqac.refuseNotYourSurvey", "NOT_FOUND");
  const { survey, nonce } = linked;
  const clean = checkedAnswers(readJsonArray<string>(survey.questionsJson), answers);
  try {
    await forSchool(survey.schoolId, () => db.surveyResponse.create({ data: { schoolId: survey.schoolId, surveyId: survey.id, respondentHash: respondentHash(survey.id, `link:${nonce}`, survey.salt), respondentMembershipId: null, answersJson: JSON.stringify(clean), source: "link" } }));
  } catch (error) {
    throw refusedAnswer(error);
  }
  return (await linkSurveyView(token, t))!;
}

/* -------------------------------------------------------------------------- */
/* Grievances                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * A student's grievance to the committee, told to whoever works it and to the office and the head, and never to whom it is about; harassment and ragging, from a student or any member of staff, become a case the
 * moment they are made (cases/party.ts).
 */
export async function fileGrievance(ctx: ActiveContext, input: z.infer<typeof grievanceFileSchema>) {
  const actor = await iqacActor(ctx, COMPLAINT_ROLES);
  if (isComplaintKind(input.kind)) {
    await fileComplaint(ctx, { ...input, kind: input.kind });
    return voiceOf(actor);
  }
  if (actor.role !== "STUDENT") throw new RuleRefusal("voiceCase.refuseStaffKind", 422, undefined, "kind");
  // An older phone does not ask whom it is about: then the committee does not see it until the student has said (grievance-bench.ts).
  const against = input.about === undefined && input.noneOfThese === undefined ? null : await againstJson(actor, grievanceAboutSchema.safeParse({ membershipIds: (input.about ?? []).map((a) => a.membershipId ?? ""), noneOfThese: input.noneOfThese }));
  const filedAt = new Date();
  const today = todayKey(await zoneOf(actor.schoolId), filedAt);
  const dueOn = addWorkingDays(today, GRIEVANCE_LIMIT_WORKING_DAYS, await workingCalendar(actor.schoolId, today));
  const g = await db.$tenantTransaction(async (raw) => {
    const tx = raw as unknown as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`complaint:${actor.membershipId}`}))`;
    // The same words again within ten minutes are the same complaint, as with a case (cases/party.ts); a paper that the first had not is something new.
    const again = await tx.grievance.count({ where: { schoolId: actor.schoolId, byMembershipId: actor.membershipId, kind: input.kind, text: input.text, againstIdsJson: against, filedAt: { gte: new Date(filedAt.getTime() - 10 * 60_000) }, ...(input.fileId ? { fileId: { not: null } } : {}) } });
    if (again > 0) return null;
    const fileId = input.fileId && (await takeOwnUpload(actor, input.fileId, { purpose: "GRIEVANCE", title: input.kind }, tx));
    return tx.grievance.create({ data: { schoolId: actor.schoolId, byMembershipId: actor.membershipId, kind: input.kind, committeeKind: "GRIEVANCE", text: input.text, fileId, anonymousToStaff: input.anonymousToStaff, againstIdsJson: against, filedAt, dueOn }, select: ABOUT });
  });
  if (!g) return voiceOf(actor);
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.grievance.file", targetType: "Grievance", targetId: g.id, meta: { kind: input.kind, committee: "GRIEVANCE", dueOn } });
  const bench = (await benchesOf(actor.schoolId, [g])).get(g.id)!;
  const told = new Map([...bench.free.map((m) => [m.userId, COMMITTEE_PAGE] as const), ...(await officeOf(actor.schoolId)).filter((u) => !bench.named.has(u)).map((u) => [u, "/iqac/grievances"] as const)]);
  for (const [userId, url] of told) await notify({ userId, schoolId: actor.schoolId, kind: "SYSTEM", titleKey: "iqac.notifyGrievanceTitle", bodyKey: "iqac.notifyGrievanceBody", bodyVars: { due: dueOn }, url });
  return voiceOf(actor);
}

/** The student's appeal: to the Ombudsperson once the committee is past its time limit or has decided. One of harassment or ragging is an appeal in its case, on that case's own days (cases/party.ts). */
export async function escalateMyGrievance(ctx: ActiveContext, grievanceId: string, note: string) {
  const actor = await iqacActor(ctx, ["STUDENT"]);
  const g = await db.grievance.findFirst({ where: { id: grievanceId, byMembershipId: actor.membershipId }, select: { id: true, kind: true, status: true } });
  if (!g) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  if (isComplaintKind(g.kind)) {
    if (g.status !== "ESCALATED") await appealMyComplaint(ctx, g.id, note);
  } else await appealComplaint(actor, g.id, note);
  return voiceOf(actor);
}

/** The student withdraws an ordinary complaint that is not decided yet (grievance-steps.ts). */
export async function withdrawMyGrievance(ctx: ActiveContext, grievanceId: string, note: string) {
  const actor = await iqacActor(ctx, ["STUDENT"]);
  await withdrawComplaint(actor, grievanceId, note);
  return voiceOf(actor);
}
/** The student adds facts or a paper to it, or answers the college's question. */
export async function addToMyGrievance(ctx: ActiveContext, grievanceId: string, input: z.infer<typeof grievanceAddSchema>) {
  const actor = await iqacActor(ctx, ["STUDENT"]);
  await addToComplaint(actor, grievanceId, input);
  return voiceOf(actor);
}
/** The people an answer names, as they are kept: staff of this college alone, and never the student. */
async function againstJson(actor: Desk, read: ReturnType<typeof grievanceAboutSchema.safeParse>): Promise<string> {
  if (!read.success) throw new RuleRefusal("voiceCase.refuseAbout", 422, undefined, "about");
  const ids = [...new Set(read.data.membershipIds)].sort();
  if (ids.length && (await db.membership.count({ where: { id: { in: ids }, schoolId: actor.schoolId, role: { in: [...COMMITTEE_STAFF_ROLES] }, user: { isSuperuser: false }, userId: { not: actor.userId } } })) !== ids.length) throw new RuleRefusal("caseWork.refuseNotHere", 422, undefined, "about");
  return JSON.stringify(ids);
}
/** The student says whom a complaint is about, or puts that right, until it is decided. */
export async function sayWhomMyGrievanceIsAbout(ctx: ActiveContext, grievanceId: string, input: z.infer<typeof grievanceAboutSchema>) {
  const actor = await iqacActor(ctx, ["STUDENT"]);
  const [g, offered] = [await db.grievance.findFirst({ where: { id: grievanceId, schoolId: actor.schoolId, byMembershipId: actor.membershipId }, select: { againstIdsJson: true } }), new Set((await peopleAsked(actor.schoolId, actor)).map((p) => p.membershipId))];
  // Somebody named before and no longer offered (their term is over) stays named: the form could not show them.
  const kept = g ? againstOf(g).filter((id) => !offered.has(id)) : [];
  await againstJson(actor, { success: true, data: input });
  await sayWhomAbout(actor, grievanceId, JSON.stringify([...new Set([...input.membershipIds, ...kept])].sort()));
  return voiceOf(actor);
}
/** The student takes back what they wrote: an addition, an answer, a withdrawal or an appeal nobody has heard yet. */
export async function takeBackMyGrievanceStep(ctx: ActiveContext, grievanceId: string, stepId: string, note: string) {
  const actor = await iqacActor(ctx, ["STUDENT"]);
  await takeBackMyStep(actor, grievanceId, stepId, note);
  return voiceOf(actor);
}
/** The paper of one step of an ordinary complaint: the office's, the head's, the working committee's and the student's own, never the quality cell's. */
export async function grievanceStepPaper(ctx: ActiveContext, grievanceId: string, stepId: string) {
  return stepPaper(await iqacActor(ctx, [...COMMITTEE_STAFF_ROLES, "STUDENT"]), grievanceId, stepId);
}
/** The office, or the head, types to whom a student may appeal. */
export async function saveOmbudsperson(ctx: ActiveContext, input: z.infer<typeof ombudspersonSaveSchema>) {
  return writeOmbudsperson(await iqacActor(ctx, ["ADMIN", "PRINCIPAL"]), input);
}

/** How many of the newest complaints the desk lists, beside every older one still waiting. */
const DESK_NEWEST = 500;

/**
 * The students' grievances with their time limits. Of harassment and ragging the desk shows only that a case exists, its
 * days and its state, to the office and the principal as to the IQAC: who reads one is cases/access.ts's to say, under
 * "Cases". Whoever is named in a case, or whom an ordinary one is about, finds neither its row nor its number here.
 */
export async function grievanceDesk(ctx: ActiveContext, month?: string): Promise<Required<Pick<z.infer<typeof grievanceDeskSchema>, "apart">> & z.infer<typeof grievanceDeskSchema>> {
  const actor = await iqacActor(ctx, DESK_READ);
  const t = await getT();
  const zone = await zoneOf(actor.schoolId);
  const now = new Date();
  const office = actor.role === "ADMIN" || actor.role === "PRINCIPAL";
  const m = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : todayKey(zone, now).slice(0, 7);
  const next = addDaysToKey(`${m}-01`, 32).slice(0, 7);
  await casesOfOldComplaints(actor.schoolId);
  const desk = await deskComplaints({ schoolId: actor.schoolId, zone, now }, actor, { gte: zonedStartOfDay(`${m}-01`, zone), lt: zonedStartOfDay(`${next}-01`, zone) }, DESK_NEWEST);
  // The words of the ordinary ones alone are asked for.
  const ordinary = desk.rows.filter((g) => !isComplaintKind(g.kind)).map((g) => g.id);
  const words = new Map((await db.grievance.findMany({ where: { schoolId: actor.schoolId, id: { in: ordinary } }, select: { ...HEAD, text: true, anonymousToStaff: true, fileId: true, by: { select: { userId: true, user: { select: { name: true } } } }, steps: STEPS_READ } })).map((g) => [g.id, g]));
  const accounts = await accountsOf([...words.values()].filter((g) => g.steps.some((s) => s.code === "APPEAL")).map((g) => g.by?.userId));
  const person = await ombudspersonOf(actor.schoolId);
  const [benches, sat] = [await benchesOf(actor.schoolId, [...words.values()], now), await satNames(actor.schoolId, [...words.values()].flatMap((g) => g.steps))];
  return {
    items: desk.rows.map((g) => {
      const w = words.get(g.id);
      const bench = benches.get(g.id);
      return {
        id: g.id,
        ...sentKind(g.kind),
        text: w ? w.text : t("voiceCase.deskHeld"),
        by: !w || (w.anonymousToStaff && !office) ? t("iqac.grievanceNameWithheld") : (w.by?.user.name ?? t("iqac.grievanceOnPaper")),
        status: statusSent(g.status) as never,
        filedAt: g.filedAt.toISOString(),
        filedOn: todayKey(zone, g.filedAt),
        dueOn: g.times.dueOn,
        overdue: g.times.late,
        response: w?.response ?? "",
        ombudspersonNote: w?.ombudspersonNote ?? "",
        committee: (g.kind === "RAGGING" ? "ANTI_RAGGING" : g.kind === "HARASSMENT" ? "ICC" : "GRIEVANCE") as never,
        fileId: w?.fileId ?? null,
        ...(w ? { hasAccount: w.by !== null, ...stepsOf(w, w.steps, accounts, { zone, now, for: office ? "COLLEGE" : "CELL", bench, sat }), ...commentsOf(w, w.steps, bench, zone, now), aboutAsked: bench!.asked, ...(office && bench!.names.length ? { closedTo: bench!.names } : {}) } : { caseReference: g.reference, nextOn: g.nextOn }),
      };
    }),
    // Ragging and harassment have limits and an appeal of their own, so they are counted apart from the committee's fifteen days.
    summary: { month: m, ...desk.ordinary },
    apart: desk.apart,
    ombudsperson: person.ombudsperson,
    ombudspersonVersion: person.version,
    canAct: office,
  };
}

/** The office's and the head's: reply, decide, ask, send to the Ombudsperson, type what follows an appeal, or take one's own step back; whoever complained is told each time, where they have an account (grievance-steps.ts). Harassment and ragging are answered in their case and not here. */
export async function actOnGrievance(ctx: ActiveContext, grievanceId: string, input: z.infer<typeof grievanceActionSchema>) {
  await workComplaint(await iqacActor(ctx, ["ADMIN", "PRINCIPAL"]), grievanceId, input);
  return grievanceDesk(ctx);
}

/* -------------------------------------------------------------------------- */
/* Faculty records                                                             */
/* -------------------------------------------------------------------------- */

const apiInputsOf = (raw: string) => {
  try {
    const v = JSON.parse(raw) as { teaching?: number; research?: number; service?: number };
    return { teaching: v.teaching ?? 0, research: v.research ?? 0, service: v.service ?? 0 };
  } catch {
    return { teaching: 0, research: 0, service: 0 };
  }
};

const apiScoreOf = (raw: string) => {
  try {
    const v = JSON.parse(raw) as { teaching?: number; research?: number; service?: number };
    return round2((v.teaching ?? 0) + (v.research ?? 0) + (v.service ?? 0));
  } catch {
    return 0;
  }
};

/** The old word a part-time teacher goes out as beside the exact one. */
const PART_TIME_AS = "VISITING";

export async function facultyRecords(ctx: ActiveContext) {
  const actor = await iqacActor(ctx, DESK_READ);
  const [people, records, fdp, pubCount, students] = await Promise.all([
    db.membership.findMany({ where: { schoolId: actor.schoolId, role: { in: [...TEACHERS, "PRINCIPAL"] }, status: "ACTIVE", leftAt: null }, orderBy: [{ user: { name: "asc" } }, { id: "asc" }], select: { id: true, role: true, joinedAt: true, user: { select: { name: true } }, staffRecord: { select: { designation: true, qualification: true, joinedOn: true, appointmentType: true } } } }),
    db.facultyRecord.findMany({ where: { schoolId: actor.schoolId } }),
    db.activity.findMany({ where: { schoolId: actor.schoolId, kind: "FDP" }, select: { participantIdsJson: true, at: true, endsOn: true } }).then((xs) => xs.filter(longEnough)),
    publicationsByTeacher(actor.schoolId),
    db.membership.count({ where: { schoolId: actor.schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null } }),
  ]);
  const rec = new Map(records.map((r) => [r.membershipId, r]));
  const fdpCount = new Map<string, number>();
  for (const a of fdp) for (const id of readJsonArray<string>(a.participantIdsJson)) fdpCount.set(id, (fdpCount.get(id) ?? 0) + 1);
  const now = Date.now();
  const items = people.map((p) => {
    const r = rec.get(p.id);
    const joinedOn = joiningDay(r?.joinedOn, p.staffRecord?.joinedOn);
    const joined = joinedOn ? Date.parse(`${joinedOn}T00:00:00Z`) : p.joinedAt.getTime();
    return {
      membershipId: p.id,
      name: p.user.name,
      role: p.role,
      designation: (r?.designation ?? null) as never,
      // An installed phone reads the whole list by the four old words: part-time goes out as the one of them that is not full-time either.
      appointment: (r?.appointment === "PART_TIME" ? PART_TIME_AS : (r?.appointment ?? null)) as never,
      appointmentExact: (r?.appointment ?? null) as never,
      highestQualification: (r?.highestQualification ?? null) as never,
      netSetQualified: r?.netSetQualified ?? false,
      experienceYears: r ? round2((r.experienceBeforeYears ?? 0) + Math.max(0, (now - joined) / (365.25 * 86_400_000))) : null,
      joinedOn,
      // The office's own record, which its form shows beside this one: the quality cell does not read staff records.
      staffRecord: p.staffRecord && actor.role !== "IQAC" ? { designation: p.staffRecord.designation, qualification: p.staffRecord.qualification, joinedOn: dayKeyOf(p.staffRecord.joinedOn), appointmentType: p.staffRecord.appointmentType } : null,
      departmentId: r?.departmentId ?? null,
      apaarFacultyId: r?.apaarFacultyId ?? null,
      panLast4: r?.panLast4 ?? null,
      apiScore: r ? apiScoreOf(r.apiScoreJson) : 0,
      experienceBeforeYears: r?.experienceBeforeYears ?? 0,
      apiScoreInputs: apiInputsOf(r?.apiScoreJson ?? "{}"),
      fdps: fdpCount.get(p.id) ?? 0,
      publications: pubCount.get(p.id) ?? 0,
      complete: !!r && !!joinedOn && !!r.panLast4,
      masterInEngineering: r?.masterInEngineering ?? null,
      loadRelief: r?.loadRelief ?? null,
      degreeSubject: r?.degreeSubject ?? null,
      selectionMode: (r?.selectionMode ?? null) as SelectionMode | null,
      researcherIds: researcherIdsOf(r?.researcherIdsJson),
    };
  });
  // The same people as the predictor's: neither visiting nor part-time, one who holds two places once, and nobody the
  // college has taken off this year.
  const listed = new Set(items.map((i) => i.membershipId));
  const year = academicYearAt(new Date());
  const [staff, off] = await Promise.all([staffOf(actor.schoolId, TEACHERS, await collegeZone(actor.schoolId)), teachersTakenOff(actor.schoolId, [year])]);
  const fullTime = staff.filter((p) => isFullTime(p) && p.ids.some((i) => listed.has(i)) && leftOutReason(p, off.get(year)) === null).length;
  const [t, locale, differ] = await Promise.all([getT(), getLocale(), recordsThatDiffer(actor.schoolId)]);
  return { items, canEdit: actor.role === "ADMIN", ratio: { students, fullTime }, recordsDiffer: recordsDifferLines(t, locale, differ, true) };
}

export async function saveFacultyRecord(ctx: ActiveContext, input: z.infer<typeof facultyRecordSaveSchema>) {
  const actor = await iqacActor(ctx, ["ADMIN"]);
  const m = await db.membership.findFirst({ where: { id: input.membershipId, schoolId: actor.schoolId, role: { in: [...TEACHERS, "PRINCIPAL"] } }, select: { id: true } });
  if (!m) throw new RuleRefusal("iqac.refuseNotTeacher", 422, undefined, "membershipId");
  if (input.pan && !sealingAvailable()) throw new RuleRefusal("iqac.refuseSealing", 422, undefined, "pan");
  const held = await db.facultyRecord.findUnique({ where: { membershipId: m.id }, select: { appointment: true, joinedOn: true, designation: true, highestQualification: true, experienceBeforeYears: true, degreeSubject: true } });
  // Left out, the day stays: pay reads it too, so a caller that does not name it must not take it away.
  const joinedOn = input.joinedOn === undefined ? (held?.joinedOn ?? null) : input.joinedOn;
  if (joinedOn && joinedOn !== held?.joinedOn && joinedOn > todayKey(await collegeZone(actor.schoolId))) throw new RuleRefusal("staff.joinedInFuture", 422, undefined, "joinedOn");
  // A caller that knows only the four old words sends back the one it was given: the exact word stays.
  const appointment = input.appointmentExact ?? (held?.appointment === "PART_TIME" && input.appointment === PART_TIME_AS ? held.appointment : input.appointment);
  // A caller that does not name the subject changes a degree without it: the subject was of the degree before.
  const degreeSubject = input.degreeSubject === undefined ? (held && held.highestQualification !== input.highestQualification ? null : undefined) : input.degreeSubject || null;
  const data = { designation: input.designation, degreeSubject, selectionMode: input.selectionMode, appointment, highestQualification: input.highestQualification, netSetQualified: input.netSetQualified, experienceBeforeYears: input.experienceBeforeYears, joinedOn, departmentId: input.departmentId, apaarFacultyId: input.apaarFacultyId, masterInEngineering: input.masterInEngineering, loadRelief: input.loadRelief, apiScoreJson: JSON.stringify(input.apiScoreInputs), updatedByUserId: actor.userId };
  const carried = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await lockTeacher(tx, actor.schoolId, m.id);
    const both = await carryJoiningDay(tx, { schoolId: actor.schoolId, membershipId: m.id }, "FACULTY", joinedOn);
    // What the confirmed degrees and posts say stands: a different answer typed over it is refused, not lost without a word.
    const staff = await tx.staffRecord.findUnique({ where: { membershipId: m.id }, select: { joinedOn: true } });
    const said = await readFromRows(tx, m.id, input, joiningDay(joinedOn, staff?.joinedOn));
    // The years follow the joining day: where this save sets it, they are worked out anew.
    const asked = joinedOn === held?.joinedOn ? (["designation", "highestQualification", "experienceBeforeYears"] as const) : (["designation", "highestQualification"] as const);
    for (const k of asked) if (said[k] !== undefined && input[k] !== said[k] && input[k] !== held?.[k]) throw new RuleRefusal("teacherHistory.refuseFromConfirmed", 409, undefined, k);
    if (degreeSubject && said.degreeSubject !== undefined && degreeSubject !== said.degreeSubject && degreeSubject !== held?.degreeSubject) throw new RuleRefusal("teacherHistory.refuseFromConfirmed", 409, undefined, "degreeSubject");
    await tx.facultyRecord.upsert({ where: { membershipId: m.id }, create: { schoolId: actor.schoolId, membershipId: m.id, ...data, ...said }, update: { ...data, ...said } });
    return both;
  });
  // The one writer (G4-14): the record's copy and payroll's, together.
  if (input.pan) await writePan({ kind: "STAFF", schoolId: actor.schoolId, membershipId: m.id }, input.pan);
  // TA-290: a record filed with the box blank takes the PAN payroll's salary already holds.
  else await spreadHeldPan({ kind: "STAFF", schoolId: actor.schoolId, membershipId: m.id });
  // The PAN never enters the log, sealed or not.
  await audit({ schoolId: actor.schoolId, actorUserId: actor.userId, action: "iqac.facultyRecord.save", targetType: "Membership", targetId: m.id, meta: { designation: input.designation, pan: Boolean(input.pan), ...(carried ? { staffRecordToo: true } : {}) } });
  return facultyRecords(ctx);
}

/** A faculty member's own profile: the record the office keeps, their research and FDPs. */
export async function myFacultyProfile(ctx: ActiveContext) {
  const actor = await iqacActor(ctx, TEACHERS);
  const all = await facultyRecordsUnchecked(actor.schoolId);
  return all.find((r) => r.membershipId === actor.membershipId) ?? null;
}

async function facultyRecordsUnchecked(schoolId: string) {
  const [people, records, fdp, pubs] = await Promise.all([
    db.membership.findMany({ where: { schoolId, role: { in: [...TEACHERS] }, status: "ACTIVE", leftAt: null }, select: { id: true, role: true, joinedAt: true, user: { select: { name: true } } } }),
    db.facultyRecord.findMany({ where: { schoolId } }),
    db.activity.findMany({ where: { schoolId, kind: "FDP" }, select: { participantIdsJson: true, at: true, endsOn: true } }).then((xs) => xs.filter(longEnough)),
    publicationsByTeacher(schoolId),
  ]);
  const rec = new Map(records.map((r) => [r.membershipId, r]));
  return people.map((p) => {
    const r = rec.get(p.id);
    return { membershipId: p.id, name: p.user.name, role: p.role, designation: r?.designation ?? null, highestQualification: r?.highestQualification ?? null, netSetQualified: r?.netSetQualified ?? false, apiScore: r ? apiScoreOf(r.apiScoreJson) : 0, fdps: fdp.filter((a) => readJsonArray<string>(a.participantIdsJson).includes(p.id)).length, publications: pubs.get(p.id) ?? 0, masterInEngineering: r?.masterInEngineering ?? null, loadRelief: r?.loadRelief ?? null, degreeSubject: r?.degreeSubject ?? null, selectionMode: (r?.selectionMode ?? null) as SelectionMode | null, researcherIds: researcherIdsOf(r?.researcherIdsJson) };
  });
}

/* -------------------------------------------------------------------------- */
/* The home                                                                    */
/* -------------------------------------------------------------------------- */

const EXTENSION_ROW = REGULATOR_DEADLINES.find((r) => r.code === "AICTE_EOA")!;

/** `applies`: the filings the college's streams bring (5 Oct 2026) — a law college is not shown AICTE's extension. */
function calendarFor(today: string, filings: readonly { kind: string; year: number; status: string }[], t: Translate, applies: readonly string[], extension: boolean, notices: readonly RegulatorNoticeDates[], letters: Awaited<ReturnType<typeof yearlyApplications>>): IqacOverview["calendar"] {
  return REGULATOR_CALENDAR.filter((c) => (c.code === "AICTE_EOA" ? extension : applies.includes(c.filing))).map((c) => {
    // The open window, else the next one: a row's windows are a year apart, and a notice moves one by a year and a half at
    // the most, so three years ahead always hold one. Where a notice keeps last year's open beside this year's, the one
    // whose return is still to be filed, or whose application still to be made.
    const answers = REGULATOR_DEADLINES.find((r) => r.code === c.code)!.filing;
    const windows = deadlineWindows(withNotices(c, notices), today, addDaysToKey(today, 1100));
    const w = windows.find((x) => x.from <= today && !windowFiled(answers, x, filings) && applicationFor(c.code, x, letters, today).appliedOn === null) ?? windows[0]!;
    return { code: c.code, label: t(`iqac.calendar.${c.code}` as TranslationKey), from: w.from, to: w.to, filing: c.filing, filedThisYear: windowFiled(answers, w, filings), noticed: w.entered, note: w.note, appliedOn: applicationFor(c.code, w, letters, today).appliedOn, ...(w.lateUntil ? { lateUntil: w.lateUntil } : {}) };
  }).sort((a, b) => a.from.localeCompare(b.from));
}

/** Whether the AICTE extension is this college's: as the operator's calendar and the reminders judge it; with no stream recorded, shown as it always was. */
async function extensionShown(schoolId: string, streams: readonly StreamCode[]): Promise<boolean> {
  if (streams.length === 0) return true;
  const [school, aicte] = await Promise.all([db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { kind: true, aicteApprovalRef: true, naacGrade: true } }), collegesWithAicteProgramme([schoolId])]);
  return deadlineApplies(EXTENSION_ROW, { ...school, streams, aicteProgramme: aicte.has(schoolId) });
}

/** The regulators' calendar as it stands for this college: the filings its streams bring, and the AICTE extension where it is the college's. */
async function overviewCalendar(schoolId: string, today: string, filings: readonly { kind: string; year: number; status: string }[], t: Translate): Promise<IqacOverview["calendar"]> {
  const streams = await streamsOf(schoolId);
  const [extension, notices, letters] = await Promise.all([extensionShown(schoolId, streams), enteredNotices(), yearlyApplications(schoolId)]);
  return calendarFor(today, filings, t, applicableFilings(streams), extension, notices, letters);
}

/** The ranking's estimate over the three years of its own sheet, with or without a cycle; none for a category whose marks are not held. */
async function overviewRanking(schoolId: string, t: Translate): Promise<IqacOverview["nirf"]> {
  const r = await rankingOf(schoolId);
  // NIRF's published formulas put together per parameter in ONE place (accreditation-insights.ts nirfScore, 5 Oct 2026),
  // which the NIRF insights and the simulator read too.
  const scored = r.estimated ? nirfScore(r.inputs) : null;
  return { partial: scored?.partial ?? 0, coveredMarks: scored?.coveredMarks ?? 0, parameters: (scored?.parameters ?? []).map((p) => ({ code: p.code, name: p.name, weight: p.weight, marks: p.marks, note: t("iqac.nirfCovered", { covered: p.covered, of: 100 }) })), basis: rankingBasis(t, r) };
}

export async function iqacOverview(ctx: ActiveContext): Promise<IqacOverview> {
  const desk = await iqacActor(ctx, DESK_READ);
  const t = await getT();
  const zone = await zoneOf(desk.schoolId);
  const today = todayKey(zone);
  const cycle = await db.accreditationCycle.findFirst({ where: { schoolId: desk.schoolId, status: { in: ["OPEN", "SUBMITTED"] } }, orderBy: { createdAt: "desc" }, select: CYCLE_SELECT });
  const [research, activities, committees, openSurveys, complaints, filings, disclosure] = await Promise.all([
    db.researchItem.count({ where: { schoolId: desk.schoolId, retractedOn: null } }),
    db.activity.count({ where: { schoolId: desk.schoolId, kind: { not: QUALITY_REVIEW_KIND } } }),
    db.committee.count({ where: { schoolId: desk.schoolId } }),
    db.survey.count({ where: { schoolId: desk.schoolId, ...AT_THE_DESK, closedAt: null, opensOn: { lte: today }, closesOn: { gte: today } } }),
    // Without the cases that name whoever reads this home, or the principal's pages, which take their two counts from here.
    openComplaints({ schoolId: desk.schoolId, zone, now: new Date() }, { userId: ctx.user.id }),
    db.collegeFiling.findMany({ where: { schoolId: desk.schoolId }, select: { kind: true, year: true, status: true } }),
    db.disclosurePage.findUnique({ where: { schoolId: desk.schoolId }, select: { publishedAt: true } }),
  ]);
  let predictor: IqacPredictor | null = null;
  if (cycle) predictor = await predictorFor(ctx, cycle.id);
  const nirf = await overviewRanking(desk.schoolId, t);
  return {
    cycle: predictor?.cycle ?? null,
    nextBand: predictor?.nextBand ?? null,
    cheapest: predictor?.cheapest ?? [],
    counts: { research, activities, committees, openSurveys, openGrievances: complaints.open, overdueGrievances: complaints.late, filings: filings.length, awaitingSignoff: filings.filter((f) => f.status === "AWAITING_SIGNOFF").length },
    calendar: await overviewCalendar(desk.schoolId, today, filings, t),
    councilDates: (await councilWindows(desk.schoolId, today, t)).councils,
    nirf,
    disclosurePublishedAt: disclosure?.publishedAt?.toISOString() ?? null,
  };
}

/** For pages that only need to know whether to draw the IQAC's links. */
export async function iqacOn(schoolId: string | null | undefined): Promise<boolean> {
  return isModuleOn(schoolId, "IQAC");
}

export const iqacHash = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
