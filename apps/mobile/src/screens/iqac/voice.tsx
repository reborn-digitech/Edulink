import { useState } from "react";
import type { TranslationKey } from "@edulink/i18n";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { GRIEVANCE_KINDS, GRIEVANCE_KINDS_ALL, SURVEY_SCALE, grievanceInquiryDays, grievanceMayAppeal, voiceSchema, type PartyCases as OwnCases, type Voice } from "@edulink/contracts";
import { Button, Card, Empty, Failed, Field, Loading, Row, Screen, Text } from "@/components";
import { api, errorText } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useT } from "@/lib/i18n";
import { useRole, useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { formatDate } from "@/lib/dates";
import { ComplaintForm, OrdinaryAbout } from "../cases/complain";
import { PartyCases, useOwnCases } from "../cases/party";
import { Secret, useWhere } from "../cases/shared";
import { MODULE_KEYS } from "../modules/role-home";
import { complaintWords, kindOf } from "./complaint";
import { AppealDays, GrievanceSteps, OmbudspersonCard, StudentForms, writeVoice } from "./grievance-steps";

/**
 * The IQAC module's respondent side on the phone (4 Oct 2026), the web's
 * /student/voice and /alumni/survey: the surveys open to me — NAAC's SSS, my
 * offerings' course feedback and the exit survey for a student, the alumni
 * survey for an alumnus, the teachers' survey for faculty — each answered 4
 * to 0 and sent once; and, for a student, a grievance to the committee with
 * its fifteen-working-day limit and the way to the Ombudsperson after it, and
 * its steps, which the student adds to, answers, takes back or withdraws;
 * ragging and harassment keep the limit and the appeal of their own law, and
 * stand below as cases (24 Dec 2026).
 * A guardian (PARENT, campaign 2026-10-04, G-5) answers the parent survey of
 * their child's college here, with no grievance line (the server says
 * `canFileGrievance: false` and sends none).
 */
type Survey = Voice["surveys"][number] | NonNullable<Voice["moreSurveys"]>[number];
type Grievance = Voice["grievances"][number];

const KEY = ["voice"] as const;

async function post(path: string, body: unknown, fallback: string): Promise<Voice> {
  const result = await api().post(path, body);
  if (!result.ok) throw new Error(errorText(result, fallback));
  return voiceSchema.parse(result.data);
}

function SurveyCard({ survey }: { survey: Survey }) {
  const t = useT();
  const th = useTheme();
  const client = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const send = useMutation({ mutationFn: () => post(`/api/v1/voice/surveys/${survey.id}`, { answers }, t("common.somethingWrong")), onSuccess: (d) => client.setQueryData(KEY, d) });
  const complete = survey.questions.every((q) => typeof answers[q.code] === "number");
  return (
    <Card title={survey.title}>
      <Text variant="sm" tone="muted">
        {`${t(`iqac.surveyKind.${survey.kind}` as TranslationKey)} · ${t("iqac.closesLine", { date: formatDate(survey.closesOn) })}`}
      </Text>
      {survey.answered ? (
        <Text tone="ok">{t("iqac.alreadyAnswered")}</Text>
      ) : (
        <View style={{ gap: th.space[3] }}>
          <Text variant="sm" tone="muted">
            {survey.kind === "COURSE_FEEDBACK" ? t("iqac.namedNote") : t("iqac.anonymousNote")}
          </Text>
          {survey.kind === "RAGGING" ? <Text variant="sm">{t("raggingSurvey.complainInstead")}</Text> : null}
          {survey.questions.map((q) => (
            <View key={q.code} style={{ gap: th.space[2] }}>
              <Text bold>{q.label}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
                {SURVEY_SCALE.map((v) => (
                  <Button key={v} label={t(`iqac.scale.s${v}`)} variant={answers[q.code] === v ? "primary" : "secondary"} onPress={() => setAnswers((a) => ({ ...a, [q.code]: v }))} accessibilityState={{ selected: answers[q.code] === v }} />
                ))}
              </View>
            </View>
          ))}
          {send.isError ? (
            <Text variant="sm" tone="danger">
              {send.error.message}
            </Text>
          ) : null}
          <Button label={t("iqac.answerButton")} disabled={!complete} busy={send.isPending} onPress={() => send.mutate()} />
        </View>
      )}
    </Card>
  );
}

function GrievanceForm({ asked, people }: { asked: OwnCases["form"] | null; people: Voice["aboutPeople"] }) {
  const t = useT();
  const client = useQueryClient();
  return (
    <Card title={t("iqac.grievanceTitle")}>
      <Text variant="sm" tone="muted">
        {t("iqac.grievanceIntro")}
      </Text>
      <Text variant="sm" tone="muted">
        {t("iqac.raggingNote")}
      </Text>
      <Text variant="sm" tone="muted">
        {t("iqac.harassmentNote")}
      </Text>
      {/* A server that does not ask whom an ordinary one is about knows the first list of kinds alone. */}
      <ComplaintForm kinds={people ? GRIEVANCE_KINDS_ALL : GRIEVANCE_KINDS} asked={asked} people={people} onFiled={(v) => client.setQueryData(KEY, v)} />
    </Card>
  );
}

function GrievanceRow({ g, people }: { g: Grievance; people: Voice["aboutPeople"] }) {
  const t = useT();
  const client = useQueryClient();
  const [note, setNote] = useState("");
  const escalate = useMutation({ mutationFn: () => post(`/api/v1/voice/grievances/${g.id}/escalate`, { note }, t("common.somethingWrong")), onSuccess: (d) => client.setQueryData(KEY, d) });
  const done = (v: Voice) => void client.setQueryData(KEY, v);
  // The fifteen days to appeal are the server's to count; one from before that is judged as it always was.
  const canEscalate = g.mayAppeal ?? grievanceMayAppeal(g);
  const words = complaintWords(t, g);
  return (
    <Card>
      <Row title={t(`iqac.grievanceKind.${kindOf(g)}`)} caption={`${words.status} · ${words.due(formatDate(g.dueOn))}${g.overdue ? ` · ${t("iqac.overdueBadge")}` : ""}`} />
      <Text variant="sm">{g.text}</Text>
      {g.response && !g.steps ? <Text variant="sm">{t("iqac.responseLine", { text: g.response })}</Text> : null}
      {g.open && g.about && people ? <OrdinaryAbout key={`${g.about.asked}${g.about.membershipIds.join()}`} grievanceId={g.id} about={g.about} people={people} onDone={done} /> : null}
      <GrievanceSteps g={g} takeBack={{ reason: false, send: async (stepId, why) => done(await writeVoice(t, `/api/v1/voice/grievances/${g.id}/take-back`, { stepId, note: why })) }} />
      {g.open ? <StudentForms g={g} onDone={done} /> : null}
      {g.appealBy ? <AppealDays appealBy={g.appealBy} may={canEscalate} /> : null}
      {canEscalate ? (
        <>
          <Field label={t("iqac.escalateNoteField")} value={note} onChangeText={setNote} />
          {escalate.isError ? (
            <Text variant="sm" tone="danger">
              {escalate.error.message}
            </Text>
          ) : null}
          <Button label={words.appeal} variant="secondary" disabled={note.trim().length < 2} busy={escalate.isPending} onPress={() => escalate.mutate()} />
        </>
      ) : null}
    </Card>
  );
}

export function VoiceScreen() {
  const t = useT();
  const router = useRouter();
  const role = useRole();
  const guardian = role === "PARENT";
  const session = useSession();
  const modules = session.status === "signed-in" ? session.me.modules : undefined;
  // A guardian's own line comes from the child's college; the page is asked for unless the college is known to have the module off.
  const on = guardian || !modules || modules.includes("IQAC");
  const focused = useIsFocused();
  const where = useWhere();
  // One's own cases of harassment and ragging (24 Dec 2026), of a student and of an alumnus who was one; the staff have theirs under "Raise a complaint".
  const party = role === "STUDENT" || role === "ALUMNUS";
  const own = useOwnCases(party);
  const query = useQuery({ queryKey: KEY, enabled: on && session.status === "signed-in", queryFn: async () => voiceSchema.parse(unwrap(await api().get("/api/v1/voice"))) });
  const d = on ? query.data : undefined;
  // The freshers' survey on ragging comes in a list of its own, as a phone from before it would refuse its kind in the old one.
  const surveys: Survey[] = d ? [...(d.moreSurveys ?? []), ...d.surveys] : [];
  const cases = own.isError ? undefined : own.data;
  // They stand below as cases, unless the server is one from before the case desk, or has not answered.
  const ordinary = d ? (cases ? d.grievances.filter((g) => grievanceInquiryDays(g.kind) === null) : d.grievances) : [];
  const secret = focused && party && (role === "STUDENT" || !!cases?.items.length);
  const again = () => {
    if (on) void query.refetch();
    if (party) void own.refetch();
  };
  return (
    <Screen title={guardian ? t("iqac.navParentVoice") : t("iqac.voiceTitle")} description={guardian ? t("iqac.parentVoiceIntro") : t("iqac.voiceIntro")} refreshing={query.isRefetching} onRefresh={again}>
      {secret ? <Secret>{null}</Secret> : null}
      {on && query.isPending ? <Loading /> : null}
      {on && query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {on ? null : <Empty icon="puzzle" title={t("modules.offTitle", { module: t(MODULE_KEYS.IQAC.name) })} body={t("modules.offBodyCollege", { module: t(MODULE_KEYS.IQAC.name) })} action={<Button label={t("nav.more")} variant="secondary" onPress={() => router.push("/(app)/more" as never)} />} />}
      {d ? (
        <>
          <Text variant="lg" bold>
            {t("iqac.surveysForYou")}
          </Text>
          {surveys.length === 0 ? (
            <Empty icon="star" title={t("iqac.noSurveysForYou")} body={t("iqac.anonymousNote")} action={<Button label={t("nav.bulletin")} variant="secondary" onPress={() => router.push("/(app)/bulletin" as never)} />} />
          ) : (
            surveys.map((s) => <SurveyCard key={s.id} survey={s} />)
          )}
          {d.canFileGrievance && !guardian ? (
            <>
              <GrievanceForm key={where} asked={cases === null ? null : cases?.form} people={d.aboutPeople} />
              <Text variant="lg" bold>
                {t("iqac.myGrievances")}
              </Text>
              {ordinary.length === 0 ? (
                <Empty icon="chat" title={t("iqac.noGrievances")} action={<Button label={t("nav.account")} variant="secondary" onPress={() => router.push("/(app)/account" as never)} />} />
              ) : (
                ordinary.map((g) => <GrievanceRow key={g.id} g={g} people={d.aboutPeople} />)
              )}
              {d.ombudsperson !== undefined ? <OmbudspersonCard who={d.ombudsperson} /> : null}
            </>
          ) : null}
        </>
      ) : null}
      {/* A case already open goes on answering its people, with the module off too. */}
      {party && focused ? <PartyCases query={own} page={role === "STUDENT" ? "/student/voice" : "/alumni/survey"} quiet={!on || role === "ALUMNUS"} /> : null}
    </Screen>
  );
}
