import "server-only";
import { dropUnlessHeld, ticketForStored } from "./fresh-file";
import type { ActiveContext } from "./session";
import { storeAttachments } from "./uploads";

/**
 * A form's one file (field `file`), stored on the caller's own ticket as the phone's upload is, for a library that takes
 * it by takeOwnUpload; null when none was chosen. A file that no row holds in the end, after a refusal or a form sent
 * twice, is thrown away.
 */
export async function withPaper<T>(ctx: ActiveContext, form: FormData, work: (fileId: string | null) => Promise<T>): Promise<T> {
  const file = form.get("file");
  const [stored] = file instanceof File && file.size > 0 ? await storeAttachments([file], { max: 1 }) : [];
  if (!stored) return work(null);
  try {
    return await work(await ticketForStored(ctx.user.id, stored));
  } finally {
    await dropUnlessHeld(stored);
  }
}
