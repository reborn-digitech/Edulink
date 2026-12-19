import { Linking } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { passOverviewSchema, type PlanCode } from "@edulink/contracts";
import { Button, Card, Text } from "@/components";
import { api, API_BASE } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { unwrap } from "@/lib/query";
import { useT } from "@/lib/i18n";
import { useSessionIfAny } from "@/lib/session";
import { BirthdateNotOnRecordLine } from "@/components/birthdate-not-on-record";

/**
 * YOUR PLAN on the account screen (plans-pay, 17 October 2026): the plans this account holds and until when, the web's
 * "Your plan" line, and — while there is a pass this person may buy or ask a guardian for — a button that opens the
 * web's Plans page in the system browser. No payment happens in the app: the gateway's own page takes the card or
 * UPI on the web (policy 0002). Draws nothing when the read fails (an older server without the door).
 */
const NAME_KEY = { STUDENT: "plans.nameStudent", TEACHER: "plans.nameTeacher", EXPERT: "plans.nameExpert" } as const satisfies Record<PlanCode, string>;

export function PlanCard() {
  const t = useT();
  const session = useSessionIfAny();
  const overview = useQuery({
    queryKey: ["account", "pass"],
    queryFn: async () => passOverviewSchema.parse(unwrap(await api().get("/api/v1/account/pass"))),
  });
  const d = overview.data;
  if (!d) return null;
  // The last day held: a window ends at an instant, midnight after its last day.
  const lastDay = (iso: string) => formatDate(new Date(new Date(iso).getTime() - 1), "Asia/Kolkata");
  const canBuy = d.offers.some((o) => o.buy === "PAY" || o.buy === "ASK_GUARDIAN");
  // Covered by the school's premium (decision 0010 decision 12): said so, with nothing to buy.
  const included = d.offers.some((o) => o.holder.self && o.buy === "INCLUDED");
  // On the person's own offer, whether their date of birth is on record (decision 0012's amendment to point 32, (e)).
  const sign = d.offers.find((o) => o.holder.self && o.birthdateNotOnRecord)?.birthdateNotOnRecord;
  // The web's Plans page names the school and role the phone is working in (decision 0012, point 17).
  const active = session?.status === "signed-in" ? session.me.active : null;
  const where = active?.schoolId && (active.role === "STUDENT" || active.role === "TEACHER") ? `?school=${encodeURIComponent(active.schoolId)}&role=${active.role}` : "";
  return (
    <Card title={t("plans.yourPlanTitle")}>
      {d.held.length === 0 ? (
        <Text variant="sm" tone="muted">
          {t("plans.yourPlanNone")}
        </Text>
      ) : (
        d.held.map((h) => (
          <Text key={h.plan} variant="sm">
            {t("plans.yourPlanUntil", { name: t(NAME_KEY[h.plan]), date: lastDay(h.validTo) })}
          </Text>
        ))
      )}
      {included ? (
        <Text variant="sm" tone="muted">
          {t("passes.included")}
        </Text>
      ) : null}
      <BirthdateNotOnRecordLine note={sign} />
      {canBuy ? (
        <>
          <Button label={t("passes.buyOnWeb")} variant="secondary" onPress={() => void Linking.openURL(`${API_BASE}/account/plan${where}`)} />
          <Text variant="xs" tone="muted">
            {t("passes.buyOnWebNote")}
          </Text>
        </>
      ) : null}
    </Card>
  );
}
