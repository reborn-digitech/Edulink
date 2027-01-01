import "server-only";
import { COMMITTEE_ACT, COMMITTEE_REPORT_HEADINGS, COMMITTEE_REPORT_KIND, parseStreams, underCommitteeAct, type CommitteeReportHeading, type DevelopmentReportSave, type DevelopmentReportView } from "@edulink/contracts";
import { oneBreak, POINT_READERS, POINT_WRITERS } from "./approval-points";
import { audit } from "./audit";
import { formatDateKey, todayKey } from "./dates";
import { db } from "./db";
import { translator } from "./i18n/dictionary";
import { iqacActor } from "./iqac";
import type { FilingDocument } from "./iqac-filings";
import { readJson } from "./json";
import { hashOf, inTx, plansOf, zoneOf } from "./quality-plan";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";

/**
 * THE DEVELOPMENT COMMITTEE'S REPORT FOR THE YEAR TO 30 JUNE (NAAC-31, 29 December 2026). In Maharashtra section 97 of the
 * universities' Act asks each college's committee to meet four times a year at least, to prepare the plan, the budget and
 * the calendar, and to send its report to the management and the university. The meetings are those of the committees'
 * page and the plan is the college's own; what the committee did is written here, by the Act's own tasks. Once it is
 * marked sent its words stay, until the day is taken off again.
 */
type Tx = typeof db;
type Words = Partial<Record<CommitteeReportHeading, string>>;
type Stored = { text: Words; sentOn: string | null };

export const committeeYear = (year: number) => ({ from: `${year}-07-01`, to: `${year + 1}-${COMMITTEE_ACT.yearEnds}` });
/** The committee's year that runs on a day, by the calendar year it begins in. */
export const committeeYearOn = (day: string) => Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 7 ? 1 : 0);
const keyOf = (schoolId: string, year: number) => ({ schoolId, kind: COMMITTEE_REPORT_KIND, year, departmentId: "" });
const readStored = (raw: string | null | undefined): Stored => {
  const w = readJson<Partial<Stored>>(raw ?? "{}", {});
  return { text: Object.fromEntries(COMMITTEE_REPORT_HEADINGS.flatMap((h) => (w.text?.[h] ? [[h, w.text[h]]] : []))), sentOn: w.sentOn ?? null };
};
export const reportOf = async (schoolId: string, year: number, client: Pick<Tx, "filingWorksheet"> = db) => readStored((await client.filingWorksheet.findUnique({ where: { schoolId_kind_year_departmentId: keyOf(schoolId, year) }, select: { itemsJson: true } }))?.itemsJson);

/** The days the committee met in its year up to a day: a meeting only called, and one called off, is none. */
export async function committeeMeetings(schoolId: string, year: number, today: string): Promise<string[]> {
  const { from, to } = committeeYear(year);
  return (await db.committeeMeeting.findMany({ where: { schoolId, state: null, at: { gte: from, lte: to < today ? to : today }, committee: { kind: "CDC" } }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { at: true } })).map((m) => m.at);
}

export async function committeeReport(ctx: ActiveContext, asked: { year?: number } = {}): Promise<DevelopmentReportView> {
  const d = await iqacActor(ctx, POINT_READERS);
  const school = await db.school.findUniqueOrThrow({ where: { id: d.schoolId }, select: { timezone: true, region: true, streamsJson: true } });
  const today = todayKey(school.timezone);
  const running = committeeYearOn(today);
  // The year that is over, until its report is sent; then the one that runs.
  const year = asked.year !== undefined ? Math.min(asked.year, running) : (await reportOf(d.schoolId, running - 1)).sentOn ? running : running - 1;
  const { from, to } = committeeYear(year);
  const [stored, meetings, committees, plans] = await Promise.all([reportOf(d.schoolId, year), committeeMeetings(d.schoolId, year, today), db.committee.count({ where: { schoolId: d.schoolId, kind: "CDC" } }), plansOf(d.schoolId)]);
  const plan = plans.find((p) => p.year <= year && p.toYear >= year);
  const goals = plan ? await db.qualityAction.findMany({ where: { schoolId: d.schoolId, source: "GOAL", year: plan.year }, select: { closedOn: true } }) : [];
  return {
    canWrite: (POINT_WRITERS as readonly string[]).includes(d.role),
    asked: school.region?.trim() ? underCommitteeAct(school.region, parseStreams(school.streamsJson)) : null,
    year,
    from,
    to,
    over: today >= to,
    committee: committees > 0,
    meetings,
    leastMeetings: COMMITTEE_ACT.leastMeetings,
    plan: plan ? { year: plan.year, toYear: plan.toYear, approvedOn: plan.approvedOn, goals: goals.length, closed: goals.filter((g) => g.closedOn).length } : null,
    ...stored,
    version: hashOf(stored),
    source: COMMITTEE_ACT.source,
  };
}

