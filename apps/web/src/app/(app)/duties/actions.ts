"use server";

import { academicYearOf, corpsActivityChangeSchema, corpsActivitySaveSchema, corpsEnrolSchema, corpsLeaveSchema, examSquadVisitSaveSchema, fresherMentorSaveSchema, labBreakageSaveSchema, raggingSurveysOpenSchema, lessonObservationSaveSchema, practicePostingCancelSchema, practicePostingSaveSchema, practiceSchoolSaveSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { field, intField, runAction } from "@/lib/module-actions";
import { sessionLabel } from "@/lib/approvals";
import { RuleRefusal } from "@/lib/rule-refusal";
import { recordLabBreakage, recordSquadVisit } from "@/lib/duty-desks";
import { addLessonObservation, cancelPracticePosting, savePracticePosting, savePracticeSchool } from "@/lib/teaching-practice";
import { removeAntiRaggingRound, saveAntiRaggingRound } from "@/lib/anti-ragging";
import { saveFresherMentors } from "@/lib/fresher-mentors";
import { openRaggingSurveys, removeRaggingSurvey } from "@/lib/ragging-surveys";
import { schoolZone } from "@/lib/school-zone";
import { roundOfForm } from "@/lib/squad-rounds";
import { addCorpsActivity, enrolInCorps, leaveCorps, removeCorpsActivity, updateCorpsActivity } from "@/lib/corps";
import { moreOf } from "@/lib/activity-form";

/**
 * The duties' desks' writes from the web (5 Oct 2026): a breakage in a lab,
 * the teaching-practice schools, postings and observations, the NSS and NCC
 * units' enrolments and activities, a flying squad's visit. Who may make each
 * is the library's to decide (deskCaller: the duty, or the office). Only async
 * functions are exported.
 */

/** A round of the anti-ragging squad, logged or corrected on its own page (29 Dec 2026). */
export async function antiRaggingRoundAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const round = roundOfForm(form, await schoolZone(ctx.schoolId));
    await saveAntiRaggingRound(ctx, round);
    return round.id ? "duties.antiRagging.corrected" : "collegeOffice.squadLogged";
  }, { revalidate: ["/duties/anti-ragging"] });
}

export async function removeAntiRaggingRoundAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await removeAntiRaggingRound(await requireApiUser(), field(form, "id"));
    return "duties.antiRagging.removed";
  }, { revalidate: ["/duties/anti-ragging"] });
}

/** Ticked freshers given a senior, or with the button `take` left without one. A tick carries the senior the page showed. */
export async function fresherMentorsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const senior = field(form, "seniorMembershipId");
    const ticked = form.getAll("freshers").map((v) => String(v).split("|"));
    if (ticked.length === 0) throw new RuleRefusal("duties.freshers.refuseFresher", 422, undefined, "freshers");
    if (field(form, "do") !== "take" && !senior) throw new RuleRefusal("duties.freshers.refuseSenior", 422, undefined, "seniorMembershipId");
    const { changed } = await saveFresherMentors(await requireApiUser(), fresherMentorSaveSchema.parse({ seniorMembershipId: field(form, "do") === "take" ? null : senior, freshers: ticked.map(([membershipId, was]) => ({ membershipId, was: was || null })) }));
    return changed ? { key: "duties.freshers.saved", vars: { count: changed } } : "duties.freshers.nothingChanged";
  }, { revalidate: ["/duties/anti-ragging/mentors"] });
}

export async function openRaggingSurveysAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const { opened } = await openRaggingSurveys(await requireApiUser(), raggingSurveysOpenSchema.parse({ firstDay: field(form, "firstDay"), title: field(form, "title") }));
    return opened ? { key: "raggingSurvey.opened", vars: { count: opened } } : "raggingSurvey.openAlready";
  }, { revalidate: ["/duties/anti-ragging/surveys"] });
}

export async function removeRaggingSurveyAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await removeRaggingSurvey(await requireApiUser(), field(form, "surveyId"), field(form, "rest") === "on");
    return "raggingSurvey.removed";
  }, { revalidate: ["/duties/anti-ragging/surveys"] });
}

export async function labBreakageAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await recordLabBreakage(await requireApiUser(), labBreakageSaveSchema.parse({ roomId: field(form, "roomId"), itemCode: field(form, "itemCode"), quantity: intField(form, "quantity"), note: field(form, "note") }));
    return "duties.lab.breakageSaved";
  }, { revalidate: ["/duties/lab"] });
}

export async function practiceSchoolAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const udise = field(form, "udise");
    await savePracticeSchool(await requireApiUser(), practiceSchoolSaveSchema.parse({ id: field(form, "id") || undefined, name: field(form, "name"), udise: udise || null, contact: field(form, "contact") }));
    return "duties.teachingPractice.schoolSaved";
  }, { revalidate: ["/duties/teaching-practice"] });
}

