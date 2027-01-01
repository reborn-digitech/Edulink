import { requireApiSession } from "@/lib/api-reads/shared";
import { budget } from "@/lib/api-v1";
import { contentDisposition } from "@/lib/export-file";
import { PERSON_EXPORT_BUDGET } from "@/lib/person-export";
import { moduleFailure } from "@/lib/rule-refusal";
import { staffDataCopy } from "@/lib/staff-export";

/** GET /api/v1/privacy/copy — a member of a college's staff takes their own data as one JSON file; a student's and a guardian's is /api/v1/family/export. */
export async function GET() {
  try {
    const ctx = await requireApiSession();
    const refused = await budget(`family-export:${ctx.user.id}`, PERSON_EXPORT_BUDGET.limit, PERSON_EXPORT_BUDGET.windowMs);
    if (refused) return refused;
    const file = await staffDataCopy(ctx);
    return new Response(JSON.stringify(file.document, null, 2), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": contentDisposition("attachment", file.filename), "Cache-Control": "no-store, private" },
    });
  } catch (error) {
    return moduleFailure(error, "api/v1/privacy/copy");
  }
}
