"use server";

import { COUNCIL_SEATS, type CouncilSeat, studentCouncilNoticeSaveSchema, studentCouncilSaveSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { answerForm } from "@/lib/form-action";
import type { FieldMap, FormState } from "@/lib/form-state";
import { field, intField, runAction } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { postCouncilNotice, removeCouncil, saveCouncil } from "@/lib/council-notices";

/**
 * The student council's page (risks batch 5A, 5 Oct 2026): a notice signed by
 * the council, and the office naming the council and its members. Who may is
 * council-notices.ts's to say. Only async functions are exported.
 */
export async function postCouncilNoticeAction(form: FormData): Promise<void> {
  await runAction("/bulletin/council", async () => {
    const r = await postCouncilNotice(await requireApiUser(), studentCouncilNoticeSaveSchema.parse({ title: field(form, "title"), body: field(form, "body"), audience: field(form, "audience") || "ALL" }));
    return r.status === "APPROVED" ? "councilNotices.posted" : "councilNotices.sentForReview";
  }, ["/bulletin"]);
}

/** The people of a box, one on each line: "student code, the rest". A star before the first part says it is the name of somebody without an account here. */
const peopleOf = (form: FormData, name: string): { code: string; name: string; rest: string }[] =>
  field(form, name)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [first = "", ...rest] = l.split(",");
      const who = first.trim();
      return who.startsWith("*") ? { code: "", name: who.slice(1).trim(), rest: rest.join(",").trim() } : { code: who, name: "", rest: rest.join(",").trim() };
    });

/** The candidates of a post: "student code, votes", the votes left out where nobody was counted. */
const candidatesOf = (form: FormData, name: string, elected: boolean) => peopleOf(form, name).map(({ rest, ...who }) => ({ ...who, votes: /^\d+$/.test(rest) ? Number(rest) : rest ? Number.NaN : null, elected }));

/** The council and its members: one box of "student code, role" at a school; at a college a box for each seat, the year, and how the council was chosen. */
export async function saveCouncilAction(previous: FormState, form: FormData): Promise<FormState> {
  const boxes: readonly (CouncilSeat | "NONE" | null)[] = form.has("seats") ? [...COUNCIL_SEATS, "NONE"] : [null];
  const members = boxes.flatMap((seat) => peopleOf(form, seat ? `seat_${seat}` : "members").map(({ rest, name, ...who }) => ({ ...who, ...(name ? { name } : {}), role: rest, ...(seat ? { seat: seat === "NONE" ? null : seat } : {}) })));
  const posts = Array.from({ length: Math.min(60, intField(form, "postRows")) }, (_, i) => ({ row: i, post: field(form, `post${i}`), candidates: [...candidatesOf(form, `elected${i}`, true), ...candidatesOf(form, `others${i}`, false)] })).filter((p) => p.post || p.candidates.length > 0);
  const heldOn = field(form, "heldOn");
  const fields: FieldMap = {
    members: form.has("seats") ? "" : "members",
    election: "",
    "election.heldOn": "heldOn",
    ...Object.fromEntries(members.flatMap((m, i) => ["code", "role"].map((k) => [`members.${i}.${k}`, "seat" in m ? `seat_${m.seat ?? "NONE"}` : "members"]))),
    ...Object.fromEntries(posts.flatMap((p, i) => [[`election.posts.${i}.post`, `post${p.row}`], [`election.posts.${i}.candidates`, `elected${p.row}`], ...p.candidates.flatMap((x, j) => ["code", "votes"].map((k) => [`election.posts.${i}.candidates.${j}.${k}`, `${x.elected ? "elected" : "others"}${p.row}`]))])),
  };
  return answerForm(
    previous,
    form,
    async () => {
      // Posts with no day would be dropped unsaid.
      if (!heldOn && posts.length > 0) throw new RuleRefusal("councilNotices.refuseChosenDay", 422, undefined, "heldOn");
      const { replaced } = await saveCouncil(
        await requireApiUser(),
        studentCouncilSaveSchema.parse({
          name: field(form, "name"),
          members,
          ...(form.has("councilId") ? { councilId: field(form, "councilId"), version: field(form, "version") } : {}),
          ...(form.has("termFrom") ? { termFrom: field(form, "termFrom"), termTo: field(form, "termTo") } : {}),
          ...(form.has("heldOn") ? { election: heldOn ? { heldOn, how: field(form, "how"), posts: posts.map(({ post, candidates }) => ({ post, candidates })) } : null } : {}),
        }),
      );
      return replaced ? { key: "councilNotices.saved", note: { key: "councilNotices.noLongerSits", vars: { name: replaced } } } : "councilNotices.saved";
    },
    { revalidate: ["/bulletin/council", "/admin/committees"], fields },
  );
}

export async function removeCouncilAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await removeCouncil(await requireApiUser(), field(form, "councilId"));
      return "councilNotices.removed";
    },
    { revalidate: ["/bulletin/council", "/admin/committees"] },
  );
}
