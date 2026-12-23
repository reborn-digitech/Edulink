"use server";

import { redirect } from "next/navigation";
import {
  caseAboutSchema,
  caseAppealResultSchema,
  caseAppealSchema,
  caseEnterSchema,
  caseFindingSaveSchema,
  caseHoldSaveSchema,
  caseLateSchema,
  caseOrderDecideSchema,
  caseOrderProposeSchema,
  casePeopleFindSchema,
  casePersonAddSchema,
  casePersonRemoveSchema,
  caseStepSaveSchema,
  caseStepStrikeSchema,
  type CasePeopleFound,
} from "@edulink/contracts";
import { indiaInstantOfLocalInput } from "@/lib/dates";
import { answerForm, type FormDone } from "@/lib/form-action";
import { refusalOf, type FieldMap, type FormState } from "@/lib/form-state";
import { dropUnlessHeld, ticketForStored } from "@/lib/fresh-file";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { getT } from "@/lib/i18n/server";
import { RuleRefusal } from "@/lib/rule-refusal";
import type { ActiveContext } from "@/lib/session";
import { requireApiUser } from "@/lib/tenancy";
import { storeAttachments } from "@/lib/uploads";
import { mayStillOpen } from "@/lib/cases/desk";
import { typedNameChosen } from "@/lib/cases/typed-name";
import { caseDoor, decideOrder, enterAppeal, enterAppealResult, proposeOrder, setHold, takeBackOrder } from "@/lib/cases/orders";
import { addPerson, addStep, answerAbout, enterCase, enterFinding, findPeople, removePerson, strikeOut, writeLateReason } from "@/lib/cases/work";

/**
 * The forms of the pages called Cases (24 Dec 2026). Each calls the function its door under /api/v1/cases calls, which asks
 * who the person is and what stands in the case; nothing is decided here. After a write the case may be closed to whoever
 * wrote it, and then they are taken to the list.
 */
const str = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
const orNull = (f: FormData, name: string) => str(f, name) || null;
/** An hour typed at the college, or what the schema will refuse as no time at all. */
const at = (f: FormData, name = "at") => indiaInstantOfLocalInput(str(f, name)) ?? "";
const members = (f: FormData) => f.getAll("memberIds").map(String);

