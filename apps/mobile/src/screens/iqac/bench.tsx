import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { grievanceBenchSchema, type GrievanceBench } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Field, Loading, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { usePrivateScreen } from "@/lib/private-screen";
import { ApiRefused, unwrap } from "@/lib/query";
import { useTheme } from "@/lib/theme";
import { ModuleOffScreen, useModuleOn } from "@/screens/shared/desk";
import { AttachPaper, dayOfTyped, Folded, refusalWords, Send, todayHere, Told, useSay, writeCase, type Attached } from "../cases/shared";
import { Pill } from "../family/shared";
import { MultiChips } from "../staff/shared";
import { complaintWords, kindOf } from "./complaint";
import { BenchLines, GrievanceSteps } from "./grievance-steps";

/**
 * The students' complaints as the grievance committee works them (24 Dec 2026), the web's /iqac/grievances/committee: a
 * member who sits with a confirmed seat reads each that is not about them, asks the student, fixes a hearing, enters who
 * heard it, and makes the report that decides it. Sent live and never queued.
 */
type Item = GrievanceBench["items"][number];
type Action = "ASK" | "HEARING_NOTICE" | "HEARING" | "REPORT" | "COPY_SENT";
type Form = { action: Action; title: TranslationKey; hint?: TranslationKey; day?: { label: TranslationKey; wanted: boolean }; time?: true; sat?: true; note: TranslationKey; paper?: TranslationKey; button: TranslationKey };
const HEARING_DAY = { label: "iqac.hearingDay", wanted: true } as const;
const FORMS: Record<Action, Form> = {
  ASK: { action: "ASK", title: "iqac.askTitle", hint: "iqac.askHint", day: { label: "iqac.askBy", wanted: false }, note: "iqac.askField", button: "iqac.askButton" },
  HEARING_NOTICE: { action: "HEARING_NOTICE", title: "iqac.noticeTitle", hint: "iqac.noticeHint", day: HEARING_DAY, time: true, note: "iqac.noticePlace", paper: "iqac.stepPaperField", button: "iqac.noticeButton" },
  HEARING: { action: "HEARING", title: "iqac.heldTitle", day: HEARING_DAY, sat: true, note: "iqac.heldNote", paper: "iqac.stepPaperField", button: "iqac.heldTitle" },
  REPORT: { action: "REPORT", title: "iqac.reportTitle", hint: "iqac.reportHint", sat: true, note: "iqac.reportField", paper: "iqac.reportPaper", button: "iqac.reportButton" },
  COPY_SENT: { action: "COPY_SENT", title: "iqac.copyTitle", hint: "iqac.copyHint", day: { label: "iqac.copyDay", wanted: true }, note: "iqac.copyNote", button: "iqac.copyTitle" },
};
const KEY = ["iqac", "bench"] as const;

