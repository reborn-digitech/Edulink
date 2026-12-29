import { WarningIcon } from "@phosphor-icons/react/ssr";
import { NAAC_NOTICE } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { day } from "@/components/iqac/parts";

/** NAAC's own notice, wherever a college might prepare an application nobody takes or think its grade has lapsed. */
export function NaacNotice({ t, locale }: { t: Translate; locale: string }) {
  const n = NAAC_NOTICE;
  return (
    <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-border bg-surface-muted px-3 py-2 text-sm" data-testid="naac-notice">
      <WarningIcon weight="duotone" className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{t("accreditationHistory.noticeTitle")}</p>
        <p>{t("accreditationHistory.noticeClosed", { applications: day(n.applicationsUntil, locale), reassessment: day(n.reassessmentUntil, locale) })}</p>
        <p>{t("accreditationHistory.noticeStands", { after: day(n.extendsAfter, locale), notice: day(n.on, locale) })}</p>
      </div>
    </div>
  );
}
