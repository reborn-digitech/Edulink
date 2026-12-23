import { NextResponse } from "next/server";
import { apiErrorSchema } from "@edulink/contracts";
import { AccessError } from "@/lib/access-error";
import { apiFailure } from "@/lib/api-v1";
import { getT } from "@/lib/i18n/server";
import { publicLetterFile } from "@/lib/iqac-filings";
import { CODE_LOOKUPS, consumeByCaller } from "@/lib/rate-limit";
import { readStoredFile } from "@/lib/storage";

type Params = { params: Promise<{ slug: string; letterId: string }> };

/**
 * GET /api/v1/public/disclosure/{slug}/letters/{letterId}: the paper of one AICTE letter that a college's live mandatory
 * disclosure names, signed out (24 Dec 2026). It opens nothing else: publicLetterFile asks the page and the register each
 * time, so nothing may be kept by a browser or a search engine, or a paper would outlive the page that showed it. Counted
 * by address like every other signed-out door.
 */
export async function GET(_request: Request, { params }: Params) {
  try {
    const gate = await consumeByCaller("public-disclosure", CODE_LOOKUPS);
    if (!gate.allowed) {
      const t = await getT();
      return NextResponse.json(
        apiErrorSchema.parse({ error: t("common.tryAgainMoment"), code: "RATE_LIMITED", retryAfterSeconds: gate.retryAfterSeconds }),
        { status: 429, headers: { "Retry-After": String(gate.retryAfterSeconds), "Cache-Control": "no-store" } },
      );
    }
    const { slug, letterId } = await params;
    const fileId = await publicLetterFile(slug, letterId);
    const paper = fileId && (await readStoredFile(fileId));
    if (!paper) throw new AccessError("notFound.title", "NOT_FOUND");
    return new Response(new Uint8Array(paper.bytes), {
      headers: { "Content-Type": paper.mime, "Content-Length": String(paper.bytes.byteLength), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex", "Content-Disposition": "inline", "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox" },
    });
  } catch (error) {
    return apiFailure(error, "api/v1/public/disclosure/[slug]/letters/[letterId]");
  }
}
