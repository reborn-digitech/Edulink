import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { myUndertakingsSchema, type UndertakingAsk, type UndertakingState } from "@edulink/contracts";
import { Button, Card, Failed, Row, Text } from "@/components";
import { api } from "@/lib/api";
import { formatWith } from "@/lib/dates";
import { useLocale, useT } from "@/lib/i18n";
import { unwrap } from "@/lib/query";

const label = (year: number) => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;

/** This year's anti-ragging undertakings, a student's own or a child's, as the web's card beside it; the college's office records them. */
export function UndertakingsCard({ childId }: { childId?: string }) {
  const t = useT();
  const { locale } = useLocale();
  const view = useQuery({ queryKey: ["academics", "undertakings", childId ?? null], queryFn: async () => myUndertakingsSchema.parse(unwrap(await api().get(`/api/v1/college/undertakings/mine${childId ? `?studentMembershipId=${childId}` : ""}`))) });
  if (view.isError) return <Failed message={view.error.message} onRetry={() => void view.refetch()} />;
  const mine = view.data;
  if (!mine?.allowed || mine.years.length === 0) return null;
  const now = mine.years.find((y) => y.year === mine.thisYear);
  const state = (u: UndertakingState) => t(u.awaitsResults ? "undertakings.notAsked" : u.missing.length ? "undertakings.incomplete" : "undertakings.complete");
  const lines = now
    ? [
        { part: "STUDENT" as const, on: now.studentOn },
        { part: "PARENT" as const, on: now.parentOn },
        ...(now.livesWhere === "HOSTEL" || now.livesWhere === "LODGING" ? [{ part: "LODGING" as const, on: now.lodgingOn }] : []),
      ].filter(({ on }) => on !== null || !now.awaitsResults)
    : [];
  return (
    <Card title={t("undertakings.mineTitle")}>
      <Text variant="sm" tone="muted">{`${label(mine.thisYear)}. ${t("undertakings.mineBody")}`}</Text>
      {lines.map(({ part, on }) => (
        <Row key={part} title={t(`undertakings.part.${part}`)} caption={on ? t("undertakings.givenOn", { date: formatWith(on, { day: "numeric", month: "short", year: "numeric" }, locale) }) : t("undertakings.notRecorded")} />
      ))}
      {now?.awaitsResults ? <Text>{t("undertakings.notAskedWhy")}</Text> : null}
      {now?.missing.length ? <Text>{t(childId ? "undertakings.howToGiveParent" : "undertakings.howToGive")}</Text> : null}
      {mine.years.filter((y) => y !== now).map((y) => (
        <Text key={y.year} variant="sm" tone="muted">{`${label(y.year)}: ${state(y)}`}</Text>
      ))}
    </Card>
  );
}

/** The web's UndertakingAsks: on the first page of the student or the guardian who has to give one, while it is missing. */
export function UndertakingAsks({ asks, guardian }: { asks: readonly UndertakingAsk[] | undefined; guardian?: boolean }) {
  const t = useT();
  const router = useRouter();
  return asks?.map((a) => (
    <Card key={a.studentMembershipId} title={t("undertakings.askTitle")}>
      <Text>{t(guardian ? "undertakings.askBodyChild" : "undertakings.askBody", { name: a.name, year: label(a.year), missing: a.missing.map((part) => t(`undertakings.askPart.${part}`)).join(", ") })}</Text>
      <Button label={t("undertakings.askOpen")} accessibilityLabel={[t("undertakings.askOpen"), guardian ? a.name : ""].filter(Boolean).join(": ")} variant="secondary" onPress={() => router.push((guardian ? { pathname: "/(app)/academics", params: { child: a.studentMembershipId } } : "/(app)/academics") as never)} />
    </Card>
  ));
}
