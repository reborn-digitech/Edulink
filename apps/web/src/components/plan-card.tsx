import Link from "next/link";
import { LockKeyIcon } from "@phosphor-icons/react/ssr";
import { formatPaise } from "@edulink/i18n";
import type { FeatureCode, PassPeriod, PlanCode } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { PlanFeatures } from "@/components/plan-features";
import { FEATURE_META } from "@/lib/feature-meta";
import { PLAN_INCLUDES_KEY, PLAN_NAME_KEY, PLAN_WHO_KEY, planForCard } from "@/lib/person-plans";
import { cardOffer } from "@/lib/pass-orders";
import { getSession } from "@/lib/session";
import { getLocale, getT } from "@/lib/i18n/server";

/**
 * WHAT A LOCKED PERSON SEES (16 October 2026; src/lib/person-plans.ts, decision 0006): in place of a page whose
 * feature is on but needs a plan they do not hold, the plan's name, why this page needs it, what the plan
 * includes, its monthly and yearly price in rupees, and Subscribe, which leads to /account/plan where the pass is
 * bought through the company's gateway (plans-pay, 17 Oct 2026; src/lib/pass-orders.ts) — or, for a pupil under
 * eighteen, asked of a guardian. `child` (the name) and `childId` (the membership) are set on a guardian's page about
 * a pupil, whose plan it is; Subscribe then opens on that child. Where `offered` is false there (the guardian's entry
 * marks no offer for that child), a sentence says why in place of Subscribe, in a college's words where `college`.
 * Since decision 0012 (decision 9 and point 21) the card of a Student or Teacher plan reads the person's own offer of
 * the plan, or on a guardian's card the offer the Plans page marks for the child (pass-orders.ts cardOffer), for its
 * price at the holder's school and what the plan gives there, each feature included or not. Where that offer is not on
 * sale, the card says so (passes.notOnSale) in place of Subscribe, its price line kept.
 */
export async function PlanCard({
  plan,
  feature,
  child,
  childId,
  offered = true,
  college = false,
}: {
  plan: PlanCode;
  feature: FeatureCode;
  child?: string;
  childId?: string;
  offered?: boolean;
  college?: boolean;
}) {
  const t = await getT();
  const locale = await getLocale();
  const card = await planForCard(plan);
  const session = await getSession();
  // decision 0012 (decision 9): the person's own offer of the plan, or on a guardian's card the offer the Plans page
  // marks for the child (cardOffer), gives the card its price and what the plan gives there.
  const offer = session ? await cardOffer(session, plan, childId ?? null) : null;
  const shown = offer?.features ? offer : null;
  const features = shown?.features ?? { included: card.features, notIncluded: [] };
  const priceOf = (period: PassPeriod): number => (shown ? (shown.prices.find((p) => p.period === period)?.amountPaise ?? 0) : period === "MONTH" ? card.pricePaise : card.yearlyPricePaise);
  const name = t(PLAN_NAME_KEY[plan]);
  const featureName = t(FEATURE_META[feature].nameKey);
  const priced = priceOf("MONTH") > 0 || priceOf("YEAR") > 0;
  return (
    <div className="space-y-5">
      <PageHeader title={t("plans.lockedTitle", { feature: featureName })} />
      <Card data-testid="plan-card" data-plan={plan}>
        <CardHeader
          icon={<LockKeyIcon weight="duotone" className="size-6" />}
          title={name}
          description={
            child
              ? t("plans.cardWhyChild", {
                  feature: featureName,
                  name: child,
                  plan: name,
                })
              : t("plans.cardWhy", { feature: featureName, plan: name })
          }
        />
        <CardBody className="space-y-4">
          <p className="text-sm text-fg-muted">{t(PLAN_WHO_KEY[plan])}</p>
          <div>
            <PlanFeatures features={features} testId="plan-card-features" t={t} />
            {/* decision 0008 (7 Nov 2026): the plan's contents in a sentence, beside the feature names. */}
            <p className="mt-2 text-sm text-fg-muted" data-testid="plan-card-includes">
              {t(PLAN_INCLUDES_KEY[plan])}
            </p>
          </div>
          {priced ? (
            <p
              className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg"
              data-testid="plan-card-prices"
            >
              <span>
                {t("plans.priceMonthly", {
                  amount: formatPaise(priceOf("MONTH"), locale),
                })}
              </span>
              <span>
                {t("plans.priceYearly", {
                  amount: formatPaise(priceOf("YEAR"), locale),
                })}
              </span>
            </p>
          ) : (
            <p className="text-sm text-fg-muted" data-testid="plan-card-prices">
              {t("plans.priceNotSet")}
            </p>
          )}
          {childId && child && !offered ? (
            <p className="text-sm text-fg-muted" data-testid="plan-card-not-here">
              {t(college ? "plans.cardChildLeftCollege" : "plans.cardChildLeft", { name: child })}
            </p>
          ) : offer?.buy === "NOT_ON_SALE" ? (
            <p className="text-sm text-fg-muted" data-testid="plan-card-not-on-sale">
              {t("passes.notOnSale")}
            </p>
          ) : (
            <Button asChild>
              <Link
                href={`/account/plan?plan=${plan}${childId ? `&child=${encodeURIComponent(childId)}` : ""}`}
                data-testid="plan-card-subscribe"
              >
                {t("plans.subscribe")}
              </Link>
            </Button>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
