import "server-only";
import { dropUnlessHeld, ticketForStored } from "../fresh-file";
import type { ActiveContext } from "../session";
import { storeAttachments } from "../uploads";

/** What the forms of the two sides of a case send (party.ts): the answer to whom it is about, and a paper of the sender's own. */

/** The people ticked, the names typed one on a line, and "none of these". */
export function aboutOf(form: FormData): { about: { membershipId: string | null; name: string }[]; noneOfThese: boolean } {
  const ticked = form.getAll("about").filter((v): v is string => typeof v === "string" && v !== "");
  const typed = String(form.get("names") ?? "").split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
  return { about: [...ticked.map((membershipId) => ({ membershipId, name: "" })), ...typed.map((name) => ({ membershipId: null, name }))], noneOfThese: form.get("noneOfThese") === "on" };
}

/** The form's file (field `file`) on the sender's own ticket, as a phone's upload is. Thrown away unless what was written holds it: a refusal, or the same form sent twice, leaves none behind. */
export async function withOwnPaper<T>(ctx: ActiveContext, form: FormData, work: (fileId: string | null) => Promise<T>): Promise<T> {
  const file = form.get("file");
  const [stored] = file instanceof File && file.size > 0 ? await storeAttachments([file], { max: 1 }) : [];
  try {
    return await work(stored ? await ticketForStored(ctx.user.id, stored) : null);
  } finally {
    if (stored) await dropUnlessHeld(stored);
  }
}
