import { useState } from "react";
import { useIsFocused } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { COMPLAINT_CASE_KINDS, voiceSchema, type ComplaintPerson, type GrievanceKindExact, type PartyCases as Cases, type Voice } from "@edulink/contracts";
import { Card, Failed, Field, Loading, Screen, SwitchRow, Text } from "@/components";
import { useT } from "@/lib/i18n";
import { Chips } from "../staff/shared";
import { AboutFields, answeredAbout, namesOf, namesWrong, NOBODY_YET, PartyCases, useOwnCases, type About, type OwnKind } from "./party";
import { AttachPaper, CaseGate, dayOfTyped, Folded, refusalWords, Send, todayHere, Told, useSay, writeCase, type Attached } from "./shared";

type GrievanceKind = GrievanceKindExact;
const ownKind = (kind: string): kind is OwnKind => (COMPLAINT_CASE_KINDS as readonly string[]).includes(kind);

/**
 * A complaint (24 Dec 2026), the web's components/voice/complaint-form.tsx: a student's of every kind, a member of staff's
 * of harassment and ragging. Those two ask when it was and whom it is about and offer nobody to hide their name from the
 * committee; of harassment the form says that the other side is given a copy, and of ragging that the college protects
 * whoever reports it. Another kind keeps its switch.
 *
 * `asked`: the two questions as the server puts them; undefined while that is not known, null from a server that does not
 * ask yet, where the complaint goes as it always did. `people`: whom an ordinary complaint asks about, absent from a server
 * that does not ask that.
 */
export function ComplaintForm({ kinds, asked, people, onFiled }: { kinds: readonly GrievanceKind[]; asked: Cases["form"] | null; people?: readonly ComplaintPerson[]; onFiled: (v: Voice) => void }) {
  const s = useSay();
  const { t } = s;
  const focused = useIsFocused();
  const client = useQueryClient();
  const [kind, setKind] = useState<GrievanceKind>(kinds[0]!);
  const [text, setText] = useState("");
  const [hidden, setHidden] = useState(false);
  const [day, setDay] = useState("");
  const [about, setAbout] = useState<About>(NOBODY_YET);
  const [paper, setPaper] = useState<Attached | null>(null);
  const [filed, setFiled] = useState<"voiceCase.filed" | "iqac.filedSimple" | null>(null);
  const own = ownKind(kind);
  const question = asked?.find((a) => a.kind === kind);
  const empty = () => {
    setText("");
    setDay("");
    setAbout(NOBODY_YET);
    setPaper(null);
  };
  // What was begun of harassment or ragging does not wait on a screen that was left.
  const [seen, setSeen] = useState(focused);
  if (seen !== focused) {
    setSeen(focused);
    if (!focused && own) {
      empty();
      setFiled(null);
    }
  }
  const on = dayOfTyped(day);
  const dayWrong = on === null || on > todayHere();
  const send = useMutation({
    mutationFn: async () => {
      const base = { kind, text: text.trim(), fileId: paper?.fileId ?? null };
      const body = !own
        ? { ...base, anonymousToStaff: hidden, ...(people ? { about: about.ids.map((id) => ({ membershipId: id, name: "" })), noneOfThese: about.none } : {}) }
        : question
          ? { ...base, anonymousToStaff: false, incidentOn: on || null, about: [...about.ids.map((id) => ({ membershipId: id, name: "" })), ...namesOf(about).map((name) => ({ membershipId: null, name }))], noneOfThese: about.none }
          : { ...base, anonymousToStaff: false };
      return voiceSchema.parse(await writeCase(t, "/api/v1/voice/grievances", body));
    },
    onSuccess: (v) => {
      empty();
      setFiled(own ? "voiceCase.filed" : "iqac.filedSimple");
      onFiled(v);
      if (own) void client.invalidateQueries({ queryKey: ["cases"] });
    },
  });
  const ready = text.trim().length >= 10 && (own || !people || answeredAbout(about)) && (!own || (asked !== undefined && !dayWrong && (!question || (answeredAbout(about) && !namesWrong(about)))));
  return (
    <>
      <Chips
        label={t("iqac.grievanceKindField")}
        value={kind}
        options={kinds.map((k) => ({ value: k, label: t(`iqac.grievanceKind.${k}`) }))}
        disabled={send.isPending}
        onChange={(k) => {
          setKind(k);
          setFiled(null);
          // Another kind goes to another committee, so its question starts unanswered.
          setAbout(NOBODY_YET);
        }}
      />
      {question ? <Field label={t("voiceCase.incidentField")} hint={t("voiceCase.incidentHint")} value={day} onChangeText={setDay} placeholder={t("field.datePlaceholder")} keyboardType="numbers-and-punctuation" autoCorrect={false} maxLength={10} error={day.trim().length >= 8 && dayWrong ? t("field.dateInvalid") : null} /> : null}
      <Field label={t("iqac.grievanceTextField")} value={text} onChangeText={setText} multiline maxLength={4000} />
      <AttachPaper label={t("iqac.fileField")} value={paper} onChange={setPaper} disabled={send.isPending} ofCase={own} />
      {question ? <AboutFields kind={question.kind} people={question.people} value={about} onChange={setAbout} wanted={text.trim() !== "" || about.names.trim() !== ""} s={s} /> : null}
      {!own && people ? <AboutFields kind="ORDINARY" people={people} value={about} onChange={setAbout} wanted={text.trim() !== ""} s={s} /> : null}
      {own ? <Told tone="warn">{t(kind === "RAGGING" ? "voiceCase.copyNoteRagging" : "voiceCase.copyNote")}</Told> : <SwitchRow label={t("iqac.anonymousToStaff")} value={hidden} onChange={setHidden} />}
      {filed ? <Told tone="ok">{t(filed)}</Told> : null}
      <Send label={t("iqac.fileButton")} busy={send.isPending} disabled={!ready} error={send.isError ? refusalWords(t, send.error) : null} onPress={() => send.mutate()} />
    </>
  );
}

