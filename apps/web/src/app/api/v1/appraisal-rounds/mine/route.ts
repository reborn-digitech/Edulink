import { appraisalMineListSchema, appraisalMineSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { myAppraisalSheets, stepMine } from "@/lib/appraisal-rounds";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/appraisal-rounds/mine — My own yearly appraisals, the newest first. */
export async function GET() {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD", "LIBRARIAN");
    return ok(appraisalMineListSchema.parse(await myAppraisalSheets(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/appraisal-rounds/mine");
  }
}

/** POST /api/v1/appraisal-rounds/mine — Keep my part, send it, or fetch it back before anybody has written on it. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("FACULTY", "HOD", "LIBRARIAN");
    const parsed = appraisalMineSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await stepMine(ctx, parsed.data);
    return ok(appraisalMineListSchema.parse(await myAppraisalSheets(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/appraisal-rounds/mine");
  }
}
