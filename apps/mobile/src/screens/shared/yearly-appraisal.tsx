import { useState } from "react";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { APPRAISAL_ACTIVITIES, APPRAISAL_FIGURES, APPRAISAL_WORDS_MOST, appraisalMineListSchema, type AppraisalForm, type AppraisalSheetView } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Field, Loading, Row, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n";
import { usePrivateScreen } from "@/lib/private-screen";
import { ApiRefused, unwrap } from "@/lib/query";
import { useTheme } from "@/lib/theme";
import { formatDateKey, Notice } from "../staff/shared";

const KEY = ["yearly-appraisal"] as const;
type T = ReturnType<typeof useT>;
const word = (t: T, group: "form" | "grade" | "activity" | "figure" | "part", code: string) => t(`appraisalRound.${group}.${code}` as TranslationKey);
const share = (got: number, of: number) => String(Math.round((got * 1000) / of) / 10);
const codesOf = (v: AppraisalSheetView): readonly string[] => APPRAISAL_ACTIVITIES[v.form as AppraisalForm] ?? [];
const linesOf = (v: AppraisalSheetView, code: string) => v.activities.filter((a) => a.code === code).map((a) => a.text);

/** One's own yearly appraisal at a college (26 Dec 2026), the web's /account/appraisal: the records' figures, one's part, and what came of it. */
export function YearlyAppraisalScreen() {
  usePrivateScreen();
  const t = useT();
  const router = useRouter();
  const query = useQuery({ queryKey: KEY, queryFn: async () => appraisalMineListSchema.parse(unwrap(await api().get("/api/v1/appraisal-rounds/mine"))) });
  const sheets = query.data?.sheets;
  return (
    <Screen title={t("appraisalRound.mineTitle")} description={t("appraisalRound.mineIntro")} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed error={query.error} onRetry={() => void query.refetch()} /> : null}
      {sheets?.length === 0 ? <Empty icon="clipboard" title={t("appraisalRound.mineNoneTitle")} body={t("appraisalRound.mineNoneBody")} action={<Button label={t("nav.overview")} variant="secondary" onPress={() => router.push("/(app)" as never)} />} /> : null}
      {sheets?.map((v) => <Sheet key={v.id} v={v} />)}
    </Screen>
  );
}

