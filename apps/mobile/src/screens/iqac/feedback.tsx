import { useState } from "react";
import { View } from "react-native";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { courseFeedbackSchema, surveyResultsSchema } from "@edulink/contracts";
import type { z } from "zod";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Loading, Row, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useRole } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { formatDateKey } from "../staff/shared";
import { ModuleOffScreen, useModuleOn } from "@/screens/shared/desk";

type Feedback = z.infer<typeof courseFeedbackSchema>["items"][number];

/**
 * Course feedback for a lecturer (their own courses) and a head (the department's teachers' too), every term's, as the
 * web's /faculty/feedback and /hod/feedback (29 Dec 2026). One opened shows each question's mean: totals alone, and only
 * once the survey has closed with five answers or more.
 */
export function CourseFeedbackScreen() {
  const t = useT();
  const on = useModuleOn("IQAC");
  const head = useRole() === "HOD";
  const title = t(head ? "surveyDesk.feedbackHead" : "surveyDesk.feedbackOwn");
  const query = useInfiniteQuery({
    queryKey: ["iqac", "feedback"],
    enabled: on,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => courseFeedbackSchema.parse(unwrap(await api().get(`/api/v1/iqac/feedback?page=${pageParam}`))),
    getNextPageParam: (last, pages) => (last.notShown > 0 ? pages.length + 1 : undefined),
  });
  if (!on) return <ModuleOffScreen title={title} module="IQAC" />;
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Screen title={title} description={t(head ? "surveyDesk.feedbackHeadIntro" : "surveyDesk.feedbackOwnIntro")} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {query.data && items.length === 0 ? <Empty icon="star" title={t("surveyDesk.feedbackNone")} body={t(head ? "surveyDesk.feedbackNoneHead" : "surveyDesk.feedbackNoneOwn")} action={<Button label={t("common.retry")} variant="secondary" onPress={() => void query.refetch()} />} /> : null}
      {items.length > 0 ? (
        <Card>
          {items.map((x) => (
            <FeedbackRow key={x.id} item={x} head={head} />
          ))}
        </Card>
      ) : null}
      {query.hasNextPage ? <Button label={t("surveyDesk.older", { n: query.data?.pages.at(-1)?.notShown ?? 0 })} variant="secondary" busy={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} /> : null}
    </Screen>
  );
}

function FeedbackRow({ item, head }: { item: Feedback; head: boolean }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);
  const results = useQuery({ queryKey: ["iqac", "survey", item.id], enabled: open && item.mean !== null, queryFn: async () => surveyResultsSchema.parse(unwrap(await api().get(`/api/v1/iqac/surveys/${item.id}`))) });
  const day = (key: string) => formatDateKey(key, locale, { day: "numeric", month: "short", year: "numeric" });
  return (
    <View style={{ gap: th.space[1] }}>
      <Row
        title={`${item.courseCode} ${item.courseName}`}
        caption={[item.term, item.division, head ? item.teacher : null, `${day(item.opensOn)} – ${day(item.closesOn)}`, t(`iqac.surveyStatus.${item.status}` as TranslationKey), t(item.responses === 1 ? "iqac.responsesLineOne" : "iqac.responsesLine", { n: item.responses })].filter(Boolean).join(" · ")}
        right={item.mean === null ? undefined : <Text bold>{t("surveyDesk.meanOf", { mean: item.mean.toFixed(2) })}</Text>}
        onPress={() => setOpen((v) => !v)}
      />
      {open ? (
        <View style={{ gap: th.space[1], paddingLeft: th.space[3] }}>
          {item.mean === null ? (
            <Text variant="sm" tone="muted">
              {t(item.status === "CLOSED" ? "iqac.suppressed" : "iqac.suppressedOpen")}
            </Text>
          ) : null}
          {item.mean !== null && results.isPending ? <Loading /> : null}
          {results.isError ? <Failed message={results.error.message} onRetry={() => void results.refetch()} /> : null}
          {results.data?.questions.map((q) => <Row key={q.code} title={q.label} right={<Text>{q.mean === null ? "—" : q.mean.toFixed(2)}</Text>} />)}
          {results.data?.atr?.publishedAt ? <Text variant="sm">{t("iqac.atrRead", { text: results.data.atr.text })}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}
