import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FACULTY_DESIGNATIONS, FACULTY_QUALIFICATIONS, TEACHER_POST_KINDS, teacherDegreeSaveSchema, teacherHistoriesSchema, teacherPostSaveSchema, type TeacherDegreeView, type TeacherHistory, type TeacherPostView } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Failed, Field, Loading, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { Confirm, formatDateKey, Pill } from "../family/shared";
import { Chips, Notice, openWeb } from "../staff/shared";

const PATH = "/api/v1/iqac/faculty-records/history";
const KEY = ["iqac", "teacher-history"] as const;
const TONE = { WAITING: "warn", CONFIRMED: "ok", RETURNED: "danger" } as const;
type Kind = "DEGREE" | "POST" | "RANK";
type Row = TeacherDegreeView | TeacherPostView;
const isDegree = (r: Row): r is TeacherDegreeView => "level" in r;

/**
 * My degrees, posts elsewhere and ranks here (24 December 2026), as the card of the same name on the web's
 * /faculty/profile: each with whether the office has confirmed it, or what it asked to put right. The teacher adds,
 * corrects and removes their own; the subjects and the eligibility tests are written on the web.
 */
export function TeacherHistoryCard() {
  const t = useT();
  const th = useTheme();
  const qc = useQueryClient();
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const [adding, setAdding] = useState<Kind | null>(null);
  const query = useQuery({ queryKey: KEY, queryFn: async () => teacherHistoriesSchema.parse(unwrap(await api().get(PATH))) });
  const done = (text: string) => {
    setAdding(null);
    setNotice({ tone: "ok", text });
    void qc.invalidateQueries({ queryKey: ["iqac"] });
  };
  const failed = (e: Error) => setNotice({ tone: "danger", text: e.message });
  if (query.isPending) return <Loading />;
  if (query.isError) return <Failed message={query.error.message} onRetry={() => void query.refetch()} />;
  const h = query.data.items[0];
  if (!h) return null;
  const parts: { kind: Kind; title: TranslationKey; add: TranslationKey; rows: Row[] }[] = [
    { kind: "DEGREE", title: "teacherHistory.degreesTitle", add: "teacherHistory.addDegree", rows: h.degrees },
    { kind: "POST", title: "teacherHistory.postsTitle", add: "teacherHistory.addPost", rows: h.posts.filter((p) => p.kind !== "HERE") },
    { kind: "RANK", title: "teacherHistory.ranksTitle", add: "teacherHistory.addRank", rows: h.posts.filter((p) => p.kind === "HERE") },
  ];
  return (
    <Card title={t("teacherHistory.title")}>
      <Text variant="sm" tone="muted">{t("teacherHistory.introOwn")}</Text>
      <Text variant="sm" tone="muted">{readLine(t, h)}</Text>
      <Text variant="sm" tone="muted">{t("teacherHistory.countNote")}</Text>
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {parts.map((part) => (
        <View key={part.kind} style={{ gap: th.space[2], paddingTop: th.space[2] }}>
          <Text bold>{t(part.title)}</Text>
          {part.rows.length === 0 ? <Text variant="sm" tone="muted">{t("teacherHistory.none")}</Text> : null}
          {part.rows.map((r) => (
            <Entry key={r.id} row={r} kind={part.kind} onDone={done} onFailed={failed} />
          ))}
          {adding === part.kind ? <EntryForm kind={part.kind} onDone={done} onCancel={() => setAdding(null)} /> : <Button label={t(part.add)} variant="secondary" onPress={() => setAdding(part.kind)} />}
        </View>
      ))}
      <Text bold>{t("teacherHistory.teachesTitle")}</Text>
      <Text variant="sm">{h.subjects.length ? h.subjects.join(", ") : t("teacherHistory.noSubjects")}</Text>
      {h.eligibility.map((e, i) => (
        <Text key={i} variant="sm">{[`${e.test}: ${e.subject}`, e.year].filter(Boolean).join(", ")}</Text>
      ))}
      <Text variant="sm" tone="muted">{t(h.hasRecord ? "teacherHistory.phoneTeaches" : "teacherHistory.refuseNoRecord")}</Text>
      {h.hasRecord ? <Button label={t("mobile.openOnWeb")} variant="ghost" onPress={() => openWeb("/faculty/profile")} /> : null}
    </Card>
  );
}