function Sheet({ v }: { v: AppraisalSheetView }) {
  const t = useT();
  const { locale } = useLocale();
  const day = (key: string) => formatDateKey(key, locale);
  const may = (step: AppraisalSheetView["can"][number]) => v.can.includes(step);
  const there = v.score.parts.find((p) => p.code === "ATTENDANCE");
  const librarian = v.form === "LIBRARIAN";
  return (
    <>
      <Card title={t("appraisalRound.yearTitle", { year: v.yearLabel })}>
        <Text variant="sm" tone="muted">{word(t, "form", v.form)}</Text>
        {v.roundClosed && v.stage !== "DONE" ? null : <Text>{t(`appraisalRound.nowWith.${v.stage === "SELF" ? "YOU" : v.stage}`)}</Text>}
        <Text>{t("appraisalRound.daysOpen", { from: day(v.opensOn), to: day(v.closesOn) })}</Text>
        {v.roundClosed ? <Text tone="muted">{t("appraisalRound.closedNote")}</Text> : null}
        {v.returnedReason ? <Notice text={t("appraisalRound.returnedLine", { reason: v.returnedReason })} tone="danger" /> : null}
        {v.partsHidden ? <Text tone="muted">{t("appraisalRound.partsHidden")}</Text> : null}
      </Card>
      {v.live || v.sentAt !== null ? (
        <Card title={t("appraisalRound.recordsTitle")}>
          <Text variant="sm" tone="muted">{t(v.live ? "appraisalRound.recordsLive" : "appraisalRound.recordsTaken", { date: day(v.countedTo) })}</Text>
          {librarian ? <Text>{there ? t("appraisalRound.daysLine", { got: there.got, of: there.of, percent: share(there.got, there.of) }) : t("appraisalRound.noDays")}</Text> : null}
          {v.teaching.map((c, i) => <Row key={i} title={c.name} below={<Text>{t("appraisalRound.classesLine", { got: c.held, of: c.due, percent: share(c.held, c.due) })}</Text>} />)}
          {!librarian && v.teaching.length === 0 ? <Text>{t("appraisalRound.noClasses")}</Text> : null}
          <Text variant="sm" tone="muted">{t(librarian ? "appraisalRound.daysHow" : v.form === "UGC_TEACHER" ? "appraisalRound.classesHowLeave" : "appraisalRound.classesHow")}</Text>
          <Text>{t("appraisalRound.leaveLine", { days: v.leaveHalfDays / 2 })}</Text>
          {librarian ? null : (
            <>
              <Row title={t("appraisalRound.papersTitle")} below={<Text>{v.papers.length ? v.papers.map((p) => `${p.title} (${p.year})`).join("\n") : t("appraisalRound.noPapers")}</Text>} />
              <Text>{v.feedback ? t("appraisalRound.feedbackLine", { average: (v.feedback.averageHundredths / 100).toFixed(2), count: v.feedback.answers }) : t("appraisalRound.feedbackFew")}</Text>
            </>
          )}
        </Card>
      ) : null}
      {may("SAVE") ? <OwnForm key={v.version} v={v} /> : <OwnWords v={v} />}
      {[{ part: v.head, title: t("appraisalRound.headTitle") }, { part: v.reviewer, title: t("appraisalRound.principalTitle") }].map(({ part, title }) =>
        part ? (
          <Card key={title} title={title}>
            {part.name ? <Text variant="sm" tone="muted">{part.name}</Text> : null}
            <Text>{part.words || t("appraisalRound.notSaid")}</Text>
          </Card>
        ) : null,
      )}
      {v.score.parts.length ? (
        <Card title={t("appraisalRound.resultTitle")}>
          <Text variant="sm" tone="muted">{t("appraisalRound.resultBody")}</Text>
          {v.score.parts.map((p) => (
            <Row key={p.code} title={word(t, "part", p.code)} below={<Text>{v.form === "AICTE_TEACHER" ? t("appraisalRound.pointsLine", { got: p.got, of: p.of }) : [p.code === "ACTIVITIES" ? String(p.got) : null, p.grade ? word(t, "grade", p.grade) : null].filter(Boolean).join(" · ")}</Text>} />
          ))}
          <Text>{v.score.total !== null ? t("appraisalRound.totalLine", { total: v.score.total, of: v.score.outOf ?? 0 }) : v.score.grade ? t("appraisalRound.gradeLine", { grade: word(t, "grade", v.score.grade) }) : t(librarian ? "appraisalRound.noGradeDays" : "appraisalRound.noGradeClasses")}</Text>
          {v.score.outOf !== null && v.score.outOf < 100 ? <Text variant="sm" tone="muted">{t("appraisalRound.partsMissing")}</Text> : null}
          {v.stage === "DONE" ? null : <Text variant="sm" tone="muted">{t("appraisalRound.resultOwn")}</Text>}
        </Card>
      ) : null}
    </>
  );
}

/** The step's answer is the whole list again; a sheet that is no longer there is read afresh. One that has changed is not, as what is typed would go. */
function useStep(v: AppraisalSheetView) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Record<string, unknown>) => appraisalMineListSchema.parse(unwrap(await api().post("/api/v1/appraisal-rounds/mine", { sheetId: v.id, version: v.version, ...body }))),
    onSuccess: (now) => qc.setQueryData(KEY, now),
    onError: (e: Error) => {
      if (e instanceof ApiRefused && e.status === 404) void qc.invalidateQueries({ queryKey: KEY });
    },
  });
}

