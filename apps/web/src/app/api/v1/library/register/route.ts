import { libraryRegisterQuerySchema, libraryRegisterSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { libraryRegister } from "@/lib/library-register";
import { apiInvalid, ok } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/library/register?state=&from=&to=&departmentId=&page= — A college's accession register: every copy by its number, a hundred to a page. No borrower is named. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("LIBRARIAN", "ADMIN", "PRINCIPAL", "IQAC");
    const parsed = libraryRegisterQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(libraryRegisterSchema.parse(await libraryRegister(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/library/register");
  }
}
