import { useState } from "react";
import { View } from "react-native";
import { useMutation } from "@tanstack/react-query";
import { CASE_STEPS, caseWrittenSchema, okSchema, type CaseDetail, type CaseOrderDecide, type CaseOrders, type CaseStepSave } from "@edulink/contracts";
import { Button, Card, Field, Text } from "@/components";
import { useTheme } from "@/lib/theme";
import { Confirm } from "../family/shared";
import { Chips, MultiChips } from "../staff/shared";
import { AttachPaper, Folded, instantTyped, line, refusalWords, Send, stepWords, TimeField, Told, useSay, writeCase, type Attached, type Say } from "./shared";

/** What the case page's forms send (24 Dec 2026): a step with its paper, somebody taken off, a proposal decided. Each goes at once or is refused. */

/** These have forms of their own, as on the web's components/cases/case-forms.tsx. */
const OWN_FORM = ["HEARING", "MEMBER_LET_IN", "STEPPED_ASIDE"];
type Members = NonNullable<CaseDetail["members"]>;
type Done = (said: string, warnings?: string[]) => Promise<void>;

/** The members of the committee to tick, each with the seat they hold, and whether they were entered by name alone. */
function MemberTicks({ label, members, values, onChange, s }: { label: string; members: Members; values: string[]; onChange: (ids: string[]) => void; s: Say }) {
  if (members.length === 0) return <Text tone="muted">{s.t("casePages.noMembers")}</Text>;
  return (
    <MultiChips
      label={label}
      values={values}
      options={members.map((m) => ({ value: m.id, label: [m.name, m.seat === "MEMBER" ? null : s.word(`iqac.committeeSeat.${m.seat}`), m.byName ? s.t("iqac.memberTyped") : null].filter(Boolean).join(", ") }))}
      onToggle={(id) => onChange(values.includes(id) ? values.filter((x) => x !== id) : [...values, id])}
    />
  );
}

export function StepForms({ c, s, onDone, onAside }: { c: CaseDetail; s: Say; onDone: Done; onAside: () => void }) {
  const { t } = s;
  const may = (what: string) => c.may.includes(what);
  const codes = CASE_STEPS.filter((code) => may(code) && !OWN_FORM.includes(code));
  const waiting = (c.members ?? []).filter((m) => m.waits);
  const letIn = may("MEMBER_LET_IN") && waiting.length > 0;
  if (codes.length === 0 && !may("HEARING") && !letIn && !may("STEPPED_ASIDE")) return null;
  return (
    <Card>
      {codes.length > 0 ? (
        <Folded title={t("casePages.stepFormTitle")} intro={t("casePages.stepFormIntro")}>
          {(close) => <OneStep c={c} codes={codes} s={s} onDone={(...x) => (close(), onDone(...x))} />}
        </Folded>
      ) : null}
      {may("HEARING") ? <Folded title={t("casePages.hearingTitle")}>{(close) => <OneStep c={c} codes={["HEARING"]} s={s} onDone={(...x) => (close(), onDone(...x))} />}</Folded> : null}
      {letIn ? (
        <Folded title={t("casePages.letInTitle")} intro={t("casePages.letInIntro")}>
          {(close) => <LetIn caseId={c.id} members={waiting} s={s} onDone={(...x) => (close(), onDone(...x))} />}
        </Folded>
      ) : null}
      {may("STEPPED_ASIDE") ? (
        <Folded title={t("casePages.asideTitle")} intro={t("casePages.asideIntro")}>
          {() => <Aside caseId={c.id} onDone={onAside} />}
        </Folded>
      ) : null}
    </Card>
  );
}

