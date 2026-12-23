import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { myPointSchema, myPointsSchema, type MyPoint, type MyPoints, type Point } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Field, Loading, Row, Screen, SwitchRow, Text } from "@/components";
import { api } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n";
import { openFile } from "@/lib/open-file";
import { pickAndUpload, type Picked } from "@/lib/pick-file";
import { ApiRefused, unwrap } from "@/lib/query";
import { useTheme } from "@/lib/theme";
import { Pill } from "../family/shared";
import { formatDateKey, Notice } from "../staff/shared";

const KEY = ["my-points"] as const;

/** A coded word in the reader's language; a code newer than this phone reads as itself, never as a key. */
export function wordOf(t: ReturnType<typeof useT>, key: string): string {
  const said = t(key as TranslationKey);
  return said === key ? key.split(".").pop()! : said;
}

/** One stored paper, opened in the phone's browser by a short link of the reader's own; `of` tells a screen reader whose it is. */
export function PaperButton({ fileId, label, of }: { fileId: string; label: string; of?: string }) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button label={label} accessibilityLabel={of ? `${label}: ${of}` : label} variant="secondary" onPress={() => void openFile(fileId, t("common.tryAgain")).then(setError)} />
      {error ? (
        <Text variant="sm" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </>
  );
}

/** What is asked and by when: the web's point line, for the person named and for the office's list. */
export function PointFacts({ p }: { p: Pick<Point, "kind" | "attempt" | "daysLeft" | "receivedOn" | "dueOn" | "text"> }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const left = p.daysLeft;
  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
        <Pill label={wordOf(t, `approvalPoints.kind.${p.kind}`)} tone={p.kind === "SHOW_CAUSE" ? "warn" : "muted"} />
        {p.attempt > 1 ? <Pill label={t("approvalPoints.attempt", { number: p.attempt })} tone="accent" /> : null}
        {left === null ? null : (
          <Pill
            label={left === 0 ? t("approvalPoints.today") : left === -1 ? t("approvalPoints.lateOne") : left < 0 ? t("approvalPoints.lateMany", { count: -left }) : left === 1 ? t("approvalPoints.leftOne") : t("approvalPoints.leftMany", { count: left })}
            tone={left < 0 ? "danger" : left <= 3 ? "warn" : "muted"}
          />
        )}
      </View>
      <Text variant="sm" tone="muted">
        {[t("approvalPoints.receivedLine", { date: formatDateKey(p.receivedOn, locale) }), p.dueOn ? t("approvalPoints.dueLine", { date: formatDateKey(p.dueOn, locale) }) : t("approvalPoints.noDue")].join(" · ")}
      </Text>
      <Text>{p.text}</Text>
    </>
  );
}

/**
 * The points that name the reader, whatever their staff role (December 2026), the web's /staff/points: what a council, the
 * university or a visiting team asks, its last day, the letter it stands under, and the reply with one paper. Nothing
 * else of the college's register is here, and the office sends the reply itself.
 */
export function MyPointsScreen() {
  const t = useT();
  const { locale } = useLocale();
  // Kept above the cards: a point taken from the reader goes with its card, and what the door said must not go with it.
  const [refusal, setRefusal] = useState<string | null>(null);
  const router = useRouter();
  const query = useQuery({ queryKey: KEY, queryFn: async () => myPointsSchema.parse(unwrap(await api().get("/api/v1/my-points"))) });
  const items = query.data?.items;
  return (
    <Screen title={t("approvalPoints.myTitle")} description={t("approvalPoints.myIntro")} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {refusal ? <Notice text={refusal} tone="danger" /> : null}
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed error={query.error} onRetry={() => void query.refetch()} /> : null}
      {items?.length === 0 ? <Empty icon="clipboard" title={t("approvalPoints.myNone")} body={t("approvalPoints.myNoneBody")} action={<Button label={t("nav.overview")} variant="secondary" onPress={() => router.push("/(app)" as never)} />} /> : null}
      {items?.map((p) => (
        <Card key={p.id} title={p.parent.label}>
          <PointFacts p={p} />
          {p.letter?.fileId ? (
            <PaperButton fileId={p.letter.fileId} label={t("approvalPoints.myLetter")} of={p.parent.label} />
          ) : p.letter ? (
            <Text variant="sm" tone="muted">
              {t("approvalPoints.myNoLetterFile")}
            </Text>
          ) : null}
          {p.canReply ? (
            <ReplyForm p={p} onRefused={setRefusal} />
          ) : (
            <>
              <Row title={t("approvalPoints.fieldReply")} below={<Text>{p.reply || t("approvalPoints.replyNone")}</Text>} />
              {p.replyFileId ? <PaperButton fileId={p.replyFileId} label={t("approvalPoints.openPaper")} /> : null}
              {p.sentOn ? (
                <Text variant="sm" tone="muted">
                  {t("approvalPoints.mySent", { date: formatDateKey(p.sentOn, locale) })}
                </Text>
              ) : null}
            </>
          )}
        </Card>
      ))}
    </Screen>
  );
}

