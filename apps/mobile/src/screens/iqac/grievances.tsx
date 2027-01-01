import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { grievanceDeskSchema, grievanceInquiryDays } from "@edulink/contracts";
import type { z } from "zod";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Field, Loading, Row, Screen, Stat, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { formatMonth } from "@/lib/dates";
import { useLocale, useT } from "@/lib/i18n";
import { usePrivateScreen } from "@/lib/private-screen";
import { useTheme } from "@/lib/theme";
import { Notice, formatDateKey } from "../staff/shared";
import { Pill } from "../family/shared";
import { AttachPaper, dayOfTyped, type Attached } from "../cases/shared";
import { complaintWords, kindOf } from "./complaint";
import { BenchLines, GrievanceSteps } from "./grievance-steps";
import { ModuleOffScreen, OfflineDecisionNote, useModuleOn } from "@/screens/shared/desk";

type Grievance = z.infer<typeof grievanceDeskSchema>["items"][number];
type Action = "ACKNOWLEDGE" | "RESOLVE" | "ESCALATE" | "ASK" | "COMMENTS" | "APPEAL_HEARING" | "APPEAL_ORDER" | "COMPLIED";
/** What each asks beside its words; the Ombudsperson's papers are typed by the office. */
const ASKS: Partial<Record<Action, { day: TranslationKey; note: TranslationKey; dayWanted: boolean }>> = {
  ASK: { day: "iqac.askBy", note: "iqac.askField", dayWanted: false },
  APPEAL_HEARING: { day: "iqac.hearingDay", note: "iqac.hearingNote", dayWanted: true },
  APPEAL_ORDER: { day: "iqac.orderGivenOn", note: "iqac.orderNote", dayWanted: true },
  COMPLIED: { day: "iqac.compliedDay", note: "iqac.compliedNote", dayWanted: true },
};

/**
 * The grievance line on the phone (the parity batch, 10 Oct 2026, R-4), the
 * web's /iqac/grievances: every student grievance with its time limit and the
 * month's summary, ragging and harassment counted apart. The IQAC reads and
 * counts; the office and the head act (the door and the web page both give
 * the act to ADMIN and PRINCIPAL alone, `canAct`): reply, ask, resolve,
 * send to the Ombudsperson and type what follows there, each with a note, through the web's door (POST
 * /iqac/grievances/{id}); the student is told. Ragging and harassment are
 * held by the office and the head, as the server sends them. Where the grievance
 * committee sits it decides (bench.tsx), and the office sends it the college's comments. A decision is
 * sent live and never queued.
 */