/** One dated step. A hearing asks who of the committee was there; any other asks whom it is about. */
function OneStep({ c, codes, s, onDone }: { c: CaseDetail; codes: readonly string[]; s: Say; onDone: Done }) {
  const { t } = s;
  const hearing = codes.length === 1 && codes[0] === "HEARING";
  const people = c.people.filter((p) => p.part !== "STEPPED_ASIDE");
  const [code, setCode] = useState(codes.length === 1 ? codes[0]! : "");
  // What the person complained of for ragging reads in the place of the complaint: the step is nothing without it.
  const telling = c.kind === "RAGGING" && code === "COPY_SENT";
  const [at, setAt] = useState("");
  const [partyId, setPartyId] = useState("");
  const [sat, setSat] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [paper, setPaper] = useState<Attached | null>(null);
  const [wrong, setWrong] = useState(false);
  const send = useMutation({
    mutationFn: async (when: string) => {
      const body: CaseStepSave = { code: code as CaseStepSave["code"], at: when, partyId: partyId || null, note: note.trim(), fileId: paper?.fileId ?? null, memberIds: sat };
      return caseWrittenSchema.parse(await writeCase(t, `/api/v1/cases/${encodeURIComponent(c.id)}/steps`, body));
    },
    onSuccess: (r) => onDone(t("casePages.stepSaved"), r.warnings),
  });
  const submit = () => {
    const when = instantTyped(at);
    setWrong(!when);
    if (when) send.mutate(when);
  };
  return (
    <>
      {hearing || codes.length === 1 ? null : <Chips label={t("casePages.fieldStep")} value={code} options={codes.map((x) => ({ value: x, label: stepWords(c.kind, x, "casePages", s) }))} onChange={setCode} />}
      {!hearing && codes.length === 1 ? <Text bold>{stepWords(c.kind, codes[0]!, "casePages", s)}</Text> : null}
      <TimeField label={t("casePages.fieldAt")} value={at} onChange={setAt} error={wrong ? t("casePhone.timeWrong") : null} />
      {hearing ? <MemberTicks label={t("casePages.fieldSat")} members={(c.members ?? []).filter((m) => !m.waits)} values={sat} onChange={setSat} s={s} /> : null}
      {!hearing && people.length > 0 ? (
        <Chips
          label={t("casePages.fieldAbout")}
          note={
            <Text variant="xs" tone="muted">
              {t("casePages.aboutHint")}
            </Text>
          }
          value={partyId}
          options={people.map((p) => ({ value: p.id, label: `${p.name}, ${s.word(`casePages.part.${p.part}`)}` }))}
          // A second press on the one chosen lets go of it: a step may be about nobody.
          onChange={(id) => setPartyId(id === partyId ? "" : id)}
        />
      ) : null}
      <Field label={t("casePages.fieldNote")} hint={telling ? t("casePages.toldHint") : undefined} value={note} onChangeText={setNote} multiline maxLength={4000} />
      <AttachPaper label={t("casePages.fieldPaper")} value={paper} onChange={setPaper} disabled={send.isPending} />
      <Send label={t(hearing ? "casePages.saveHearing" : "casePages.saveStep")} busy={send.isPending} disabled={!code || !at.trim() || (telling && !note.trim())} error={send.isError ? refusalWords(t, send.error) : null} onPress={submit} />
    </>
  );
}

function LetIn({ caseId, members, s, onDone }: { caseId: string; members: Members; s: Say; onDone: Done }) {
  const { t } = s;
  const [ids, setIds] = useState<string[]>([]);
  const send = useMutation({
    mutationFn: async () => caseWrittenSchema.parse(await writeCase(t, `/api/v1/cases/${encodeURIComponent(caseId)}/steps`, { code: "MEMBER_LET_IN", at: new Date().toISOString(), memberIds: ids })),
    onSuccess: (r) => onDone(t("casePages.stepSaved"), r.warnings),
  });
  return (
    <>
      <MemberTicks label={t("casePages.fieldLetIn")} members={members} values={ids} onChange={setIds} s={s} />
      <Send label={t("casePages.saveLetIn")} busy={send.isPending} disabled={ids.length === 0} error={send.isError ? refusalWords(t, send.error) : null} onPress={() => send.mutate()} />
    </>
  );
}

/** Too close to the case to go on with it: asked once more, as it cannot be taken back. */
function Aside({ caseId, onDone }: { caseId: string; onDone: () => void }) {
  const { t } = useSay();
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const send = useMutation({ mutationFn: () => writeCase(t, `/api/v1/cases/${encodeURIComponent(caseId)}/steps`, { code: "STEPPED_ASIDE", at: new Date().toISOString(), note: note.trim() }), onSuccess: onDone, onError: () => setAsking(false) });
  return (
    <>
      <Field label={t("casePages.asideNote")} value={note} onChangeText={setNote} multiline maxLength={4000} />
      {asking ? <Confirm question={t("casePages.asideAsk")} confirmLabel={t("casePages.asideButton")} busy={send.isPending} onConfirm={() => send.mutate()} onCancel={() => setAsking(false)} /> : <Send label={t("casePages.asideButton")} variant="secondary" busy={send.isPending} error={send.isError ? refusalWords(t, send.error) : null} onPress={() => setAsking(true)} />}
    </>
  );
}

