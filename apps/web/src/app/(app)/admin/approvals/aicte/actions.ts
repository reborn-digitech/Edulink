"use server";

import { aictePointsSchema, aicteTypedSaveSchema } from "@edulink/contracts";
import { aictePoints } from "@/lib/aicte-sheet";
import { saveAicteTyped } from "@/lib/aicte-typed";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { field, rupeesField } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { requireApiUser } from "@/lib/tenancy";

/** The lines ticked, made points under what was chosen; who may, and what is still short, is lib/aicte-sheet.ts's to decide. */
export async function aictePointsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const [under, id] = field(form, "under").split(":");
      const parent = under === "approvalId" || under === "filingId" || under === "visitId" ? { [under]: id } : {};
      const codes = form.getAll("codes").map(String);
      const ctx = await requireApiUser();
      if (!codes.length) throw new RuleRefusal("aicteSheet.refusePick", 422);
      const done = await aictePoints(ctx, aictePointsSchema.parse({ ...parent, session: Number(field(form, "session")), codes, dueOn: field(form, "dueOn") || null, ownerMembershipId: field(form, "ownerMembershipId") || null }));
      const note = done.standing ? { key: done.standing === 1 ? ("approvalPoints.standingOne" as const) : ("approvalPoints.standingMany" as const), vars: { count: done.standing } } : undefined;
      if (!done.added && note) return { note };
      return { key: done.added === 1 ? "approvalPoints.addedOne" : "approvalPoints.addedMany", vars: { count: done.added }, ...(note ? { note } : {}) };
    },
    { revalidate: ["/admin/approvals/aicte", "/admin/approvals/points", "/staff/points"], fields: { approvalId: "under" } },
  );
}

/** A box left empty is not typed; one with anything else in it than a number is refused at its box. */
function numberIn(form: FormData, name: string): number | undefined {
  const raw = field(form, name).replace(/[%,\s]/g, "");
  if (!raw) return undefined;
  if (!/^\d+(\.\d+)?$/.test(raw)) throw new RuleRefusal("aicteSheet.refuseNumber", 422, undefined, name);
  return Number(raw);
}

/** One part of what is typed for the session. With every box empty the part is taken away. */
export async function aicteTypedAction(previous: FormState, form: FormData): Promise<FormState> {
  const part = field(form, "part");
  // The schema names a part's boxes under `value`; the refusal belongs at the box itself.
  const boxes = Object.fromEntries([...form.keys()].map((k) => [`value.${k.replace(/^percent-/, "")}`, k]));
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      let value: unknown = null;
      if (part === "books") {
        const books = Object.fromEntries(["titles", "volumes", "journals", "eJournals"].flatMap((k) => { const n = numberIn(form, k); return n === undefined ? [] : [[k, n]]; }));
        value = Object.keys(books).length ? books : null;
      } else if (part === "charge" || part === "penalty") {
        const amountPaise = rupeesField(form, "amount");
        const more = { reference: field(form, "reference"), paidOn: field(form, "paidOn") || null, ...(part === "penalty" ? { reason: field(form, "reason") } : {}) };
        if (!amountPaise && Object.values(more).some(Boolean)) throw new RuleRefusal("aicteSheet.refuseAmount", 422, undefined, "amount");
        value = amountPaise ? { amountPaise, ...more } : null;
      } else if (part === "rank") {
        const rank = { category: field(form, "category"), rank: numberIn(form, "rank"), year: numberIn(form, "year") };
        const said = [rank.category, rank.rank, rank.year].filter((x) => x !== undefined && x !== "").length;
        if (said > 0 && said < 3) throw new RuleRefusal("aicteSheet.refuseRank", 422, undefined, rank.category ? (rank.rank === undefined ? "rank" : "year") : "category");
        value = said ? rank : null;
      } else {
        // Only the boxes shown are sent, so the years an earlier or a later sheet asks for stay as they were typed.
        const years = Object.fromEntries([...form.keys()].filter((k) => k.startsWith("percent-")).flatMap((k) => { const n = numberIn(form, k); return n === undefined ? [] : [[k.slice(8), n]]; }));
        value = Object.keys(years).length ? years : null;
      }
      await saveAicteTyped(ctx, aicteTypedSaveSchema.parse({ session: Number(field(form, "session")), version: field(form, "version"), part, value }));
      return "aicteSheet.typedSaved";
    },
    { revalidate: ["/admin/approvals/aicte", "/admin/approvals"], fields: { ...boxes, "value.amountPaise": "amount" } },
  );
}
