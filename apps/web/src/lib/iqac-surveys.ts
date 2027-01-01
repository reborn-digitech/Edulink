import "server-only";
import { randomBytes } from "node:crypto";
import type { z } from "zod";
import { SURVEY_QUESTIONS, academicYearOf, type courseFeedbackSchema, type surveyChangeSchema, type surveyTranscribeSchema, type termFeedbackResultSchema, type termFeedbackSchema } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { AccessError, RuleRefusal } from "./access-error";
import type { ActiveContext } from "./session";
import { currentTerm, divisionNames, namesOf, registeredStudying } from "./academics";
import { holdersOf, lockYears } from "./closed-records";
import { readJson, readJsonArray } from "./json";
import { COUNTED_ANSWERS, SURVEY_MIN_RESPONSES, overallMean } from "./iqac-rules";
import { todayKey } from "./dates";
import { schoolZone } from "./school-zone";
import { AT_THE_DESK, DESK_WRITE, FEEDBACK_NOT_OVER, PAPER, TEACHERS, checkedAnswers, closeLapsedSurveys, departmentOf, iqacActor, iqacHash, listSurveys, lockSurveyOpening, openToPaper, statusOf, surveyVersion, type Desk } from "./iqac";

/**
 * THE SURVEY DESK'S SECOND HALF (29 Dec 2026): a survey corrected, given more days or removed, a paper answer put right,
 * course feedback for a whole term at once, and the feedback a lecturer and a head may read (iqac.ts mayReadResults).
 * Who has not answered is stored and shown nowhere.
 */

type Tx = typeof db;

/** The survey as it stands under its lock. An answer waits for the same row, so none comes between the look and the change. */
async function lockSurvey(tx: Tx, schoolId: string, surveyId: string) {
  await tx.$queryRaw`SELECT id FROM "Survey" WHERE id = ${surveyId} AND "schoolId" = ${schoolId} FOR UPDATE`;
  const s = await tx.survey.findFirst({ where: { id: surveyId, schoolId, ...AT_THE_DESK }, select: { id: true, kind: true, title: true, opensOn: true, closesOn: true, closedAt: true, _count: { select: { responses: true } }, atr: { select: { id: true } } } });
  if (!s) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  return s;
}

/** Title and both days before the first answer; after it the last day alone. A closed survey stays closed: its key is gone. */
export async function changeSurvey(ctx: ActiveContext, surveyId: string, input: z.infer<typeof surveyChangeSchema>) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  const today = todayKey(await schoolZone(desk.schoolId));
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const s = await lockSurvey(tx, desk.schoolId, surveyId);
    if (statusOf(s, today) === "CLOSED") throw new RuleRefusal("surveyDesk.refuseClosed", 409);
    const to = { title: input.title, opensOn: input.opensOn, closesOn: input.closesOn };
    if (surveyVersion(to) === surveyVersion(s)) return;
    if (surveyVersion(s) !== input.seen) throw new RuleRefusal("surveyDesk.refuseChanged", 409);
    if (s._count.responses > 0 && (to.title !== s.title || to.opensOn !== s.opensOn)) throw new RuleRefusal("surveyDesk.refuseAnswered", 409, undefined, to.title !== s.title ? "title" : "opensOn");
    if (to.closesOn < to.opensOn) throw new RuleRefusal("iqac.refuseSurveyDays", 422, undefined, "closesOn");
    if (to.closesOn < today) throw new RuleRefusal("surveyDesk.refusePast", 422, undefined, "closesOn");
    // One put off to a later day is told of again when it opens: what people were told is no longer so.
    await tx.survey.update({ where: { id: s.id }, data: { ...to, ...(to.opensOn > today ? { openedNoticeAt: null, remindedAt: null } : {}) } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.survey.change", targetType: "Survey", targetId: s.id, meta: { fields: (["title", "opensOn", "closesOn"] as const).filter((k) => to[k] !== s[k]), closesOn: to.closesOn } }, tx);
  });
  return listSurveys(ctx);
}

/** Take off a survey opened by mistake, while nobody has answered it and nothing was written on it. */
export async function removeSurvey(ctx: ActiveContext, surveyId: string) {
  const desk = await iqacActor(ctx, DESK_WRITE);
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const s = await lockSurvey(tx, desk.schoolId, surveyId);
    if (s._count.responses > 0) throw new RuleRefusal("surveyDesk.refuseRemoveAnswered", 409);
    if (s.atr) throw new RuleRefusal("surveyDesk.refuseRemoveReport", 409);
    await tx.survey.delete({ where: { id: s.id } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.survey.remove", targetType: "Survey", targetId: s.id, meta: { kind: s.kind, title: s.title } }, tx);
  });
  return listSurveys(ctx);
}