/** What the confirmed entries put on the faculty record, as the web's own line. */
function readLine(t: ReturnType<typeof useT>, h: TeacherHistory): string {
  const { highestQualification: degree, designation, experienceBeforeYears: years } = h.record;
  const what = [degree ? t(`iqac.qualification.${degree}`) : null, designation ? t(`iqac.designation.${designation}`) : null, years === undefined ? null : t("teacherHistory.years", { n: years })].filter(Boolean);
  if (!what.length) return t(h.hasRecord ? "teacherHistory.readTyped" : "teacherHistory.readNoRecord");
  return t(h.hasRecord ? "teacherHistory.readNow" : "teacherHistory.readLater", { what: what.join(" · ") }).replace("..", "."); // "Ph.D." brings its own full stop.
}

/** An entry's own words: what it is, and the line under it. */
export function entryWords(t: ReturnType<typeof useT>, day: (key: string) => string, row: Row): { title: string; line: string } {
  const period = (p: TeacherPostView) => (p.toKey ? t("teacherHistory.period", { from: day(p.fromKey), to: day(p.toKey) }) : t("teacherHistory.since", { from: day(p.fromKey) }));
  if (isDegree(row)) return { title: [row.title, row.subject].filter(Boolean).join(", "), line: [t(`iqac.qualification.${row.level}`), row.university, String(row.year), row.division].filter(Boolean).join(" · ") };
  if (row.kind === "HERE") return { title: t(`iqac.designation.${row.post}` as TranslationKey), line: period(row) };
  return { title: `${row.post}, ${row.employer}`, line: [t(`teacherHistory.kind.${row.kind}`), period(row)].join(" · ") };
}

type Answer = { onDone: (text: string) => void; onFailed: (e: Error) => void };
function Entry({ row, kind, onDone, onFailed }: Answer & { row: Row; kind: Kind }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const [open, setOpen] = useState<"change" | "remove" | null>(null);
  const day = (key: string) => formatDateKey(key, locale);
  const remove = useMutation({
    mutationFn: async () => teacherHistoriesSchema.parse(unwrap(await api().post(PATH, { remove: { what: kind === "DEGREE" ? "DEGREE" : "POST", id: row.id, version: row.version } }))),
    onSuccess: () => onDone(t("teacherHistory.removed")),
    onError: (e: Error) => {
      setOpen(null);
      onFailed(e);
    },
  });
  const confirmed = row.state === "CONFIRMED";
  const { title, line } = entryWords(t, day, row);
  const state = confirmed ? t(row.confirmedByName ? "teacherHistory.confirmedBy" : "teacherHistory.confirmedOn", { name: row.confirmedByName ?? "", date: row.confirmedOn ? day(row.confirmedOn) : "" }) : t(row.state === "WAITING" ? "teacherHistory.stateWaiting" : "teacherHistory.stateReturned");
  return (
    <View style={{ gap: th.space[1], paddingVertical: th.space[2] }}>
      <Text bold>{title}</Text>
      <Text variant="sm" tone="muted">{line}</Text>
      <Pill label={state} tone={TONE[row.state]} />
      {row.returnedReason ? <Text variant="sm">{t("teacherHistory.putRight", { reason: row.returnedReason })}</Text> : null}
      {open === "change" ? (
        <>
          {confirmed ? <Text variant="sm" tone="warn">{t("teacherHistory.changeConfirmed")}</Text> : null}
          <EntryForm kind={kind} row={row} onDone={(text) => { setOpen(null); onDone(text); }} onCancel={() => setOpen(null)} />
        </>
      ) : open === "remove" ? (
        <Confirm question={t(confirmed ? "teacherHistory.removeConfirmedAsk" : "teacherHistory.removeAsk")} confirmLabel={t("teacherHistory.remove")} busy={remove.isPending} onConfirm={() => remove.mutate()} onCancel={() => setOpen(null)} />
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
          <Button label={t("teacherHistory.change")} variant="ghost" onPress={() => setOpen("change")} />
          <Button label={t("teacherHistory.remove")} variant="ghost" onPress={() => setOpen("remove")} />
        </View>
      )}
    </View>
  );
}

