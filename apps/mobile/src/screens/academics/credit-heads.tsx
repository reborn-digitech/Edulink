import type { TranslationKey } from "@edulink/i18n";
import { listOfCreditHead, type CreditHead, type StudentCreditHeads } from "@edulink/contracts";
import { Card, Row, Text } from "@/components";
import { useT } from "@/lib/i18n";

/** The heads' names, whole, so that the phone's cut of the dictionary keeps them. */
const HEAD_KEY: Record<CreditHead, TranslationKey> = {
  UGC_MAJOR: "academics.headUGC_MAJOR", UGC_MINOR: "academics.headUGC_MINOR", UGC_MULTIDISCIPLINARY: "academics.headUGC_MULTIDISCIPLINARY", UGC_ABILITY: "academics.headUGC_ABILITY", UGC_SKILL: "academics.headUGC_SKILL", UGC_VALUE: "academics.headUGC_VALUE", UGC_INTERNSHIP: "academics.headUGC_INTERNSHIP", UGC_RESEARCH: "academics.headUGC_RESEARCH",
  MH_MAJOR: "academics.headMH_MAJOR", MH_MINOR: "academics.headMH_MINOR", MH_OPEN: "academics.headMH_OPEN", MH_SKILL: "academics.headMH_SKILL", MH_ABILITY: "academics.headMH_ABILITY", MH_FIELD: "academics.headMH_FIELD",
  AICTE_BASIC_SCIENCE: "academics.headAICTE_BASIC_SCIENCE", AICTE_ENGINEERING_SCIENCE: "academics.headAICTE_ENGINEERING_SCIENCE", AICTE_HUMANITIES: "academics.headAICTE_HUMANITIES", AICTE_CORE: "academics.headAICTE_CORE", AICTE_ELECTIVE: "academics.headAICTE_ELECTIVE", AICTE_OPEN_ELECTIVE: "academics.headAICTE_OPEN_ELECTIVE", AICTE_PROJECT: "academics.headAICTE_PROJECT", AICTE_INTERNSHIP: "academics.headAICTE_INTERNSHIP", AICTE_MANDATORY: "academics.headAICTE_MANDATORY",
};

/** The credits earned under each head of the student's scheme (ACAD-03), as the web's card has them. A head this app does not know yet is shown by its code. */
export function CreditHeadsCard({ heads }: { heads: StudentCreditHeads }) {
  const t = useT();
  const asks = heads.rows.some((r) => r.leastTenths !== null);
  const caption = (r: StudentCreditHeads["rows"][number]) => {
    const earned = heads.hasResult ? r.earnedTenths / 10 : "—";
    if (r.leastTenths === null) return t("academics.headEarned", { n: earned });
    const line = t("academics.headEarnedOf", { n: earned, least: r.leastTenths / 10 });
    if (!heads.hasResult) return line;
    return `${line} · ${r.earnedTenths >= r.leastTenths ? t("academics.headReached") : t("academics.headToGo", { n: (r.leastTenths - r.earnedTenths) / 10 })}`;
  };
  return (
    <Card title={t("academics.headsMine")}>
      <Text variant="sm" tone="muted">{t(heads.hasResult ? "academics.headsMineBody" : "academics.headsNoResult")}</Text>
      {heads.hasResult || asks ? heads.rows.map((r) => <Row key={r.head} title={listOfCreditHead(r.head) ? t(HEAD_KEY[r.head as CreditHead]) : r.head} caption={caption(r)} />) : null}
      {heads.noHeadTenths ? <Text variant="sm" tone="muted">{t("academics.headsNoHeadMine", { n: heads.noHeadTenths / 10 })}</Text> : null}
    </Card>
  );
}
