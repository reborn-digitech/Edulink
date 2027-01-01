import { yearAccountQuerySchema, yearAccountSavedSchema, yearAccountSaveSchema, yearAccountSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { saveYearAccount, yearAccount } from "@/lib/year-accounts";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/accounts/year — one April to March by head: the audited amounts typed, and what the records here add up to beside them. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiRoles("ACCOUNTS", "ADMIN", "PRINCIPAL", "IQAC");
    const parsed = yearAccountQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(yearAccountSchema.parse(await yearAccount(ctx, parsed.data.year)));
  } catch (error) {
    return moduleFailure(error, "api/v1/accounts/year");
  }
}

/** POST /api/v1/accounts/year — the heads that changed, the auditor and the auditor's paper. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ACCOUNTS", "ADMIN");
    const parsed = yearAccountSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    return ok(yearAccountSavedSchema.parse(await saveYearAccount(ctx, parsed.data)));
  } catch (error) {
    return moduleFailure(error, "api/v1/accounts/year");
  }
}
