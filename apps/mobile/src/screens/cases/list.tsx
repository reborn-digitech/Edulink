import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { caseListSchema, type CaseRow } from "@edulink/contracts";
import { Button, Card, Empty, Failed, Loading, Row, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { openWeb, param, Pill } from "../family/shared";
import { CASE_QUERY, caseKey, dayWords, isLate, line, StatePill, stateWords, todayHere, Told, useSay, useWhere, type Say } from "./shared";

/**
 * CASES (24 Dec 2026), the web's /cases: those the reader may open, each by its reference, with its state and its next
 * legal day. No name stands here. The members of the two committees and the principal have the line; the office comes by
 * a notice. A complaint that came on paper is entered on the web.
 */
export function CasesScreen() {
  const s = useSay();
  const { t } = s;
  const th = useTheme();
  const router = useRouter();
  const where = useWhere();
  const session = useSession();
  // The committee is told of what a round of the squad found, and reads the rounds there.
  const ragging = session.status === "signed-in" && (session.me.committeeSeats ?? []).includes("ANTI_RAGGING") && session.me.modules.includes("IQAC");
  const aside = param(useLocalSearchParams<{ aside?: string }>().aside) === "1";
  const [page, setPage] = useState(1);
  const query = useQuery({ ...CASE_QUERY, queryKey: caseKey(where, "list", page), queryFn: async () => caseListSchema.parse(unwrap(await api().get(`/api/v1/cases?page=${page}`))) });
  const d = query.isError ? undefined : query.data;
  const today = todayHere();
  return (
    <Screen title={t("casePages.title")} description={t("casePages.intro")} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {aside ? <Told tone="ok">{t("casePages.asideDone")}</Told> : null}
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {d?.items.length === 0 ? <Empty icon="gavel" title={t("casePages.emptyTitle")} body={t("casePages.emptyBody")} action={<Button label={t("nav.overview")} variant="secondary" onPress={() => router.push("/(app)" as never)} />} /> : null}
      {d && d.items.length > 0 ? (
        <Card>
          {d.items.map((row) => (
            <OneRow key={row.id} row={row} today={today} s={s} onPress={() => router.push({ pathname: "/(app)/case", params: { caseId: row.id } } as never)} />
          ))}
        </Card>
      ) : null}
      {d && (page > 1 || d.more) ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
          {page > 1 ? <Button label={t("casePages.newer")} variant="secondary" onPress={() => setPage(page - 1)} /> : null}
          {d.more ? <Button label={t("casePages.older")} variant="secondary" onPress={() => setPage(page + 1)} /> : null}
        </View>
      ) : null}
      {ragging ? <Button label={t("duties.antiRagging.title")} variant="secondary" onPress={() => router.push("/(app)/anti-ragging" as never)} /> : null}
      {d && d.canEnter.length > 0 ? <Button label={t("casePages.enterLink")} variant="secondary" onPress={() => openWeb("/cases/new")} /> : null}
    </Screen>
  );
}

function OneRow({ row, today, s, onPress }: { row: CaseRow; today: string; s: Say; onPress: () => void }) {
  const { t } = s;
  const th = useTheme();
  const title = `${row.reference} · ${s.word(`casePages.kind.${row.kind}`)}`;
  const caption = line(t("casePages.received", { date: s.day(row.receivedOn) }), row.closedOn && t("casePages.closed", { date: s.day(row.closedOn) }));
  const next = row.next ? t("casePages.nextLine", { what: s.word(`casePages.day.${row.next.code}`), when: dayWords(row.next, today, s) }) : null;
  const notes = [row.relief ? t("casePages.reliefRow") : null, row.waitsForAbout ? t("casePages.waitsForAbout") : null].filter((x): x is string => !!x);
  return (
    <Row
      title={title}
      caption={caption}
      label={[title, row.relief ? null : stateWords(row, s), row.waitsForYou ? t("casePages.waitsForYou") : null, caption, ...notes, next].filter(Boolean).join(", ")}
      onPress={onPress}
      below={
        <View style={{ gap: th.space[1] }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
            {row.relief ? null : <StatePill of={row} s={s} />}
            {row.waitsForYou ? <Pill label={t("casePages.waitsForYou")} tone="warn" /> : null}
          </View>
          {notes.map((n) => (
            <Text key={n} variant="sm">
              {n}
            </Text>
          ))}
          {row.next && next ? (
            <Text variant="sm" bold={isLate(row.next)} tone={isLate(row.next) ? "danger" : "fg"}>
              {next}
            </Text>
          ) : null}
        </View>
      }
    />
  );
}