/** Whom an ordinary complaint already sent is about: asked where the form did not ask it, or its answer put right. */
export function OrdinaryAbout({ grievanceId, about, people, onDone }: { grievanceId: string; about: { asked: boolean; membershipIds: string[] }; people: readonly ComplaintPerson[]; onDone: (v: Voice) => void }) {
  const s = useSay();
  const { t } = s;
  const offered = about.membershipIds.filter((id) => people.some((p) => p.membershipId === id));
  const [value, setValue] = useState<About>({ ids: offered, none: about.asked && offered.length === 0, names: "" });
  const send = useMutation({ mutationFn: async () => voiceSchema.parse(await writeCase(t, `/api/v1/voice/grievances/${grievanceId}/about`, { membershipIds: value.ids, noneOfThese: value.none })), onSuccess: onDone });
  return (
    <Folded title={t(about.asked ? "iqac.aboutChange" : "voiceCase.askTitle")} intro={about.asked ? undefined : t("iqac.aboutAskBody")}>
      {() => (
        <>
          <AboutFields kind="ORDINARY" people={people} value={value} onChange={setValue} wanted={false} s={s} />
          <Send label={t("voiceCase.askSend")} busy={send.isPending} disabled={!answeredAbout(value)} error={send.isError ? refusalWords(t, send.error) : null} onPress={() => send.mutate()} />
        </>
      )}
    </Folded>
  );
}

/** "Raise a complaint" of everybody employed at a college, and their own cases: the web's /staff/voice. */
export function StaffVoiceScreen() {
  return (
    <CaseGate>
      <Inner />
    </CaseGate>
  );
}
function Inner() {
  const t = useT();
  const query = useOwnCases();
  const d = query.isError ? undefined : query.data;
  return (
    <Screen title={t("voiceCase.navTitle")} description={t("voiceCase.staffIntro")} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {query.isPending ? <Loading /> : null}
      {d === null ? <Failed message={t("notFound.title")} onRetry={() => void query.refetch()} /> : null}
      {d ? (
        <Card title={t("voiceCase.formTitle")}>
          {d.form ? (
            <>
              <Text variant="sm" tone="muted">
                {t("iqac.harassmentNote")}
              </Text>
              <Text variant="sm" tone="muted">
                {t("iqac.raggingNote")}
              </Text>
              <ComplaintForm kinds={COMPLAINT_CASE_KINDS} asked={d.form} onFiled={() => undefined} />
            </>
          ) : (
            <Text tone="muted">{t("voiceCase.offNew")}</Text>
          )}
        </Card>
      ) : null}
      {query.isPending ? null : <PartyCases query={query} page="/staff/voice" />}
    </Screen>
  );
}
