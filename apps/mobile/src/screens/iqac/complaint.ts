import { grievanceAppealTo, type GrievanceKindExact } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import type { useT } from "@/lib/i18n";

/** What it is about: a kind newer than the first list travels beside OTHER (24 Dec 2026). */
export const kindOf = (g: { kind: string; kindExact?: string }): GrievanceKindExact => (g.kindExact ?? g.kind) as GrievanceKindExact;
/** A complaint's state, its due day and its appeal in words, as the web says them: ragging and harassment keep limits and an appeal of their own. */
export function complaintWords(t: ReturnType<typeof useT>, g: { kind: string; status: string; withdrawnOn?: string | null; appeal?: { orderOn: string | null; compliedOn: string | null } | null }) {
  const to = grievanceAppealTo(g.kind);
  // A withdrawn complaint is sent as decided, with its day beside it.
  const later = g.withdrawnOn ? "WITHDRAWN" : g.appeal?.compliedOn ? "COMPLIED" : g.appeal?.orderOn ? "ORDERED" : null;
  return {
    status: later ? t(`iqac.grievanceState.${later}` as TranslationKey) : g.status === "ESCALATED" && to !== "OMBUDSPERSON" ? t("iqac.underAppeal") : t(`iqac.grievanceStatus.${g.status}` as TranslationKey),
    due: (date: string) => (to === "OMBUDSPERSON" ? t("iqac.dueLine", { date }) : t("iqac.inquiryDueLine", { date })),
    appeal: to === "OMBUDSPERSON" ? t("iqac.escalateButton") : to === "VICE_CHANCELLOR" ? t("iqac.appealTo.VICE_CHANCELLOR") : t("iqac.appealTo.EXECUTIVE_AUTHORITY"),
  };
}
