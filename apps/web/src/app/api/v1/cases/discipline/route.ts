import { caseDisciplineOpenSchema, caseListQuerySchema, caseListSchema, caseWrittenSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { disciplineList, openDiscipline } from "@/lib/cases/discipline";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/cases/discipline — The matters of discipline, with no name in them. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = caseListQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(caseListSchema.parse(await disciplineList(ctx, parsed.data.page)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/discipline");
  }
}

/** POST /api/v1/cases/discipline — The office opens a matter about one student. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN");
    const parsed = caseDisciplineOpenSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(caseWrittenSchema.parse(await openDiscipline(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/cases/discipline");
  }
}