/* ------------------------------------------------------- answers from paper */

const paperVersion = (r: { source: string | null; answersJson: string }): string => iqacHash(JSON.stringify([r.source, r.answersJson])).slice(0, 24);

/**
 * The answers typed in from paper, for whoever types them, while the survey runs. For the page alone and at no door:
 * one form's own answers are named by whose it is.
 */
export async function paperAnswers(ctx: ActiveContext, surveyId: string): Promise<{ id: string; source: string; answers: Record<string, number>; version: string }[]> {
  const desk = await iqacActor(ctx, DESK_WRITE);
  const s = await db.survey.findFirst({ where: { id: surveyId, schoolId: desk.schoolId }, select: { opensOn: true, closesOn: true, closedAt: true } });
  if (!s || statusOf(s, todayKey(await schoolZone(desk.schoolId))) !== "OPEN") return [];
  const rows = await db.surveyResponse.findMany({ where: { surveyId, schoolId: desk.schoolId, respondentHash: { startsWith: PAPER } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, source: true, answersJson: true } });
  return rows.map((r) => ({ id: r.id, source: r.source ?? "", answers: readJson<Record<string, number>>(r.answersJson, {}), version: paperVersion(r) }));
}

async function paperAnswer(tx: Tx, desk: Desk, surveyId: string, responseId: string) {
  const r = await tx.surveyResponse.findFirst({ where: { id: responseId, surveyId, schoolId: desk.schoolId, respondentHash: { startsWith: PAPER } }, select: { id: true, source: true, answersJson: true, createdAt: true, survey: { select: { kind: true, questionsJson: true, opensOn: true, closesOn: true } } } });
  if (!r) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  return r;
}

/** Put right an answer typed in from paper. The log says that it was done, and never an answer. */
export async function changePaperAnswer(ctx: ActiveContext, surveyId: string, responseId: string, input: z.infer<typeof surveyTranscribeSchema> & { seen: string }): Promise<void> {
  const desk = await iqacActor(ctx, DESK_WRITE);
  const today = todayKey(await schoolZone(desk.schoolId));
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await openToPaper(tx, desk.schoolId, surveyId, today);
    const r = await paperAnswer(tx, desk, surveyId, responseId);
    const to = { source: input.source, answersJson: JSON.stringify(checkedAnswers(readJsonArray<string>(r.survey.questionsJson), input.answers)) };
    if (paperVersion(to) === paperVersion(r)) return;
    if (paperVersion(r) !== input.seen) throw new RuleRefusal("surveyDesk.refusePaperChanged", 409);
    await tx.surveyResponse.update({ where: { id: r.id }, data: to });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.survey.paperChange", targetType: "Survey", targetId: surveyId, meta: { kind: r.survey.kind, answer: r.id } }, tx);
  });
}

/** Take back an answer typed in twice, or for another survey. */
export async function removePaperAnswer(ctx: ActiveContext, surveyId: string, responseId: string): Promise<void> {
  const desk = await iqacActor(ctx, DESK_WRITE);
  const today = todayKey(await schoolZone(desk.schoolId));
  const s = await db.survey.findFirst({ where: { id: surveyId, schoolId: desk.schoolId }, select: { opensOn: true, closesOn: true } });
  if (!s) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockYears(tx, desk.schoolId, [s.opensOn, s.closesOn].map(academicYearOf));
    await openToPaper(tx, desk.schoolId, surveyId, today);
    const r = await paperAnswer(tx, desk, surveyId, responseId);
    // A quality report counts who was asked by whether anybody answered: the only answer of a survey it has counted stays.
    if ((await tx.surveyResponse.count({ where: { surveyId, ...COUNTED_ANSWERS } })) === 1) {
      const holders = await holdersOf(desk.schoolId, tx);
      if ([r.survey.opensOn, r.survey.closesOn].some((day) => holders(day, r.createdAt).length > 0)) throw new RuleRefusal("surveyDesk.refusePaperHeld", 409);
    }
    await tx.surveyResponse.delete({ where: { id: r.id } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.survey.paperRemove", targetType: "Survey", targetId: surveyId, meta: { kind: r.survey.kind, answer: r.id } }, tx);
  });
}

/* ------------------------------------------------ course feedback for a term */

export type FeedbackCourse = { offeringId: string; code: string; name: string; division: string | null; teacher: string; registered: number; open: boolean };
export type FeedbackPlan = { terms: { id: string; name: string; academicYear: string }[]; term: { id: string; name: string } | null; departments: { id: string; name: string; courses: FeedbackCourse[] }[] };

