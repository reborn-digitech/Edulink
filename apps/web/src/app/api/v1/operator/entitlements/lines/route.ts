import { operatorGrantLinesBodySchema, operatorGrantLinesSchema } from "@edulink/contracts";
import { requireApiOperator } from "@/lib/tenancy";
import { grantByLines } from "@/lib/person-plans";
import { apiFailure, apiInvalid, ok, readJson } from "@/lib/api-v1";
import { getT } from "@/lib/i18n/server";

/** POST /api/v1/operator/entitlements/lines — a plan to people named by email address or phone number, one a line; with `preview`, whom each line finds, writing nothing. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiOperator();
    const parsed = operatorGrantLinesBodySchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const r = await grantByLines(ctx, { ...parsed.data, previewedAt: parsed.data.previewedAt ? new Date(parsed.data.previewedAt) : undefined });
    const t = await getT();
    return ok(
      operatorGrantLinesSchema.parse({
        preview: r.preview,
        granted: r.granted,
        lines: r.lines.map((l) => ({ n: l.n, found: l.found, refused: l.refusedKey ? t(l.refusedKey) : null, granted: l.granted ? { validFrom: l.granted.validFrom.toISOString(), validTo: l.granted.validTo.toISOString() } : null })),
        ...(r.previewedAt ? { previewedAt: r.previewedAt.toISOString() } : {}),
      }),
    );
  } catch (error) {
    return apiFailure(error, "api/v1/operator/entitlements/lines");
  }
}
