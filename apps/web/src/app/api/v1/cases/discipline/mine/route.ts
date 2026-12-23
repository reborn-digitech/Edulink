import { partyCasesSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { ok } from "@/lib/api-v1";
import { myDiscipline } from "@/lib/cases/discipline";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/cases/discipline/mine — The student's own matters of discipline, from the notice on. */
export async function GET() {
  try {
    return ok(partyCasesSchema.parse(await myDiscipline(await requireApiRoles("STUDENT"))));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/discipline/mine");
  }
}
