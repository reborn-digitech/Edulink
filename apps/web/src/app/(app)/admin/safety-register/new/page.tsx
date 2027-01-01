import type { Metadata } from "next";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { NotHere, SafetyForm, safetyKeeper, SAFETY_PAGE } from "@/components/safety-register/parts";
import { getT } from "@/lib/i18n/server";
import { safetyRegister } from "@/lib/safety-register";
import { schoolZone } from "@/lib/school-zone";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("safetyRegister.newTitle"), robots: { index: false, follow: false } };
}

/** A new entry, or with `check=1` a hostel check with its fault lines. */
export default async function NewSafetyEventPage({ searchParams }: { searchParams: Promise<{ check?: string }> }) {
  const { ctx, t, shut } = await safetyKeeper();
  if (shut) return shut;
  const r = await safetyRegister(ctx);
  const check = (await searchParams).check === "1" && r.hostels.length > 0;
  return (
    <div className="space-y-6">
      <PageHeader title={t(check ? "safetyRegister.newCheckTitle" : "safetyRegister.newTitle")} description={check ? t("safetyRegister.newCheckBody") : undefined} back={{ href: SAFETY_PAGE, label: t("safetyRegister.back") }} />
      <NotHere t={t} role={ctx.role} />
      <Card>
        <CardBody className="pt-5">
          <SafetyForm of={r} check={check} zone={await schoolZone(ctx.schoolId)} t={t} />
        </CardBody>
      </Card>
    </div>
  );
}
