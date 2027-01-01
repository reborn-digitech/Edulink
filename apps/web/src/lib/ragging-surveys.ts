import "server-only";
import { randomBytes } from "node:crypto";
import type { z } from "zod";
import { SURVEY_QUESTIONS, type RaggingSurveys, type raggingSurveysOpenedSchema, type raggingSurveysOpenSchema } from "@edulink/contracts";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { reportPeriod } from "./committee-reports";
import { addDaysToKey, todayKey } from "./dates";
import { db } from "./db";
import { readFeesSecretKey } from "./env";
import { freshersHere, keeper } from "./fresher-mentors";
import { getT } from "./i18n/server";
import { closeLapsedSurveys, questionLabel, statusOf } from "./iqac";
import { aggregate, SURVEY_MIN_RESPONSES } from "./iqac-rules";
import { readJson, readJsonArray } from "./json";
import { RuleRefusal } from "./rule-refusal";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";

/**
 * THE FIRST-YEARS' SURVEY ON RAGGING (29 December 2026): the UGC's regulations of 2009 (reg. 6.4(l)) ask for a survey of
 * the freshers each fortnight for the first three months, in which nobody gives a name, and leave its method to the college.
 * The office, the principal and the anti-ragging committee open the whole row of them at once and read the totals; the
 * quality desk, whose surveys count towards accreditation, does not see it. Asked and answered as every other survey is
 * (iqac.ts): one answer each, no name kept, and nothing to read until it has closed with five answers.
 */
type Tx = typeof db;
const DAYS = 14;
const LISTED = 30;

/** The fortnights of three months from the first day, each to the day before the next; the last ends with the three months. */
export function raggingFortnights(firstDay: string): { opensOn: string; closesOn: string }[] {
  let end = firstDay;
  for (let m = 0; m < 3; m += 1) end = addDaysToKey(reportPeriod("RAGGING_MONTHLY", end).to, 1);
  const last = addDaysToKey(end, -1);
  const out: { opensOn: string; closesOn: string }[] = [];
  for (let from = firstDay; from <= last; from = addDaysToKey(from, DAYS)) {
    const to = addDaysToKey(from, DAYS - 1);
    out.push({ opensOn: from, closesOn: to < last ? to : last });
  }
  return out;
}

export async function raggingSurveys(ctx: ActiveContext, now: Date = new Date()): Promise<RaggingSurveys> {
  const { schoolId } = await keeper(ctx);
  await closeLapsedSurveys(now, { schoolIds: [schoolId] });
  const [t, today] = [await getT(), todayKey(await schoolZone(schoolId), now)];
  const where = { schoolId, kind: "RAGGING" };
  const [rows, total, freshers] = await Promise.all([db.survey.findMany({ where, orderBy: [{ opensOn: "desc" }, { id: "desc" }], take: LISTED, select: { id: true, title: true, opensOn: true, closesOn: true, closedAt: true, questionsJson: true, _count: { select: { responses: true } } } }), db.survey.count({ where }), freshersHere(schoolId, now)]);
  const readable = rows.filter((s) => statusOf(s, today) === "CLOSED" && s._count.responses >= SURVEY_MIN_RESPONSES);
  const answers = readable.length ? await db.surveyResponse.findMany({ where: { surveyId: { in: readable.map((s) => s.id) } }, select: { surveyId: true, answersJson: true } }) : [];
  return {
    freshers: freshers.size,
    total,
    items: rows.map((s) => ({
      id: s.id,
      title: s.title,
      opensOn: s.opensOn,
      closesOn: s.closesOn,
      status: statusOf(s, today),
      answers: s._count.responses,
      questions: readable.includes(s) ? aggregate(readJsonArray<string>(s.questionsJson), answers.filter((a) => a.surveyId === s.id).map((a) => readJson<Record<string, number>>(a.answersJson, {}))).map((q) => ({ code: q.code, label: questionLabel(t, "RAGGING", q.code), mean: q.mean, counts: q.counts })) : null,
    })),
  };
}

/** Opens the fortnights that are not over yet. The same first day given again opens what is missing and nothing twice. */
export async function openRaggingSurveys(ctx: ActiveContext, input: z.infer<typeof raggingSurveysOpenSchema>, now: Date = new Date()): Promise<z.infer<typeof raggingSurveysOpenedSchema>> {
  const desk = await keeper(ctx);
  // As for every survey that keeps no name (iqac.ts createSurvey): without the operator's key an answer could be traced.
  if (!readFeesSecretKey().ok) throw new RuleRefusal("riskDecisions.refuseSurveyNoKey", 409);
  const today = todayKey(await schoolZone(desk.schoolId), now);
  const asked = raggingFortnights(input.firstDay).filter((f) => f.closesOn >= today);
  if (asked.length === 0) throw new RuleRefusal("raggingSurvey.refuseOver", 422, undefined, "firstDay");
  const opened = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`survey-open:${desk.schoolId}`}))`;
    const there = await tx.survey.findMany({ where: { schoolId: desk.schoolId, kind: "RAGGING", opensOn: { lte: asked.at(-1)!.closesOn }, closesOn: { gte: asked[0]!.opensOn } }, select: { opensOn: true, closesOn: true } });
    if (there.some((s) => !asked.some((f) => f.opensOn === s.opensOn && f.closesOn === s.closesOn))) throw new RuleRefusal("raggingSurvey.refuseOthers", 409, undefined, "firstDay");
    const missing = asked.filter((f) => !there.some((s) => s.opensOn === f.opensOn));
    if (missing.length === 0) return 0;
    await tx.survey.createMany({ data: missing.map((f) => ({ schoolId: desk.schoolId, kind: "RAGGING", title: input.title, ...f, questionsJson: JSON.stringify(SURVEY_QUESTIONS.RAGGING), salt: randomBytes(16).toString("hex"), createdByUserId: desk.userId })) });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "raggingSurvey.open", targetType: "School", targetId: desk.schoolId, meta: { surveys: missing.length, from: missing[0]!.opensOn, to: missing.at(-1)!.closesOn } }, tx);
    return missing.length;
  });
  return { ...(await raggingSurveys(ctx, now)), opened };
}

/** Takes off a survey that nobody has answered; with `rest` also every later one, for a row opened with the wrong first day. */
export async function removeRaggingSurvey(ctx: ActiveContext, id: string, rest: boolean, now: Date = new Date()): Promise<RaggingSurveys> {
  const desk = await keeper(ctx);
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const first = await tx.survey.findFirst({ where: { id, schoolId: desk.schoolId, kind: "RAGGING" }, select: { opensOn: true } });
    if (!first) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
    // Held, so that no answer comes between the look and the removal: an answer waits for the same rows.
    await tx.$queryRaw`SELECT id FROM "Survey" WHERE "schoolId" = ${desk.schoolId} AND kind = 'RAGGING' AND "opensOn" >= ${first.opensOn} ORDER BY id FOR UPDATE`;
    const rows = await tx.survey.findMany({ where: { schoolId: desk.schoolId, kind: "RAGGING", ...(rest ? { opensOn: { gte: first.opensOn } } : { id }) }, select: { id: true, _count: { select: { responses: true } } } });
    if (rows.some((s) => s._count.responses > 0)) throw new RuleRefusal("surveyDesk.refuseRemoveAnswered", 409);
    await tx.survey.deleteMany({ where: { schoolId: desk.schoolId, id: { in: rows.map((s) => s.id) } } });
    if (rows.length) await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "raggingSurvey.remove", targetType: "School", targetId: desk.schoolId, meta: { surveys: rows.length, from: first.opensOn } }, tx);
  });
  return raggingSurveys(ctx, now);
}