export async function practicePostingAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await savePracticePosting(await requireApiUser(), practicePostingSaveSchema.parse({ id: field(form, "id") || undefined, studentMembershipId: field(form, "studentMembershipId"), practiceSchoolId: field(form, "practiceSchoolId"), from: field(form, "from"), to: field(form, "to"), lessonsPlanned: intField(form, "lessonsPlanned") }));
    return "duties.teachingPractice.postingSaved";
  }, { revalidate: ["/duties/teaching-practice"] });
}

export async function cancelPracticePostingAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await cancelPracticePosting(await requireApiUser(), field(form, "postingId"), practicePostingCancelSchema.parse({ reason: field(form, "reason") }));
    return "duties.teachingPractice.postingCancelled";
  }, { revalidate: ["/duties/teaching-practice"] });
}

export async function lessonObservationAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await addLessonObservation(await requireApiUser(), field(form, "postingId"), lessonObservationSaveSchema.parse({ id: field(form, "id") || undefined, at: field(form, "at"), grade: field(form, "grade"), note: field(form, "note") }));
    return "duties.teachingPractice.observationSaved";
  }, { revalidate: ["/duties/teaching-practice"] });
}

const corpsOf = (form: FormData) => (field(form, "corps") === "NCC" ? "NCC" : "NSS");
const corpsPath = (corps: "NSS" | "NCC") => (corps === "NCC" ? "/duties/ncc" : "/duties/nss");

export async function enrolCorpsAction(previous: FormState, form: FormData): Promise<FormState> {
  const corps = corpsOf(form);
  return answerForm(previous, form, async () => {
    const ids = form.getAll("student").map(String).filter(Boolean);
    if (!ids.length) throw new RuleRefusal("streamRecords.chooseStudents", 422);
    await enrolInCorps(await requireApiUser(), corps, corpsEnrolSchema.parse({ studentMembershipIds: ids, unit: field(form, "unit"), enrolledOn: field(form, "enrolledOn") || undefined }));
    return "duties.corps.enrolled";
  }, { revalidate: [corpsPath(corps)] });
}

export async function leaveCorpsAction(form: FormData): Promise<void> {
  const corps = corpsOf(form);
  await runAction(corpsPath(corps), async () => {
    await leaveCorps(await requireApiUser(), corps, corpsLeaveSchema.parse({ studentMembershipIds: [field(form, "studentMembershipId")], on: field(form, "on") }));
    return "duties.corps.left";
  });
}

export async function corpsActivityAction(previous: FormState, form: FormData): Promise<FormState> {
  const corps = corpsOf(form);
  return answerForm(previous, form, async () => {
    const saved = corpsActivitySaveSchema.parse(corpsActivityOf(form));
    await addCorpsActivity(await requireApiUser(), corps, saved);
    // Not on the page it was entered on, whose list would go on without it.
    const year = academicYearOf(saved.at);
    return String(year) === field(form, "year") ? "duties.corps.activitySaved" : { key: "duties.corps.activitySaved", note: { key: "duties.corps.activitySavedIn", vars: { year: sessionLabel(year) } } };
  }, { revalidate: [corpsPath(corps)] });
}

export async function changeCorpsActivityAction(previous: FormState, form: FormData): Promise<FormState> {
  const corps = corpsOf(form);
  return answerForm(previous, form, async () => {
    await updateCorpsActivity(await requireApiUser(), corps, field(form, "activityId"), corpsActivityChangeSchema.parse({ ...corpsActivityOf(form), version: field(form, "version") }));
    return "iqac.activityDetail.changed";
  }, { revalidate: [corpsPath(corps)] });
}

/** The desk of the year the form was opened on. */
function corpsYearPath(form: FormData): string {
  const year = field(form, "year");
  return corpsPath(corpsOf(form)) + (/^\d{4}$/.test(year) ? `?year=${year}` : "");
}

function corpsActivityOf(form: FormData) {
  const hours = Number(field(form, "hours").replace(",", "."));
  if (!Number.isFinite(hours)) throw new RuleRefusal("duties.corps.refuseHours", 422, undefined, "hours");
  return { title: field(form, "title"), at: field(form, "at"), hours, camp: field(form, "camp") === "on", nationalDay: field(form, "nationalDay") === "on", participantMembershipIds: form.getAll("participant").map(String).filter(Boolean), ...moreOf(form) };
}

export async function removeCorpsActivityAction(form: FormData): Promise<void> {
  const corps = corpsOf(form);
  await runAction(corpsYearPath(form), async () => {
    await removeCorpsActivity(await requireApiUser(), corps, field(form, "activityId"));
    return "duties.corps.activityRemoved";
  });
}

export async function squadVisitAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const [scheduleId, examRoomId] = field(form, "hall").split("|");
    await recordSquadVisit(await requireApiUser(), examSquadVisitSaveSchema.parse({ scheduleId: scheduleId ?? "", examRoomId: examRoomId || null, members: field(form, "members"), flagged: field(form, "flagged") === "on", note: field(form, "note"), studentMembershipIds: field(form, "flagged") === "on" ? form.getAll("student").map(String) : [] }));
    return "duties.examSquad.visitSaved";
  }, { revalidate: ["/duties/exam-squad"], fields: { scheduleId: "hall", examRoomId: "hall", studentMembershipIds: "" } });
}
