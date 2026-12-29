import { useState } from "react";
import { FlatList, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { examActionResultSchema, examHallSchema, type ExamHall } from "@edulink/contracts";
import { Button, Empty, Failed, Field, Loading, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { bytesApi, shareBytes } from "@/lib/download";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { usePrivateScreen } from "@/lib/private-screen";
import { useTheme } from "@/lib/theme";
import { OfflineDecisionNote } from "@/screens/shared/desk";
import { Confirm, formatInstant } from "../family/shared";
import { Chips, Notice } from "../staff/shared";

type Seat = ExamHall["seats"][number];
type Mark = "" | "P" | "A";
/** What was typed for a seat, and the seat's stamp as it was then (`seen`): once the seat is marked anew, by this phone or another, the typing gives way to what stands. */
type Edit = { mark: Mark; book: string; more: string; seen: string | null };
const standing = (s: Seat): Edit => ({ mark: s.present === null ? "" : s.present ? "P" : "A", book: s.answerBook ?? "", more: s.supplements.join(", "), seen: s.markedAt });

/**
 * One hall of an exam duty on the phone (24 December 2026), the web's /faculty/exams/halls/[id]: each seat present or
 * absent with its answer book's number, sent live to the same door, then the hall closed and its packing slip printed.
 * A number typed with nothing chosen says the student is present. Opening a closed hall again stays on the web, with
 * the exam controller. A FlatList, as a hall may seat hundreds.
 */
export function ExamHallScreen() {
  usePrivateScreen();
  const t = useT();
  const { locale } = useLocale();
  const th = useTheme();
  const qc = useQueryClient();
  const { examRoomId } = useLocalSearchParams<{ examRoomId?: string }>();
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const door = `/api/v1/exam-cell/rooms/${examRoomId}/attendance`;
  const query = useQuery({ queryKey: ["exam-cell", "hall", examRoomId], enabled: Boolean(examRoomId), queryFn: async () => examHallSchema.parse(unwrap(await api().get(door))) });
  const hall = query.data;
  const shown = (s: Seat): Edit => {
    const typed = edits[s.seatId];
    return typed && typed.seen === s.markedAt ? typed : standing(s);
  };
  const type = (s: Seat, change: Partial<Edit>) => setEdits((had) => ({ ...had, [s.seatId]: { ...shown(s), ...change } }));
  const save = useMutation({
    mutationFn: async (how: { act: "SAVE" | "CLOSE"; restPresent?: boolean }) => {
      const marks = (hall?.seats ?? []).flatMap((s) => {
        const [e, was] = [shown(s), standing(s)];
        const mark = e.mark === "" && e.book.trim() ? "P" : e.mark;
        if (mark === was.mark && e.book.trim() === was.book && e.more.trim() === was.more) return [];
        return [{ seatId: s.seatId, present: mark === "" ? null : mark === "P", answerBook: e.book.trim() || null, supplements: e.more.split(/[,\n]/).map((x) => x.trim()).filter(Boolean), seen: e.seen }];
      });
      return examActionResultSchema.parse(unwrap(await api().post(door, { ...how, marks })));
    },
    onSuccess: (r, how) => {
      setNotice({ tone: "ok", text: how.act === "CLOSE" ? t("examCell.hallClosedDone") : t("examCell.hallSaved", { count: r.count ?? 0 }) });
      void qc.invalidateQueries({ queryKey: ["exam-cell"] });
    },
    onError: (e: Error) => {
      setNotice({ tone: "danger", text: e.message });
      void query.refetch();
    },
    onSettled: () => setAsked(false),
  });
  const slip = async () => {
    setBusy(true);
    const fallback = t("common.somethingWrong");
    const got = await bytesApi.get(`/api/v1/exam-cell/rooms/${examRoomId}/sheet?slip=1`, fallback);
    const error = got.ok ? await shareBytes(got, "packing-slip.pdf", fallback, { keepNoCopy: true }) : got.error;
    setBusy(false);
    if (error) setNotice({ tone: "danger", text: error });
  };
  const wait = save.isPending;
  const word = { "": t("examCell.hallUnmarked"), P: t("examCell.hallPresent"), A: t("examCell.hallAbsent") };
  const note = !hall ? null : hall.state === "NOT_YET" ? t("examCell.hallNotYet") : hall.state === "LOCKED" ? t("examCell.hallLocked") : hall.state === "CLOSED" ? t(hall.canMark ? "examCell.hallClosedPhone" : "examCell.hallClosedAsk") : null;
  const header = (
    <View style={{ gap: th.space[3], paddingBottom: th.space[3] }}>
      {notice && !(hall?.canMark && hall.seats.length > 0) ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {hall && hall.seats.length === 0 ? <Empty icon="users" title={t("examCell.hallNobody")} body={t("examCell.hallNotBuilt")} action={<Button label={t("common.retry")} variant="secondary" onPress={() => void query.refetch()} />} /> : null}
      {hall && hall.seats.length > 0 ? (
        <>
          <Text bold accessibilityRole="header">{t("examCell.hallCounts", { present: hall.present, absent: hall.absent, unmarked: hall.unmarked })}</Text>
          {hall.noBook > 0 ? <Text variant="sm" tone="warn">{t("examCell.hallNoBook", { count: hall.noBook })}</Text> : null}
          {hall.closedAt ? <Text variant="sm">{t("examCell.hallClosedOn", { when: formatInstant(hall.closedAt, locale, undefined, hall.timeZone), name: hall.closedBy ?? "—" })}</Text> : null}
          {note ? <Text variant="sm" tone="muted">{note}</Text> : null}
          {hall.canMark ? <Text variant="sm" tone="muted">{t("examCell.hallIntro")}</Text> : null}
          {hall.closedAt ? <Button label={t("examCell.slipTitle")} variant="secondary" busy={busy} onPress={() => void slip()} /> : null}
        </>
      ) : null}
    </View>
  );
  const footer = hall?.canMark && hall.seats.length > 0 ? (
    <View style={{ gap: th.space[2], paddingTop: th.space[4], paddingBottom: th.space[8] }}>
      <Button label={t("examCell.hallSave")} busy={wait} onPress={() => save.mutate({ act: "SAVE" })} />
      {hall.unmarked > 0 ? <Button label={t("examCell.hallSaveRest")} variant="secondary" disabled={wait} onPress={() => save.mutate({ act: "SAVE", restPresent: true })} /> : null}
      {hall.state === "OPEN" && !asked ? <Button label={t("examCell.hallClose")} variant="secondary" disabled={wait} onPress={() => setAsked(true)} /> : null}
      {hall.state === "OPEN" && asked ? <Confirm question={t("examCell.hallCloseAsk")} confirmLabel={t("examCell.hallClose")} busy={wait} onConfirm={() => save.mutate({ act: "CLOSE" })} onCancel={() => setAsked(false)} /> : null}
      <OfflineDecisionNote />
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
    </View>
  ) : null;
  return (
    <Screen title={hall ? `${hall.courseCode} · ${hall.roomName}` : t("examCell.hallOpen")} description={hall ? [hall.courseName, formatInstant(hall.at, locale, undefined, hall.timeZone), hall.sessionName].join(" · ") : undefined} scroll={false} style={{ flex: 1, paddingHorizontal: th.space[4] }}>
      <FlatList
        data={hall?.seats ?? []}
        keyExtractor={(s) => s.seatId}
        extraData={edits}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        renderItem={({ item: s }) => {
          const e = shown(s);
          const who = { name: s.name, seat: s.seatNo };
          const title = [t("examCell.seatNo", { seat: s.seatNo }), s.name, s.ticket].filter(Boolean).join(" · ");
          return (
            <View style={{ gap: th.space[2], paddingVertical: th.space[3], borderTopWidth: 1, borderColor: th.border }}>
              {hall?.canMark ? (
                <>
                  <Chips label={title} value={e.mark} onChange={(mark) => type(s, mark === "P" ? { mark } : { mark, book: "", more: "" })} options={(["P", "A", ""] as const).map((v) => ({ value: v, label: word[v] }))} />
                  {e.mark === "A" ? null : (
                    <>
                      <Field label={t("examCell.pdfAnswerBook")} accessibilityLabel={t("examCell.answerBookOf", who)} value={e.book} onChangeText={(book) => type(s, { book })} autoCapitalize="characters" autoCorrect={false} maxLength={30} />
                      {e.book.trim() || e.more ? <Field label={t("examCell.supplements")} accessibilityLabel={t("examCell.supplementsOf", who)} value={e.more} onChangeText={(more) => type(s, { more })} autoCapitalize="characters" autoCorrect={false} maxLength={650} /> : null}
                    </>
                  )}
                </>
              ) : (
                <>
                  <Text bold>{title}</Text>
                  <Text variant="sm" tone="muted">{[word[e.mark], e.book, e.more].filter(Boolean).join(" · ")}</Text>
                </>
              )}
              {s.sameBook ? <Text variant="sm" tone="warn">{t("examCell.sameBook", { course: s.sameBook.courseCode, room: s.sameBook.roomName, seat: s.sameBook.seatNo })}</Text> : null}
            </View>
          );
        }}
      />
    </Screen>
  );
}
