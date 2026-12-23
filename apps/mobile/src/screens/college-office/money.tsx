import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { familyChildrenSchema, pupilFeesSchema, studentLedgerSchema } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Loading, Row, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { ApiRefused, unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useRole } from "@/lib/session";
import { ChildSwitcher, childQuery, param } from "../family/shared";
import { creditCaption } from "@/screens/shared/desk";

/**
 * A college student's money on the phone (4 Oct 2026), the web's
 * /student/money: this year's ledger by term — the demand, what the
 * scholarship is expected to cover, what was paid and what is owed net of the
 * state's share. Paying is the fee module's screen.
 *
 * A guardian's too (5 Oct 2026, the web's /parent/money; the campaign's
 * "parent money on the phone"): the same ledger of a child at a college, a
 * child switch for two, read through the same door — a minor's always, an
 * adult's only while they grant MONEY, and the refusal says so as the server
 * says it.
 */
export function StudentMoneyScreen() {
  const t = useT();
  const { locale } = useLocale();
  const router = useRouter();
  const parent = useRole() === "PARENT";
  // The child whose home opened this screen (an adult's, line by line), not the first child.
  const params = useLocalSearchParams() as Record<string, string | string[] | undefined>;
  const [childId, setChildId] = useState<string | null>(param(params.child) ?? null);
  const children = useQuery({ queryKey: ["family", "children"], enabled: parent, queryFn: async () => familyChildrenSchema.parse(unwrap(await api().get("/api/v1/family/children"))) });
  const query = useQuery({ queryKey: ["student", "ledger", childId], queryFn: async () => studentLedgerSchema.parse(unwrap(await api().get(`/api/v1/student/ledger${childQuery(childId)}`))) });
  // Whether this student pays for themself: the server's own answer (the web's own-fees.ts), as on their fees screen.
  const mine = useQuery({ queryKey: ["family", "fees", "mine"], enabled: !parent, queryFn: async () => pupilFeesSchema.parse(unwrap(await api().get("/api/v1/family/fees/mine"))) });
  const pays = parent || Boolean(mine.data?.pay);
  const l = query.data;
  // Whom a guardian reads about: the child chosen, or the first, as the switcher marks them.
  const child = parent ? (children.data?.children.find((c) => c.studentMembershipId === (childId ?? l?.student.studentMembershipId)) ?? children.data?.children[0]) : undefined;
  // 403 to a guardian is one thing here, an adult who has not shared their money (a school's child is MODULE_OFF): it is said by name, and asking again changes nothing.
  const withheld = parent && child && query.error instanceof ApiRefused && query.error.status === 403 && query.error.code !== "MODULE_OFF" ? child : null;
  const intro = !l ? undefined : parent ? (l.year ? t("collegeOffice.childMoneyIntro", { name: l.student.name, college: child?.schoolName ?? "", year: l.year.name }) : l.student.name) : l.year ? t("collegeOffice.moneyIntro", { year: l.year.name }) : undefined;
  const money = (paise: number) => formatPaise(paise, locale);
  const credit = (x: { credits?: { onKey: string; amountPaise: number }[]; demandPaise: number; paidPaise: number }) => {
    const said = creditCaption(t, locale, x, x.demandPaise, x.paidPaise);
    return said ? ` · ${said}` : "";
  };
  return (
    <Screen title={t(parent ? "collegeOffice.childMoneyTitle" : "collegeOffice.moneyTitle")} description={intro} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {parent ? <ChildSwitcher pupils={children.data?.children ?? []} selectedId={childId} onSelect={setChildId} /> : null}
      {query.isPending ? <Loading /> : null}
      {withheld ? <Empty title={t("familyGaps.notSharedTitle")} body={t("familyGaps.notSharedBody", { name: withheld.name })} action={<Button label={t("nav.overview")} variant="secondary" onPress={() => router.push("/(app)" as never)} />} /> : query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {l ? (
        <Card>
          <Row title={t("collegeOffice.colDemand")} right={<Text>{money(l.totals.demandPaise)}</Text>} />
          <Row title={t("collegeOffice.colScholarship")} right={<Text>{money(l.totals.scholarshipReceivablePaise)}</Text>} />
          <Row title={t("collegeOffice.colPaid")} right={<Text>{money(l.totals.paidPaise)}</Text>} />
          <Row title={t(parent ? "collegeOffice.colStillOwed" : "collegeOffice.colNetDue")} right={<Text bold>{money(l.totals.netDuePaise)}</Text>} />
        </Card>
      ) : null}
      {l && l.terms.length === 0 ? <Empty icon="receipt" title={t("collegeOffice.moneyEmpty")} body={parent ? t("collegeOffice.childMoneyEmptyBody", { name: l.student.name }) : t("collegeOffice.moneyEmptyBody")} action={<Button label={t(parent ? "nav.fees" : "fees.myFeesTitle")} variant="secondary" onPress={() => router.push("/(app)/fees" as never)} />} /> : null}
      {l && l.terms.length > 0 ? (
        <Card>
          {l.terms.map((x) => (
            <Row
              key={x.demandId}
              title={x.label}
              caption={`${t("collegeOffice.colDemand")} ${money(x.demandPaise)} · ${t("collegeOffice.colScholarship")} ${money(x.scholarshipReceivablePaise)} · ${t("collegeOffice.colPaid")} ${money(x.paidPaise)}${credit(x)}`}
              right={<Text bold>{money(x.netDuePaise)}</Text>}
            />
          ))}
        </Card>
      ) : null}
      {l && (parent || mine.data) ? (
        <Text variant="sm" tone="muted">
          {t(l.payFromHome === false ? "collegeOffice.moneyHowToPayCounter" : pays ? "collegeOffice.moneyHowToPay" : "collegeOffice.moneyHowToPayNotSelf")}
        </Text>
      ) : null}
      {l && mine.data?.college && mine.data.reason === "NO_BIRTHDATE" ? (
        <Text variant="sm" tone="muted">
          {t("collegeOffice.moneyNoBirthdate")}
        </Text>
      ) : null}
      {l && l.terms.length > 0 && mine.data?.allowed ? <Button label={t("fees.myFeesTitle")} variant="secondary" onPress={() => router.push("/(app)/fees" as never)} /> : null}
    </Screen>
  );
}
