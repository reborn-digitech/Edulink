import type { StaffPostView } from "@edulink/contracts";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";

/** The words the register's pages share. */
export type Day = (key: string) => string;
export const word = (t: Translate, group: "kind" | "category" | "funding" | "staffGroup" | "vacantReason" | "state", code: string) => t(`posts.${group}.${code}` as TranslationKey);
export const rankWord = (t: Translate, p: { staffKind: string; designation: string }) => (p.staffKind === "TEACHING" ? t(`iqac.designation.${p.designation}` as TranslationKey) : p.designation);
export const STATE_TONE = { HELD: "ok", VACANT: "warn", ABOLISHED: "neutral" } as const;

/** Who holds it since when, or since when it is vacant and why. */
export function standing(t: Translate, day: Day, p: StaffPostView): string {
  if (p.state === "ABOLISHED") return t("posts.abolishedLine", { date: day(p.abolishedOn!) });
  if (p.state === "HELD") return p.heldSince ? t("posts.heldLine", { name: p.holderName ?? "", date: day(p.heldSince) }) : t("posts.heldNoDay", { name: p.holderName ?? "" });
  return [p.vacantSince ? t("posts.vacantLine", { date: day(p.vacantSince) }) : t("posts.vacantNoDay"), p.vacantReason ? word(t, "vacantReason", p.vacantReason) : null].filter(Boolean).join(" · ");
}
export function daysWords(t: Translate, days: number): string {
  if (days === 0) return t("posts.daysLeftNone");
  if (days > 0) return days === 1 ? t("posts.daysLeftOne") : t("posts.daysLeft", { count: days });
  return days === -1 ? t("posts.daysPastOne") : t("posts.daysPast", { count: -days });
}
