import { useEffect, useRef, useState } from "react";
import { FlatList, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { exactKindOf, lectureMarkResultSchema, lectureSheetSchema, lectureTaughtSchema, lectureTopicResultSchema, TAUGHT_AS_KINDS, TOPIC_MAX, type ClassKind, type LectureMark, type LectureTaught } from "@edulink/contracts";
import { Button, Card, Empty, Failed, Field, Loading, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { newClientId, onQueueEvent } from "@/lib/outbox";
import { Chips, Notice, formatDateKey } from "../staff/shared";
import { OutboxBadge, postOrQueue, useOutboxRunner } from "../teacher/support";
import { useSessionIfAny } from "@/lib/session";
import { REASON_KEY } from "../family/absence-notes";
import { MARK_KEY, clock, lectureKindLabel } from "./words";

/**
 * Marking one lecture on the phone (the college's academics, 4 Oct 2026):
 * every student registered on the offering, present unless marked otherwise.
 * The batch carries a client id minted on the device and goes through the
 * outbox when there is no signal, so a lecture marked in a basement lab is
 * kept and sent once — the server writes a clientId it has seen once only.
 * So the id belongs to one body, not to the screen (TA-011, 13 Nov 2026): a
 * save of changed marks mints its own, and only the same marks saved again
 * reuse the last one; with one id per screen the correction saved second was
 * answered as a replay and written nowhere. A batch kept offline that the
 * server refuses when the outbox sends it (a registration dropped, the sheet
 * frozen, the lecture no longer the teacher's) is said so here, and the sheet
 * is read again (TA-152): it was not written. The roster is a FlatList, so a
 * division of 120 mounts the rows on screen and not 120 rows with three
 * choices each at once (TA-456); the screen does not scroll around it. The
 * topic goes with the marks, by the same outbox (29 Dec 2026); recording that
 * the class was not held, and putting it back, are asked of the server at once.
 */
export function LectureScreen({ lectureId }: { lectureId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const th = useTheme();
  const qc = useQueryClient();
  const [marks, setMarks] = useState<Record<string, LectureMark>>({});
  // What was typed over the topic the sheet came with; null while nothing was.
  const [topic, setTopic] = useState<string | null>(null);
  const [taughtAs, setTaughtAs] = useState<ClassKind | null>(null);
  const [reason, setReason] = useState("");
  const lastSave = useRef<{ body: string; clientId: string } | null>(null);
  const session = useSessionIfAny();
  const streams = session?.status === "signed-in" ? (session.me.streams ?? []) : [];
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  useOutboxRunner();
  const sheet = useQuery({ queryKey: ["academics", "lecture", lectureId], queryFn: async () => lectureSheetSchema.parse(unwrap(await api().get(`/api/v1/academics/lectures/${lectureId}`))) });
  const refetchSheet = sheet.refetch;
  useEffect(
    () =>
      onQueueEvent((e) => {
        // Sent from the outbox, but an exam form had arrived meanwhile: that student's mark was not written.
        if (e.type === "sent" && !e.superseded && e.item.tag === `lecture:${lectureId}` && leftOut(e.data)) {
          setNotice({ tone: "ok", text: keptText(e.data, sentTopic(e.item.body), t) ?? t("academics.lectureMarkedClosed") });
          void refetchSheet();
          return;
        }
        if (e.type !== "rejected" || e.item.tag !== `lecture:${lectureId}`) return;
        setNotice({ tone: "danger", text: t("academics.lectureReplayRefused") });
        void refetchSheet();
      }),
    [lectureId, refetchSheet, t],
  );
  const kind: ClassKind = sheet.data ? exactKindOf(sheet.data.lecture) : "LECTURE";
  const stood = sheet.data?.lecture.topic ?? null;
  const theory = (TAUGHT_AS_KINDS as readonly string[]).includes(kind);
  const taught: LectureTaught = { topic: (topic ?? stood ?? "").trim() || null, classKind: taughtAs ?? kind, was: { topic: stood, classKind: kind } };
  // Sent only by a server that knows the topic, and only where it was changed.
  const changed = sheet.data?.canWriteTopic === true && (taught.topic !== stood || taught.classKind !== kind);
  const reread = () => {
    setTopic(null);
    setTaughtAs(null);
    void qc.invalidateQueries({ queryKey: ["academics"] });
  };
  const change = useMutation({
    mutationFn: async (what: "cancel" | "restore" | "topic") => {
      if (what === "cancel") return unwrap(await api().post(`/api/v1/academics/lectures/${lectureId}/cancel`, { reason: reason.trim() }));
      if (what === "restore") return unwrap(await api().post(`/api/v1/academics/lectures/${lectureId}/restore`, {}));
      return unwrap(await api().post(`/api/v1/academics/lectures/${lectureId}/topic`, taught));
    },
    onSuccess: (data, what) => {
      if (what === "cancel") setReason("");
      setNotice({ tone: "ok", text: what === "cancel" ? t("academics.classNotHeldSaved") : what === "restore" ? t("academics.classBackSaved") : (keptText(data, taught.topic, t) ?? t("academics.topicSaved")) });
      reread();
    },
    onError: (e) => setNotice({ tone: "danger", text: e.message }),
  });
  const save = useMutation({
    mutationFn: async () => {
      const s = sheet.data!;
      const entries = s.entries.filter((e) => !e.closed).map((e) => ({ studentMembershipId: e.studentMembershipId, status: marks[e.studentMembershipId] ?? e.status ?? "PRESENT" }));
      const said = changed ? { taught } : {};
      const key = `${lectureId}:${JSON.stringify([entries, said])}`;
      const last = lastSave.current;
      const clientId = last !== null && last.body === key ? last.clientId : newClientId();
      lastSave.current = { body: key, clientId };
      return postOrQueue({ url: `/api/v1/academics/lectures/${lectureId}/attendance`, tag: `lecture:${lectureId}`, body: { clientId, entries, ...said } });
    },
    onSuccess: (outcome) => {
      if (outcome.kind === "refused") setNotice({ tone: "danger", text: outcome.message });
      else if (outcome.kind === "queued") setNotice({ tone: "ok", text: t("common.queuedOffline") });
      else {
        setNotice({ tone: "ok", text: keptText(outcome.data, taught.topic, t) ?? t(leftOut(outcome.data) ? "academics.lectureMarkedClosed" : "academics.lectureMarked") });
        reread();
      }
    },
  });
  const s = sheet.data;
  const roster = s && s.entries.length && !s.cancelled ? s.entries : [];
  const header = (
    <View style={{ gap: th.space[3], paddingBottom: roster.length ? th.space[3] : 0 }}>
      <OutboxBadge tag={`lecture:${lectureId}`} />
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {sheet.isPending ? <Loading /> : null}
      {sheet.isError ? <Failed message={sheet.error.message} onRetry={() => void sheet.refetch()} /> : null}
      {s?.cancelled ? (
        <Card title={t("academics.classNotHeldTitle")}>
          <Text>{t(s.lecture.marked ? "academics.classNotHeldMarkedBody" : "academics.classNotHeldBody")}</Text>
          {s.lecture.cancelReason ? <Text tone="muted">{t("academics.notHeldReasonLine", { reason: s.lecture.cancelReason })}</Text> : null}
          {s.canCancel ? <Button label={t("academics.putClassBack")} variant="secondary" busy={change.isPending} onPress={() => change.mutate("restore")} /> : null}
        </Card>
      ) : null}
      {s && !s.cancelled && s.entries.length === 0 ? <Empty icon="users" title={t("academics.noRegistered")} body={t("academics.noRegisteredBody")} action={<Button label={t("common.retry")} variant="secondary" onPress={() => void sheet.refetch()} />} /> : null}
      {s && roster.length ? (
        <>
          <Text variant="lg" bold accessibilityRole="header">
            {t(s.entries.length === 1 ? "academics.registerTitleOne" : "academics.registerTitle", { n: s.entries.length })}
          </Text>
          <Text variant="sm" tone="muted">{t("academics.registerBody", { threshold: s.threshold })}</Text>
        </>
      ) : null}
    </View>
  );
  const footer = s && !s.cancelled ? (
    <View style={{ gap: th.space[3], paddingTop: th.space[3], paddingBottom: th.space[8] }}>
      {s.canWriteTopic ? <Field label={t("academics.fieldTopic")} hint={t("academics.fieldTopicHint")} value={topic ?? stood ?? ""} onChangeText={setTopic} maxLength={TOPIC_MAX} /> : null}
      {s.canWriteTopic && theory ? <Chips label={t("academics.singleKind")} value={taughtAs ?? kind} onChange={(v) => setTaughtAs(v)} options={TAUGHT_AS_KINDS.map((v) => ({ value: v as ClassKind, label: lectureKindLabel(v, t, streams) }))} /> : null}
      {s.canMark ? <Button label={t(s.lecture.marked ? "academics.saveChanges" : "academics.saveMarks")} busy={save.isPending} onPress={() => save.mutate()} /> : <Text tone="muted">{t(s.frozen ? "academics.frozenLecture" : "academics.cannotMark")}</Text>}
      {s.canWriteTopic && !s.canMark && changed ? <Button label={t("academics.saveTopic")} variant="secondary" busy={change.isPending} onPress={() => change.mutate("topic")} /> : null}
      {s.canCancel ? (
        <Card title={t("academics.cancelClassTitle")}>
          <Text variant="sm" tone="muted">{t("academics.cancelClassBody")}</Text>
          <Field label={t("academics.fieldNotHeldReason")} hint={t("academics.fieldNotHeldReasonHint")} value={reason} onChangeText={setReason} maxLength={200} />
          <Button label={t("academics.cancelClass")} variant="secondary" disabled={reason.trim().length < 3} busy={change.isPending} onPress={() => change.mutate("cancel")} />
        </Card>
      ) : null}
    </View>
  ) : null;
  return (
    <Screen
      title={s ? `${s.lecture.courseCode} · ${s.lecture.courseName}` : t("academics.markLecture")}
      description={s ? [formatDateKey(s.lecture.dateKey, locale), clock(s.lecture.startMinute, s.lecture.endMinute), lectureKindLabel(exactKindOf(s.lecture), t, streams), s.lecture.divisionName, s.lecture.labBatchName ? t("streamRecords.batchN", { name: s.lecture.labBatchName }) : null].filter(Boolean).join(" · ") : undefined}
      scroll={false}
      style={{ flex: 1, paddingHorizontal: th.space[4] }}
    >
      <FlatList
        data={roster}
        keyExtractor={(e) => e.studentMembershipId}
        extraData={marks}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={15}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ItemSeparatorComponent={RowGap}
        renderItem={({ item: e }) => {
          const note = e.absenceNote ? (
            <Text variant="xs" bold tone="warn" testID="absence-note-line">
              {t(e.absenceNote.byFamily ? "familyCare.registerLine" : "familyCare.registerLineStudent", { reason: t(REASON_KEY[e.absenceNote.reason]) })}
              {e.absenceNote.text ? ` · “${e.absenceNote.text}”` : ""}
            </Text>
          ) : null;
          return e.closed ? (
            <View style={{ gap: th.space[1] }}>
              <Text variant="xs" tone="subtle" bold>{`${e.rollNumber ?? "—"} · ${e.name}${e.percent !== null ? ` · ${e.percent}%` : ""}`}</Text>
              {note}
              <Text variant="sm" tone="muted">{`${t(e.status ? MARK_KEY[e.status] : "academics.markNone")} · ${e.closed.sentOn ? t("academics.closedByForm", { date: formatDateKey(e.closed.sentOn) }) : t("academics.closedByFormNoDay")}`}</Text>
            </View>
          ) : (
          <Chips
            note={note}
            label={`${e.rollNumber ?? "—"} · ${e.name}${e.percent !== null ? ` · ${e.percent}%` : ""}`}
            value={marks[e.studentMembershipId] ?? e.status ?? "PRESENT"}
            disabled={!s?.canMark}
            onChange={(next) => setMarks((m) => ({ ...m, [e.studentMembershipId]: next }))}
            options={(["PRESENT", "ABSENT", "LATE"] as const).map((v) => ({ value: v, label: t(MARK_KEY[v]) }))}
          />
          );
        }}
      />
    </Screen>
  );
}

/** Whether the server left something out: a mark, that student's exam form being in already, or the topic, somebody else having written another. */
function leftOut(data: unknown): boolean {
  const r = lectureMarkResultSchema.safeParse(data);
  return r.success && (Boolean(r.data.closedKept) || r.data.topicKept !== undefined);
}

/** The topic somebody else wrote meanwhile, which stands, beside the one that was typed; null where it was saved. */
function keptText(data: unknown, typed: string | null, t: ReturnType<typeof useT>): string | null {
  const r = lectureTopicResultSchema.pick({ topicKept: true }).safeParse(data);
  if (!r.success || r.data.topicKept === undefined) return null;
  return r.data.topicKept ? t("academics.topicKept", { standing: r.data.topicKept, typed: typed ?? "—" }) : t("academics.topicKeptEmpty", { typed: typed ?? "—" });
}

/** The topic a batch from the outbox carried. */
function sentTopic(body: string): string | null {
  try {
    const r = lectureTaughtSchema.safeParse((JSON.parse(body) as { taught?: unknown }).taught);
    return r.success ? r.data.topic : null;
  } catch {
    return null;
  }
}

/** The space between two students' rows of the roster. */
function RowGap() {
  const th = useTheme();
  return <View style={{ height: th.space[3] }} />;
}
