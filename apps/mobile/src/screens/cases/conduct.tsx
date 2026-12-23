import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { conductSchema, okSchema, partyCasesSchema, type Conduct, type PartyCase } from "@edulink/contracts";
import { Button, Card, Empty, Failed, Loading, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { isNotFound, unwrap } from "@/lib/query";
import { useTheme } from "@/lib/theme";
import { Pill } from "../family/shared";
import { PaperButton } from "../shared/my-points";
import { Words } from "./party";
import { CASE_QUERY, caseKey, CaseGate, CasePaper, Heading, line, refusalWords, Send, Told, useSay, useWhere, writeCase, type Say } from "./shared";

/**
 * THE STUDENT'S CODE OF CONDUCT (24 Dec 2026), the web's /student/conduct: a notice about themselves first, with their reply
 * and their appeal; then the rules, whole, and under their last line the button that signs them.
 */
export function ConductScreen() {
  return (
    <CaseGate>
      <Inner />
    </CaseGate>
  );
}

const codeKey = (where: string) => ["conduct", where] as const;
function useConduct(enabled = true) {
  const where = useWhere();
  return useQuery({ queryKey: codeKey(where), enabled: enabled && where !== "", queryFn: async () => conductSchema.parse(unwrap(await api().get("/api/v1/conduct"))) });
}

function Inner() {
  const s = useSay();
  const { t } = s;
  const where = useWhere();
  const code = useConduct();
  const mine = useQuery({ ...CASE_QUERY, queryKey: caseKey(where, "discipline"), queryFn: async () => partyCasesSchema.parse(unwrap(await api().get("/api/v1/cases/discipline/mine"))) });
  const d = code.data;
  const matters = mine.isError ? [] : (mine.data?.items ?? []);
  const again = () => {
    void code.refetch();
    void mine.refetch();
  };
  return (
    <Screen title={t("conduct.title")} description={t("conduct.introStudent")} refreshing={code.isRefetching || mine.isRefetching} onRefresh={again}>
      {code.isPending || mine.isPending ? <Loading /> : null}
      {mine.isError && !isNotFound(mine.error) ? <Failed message={mine.error.message} onRetry={() => void mine.refetch()} /> : null}
      {matters.length > 0 ? (
        <>
          <Text variant="lg" bold accessibilityRole="header">
            {t("discipline.mineTitle")}
          </Text>
          <Text variant="sm" tone="muted">
            {t("discipline.mineIntro")}
          </Text>
          {matters.map((c) => (
            <Matter key={c.id} c={c} s={s} />
          ))}
        </>
      ) : null}
      {code.isError ? <Failed message={code.error.message} onRetry={() => void code.refetch()} /> : null}
      {d ? <Current d={d} s={s} /> : null}
      {d?.versions.map((v) => (
        <Card key={v.id} title={t("conduct.version", { number: v.version })} action={<Pill label={t("conduct.upcoming")} />}>
          <Text variant="sm" tone="muted">
            {t("conduct.since", { date: s.day(v.firstDay) })}
          </Text>
          {v.fileId ? <PaperButton fileId={v.fileId} label={t("conduct.openFile")} /> : null}
          {v.text ? <Text>{v.text}</Text> : null}
        </Card>
      ))}
    </Screen>
  );
}

/** The version in force and the signature under it. The button stands after the last line, so it is met only when the rules are behind the reader. */
function Current({ d, s }: { d: Conduct; s: Say }) {
  const { t } = s;
  const client = useQueryClient();
  const router = useRouter();
  const c = d.current;
  const sign = useMutation({
    mutationFn: async (codeId: string) => okSchema.parse(await writeCase(t, "/api/v1/conduct/sign", { codeId })),
    // A version that is not in force any more is refused, so the page is read again either way.
    onSettled: () => client.invalidateQueries({ queryKey: ["conduct"] }),
  });
  if (!c) return <Empty icon="bookOpen" title={t("conduct.noneTitle")} body={t("conduct.noneBody")} action={<Button label={t("nav.overview")} variant="secondary" onPress={() => router.push("/(app)" as never)} />} />;
  return (
    <Card title={t("conduct.version", { number: c.version })}>
      <Text variant="sm" tone="muted">
        {t("conduct.since", { date: s.day(c.firstDay) })}
      </Text>
      {c.fileId ? <PaperButton fileId={c.fileId} label={t("conduct.openFile")} /> : null}
      {c.text ? <Text>{c.text}</Text> : null}
      {d.mine ? <Told tone="ok">{t(d.mine.how === "PAPER" ? "conduct.signedPaper" : "conduct.signedApp", { date: s.day(d.mine.signedOn) })}</Told> : null}
      {!d.mine && d.mustSign ? (
        <>
          <Text variant="sm" tone="muted">
            {t("conduct.signIntro")}
          </Text>
          <Send label={t("conduct.sign")} busy={sign.isPending} error={sign.isError ? refusalWords(t, sign.error) : null} onPress={() => sign.mutate(c.id)} />
        </>
      ) : null}
    </Card>
  );
}

/** One matter as the student reads it, with what they may still write. */
function Matter({ c, s }: { c: PartyCase; s: Say }) {
  const { t } = s;
  const th = useTheme();
  const [said, setSaid] = useState<string | null>(null);
  return (
    <Card title={t("discipline.matter", { reference: c.reference })} action={<Pill label={s.word(`discipline.state.${c.state}`)} tone={c.state === "RESOLVED" ? "ok" : "muted"} />}>
      <Text variant="sm" tone="muted">
        {t("discipline.receivedLine", { date: s.day(c.receivedOn) })}
      </Text>
      {said ? <Told tone="ok">{said}</Told> : null}
      <Heading>{t("discipline.mineCharge")}</Heading>
      <Text>{c.text}</Text>
      {c.steps.map((x, i) => (
        <View key={i} style={{ gap: th.space[1], borderLeftWidth: 2, borderColor: th.border, paddingLeft: th.space[3] }}>
          <Text bold>{line(x.code === "ANSWER" ? t("discipline.replyTitle") : s.word(`discipline.step.${x.code}`), s.day(x.on))}</Text>
          {x.note ? <Text>{x.note}</Text> : null}
          {x.code === "HEARING" ? (
            <Text variant="sm" tone="muted">
              {t("discipline.heardLine")}
            </Text>
          ) : null}
          {x.fileId ? <CasePaper fileId={x.fileId} label={t("discipline.paper")} page="/student/conduct" /> : null}
        </View>
      ))}
      {c.finding ? (
        <>
          <Heading>{t("discipline.findingTitle")}</Heading>
          <Text>{s.word(`discipline.finding.${c.finding}`)}</Text>
        </>
      ) : null}
      {c.orders.length > 0 ? <Heading>{t("discipline.ordersTitle")}</Heading> : null}
      {c.orders.map((o, i) => (
        <View key={i} style={{ gap: th.space[1] }}>
          <Text bold>{s.word(`discipline.action.${o.actionCode}`)}</Text>
          <Pill label={s.word(`discipline.orderState.${o.state}`)} />
          {o.fromOn && o.toOn ? (
            <Text variant="sm" tone="muted">
              {t("discipline.period", { from: s.day(o.fromOn), to: s.day(o.toOn) })}
            </Text>
          ) : null}
          {o.note ? <Text>{o.note}</Text> : null}
          {o.reasons ? <Text>{o.reasons}</Text> : null}
        </View>
      ))}
      {c.mayReply ? <Words title={t("discipline.replyTitle")} intro={t("discipline.replyHint")} field={t("discipline.replyTitle")} file={t("discipline.addPaper")} button={t("discipline.sendReply")} most={8000} path={`/api/v1/cases/discipline/${encodeURIComponent(c.id)}/reply`} name="text" onDone={() => setSaid(t("discipline.replySent"))} /> : null}
      {c.mayAppeal ? <Words title={t("discipline.myAppealTitle")} intro={t("discipline.myAppealHint")} field={t("discipline.myAppealTitle")} file={t("discipline.addPaper")} button={t("discipline.sendAppeal")} most={4000} path={`/api/v1/cases/discipline/${encodeURIComponent(c.id)}/appeal`} name="note" onDone={() => setSaid(t("discipline.appealSent"))} /> : null}
    </Card>
  );
}

/** On a college student's home until they have signed the version in force, as on the web's. Nothing is shown while it is not known. */
export function ConductAsk({ college }: { college: boolean }) {
  const { t } = useSay();
  const router = useRouter();
  const code = useConduct(college);
  if (!college || !code.data?.mustSign) return null;
  return (
    <Card title={t("conduct.title")}>
      <Text>{t("conduct.homeBody")}</Text>
      <Button label={t("conduct.homeOpen")} variant="secondary" onPress={() => router.push("/(app)/conduct" as never)} />
    </Card>
  );
}
