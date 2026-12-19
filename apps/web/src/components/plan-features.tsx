import { CheckCircleIcon, XCircleIcon } from "@phosphor-icons/react/ssr";
import type { PassFeatures } from "@edulink/contracts";
import { FEATURE_META } from "@/lib/feature-meta";
import type { Translate } from "@/lib/i18n/dictionary";

/**
 * WHAT A PLAN GIVES ITS HOLDER THERE, DRAWN (decision 0012, decision 9 and point 31): the features included and those
 * not included, each by its name. Where every feature is included it reads as the plan card always has, under "What the
 * plan includes"; otherwise under "Included now", where anything is, and "Not included now". The plan card and the
 * Plans page draw it, each with its own translator: on each offer that says what the plan gives, above its Pay where it
 * has one, and on the person's own plan's card.
 */
export function PlanFeatures({ features, testId, t }: { features: PassFeatures; testId: string; t: Translate }) {
  const split = features.notIncluded.length > 0;
  return (
    <div className="space-y-3">
      {features.included.length > 0 && (
        <div>
          <p className="text-sm font-semibold text-fg">{t(split ? "plans.cardIncludedNow" : "plans.cardIncludes")}</p>
          <ul className="mt-2 space-y-1" data-testid={testId}>
            {features.included.map((f) => (
              <li key={f} className="flex items-center gap-2 text-sm text-fg">
                <CheckCircleIcon weight="fill" className="size-4 shrink-0 text-ok" aria-hidden />
                {t(FEATURE_META[f].nameKey)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {split && (
        <div>
          <p className="text-sm font-semibold text-fg">{t("plans.cardNotIncludedNow")}</p>
          <ul className="mt-2 space-y-1" data-testid={`${testId}-not-included`}>
            {features.notIncluded.map((f) => (
              <li key={f} className="flex items-center gap-2 text-sm text-fg-muted">
                <XCircleIcon className="size-4 shrink-0 text-fg-muted" aria-hidden />
                {t(FEATURE_META[f].nameKey)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