export async function saveCommitteeReport(ctx: ActiveContext, input: DevelopmentReportSave): Promise<{ changed: boolean; sent: boolean }> {
  const d = await iqacActor(ctx, POINT_WRITERS);
  const today = todayKey(await zoneOf(d.schoolId));
  if (input.year > committeeYearOn(today)) throw new RuleRefusal("qualityPlan.refuseLaterYear", 422, undefined, "year");
  const next: Stored = readStored(JSON.stringify({ text: Object.fromEntries(Object.entries(input.text).map(([h, words]) => [h, oneBreak(words ?? "")])), sentOn: input.sentOn }));
  if (next.sentOn && (next.sentOn < committeeYear(input.year).to || next.sentOn > today)) throw new RuleRefusal("qualityPlan.refuseSentDay", 422, undefined, "sentOn");
  if (next.sentOn && Object.keys(next.text).length === 0) throw new RuleRefusal("qualityPlan.refuseSentEmpty", 422, undefined, "text.PLAN");
  const key = keyOf(d.schoolId, input.year);
  return inTx(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`committee-report:${d.schoolId}`}))`;
    const was = await reportOf(d.schoolId, input.year, tx);
    if (hashOf(was) === hashOf(next)) return { changed: false, sent: next.sentOn !== null };
    if (hashOf(was) !== input.version) throw new RuleRefusal("qualityPlan.refuseChanged", 409);
    // What the management and the university hold and what stands here would differ.
    if (was.sentOn && next.sentOn && hashOf(was.text) !== hashOf(next.text)) throw new RuleRefusal("qualityPlan.refuseSent", 409);
    const itemsJson = JSON.stringify(next);
    await tx.filingWorksheet.upsert({ where: { schoolId_kind_year_departmentId: key }, create: { ...key, itemsJson, updatedByUserId: d.userId }, update: { itemsJson, updatedByUserId: d.userId } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: next.sentOn && !was.sentOn ? "committee.report.sent" : "committee.report.save", targetType: "FilingWorksheet", targetId: `${COMMITTEE_REPORT_KIND}:${input.year}`, meta: { year: input.year, sentOn: next.sentOn } }, tx);
    return { changed: true, sent: next.sentOn !== null };
  });
}

/** The report as a paper, in English as the platform's other papers are; what the college typed stands as it was typed. */
export async function committeeReportFile(ctx: ActiveContext, asked: { year?: number }): Promise<{ filename: string; pdf: Buffer }> {
  const view = await committeeReport(ctx, asked);
  const school = (await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId! }, select: { name: true } })).name;
  const { renderFilingPdf } = await import("./iqac-pdf");
  const pdf = await renderFilingPdf(committeeDocument(view, school));
  await audit({ schoolId: ctx.schoolId!, actorUserId: ctx.user.id, action: "committee.report.paper", targetType: "FilingWorksheet", targetId: `${COMMITTEE_REPORT_KIND}:${view.year}`, meta: { year: view.year } });
  return { filename: `development-committee-report-${view.to}.pdf`, pdf };
}
export function committeeDocument(v: DevelopmentReportView, school: string): FilingDocument {
  const t = translator("en", "COLLEGE");
  const on = (key: string) => formatDateKey(key, { day: "numeric", month: "long", year: "numeric" }, "en");
  return {
    title: t("qualityPlan.committeeTitle"),
    subtitle: [school, t("qualityPlan.committeePeriod", { from: on(v.from), to: on(v.to) }), ...(v.sentOn ? [] : [t("qualityPlan.draftCommittee")])].join(" · "),
    school,
    sections: [
      { heading: t("qualityPlan.meetingsTitle"), paragraphs: [v.meetings.length ? v.meetings.map(on).join("; ") : t("qualityPlan.meetingsNone")] },
      ...(v.plan ? [{ heading: t("qualityPlan.planTitle"), paragraphs: [planWords(v.plan, t, on)] }] : []),
      ...COMMITTEE_REPORT_HEADINGS.map((h) => ({ heading: t(`qualityPlan.committeeHeading.${h}`), paragraphs: v.text[h] ? v.text[h].split(/\n{2,}/) : [t("qualityPlan.nothingToReport")] })),
    ],
    footer: `${school} · ${t("qualityPlan.paperFooter")}`,
  };
}
/** The plan that holds the year, in a line. */
export const planWords = (p: NonNullable<DevelopmentReportView["plan"]>, t: ReturnType<typeof translator>, on: (key: string) => string): string =>
  [t("qualityPlan.planYears", { from: p.year, to: p.toYear + 1 }), p.approvedOn ? t("qualityPlan.approvedOn", { date: on(p.approvedOn) }) : t("qualityPlan.notApproved"), t("qualityPlan.goalsClosed", { closed: p.closed, goals: p.goals })].join(". ") + ".";
