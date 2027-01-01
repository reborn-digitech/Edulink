"use server";

import { postHolderSchema, postRemoveSchema, postSaveSchema } from "@edulink/contracts";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { field, runAction } from "@/lib/module-actions";
import { changeHolder, removePost, savePost } from "@/lib/staff-posts";
import { requireApiUser } from "@/lib/tenancy";

/** The register's writes from the web (26 Dec 2026). Who may make them is lib/staff-posts.ts's to decide. Only async functions exported. */
const PAGE = "/admin/posts";
const maybe = (form: FormData, name: string) => field(form, name) || null;

export async function savePostAction(previous: FormState, form: FormData): Promise<FormState> {
  const id = field(form, "postId");
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const held = field(form, "holding") === "HELD";
      const facts = {
        code: field(form, "code"), staffKind: field(form, "staffKind"), designation: field(form, field(form, "staffKind") === "TEACHING" ? "designation" : "otherName"), staffGroup: maybe(form, "staffGroup"), departmentId: maybe(form, "departmentId"),
        subject: field(form, "subject"), category: maybe(form, "category"), funding: maybe(form, "funding"), orderNumber: maybe(form, "orderNumber"), orderDay: maybe(form, "orderDay"), abolishedOn: maybe(form, "abolishedOn"),
      };
      if (id) {
        await savePost(ctx, postSaveSchema.parse({ id, version: field(form, "version"), ...facts }));
        return "posts.saved";
      }
      const standing = held ? { holderMembershipId: field(form, "membershipId"), heldSince: maybe(form, "heldSince") } : { count: Number(field(form, "count") || 1), vacantSince: maybe(form, "vacantSince"), vacantReason: maybe(form, "vacantReason") };
      const { added } = await savePost(ctx, postSaveSchema.parse({ ...facts, ...standing }));
      return added === 1 ? "posts.addedOne" : { key: "posts.addedMany", vars: { count: added } };
    },
    { revalidate: [PAGE, ...(id ? [`${PAGE}/${id}`, `${PAGE}/${id}/edit`] : [`${PAGE}/new`])], fields: { designation: field(form, "staffKind") === "TEACHING" ? "designation" : "otherName", holderMembershipId: "membershipId" } },
  );
}

const SAID = { FILL: "posts.filled", VACATE: "posts.vacated", CORRECT: "posts.corrected", TAKE_BACK: "posts.takenBack" } as const;
export async function holderAction(previous: FormState, form: FormData): Promise<FormState> {
  const id = field(form, "postId");
  return answerForm(
    previous,
    form,
    async () => {
      const step = postHolderSchema.parse({ step: field(form, "step"), version: field(form, "version"), membershipId: field(form, "membershipId"), since: maybe(form, "since"), until: field(form, "until"), reason: maybe(form, "reason") });
      await changeHolder(await requireApiUser(), id, step);
      return SAID[step.step];
    },
    { revalidate: [PAGE, `${PAGE}/${id}`] },
  );
}

/** Its page goes with the entry, so the answer stands on the register: back on the post where it was refused. */
export async function removePostAction(form: FormData): Promise<void> {
  const id = field(form, "postId");
  const answer = await requireApiUser()
    .then((ctx) => removePost(ctx, id, postRemoveSchema.parse({ version: field(form, "version") }).version))
    .then(() => null, (error: unknown) => ({ error }));
  await runAction(answer ? `${PAGE}/${id}` : PAGE, async () => {
    if (answer) throw answer.error;
    return "posts.removed";
  });
}