/** Under somebody entered by mistake, as the web's components/cases/take-off.tsx: why, asked once more, and the case is rid of them. */
export function TakeOff({ caseId, partyId, name, onDone }: { caseId: string; partyId: string; name: string; onDone: Done }) {
  const { t } = useSay();
  const th = useTheme();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const send = useMutation({
    mutationFn: async () => caseWrittenSchema.parse(await writeCase(t, `/api/v1/cases/${encodeURIComponent(caseId)}/people/${encodeURIComponent(partyId)}/remove`, { reason: reason.trim() })),
    onSuccess: (r) => onDone(t("casePages.personGone"), r.warnings),
    onError: () => setAsking(false),
  });
  return (
    <View style={{ gap: th.space[2], paddingBottom: th.space[2] }}>
      <Button label={t("casePages.takeOff")} accessibilityLabel={`${t("casePages.takeOff")}: ${name}`} variant="ghost" accessibilityState={{ expanded: open }} onPress={() => (setOpen((x) => !x), setAsking(false))} style={{ alignSelf: "flex-start" }} />
      {open ? <Field label={t("casePages.takeOffWhy")} value={reason} onChangeText={setReason} maxLength={400} editable={!asking} /> : null}
      {open && asking ? <Confirm question={t("casePages.takeOffAsk")} confirmLabel={t("casePages.takeOff")} busy={send.isPending} onConfirm={() => send.mutate()} onCancel={() => setAsking(false)} /> : null}
      {open && !asking ? <Send label={t("common.confirm")} variant="secondary" busy={send.isPending} disabled={reason.trim().length < 4} error={send.isError ? refusalWords(t, send.error) : null} onPress={() => setAsking(true)} /> : null}
    </View>
  );
}

/** A proposal decided by somebody other than whoever made it; for the anti-ragging committee, with who was there. */
export function Decide({ o, order, members, s, onDone }: { o: CaseOrders; order: CaseOrders["items"][number]; members: Members; s: Say; onDone: Done }) {
  const { t } = s;
  return <Folded title={t("casePages.decide")}>{(close) => <Decision o={o} order={order} members={members} s={s} onDone={(...x) => (close(), onDone(...x))} />}</Folded>;
}
function Decision({ o, order, members, s, onDone }: { o: CaseOrders; order: CaseOrders["items"][number]; members: Members; s: Say; onDone: Done }) {
  const { t } = s;
  const arc = o.inNameOf.includes("ARC");
  const [approve, setApprove] = useState<"" | "YES" | "NO">("");
  const [inNameOf, setInNameOf] = useState(o.inNameOf[0] ?? "");
  const [sat, setSat] = useState<string[]>([]);
  const [reasons, setReasons] = useState("");
  const [at, setAt] = useState("");
  const [paper, setPaper] = useState<Attached | null>(null);
  const [wrong, setWrong] = useState(false);
  const send = useMutation({
    mutationFn: async (when: string | null) => {
      const body: CaseOrderDecide = { approve: approve === "YES", inNameOf: inNameOf as CaseOrderDecide["inNameOf"], reasons: reasons.trim(), ...(when ? { at: when } : {}), ...(arc ? { memberIds: sat } : {}), fileId: paper?.fileId ?? null };
      return okSchema.parse(await writeCase(t, `/api/v1/cases/${encodeURIComponent(o.id)}/orders/${encodeURIComponent(order.id)}/decide`, body));
    },
    onSuccess: () => onDone(t("casePages.decided")),
  });
  const submit = () => {
    const when = at.trim() ? instantTyped(at) : null;
    const bad = at.trim() !== "" && !when;
    setWrong(bad);
    if (!bad) send.mutate(when);
  };
  return (
    <>
      <Told tone="accent">{line(s.word(`casePages.action.${order.actionCode}`), o.people.find((p) => p.id === order.partyId)?.name)}</Told>
      <Chips label={t("casePages.fieldDecision")} value={approve} options={[{ value: "YES", label: t("casePages.decisionYes") }, { value: "NO", label: t("casePages.decisionNo") }]} onChange={setApprove} />
      <Chips label={t("casePages.fieldInName")} value={inNameOf} options={o.inNameOf.map((code) => ({ value: code, label: s.word(`casePages.authority.${code}`) }))} onChange={setInNameOf} />
      {arc ? <MemberTicks label={t("casePages.fieldSat")} members={members.filter((m) => !m.waits)} values={sat} onChange={setSat} s={s} /> : null}
      <Field label={t("casePages.fieldReasons")} value={reasons} onChangeText={setReasons} multiline maxLength={4000} />
      <TimeField label={t("casePages.fieldDecidedAt")} value={at} onChange={setAt} hint={t("casePages.decidedHint")} error={wrong ? t("casePhone.timeWrong") : null} />
      <AttachPaper label={t(arc ? "casePages.fieldPaper" : "casePages.fieldDecisionPaper")} value={paper} onChange={setPaper} disabled={send.isPending} />
      {approve === "" ? (
        <Text variant="xs" tone="muted">
          {t("casePhone.chooseDecision")}
        </Text>
      ) : null}
      <Send label={t("casePages.saveDecision")} busy={send.isPending} disabled={approve === "" || (approve === "NO" && reasons.trim().length < 4)} error={send.isError ? refusalWords(t, send.error) : null} onPress={submit} />
    </>
  );
}
