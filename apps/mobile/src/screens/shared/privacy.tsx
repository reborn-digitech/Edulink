import { useEffect, useRef, useState } from "react";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { COMMITTEE_STAFF_ROLES, DATA_REQUEST_KINDS, myDataSchema, NOTICE_PARTS, NOTICE_VERSION, type DataRequestAsk, type DataRequestKind, type MyData, type MyDataRequest } from "@edulink/contracts";
import { Button, Card, Empty, Failed, Field, Loading, Row, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n";
import { useCollege } from "@/lib/institution";
import { usePrivateScreen } from "@/lib/private-screen";
import { unwrap } from "@/lib/query";
import { useRole } from "@/lib/session";
import { MyDataCard } from "../family/settings";
import { formatDateKey, openWeb } from "../family/shared";
import { Chips, must, Notice, Refusal } from "../staff/shared";

const KEY = ["privacy", "mine"] as const;
const BASE = "/api/v1/privacy";

/**
 * My data at the college (29 December 2026), the web's /account/privacy: the privacy notice, what to ask the college about
 * one's own data or a child's, and what it answered. The college's own register is the web's /admin/privacy.
 */
export function PrivacyScreen() {
  usePrivateScreen();
  const t = useT();
  const { locale } = useLocale();
  const role = useRole();
  const staff = useCollege() && (COMMITTEE_STAFF_ROLES as readonly string[]).includes(role ?? "");
  const router = useRouter();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: async () => myDataSchema.parse(unwrap(await api().get(`${BASE}/mine`))) });
  const mine = query.data;
  const put = (now: MyData) => qc.setQueryData(KEY, now);
  // Said once the notice stands on the screen: the version this app drew, in the language it drew it.
  const waits = mine?.colleges.some((c) => c.seenAt === null) ?? false;
  const said = useRef(false);
  useEffect(() => {
    if (!waits || said.current) return;
    said.current = true;
    // Not said, it is asked for again the next time the screen is opened.
    void (async () => qc.setQueryData(KEY, myDataSchema.parse(unwrap(await api().post(`${BASE}/notice`, { version: NOTICE_VERSION, language: locale })))))().catch(() => undefined);
  }, [waits, locale, qc]);
  return (
    <Screen title={t("dataPrivacy.title")} description={t("dataPrivacy.intro")} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed error={query.error} onRetry={() => void query.refetch()} /> : null}
      {mine?.colleges.length === 0 ? <Empty icon="shield" title={t("dataPrivacy.title")} body={t("dataPrivacy.mineNone")} action={<Button label={t("nav.more")} variant="secondary" onPress={() => router.push("/(app)/more" as never)} />} /> : null}
      {mine && mine.colleges.length > 0 ? (
        <>
          <Card title={t("dataPrivacy.noticeTitle")}>
            {NOTICE_PARTS.map((part) => (
              <Row key={part} title={t(`dataPrivacy.notice.${part}`)} below={<Text tone="muted">{t(`dataPrivacy.notice.${part}Body`)}</Text>} />
            ))}
            <Text variant="xs" tone="muted">
              {t("dataPrivacy.noticeVersion", { date: formatDateKey(NOTICE_VERSION, locale) })}
            </Text>
            <Button label={t("dataPrivacy.fullPolicy")} variant="secondary" onPress={() => openWeb("/privacy")} />
          </Card>
          {role === "STUDENT" || role === "PARENT" ? (
            <Card title={t("dataPrivacy.copyTitle")}>
              <Text tone="muted">{t("dataPrivacy.copyBody")}</Text>
              <Button label={role === "STUDENT" ? t("student.myProfile") : t("nav.settings")} variant="secondary" onPress={() => router.push((role === "STUDENT" ? "/(app)/profile" : "/(app)/settings") as never)} />
            </Card>
          ) : null}
          {staff ? <MyDataCard body={t("dataPrivacy.copyStaffBody")} items={[{ id: "me", label: t("exports.download"), path: `${BASE}/copy`, fileName: "relay-export" }]} /> : null}
          <Ask mine={mine} onAsked={put} />
          <Card title={t("dataPrivacy.mineTitle")}>
            {mine.requests.length === 0 ? <Text tone="muted">{t("dataPrivacy.mineNone")}</Text> : null}
            {mine.requests.map((r) => (
              <Asked key={r.id} r={r} several={mine.colleges.length > 1} onChanged={put} onStale={() => void query.refetch()} />
            ))}
          </Card>
          {mine.askedAboutMe?.length ? (
            <Card title={t("dataPrivacy.guardianTitle")}>
              <Text tone="muted">{t("dataPrivacy.guardianBody")}</Text>
              {mine.askedAboutMe.map((r) => (
                <Asked key={r.id} r={r} several={mine.colleges.length > 1} by={r.askedBy ? t("dataPrivacy.askedBy", { name: r.askedBy }) : t("dataPrivacy.askedByGone")} onChanged={put} onStale={() => void query.refetch()} />
              ))}
            </Card>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

function Ask({ mine, onAsked }: { mine: MyData; onAsked: (now: MyData) => void }) {
  const t = useT();
  const several = mine.colleges.length > 1;
  const at = (who: string, college: string) => (several ? t("dataPrivacy.atCollege", { who, college }) : who);
  const whom = mine.colleges.flatMap((c) => [{ value: c.schoolId, label: at(t("dataPrivacy.me"), c.name) }, ...c.children.map((k) => ({ value: `${c.schoolId}:${k.studentMembershipId}`, label: at(k.name, c.name) }))]);
  const [who, setWho] = useState(whom[0]!.value);
  const [kind, setKind] = useState<DataRequestKind>("ACCESS");
  const [words, setWords] = useState("");
  const [wordsError, setWordsError] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null);
  const send = useMutation({
    mutationFn: async (body: DataRequestAsk) => myDataSchema.parse(must(await api().post(`${BASE}/requests`, body), t("common.somethingWrong"))),
    onMutate: () => {
      setSaid(null);
      setWordsError(null);
    },
    onSuccess: (now, sent) => {
      // What was typed while the request was on its way stays in the box.
      setWords((typed) => (typed.trim() === sent.words ? "" : typed));
      setSaid({ text: t("dataPrivacy.asked"), ok: true });
      onAsked(now);
    },
    onError: (e: Error) => {
      const own = e instanceof Refusal ? e.issues.words : undefined;
      if (own) setWordsError(own);
      else setSaid({ text: e.message, ok: false });
    },
  });
  const [schoolId, child] = who.split(":") as [string, string | undefined];
  return (
    <Card title={t("dataPrivacy.askTitle")}>
      <Text tone="muted">{t("dataPrivacy.askIntro")}</Text>
      {whom.length > 1 ? <Chips label={t("dataPrivacy.fieldWho")} value={who} options={whom} onChange={setWho} disabled={send.isPending} /> : null}
      <Chips label={t("dataPrivacy.fieldKind")} value={kind} options={DATA_REQUEST_KINDS.map((k) => ({ value: k, label: t(`dataPrivacy.kind.${k}`) }))} onChange={(k) => { setKind(k); setWordsError(null); }} disabled={send.isPending} />
      <Field label={t("dataPrivacy.fieldWords")} hint={t("dataPrivacy.fieldWordsHint")} value={words} onChangeText={(v) => { setWords(v); setWordsError(null); }} error={wordsError} multiline maxLength={1000} />
      {said ? <Notice text={said.text} tone={said.ok ? "ok" : "danger"} /> : null}
      <Button label={t("dataPrivacy.ask")} busy={send.isPending} onPress={() => send.mutate({ schoolId, studentMembershipId: child ?? null, kind, words: words.trim() })} />
    </Card>
  );
}

/** `by`: who asked, where that was a guardian of the reader; only who asked takes it back. */
function Asked({ r, several, by, onChanged, onStale }: { r: MyDataRequest; several: boolean; by?: string; onChanged: (now: MyData) => void; onStale: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const day = (key: string) => formatDateKey(key, locale);
  const back = useMutation({
    mutationFn: async () => myDataSchema.parse(unwrap(await api().post(`${BASE}/requests/${encodeURIComponent(r.id)}/withdraw`, {}))),
    onSuccess: onChanged,
    // Answered in the meantime: what the college said is read instead.
    onError: onStale,
  });
  const lines = [
    several ? r.college : null,
    by ?? null,
    r.about ? t("dataPrivacy.about", { name: r.about }) : null,
    t("dataPrivacy.receivedOn", { date: day(r.receivedOn) }),
    r.status !== "OPEN" ? t("dataPrivacy.closedOn", { date: day(r.answeredOn ?? r.receivedOn) }) : r.dueOn ? t("dataPrivacy.dueOn", { date: day(r.dueOn) }) : t("dataPrivacy.noDueYet"),
  ];
  return (
    <Row
      title={`${t(`dataPrivacy.kind.${r.kind}`)} · ${t(`dataPrivacy.status.${r.status}`)}`}
      caption={lines.filter(Boolean).join(" · ")}
      below={
        <>
          {r.words ? <Text>{r.words}</Text> : null}
          {r.note ? <Text>{t("dataPrivacy.answer", { note: r.note })}</Text> : null}
          {r.note === null && (r.status === "ANSWERED" || r.status === "REFUSED") ? <Text>{t("dataPrivacy.answerTheirs")}</Text> : null}
          {back.isError ? <Notice text={back.error.message} tone="danger" /> : null}
          {r.status === "OPEN" && !by ? <Button label={t("dataPrivacy.withdraw")} variant="secondary" busy={back.isPending} onPress={() => back.mutate()} /> : null}
        </>
      }
    />
  );
}
