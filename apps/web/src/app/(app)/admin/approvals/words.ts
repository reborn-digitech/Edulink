import type { Approval } from "@edulink/contracts";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";

/** The words the register's pages share: a coded value, the days to a last day, the sessions a letter covers. */
export const word = (t: Translate, group: "kind" | "body" | "purpose" | "state" | "standing", code: string) => t(`approvals.${group}.${code}` as TranslationKey);

export function daysWords(t: Translate, days: number): string {
  if (days === 0) return t("approvals.lastDay");
  if (days > 0) return days === 1 ? t("approvals.daysLeftOne") : t("approvals.daysLeft", { count: days });
  return days === -1 ? t("approvals.daysPastOne") : t("approvals.daysPast", { count: -days });
}

export { sessionsWords } from "@/lib/approval-points";

export const seatsWords = (l: Pick<Approval, "seats">) => l.seats.map((s) => (s.seats === null ? s.code : `${s.code}: ${s.seats}`)).join(" · ");
export const pointsWords = (t: Translate, count: number) => (count === 1 ? t("approvals.openPointsOne") : t("approvals.openPoints", { count }));

/** The colour of a state, which its word says too. */
export const STATE_TONE: Record<string, "ok" | "danger" | "info" | "neutral"> = { GRANTED: "ok", REFUSED: "danger", APPLIED: "info" };