/** Which of these courses have feedback open, or about to open. */
const openFeedback = async (client: Tx, schoolId: string, offeringIds: string[], today: string): Promise<Set<string | null>> =>
  new Set((await client.survey.findMany({ where: { schoolId, offeringId: { in: offeringIds }, ...FEEDBACK_NOT_OVER(today) }, select: { offeringId: true } })).map((s) => s.offeringId));

/** The courses of one term by the department that gives them, none cut: which of them have feedback open now, and how many students are registered on each. */
async function coursesOf(schoolId: string, termId: string, today: string): Promise<(FeedbackCourse & { department: { id: string; code: string; name: string } })[]> {
  const rows = await db.courseOffering.findMany({ where: { schoolId, termId }, select: { id: true, divisionId: true, facultyMembershipId: true, course: { select: { code: true, name: true, scheme: { select: { programme: { select: { department: { select: { id: true, code: true, name: true } } } } } } } } } });
  const ids = rows.map((o) => o.id);
  const [registered, open, divisions, teachers] = await Promise.all([
    db.courseRegistration.groupBy({ by: ["offeringId"], where: { schoolId, offeringId: { in: ids }, ...registeredStudying() }, _count: { _all: true } }),
    openFeedback(db, schoolId, ids, today),
    divisionNames(rows.map((o) => o.divisionId)),
    namesOf(rows.map((o) => o.facultyMembershipId)),
  ]);
  const count = new Map(registered.map((r) => [r.offeringId, r._count._all]));
  return rows
    .map((o) => ({ offeringId: o.id, code: o.course.code, name: o.course.name, division: (o.divisionId && divisions.get(o.divisionId)) || null, teacher: (o.facultyMembershipId && teachers.get(o.facultyMembershipId)) || "", registered: count.get(o.id) ?? 0, open: open.has(o.id), department: o.course.scheme.programme.department }))
    .sort((a, b) => a.department.code.localeCompare(b.department.code) || a.code.localeCompare(b.code) || (a.division ?? "").localeCompare(b.division ?? "") || a.offeringId.localeCompare(b.offeringId));
}

/** What the desk chooses from: the terms, and one term's courses by department; the running term where none is named. */
export async function feedbackPlan(ctx: ActiveContext, termId?: string): Promise<FeedbackPlan> {
  const desk = await iqacActor(ctx, DESK_WRITE);
  const today = todayKey(await schoolZone(desk.schoolId));
  const terms = await db.academicTerm.findMany({ where: { schoolId: desk.schoolId }, orderBy: [{ startsOn: "desc" }, { id: "asc" }], select: { id: true, name: true, academicYear: true } });
  const term = terms.find((x) => x.id === termId) ?? (await currentTerm(desk.schoolId, today));
  if (!term) return { terms, term: null, departments: [] };
  const departments = new Map<string, FeedbackPlan["departments"][number]>();
  for (const { department: d, ...course } of await coursesOf(desk.schoolId, term.id, today)) {
    if (!departments.has(d.id)) departments.set(d.id, { id: d.id, name: d.name, courses: [] });
    departments.get(d.id)!.courses.push(course);
  }
  return { terms, term: { id: term.id, name: term.name }, departments: [...departments.values()] };
}

/** "PHY101 Mechanics (FY A): " and the title everybody of the term reads; a long course name gives way. */
const courseTitle = (c: Pick<FeedbackCourse, "code" | "name" | "division">, title: string): string => {
  const end = `${c.division ? ` (${c.division})` : ""}: ${title}`;
  return `${`${c.code} ${c.name}`.slice(0, Math.max(1, 200 - end.length))}${end}`.slice(0, 200);
};

