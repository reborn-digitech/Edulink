import { publicPaperCorrectSchema, publicShelfDeskSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { correctPaper, shelfDesk } from "@/lib/public-papers";
import { moduleFailure } from "@/lib/rule-refusal";

/** POST /api/v1/college/public-papers/{paperId} — Put a paper's heading, year or title right; its address and its file stay. */
export async function POST(request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const { paperId } = await params;
    const parsed = publicPaperCorrectSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await correctPaper(ctx, paperId, parsed.data);
    return ok(publicShelfDeskSchema.parse(await shelfDesk(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/public-papers/[paperId]");
  }
}
