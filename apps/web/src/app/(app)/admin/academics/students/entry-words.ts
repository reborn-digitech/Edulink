import type { TranslationKey } from "@/lib/i18n/dictionary";

type Translate = (key: TranslationKey, vars?: Record<string, string | number>) => string;

/** The way of entry in words. None on record is "not said", and never read as first year. */
export const entryKindWords = (t: Translate, kind: string | null | undefined): string => (kind ? t(`academics.entry${kind}` as TranslationKey) : t("academics.entryNotSaid"));

/** The same with the year of study joined, where it is on record. */
export const entryWords = (t: Translate, kind: string | null | undefined, year: number | null | undefined): string => (year ? t("academics.entryWithYear", { way: entryKindWords(t, kind), year }) : entryKindWords(t, kind));
