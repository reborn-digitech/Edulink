import { myDataSchema, noticeSeenSchema } from "@edulink/contracts";
import { requireApiSession } from "@/lib/api-reads/shared";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { myData } from "@/lib/data-requests";
import { noticeShown } from "@/lib/privacy-notice";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/privacy/notice — The privacy notice was shown to me: its version and the language it was drawn in. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiSession();
    const parsed = noticeSeenSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await noticeShown(ctx.user.id, parsed.data);
    return ok(myDataSchema.parse(await myData(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/privacy/notice");
  }
}
