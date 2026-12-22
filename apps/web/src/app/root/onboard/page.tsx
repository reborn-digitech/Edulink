import Link from "next/link";
import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import { requireSuperuser } from "@/lib/tenancy";
import { listPlans } from "@/lib/plans";
import { listPartners } from "@/lib/subscriptions";
import { readOffer } from "@/lib/school-terms";
import { getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { OnboardForm } from "./onboard-form";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("root.onboardMeta"), robots: { index: false, follow: false } };
}

/** The guided flow: one form, one call (onboardSchool), which reuses the create, assign-plan and invite doors; our offer sets the terms' chips; who may enroll starts unticked (§2.5; decision 0012, point 29). */
export default async function OnboardPage() {
  const t = await getT();
  const session = await requireSuperuser();
  const [plans, partners, offer] = await Promise.all([listPlans(session), listPartners(session), readOffer()]);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link href="/root" className="inline-flex items-center gap-1.5 text-sm font-medium text-fg-muted hover:text-fg">
        <ArrowLeftIcon weight="bold" className="size-4" />
        {t("root.dashboard")}
      </Link>
      <PageHeader title={t("root.onboardCta")} description={t("root.onboardIntro")} />
      <OnboardForm
        plans={plans.map((p) => ({ id: p.id, code: p.code, name: p.name }))}
        partners={partners.map((p) => ({ id: p.id, name: p.name, percentTenths: p.percentTenths }))}
        offer={{
          subscriptionPricePaise: offer.subscriptionPricePaise,
          subscriptionDiscountBps: offer.subscriptionDiscountBps,
          freeMonths: offer.freeMonths,
        }}
        // The moment this page was served, by the server's clock: C7.8's look asks only for a school made since (C7a point 1).
        servedAt={new Date().toISOString()}
      />
    </div>
  );
}