export function GrievanceBenchScreen() {
  // No screenshots while it is up, as at the desk's own screen.
  usePrivateScreen();
  const t = useT();
  const router = useRouter();
  const on = useModuleOn("IQAC");
  const query = useQuery({ queryKey: KEY, enabled: on, queryFn: async () => grievanceBenchSchema.parse(unwrap(await api().get("/api/v1/iqac/grievances/committee"))) });
  if (!on) return <ModuleOffScreen title={t("iqac.benchTitle")} module="IQAC" />;
  // The seat ended since the menu was drawn: what was read is not shown any more.
  const noSeat = query.error instanceof ApiRefused && query.error.status === 404;
  const d = noSeat ? undefined : query.data;
  const away = <Button label={t("nav.more")} variant="secondary" onPress={() => router.push("/(app)/more" as never)} />;
  return (
    <Screen title={t("iqac.benchTitle")} description={t("iqac.benchIntro")} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {query.isPending ? <Loading /> : null}
      {noSeat ? <Empty icon="chat" title={t("iqac.benchNoSeat")} body={t("iqac.benchNoSeatBody")} action={away} /> : query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {d?.items.length === 0 ? <Empty icon="chat" title={t("iqac.benchEmpty")} body={t("iqac.benchEmptyBody")} action={away} /> : null}
      {d?.items.map((g) => (
        <Complaint key={g.id} g={g} needed={d.needed} />
      ))}
      {d && d.older > 0 ? (
        <Text variant="sm" tone="muted">
          {t("iqac.benchOlder", { n: d.older })}
        </Text>
      ) : null}
    </Screen>
  );
}

function Complaint({ g, needed }: { g: Item; needed: number }) {
  const s = useSay();
  const { t } = s;
  const qc = useQueryClient();
  const words = complaintWords(t, g);
  const [saved, setSaved] = useState(false);
  const send = async (body: object) => {
    const next = grievanceBenchSchema.parse(await writeCase(t, `/api/v1/iqac/grievances/${g.id}/committee`, body));
    qc.setQueryData(KEY, next);
    setSaved(true);
  };
  const heard = (g.steps ?? []).some((x) => x.code === "HEARING" && !x.struck);
  const actions: Action[] = g.copyOwed ? ["COPY_SENT"] : g.open ? [...(g.hasAccount === false ? [] : (["ASK"] as const)), "HEARING_NOTICE", "HEARING", ...(g.committeeSits === false ? [] : (["REPORT"] as const))] : [];
  return (
    <Card title={t(`iqac.grievanceKind.${kindOf(g)}`)} action={<Pill label={words.status} tone={g.withdrawnOn ? "muted" : g.status === "RESOLVED" ? "ok" : g.overdue ? "danger" : "warn"} />}>
      <Text variant="sm" tone="muted">
        {[g.by, words.due(s.day(g.dueOn)), g.overdue ? t("iqac.overdueBadge") : null].filter(Boolean).join(" · ")}
      </Text>
      <Text variant="sm">{g.text}</Text>
      {saved ? <Told tone="ok">{t("iqac.benchSaved")}</Told> : null}
      <GrievanceSteps g={g} takeBack={{ reason: true, send: (stepId, note) => send({ action: "TAKE_BACK", stepId, note }) }} />
      <BenchLines g={g} />
      {g.open && g.committeeSits === false ? <Told tone="warn">{t("iqac.benchTooFew")}</Told> : null}
      {actions.map((a) => (
        <Folded key={a} title={t(FORMS[a].title)} intro={FORMS[a].hint ? t(FORMS[a].hint) : undefined}>
          {(close) => (
            <Write
              f={FORMS[a]}
              g={g}
              needed={needed}
              heard={heard}
              send={async (body) => {
                await send(body);
                close();
              }}
            />
          )}
        </Folded>
      ))}
    </Card>
  );
}

function Write({ f, g, needed, heard, send }: { f: Form; g: Item; needed: number; heard: boolean; send: (body: object) => Promise<void> }) {
  const s = useSay();
  const { t } = s;
  const th = useTheme();
  const [note, setNote] = useState("");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [sat, setSat] = useState<string[]>([]);
  const [paper, setPaper] = useState<Attached | null>(null);
  const on = dayOfTyped(day);
  const timeWrong = f.time === true && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time.trim());
  // A hearing held and a copy sent are of a day that has come; a notice and a question of one that has not gone.
  const past = f.action === "HEARING" || f.action === "COPY_SENT";
  const dayWrong = on === null || (on !== "" && (past ? on > todayHere() : on < todayHere()));
  const write = useMutation({
    mutationFn: () => send({ action: f.action, note: note.trim(), ...(f.day ? { on: on || null } : {}), ...(f.time ? { time: time.trim() } : {}), ...(f.sat ? { memberIds: sat } : {}), ...(f.paper ? { fileId: paper?.fileId ?? null } : {}), ...(g.version ? { version: g.version } : {}) }),
  });
  const ready = note.trim().length >= 2 && !dayWrong && (!f.day?.wanted || on !== "") && !timeWrong && (!f.sat || sat.length > 0);
  return (
    <View style={{ gap: th.space[3] }}>
      {f.action === "REPORT" ? (
        <>
          <Text variant="sm" tone="muted">
            {t("iqac.reportNeeded", { n: needed })}
          </Text>
          {heard ? null : <Told tone="warn">{t("iqac.reportNoHearing")}</Told>}
        </>
      ) : null}
      {f.day ? <Field label={t(f.day.label)} value={day} onChangeText={setDay} placeholder={t("field.datePlaceholder")} keyboardType="numbers-and-punctuation" autoCorrect={false} maxLength={10} error={day.trim().length >= 8 && dayWrong ? t("field.dateInvalid") : null} /> : null}
      {f.time ? <Field label={t("iqac.noticeTime")} value={time} onChangeText={setTime} placeholder="10:30" keyboardType="numbers-and-punctuation" autoCorrect={false} maxLength={5} /> : null}
      {f.sat ? <MultiChips label={t("iqac.satField")} values={sat} options={g.maySit.map((m) => ({ value: m.memberId, label: `${m.name}, ${s.word(`iqac.committeeSeat.${m.seat}`)}` }))} onToggle={(id) => setSat((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]))} /> : null}
      <Field label={t(f.note)} value={note} onChangeText={setNote} maxLength={4000} multiline />
      {f.paper ? <AttachPaper label={t(f.paper)} value={paper} onChange={setPaper} disabled={write.isPending} ofCase={false} /> : null}
      <Send label={t(f.button)} variant={f.action === "REPORT" ? "primary" : "secondary"} busy={write.isPending} disabled={!ready} error={write.isError ? refusalWords(t, write.error) : null} onPress={() => write.mutate()} />
    </View>
  );
}
