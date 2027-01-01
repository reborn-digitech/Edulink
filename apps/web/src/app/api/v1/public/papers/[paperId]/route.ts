import { NextResponse } from "next/server";
import { apiErrorSchema } from "@edulink/contracts";
import { AccessError } from "@/lib/access-error";
import { apiFailure } from "@/lib/api-v1";
import { getT } from "@/lib/i18n/server";
import { asksForPage, paperGonePage, paperWaitPage } from "@/lib/public-paper-gone";
import { publicPaperFile } from "@/lib/public-papers";
import { CODE_LOOKUPS, consumeByCaller } from "@/lib/rate-limit";
import { readStoredFile } from "@/lib/storage";

type Params = { params: Promise<{ paperId: string }> };

/**
 * GET /api/v1/public/papers/{paperId}: one paper of a college's public shelf, signed out (29 Dec 2026). publicPaperFile asks
 * each time whether it is still up, so nothing may be kept by a browser or a search engine, or a paper would outlive its
 * being taken down. Unlike the file route's, the policy has no `sandbox`, under which a browser's own PDF reader may refuse to
 * open the paper; what is here is a PDF by its bytes (storage.ts), sent with sniffing off. Where there is no paper a browser
 * reads a small page (lib/public-paper-gone.ts), a program the error it reads from every door.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    const gate = await consumeByCaller("public-papers", CODE_LOOKUPS);
    if (!gate.allowed) {
      if (asksForPage(request)) return await paperWaitPage(gate.retryAfterSeconds);
      const t = await getT();
      return NextResponse.json(apiErrorSchema.parse({ error: t("common.tryAgainMoment"), code: "RATE_LIMITED", retryAfterSeconds: gate.retryAfterSeconds }), { status: 429, headers: { "Retry-After": String(gate.retryAfterSeconds), "Cache-Control": "no-store" } });
    }
    const { paperId } = await params;
    const paper = await publicPaperFile(paperId);
    const file = paper && (await readStoredFile(paper.fileId));
    if ((!paper || !file) && asksForPage(request)) return await paperGonePage(request);
    if (!paper || !file) throw new AccessError("notFound.title", "NOT_FOUND");
    return new Response(new Uint8Array(file.bytes), {
      headers: { "Content-Type": "application/pdf", "Content-Length": String(file.bytes.byteLength), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex", "Content-Disposition": `inline; filename="${paper.name}"`, "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" },
    });
  } catch (error) {
    return apiFailure(error, "api/v1/public/papers/[paperId]");
  }
}
