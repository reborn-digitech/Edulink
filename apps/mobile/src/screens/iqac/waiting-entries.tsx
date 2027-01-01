import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { teacherHistoriesSchema, teacherHistoryDecidedSchema, type TeacherDegreeView, type TeacherHistory, type TeacherPostView } from "@edulink/contracts";
import { Button, Card, Failed, Field, PageTurner, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { formatDateKey } from "../family/shared";
import { Notice } from "../staff/shared";
import { entryWords } from "./teacher-history";

const waits = (h: TeacherHistory): (TeacherDegreeView | TeacherPostView)[] => [...h.degrees, ...h.posts].filter((r) => r.state === "WAITING");

/**
 * The degrees, posts and ranks that wait for the office or the principal, a page of teachers at a time, each with the
 * web's two answers. A confirmation that leaves the faculty record with less than it said is told here, and stays while
 * the screen is open. For the quality cell the server names nobody, and nothing is drawn.
 */
export function WaitingEntries() {
  const t = useT();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const [lowered, setLowered] = useState<{ name: string; text: string }[]>([]);
  const query = useQuery({ queryKey: ["iqac", "teacher-history", "waiting", page], queryFn: async () => teacherHistoriesSchema.parse(unwrap(await api().get(`/api/v1/iqac/faculty-records/history?waiting=1&page=${page}`))) });
  const said = (r: { highestQualification: string; experienceBeforeYears: number }) => [t(`iqac.qualification.${r.highestQualification}` as Parameters<typeof t>[0]), t("teacherHistory.years", { n: r.experienceBeforeYears })].join(" · ");
  const decide = useMutation({
    mutationFn: async (d: { name: string; what: "DEGREE" | "POST"; id: string; version: string; confirm: boolean; reason: string }) => {
      const { name, ...body } = d;
      return { name, confirm: d.confirm, answer: teacherHistoryDecidedSchema.parse(unwrap(await api().post("/api/v1/iqac/faculty-records/history/decide", body))) };
    },
    onSuccess: ({ name, confirm, answer }) => {
      setNotice({ tone: "ok", text: t(confirm ? "teacherHistory.confirmed" : "teacherHistory.returned") });
      if (answer.less) setLowered((all) => [...all, { name, text: t("teacherHistory.confirmedLess", { was: said(answer.less!.was), now: said(answer.less!.now) }) }]);
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
    // After a refusal too: what was refused is most often an entry that has changed since.
    onSettled: () => void qc.invalidateQueries({ queryKey: ["iqac"] }),
  });
  const d = query.data;
  if (query.isError) return <Failed message={query.error.message} onRetry={() => void query.refetch()} />;
  if (!d?.waiting && !notice && !lowered.length) return null;
  return (
    <Card title={t("teacherHistory.title")}>
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {lowered.map((l, i) => (
        <Text key={i} variant="sm" bold tone="warn" accessibilityRole="alert">
          {`${l.name}. ${l.text}`}
        </Text>
      ))}
      {d?.waiting ? <Text>{t("teacherHistory.phoneConfirm", { n: d.waiting })}</Text> : null}
      {(d?.items ?? []).flatMap((h) => waits(h).map((r) => <Waiting key={r.id} name={h.name} row={r} busy={decide.isPending} onDecide={(confirm, reason) => decide.mutate({ name: h.name, what: "level" in r ? "DEGREE" : "POST", id: r.id, version: r.version, confirm, reason })} />))}
      <PageTurner paging={d?.paging} onPage={setPage} />
    </Card>
  );
}

function Waiting({ name, row, busy, onDecide }: { name: string; row: TeacherDegreeView | TeacherPostView; busy: boolean; onDecide: (confirm: boolean, reason: string) => void }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const [back, setBack] = useState(false);
  const [reason, setReason] = useState("");
  const { title, line } = entryWords(t, (key) => formatDateKey(key, locale), row);
  return (
    <View style={{ gap: th.space[1], paddingVertical: th.space[2] }}>
      <Text bold>{name}</Text>
      <Text>{title}</Text>
      <Text variant="sm" tone="muted">{line}</Text>
      {back ? (
        <>
          <Field label={t("teacherHistory.reasonField")} hint={t("teacherHistory.reasonHint")} value={reason} onChangeText={setReason} maxLength={400} />
          <Button label={t("teacherHistory.sendBack")} accessibilityLabel={`${t("teacherHistory.sendBack")}: ${name}, ${title}`} disabled={busy || reason.trim().length < 4} onPress={() => onDecide(false, reason.trim())} />
          <Button label={t("common.cancel")} variant="ghost" disabled={busy} onPress={() => setBack(false)} />
        </>
      ) : (
        <>
          <Button label={t("teacherHistory.confirm")} accessibilityLabel={`${t("teacherHistory.confirm")}: ${name}, ${title}`} disabled={busy} onPress={() => onDecide(true, "")} />
          <Button label={t("teacherHistory.sendBack")} accessibilityLabel={`${t("teacherHistory.sendBack")}: ${name}, ${title}`} variant="ghost" disabled={busy} onPress={() => setBack(true)} />
        </>
      )}
    </View>
  );
}
