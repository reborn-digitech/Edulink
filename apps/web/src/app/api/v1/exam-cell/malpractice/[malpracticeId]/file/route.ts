import { unfairFileQuerySchema } from "@edulink/contracts";
import { apiInvalid } from "@/lib/api-v1";
import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { unfairFile } from "@/lib/exam-unfair";

/** GET /api/v1/exam-cell/malpractice/{malpracticeId}/file?step= — The paper of one step of a case. Held in no cache and reached by no other door. */
export async function GET(request: Request, { params }: { params: Promise<{ malpracticeId: string }> }) {
  try {
    const ctx = await requireApiRoles("EXAM_CONTROLLER", "PRINCIPAL", "STUDENT");
    const query = unfairFileQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) return apiInvalid(query);
    const file = await unfairFile(ctx, (await params).malpracticeId, query.data.step);
    return new Response(new Uint8Array(file.bytes), {
      headers: { "Content-Type": file.mime, "Content-Length": String(file.bytes.byteLength), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox" },
    });
  } catch (error) {
    return moduleFailure(error, "api/v1/exam-cell/malpractice/[malpracticeId]/file");
  }
}
