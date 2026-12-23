import { NextResponse } from "next/server";
import { apiErrorSchema, fileLinkSchema } from "@edulink/contracts";
import { caseFileFor } from "@/lib/cases/access";
import { authorizeFileRead } from "@/lib/files";
import { signFileLink } from "@/lib/file-links";
import { AccessError } from "@/lib/tenancy";
import { getT } from "@/lib/i18n/server";
import { apiFailure, ok } from "@/lib/api-v1";
import { requireApiSession } from "@/lib/api-reads/shared";

/**
 * POST /api/v1/files/{fileId}/link — a five-minute link that opens one file
 * outside the app (a pupil's PDF in the phone's browser). The same read rule
 * as the file route decides, for the signed-in person; a file they may not
 * read is a 404, exactly as the file route answers, so ids cannot be probed.
 * A file of a harassment, ragging or discipline case gets no link for anybody: a
 * link works for whoever holds it, and would outlive the right to read the case.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ fileId: string }> }) {
  try {
    const ctx = await requireApiSession();
    const { fileId } = await params;
    // Asked for nobody, so that no opening is written down of a paper that is not handed over.
    if ((await caseFileFor(fileId, null)) !== "NOT_A_CASE_FILE") throw new AccessError("notFound.title", "NOT_FOUND");
    const access = await authorizeFileRead(fileId, ctx);
    if (!access.allowed) throw new AccessError("notFound.title", "NOT_FOUND");
    const link = signFileLink(fileId, undefined, undefined, ctx.schoolId);
    if (!link) {
      // Production without a FILE_LINK_SECRET of 32 or more characters (fileLinkKey in file-links.ts no longer derives one from the push key): the phone falls back to the web page.
      const t = await getT();
      return NextResponse.json(apiErrorSchema.parse({ error: t("common.tryAgainMoment"), code: "SERVER" }), { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    return ok(fileLinkSchema.parse({ url: `/api/files/${encodeURIComponent(fileId)}?t=${link.token}`, expiresAt: link.expiresAt.toISOString() }));
  } catch (error) {
    return apiFailure(error, "api/v1/files/link");
  }
}
