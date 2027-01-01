"use server";

import { annualPartSaveSchema, annualReportCloseSchema, annualReportSaveSchema, auditSaveSchema, COMMITTEE_REPORT_HEADINGS, developmentReportSaveSchema, developmentPlanSaveSchema, myActionReportSchema, qualityActionDoneSchema, qualityActionSaveSchema } from "@edulink/contracts";
import { closeAnnualReport, saveAnnualPart, saveAnnualReport } from "@/lib/annual-report";
import { saveCommitteeReport } from "@/lib/development-committee";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { dropUnlessHeld, ticketForStored } from "@/lib/fresh-file";
import { field } from "@/lib/module-actions";
import { finishQualityAction, removeAudit, removeDevelopmentPlan, removeQualityAction, reportMyAction, saveAudit, saveDevelopmentPlan, saveQualityAction } from "@/lib/quality-plan";
import type { ActiveContext } from "@/lib/session";
import { requireApiUser } from "@/lib/tenancy";
import { storeAttachments } from "@/lib/uploads";

/** The plan, the audits' findings and the two yearly reports from the web; who may write is decided in lib/. Only async functions exported. */
const PLAN = { revalidate: ["/iqac/plan", "/staff/points", "/hod/annual-report"] };
const REPORTS = { revalidate: ["/iqac/plan/annual", "/hod/annual-report"] };

/** Runs with the file the form carries, if it carries one, stored under the person's own ticket; thrown away again where the save refuses. */
async function withPaper<T>(ctx: ActiveContext, form: FormData, name: string, work: (fileId: string | undefined) => Promise<T>): Promise<T> {
  const file = form.get(name);
  const stored = file instanceof File && file.size > 0 ? (await storeAttachments([file], { max: 1 }))[0] : undefined;
  try {
    return await work(stored ? await ticketForStored(ctx.user.id, stored) : undefined);
  } catch (error) {
    if (stored) await dropUnlessHeld(stored);
    throw error;
  }
}
const some = (form: FormData, name: string) => field(form, name) || null;
const numberIn = (form: FormData, name: string): number | null => (field(form, name) === "" ? null : Number(field(form, name)));

export async function saveDevelopmentPlanAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const input = developmentPlanSaveSchema.parse({ year: Number(field(form, "year")), toYear: Number(field(form, "toYear")), vision: field(form, "vision"), mission: field(form, "mission"), approvedOn: some(form, "approvedOn"), version: field(form, "version") || undefined });
    const { changed } = await saveDevelopmentPlan(await requireApiUser(), input);
    return changed ? "qualityPlan.planSaved" : "qualityPlan.already";
  }, PLAN);
}
export async function removeDevelopmentPlanAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await removeDevelopmentPlan(await requireApiUser(), Number(field(form, "year")));
    return "qualityPlan.removed";
  }, PLAN);
}

/** A goal's boxes are `target.2026` and `reached.2026`, one pair for each year drawn; a year with no target is left out, and what was reached with no target for it is said to be missing one. */
export async function saveQualityActionAction(previous: FormState, form: FormData): Promise<FormState> {
  const years = [...form.keys()].flatMap((k) => (k.startsWith("target.") ? [Number(k.slice(7))] : [])).filter((y) => field(form, `target.${y}`) !== "" || field(form, `reached.${y}`) !== "");
  // A year's refusal names it by its place among those sent; it belongs at the box of that year.
  const boxes = Object.fromEntries(years.flatMap((y, i) => [[`targets.years.${i}.target`, `target.${y}`], [`targets.years.${i}.reached`, `reached.${y}`]]));
  return answerForm(previous, form, async () => {
    const id = field(form, "actionId");
    const goal = field(form, "goal") === "1";
    const input = qualityActionSaveSchema.parse({
      ...(id ? { id, version: field(form, "version") } : {}),
      activityId: some(form, "activityId"),
      year: numberIn(form, "year"),
      departmentId: some(form, "departmentId"),
      title: field(form, "title"),
      targets: goal ? { unit: field(form, "unit"), start: field(form, "startValue") === "" ? null : { year: Number(field(form, "startYear")), value: Number(field(form, "startValue")) }, years: years.map((y) => ({ year: y, target: numberIn(form, `target.${y}`), reached: numberIn(form, `reached.${y}`) })) } : null,
      ownerMembershipId: some(form, "ownerMembershipId"),
      dueOn: some(form, "dueOn"),
    });
    const { changed } = await saveQualityAction(await requireApiUser(), input);
    return changed ? (!goal ? "qualityPlan.findingSaved" : field(form, "year") ? "qualityPlan.goalSaved" : "qualityPlan.targetSaved") : "qualityPlan.already";
  }, { ...PLAN, fields: { ...boxes, "targets.start": "startYear", "targets.start.value": "startValue", "targets.start.year": "startYear", "targets.unit": "unit" } });
}
export async function finishQualityActionAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    // Closing with the day's box emptied is refused at the box: as null it would save the row as still open.
    const closedOn = field(form, "step") === "close" ? field(form, "closedOn") : null;
    const out = await withPaper(ctx, form, "paper", (fileId) => finishQualityAction(ctx, field(form, "actionId"), qualityActionDoneSchema.parse({ action: field(form, "action"), closedOn, ...(fileId ? { fileId } : form.get("dropPaper") ? { fileId: null } : {}), version: field(form, "version") })));
    return out.closed ? "qualityPlan.closed" : field(form, "step") === "open" ? "qualityPlan.opened" : "qualityPlan.doneSaved";
  }, PLAN);
}
export async function removeQualityActionAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await removeQualityAction(await requireApiUser(), field(form, "actionId"));
    return "qualityPlan.removed";
  }, PLAN);
}