/** Open course feedback for every course of a term in the departments named, one survey each. A course with feedback open or about to open is left out, and one nobody is registered on. */
export async function openTermFeedback(ctx: ActiveContext, input: z.infer<typeof termFeedbackSchema>): Promise<z.infer<typeof termFeedbackResultSchema>> {
  const desk = await iqacActor(ctx, DESK_WRITE);
  const today = todayKey(await schoolZone(desk.schoolId));
  if (input.closesOn < input.opensOn) throw new RuleRefusal("iqac.refuseSurveyDays", 422, undefined, "closesOn");
  if (input.closesOn < today) throw new RuleRefusal("surveyDesk.refusePast", 422, undefined, "closesOn");
  const [term, departments] = await Promise.all([
    db.academicTerm.findFirst({ where: { id: input.termId, schoolId: desk.schoolId }, select: { id: true } }),
    db.department.count({ where: { schoolId: desk.schoolId, id: { in: input.departmentIds } } }),
  ]);
  if (!term) throw new RuleRefusal("surveyDesk.refuseTerm", 422, undefined, "termId");
  if (departments !== new Set(input.departmentIds).size) throw new RuleRefusal("surveyDesk.refuseDepartments", 422, undefined, "departmentIds");
  const chosen = (await coursesOf(desk.schoolId, term.id, today)).filter((c) => input.departmentIds.includes(c.department.id));
  const counts = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await lockSurveyOpening(tx, desk.schoolId);
    // Asked again under the lock: a second press, or a colleague, may have opened them meanwhile.
    const already = await openFeedback(tx, desk.schoolId, chosen.map((c) => c.offeringId), today);
    const left = chosen.filter((c) => !already.has(c.offeringId));
    const asks = left.filter((c) => c.registered > 0);
    if (asks.length > 0) {
      await tx.survey.createMany({ data: asks.map((c) => ({ schoolId: desk.schoolId, kind: "COURSE_FEEDBACK", title: courseTitle(c, input.title), opensOn: input.opensOn, closesOn: input.closesOn, offeringId: c.offeringId, termId: term.id, questionsJson: JSON.stringify(SURVEY_QUESTIONS.COURSE_FEEDBACK), salt: randomBytes(16).toString("hex"), createdByUserId: desk.userId })) });
      await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.survey.openTerm", targetType: "AcademicTerm", targetId: term.id, meta: { courses: asks.length, opensOn: input.opensOn, closesOn: input.closesOn } }, tx);
    }
    return { opened: asks.length, alreadyOpen: chosen.length - left.length, nobodyRegistered: left.length - asks.length };
  });
  return { ...(await listSurveys(ctx)), ...counts };
}

/* ------------------------------------------- what a lecturer and a head read */

const FEEDBACK_PAGE = 50;

/** Course feedback on the reader's own courses, and for a head on those of the department's teachers, the latest first. */
export async function courseFeedback(ctx: ActiveContext, page = 1): Promise<z.infer<typeof courseFeedbackSchema>> {
  const actor = await iqacActor(ctx, TEACHERS);
  await closeLapsedSurveys(new Date(), { schoolIds: [actor.schoolId] });
  const today = todayKey(await schoolZone(actor.schoolId));
  const teachers = actor.role === "HOD" ? (await departmentOf(actor.schoolId, actor.membershipId)).facultyIds : [actor.membershipId];
  const offerings = await db.courseOffering.findMany({ where: { schoolId: actor.schoolId, facultyMembershipId: { in: teachers } }, select: { id: true, divisionId: true, facultyMembershipId: true, course: { select: { code: true, name: true } }, term: { select: { name: true } } } });
  const where = { schoolId: actor.schoolId, kind: "COURSE_FEEDBACK", offeringId: { in: offerings.map((o) => o.id) } };
  const before = (page - 1) * FEEDBACK_PAGE;
  const [all, surveys] = await Promise.all([
    db.survey.count({ where }),
    db.survey.findMany({ where, orderBy: [{ closesOn: "desc" }, { id: "desc" }], skip: before, take: FEEDBACK_PAGE, select: { id: true, title: true, opensOn: true, closesOn: true, closedAt: true, offeringId: true, _count: { select: { responses: { where: COUNTED_ANSWERS } } } } }),
  ]);
  const of = new Map(offerings.map((o) => [o.id, o]));
  const shown = surveys.map((s) => of.get(s.offeringId!)!);
  // As surveyResults hides them: nothing while it runs, and nothing under five answers.
  const readable = surveys.filter((s) => statusOf(s, today) === "CLOSED" && s._count.responses >= SURVEY_MIN_RESPONSES).map((s) => s.id);
  const [divisions, names, answers] = await Promise.all([divisionNames(shown.map((o) => o.divisionId)), namesOf(shown.map((o) => o.facultyMembershipId)), db.surveyResponse.findMany({ where: { surveyId: { in: readable }, ...COUNTED_ANSWERS }, select: { surveyId: true, answersJson: true } })]);
  const given = new Map<string, Record<string, number>[]>();
  for (const a of answers) given.set(a.surveyId, [...(given.get(a.surveyId) ?? []), readJson<Record<string, number>>(a.answersJson, {})]);
  return {
    items: surveys.map((s, i) => {
      const o = shown[i]!;
      const mine = given.get(s.id);
      return { id: s.id, title: s.title, courseCode: o.course.code, courseName: o.course.name, term: o.term.name, division: (o.divisionId && divisions.get(o.divisionId)) || null, teacher: names.get(o.facultyMembershipId ?? "") ?? "", opensOn: s.opensOn, closesOn: s.closesOn, status: statusOf(s, today), responses: s._count.responses, mean: mine ? overallMean(mine) : null };
    }),
    notShown: Math.max(0, all - before - surveys.length),
  };
}
