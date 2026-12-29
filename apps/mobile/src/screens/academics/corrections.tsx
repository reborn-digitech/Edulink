import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { academicsChangedResultSchema, academicsIdResultSchema, internalCorrectionsSchema, type InternalCorrection, type InternalCorrections } from "@edulink/contracts";
import { Button, Card, Failed, Field, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useRole } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { Confirm, formatInstant } from "../family/shared";
import { Chips, Notice } from "../staff/shared";

const PATH = "/api/v1/academics/internal/corrections";
const WAITS_KEY = { HOD: "academics.correctionWaitsHOD", EXAM_CONTROLLER: "academics.correctionWaitsEXAM_CONTROLLER", PRINCIPAL: "academics.correctionWaitsPRINCIPAL" } as const;
/** A class longer than this is searched by name or roll number before its students are drawn. */
const SHOWN = 12;

/**
 * One closed internal mark put right (24 Dec 2026), as the web's card of the same name: on a course, its corrections and
 * the form to ask for one; on the head's and the controller's homes, what waits. Whoever may answer has the two buttons,
 * and a refusal is asked first and needs its reason. The corrected run itself is computed on the web.
 */
export function CorrectionsCard({ offeringId }: { offeringId?: string }) {
  const t = useT();
  const role = useRole();
  const qc = useQueryClient();
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const list = useQuery({ queryKey: ["academics", "corrections", offeringId ?? null], queryFn: async () => internalCorrectionsSchema.parse(unwrap(await api().get(offeringId ? `${PATH}?offeringId=${encodeURIComponent(offeringId)}` : PATH))) });
  const done = (text: string) => {
    setNotice({ tone: "ok", text });
    void qc.invalidateQueries({ queryKey: ["academics"] });
  };
  const failed = (e: Error) => setNotice({ tone: "danger", text: e.message });
  if (list.isError) return <Failed message={list.error.message} onRetry={() => void list.refetch()} />;
  const d = list.data;
  if (!d || (!d.items.length && !d.ask && !notice)) return null;
  return (
    <Card title={t(offeringId ? "academics.correctionTitle" : "academics.correctionsTitle")}>
      <Text variant="sm" tone="muted">{t(offeringId ? "academics.correctionBody" : role === "HOD" ? "academics.correctionsHeadBody" : "academics.correctionsCellBody")}</Text>
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {d.ask ? <Ask ask={d.ask} onDone={() => done(t("academics.correctionAsked"))} onFailed={failed} /> : null}
      {d.items.map((i) => <Item key={i.id} item={i} onDone={done} onFailed={failed} />)}
    </Card>
  );
}

function Ask({ ask, onDone, onFailed }: { ask: NonNullable<InternalCorrections["ask"]>; onDone: () => void; onFailed: (e: Error) => void }) {
  const t = useT();
  const [find, setFind] = useState("");
  const [student, setStudent] = useState("");
  const [test, setTest] = useState(ask.tests[0]!.componentId);
  const [mark, setMark] = useState("");
  const [reason, setReason] = useState("");
  const typed = mark.trim();
  const absent = /^ab$/i.test(typed);
  const good = absent || /^\d+(\.\d)?$/.test(typed);
  const send = useMutation({
    mutationFn: async () => academicsIdResultSchema.parse(unwrap(await api().post(PATH, { componentId: test, studentMembershipId: student, marks: absent ? null : Number(typed), reason: reason.trim() }))),
    onSuccess: () => {
      setMark("");
      setReason("");
      setStudent("");
      setFind("");
      onDone();
    },
    onError: onFailed,
  });
  const words = find.trim().toLowerCase();
  const found = words ? ask.students.filter((s) => s.name.toLowerCase().includes(words) || String(s.rollNumber ?? "") === words) : ask.students.length <= SHOWN ? ask.students : ask.students.filter((s) => s.studentMembershipId === student);
  return (
    <>
      {ask.students.length > SHOWN ? <Field label={t("academics.correctionFind")} value={find} onChangeText={setFind} /> : null}
      {found.length ? <Chips label={t("academics.colStudent")} value={student} onChange={setStudent} options={found.map((s) => ({ value: s.studentMembershipId, label: `${s.rollNumber ?? ""} ${s.name}`.trim() }))} /> : null}
      <Chips label={t("academics.fieldComponent")} value={test} onChange={setTest} options={ask.tests.map((k) => ({ value: k.componentId, label: `${k.name} (${k.maxMarks})` }))} />
      <Field label={t("academics.correctionMark")} hint={t("academics.correctionMarkHint")} value={mark} onChangeText={setMark} autoCapitalize="characters" error={typed && !good ? t("academics.correctionMarkHint") : undefined} />
      <Field label={t("academics.correctionReason")} hint={t("academics.correctionReasonHint")} value={reason} onChangeText={setReason} multiline />
      <Text variant="sm" tone="muted">{t("academics.correctionWho")}</Text>
      <Button label={t("academics.correctionAsk")} variant="secondary" busy={send.isPending} disabled={!student || !good || reason.trim().length < 4} onPress={() => send.mutate()} />
    </>
  );
}

