import { useState } from "react";
import { View } from "react-native";
import { useMutation } from "@tanstack/react-query";
import { voiceSchema, type GrievanceBench, type Ombudsperson, type Voice } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Field, Text } from "@/components";
import { bytesApi, shareBytes } from "@/lib/download";
import { useLocale, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { AttachPaper, Folded, refusalWords, Send, todayHere, Told, writeCase, type Attached } from "../cases/shared";
import { formatDateKey } from "../staff/shared";

/**
 * An ordinary complaint after it is made (24 Dec 2026), the web's components/voice/grievance-steps.tsx: its steps, which
 * the student and the desk both read, and the student's own forms. What may be done now comes with the complaint; a server
 * from before the steps sends none, and the complaint is then shown as it always was.
 */
type Complaint = Pick<Voice["grievances"][number], "id" | "dueOn" | "steps" | "appeal" | "question">;
type Step = NonNullable<Complaint["steps"]>[number];
const useDay = () => {
  const { locale } = useLocale();
  return (key: string) => formatDateKey(key, locale, { day: "numeric", month: "short", year: "numeric" });
};
const EXTENSION: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

function lineOf(s: Step, t: ReturnType<typeof useT>, day: (key: string) => string): string {
  const name = s.decision && s.code === "REPLY" ? "DECISION" : s.code === "ASKED" && s.side === "COMMITTEE" ? "ASKED_COMMITTEE" : s.code === "APPEAL" && s.side === "COLLEGE" ? "APPEAL_SENT" : s.code;
  const on = s.forOn ? day(s.forOn) : null;
  const names = !on ? null : s.code === "ASKED" ? t("iqac.stepAnswerBy", { date: on }) : s.forTime ? t("iqac.stepHearingAt", { date: on, time: s.forTime }) : t("iqac.stepHearingOn", { date: on });
  return [t(`iqac.grievanceStep.${name}` as TranslationKey), day(s.on), names].filter(Boolean).join(" · ");
}

/** Every step with its day, the taken back ones without their words; the appeal against its thirty days; the open question. */
export function GrievanceSteps({ g, takeBack }: { g: Complaint; /** A college gives its reason; a student need not. */ takeBack?: { reason: boolean; send: (stepId: string, note: string) => Promise<unknown> } }) {
  const t = useT();
  const th = useTheme();
  const day = useDay();
  const a = g.appeal;
  // Who waits for the answer is who asked last: the committee or the college.
  const committee = g.steps?.filter((s) => s.code === "ASKED" && !s.struck).at(-1)?.side === "COMMITTEE";
  return (
    <>
      {g.steps?.length ? (
        <Text variant="sm" bold>
          {t("iqac.stepsTitle")}
        </Text>
      ) : null}
      {g.steps?.map((s, i) => (
        <View key={s.id ?? i} style={{ gap: th.space[2] }}>
          <Text variant="sm" tone="muted">
            {lineOf(s, t, day)}
          </Text>
          {s.struck ? <Text variant="sm">{s.struck.reason ? t("iqac.stepStruckWhy", { date: day(s.struck.on), reason: s.struck.reason }) : t("iqac.stepStruck", { date: day(s.struck.on) })}</Text> : null}
          {s.note ? <Text variant="sm">{s.note}</Text> : null}
          {s.sat?.length ? <Text variant="sm">{t("iqac.stepSat", { names: s.sat.join(", ") })}</Text> : null}
          {s.paper && s.id ? <StepPaper grievanceId={g.id} stepId={s.id} /> : null}
          {takeBack && s.canTakeBack && s.id ? <TakeBack s={s} dueOn={day(g.dueOn)} how={takeBack} /> : null}
        </View>
      ))}
      {a ? <Text variant="sm">{a.orderOn ? (a.compliedOn ? t("iqac.appealComplied", { date: day(a.orderOn), done: day(a.compliedOn) }) : t("iqac.appealOrdered", { date: day(a.orderOn) })) : t(a.late ? "iqac.appealDueLate" : "iqac.appealDueLine", { date: day(a.dueOn) })}</Text> : null}
      {g.question ? <Told tone="warn">{g.question.answerBy ? t(committee ? "iqac.questionWaitsCommitteeBy" : "iqac.questionWaitsBy", { date: day(g.question.answerBy) }) : t(committee ? "iqac.questionWaitsCommittee" : "iqac.questionWaits")}</Told> : null}
    </>
  );
}
/** Fetched with the bearer each time and handed to the phone's own reader; no copy stays. */
function StepPaper({ grievanceId, stepId }: { grievanceId: string; stepId: string }) {
  const t = useT();
  const open = useMutation({
    mutationFn: async () => {
      const fallback = t("common.somethingWrong");
      const got = await bytesApi.get(`/api/v1/voice/grievances/${grievanceId}/steps/${stepId}/paper`, fallback);
      const error = got.ok ? await shareBytes(got, `complaint-paper.${EXTENSION[got.mime] ?? "jpg"}`, fallback, { keepNoCopy: true }) : got.error;
      if (error) throw new Error(error);
    },
  });
  return (
    <>
      <Button label={t("iqac.openStepPaper")} variant="secondary" busy={open.isPending} onPress={() => open.mutate()} />
      {open.isError ? (
        <Text variant="sm" tone="danger" accessibilityLiveRegion="polite">
          {open.error.message}
        </Text>
      ) : null}
    </>
  );
}
function TakeBack({ s, dueOn, how }: { s: Step; dueOn: string; how: { reason: boolean; send: (stepId: string, note: string) => Promise<unknown> } }) {
  const t = useT();
  const [note, setNote] = useState("");
  const send = useMutation({ mutationFn: () => how.send(s.id!, note.trim()) });
  const again = s.code === "WITHDRAWN";
  return (
    <Folded title={t(again ? "iqac.reopenButton" : "iqac.takeBack")} intro={again ? t("iqac.reopenHint", { date: dueOn }) : s.decision ? `${t("iqac.takeBackHint")} ${t("iqac.takeBackDecisionHint")}` : t("iqac.takeBackHint")}>
      {() => (
        <>
          {again ? null : <Field label={t(how.reason ? "iqac.takeBackWhy" : "iqac.takeBackWhyOptional")} value={note} onChangeText={setNote} maxLength={1000} />}
          <Send label={t(again ? "iqac.reopenButton" : "iqac.takeBackButton")} variant="secondary" busy={send.isPending} disabled={how.reason && note.trim().length < 2} error={send.isError ? refusalWords(t, send.error) : null} onPress={() => send.mutate()} />
        </>
      )}
    </Folded>
  );
}

/** One of the student's own writes: sent now or refused now, and the page's answer comes back with it. */
export const writeVoice = async (t: ReturnType<typeof useT>, path: string, body: unknown): Promise<Voice> => voiceSchema.parse(await writeCase(t, path, body));

/** While nobody has decided: answer the college's question, add facts or a paper, withdraw. */
export function StudentForms({ g, onDone }: { g: Complaint; onDone: (v: Voice) => void }) {
  const t = useT();
  const day = useDay();
  const [note, setNote] = useState("");
  const path = `/api/v1/voice/grievances/${g.id}`;
  const withdraw = useMutation({ mutationFn: () => writeVoice(t, `${path}/withdraw`, { note: note.trim() }), onSuccess: onDone });
  return (
    <>
      {g.question ? <AddForm key={g.question.text} path={path} answer label={t("iqac.answerField")} button={t("iqac.answerSend")} onDone={onDone} question={g.question.text} /> : null}
      <Folded title={t("iqac.addTitle")}>
        {(close) => (
          <AddForm
            path={path}
            label={t("iqac.addField")}
            button={t("iqac.addSend")}
            onDone={(v) => {
              close();
              onDone(v);
            }}
          />
        )}
      </Folded>
      <Folded title={t("iqac.representativeTitle")} intro={t("iqac.representativeHint")}>
        {(close) => (
          <AddForm
            path={path}
            representative
            label={t("iqac.representativeField")}
            button={t("iqac.representativeSend")}
            onDone={(v) => {
              close();
              onDone(v);
            }}
          />
        )}
      </Folded>
      <Folded title={t("iqac.withdrawTitle")} intro={g.dueOn >= todayHere() ? t("iqac.withdrawHint", { date: day(g.dueOn) }) : t("iqac.withdrawHintLate")}>
        {() => (
          <>
            <Field label={t("iqac.takeBackWhyOptional")} value={note} onChangeText={setNote} maxLength={1000} />
            <Send label={t("iqac.withdrawButton")} variant="secondary" busy={withdraw.isPending} error={withdraw.isError ? refusalWords(t, withdraw.error) : null} onPress={() => withdraw.mutate()} />
          </>
        )}
      </Folded>
    </>
  );
}
function AddForm({ path, answer = false, representative = false, label, button, question, onDone }: { path: string; answer?: boolean; /** Who speaks for the student at a hearing. */ representative?: boolean; label: string; button: string; question?: string; onDone: (v: Voice) => void }) {
  const t = useT();
  const [text, setText] = useState("");
  const [paper, setPaper] = useState<Attached | null>(null);
  const send = useMutation({ mutationFn: () => writeVoice(t, `${path}/add`, { text: text.trim(), fileId: paper?.fileId ?? null, answer, ...(representative ? { representative } : {}) }), onSuccess: onDone });
  return (
    <>
      {question ? <Text variant="sm">{question}</Text> : null}
      <Field label={label} value={text} onChangeText={setText} maxLength={4000} multiline />
      {representative ? null : <AttachPaper label={t("iqac.fileField")} value={paper} onChange={setPaper} disabled={send.isPending} ofCase={false} />}
      <Send label={button} busy={send.isPending} disabled={text.trim().length < 2} error={send.isError ? refusalWords(t, send.error) : null} onPress={() => send.mutate()} />
    </>
  );
}

/** Where the committee works it: the college's comments against their fifteen days, and the names it is kept from. */
export function BenchLines({ g }: { g: Pick<GrievanceBench["items"][number], "comments" | "closedTo"> }) {
  const t = useT();
  const day = useDay();
  const c = g.comments;
  return (
    <>
      {g.closedTo?.length ? <Text variant="sm">{t("iqac.closedToLine", { names: g.closedTo.join(", ") })}</Text> : null}
      {c ? (
        <Text variant="sm" tone={c.late ? "warn" : "muted"}>
          {c.sentOn ? t(c.late ? "iqac.commentsSentLate" : "iqac.commentsSentLine", { date: day(c.sentOn), due: day(c.dueOn) }) : t(c.late ? "iqac.commentsLate" : "iqac.commentsDue", { due: day(c.dueOn) })}
        </Text>
      ) : null}
    </>
  );
}

/** The days a decision leaves for an appeal. */
export function AppealDays({ appealBy, may }: { appealBy: string; may: boolean }) {
  const t = useT();
  const day = useDay();
  return (
    <Text variant="sm" tone="muted">
      {t(may ? "iqac.appealByLine" : "iqac.appealOverLine", { date: day(appealBy) })}
    </Text>
  );
}
/** To whom an appeal goes. The office types it on the web. */
export function OmbudspersonCard({ who }: { who: Ombudsperson | null }) {
  const t = useT();
  const day = useDay();
  return (
    <Card title={t("iqac.ombudspersonTitle")}>
      {who ? (
        <>
          <Text variant="sm" bold>
            {[who.name, who.university].join(", ")}
          </Text>
          <Text variant="sm" selectable>
            {who.contact}
          </Text>
          {who.termTo ? <Text variant="sm" tone={who.termTo < todayHere() ? "warn" : "muted"}>{t(who.termTo < todayHere() ? "iqac.ombudspersonOver" : "iqac.ombudspersonUntil", { date: day(who.termTo) })}</Text> : null}
        </>
      ) : (
        <Text variant="sm" tone="muted">
          {t("iqac.ombudspersonNone")}
        </Text>
      )}
    </Card>
  );
}
