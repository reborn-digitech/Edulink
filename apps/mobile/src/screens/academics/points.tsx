import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACTIVITY_POINT_KINDS, ACTIVITY_POINTS_MOST, activityPointChangedSchema, activityPointClaimedSchema, activityPointsSchema, myActivityPointsSchema, type ActivityPointRow, type ActivityPointView, type MyActivityPoints } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Field, Loading, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n";
import { openFile } from "@/lib/open-file";
import { pickAndUpload } from "@/lib/pick-file";
import { unwrap } from "@/lib/query";
import { useTheme } from "@/lib/theme";
import { Confirm, formatDateKey } from "../family/shared";
import { Chips, Notice } from "../staff/shared";

type T = ReturnType<typeof useT>;
type Said = { tone: "ok" | "danger"; text: string } | null;
const MINE = ["academics", "activity-points", "mine"];
const DESK = ["academics", "activity-points", "desk"];

const kindName = (t: T, kind: string): string => ((ACTIVITY_POINT_KINDS as readonly string[]).includes(kind) ? t(`activityPoints.kind${kind}` as TranslationKey) : kind);
const stateName = (t: T, status: string): string => (["CLAIMED", "APPROVED", "REFUSED", "WITHDRAWN"].includes(status) ? t(`activityPoints.state${status}` as TranslationKey) : status);

/** One claim's facts, on the student's screen and the teacher's: the activity, the day, the hours, who decides, the points and the proof. */
function Facts({ claim: x }: { claim: ActivityPointView }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const [failed, setFailed] = useState<string | null>(null);
  const points = x.status === "APPROVED" && x.given !== null ? t("activityPoints.givenOf", { given: x.given, asked: x.asked }) : t(x.asked === 1 ? "activityPoints.askedOne" : "activityPoints.asked", { n: x.asked });
  return (
    <View style={{ gap: th.space[1] }}>
      <Text bold>{x.title}</Text>
      <Text variant="xs" tone="muted">
        {[kindName(t, x.kind), formatDateKey(x.onDay, locale), x.hours === null ? null : t(x.hours === 1 ? "activityPoints.hoursNOne" : "activityPoints.hoursN", { n: x.hours }), x.teacherName ?? t("activityPoints.office")].filter(Boolean).join(" · ")}
      </Text>
      <Text variant="sm">{[stateName(t, x.status), points, x.fileId ? null : t("activityPoints.noProof")].filter(Boolean).join(" · ")}</Text>
      {x.decisionNote ? <Text variant="sm" tone="muted">{t("activityPoints.noteSaid", { note: x.decisionNote })}</Text> : null}
      {x.fileId ? <Button label={t("activityPoints.openProof")} accessibilityLabel={t("activityPoints.openProofOf", { title: x.title })} variant="ghost" onPress={() => void openFile(x.fileId!, t("common.somethingWrong")).then(setFailed)} /> : null}
      {failed ? <Notice text={failed} tone="danger" /> : null}
    </View>
  );
}

