"use server";

import { redirect } from "next/navigation";
import { caseAppealResultSchema, caseAppealSchema, caseDisciplineOpenSchema, caseFindingSaveSchema, caseHoldSaveSchema, caseOrderDecideSchema, caseOrderProposeSchema, casePersonAddSchema, casePersonRemoveSchema, caseStepSaveSchema, caseStepStrikeSchema, type CasePeopleFound } from "@edulink/contracts";
import { findForDiscipline, openDiscipline } from "@/lib/cases/discipline";
import { caseDoor, decideOrder, enterAppeal, enterAppealResult, proposeOrder, setHold, takeBackOrder } from "@/lib/cases/orders";
import { typedNameChosen } from "@/lib/cases/typed-name";
import { addPerson, addStep, enterFinding, removePerson, strikeOut } from "@/lib/cases/work";
import { dateKeyInZone, isDateKey, todayKey, zonedStartOfDay } from "@/lib/dates";
import { answerForm, type FormDone } from "@/lib/form-action";
import { withPaper } from "@/lib/form-paper";
import type { FormState } from "@/lib/form-state";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { field } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { schoolZone } from "@/lib/school-zone";
import type { ActiveContext } from "@/lib/session";
import { requireApiUser } from "@/lib/tenancy";

/** The web's writes in a matter of discipline (24 Dec 2026). Who may make each is lib/cases's to decide. Only async functions exported. */
const LIST = "/cases/discipline";

/** The day typed in the form, as an instant: for the day the page was drawn on, the minute it was drawn, so that a form sent twice is one step; the start of any other day. */
async function instantOf(ctx: ActiveContext, form: FormData): Promise<string> {
  const day = field(form, "on");
  if (!isDateKey(day)) throw new RuleRefusal("refusal.required", 422, undefined, "on");
  const zone = await schoolZone(ctx.schoolId);
  const drawn = new Date(field(form, "drawnAt"));
  if (!Number.isNaN(drawn.getTime()) && drawn <= new Date() && dateKeyInZone(drawn, zone) === day) return drawn.toISOString();
  return day === todayKey(zone) ? new Date().toISOString() : zonedStartOfDay(day, zone).toISOString();
}

/** A write in one matter, its two pages drawn afresh; `at` is the field `on` and the paper the field `file`. */
const inMatter = (previous: FormState, form: FormData, work: (ctx: ActiveContext, caseId: string) => Promise<FormDone>) =>
  answerForm(previous, form, async () => work(await requireApiUser(), field(form, "caseId")), { revalidate: [LIST, `${LIST}/${field(form, "caseId")}`], fields: { at: "on", fileId: "", membershipId: "membershipId" } });

/** The accounts of the college by name, for the office; null where they could not be asked. */
export async function findStudentsAction(q: string): Promise<CasePeopleFound | null> {
  return findForDiscipline(await requireApiUser(), q, true).catch(() => null);
}
export async function findPeopleAction(q: string): Promise<CasePeopleFound | null> {
  return findForDiscipline(await requireApiUser(), q, false).catch(() => null);
}

export async function openDisciplineAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const made = await openDiscipline(ctx, caseDisciplineOpenSchema.parse({ studentMembershipId: field(form, "studentMembershipId"), charge: field(form, "charge"), incidentId: field(form, "incidentId") || null, incidentOn: field(form, "incidentOn") || null, receivedAt: await instantOf(ctx, form) }));
      return redirect(`${LIST}/${made.id}`);
    },
    { revalidate: [LIST], fields: { receivedAt: "on" } },
  );
}

export async function addPersonAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    const membershipId = field(form, "membershipId") || null;
    await addPerson(ctx, caseId, casePersonAddSchema.parse({ part: field(form, "part"), membershipId, typedName: membershipId ? null : field(form, "typedName") || null, typedPartyId: typedNameChosen(form, membershipId) }));
    return "discipline.personAdded";
  });
}

export async function removePersonAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    await removePerson(ctx, caseId, field(form, "partyId"), casePersonRemoveSchema.parse({ reason: field(form, "reason") }).reason);
    return "casePages.personGone";
  });
}

export async function addStepAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    const at = await instantOf(ctx, form);
    await withPaper(ctx, form, (fileId) => addStep(ctx, caseId, caseStepSaveSchema.parse({ code: field(form, "code"), at, note: field(form, "note"), partyId: field(form, "partyId") || null, fileId })));
    return "discipline.stepDone";
  });
}

export async function strikeStepAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    await strikeOut(ctx, caseId, field(form, "stepId"), caseStepStrikeSchema.parse({ reason: field(form, "reason") }).reason);
    return "discipline.strikeDone";
  });
}

/** Without a finding chosen the one that stands is taken back. */
export async function findingAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    const finding = field(form, "finding") || null;
    const { warnings } = await enterFinding(ctx, caseId, caseFindingSaveSchema.parse({ finding, note: field(form, "note") }));
    const key: TranslationKey = finding ? "discipline.findingDone" : "discipline.findingBack";
    return warnings.includes("NO_HEARING") ? { key, note: { key: "discipline.noHearing" } } : key;
  });
}

export async function proposeAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    const suspension = field(form, "actionCode") === "SUSPENSION";
    await proposeOrder(caseDoor(ctx), caseId, caseOrderProposeSchema.parse({ partyId: field(form, "partyId") || null, actionCode: field(form, "actionCode"), fromOn: (suspension && field(form, "fromOn")) || null, toOn: (suspension && field(form, "toOn")) || null, reasons: field(form, "reasons"), note: field(form, "note") }));
    return "discipline.proposed";
  });
}

export async function decideAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    const at = await instantOf(ctx, form);
    await withPaper(ctx, form, (fileId) => decideOrder(caseDoor(ctx), caseId, field(form, "orderId"), caseOrderDecideSchema.parse({ approve: field(form, "approve") === "yes", inNameOf: field(form, "inNameOf"), reasons: field(form, "reasons"), at, fileId })));
    return "discipline.decided";
  });
}

export async function takeBackAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    await takeBackOrder(caseDoor(ctx), caseId, field(form, "orderId"), caseStepStrikeSchema.parse({ reason: field(form, "reason") }).reason);
    return "discipline.takenBack";
  });
}

export async function appealAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    const at = await instantOf(ctx, form);
    await withPaper(ctx, form, (fileId) => enterAppeal(caseDoor(ctx), caseId, caseAppealSchema.parse({ partyId: field(form, "partyId") || null, to: field(form, "to") || undefined, at, note: field(form, "note"), fileId })));
    return "discipline.appealEntered";
  });
}

export async function appealResultAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    const at = await instantOf(ctx, form);
    await withPaper(ctx, form, (fileId) => enterAppealResult(caseDoor(ctx), caseId, caseAppealResultSchema.parse({ at, orderStands: field(form, "orderStands") === "yes", note: field(form, "note"), fileId })));
    return "discipline.resultEntered";
  });
}

export async function holdAction(previous: FormState, form: FormData): Promise<FormState> {
  return inMatter(previous, form, async (ctx, caseId) => {
    await setHold(caseDoor(ctx), caseId, caseHoldSaveSchema.parse({ hold: field(form, "hold") || null, lift: field(form, "lift") || undefined, at: new Date().toISOString(), note: field(form, "note") }));
    return "discipline.holdDone";
  });
}
