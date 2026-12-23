import type { SiteEnquiryRow, SiteEnquiryStatus } from "@edulink/contracts";

/** How many questions of one state the inbox gives at a time (lib/site-inbox.ts). */
export const SITE_QUESTIONS_PAGE = 100;

type Counts = Record<SiteEnquiryStatus, number>;

/**
 * "Show older questions": the next page after the oldest one read. A question that came, or was opened again, since the
 * page was opened is counted but is not older than any row shown, so once the older ones are all here the newest pages
 * are read as well, until as many are shown as there are.
 */
export async function moreQuestions(
  rows: SiteEnquiryRow[],
  status: SiteEnquiryStatus,
  oldest: string,
  ask: (before: string) => Promise<{ enquiries: SiteEnquiryRow[]; counts: Counts }>,
): Promise<{ rows: SiteEnquiryRow[]; counts: Counts; oldest: string }> {
  let r = await ask(oldest);
  const merge = (list: SiteEnquiryRow[]) => [...list.filter((x) => !r.enquiries.some((n) => n.id === x.id)), ...r.enquiries];
  let all = merge(rows);
  const last = r.enquiries.at(-1)?.id ?? oldest;
  let more = r.enquiries.length < SITE_QUESTIONS_PAGE;
  let before = "";
  while (more && all.filter((x) => x.status === status).length < r.counts[status]) {
    r = await ask(before);
    all = merge(all);
    more = r.enquiries.length === SITE_QUESTIONS_PAGE;
    before = r.enquiries.at(-1)?.id ?? "";
  }
  return { rows: all, counts: r.counts, oldest: last };
}
