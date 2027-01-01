import { dataRequestAskSchema, myDataSchema } from "@edulink/contracts";
import { requireApiSession } from "@/lib/api-reads/shared";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { askAboutData, myData } from "@/lib/data-requests";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/privacy/requests — Ask a college about my data, or about that of a child under eighteen. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiSession();
    const parsed = dataRequestAskSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await askAboutData(ctx, parsed.data);
    return ok(myDataSchema.parse(await myData(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/privacy/requests");
  }
}
