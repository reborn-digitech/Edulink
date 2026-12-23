import { pointsAddSchema, pointsQuerySchema, pointsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { addPoints, listPoints, POINT_READERS, POINT_WRITERS } from "@/lib/approval-points";
import { moduleFailure } from "@/lib/rule-refusal";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";

/** GET /api/v1/approvals/points — The points still open, the nearest last day first, or those that are closed. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles(...POINT_READERS);
    const query = pointsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiInvalid(query);
    return ok(pointsSchema.parse(await listPoints(ctx, query.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/points");
  }
}

/** POST /api/v1/approvals/points — One point for each line, under one letter, return or visit. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles(...POINT_WRITERS);
    const parsed = pointsAddSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await addPoints(ctx, parsed.data);
    const { approvalId, filingId, visitId } = parsed.data;
    return ok(pointsSchema.parse(await listPoints(ctx, { show: "open", page: 1, ...(approvalId ? { approvalId } : filingId ? { filingId } : { visitId: visitId! }) })));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals/points");
  }
}
