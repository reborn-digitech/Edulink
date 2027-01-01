import { publicPaperPutUpSchema, publicShelfDeskSchema } from "@edulink/contracts";
import { requireApiRoles } from "@/lib/api-roles";
import { apiInvalid, ok, readJson } from "@/lib/api-v1";
import { putUpPaper, shelfDesk } from "@/lib/public-papers";
import { moduleFailure } from "@/lib/rule-refusal";

/** GET /api/v1/college/public-papers — The college's public papers, those taken down among them, and the headings still empty. */
export async function GET() {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    return ok(publicShelfDeskSchema.parse(await shelfDesk(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/public-papers");
  }
}

/** POST /api/v1/college/public-papers — Put an uploaded PDF up for anybody to open. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL");
    const parsed = publicPaperPutUpSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    await putUpPaper(ctx, parsed.data);
    return ok(publicShelfDeskSchema.parse(await shelfDesk(ctx)));
  } catch (error) {
    return moduleFailure(error, "api/v1/college/public-papers");
  }
}
