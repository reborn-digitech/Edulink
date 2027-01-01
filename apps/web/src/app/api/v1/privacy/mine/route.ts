import { myDataSchema } from "@edulink/contracts";
import { requireApiSession } from "@/lib/api-reads/shared";
import { ok } from "@/lib/api-v1";
import { myData } from "@/lib/data-requests";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/privacy/mine — The colleges that hold my data, whether each has shown me its notice, and what I have asked. */
export async function GET() {
  try {
    return ok(myDataSchema.parse(await myData(await requireApiSession())));
  } catch (error) {
    return moduleFailure(error, "api/v1/privacy/mine");
  }
}
