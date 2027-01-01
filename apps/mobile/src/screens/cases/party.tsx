import { useState } from "react";
import { View } from "react-native";
import { useIsFocused, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { partyCasesSchema, type COMPLAINT_CASE_KINDS, type ComplaintPerson, type PartyCase, type PartyCases as Cases } from "@edulink/contracts";
import { Button, Card, Empty, Failed, Field, Loading, Row, Text } from "@/components";
import { api } from "@/lib/api";
import { ApiRefused, unwrap } from "@/lib/query";
import { useTheme } from "@/lib/theme";
import { Pill } from "../family/shared";
import { complaintWords } from "../iqac/complaint";
import { MultiChips } from "../staff/shared";
import { AttachPaper, CASE_QUERY, caseKey, CasePaper, Heading, line, refusalWords, Send, stepWords, Told, useSay, useWhere, writeCase, type Attached, type Say } from "./shared";

/**
 * One's own cases of harassment and ragging (24 Dec 2026), the web's components/voice/party-cases.tsx: each step as a day,
 * the days still to come, the finding once it is out, what was decided, one's own answer and the appeal. The same for a
 * student, a member of staff and an alumnus.
 */
export type OwnKind = (typeof COMPLAINT_CASE_KINDS)[number];

/**
 * What the door says of one's own cases, held only while the screen is looked at. `null` is a server from before the case
 * desk; `undefined` is not known yet.
 */
export function useOwnCases(wanted = true) {
  const focused = useIsFocused();
  const where = useWhere();
  const on = wanted && focused && where !== "";
  return useQuery<Cases | null>({
    ...CASE_QUERY,
    // Left, the screen lets go of the answer, and nothing else holds it.
    queryKey: on ? caseKey(where, "own") : ["cases", "away"],
    enabled: on,
    queryFn: async () => {
      const r = await api().get("/api/v1/voice/cases");
      if (!r.ok && r.status === 404) return null;
      return partyCasesSchema.parse(unwrap(r));
    },
  });
}

/* ----------------------------------------------------- whom it is about */

export type About = { ids: string[]; none: boolean; names: string };
export const NOBODY_YET: About = { ids: [], none: false, names: "" };
export const namesOf = (a: About): string[] => [...new Set(a.names.split("\n").map((n) => n.trim()).filter(Boolean))];
/** The server's own limits (caseAboutSchema), said before the sending. */
export const namesWrong = (a: About): boolean => namesOf(a).length > 20 || namesOf(a).some((n) => n.length < 2 || n.length > 120);
export const answeredAbout = (a: About): boolean => a.none || a.ids.length > 0;

/**
 * "Is it about one of these people?" Whoever is ticked is shut out before anybody is told, so an answer is asked for:
 * somebody of the list, or none of them. With the principal ticked the form names the Local Committee, and with everybody
 * who could read the complaint ticked, where to go outside the college. `wanted`: something is written already, so a
 * question without its answer is said to be what keeps it from going. An ordinary complaint takes no typed name.
 */
export function AboutFields({ kind, people, value, onChange, wanted, s }: { kind: OwnKind | "ORDINARY"; people: readonly ComplaintPerson[]; value: About; onChange: (a: About) => void; wanted: boolean; s: Say }) {
  const { t } = s;
  const th = useTheme();
  const readers = people.filter((p) => p.reads);
  const nobodyReads = readers.length === 0;
  const nobodyLeft = !nobodyReads && readers.every((p) => value.ids.includes(p.membershipId));
  const principal = kind === "HARASSMENT" && people.some((p) => p.post === "PRINCIPAL" && value.ids.includes(p.membershipId));
  const NONE = "none";
  return (
    <View style={{ gap: th.space[3] }}>
      <MultiChips
        label={t("voiceCase.aboutTitle")}
        note={
          <Text variant="sm" tone="muted">
            {t("voiceCase.aboutHint")}
          </Text>
        }
        values={value.none ? [NONE] : value.ids}
        options={[...people.map((p) => ({ value: p.membershipId, label: `${p.name}, ${s.word(`voiceCase.post.${p.post}`)}` })), { value: NONE, label: t("voiceCase.noneOfThese") }]}
        onToggle={(id) => onChange(id === NONE ? { ...value, none: !value.none, ids: [] } : { ...value, none: false, ids: value.ids.includes(id) ? value.ids.filter((x) => x !== id) : [...value.ids, id] })}
      />
      {wanted && !answeredAbout(value) ? <Told tone="danger">{t("voiceCase.refuseAbout")}</Told> : null}
      {nobodyReads || nobodyLeft ? <Told tone="warn">{s.word(`voiceCase.${nobodyReads ? "nobodyReads" : "everybodyNamed"}.${kind}`)}</Told> : principal ? <Told tone="warn">{t("voiceCase.principalNamed")}</Told> : null}
      {kind === "ORDINARY" ? null : <Field label={t("voiceCase.namesField")} hint={t("voiceCase.namesHint")} value={value.names} onChangeText={(names) => onChange({ ...value, names })} multiline maxLength={2400} error={namesWrong(value) ? t("voiceCase.refuseNames") : null} />}
    </View>
  );
}

/* ------------------------------------------------------------- the cases */

/** `page` is the web page of the same cases, where a paper that is no photograph is opened. `quiet`: nothing is shown while there is no case. */
export function PartyCases({ query, page, quiet = false }: { query: ReturnType<typeof useOwnCases>; page: string; quiet?: boolean }) {
  const s = useSay();
  const { t } = s;
  const th = useTheme();
  const router = useRouter();
  const d = query.isError ? undefined : query.data;
  if (d === null || (quiet && !d?.items.length)) return null;
  return (
    <View style={{ gap: th.space[3] }}>
      <Text variant="lg" bold accessibilityRole="header">
        {t("voiceCase.casesTitle")}
      </Text>
      <Text variant="sm" tone="muted">
        {t("voiceCase.casesIntro")}
      </Text>
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {d?.items.length === 0 ? <Empty icon="fileText" title={t("voiceCase.casesNone")} body={t("voiceCase.casesNoneBody")} action={<Button label={t("nav.overview")} variant="secondary" onPress={() => router.push("/(app)" as never)} />} /> : null}
      {d?.items.map((c) => (
        <OneCase key={c.id} c={c} s={s} page={page} />
      ))}
      {d?.more ? (
        <Text variant="sm" tone="muted">
          {t("voiceCase.more")}
        </Text>
      ) : null}
    </View>
  );
}

function OneCase({ c, s, page }: { c: PartyCase; s: Say; page: string }) {
  const { t } = s;
  const th = useTheme();
  // What was sent is said on the case itself, as its form is gone by then.
  const [said, setSaid] = useState<string | null>(null);
  // For ragging they read what the committee wrote for them, and not who reported it.
  const told = c.kind === "RAGGING" && c.part === "COMPLAINED_OF";
  // A notice to show cause is the college's, and so is the answer to it.
  const asked = c.steps.some((x) => x.code === "SHOW_CAUSE");
  return (
    <Card title={s.word(`iqac.grievanceKind.${c.kind}`)} action={<Pill label={c.waitsForDecision ? t("casePages.stateWaits") : complaintWords(t, { kind: c.kind, status: c.state }).status} tone={c.state === "RESOLVED" ? "ok" : "muted"} />}>
      <Text variant="sm" tone="muted">
        {line(s.word(`voiceCase.part.${c.part}`), t("voiceCase.receivedLine", { date: s.day(c.receivedOn) }), t("voiceCase.deskReference", { reference: c.reference }))}
      </Text>
      {said ? <Told tone="ok">{said}</Told> : null}
      {(c.advice ?? []).map((a) => (
        <Told key={a} tone="warn">
          {s.word(`voiceCase.advice.${a === "OUTSIDE" ? `OUTSIDE_${c.kind}` : a}`)}
        </Told>
      ))}
      {c.complainant ? (
        <Text variant="sm" tone="muted">
          {t("voiceCase.complaintBy", { name: c.complainant })}
        </Text>
      ) : null}
      {told && c.text ? <Heading>{t("voiceCase.toldTitle")}</Heading> : null}
      <Text>{told && !c.text ? t("voiceCase.toldNothing") : c.text}</Text>
      {c.attachmentFileId ? <CasePaper fileId={c.attachmentFileId} label={t("voiceCase.openPaper")} page={page} /> : null}
      {c.response ? <Text>{t("iqac.responseLine", { text: c.response })}</Text> : null}
      {c.askAbout ? <Ask c={c} people={c.askAbout.people} s={s} onDone={() => setSaid(t("voiceCase.askDone"))} /> : null}

      <Heading>{t("voiceCase.stepsTitle")}</Heading>
      {c.steps.length === 0 ? <Text tone="muted">{t("voiceCase.stepsNone")}</Text> : null}
      {c.steps.map((x, i) => (
        <View key={i} style={{ borderLeftWidth: 2, borderColor: th.border, paddingLeft: th.space[3] }}>
          <Text>{stepWords(c.kind, x.code, "voiceCase", s)}</Text>
          <Text variant="sm" tone="muted">
            {s.day(x.on)}
          </Text>
          {x.result ? <Text variant="sm">{s.word(`voiceCase.result.${x.result}`)}</Text> : null}
          {x.note ? <Text variant="sm">{x.note}</Text> : null}
        </View>
      ))}

      {c.finding ? (
        <>
          <Heading>{t("voiceCase.findingTitle")}</Heading>
          <Text>{s.word(`voiceCase.finding.${c.finding}`)}</Text>
        </>
      ) : null}

      {c.orders.length > 0 ? <Heading>{t("voiceCase.ordersTitle")}</Heading> : null}
      {c.orders.map((o, i) => (
        <View key={i} style={{ gap: th.space[1] }}>
          <Text>{s.word(`voiceCase.action.${o.actionCode}`)}</Text>
          <Pill label={s.word(`voiceCase.orderState.${o.state}`)} tone={o.state === "APPROVED" ? "warn" : "muted"} />
          <Text variant="sm" tone="muted">
            {line(
              o.relief && t("voiceCase.untilDecision"),
              o.fromOn && (o.toOn ? t("voiceCase.period", { from: s.day(o.fromOn), to: s.day(o.toOn) }) : t("voiceCase.periodFrom", { from: s.day(o.fromOn) })),
              o.inNameOf && t("voiceCase.decidedBy", { who: s.word(`voiceCase.authority.${o.inNameOf}`) }),
            )}
          </Text>
          {o.note ? <Text variant="sm">{o.note}</Text> : null}
          {o.reasons ? <Text variant="sm">{o.reasons}</Text> : null}
        </View>
      ))}

      {c.days.length > 0 ? <Heading>{t("voiceCase.daysTitle")}</Heading> : null}
      {c.days.map((d) => (
        <Row key={d.code} title={s.word(`voiceCase.day.${d.code}`)} caption={d.doneOn ? t("voiceCase.dayDone", { date: s.day(d.doneOn) }) : t("voiceCase.dayBy", { date: s.day(d.dueOn) })} right={d.late ? <Pill label={t("voiceCase.dayLate")} tone="danger" /> : undefined} />
      ))}

      {c.mayReply ? (
        <Words
          title={t("voiceCase.replyTitle")}
          intro={t(asked ? "voiceCase.answerIntro" : "voiceCase.replyIntro")}
          field={t("voiceCase.replyTitle")}
          file={t("voiceCase.replyFile")}
          button={t(asked ? "voiceCase.answerSend" : "voiceCase.replySend")}
          most={8000}
          path={`/api/v1/voice/cases/${encodeURIComponent(c.id)}/reply`}
          name="text"
          onDone={() => setSaid(t("voiceCase.replied"))}
        />
      ) : null}
      {c.mayAppeal && c.appealTo ? (
        <Words
          title={t("voiceCase.appealTitle")}
          intro={s.word(`voiceCase.appealIntro.${c.appealTo}`)}
          field={t("voiceCase.appealField")}
          file={t("voiceCase.appealFile")}
          button={t("voiceCase.appealSend")}
          most={4000}
          path={`/api/v1/voice/cases/${encodeURIComponent(c.id)}/appeal`}
          name="note"
          onDone={() => setSaid(t("iqac.appealRecorded"))}
        />
      ) : null}
    </Card>
  );
}

/** What a party writes into their own case, with one paper: an answer or an appeal. The words go to the door at once; sent, they are gone from here. */
export function Words({ title, intro, field, file, button, most, path, name, onDone }: { title: string; intro: string; field: string; file: string; button: string; most: number; path: string; name: "text" | "note"; onDone: () => void }) {
  const { t } = useSay();
  const client = useQueryClient();
  const [words, setWords] = useState("");
  const [paper, setPaper] = useState<Attached | null>(null);
  const send = useMutation({
    mutationFn: () => writeCase(t, path, { [name]: words.trim(), fileId: paper?.fileId ?? null }),
    onSuccess: async () => {
      setWords("");
      setPaper(null);
      onDone();
      await client.invalidateQueries({ queryKey: ["cases"] });
    },
    // The answer may have arrived, or somebody else's step closed the form: the case is read again. A refusal keeps what was typed.
    onError: (e) => (e instanceof ApiRefused && e.status === 409 ? void client.invalidateQueries({ queryKey: ["cases"] }) : undefined),
  });
  return (
    <>
      <Heading>{title}</Heading>
      <Text variant="sm" tone="muted">
        {intro}
      </Text>
      <Field label={field} value={words} onChangeText={setWords} multiline maxLength={most} />
      <AttachPaper label={file} value={paper} onChange={setPaper} disabled={send.isPending} />
      <Send label={button} busy={send.isPending} disabled={words.trim().length < 2} error={send.isError ? refusalWords(t, send.error) : null} onPress={() => send.mutate()} />
    </>
  );
}

/** The same question for a complaint typed on an older phone, or made before the form asked it: the committee reads nothing until it is answered. */
function Ask({ c, people, s, onDone }: { c: PartyCase; people: ComplaintPerson[]; s: Say; onDone: () => void }) {
  const { t } = s;
  const client = useQueryClient();
  const [about, setAbout] = useState<About>(NOBODY_YET);
  const send = useMutation({
    mutationFn: () => writeCase(t, `/api/v1/voice/cases/${encodeURIComponent(c.id)}/about`, { membershipIds: about.ids, typedNames: namesOf(about), noneOfThese: about.none }),
    onSuccess: async () => {
      onDone();
      await client.invalidateQueries({ queryKey: ["cases"] });
    },
  });
  return (
    <>
      <Heading>{t("voiceCase.askTitle")}</Heading>
      <Told tone="warn">{t("voiceCase.askBody")}</Told>
      <Text variant="sm" tone="muted">
        {t(c.kind === "RAGGING" ? "voiceCase.copyNoteRagging" : "voiceCase.copyNote")}
      </Text>
      <AboutFields kind={c.kind as OwnKind} people={people} value={about} onChange={setAbout} wanted={about.names.trim() !== ""} s={s} />
      <Send label={t("voiceCase.askSend")} busy={send.isPending} disabled={!answeredAbout(about) || namesWrong(about)} error={send.isError ? refusalWords(t, send.error) : null} onPress={() => send.mutate()} />
    </>
  );
}
