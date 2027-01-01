import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { myActionsSchema, myDatesSchema, myPointSchema, myPointsSchema, type MyActions, type MyDates, type MyPoint, type MyPoints, type Point } from "@edulink/contracts";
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
const DATES = ["my-dates"] as const;
const ACTIONS = ["my-actions"] as const;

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

/** How far off a last day is, in a warning's colour from `soon` days before. */
function LeftPill({ left, soon }: { left: number; soon: number }) {
  const t = useT();
  return <Pill label={left === 0 ? t("approvalPoints.today") : left === -1 ? t("approvalPoints.lateOne") : left < 0 ? t("approvalPoints.lateMany", { count: -left }) : left === 1 ? t("approvalPoints.leftOne") : t("approvalPoints.leftMany", { count: left })} tone={left < 0 ? "danger" : left <= soon ? "warn" : "muted"} />;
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
          <LeftPill left={left} soon={3} />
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
 * else of the college's register is here, and the office sends the reply itself. The college's own dates in the reader's
 * name, and the goals and the audits' findings, stand below them (29 December 2026).
 */
export function MyPointsScreen() {
  const t = useT();
  const { locale } = useLocale();
  // Kept above the cards: a point taken from the reader goes with its card, and what the door said must not go with it.
  const [refusal, setRefusal] = useState<string | null>(null);
  const router = useRouter();
  const query = useQuery({ queryKey: KEY, queryFn: async () => myPointsSchema.parse(unwrap(await api().get("/api/v1/my-points"))) });
  const items = query.data?.items;
  const dates = useQuery({ queryKey: DATES, queryFn: async () => myDatesSchema.parse(unwrap(await api().get("/api/v1/my-dates"))) });
  const actions = useQuery({ queryKey: ACTIONS, queryFn: async () => myActionsSchema.parse(unwrap(await api().get("/api/v1/my-actions"))) });
  const none = items?.length === 0 && !dates.isPending && !dates.data?.items.length && !actions.isPending && !actions.data?.items.length;
  return (
    <Screen title={t("approvalPoints.myTitle")} description={t("approvalPoints.myIntro")} refreshing={query.isRefetching || dates.isRefetching || actions.isRefetching} onRefresh={() => void Promise.all([query.refetch(), dates.refetch(), actions.refetch()])}>
      {refusal ? <Notice text={refusal} tone="danger" /> : null}
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed error={query.error} onRetry={() => void query.refetch()} /> : null}
      {none ? <Empty icon="clipboard" title={t("approvalPoints.myNone")} body={t("approvalPoints.myNoneBody")} action={<Button label={t("nav.overview")} variant="secondary" onPress={() => router.push("/(app)" as never)} />} /> : null}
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
      {dates.isError ? <Failed error={dates.error} onRetry={() => void dates.refetch()} /> : null}
      {dates.data?.items.length ? (
        <Card title={t("collegeDates.myTitle")}>
          {dates.data.items.map((d) => (
            <DateRow key={d.id} d={d} />
          ))}
        </Card>
      ) : null}
      {actions.isError ? <Failed error={actions.error} onRetry={() => void actions.refetch()} /> : null}
      {actions.data?.items.length ? (
        <Card title={t("qualityPlan.myTitle")}>
          {actions.data.items.map((a) => (
            <ActionRow key={a.id} a={a} />
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

type MyAction = MyActions["items"][number];

/** A goal or an audit's finding in the reader's name: what it says, and what was done about it, which the quality desk reads and closes. */
function ActionRow({ a }: { a: MyAction }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  return (
    <View style={{ gap: th.space[2] }}>
      <Row
        title={a.title}
        caption={[a.source === "GOAL" ? t("qualityPlan.aGoal") : a.of ? t("qualityPlan.findingOf", { audit: a.of }) : t("qualityPlan.findingLoose"), a.dueOn ? t("qualityPlan.dueLine", { date: formatDateKey(a.dueOn, locale) }) : t("qualityPlan.noDue")].join(" · ")}
        below={a.targets ? <Targets targets={a.targets} /> : null}
        right={a.closedOn ? <Pill label={t("qualityPlan.closedOn", { date: formatDateKey(a.closedOn, locale) })} tone="ok" /> : a.daysLeft === null ? null : <LeftPill left={a.daysLeft} soon={7} />}
      />
      {a.closedOn ? (
        <>
          <Text variant="sm">{`${t("qualityPlan.doneLabel")} ${a.action}`}</Text>
          {a.fileId ? <PaperButton fileId={a.fileId} label={t("qualityPlan.openProof")} of={a.title} /> : null}
        </>
      ) : (
        <DoneForm a={a} />
      )}
    </View>
  );
}

function Targets({ targets }: { targets: NonNullable<MyAction["targets"]> }) {
  const t = useT();
  const span = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
  return (
    <>
      {targets.start ? <Text variant="sm" tone="muted">{`${t("qualityPlan.startIn", { year: span(targets.start.year) })}: ${targets.start.value} ${targets.unit}`}</Text> : null}
      {targets.years.map((y) => (
        <Text key={y.year} variant="sm" tone="muted">
          {`${span(y.year)}: ${y.reached === null ? t("qualityPlan.goalNotReached", { target: y.target, unit: targets.unit }) : t("qualityPlan.goalReached", { target: y.target, reached: y.reached, unit: targets.unit })}`}
        </Text>
      ))}
    </>
  );
}

function DoneForm({ a }: { a: MyAction }) {
  const t = useT();
  const th = useTheme();
  const qc = useQueryClient();
  const [text, setText] = useState(a.action);
  /** The words on file that the box was last filled from, and those a save is sent against. */
  const [filledFrom, setFilledFrom] = useState(a.action);
  const [paper, setPaper] = useState<Picked | null>(null);
  const [takeOff, setTakeOff] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Changed elsewhere: a box nobody has typed in takes the new words, and over a typed one they are shown.
  if (a.action !== filledFrom && (text === filledFrom || text.trim() === a.action)) {
    setText(a.action);
    setFilledFrom(a.action);
  }
  const save = useMutation({
    mutationFn: async (action: string) => myActionsSchema.parse(unwrap(await api().post(`/api/v1/my-actions/${encodeURIComponent(a.id)}/report`, { action, lastAction: a.action, ...(paper ? { fileId: paper.fileId } : takeOff ? { fileId: null } : {}) }))),
    onMutate: () => setError(null),
    onSuccess: (now, sent) => {
      const words = now.items.find((i) => i.id === a.id)?.action ?? sent;
      setText((typed) => (typed === sent ? words : typed));
      setFilledFrom(words);
      setPaper(null);
      setTakeOff(false);
      qc.setQueryData<MyActions>(ACTIONS, now);
    },
    onError: (e: Error) => {
      setError(e.message);
      if (e instanceof ApiRefused && (e.status === 404 || e.status === 409)) void qc.invalidateQueries({ queryKey: ACTIONS });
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
      {a.action !== filledFrom ? <Text variant="sm">{`${t("qualityPlan.doneLabel")} ${a.action}`}</Text> : null}
      <Field label={t("qualityPlan.fieldAction")} accessibilityLabel={`${t("qualityPlan.fieldAction")}: ${a.title}`} value={text} onChangeText={setText} maxLength={4000} multiline error={error} style={{ minHeight: th.space[12] * 2, textAlignVertical: "top", paddingTop: th.space[3] }} />
      <Text variant="sm" tone="muted">
        {t("qualityPlan.fieldActionHint")}
      </Text>
      {a.fileId && !paper ? (
        <>
          <PaperButton fileId={a.fileId} label={t("qualityPlan.openProof")} of={a.title} />
          <SwitchRow label={t("qualityPlan.dropProof")} value={takeOff} onChange={setTakeOff} />
        </>
      ) : null}
      {paper ? <Row title={paper.name} right={<Button label={t("common.remove")} accessibilityLabel={t("teaching.removeFile", { name: paper.name })} variant="ghost" onPress={() => setPaper(null)} />} /> : null}
      <Button label={t("admissions.upload")} accessibilityLabel={`${t("admissions.upload")}: ${t("qualityPlan.fieldProof")}, ${a.title}`} variant="secondary" busy={picking} disabled={save.isPending} onPress={() => void pick()} />
      <Button label={t("qualityPlan.saveDone")} accessibilityLabel={`${t("qualityPlan.saveDone")}: ${a.title}`} busy={save.isPending} disabled={picking || text.trim().length < 2} onPress={() => save.mutate(text)} />
      {save.isSuccess ? <Notice text={t("qualityPlan.doneSaved")} /> : null}
    </>
  );
}

/** One of the college's own dates in the reader's name, with the press that marks it done or opens it again. */
function DateRow({ d }: { d: MyDates["items"][number] }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const qc = useQueryClient();
  const press = t(d.doneOn ? "collegeDates.reopen" : "collegeDates.markDone");
  const mark = useMutation({
    mutationFn: async () => myDatesSchema.parse(unwrap(await api().post(`/api/v1/my-dates/${encodeURIComponent(d.id)}/done`, { done: !d.doneOn }))),
    onSuccess: (now) => qc.setQueryData<MyDates>(DATES, now),
    onError: (e: Error) => {
      if (e instanceof ApiRefused && e.status === 404) void qc.invalidateQueries({ queryKey: DATES });
    },
  });
  return (
    <View style={{ gap: th.space[2] }}>
      <Row
        title={d.title}
        caption={[t("collegeDates.dueLine", { date: formatDateKey(d.dueOn, locale) }), d.body ? wordOf(t, `approvals.body.${d.body}`) : ""].filter(Boolean).join(" · ")}
        below={d.note ? <Text variant="sm">{d.note}</Text> : null}
        right={d.doneOn ? <Pill label={t("collegeDates.doneLine", { date: formatDateKey(d.doneOn, locale) })} tone="ok" /> : <LeftPill left={d.daysLeft} soon={7} />}
      />
      {mark.isError ? (
        <Text variant="sm" tone="danger" accessibilityLiveRegion="polite">
          {mark.error.message}
        </Text>
      ) : null}
      <Button label={press} accessibilityLabel={`${press}: ${d.title}`} variant="secondary" busy={mark.isPending} onPress={() => mark.mutate()} />
    </View>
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
