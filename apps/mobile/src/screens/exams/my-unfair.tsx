import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { examActionResultSchema, myUnfairMeansSchema, type MyUnfairMeans, type UnfairOffence, type UnfairStepKind } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Failed, Field, Icon, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { formatDate } from "@/lib/dates";
import { useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { openWeb } from "../family/shared";
import { AttachPaper, CASE_QUERY, refusalWords, Send, Told, writeCase, type Attached } from "../cases/shared";

/** The words of an unfair-means case, as the web's components/exam-cell/unfair.tsx says them. */
const OFFENCE_KEY: Record<UnfairOffence, TranslationKey> = { CHIT: "examCell.offenceCHIT", DEVICE: "examCell.offenceDEVICE", COPYING: "examCell.offenceCOPYING", TALKING: "examCell.offenceTALKING", IMPERSONATION: "examCell.offenceIMPERSONATION", BOOK_TAMPERED: "examCell.offenceBOOK_TAMPERED", MISCONDUCT: "examCell.offenceMISCONDUCT", OTHER: "examCell.offenceOTHER" };
const STEP_KEY: Record<UnfairStepKind, TranslationKey> = { SEIZED: "examCell.unfairStepSEIZED", NOTICE: "examCell.unfairStepNOTICE", REPLY: "examCell.unfairStepREPLY", HEARING: "examCell.unfairStepHEARING", DECISION: "examCell.unfairStepDECISION", APPEAL: "examCell.unfairStepAPPEAL", APPEAL_DECISION: "examCell.unfairStepAPPEAL_DECISION", OTHER: "examCell.unfairStepOTHER" };
const DECISION_KEY: Record<string, TranslationKey> = { NO_ACTION: "examCell.decisionNO_ACTION", WARNING: "examCell.decisionWARNING", CANCEL_PAPER: "examCell.decisionCANCEL_PAPER", CANCEL_SESSION: "examCell.decisionCANCEL_SESSION", DEBAR_NEXT: "examCell.decisionDEBAR_NEXT" };
const KEY = ["exam-cell", "mine-unfair"];

type Case = MyUnfairMeans["items"][number];

/** The student's own cases of unfair means: GET /api/v1/exam-cell/mine/unfair-means, asked afresh each time. Drawn for a student alone, never for a guardian. */
export function MyUnfairCards() {
  const cases = useQuery({ ...CASE_QUERY, queryKey: KEY, queryFn: async () => myUnfairMeansSchema.parse(unwrap(await api().get("/api/v1/exam-cell/mine/unfair-means"))) });
  if (cases.isError) return <Failed message={cases.error.message} onRetry={() => void cases.refetch()} />;
  return cases.data?.items.map((c) => <CaseCard key={c.id} c={c} />) ?? null;
}

function CaseCard({ c }: { c: Case }) {
  const t = useT();
  const th = useTheme();
  const [sent, setSent] = useState<string | null>(null);
  return (
    <Card title={t("examCell.unfairMineTitle")}>
      <Text variant="sm" tone="muted">
        {t("examCell.unfairMineIntro")}
      </Text>
      <Text bold>{[c.number, c.courseCode, c.courseName, formatDate(c.paperOn)].filter(Boolean).join(" · ")}</Text>
      <Text tone={c.decision ? "warn" : undefined}>{t(c.decision ? DECISION_KEY[c.decision]! : "examCell.unfairWaiting")}</Text>
      {c.offenceCode && c.offenceCode in OFFENCE_KEY ? <Text>{t(OFFENCE_KEY[c.offenceCode as UnfairOffence])}</Text> : null}
      {c.note ? (
        <>
          <Text bold>{t("examCell.unfairReport")}</Text>
          <Text>{c.note}</Text>
        </>
      ) : null}
      {c.emptied ? <Text tone="muted">{t("examCell.unfairEmptied")}</Text> : null}
      {c.steps.map((s) => {
        const title = [t(STEP_KEY[s.kind]), formatDate(s.onDay), s.decision ? t(DECISION_KEY[s.decision]!) : null].filter(Boolean).join(" · ");
        return (
          <Card key={s.id}>
            <Text bold>{title}</Text>
            {s.text ? <Text>{s.text}</Text> : null}
            {s.hasFile ? (
              // Opened on the web page and never fetched here: nothing of a case stays on the phone.
              <Button label={t("examCell.unfairOpenPaper")} accessibilityLabel={`${t("examCell.unfairOpenPaper")}: ${title}`} variant="secondary" icon={<Icon name="arrowSquareOut" size={18} color={th.fg} weight="bold" />} onPress={() => openWeb("/student/exams")} />
            ) : null}
          </Card>
        );
      })}
      {sent ? <Told tone="ok">{sent}</Told> : null}
      {c.mayReply || c.mayAppeal ? <WriteForm key={c.mayReply ? "REPLY" : "APPEAL"} c={c} act={c.mayReply ? "REPLY" : "APPEAL"} onSent={setSent} /> : null}
    </Card>
  );
}

/** The student's reply to a notice, or their one appeal. It stands as it was sent, so what was typed is kept until the server has it. */
function WriteForm({ c, act, onSent }: { c: Case; act: "REPLY" | "APPEAL"; onSent: (words: string) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [paper, setPaper] = useState<Attached | null>(null);
  const send = useMutation({
    mutationFn: async () => examActionResultSchema.parse(await writeCase(t, "/api/v1/exam-cell/mine/unfair-means", { malpracticeId: c.id, act, text: text.trim(), ...(paper ? { fileId: paper.fileId } : {}) })),
    onSuccess: () => {
      setText("");
      setPaper(null);
      onSent(t(act === "REPLY" ? "examCell.unfairReplySent" : "examCell.unfairAppealSent"));
      void qc.invalidateQueries({ queryKey: KEY });
    },
  });
  return (
    <>
      <Field label={t(act === "REPLY" ? "examCell.unfairMineReply" : "examCell.unfairMineAppeal")} hint={t(act === "REPLY" ? "examCell.unfairMineReplyHint" : "examCell.unfairMineAppealHint")} value={text} onChangeText={setText} multiline maxLength={4000} />
      <AttachPaper label={t("examCell.unfairPaper")} value={paper} onChange={setPaper} disabled={send.isPending} ofCase={false} />
      <Send label={t(act === "REPLY" ? "examCell.unfairSendReply" : "examCell.unfairSendAppeal")} busy={send.isPending} disabled={text.trim().length < 3} error={send.isError ? refusalWords(t, send.error) : null} onPress={() => send.mutate()} />
    </>
  );
}
