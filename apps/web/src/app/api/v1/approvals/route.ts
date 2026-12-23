import { approvalSaveSchema, approvalSchema, approvalsQuerySchema, approvalsSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { approvals, saveApproval } from "@/lib/approvals";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/approvals — The approvals register: what runs out, what the session needs, its seats, and the letters. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "IQAC", "PRINCIPAL");
    const parsed = approvalsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(approvalsSchema.parse(await approvals(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals");
  }
}

/** POST /api/v1/approvals — Enter a letter, or put one right with its id; the same letter sent twice is one row. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "IQAC");
    const parsed = approvalSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(approvalSchema.parse(await saveApproval(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/approvals");
  }
}