function OwnForm({ v }: { v: AppraisalSheetView }) {
  const t = useT();
  const th = useTheme();
  const step = useStep(v);
  const [typed, setTyped] = useState<Record<string, string>>(() => ({ ...Object.fromEntries(codesOf(v).map((c) => [c, linesOf(v, c).join("\n")])), ...Object.fromEntries(APPRAISAL_FIGURES.map((f) => [f, v.figures?.[f] == null ? "" : String(v.figures[f])])), words: v.words }));
  const [asking, setAsking] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const set = (code: string) => (text: string) => {
    setTyped((all) => ({ ...all, [code]: text }));
    setAsking(false);
    setWrong(null);
  };
  const box = { minHeight: th.space[12] * 2, textAlignVertical: "top" as const, paddingTop: th.space[3] };
  const go = (name: "SAVE" | "SEND") => {
    const figures: Record<string, number | null> = {};
    for (const f of v.figures ? APPRAISAL_FIGURES : []) {
      const raw = (typed[f] ?? "").replace(/[%\s]/g, "");
      if (raw && (!/^\d{1,3}(\.\d{1,2})?$/.test(raw) || Number(raw) > 100)) return setWrong(f);
      figures[f] = raw ? Number(raw) : null;
    }
    const activities = codesOf(v).flatMap((code) => (typed[code] ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((text) => ({ code, text })));
    const long = activities.find((a) => a.text.length > 300);
    if (long) return setWrong(long.code);
    step.mutate({ step: name, activities, ...(v.figures ? { figures } : {}), words: (typed.words ?? "").trim() });
  };
  return (
    <Card title={t("appraisalRound.ownTitle")}>
      <Text variant="sm" tone="muted">{t(v.form === "AICTE_TEACHER" ? "appraisalRound.ownBodySemester" : "appraisalRound.ownBody")}</Text>
      {codesOf(v).map((code) => <Field key={code} label={word(t, "activity", code)} value={typed[code] ?? ""} onChangeText={set(code)} multiline style={box} error={wrong === code ? t("appraisalRound.refuseLongLine", { most: 300 }) : null} />)}
      {v.figures ? APPRAISAL_FIGURES.map((f) => <Field key={f} label={word(t, "figure", f)} value={typed[f] ?? ""} onChangeText={set(f)} keyboardType="decimal-pad" maxLength={7} error={wrong === f ? t("appraisalRound.refusePercent") : null} />) : null}
      <Field label={t("appraisalRound.fieldWords")} hint={t("appraisalRound.fieldWordsHint")} value={typed.words ?? ""} onChangeText={set("words")} multiline maxLength={APPRAISAL_WORDS_MOST} style={box} />
      {step.isError ? <Notice text={step.error.message} tone="danger" /> : null}
      <Button label={t("appraisalRound.saveButton")} variant="secondary" busy={step.isPending} onPress={() => go("SAVE")} />
      {asking ? <Text>{t("appraisalRound.sendConfirm")}</Text> : null}
      <Button label={t("appraisalRound.sendButton")} busy={step.isPending} onPress={() => (asking ? go("SEND") : setAsking(true))} />
    </Card>
  );
}

function OwnWords({ v }: { v: AppraisalSheetView }) {
  const t = useT();
  const step = useStep(v);
  const named = codesOf(v).filter((code) => linesOf(v, code).length > 0);
  return (
    <Card title={t("appraisalRound.ownTitle")}>
      {named.map((code) => <Row key={code} title={word(t, "activity", code)} below={<Text>{linesOf(v, code).join("\n")}</Text>} />)}
      {named.length ? null : <Text tone="muted">{t("appraisalRound.noActivities")}</Text>}
      {v.figures ? APPRAISAL_FIGURES.map((f) => <Row key={f} title={word(t, "figure", f)} below={<Text>{v.figures![f] === null ? t("appraisalRound.notSaid") : `${v.figures![f]}%`}</Text>} />) : null}
      {v.words ? <Text>{v.words}</Text> : null}
      {step.isError ? <Notice text={step.error.message} tone="danger" /> : null}
      {v.can.includes("TAKE_BACK_OWN") ? (
        <>
          <Text variant="sm" tone="muted">{t("appraisalRound.fetchBody")}</Text>
          <Button label={t("appraisalRound.fetchButton")} variant="secondary" busy={step.isPending} onPress={() => step.mutate({ step: "TAKE_BACK" })} />
        </>
      ) : null}
    </Card>
  );
}