/** A student's activity points of the technical council (WELFARE-22) — the web's /student/points: the total beside what is asked, a claim with its proof, and what became of each. */
export function StudentPointsScreen() {
  const t = useT();
  const qc = useQueryClient();
  const [notice, setNotice] = useState<Said>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [again, setAgain] = useState<string | null>(null);
  const view = useQuery({ queryKey: MINE, queryFn: async () => myActivityPointsSchema.parse(unwrap(await api().get("/api/v1/student/points"))) });
  const done = (text: string) => {
    setNotice({ tone: "ok", text });
    setAsking(null);
    setAgain(null);
    void qc.invalidateQueries({ queryKey: MINE });
  };
  const back = useMutation({
    mutationFn: async (id: string) => activityPointChangedSchema.parse(unwrap(await api().post("/api/v1/student/points/withdraw", { id }))),
    onSuccess: () => done(t("activityPoints.withdrawn")),
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });
  const p = view.data;
  return (
    <Screen title={t("activityPoints.title")} description={p?.applies ? t("activityPoints.intro") : undefined} refreshing={view.isRefetching} onRefresh={() => void view.refetch()}>
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {view.isPending ? <Loading /> : null}
      {view.isError ? <Failed message={view.error.message} onRetry={() => void view.refetch()} /> : null}
      {p && !p.applies ? <Empty icon="handHeart" title={t("activityPoints.notAskedTitle")} body={t("activityPoints.notAskedBody")} action={<Button label={t("common.retry")} variant="secondary" onPress={() => void view.refetch()} />} /> : null}
      {p?.applies ? (
        <>
          <Card title={p.target === null ? t("activityPoints.total", { n: p.total }) : t("activityPoints.totalOf", { n: p.total, asked: p.target })}>
            <Text variant="sm" tone="muted">{standing(t, p)}</Text>
            {p.items.length === 0 ? <Text tone="muted">{t("activityPoints.noneBody")}</Text> : null}
          </Card>
          {p.items.map((x) => (
            <Card key={x.id}>
              <Facts claim={x} />
              {x.status === "CLAIMED" && asking !== x.id ? <Button label={t("activityPoints.withdraw")} accessibilityLabel={t("activityPoints.withdrawOf", { title: x.title })} variant="secondary" onPress={() => setAsking(x.id)} /> : null}
              {x.status === "CLAIMED" && asking === x.id ? <Confirm question={t("activityPoints.withdrawAsk", { title: x.title })} confirmLabel={t("activityPoints.withdraw")} busy={back.isPending} onCancel={() => setAsking(null)} onConfirm={() => back.mutate(x.id)} /> : null}
              {(x.status === "REFUSED" || x.status === "WITHDRAWN") && again !== x.id ? <Button label={t("activityPoints.again")} variant="secondary" onPress={() => setAgain(x.id)} /> : null}
              {(x.status === "REFUSED" || x.status === "WITHDRAWN") && again === x.id ? <ClaimForm points={p} was={x} onDone={done} /> : null}
            </Card>
          ))}
          <Card title={t("activityPoints.claimTitle")}>
            <Text variant="sm" tone="muted">{t("activityPoints.claimBody", { most: ACTIVITY_POINTS_MOST, from: p.hours?.from ?? 0, to: p.hours?.to ?? 0 })}</Text>
            <ClaimForm points={p} onDone={done} />
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

/** What is still to go; why no figure is asked where there is none (the web's own sentence). */
function standing(t: T, p: MyActivityPoints): string {
  const waiting = p.waiting ? ` ${t(p.waiting === 1 ? "activityPoints.waitingNOne" : "activityPoints.waitingN", { n: p.waiting })}` : "";
  if (!p.entrySaid) return t("activityPoints.entryNotSaid") + waiting;
  if (p.target === null) return t("activityPoints.noTarget") + waiting;
  const short = p.target - p.total;
  return t(short > 0 ? "activityPoints.toGo" : "activityPoints.reached", { n: short }) + waiting;
}

function ClaimForm({ points, was, onDone }: { points: MyActivityPoints; was?: ActivityPointView; onDone: (text: string) => void }) {
  const t = useT();
  const empty = { kind: was?.kind ?? ACTIVITY_POINT_KINDS[0], title: was?.title ?? "", onDay: was?.onDay ?? "", hours: was?.hours ? String(was.hours) : "", asked: was ? String(was.asked) : "", teacher: was ? (points.teachers.some((x) => x.membershipId === was.teacherMembershipId) ? was.teacherMembershipId! : "") : (points.teachers.find((x) => x.mentor)?.membershipId ?? "") };
  const [form, setForm] = useState<Record<keyof typeof empty, string>>(empty);
  const [proof, setProof] = useState<{ fileId: string; name: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const set = (key: keyof typeof empty) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const attach = useMutation({
    mutationFn: () => pickAndUpload("document", t("common.somethingWrong")),
    onMutate: () => setFailed(null),
    onSuccess: (picked) => {
      if (picked) setProof({ fileId: picked.fileId, name: picked.name });
    },
    onError: (e: Error) => setFailed(e.message || t("common.somethingWrong")),
  });
  const send = useMutation({
    mutationFn: async () => activityPointClaimedSchema.parse(unwrap(await api().post("/api/v1/student/points", { ...(was ? { id: was.id } : {}), kind: form.kind, title: form.title.trim(), onDay: form.onDay.trim(), hours: form.hours.trim() ? Number(form.hours) : null, asked: Number(form.asked), teacherMembershipId: form.teacher || null, ...(proof ? { fileId: proof.fileId } : {}) }))),
    onMutate: () => setFailed(null),
    onSuccess: ({ changed }) => {
      setForm(empty);
      setProof(null);
      onDone(t(changed ? "activityPoints.claimed" : "activityPoints.claimedBefore"));
    },
    onError: (e: Error) => setFailed(e.message),
  });
  return (
    <>
      <Chips label={t("activityPoints.fieldKind")} value={form.kind} onChange={set("kind")} options={ACTIVITY_POINT_KINDS.map((k) => ({ value: k as string, label: kindName(t, k) }))} />
      <Field label={t("activityPoints.fieldTitle")} hint={t("activityPoints.fieldTitleHint")} value={form.title} onChangeText={set("title")} maxLength={160} />
      <Field label={t("activityPoints.fieldDay")} value={form.onDay} onChangeText={set("onDay")} placeholder="YYYY-MM-DD" autoCapitalize="none" keyboardType="numbers-and-punctuation" />
      <Field label={t("activityPoints.fieldHours")} value={form.hours} onChangeText={set("hours")} keyboardType="number-pad" />
      <Field label={t("activityPoints.fieldAsked")} value={form.asked} onChangeText={set("asked")} keyboardType="number-pad" />
      <Chips label={t("activityPoints.fieldTeacher")} value={form.teacher} onChange={set("teacher")} options={[{ value: "", label: t("activityPoints.office") }, ...points.teachers.map((x) => ({ value: x.membershipId, label: x.mentor ? t("activityPoints.mentorName", { name: x.name }) : x.name }))]} />
      {proof ? <Text variant="sm">{proof.name}</Text> : null}
      <Text variant="xs" tone="muted">{t("activityPoints.fieldProofHint")}</Text>
      <Button label={t(was?.fileId ? "activityPoints.fieldProofNew" : "activityPoints.fieldProof")} variant="secondary" busy={attach.isPending} onPress={() => attach.mutate()} />
      {failed ? <Notice text={failed} tone="danger" /> : null}
      <Button label={t(was ? "activityPoints.sendAgain" : "activityPoints.send")} disabled={form.title.trim().length < 3 || !form.onDay.trim() || !form.asked.trim() || attach.isPending} busy={send.isPending} onPress={() => send.mutate()} />
    </>
  );
}

/** The claims sent to a teacher or a head — the web's /faculty/points: those that wait, or those decided. */
export function PointsDeskScreen() {
  const t = useT();
  const qc = useQueryClient();
  const [status, setStatus] = useState<"WAITING" | "DECIDED">("WAITING");
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState<Said>(null);
  // Every page up to the one asked for, so that a decision redraws the whole list.
  const view = useQuery({
    queryKey: [...DESK, status, page],
    placeholderData: (before) => before,
    queryFn: async () => {
      const pages = await Promise.all(Array.from({ length: page }, async (_, i) => activityPointsSchema.parse(unwrap(await api().get(`/api/v1/academics/points?status=${status}&page=${i + 1}`)))));
      return { items: pages.flatMap((x) => x.items), total: pages[0]!.total };
    },
  });
  const decided = status === "DECIDED";
  return (
    <Screen title={t("activityPoints.decideTitle")} description={t("activityPoints.decideIntro")} refreshing={view.isRefetching} onRefresh={() => void view.refetch()}>
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      <Chips label={t("activityPoints.decideTitle")} value={status} onChange={(v) => { setStatus(v); setPage(1); setNotice(null); }} options={[{ value: "WAITING" as const, label: t("activityPoints.waitTitle") }, { value: "DECIDED" as const, label: t("activityPoints.decidedTitle") }]} />
      {view.isPending ? <Loading /> : null}
      {view.isError ? <Failed message={view.error.message} onRetry={() => void view.refetch()} /> : null}
      {view.data && view.data.items.length === 0 ? <Empty icon="handHeart" title={t(decided ? "activityPoints.decidedNone" : "activityPoints.waitNone")} body={t(decided ? "activityPoints.decidedNoneBody" : "activityPoints.waitNoneBody")} action={<Button label={t("common.retry")} variant="secondary" onPress={() => void view.refetch()} />} /> : null}
      {view.data?.items.map((x) => <Decide key={`${x.id} ${x.version ?? x.status}`} claim={x} onDone={(text) => { setNotice({ tone: "ok", text }); void qc.invalidateQueries({ queryKey: DESK }); }} />)}
      {view.data && view.data.items.length < view.data.total ? <Button label={t("common.showMore", { count: Math.min(25, view.data.total - view.data.items.length) })} variant="secondary" busy={view.isFetching} onPress={() => setPage((n) => n + 1)} /> : null}
    </Screen>
  );
}

function Decide({ claim: x, onDone }: { claim: ActivityPointRow; onDone: (text: string) => void }) {
  const t = useT();
  const [given, setGiven] = useState(String(x.asked));
  const [note, setNote] = useState("");
  const [sure, setSure] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: async (status: "APPROVED" | "REFUSED" | "CLAIMED") => activityPointChangedSchema.parse(unwrap(await api().post("/api/v1/academics/points/decide", { id: x.id, version: x.version, status, ...(status === "APPROVED" && given.trim() ? { given: Number(given) } : {}), ...(note.trim() ? { note: note.trim() } : {}) }))),
    onMutate: () => setFailed(null),
    onSuccess: (_d, status) => onDone(t(status === "CLAIMED" ? "activityPoints.reopened" : "activityPoints.decided")),
    onError: (e: Error) => setFailed(e.message),
  });
  return (
    <Card title={x.studentName}>
      <Text variant="xs" tone="muted">{[x.studentCode, x.programmeCode].filter(Boolean).join(" · ")}</Text>
      <Facts claim={x} />
      {x.mayDecide && x.status === "CLAIMED" ? (
        <>
          <Field label={t("activityPoints.fieldGiven")} value={given} onChangeText={setGiven} keyboardType="number-pad" />
          <Field label={t("activityPoints.fieldNote")} hint={t("activityPoints.fieldNoteHint")} value={note} onChangeText={setNote} maxLength={300} multiline />
          <Button label={t("activityPoints.approve")} accessibilityLabel={t("activityPoints.approveOf", { name: x.studentName })} busy={act.isPending && act.variables === "APPROVED"} disabled={act.isPending} onPress={() => act.mutate("APPROVED")} />
          <Button label={t("activityPoints.refuse")} accessibilityLabel={t("activityPoints.refuseOf", { name: x.studentName })} variant="secondary" busy={act.isPending && act.variables === "REFUSED"} disabled={act.isPending} onPress={() => act.mutate("REFUSED")} />
        </>
      ) : null}
      {x.mayDecide && x.status !== "CLAIMED" && !sure ? <Button label={t("activityPoints.reopen")} accessibilityLabel={t("activityPoints.reopenOf", { name: x.studentName })} variant="secondary" onPress={() => setSure(true)} /> : null}
      {x.mayDecide && x.status !== "CLAIMED" && sure ? <Confirm question={t("activityPoints.reopenAsk")} confirmLabel={t("activityPoints.reopen")} busy={act.isPending} onCancel={() => setSure(false)} onConfirm={() => act.mutate("CLAIMED")} /> : null}
      {failed ? <Notice text={failed} tone="danger" /> : null}
    </Card>
  );
}
