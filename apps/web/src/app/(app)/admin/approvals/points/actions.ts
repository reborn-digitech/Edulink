"use server";

import { pointChangeSchema, pointCloseSchema, pointSentSchema, pointsAddSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { addPoints, changePoint, closePoint, markPointSent, oneBreak } from "@/lib/approval-points";
import { field } from "@/lib/module-actions";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { RuleRefusal } from "@/lib/rule-refusal";

/** The office's writes on the points of a letter, a return or a visit; who may make each is lib/approval-points.ts's to decide. Only async functions exported. */
const LIST = "/admin/approvals/points";
const MINE = "/staff/points";
const pages = (pointId: string) => [LIST, `${LIST}/${pointId}`, MINE];

export async function addPointsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const [under, id] = field(form, "under").split(":");
      const parent = under === "approvalId" || under === "filingId" || under === "visitId" ? { [under]: id } : {};
      const lines = field(form, "texts").split(/\r\n?|\n/).map((line) => line.trim());
      // The box holds many points, so a refusal says which of its lines it means.
      const short = lines.findIndex((line) => line.length > 0 && line.length < 3);
      if (short >= 0) throw new RuleRefusal("approvalPoints.refuseShortLine", 422, { number: short + 1, text: lines[short]! }, "texts");
      const texts = lines.filter(Boolean);
      const done = await addPoints(await requireApiUser(), pointsAddSchema.parse({ ...parent, kind: field(form, "kind"), texts, receivedOn: field(form, "receivedOn"), dueOn: field(form, "dueOn") || null, ownerMembershipId: field(form, "ownerMembershipId") || null }));
      const note = done.standing ? { key: done.standing === 1 ? ("approvalPoints.standingOne" as const) : ("approvalPoints.standingMany" as const), vars: { count: done.standing } } : undefined;
      if (!done.added && note) return { note };
      return { key: done.added === 1 ? "approvalPoints.addedOne" : "approvalPoints.addedMany", vars: { count: done.added }, ...(note ? { note } : {}) };
    },
    { revalidate: [LIST, MINE], fields: { approvalId: "under", text: "texts" } },
  );
}

export async function changePointAction(previous: FormState, form: FormData): Promise<FormState> {
  const pointId = field(form, "pointId");
  return answerForm(
    previous,
    form,
    async () => {
      await changePoint(await requireApiUser(), pointId, pointChangeSchema.parse({ text: oneBreak(field(form, "text")), dueOn: field(form, "dueOn") || null, ownerMembershipId: field(form, "ownerMembershipId") || null }));
      return "approvalPoints.changed";
    },
    { revalidate: pages(pointId) },
  );
}

export async function sentPointAction(previous: FormState, form: FormData): Promise<FormState> {
  const pointId = field(form, "pointId");
  return answerForm(
    previous,
    form,
    async () => {
      await markPointSent(await requireApiUser(), pointId, pointSentSchema.parse({ sentOn: field(form, "sentOn") }));
      return "approvalPoints.sentDone";
    },
    { revalidate: pages(pointId) },
  );
}

export async function closePointAction(previous: FormState, form: FormData): Promise<FormState> {
  const pointId = field(form, "pointId");
  return answerForm(
    previous,
    form,
    async () => {
      await closePoint(await requireApiUser(), pointId, pointCloseSchema.parse({ result: field(form, "result"), closedOn: field(form, "closedOn") }));
      return "approvalPoints.closed";
    },
    { revalidate: pages(pointId) },
  );
}

/** Asked again: this point closes on the day the new question came, and the next attempt opens. */
export async function askAgainAction(previous: FormState, form: FormData): Promise<FormState> {
  const pointId = field(form, "pointId");
  return answerForm(
    previous,
    form,
    async () => {
      const receivedOn = field(form, "receivedOn");
      await closePoint(await requireApiUser(), pointId, pointCloseSchema.parse({ result: "ASKED_AGAIN", closedOn: receivedOn, next: { text: oneBreak(field(form, "againText")), receivedOn, dueOn: field(form, "dueOn") || null } }));
      return "approvalPoints.againDone";
    },
    { revalidate: pages(pointId), fields: { closedOn: "receivedOn", text: "againText", next: "againText", "next.text": "againText", "next.receivedOn": "receivedOn", "next.dueOn": "dueOn" } },
  );
}
