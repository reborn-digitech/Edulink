import { annualPartSaveSchema, annualPartSchema, annualReportQuerySchema, departmentReportSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { annualPart, departmentReport, saveAnnualPart } from "@/lib/annual-report";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/iqac/annual-report/department — A head's own departments: their parts of the annual report, their goals and their audit findings. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("HOD");
    const parsed = annualReportQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(departmentReportSchema.parse(await departmentReport(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/annual-report/department");
  }
}

/** POST /api/v1/iqac/annual-report/department — A department's part, kept as a draft or sent; the head's, and the desk's where the department has no head. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("HOD", "IQAC", "ADMIN");
    const parsed = annualPartSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await saveAnnualPart(ctx, parsed.data);
    return ok(annualPartSchema.parse(await annualPart(ctx, parsed.data.year, parsed.data.departmentId)));
  } catch (error) {
    return moduleFailure(error, "api/v1/iqac/annual-report/department");
  }
}