class FormError extends Error {
  override name = "FormError";
}
function parsed<T>(result: { success: true; data: T } | { success: false; error?: unknown }): T {
  if (!result.success) throw Object.assign(new FormError(), { cause: result.error });
  return result.data;
}
/** The people a form names, as its picker sends them; what is not a list is nobody. */
function people(f: FormData): unknown[] {
  try {
    const list: unknown = JSON.parse(str(f, "people") || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
/** What was written comes with a warning: the first is said beside the form, and all of them stand on the case. */
const done = (key: TranslationKey, warnings: readonly string[]): FormDone => (warnings[0] ? { key, note: { key: `casePages.warning.${warnings[0]}` as TranslationKey } } : key);

/**
 * A failure that is no refusal is logged by its kind alone: the database's own message can hold the words of the complaint
 * and the names typed with it, and no log keeps those.
 */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const digest = (error as { digest?: unknown } | null)?.digest;
    if (refusalOf(error, await getT()) || (typeof digest === "string" && digest.startsWith("NEXT_"))) throw error;
    console.error("[cases/actions]", error instanceof Error ? error.name : "error");
    throw new RuleRefusal("common.somethingWrong", 422);
  }
}

async function onCase(previous: FormState, f: FormData, work: (ctx: ActiveContext, caseId: string) => Promise<FormDone>, fields?: FieldMap): Promise<FormState> {
  const caseId = str(f, "caseId");
  return answerForm(
    previous,
    f,
    () => guarded(async () => {
      const ctx = await requireApiUser();
      const said = await work(ctx, caseId);
      if (!(await mayStillOpen(ctx, caseId))) redirect("/cases");
      return said;
    }),
    { revalidate: [`/cases/${caseId}`, "/cases"], fields },
  );
}
/** The form's paper, stored and put on the caller's own ticket, as the phone's upload is; thrown away again if the write is refused. */
async function withPaper(ctx: ActiveContext, f: FormData, work: (fileId: string | null) => Promise<FormDone>): Promise<FormDone> {
  const file = f.get("file");
  const [stored] = file instanceof File && file.size > 0 ? await storeAttachments([file], { max: 1 }) : [];
  try {
    return await work(stored ? await ticketForStored(ctx.user.id, stored) : null);
  } catch (error) {
    if (stored) await dropUnlessHeld(stored);
    throw error;
  }
}

/** The college's accounts by name, for the picker. */
export async function findPeopleAction(q: string): Promise<CasePeopleFound | { refused: string }> {
  try {
    return await findPeople(await requireApiUser(), parsed(casePeopleFindSchema.safeParse({ q })).q);
  } catch (error) {
    const t = await getT();
    const refusal = refusalOf(error, t);
    // The error alone, and never the name that was looked for.
    if (!refusal) console.error("[findPeopleAction]", error instanceof Error ? error.name : "error");
    return { refused: refusal?.message ?? t("common.somethingWrong") };
  }
}

export async function enterCaseAction(previous: FormState, f: FormData): Promise<FormState> {
  return answerForm(
    previous,
    f,
    () => guarded(async () => {
      const ctx = await requireApiUser();
      const named = people(f);
      if (named.length === 0) throw new RuleRefusal("casePages.pickNeed", 422, undefined, "people");
      const made = await enterCase(ctx, parsed(caseEnterSchema.safeParse({ kind: str(f, "kind"), receivedHow: str(f, "receivedHow"), receivedAt: at(f, "receivedAt"), text: str(f, "text"), incidentOn: orNull(f, "incidentOn"), lateReason: str(f, "lateReason"), people: named })));
      return redirect((await mayStillOpen(ctx, made.id)) ? `/cases/${made.id}` : "/cases");
    }),
    { revalidate: ["/cases"] },
  );
}

/** Every dated step of the plain form, the hearing with who sat, and a member let in. */
export async function addStepAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) =>
    withPaper(ctx, f, async (fileId) => {
      const letIn = str(f, "code") === "MEMBER_LET_IN";
      const made = await addStep(ctx, caseId, parsed(caseStepSaveSchema.safeParse({ code: str(f, "code"), at: letIn ? new Date().toISOString() : at(f), partyId: orNull(f, "partyId"), note: str(f, "note"), fileId, memberIds: members(f) })));
      return done("casePages.stepSaved", made.warnings);
    }), { fileId: "file" });
}
/** A member's own word that they are too close to the case, which closes it to them at once. */
export async function stepAsideAction(previous: FormState, f: FormData): Promise<FormState> {
  return answerForm(
    previous,
    f,
    () => guarded(async () => {
      await addStep(await requireApiUser(), str(f, "caseId"), parsed(caseStepSaveSchema.safeParse({ code: "STEPPED_ASIDE", at: new Date().toISOString(), note: str(f, "note") })));
      return redirect("/cases?aside=1");
    }),
    { revalidate: ["/cases"] },
  );
}
export async function strikeAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) => done("casePages.struckDone", (await strikeOut(ctx, caseId, str(f, "stepId"), parsed(caseStepStrikeSchema.safeParse({ reason: str(f, "reason") })).reason)).warnings));
}
export async function findingAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) => {
    // "NONE" takes the finding back; nothing chosen is no answer.
    const said = str(f, "finding");
    const input = parsed(caseFindingSaveSchema.safeParse({ finding: said === "NONE" ? null : said, note: str(f, "note") }));
    return done(input.finding === null ? "casePages.findingBack" : "casePages.findingSaved", (await enterFinding(ctx, caseId, input)).warnings);
  });
}
export async function lateReasonAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) => done("casePages.lateSaved", (await writeLateReason(ctx, caseId, parsed(caseLateSchema.safeParse({ reason: str(f, "reason") })).reason)).warnings));
}
export async function addPersonAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(
    previous,
    f,
    async (ctx, caseId) => {
      const [one] = people(f);
      if (!one) throw new RuleRefusal("casePages.pickNeed", 422, undefined, "people");
      const person = parsed(casePersonAddSchema.safeParse(one));
      return done("casePages.personSaved", (await addPerson(ctx, caseId, { ...person, typedPartyId: typedNameChosen(f, person.membershipId) })).warnings);
    },
    { part: "people", membershipId: "people", typedName: "people" },
  );
}
/** Somebody entered by mistake, taken off the case. */
export async function removePersonAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) => done("casePages.personGone", (await removePerson(ctx, caseId, str(f, "partyId"), parsed(casePersonRemoveSchema.safeParse({ reason: str(f, "reason") })).reason)).warnings));
}
/** The head's answer to "whom is it about", where whoever complained has left. */
export async function aboutAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(
    previous,
    f,
    async (ctx, caseId) => {
      const named = people(f).map((p) => parsed(casePersonAddSchema.safeParse(p)));
      const none = str(f, "noneOfThese") === "on";
      if (!none && !named.some((p) => p.membershipId)) throw new RuleRefusal("casePages.pickNeed", 422, undefined, "people");
      const input = parsed(caseAboutSchema.safeParse({ membershipIds: named.flatMap((p) => p.membershipId ?? []), typedNames: named.flatMap((p) => p.typedName ?? []), noneOfThese: none }));
      return done("casePages.aboutSaved", (await answerAbout(ctx, caseId, input)).warnings);
    },
    { membershipIds: "people", typedNames: "people" },
  );
}

