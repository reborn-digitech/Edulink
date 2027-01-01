import { requireApiRoles } from "@/lib/api-roles";
import { moduleFailure } from "@/lib/rule-refusal";
import { safetyEventPaper } from "@/lib/safety-register";

/** GET /api/v1/office/safety-register/{eventId}/file — The paper of an entry. Held in no cache and reached by no other door. */
export async function GET(_request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  try {
    const ctx = await requireApiRoles("ADMIN", "PRINCIPAL", "WARDEN");
    const file = await safetyEventPaper(ctx, (await params).eventId);
    return new Response(new Uint8Array(file.bytes), {
      headers: { "Content-Type": file.mime, "Content-Length": String(file.bytes.byteLength), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox" },
    });
  } catch (error) {
    return moduleFailure(error, "api/v1/office/safety-register/[eventId]/file");
  }
}
