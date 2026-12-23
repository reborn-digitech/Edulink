import { grievanceAppealTo } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import type { useT } from "@/lib/i18n";

/** A complaint's state, its due day and its appeal in words, as the web says them: ragging and harassment keep limits and an appeal of their own. */
export function complaintWords(t: ReturnType<typeof useT>, g: { kind: string; status: string }) {
  const to = grievanceAppealTo(g.kind);
  return {
    status: g.status === "ESCALATED" && to !== "OMBUDSPERSON" ? t("iqac.underAppeal") : t(`iqac.grievanceStatus.${g.status}` as TranslationKey),
    due: (date: string) => (to === "OMBUDSPERSON" ? t("iqac.dueLine", { date }) : t("iqac.inquiryDueLine", { date })),
    appeal: to === "OMBUDSPERSON" ? t("iqac.escalateButton") : to === "VICE_CHANCELLOR" ? t("iqac.appealTo.VICE_CHANCELLOR") : t("iqac.appealTo.EXECUTIVE_AUTHORITY"),
  };
}