export function GrievancesDeskScreen() {
  // No screenshots while it is up (A3-S-12): students' grievances.
  usePrivateScreen();
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const on = useModuleOn("IQAC");
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const query = useQuery({ queryKey: ["iqac", "grievances"], enabled: on, queryFn: async () => grievanceDeskSchema.parse(unwrap(await api().get("/api/v1/iqac/grievances"))) });
  if (!on) return <ModuleOffScreen title={t("iqac.grievancesTitle")} module="IQAC" />;
  const d = query.data;
  const open = d?.items.filter((g) => g.status !== "RESOLVED") ?? [];
  const closed = d?.items.filter((g) => g.status === "RESOLVED") ?? [];
  return (
    <Screen title={t("iqac.grievancesTitle")} description={t("iqac.grievancesIntro")} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {d ? (
        <Card title={t("iqac.summaryTitle", { month: formatMonth(`${d.summary.month}-01`, locale) })}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
            <Stat label={t("iqac.summary.filed")} value={d.summary.filed} />
            <Stat label={t("iqac.summary.resolved")} value={d.summary.resolved} tone="ok" />
            <Stat label={t("iqac.summary.overdue")} value={d.summary.overdue} tone={d.summary.overdue > 0 ? "danger" : "fg"} />
            <Stat label={t("iqac.summary.escalated")} value={d.summary.escalated} />
            {d.summary.withdrawn ? <Stat label={t("iqac.summary.withdrawn")} value={d.summary.withdrawn} /> : null}
            <Stat label={t("iqac.summary.open")} value={d.summary.open} tone={d.summary.open > 0 ? "warn" : "fg"} />
          </View>
          {d.apart?.map((a) => (
            <View key={a.kind} style={{ gap: th.space[2] }}>
              <Text variant="sm" bold>
                {t(`iqac.grievanceKind.${a.kind}` as TranslationKey)}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
                <Stat label={t("iqac.summary.filed")} value={a.filed} />
                <Stat label={t("iqac.summary.resolved")} value={a.resolved} tone="ok" />
                <Stat label={t("iqac.summary.overdue")} value={a.overdue} tone={a.overdue > 0 ? "danger" : "fg"} />
                <Stat label={t("iqac.underAppeal")} value={a.escalated} />
                <Stat label={t("iqac.summary.open")} value={a.open} tone={a.open > 0 ? "warn" : "fg"} />
              </View>
            </View>
          ))}
          {d.apart ? (
            <Text variant="xs" tone="muted">
              {t("iqac.countedApart")}
            </Text>
          ) : null}
          {!d.canAct ? (
            <Text variant="xs" tone="muted">
              {t("deskParity.grievancesReadOnly")}
            </Text>
          ) : null}
        </Card>
      ) : null}
      {d && d.items.length === 0 ? <Empty icon="shield" title={t("iqac.noGrievancesDesk")} body={t("iqac.grievancesIntro")} action={<Button label={t("common.retry")} variant="secondary" onPress={() => void query.refetch()} />} /> : null}
      {open.length > 0 ? (
        <Card title={t("deskParity.grievancesOpen", { count: open.length })}>
          {open.map((g) => (
            <GrievanceCard key={g.id} item={g} canAct={Boolean(d?.canAct)} onDone={setNotice} />
          ))}
        </Card>
      ) : null}
      {closed.length > 0 ? (
        <Card title={t("deskParity.grievancesResolved", { count: closed.length })}>
          {closed.map((g) => (
            <GrievanceCard key={g.id} item={g} canAct={Boolean(d?.canAct)} onDone={setNotice} />
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

const TONE: Record<Grievance["status"], "warn" | "accent" | "ok" | "danger"> = { OPEN: "warn", ACKNOWLEDGED: "accent", RESOLVED: "ok", ESCALATED: "danger" };

function GrievanceCard({ item, canAct, onDone }: { item: Grievance; canAct: boolean; onDone: (n: { tone: "ok" | "danger"; text: string }) => void }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const qc = useQueryClient();
  const [action, setAction] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [paper, setPaper] = useState<Attached | null>(null);
  const [error, setError] = useState<string | null>(null);
  const asks = action ? ASKS[action] : undefined;
  const ofAppeal = asks?.dayWanted === true;
  const withPaper = ofAppeal || action === "COMMENTS";
  const on = dayOfTyped(day);
  const hourWrong = time.trim() !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time.trim());
  const start = (a: Action | null) => {
    setAction(a);
    setNote("");
    setDay("");
    setTime("");
    setPaper(null);
    setError(null);
  };
  const done = () => {
    start(null);
    onDone({ tone: "ok", text: t(item.hasAccount === false ? "voiceCase.actedNotTold" : "iqac.acted") });
    void qc.invalidateQueries({ queryKey: ["iqac"] });
  };
  const send = async (body: object) => unwrap(await api().post(`/api/v1/iqac/grievances/${item.id}`, body));
  const act = useMutation({
    mutationFn: () => send({ action, note: note.trim(), ...(asks ? { on: on || null } : {}), ...(ofAppeal ? { time: action === "APPEAL_HEARING" ? time.trim() || null : null } : {}), ...(withPaper ? { fileId: paper?.fileId ?? null } : {}), ...(item.version ? { version: item.version } : {}) }),
    onSuccess: done,
    onError: (e: Error) => setError(e.message),
  });
  const LABELS: Record<Action, TranslationKey> = { ACKNOWLEDGE: item.status === "OPEN" ? "iqac.acknowledgeButton" : "iqac.replyButton", RESOLVE: "iqac.resolveButton", ESCALATE: "iqac.escalateDeskButton", ASK: "iqac.askTitle", COMMENTS: "iqac.commentsTitle", APPEAL_HEARING: "iqac.hearingTitle", APPEAL_ORDER: "iqac.orderTitle", COMPLIED: "iqac.compliedTitle" };
  const label = (a: Action) => t(LABELS[a]);
  const words = complaintWords(t, item);
  // A complaint of ragging or harassment is worked in its case, not here: its reference and next day are all the desk needs (24 Dec 2026).
  const ownLaw = grievanceInquiryDays(item.kind) !== null;
  // Where the grievance committee works it, it decides; the college sends it its comments (24 Dec 2026).
  const sits = item.open === true && item.committeeSits === true;
  // A server from before the steps takes the first three alone.
  const known = item.steps !== undefined;
  const actions: Action[] = ownLaw || item.withdrawnOn
    ? []
    : item.status === "ESCALATED"
      ? !item.appeal || item.appeal.compliedOn
        ? []
        : item.appeal.orderOn
          ? ["COMPLIED"]
          : ["APPEAL_HEARING", "APPEAL_ORDER"]
      : item.status === "RESOLVED"
        ? known ? ["ESCALATE"] : []
        : [...(item.status === "OPEN" || known ? (["ACKNOWLEDGE"] as const) : []), ...(known && item.hasAccount !== false ? (["ASK"] as const) : []), ...(sits ? (["COMMENTS"] as const) : (["RESOLVE"] as const)), ...(sits && !item.overdue ? [] : (["ESCALATE"] as const))];
  return (
    <View style={{ gap: th.space[2], paddingVertical: th.space[2], borderTopWidth: 1, borderColor: th.border }}>
      <Row
        title={t(`iqac.grievanceKind.${kindOf(item)}` as TranslationKey)}
        caption={[item.by || t("iqac.grievanceNameWithheld"), words.due(formatDateKey(item.dueOn, locale)), item.overdue ? t("iqac.overdueBadge") : null, t(`iqac.committeeKind.${item.committee}` as TranslationKey)].filter(Boolean).join(" · ")}
        right={<Pill label={words.status} tone={item.withdrawnOn ? "muted" : item.appeal?.compliedOn ? "ok" : TONE[item.status]} />}
      />
      <Text variant="sm">{item.text || t("iqac.grievanceConfidential")}</Text>
      {ownLaw && item.status !== "ESCALATED" ? (
        <Text variant="sm" tone="muted">
          {t(item.kind === "RAGGING" ? "iqac.raggingDeskNote" : "iqac.harassmentDeskNote")}
        </Text>
      ) : null}
      {item.caseReference ? <Text variant="sm">{t("voiceCase.deskReference", { reference: item.caseReference })}</Text> : null}
      {item.nextOn ? <Text variant="sm">{t("voiceCase.deskNext", { date: formatDateKey(item.nextOn, locale) })}</Text> : null}
      {item.response && !item.steps ? (
        <Text variant="sm" tone="muted">
          {t("deskParity.grievanceResponse", { text: item.response })}
        </Text>
      ) : null}
      <GrievanceSteps
        g={item}
        takeBack={
          canAct
            ? {
                reason: true,
                send: async (stepId, why) => {
                  await send({ action: "TAKE_BACK", stepId, note: why });
                  done();
                },
              }
            : undefined
        }
      />
      {sits ? <Text variant="sm">{t(canAct ? "iqac.committeeSitsLine" : "iqac.committeeSitsRead")}</Text> : null}
      {item.open && item.aboutAsked === false && item.hasAccount !== false ? (
        <Text variant="sm" tone="muted">
          {t(canAct ? "iqac.aboutNotAskedLine" : "iqac.aboutNotAskedRead")}
        </Text>
      ) : null}
      <BenchLines g={item} />
      {error ? (
        <Text variant="sm" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {canAct && actions.length > 0 && action === null ? (
        <View style={{ gap: th.space[2] }}>
          {actions.map((a) => (
            <Button key={a} label={label(a)} accessibilityLabel={`${label(a)}: ${t(`iqac.grievanceKind.${kindOf(item)}` as TranslationKey)}`} variant={a === "RESOLVE" ? "primary" : "secondary"} onPress={() => start(a)} />
          ))}
        </View>
      ) : null}
      {action !== null ? (
        <>
          {action === "ASK" || action === "APPEAL_ORDER" || action === "COMMENTS" ? (
            <Text variant="sm" tone="muted">
              {t(action === "ASK" ? "iqac.askHint" : action === "COMMENTS" ? "iqac.commentsHint" : "iqac.orderHint")}
            </Text>
          ) : null}
          {asks ? <Field label={t(asks.day)} value={day} onChangeText={setDay} placeholder={t("field.datePlaceholder")} keyboardType="numbers-and-punctuation" autoCorrect={false} maxLength={10} error={day.trim().length >= 8 && on === null ? t("field.dateInvalid") : null} /> : null}
          {action === "APPEAL_HEARING" ? <Field label={t("iqac.hearingTime")} value={time} onChangeText={setTime} placeholder="10:30" keyboardType="numbers-and-punctuation" autoCorrect={false} maxLength={5} /> : null}
          {withPaper ? <AttachPaper label={t("iqac.stepPaperField")} value={paper} onChange={setPaper} disabled={act.isPending} ofCase={false} /> : null}
          <Field label={t(action === "COMMENTS" ? "iqac.commentsField" : (asks?.note ?? (action === "ACKNOWLEDGE" ? "iqac.replyField" : "iqac.actNoteField")))} value={note} onChangeText={setNote} maxLength={4000} multiline />
          <View style={{ gap: th.space[2] }}>
            <Button label={label(action)} disabled={note.trim().length < 2 || on === null || (ofAppeal && !on) || hourWrong || act.isPending} busy={act.isPending} onPress={() => act.mutate()} />
            <Button label={t("common.cancel")} variant="secondary" disabled={act.isPending} onPress={() => start(null)} />
          </View>
          <OfflineDecisionNote />
        </>
      ) : null}
    </View>
  );
}
