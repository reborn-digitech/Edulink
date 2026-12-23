/**
 * "Actionable insights" (module IQAC, 5 Oct 2026), drawn on every
 * accreditation page from lib/iqac-insights.ts: the way to the next band (or
 * the SAR's marks, or the NIRF estimate), the steps ranked by what one unit
 * buys, each with its call to action — a link (44 px) when the reader is one
 * who makes that change, else the page and who to ask — and "what you did
 * last" from the audit log. Every section carries the sentence that the
 * platform does not score for NAAC, NBA or NIRF.
 */

export { CtaLink, InsightsNotAScore } from "./insights-parts";
export { InsightsSummaryCard, NaacInsightsSection } from "./insights-naac";
export { NbaFormatLine, NbaInsightsSection } from "./insights-nba";
export { NirfInsightsSection } from "./insights-nirf";