function Item({ item: i, onDone, onFailed }: { item: InternalCorrection; onDone: (text: string) => void; onFailed: (e: Error) => void }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const [note, setNote] = useState("");
  const [refusing, setRefusing] = useState(false);
  const day = (iso: string | null) => (iso ? formatInstant(iso, locale, { day: "numeric", month: "short", year: "numeric" }) : "—");
  const act = useMutation({
    mutationFn: async (what: "agree" | "refuse" | "withdraw") => {
      const answer = what === "withdraw" ? await api().post(`${PATH}/${i.id}/withdraw`, {}) : await api().post(`${PATH}/${i.id}/decide`, { approve: what === "agree", ...(note.trim() ? { note: note.trim() } : {}) });
      academicsChangedResultSchema.parse(unwrap(answer));
      return what;
    },
    onSuccess: (what) => {
      setRefusing(false);
      onDone(t(what === "agree" ? "academics.correctionAgreed" : what === "refuse" ? "academics.correctionRefused" : "academics.correctionWithdrawn"));
    },
    onError: onFailed,
  });
  const answered = { name: i.decidedByName ?? "—", date: day(i.decidedAt) };
  return (
    <View style={{ gap: th.space[2], paddingVertical: th.space[2] }}>
      <Text bold>{t("academics.correctionLine", { student: i.studentName, course: [i.courseCode, i.divisionName].filter(Boolean).join(" "), test: i.test, from: i.from ?? t("academics.correctionNone"), to: i.to ?? t("academics.absentShort"), max: i.maxMarks })}</Text>
      <Text variant="sm" tone="muted">{t("academics.correctionAskedBy", { name: i.askedByName ?? "—", date: day(i.askedAt), reason: i.reason })}</Text>
      {i.waitsFor ? <Text variant="sm" tone="warn">{t(WAITS_KEY[i.waitsFor])}</Text> : null}
      {i.status === "AGREED" ? <Text variant="sm">{t("academics.correctionAgreedBy", answered)}{i.decisionNote ? ` · ${i.decisionNote}` : ""}</Text> : null}
      {i.status === "REFUSED" ? <Text variant="sm">{t("academics.correctionRefusedBy", { ...answered, note: i.decisionNote ?? "—" })}</Text> : null}
      {i.status === "WITHDRAWN" ? <Text variant="sm">{t("academics.correctionTakenBack", answered)}</Text> : null}
      {i.results.map((r) => <Text key={r.sessionId} variant="sm" tone={r.state === "RERUN" ? "warn" : "muted"}>{t(r.state === "UNIVERSITY" ? "academics.correctionUniversity" : r.computed ? "academics.correctionComputed" : "academics.correctionRerun", { session: r.sessionName })}</Text>)}
      {i.canDecide ? (
        <>
          <Field label={t("academics.correctionNote")} value={note} onChangeText={setNote} />
          <Button label={t("academics.correctionAgree")} disabled={act.isPending} onPress={() => act.mutate("agree")} />
          {refusing ? (
            <Confirm question={t("academics.refuseCorrectionNote")} confirmLabel={t("academics.correctionRefuse")} busy={act.isPending} onConfirm={() => act.mutate("refuse")} onCancel={() => setRefusing(false)} />
          ) : (
            <Button label={t("academics.correctionRefuse")} variant="ghost" disabled={act.isPending} onPress={() => setRefusing(true)} />
          )}
        </>
      ) : null}
      {i.canWithdraw ? <Button label={t("academics.correctionWithdraw")} variant="ghost" disabled={act.isPending} onPress={() => act.mutate("withdraw")} /> : null}
    </View>
  );
}