function ReplyForm({ p, onRefused }: { p: MyPoint; onRefused: (text: string | null) => void }) {
  const t = useT();
  const th = useTheme();
  const qc = useQueryClient();
  const [text, setText] = useState(p.reply);
  /** The reply on file that the box was last filled from. */
  const [filledFrom, setFilledFrom] = useState(p.reply);
  const [paper, setPaper] = useState<Picked | null>(null);
  const [takeOff, setTakeOff] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The reply was changed elsewhere (the web, another phone). A box nobody has typed in takes the new words; over a typed
  // one they are shown, because the door writes over a reply only for somebody who has seen it (`lastReply`).
  if (p.reply !== filledFrom && (text === filledFrom || text.trim() === p.reply)) {
    setText(p.reply);
    setFilledFrom(p.reply);
  }
  const save = useMutation({
    mutationFn: async (reply: string) => myPointSchema.parse(unwrap(await api().post(`/api/v1/my-points/${encodeURIComponent(p.id)}/reply`, { reply, lastReply: p.reply, ...(paper ? { replyFileId: paper.fileId } : takeOff ? { replyFileId: null } : {}) }))),
    onMutate: () => {
      setError(null);
      onRefused(null);
    },
    onSuccess: (now, sent) => {
      // What was typed while the reply was on its way stays in the box.
      setText((typed) => (typed === sent ? now.reply : typed));
      setFilledFrom(now.reply);
      setPaper(null);
      setTakeOff(false);
      qc.setQueryData<MyPoints>(KEY, (d) => (d ? { items: d.items.map((i) => (i.id === now.id ? now : i)) } : d));
    },
    onError: (e: Error) => {
      if (e instanceof ApiRefused && e.status === 404) onRefused(e.message);
      else setError(e.message);
      // A refusal means that the point is no longer as it stands here; a lost connection says nothing of it.
      if (e instanceof ApiRefused && (e.status === 404 || e.status === 409)) void qc.invalidateQueries({ queryKey: KEY });
    },
  });
  const pick = async () => {
    setPicking(true);
    setError(null);
    try {
      const picked = await pickAndUpload("document", t("common.somethingWrong"));
      if (picked) setPaper(picked);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("common.somethingWrong"));
    } finally {
      setPicking(false);
    }
  };
  return (
    <>
      {p.reply !== filledFrom ? <Row title={t("approvalPoints.replyNow")} below={<Text>{p.reply}</Text>} /> : null}
      <Field label={t("approvalPoints.fieldReply")} value={text} onChangeText={setText} maxLength={4000} multiline error={error} style={{ minHeight: th.space[12] * 3, textAlignVertical: "top", paddingTop: th.space[3] }} />
      {p.replyFileId && !paper ? (
        <>
          <PaperButton fileId={p.replyFileId} label={t("approvalPoints.openPaper")} />
          <SwitchRow label={t("approvalPoints.removePaper")} value={takeOff} onChange={setTakeOff} />
        </>
      ) : null}
      {paper ? <Row title={paper.name} right={<Button label={t("common.remove")} accessibilityLabel={t("teaching.removeFile", { name: paper.name })} variant="ghost" onPress={() => setPaper(null)} />} /> : null}
      <Text variant="sm" tone="muted">
        {t("approvalPoints.fieldPaperHint")}
      </Text>
      <Button label={t("admissions.upload")} accessibilityLabel={`${t("admissions.upload")}: ${t("approvalPoints.fieldPaper")}`} variant="secondary" busy={picking} disabled={save.isPending} onPress={() => void pick()} />
      <Button label={t("approvalPoints.saveReply")} busy={save.isPending} disabled={picking || text.trim().length < 2} onPress={() => save.mutate(text)} />
      {/* Under the button pressed: above the cards it is out of sight to whoever answers the last of several points. */}
      {save.isSuccess ? <Notice text={t("approvalPoints.replySaved")} /> : null}
    </>
  );
}
