import { NBA_FULL_MARKS } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";

/** How many items are open, in words. */
export const openWords = (t: Translate, n: number): string => (n === 0 ? t("nbaReport.page.openNone") : n === 1 ? t("nbaReport.page.openItemsOne") : t("nbaReport.page.openItems", { count: n }));
/** A total is never said without what is open in it: alone it would read as a result. */
export const totalWords = (t: Translate, x: { all: number; max: number; openItems: number }): string => `${t("nbaReport.page.total", { all: x.all, max: x.max })} ${openWords(t, x.openItems)}`;
/** The same of a paper, from the figures it kept; null for a paper of another kind or format. */
export const paperTotalWords = (t: Translate, figures: Record<string, number>): string | null => (figures.totalMarks === undefined || figures.openItems === undefined ? null : totalWords(t, { all: figures.totalMarks, max: NBA_FULL_MARKS, openItems: figures.openItems }));
