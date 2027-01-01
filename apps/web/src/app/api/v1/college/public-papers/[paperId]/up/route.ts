import { publicShelfDeskSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { shelfDesk, standPaper } from "@/lib/public-papers";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/public-papers/{paperId}/up — Put a paper that was taken down up again, at the same address. */
export async function POST(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const { paperId } = await params;
    await standPaper(ctx, paperId, true);
    return ok(publicShelfDeskSchema.parse(await shelfDesk(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/public-papers/[paperId]/up");
  }
}
