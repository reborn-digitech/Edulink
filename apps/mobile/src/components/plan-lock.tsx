import { Linking, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { PLAN_FEATURES, passOverviewSchema, type FeatureCode, type PassFeatures, type PlanCode } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";
import { api, API_BASE } from "@/lib/api";
import { unwrap, type PlanLockInfo } from "@/lib/query";
import { useSessionIfAny } from "@/lib/session";
import { useLocale, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { Text } from "./text";
import { Button } from "./button";
import { Card } from "./card";
import { Icon } from "./icon";
import { BirthdateNotOnRecordLine } from "./birthdate-not-on-record";

/**
 * WHAT A LOCKED PERSON SEES ON THE PHONE (QA-18, 24 Oct 2026): a door whose feature is on but needs a plan this
 * person does not hold answers 402 PLAN_REQUIRED naming the plan and the feature, and `Failed` draws this card in
 * place of a red error with a "Try again" that could only fail again. The web's PlanCard (apps/web
 * src/components/plan-card.tsx) says the same: the feature needs a plan, the plan's name, why, who it is for, what
 * it includes, its monthly and yearly price, and Subscribe. No payment happens in the app (policy 0002): Subscribe
 * opens the web's plan page in the system browser, naming the school and role the phone is working in, as the account
 * screen's plan card does, or the child the lock is about (decision 0012, point 17). The price comes from the offer the
 * lock is about (GET /api/v1/account/pass): the child's, else the person's own; with neither, and while it is loading
 * or unread, the price line is left out. Since decision 0012 (decision 9) what the plan includes is the reading on the
 * offer of the holder this lock is about (the child it names, else the person's own): what the plan gives that holder
 * at their school, included and not included; the plan's own features where that offer carries none, or there is none.
 * Where that offer is not on sale, the lock says so (passes.notOnSale) in place of Subscribe and its note, its price
 * line kept.
 */
const NAME_KEY = { STUDENT: "plans.nameStudent", TEACHER: "plans.nameTeacher", EXPERT: "plans.nameExpert" } as const satisfies Record<PlanCode, string>;
const WHO_KEY = { STUDENT: "plans.whoStudent", TEACHER: "plans.whoTeacher", EXPERT: "plans.whoExpert" } as const satisfies Record<PlanCode, string>;
/** decision 0008 (7 Nov 2026): what each plan includes, in one sentence under the feature list, as the web's card says it. */
const INCLUDES_KEY = { STUDENT: "plans.includesStudent", TEACHER: "plans.includesTeacher", EXPERT: "plans.includesExpert" } as const satisfies Record<PlanCode, string>;
const FEATURE_NAME_KEY = {
  ASSISTANT: "platformFeatures.assistantName",
  QUESTION_BANK: "platformFeatures.questionBankName",
  QUESTION_GIG: "platformFeatures.questionGigName",
  EXPERT_SESSIONS: "platformFeatures.expertSessionsName",
  TEACHER_SESSIONS: "platformFeatures.teacherSessionsName",
  JOB_BOARD: "platformFeatures.jobBoardName",
  TEXT_MESSAGING: "platformFeatures.textMessagingName",
  // decision 0007 (6 Nov 2026): the competition marketplace, in the STUDENT plan.
  COMPETITIONS: "platformFeatures.competitionsName",
} as const satisfies Record<FeatureCode, string>;

/**
 * What the plan gives its holder there (decision 0012, decision 9): the offer's own reading, included and not included,
 * codes the phone names itself; the plan's features from the contracts where it is handed no reading. Where every
 * feature is included it reads as the card always has; where none is, what is not included alone.
 */
export function PlanFeatureList({ plan, features }: { plan: PlanCode; features?: PassFeatures }) {
  const t = useT();
  const th = useTheme();
  const shown = features ?? { included: [...PLAN_FEATURES[plan]], notIncluded: [] };
  const split = shown.notIncluded.length > 0;
  return (
    <>
      {shown.included.length > 0 ? (
        <>
          <Text variant="sm" bold>
            {t(split ? "plans.cardIncludedNow" : "plans.cardIncludes")}
          </Text>
          <View style={{ gap: th.space[1] }}>
            {shown.included.map((f) => (
              <View key={f} style={{ flexDirection: "row", alignItems: "center", gap: th.space[2] }}>
                <Icon name="checkCircle" size={16} color={th.ok} weight="fill" />
                <Text variant="sm">{t(FEATURE_NAME_KEY[f])}</Text>
              </View>
            ))}
          </View>
        </>
      ) : null}
      {split ? (
        <>
          <Text variant="sm" bold>
            {t("plans.cardNotIncludedNow")}
          </Text>
          <View testID="plan-features-not-included" style={{ gap: th.space[1] }}>
            {shown.notIncluded.map((f) => (
              <View key={f} style={{ flexDirection: "row", alignItems: "center", gap: th.space[2] }}>
                <Icon name="xCircle" size={16} color={th.fgMuted} />
                <Text variant="sm" tone="muted">
                  {t(FEATURE_NAME_KEY[f])}
                </Text>
              </View>
            ))}
          </View>
        </>
      ) : null}
    </>
  );
}

/** `message` is the server's own sentence ("This needs the Expert plan…"), said when the answer names no feature. */
export function PlanLock({ plan, feature, studentMembershipId, message }: PlanLockInfo & { message?: string }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const session = useSessionIfAny();
  const overview = useQuery({
    queryKey: ["account", "pass"],
    queryFn: async () => passOverviewSchema.parse(unwrap(await api().get("/api/v1/account/pass"))),
  });
  const name = t(NAME_KEY[plan]);
  // A door names its feature; an older server's answer names only the plan: then the plan's name heads the card and the server's sentence says why.
  const featureName = feature ? t(FEATURE_NAME_KEY[feature]) : null;
  const offers = (overview.data?.offers ?? []).filter((o) => o.plan === plan);
  const offer = (studentMembershipId ? offers.find((o) => o.holder.studentMembershipId === studentMembershipId) : undefined) ?? offers.find((o) => o.holder.self);
  // decision 0012 (decision 9): what the plan gives the holder this lock is about, on that holder's own offer.
  const reading = offer && (studentMembershipId ? offer.holder.studentMembershipId === studentMembershipId : offer.holder.self) ? offer.features : undefined;
  const price = (period: "MONTH" | "YEAR") => offer?.prices.find((p) => p.period === period)?.amountPaise ?? 0;
  const priced = offer ? price("MONTH") > 0 || price("YEAR") > 0 : null;
  // Covered by the school's premium (decision 0010 decision 12): nothing to buy, so no price and no Subscribe; the lock
  // is the answer of a moment before, and the feature opens on the next read. Read from the offer this lock is about:
  // the child it names, else the person's own, as a guardian's first child's school covering that child says nothing
  // of another.
  const included = offer?.buy === "INCLUDED";
  // The web's Plans page names the child the lock is about, else the school and role the phone is working in.
  const active = session?.status === "signed-in" ? session.me.active : null;
  const where = studentMembershipId ? `&child=${encodeURIComponent(studentMembershipId)}` : active?.schoolId && (active.role === "STUDENT" || active.role === "TEACHER") ? `&school=${encodeURIComponent(active.schoolId)}&role=${active.role}` : "";
  return (
    <View testID="plan-lock" style={{ gap: th.space[3] }}>
      <Text variant="xl" bold accessibilityRole="header">
        {featureName ? t("plans.lockedTitle", { feature: featureName }) : name}
      </Text>
      <Card title={name}>
        {featureName ? <Text variant="base">{t("plans.cardWhy", { feature: featureName, plan: name })}</Text> : message ? <Text variant="base">{message}</Text> : null}
        <Text variant="sm" tone="muted">
          {t(WHO_KEY[plan])}
        </Text>
        <PlanFeatureList plan={plan} features={reading} />
        <Text variant="sm" tone="muted">
          {t(INCLUDES_KEY[plan])}
        </Text>
        {included ? (
          <Text variant="sm" tone="muted">
            {t("passes.included")}
          </Text>
        ) : (
          <>
            {priced === true ? (
              <Text variant="sm">
                {t("plans.priceMonthly", { amount: formatPaise(price("MONTH"), locale) })} · {t("plans.priceYearly", { amount: formatPaise(price("YEAR"), locale) })}
              </Text>
            ) : priced === false ? (
              <Text variant="sm" tone="muted">
                {t("plans.priceNotSet")}
              </Text>
            ) : null}
            {offer?.holder.self ? <BirthdateNotOnRecordLine note={offer.birthdateNotOnRecord} /> : null}
            {offer?.buy === "NOT_ON_SALE" ? (
              <Text variant="sm" tone="muted">
                {t("passes.notOnSale")}
              </Text>
            ) : (
              <>
                <Button label={t("plans.subscribe")} onPress={() => void Linking.openURL(`${API_BASE}/account/plan?plan=${plan}${where}`)} />
                <Text variant="xs" tone="muted">
                  {t("passes.buyOnWebNote")}
                </Text>
              </>
            )}
          </>
        )}
      </Card>
    </View>
  );
}
