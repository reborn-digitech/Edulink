import "server-only";
import { dateKeyInZone } from "../dates";
import { db } from "../db";
import { COUNTED_ANSWERS, SURVEY_MIN_RESPONSES } from "../iqac-rules";
import { factGroup, latestMoment, stepsReason } from "./context";
import { ticked } from "./entered";

/** The surveys: who was asked, what was done with the answers, and the students' satisfaction mean. */
export const surveys = factGroup("surveys", ["feedbackStakeholders", "feedbackProcess", "sssMean"], async (c, { set, because }) => {
  const now = latestMoment(c);
  const today = dateKeyInZone(now, c.zone);
  const [asked, reports] = await Promise.all([
    // The first-years' survey on ragging is the anti-ragging committee's and asks nobody about the teaching (iqac.ts AT_THE_DESK).
    db.survey.findMany({ where: { schoolId: c.schoolId, kind: { not: "RAGGING" }, opensOn: { lte: c.windowTo }, closesOn: { gte: c.windowFrom } }, select: { id: true, kind: true, title: true, closesOn: true, closedAt: true, _count: { select: { responses: { where: COUNTED_ANSWERS } } } } }),
    db.actionTakenReport.findMany({ where: { schoolId: c.schoolId }, select: { surveyId: true } }),
  ]);
  const answered = asked.filter((s) => s._count.responses > 0);
  const evidence = answered.map((s) => ({ type: "Survey", id: s.id, label: s.title }));
  const stakeholder = (...kinds: string[]) => answered.some((s) => kinds.includes(s.kind));
  set("feedbackStakeholders", [stakeholder("SSS", "COURSE_FEEDBACK", "EXIT"), stakeholder("TEACHER"), stakeholder("EMPLOYER"), stakeholder("ALUMNI")].filter(Boolean).length, { evidence });
  const reported = new Set(reports.map((a) => a.surveyId));
  // The latest closed first, by the day it really closed: the button may have closed it before its last day.
  const lastDay = (s: (typeof asked)[number]) => {
    const pressed = s.closedAt ? dateKeyInZone(s.closedAt, c.zone) : s.closesOn;
    return pressed < s.closesOn ? pressed : s.closesOn;
  };
  const closed = answered.filter((s) => (s.closedAt && s.closedAt <= now) || s.closesOn < today).sort((a, b) => lastDay(b).localeCompare(lastDay(a)));
  const readable = closed.filter((s) => s._count.responses >= SURVEY_MIN_RESPONSES);

  // NAAC grades the steps in their order: what was not analysed was not acted on. An action-taken report published here
  // is seen by the people asked, not on the college's website, so the last step is the coordinator's tick with its link.
  const tick = (code: string) => ticked(c.entered, "FEEDBACK", code);
  const shown = [
    ["COLLECTED", answered.length > 0 || tick("COLLECTED")],
    ["ANALYSED", readable.length > 0 || tick("ANALYSED")],
    ["ACTION_TAKEN", answered.some((s) => reported.has(s.id)) || tick("ACTION_TAKEN")],
    ["ON_WEBSITE", tick("ON_WEBSITE")],
  ] as const;
  const firstMissing = shown.findIndex(([, done]) => !done);
  const counted = shown.slice(0, firstMissing === -1 ? shown.length : firstMissing);
  set("feedbackProcess", counted.length, { evidence });
  because("feedbackProcess", stepsReason(counted.map(([code]) => code), shown.filter(([, done]) => !done).map(([code]) => code)));

  // The SSS mean is the survey's anonymity floor's as much as its counts are (campaign S-17): only a
  // CLOSED survey — so the figure cannot move answer by answer, which would let two readings a
  // response apart difference out one student's answers — and only with SURVEY_MIN_RESPONSES or more.
  // A smaller one that closed later is passed over and named, so a trial never takes the full survey's place.
  const sss = readable.find((s) => s.kind === "SSS");
  const closedSss = closed.filter((s) => s.kind === "SSS");
  const passedOver = closedSss.slice(0, sss ? closedSss.indexOf(sss) : undefined);
  if (!sss) set("sssMean", null, { module: "SSS", evidence: passedOver.map((s) => ({ type: "Survey", id: s.id, label: s.title })) });
  else {
    const responses = await db.surveyResponse.findMany({ where: { surveyId: sss.id }, select: { answersJson: true } });
    const all = responses.flatMap((r) => Object.values(JSON.parse(r.answersJson) as Record<string, number>)).filter((v) => typeof v === "number");
    set("sssMean", all.length > 0 ? Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 100) / 100 : null, { module: "SSS", evidence: [{ type: "Survey", id: sss.id, label: sss.title }] });
  }
  if (passedOver.length > 0) because("sssMean", `passed:${passedOver.map((s) => s.title).join("; ")}`);
});
