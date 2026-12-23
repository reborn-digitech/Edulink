import { pupilFeesSchema } from "@edulink/contracts";
import { requireApiRole } from "@/lib/tenancy";
import { pupilFees } from "@/lib/fees-family";
import { apiFailure, ok } from "@/lib/api-v1";

/** GET /api/v1/family/fees/mine — a student's own dues, paid and next due date, only while they may see them (own-fees.ts); for a college student of 18 also the ways to pay and their payments. */
export async function GET() {
  try {
    const ctx = await requireApiRole("STUDENT");
    return ok(pupilFeesSchema.parse(await pupilFees(ctx)));
  } catch (error) {
    return apiFailure(error, "api/v1/family/fees/mine");
  }
}
