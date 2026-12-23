import { noticeYears, regulatorNoticeSaveSchema, regulatorNoticeSchema, regulatorNoticesQuerySchema, regulatorNoticesSchema } from "@edulink/contracts";
import { requireApiOperator } from "@/lib/tenancy";
import { apiFailure, apiInvalid, ok, readJson } from "@/lib/api-v1";
import { listRegulatorNotices, saveRegulatorNotice } from "@/lib/operator-college";
import { operatorRefused } from "@/lib/api-reads/operator-school";

const WHERE = "api/v1/operator/colleges/calendar/notices";

/** GET /api/v1/operator/colleges/calendar/notices?code=&opensOn= — the councils' notices entered so far; with a filing and an opening day, the windows such a notice may move, the nearest first. */
export async function GET(request: Request) {
  try {
    const ctx = await requireApiOperator();
    const parsed = regulatorNoticesQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return apiInvalid(parsed);
    const { code, opensOn } = parsed.data;
    return ok(regulatorNoticesSchema.parse({ items: await listRegulatorNotices(ctx), ...(code && opensOn ? { proposed: noticeYears(code, opensOn) } : {}) }));
  } catch (error) {
    return apiFailure(error, WHERE);
  }
}

/** POST /api/v1/operator/colleges/calendar/notices — enter a council's moved dates once for every college, or correct those of the same window and year; audited superuser.regulator.notice. */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiOperator();
    const parsed = regulatorNoticeSaveSchema.safeParse(await readJson(request));
    if (!parsed.success) return apiInvalid(parsed);
    const result = await saveRegulatorNotice(ctx, parsed.data);
    if (!result.ok) return operatorRefused(result);
    return ok(regulatorNoticeSchema.parse(result.notice));
  } catch (error) {
    return apiFailure(error, WHERE);
  }
}
