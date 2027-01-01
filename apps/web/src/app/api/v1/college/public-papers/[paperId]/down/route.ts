import { publicShelfDeskSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { shelfDesk, standPaper } from "@/lib/public-papers";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/public-papers/{paperId}/down — Take a paper down: its address answers as not found from then on; the paper is kept. */
export async function POST(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const { paperId } = await params;
    await standPaper(ctx, paperId, false);
    return ok(publicShelfDeskSchema.parse(await shelfDesk(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/public-papers/[paperId]/down");
  }
}
