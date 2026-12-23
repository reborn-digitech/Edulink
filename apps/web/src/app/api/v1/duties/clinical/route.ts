import { clinicalDeskQuerySchema, clinicalDeskSchema } from "@edulink/contracts";
import { apiInvalid, ok } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { clinicalDesk } from "@/lib/clinical";

/** GET /api/v1/duties/clinical — the clinical coordinator's desk: sites and departments, the postings by rotation, the signing queue (R-56, 10 Oct 2026); ?on= lists the postings of a day. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "FACULTY", "HOD");
    const parsed = clinicalDeskQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(clinicalDeskSchema.parse(await clinicalDesk(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/duties/clinical");
  }
}