function EntryForm({ kind, row, onDone, onCancel }: Pick<Answer, "onDone"> & { kind: Kind; row?: Row; onCancel: () => void }) {
  const t = useT();
  // Said above the button that was pressed: the card's own notice stands over the lists, off the screen from here.
  const [error, setError] = useState<string | null>(null);
  const degree = row && isDegree(row) ? row : undefined;
  const post = row && !isDegree(row) ? row : undefined;
  const [f, setF] = useState({
    level: degree?.level ?? "", title: degree?.title ?? "", subject: degree?.subject ?? "", university: degree?.university ?? "", year: degree ? String(degree.year) : "", division: degree?.division ?? "",
    kind: post?.kind ?? (kind === "RANK" ? "HERE" : ""), post: post?.post ?? "", employer: post?.employer ?? "", fromKey: post?.fromKey ?? "", toKey: post?.toKey ?? "",
  });
  const set = (k: keyof typeof f) => (v: string) => {
    setError(null);
    setF((now) => ({ ...now, [k]: v }));
  };
  const standing = row ? { id: row.id, version: row.version } : {};
  const read = kind === "DEGREE"
    ? teacherDegreeSaveSchema.safeParse({ ...standing, level: f.level, title: f.title, subject: f.subject, university: f.university, year: Number(f.year), division: f.division.trim() || null })
    : teacherPostSaveSchema.safeParse({ ...standing, kind: f.kind, post: f.post, employer: f.employer, fromKey: f.fromKey.trim(), toKey: f.toKey.trim() || null });
  const send = useMutation({
    mutationFn: async () => teacherHistoriesSchema.parse(unwrap(await api().post(PATH, kind === "DEGREE" ? { degree: read.data } : { post: read.data }))),
    onMutate: () => setError(null),
    onSuccess: () => onDone(t("teacherHistory.saved")),
    onError: (e: Error) => setError(e.message),
  });
  const date = { hint: t("teacherHistory.phoneDate"), placeholder: "YYYY-MM-DD", autoCapitalize: "none", keyboardType: "numbers-and-punctuation", maxLength: 10 } as const;
  return (
    <>
      {kind === "DEGREE" ? (
        <>
          <Chips label={t("teacherHistory.levelField")} value={f.level} onChange={set("level")} options={FACULTY_QUALIFICATIONS.map((k) => ({ value: k as string, label: t(`iqac.qualification.${k}`) }))} />
          <Field label={t("teacherHistory.titleField")} value={f.title} onChangeText={set("title")} maxLength={160} />
          <Field label={t("teacherHistory.subjectField")} value={f.subject} onChangeText={set("subject")} maxLength={120} />
          <Field label={t("teacherHistory.universityField")} value={f.university} onChangeText={set("university")} maxLength={160} />
          <Field label={t("teacherHistory.yearField")} value={f.year} onChangeText={set("year")} keyboardType="number-pad" maxLength={4} />
          <Field label={t("teacherHistory.divisionField")} value={f.division} onChangeText={set("division")} maxLength={60} />
        </>
      ) : (
        <>
          {kind === "RANK" ? (
            <Chips label={t("teacherHistory.rankField")} value={f.post} onChange={set("post")} options={FACULTY_DESIGNATIONS.map((k) => ({ value: k as string, label: t(`iqac.designation.${k}`) }))} />
          ) : (
            <>
              <Chips label={t("teacherHistory.kindField")} value={f.kind} onChange={set("kind")} options={TEACHER_POST_KINDS.filter((k) => k !== "HERE").map((k) => ({ value: k as string, label: t(`teacherHistory.kind.${k}`) }))} />
              <Field label={t("teacherHistory.postField")} value={f.post} onChangeText={set("post")} maxLength={120} />
              <Field label={t("teacherHistory.employerField")} value={f.employer} onChangeText={set("employer")} maxLength={160} />
            </>
          )}
          <Field label={t("teacherHistory.fromField")} value={f.fromKey} onChangeText={set("fromKey")} {...date} />
          <Field label={t("teacherHistory.toField")} value={f.toKey} onChangeText={set("toKey")} {...date} hint={`${t("teacherHistory.toHint")} ${t("teacherHistory.phoneDate")}`} />
        </>
      )}
      {error ? <Notice text={error} tone="danger" /> : null}
      <Button label={t("teacherHistory.save")} busy={send.isPending} disabled={!read.success || send.isPending} onPress={() => send.mutate()} />
      <Button label={t("common.cancel")} variant="ghost" disabled={send.isPending} onPress={onCancel} />
    </>
  );
}