/* ---------------------------------------------- proposals and orders */

export async function proposeAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) => {
    await proposeOrder(caseDoor(ctx), caseId, parsed(caseOrderProposeSchema.safeParse({ partyId: orNull(f, "partyId"), actionCode: str(f, "actionCode"), fromOn: orNull(f, "fromOn"), toOn: orNull(f, "toOn"), reasons: str(f, "reasons"), note: str(f, "note") })));
    return "casePages.proposed";
  });
}
export async function decideAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) =>
    withPaper(ctx, f, async (fileId) => {
      const said = str(f, "approve");
      const input = { ...(said ? { approve: said === "YES" } : {}), inNameOf: str(f, "inNameOf"), reasons: str(f, "reasons"), ...(str(f, "at") ? { at: at(f) } : {}), memberIds: members(f), fileId };
      await decideOrder(caseDoor(ctx), caseId, str(f, "orderId"), parsed(caseOrderDecideSchema.safeParse(input)));
      return "casePages.decided";
    }), { fileId: "file" });
}
export async function takeBackAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) => {
    await takeBackOrder(caseDoor(ctx), caseId, str(f, "orderId"), parsed(caseStepStrikeSchema.safeParse({ reason: str(f, "reason") })).reason);
    return "casePages.takenBack";
  });
}
export async function appealAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) =>
    withPaper(ctx, f, async (fileId) => {
      await enterAppeal(caseDoor(ctx), caseId, parsed(caseAppealSchema.safeParse({ partyId: orNull(f, "partyId"), ...(str(f, "to") ? { to: str(f, "to"), tribunal: str(f, "tribunal") === "on" } : {}), at: at(f), note: str(f, "note"), fileId })));
      return "casePages.appealSaved";
    }), { fileId: "file" });
}
export async function appealResultAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) =>
    withPaper(ctx, f, async (fileId) => {
      const said = str(f, "orderStands");
      await enterAppealResult(caseDoor(ctx), caseId, parsed(caseAppealResultSchema.safeParse({ partyId: orNull(f, "partyId"), at: at(f), ...(said ? { orderStands: said === "YES" } : {}), note: str(f, "note"), fileId })));
      return "casePages.resultSaved";
    }), { fileId: "file" });
}
export async function holdAction(previous: FormState, f: FormData): Promise<FormState> {
  return onCase(previous, f, async (ctx, caseId) => {
    const lift = str(f, "lift");
    await setHold(caseDoor(ctx), caseId, parsed(caseHoldSaveSchema.safeParse(lift ? { hold: null, lift, at: new Date().toISOString() } : { hold: str(f, "hold"), at: at(f), note: str(f, "note") })));
    return "casePages.holdSaved";
  });
}