export async function saveAuditAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const id = field(form, "auditId");
    const { changed } = await withPaper(ctx, form, "paper", (fileId) =>
      saveAudit(ctx, auditSaveSchema.parse({
        ...(id ? { id, version: field(form, "version") } : {}),
        kind: field(form, "kind"),
        title: field(form, "title"),
        at: field(form, "at"),
        departmentId: some(form, "departmentId"),
        audit: { from: field(form, "from") || undefined, to: field(form, "to") || undefined, auditors: field(form, "auditors").split(/\r?\n/).map((x) => x.trim()).filter(Boolean), grade: field(form, "grade"), covers: field(form, "covers") },
        ...(fileId ? { fileId } : form.get("dropPaper") ? { fileId: null } : {}),
      })),
    );
    return changed ? "qualityPlan.auditSaved" : "qualityPlan.already";
  }, { ...PLAN, revalidate: [...PLAN.revalidate, "/iqac/registers"], fields: { "audit.to": "to", "audit.from": "from", "audit.auditors": "auditors", audit: "auditors" } });
}
export async function removeAuditAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await removeAudit(await requireApiUser(), field(form, "auditId"));
    return "qualityPlan.removed";
  }, { revalidate: [...PLAN.revalidate, "/iqac/registers"] });
}

/** From "Points I answer": what the person named did about it. */
export async function reportMyActionAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    await withPaper(ctx, form, "paper", (fileId) => reportMyAction(ctx, field(form, "actionId"), myActionReportSchema.parse({ action: field(form, "action"), lastAction: field(form, "lastAction"), ...(fileId ? { fileId } : form.get("dropPaper") ? { fileId: null } : {}) })));
    return "qualityPlan.doneSaved";
  }, PLAN);
}

export async function saveCommitteeReportAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const input = developmentReportSaveSchema.parse({ year: Number(field(form, "year")), text: Object.fromEntries(COMMITTEE_REPORT_HEADINGS.map((h) => [h, field(form, `text.${h}`)])), sentOn: some(form, "sentOn"), version: field(form, "version") });
    const { changed, sent } = await saveCommitteeReport(await requireApiUser(), input);
    return !changed ? "qualityPlan.already" : sent ? "qualityPlan.reportSent" : "qualityPlan.reportSaved";
  }, { revalidate: ["/iqac/plan/committee"] });
}

export async function saveAnnualReportAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const input = annualReportSaveSchema.parse({ year: Number(field(form, "year")), partsDueOn: some(form, "partsDueOn"), foreword: field(form, "foreword"), version: field(form, "version") });
    const { changed, told } = await saveAnnualReport(await requireApiUser(), input);
    return !changed ? "qualityPlan.already" : told ? { key: told === 1 ? "qualityPlan.reportSavedToldOne" : "qualityPlan.reportSavedTold", vars: { count: told } } : "qualityPlan.reportSaved";
  }, REPORTS);
}
export async function closeAnnualReportAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const { year, closed } = annualReportCloseSchema.parse({ year: Number(field(form, "year")), closed: field(form, "closed") === "1" });
    await closeAnnualReport(await requireApiUser(), year, closed);
    return closed ? "qualityPlan.reportClosed" : "qualityPlan.reportOpened";
  }, REPORTS);
}
export async function saveAnnualPartAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const { sent } = await saveAnnualPart(await requireApiUser(), annualPartSaveSchema.parse({ year: Number(field(form, "year")), departmentId: field(form, "departmentId"), text: field(form, "text"), send: field(form, "send") === "1", version: field(form, "version") }));
    return sent ? "qualityPlan.partSent" : "qualityPlan.partKept";
  }, REPORTS);
}
