import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  academicYearOf,
  academicYearWindow,
  corpsDeskSchema,
  examSquadDeskSchema,
  labDeskSchema,
  malpracticeReportedSchema,
  LESSON_GRADES,
  practicalSavedSchema,
  practicalSheetSchema,
  researchDeskSchema,
  RESEARCH_DETAIL_KINDS,
  RESEARCH_KINDS,
  savedForExperiment,
  streamRecordsCountSchema,
  streamRecordsIdSchema,
  teachingPracticeDeskSchema,
  type CorpsCode,
  type CorpsDesk,
  type DutyCode,
  type PracticalSheet,
  type RoleCode,
  type SchoolModuleCode,
  type TeachingPracticeCourse,
  type TeachingPracticeDesk,
} from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Field, Loading, PageTurner, Row, Screen, Stat, SwitchRow, Text, useToast } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { usePrivateScreen } from "@/lib/private-screen";
import { useRole, useSession } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { Chips, MultiChips } from "../staff/shared";
import { Confirm, formatDateKey, openWeb } from "../family/shared";
import { closedWords, useActivityDays, useActivityLines, YearChips, yearWords } from "../iqac/activity-row";
import { todayKey } from "../teacher/support";
import { formatDate, formatDateTime } from "@/lib/dates";

/**
 * THE DUTIES' DESKS ON THE PHONE (5 Oct 2026), the web's /duties/<x> pages and
 * the practical record: the lab in-charge's desk, teaching practice, the NSS
 * and NCC units, the research dean's read and the exam flying squad, each
 * guarded as AntiRaggingScreen is (duties.tsx) — a FACULTY or HOD holding the
 * duty, or the office and the head (and the exam controller for the squad),
 * while the duty's module is on — and the practical record a course's teacher
 * keeps and signs. Every write is one POST through useMutation, a toast and a
 * refetch; the server decides who may write and says so in the answer
 * (canWrite, canSign, canObserve, canEdit), so the phone only draws the forms
 * it is told to.
 */

type T = ReturnType<typeof useT>;

/** Who reads a desk: the readers by role, or a FACULTY or HOD holding the duty (any FACULTY or HOD when `duty` is null). */
function useDeskGuard(duty: DutyCode | null, module: SchoolModuleCode, readers: readonly RoleCode[]) {
  const session = useSession();
  const me = session.status === "signed-in" ? session.me : null;
  const role = me?.active.role ?? null;
  const teacher = role === "FACULTY" || role === "HOD";
  const holder = teacher && (duty === null || (me?.duties ?? []).includes(duty));
  const holds = holder || (role !== null && readers.includes(role));
  const on = (me?.modules ?? []).includes(module);
  return { holds, on, holder };
}

/** The refusal in place of a desk: who it is for, or that the module is off. Nothing is asked of the server. */
function Refused({ title, body, icon }: { title: string; body: string; icon: string }) {
  const t = useT();
  const router = useRouter();
  return (
    <Screen title={title}>
      <Empty icon={icon} title={title} body={body} action={<Button label={t("nav.more")} variant="secondary" onPress={() => router.push("/(app)/more" as never)} />} />
    </Screen>
  );
}

function refusal(guard: { holds: boolean; on: boolean }, title: string, t: T, notHeld: TranslationKey = "duties.refuseNoDuty", icon = "shield"): ReactNode {
  if (!guard.holds) return <Refused title={title} body={t(notHeld)} icon={icon} />;
  if (!guard.on) return <Refused title={title} body={t("duties.moduleOff")} icon="puzzle" />;
  return null;
}

function StatRow({ children }: { children: ReactNode }) {
  const th = useTheme();
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>{children}</View>;
}

/** A row that ticks on and off: a checkbox at least the tap height. */
function Tick({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
  const th = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={on}
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={onToggle}
      style={({ pressed }) => ({ minHeight: th.tap, flexDirection: "row", alignItems: "center", gap: th.space[2], paddingHorizontal: th.space[3], borderRadius: th.radius.md, borderWidth: 1, borderColor: on ? th.accent : th.border, backgroundColor: on ? th.accentSoft : th.surface, opacity: pressed ? 0.8 : 1 })}
    >
      <Text variant="sm" bold={on} tone={on ? "accent" : "fg"} style={{ flex: 1 }}>
        {label}
      </Text>
    </Pressable>
  );
}

function toggle(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

/** A write's mutation: the server's sentence as a danger toast, the saved sentence and a refetch on success. */
function useWrite<A, R>(fn: (args: A) => Promise<R>, saved: (r: R) => string | null, refetch: () => unknown) {
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r: R) => {
      const said = saved(r);
      if (said !== null) toast.show(said, "ok");
      void refetch();
    },
    onError: (e: Error) => toast.show(e.message, "danger"),
  });
}

/** "2026-10-05T09:30:00Z" as the reader's day and time on the device's clock; the ISO text if it cannot be read. */
function when(iso: string, _locale?: string): string {
  return formatDateTime(iso);
}

/* ----------------------------------------------------------- sign rows */

/** Unsigned practical-record rows, ticked by default, and one action that signs the ticked ones. */
function SignRows({ rows, line, onSigned }: { rows: { id: string }[]; line: (row: { id: string }) => string; onSigned: () => unknown }) {
  const t = useT();
  const th = useTheme();
  const [off, setOff] = useState<string[]>([]);
  const ticked = rows.map((r) => r.id).filter((id) => !off.includes(id));
  const sign = useWrite(
    async (recordIds: string[]) => streamRecordsCountSchema.parse(unwrap(await api().post("/api/v1/stream-records/practicals/sign", { recordIds }))),
    (r) => t(r.count > 0 ? "streamRecords.practicalSigned" : "streamRecords.nothingToSign"),
    onSigned,
  );
  return (
    <View style={{ gap: th.space[2] }}>
      {rows.map((r) => (
        <Tick key={r.id} label={line(r)} on={ticked.includes(r.id)} onToggle={() => setOff((o) => toggle(o, r.id))} />
      ))}
      <Button label={t("streamRecords.practicals.sign")} variant="secondary" busy={sign.isPending} disabled={ticked.length === 0} onPress={() => sign.mutate(ticked)} />
    </View>
  );
}

/* --------------------------------------------------------------- the lab */

/** The lab in-charge's desk: GET /api/v1/duties/lab. The labs and their stock, the batch rosters, the rows to sign (a holder signs them here), the breakage log. */
export function LabDeskScreen() {
  const t = useT();
  const { locale } = useLocale();
  const router = useRouter();
  const guard = useDeskGuard("LAB_INCHARGE", "ACADEMICS", ["ADMIN", "PRINCIPAL"]);
  const desk = useQuery({ queryKey: ["duties", "lab"], enabled: guard.holds && guard.on, queryFn: async () => labDeskSchema.parse(unwrap(await api().get("/api/v1/duties/lab"))) });
  const title = t("duties.lab.title");
  const refused = refusal(guard, title, t);
  if (refused) return refused;
  const d = desk.data;
  return (
    <Screen title={title} description={t("duties.lab.intro")} refreshing={desk.isRefetching} onRefresh={() => void desk.refetch()}>
      {desk.isPending ? <Loading /> : null}
      {desk.isError ? <Failed message={desk.error.message} onRetry={() => void desk.refetch()} /> : null}
      {d ? (
        <>
          <StatRow>
            <Stat label={t("duties.lab.statLabs")} value={d.labs.length} />
            <Stat label={t("duties.lab.statBatches")} value={d.divisions.reduce((a, x) => a + x.batches.length, 0)} />
            <Stat label={t("duties.lab.statToSign")} value={d.toSignTotal ?? d.toSign.length} tone={d.toSign.length ? "warn" : "ok"} />
            <Stat label={t("duties.lab.statBreakages")} value={d.breakages.length} />
          </StatRow>
          <Card title={t("duties.lab.labsTitle")}>
            <Text variant="sm" tone="muted">
              {t(d.inventoryOn ? "duties.lab.labsBody" : "duties.lab.labsNoStores")}
            </Text>
            {d.labs.length === 0 ? <Text tone="muted">{t("duties.lab.noLabsBody")}</Text> : null}
            {d.labs.map((lab) => (
              <Row
                key={lab.roomId}
                icon="lightbulb"
                title={`${lab.name} · ${t("duties.lab.seats", { count: lab.capacity })}`}
                caption={
                  d.inventoryOn
                    ? [...lab.stock.map((s) => t("duties.lab.stockLine", { name: s.itemName, code: s.itemCode, quantity: s.quantity, unit: s.unit })), ...lab.assets.map((a) => t("duties.lab.assetLine", { tag: a.tagNumber, name: a.name }))].join("\n") || t("duties.lab.nothingKept")
                    : undefined
                }
              />
            ))}
          </Card>
          <Card title={t("duties.lab.batchesTitle")}>
            {d.divisions.length === 0 ? <Text tone="muted">{t("duties.lab.noBatches")}</Text> : null}
            {d.divisions.map((div) => (
              <Row
                key={div.divisionId}
                icon="users"
                title={div.name}
                caption={[
                  div.batches.map((b) => t("duties.lab.batchLine", { name: b.name, names: b.members.map((m) => m.name).join(", ") || "—" })).join("\n") || t("streamRecords.batches.none"),
                  // The day a re-split made now takes effect (R-24, risks batch 5 Oct 2026); absent from a read that does not carry it.
                  typeof div.changesFrom === "string" ? t("riskDecisions.labChangesFrom", { date: formatDateKey(div.changesFrom, locale) }) : div.changesFrom === null ? t("riskDecisions.labChangesFromStart") : null,
                ]
                  .filter(Boolean)
                  .join("\n")}
              />
            ))}
          </Card>
          <Card title={t("duties.lab.signTitle")}>
            <Text variant="sm" tone="muted">
              {t("duties.lab.signBody")}
            </Text>
            {d.toSign.length === 0 ? <Text tone="muted">{t("duties.lab.nothingToSign")}</Text> : null}
            {(d.toSignTotal ?? 0) > d.toSign.length ? <Text variant="sm" tone="muted">{t("duties.lab.signShown", { shown: d.toSign.length, total: d.toSignTotal ?? 0 })}</Text> : null}
            {d.toSign.length > 0 && guard.holder ? (
              <SignRows rows={d.toSign} line={(row) => labSignLine(t, d.toSign.find((x) => x.id === row.id)!)} onSigned={() => desk.refetch()} />
            ) : null}
            {d.toSign.length > 0 && !guard.holder ? d.toSign.map((r) => <Row key={r.id} title={labSignLine(t, r)} />) : null}
            {guard.holder ? <Button label={t("duties.lab.openRecord")} variant="ghost" onPress={() => router.push("/(app)/practicals" as never)} /> : null}
          </Card>
          <Card title={t("duties.lab.breakageTitle")}>
            <Text variant="sm" tone="muted">
              {t(d.inventoryOn ? "duties.lab.breakageBody" : "duties.lab.breakageNoStores")}
            </Text>
            {d.inventoryOn && d.breakages.length === 0 ? <Text tone="muted">{t("duties.lab.noBreakages")}</Text> : null}
            {d.breakages.map((b) => (
              <Row key={b.id} title={`${b.itemName} (${b.itemCode}) · ${b.quantity}`} caption={[formatDate(b.at), b.location, b.note, b.byName].filter(Boolean).join(" · ")} />
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

function labSignLine(t: T, r: { courseCode: string; experimentNo: number; title: string; studentName: string; performedOn: string }): string {
  return t("duties.lab.signLine", { course: r.courseCode, n: r.experimentNo, title: r.title, student: r.studentName, day: formatDate(r.performedOn) });
}

/* ------------------------------------------------- the practical record */

/** The practical record: GET /api/v1/stream-records/practicals. The courses with practicals as chips, one course's record by student, a form for the next experiment (canWrite) and the rows to sign (canSign). */
export function PracticalsScreen() {
  const t = useT();
  const router = useRouter();
  const guard = useDeskGuard(null, "ACADEMICS", ["ADMIN", "PRINCIPAL"]);
  const [offeringId, setOfferingId] = useState<string | null>(null);
  const sheet = useQuery({
    queryKey: ["stream-records", "practicals", offeringId ?? "first"],
    enabled: guard.holds && guard.on,
    queryFn: async () => practicalSheetSchema.parse(unwrap(await api().get(`/api/v1/stream-records/practicals${offeringId ? `?offeringId=${offeringId}` : ""}`))),
  });
  const title = t("streamRecords.practicals.title");
  const refused = refusal(guard, title, t, "streamRecords.refuseNotYourOffering", "clipboard");
  if (refused) return refused;
  const s = sheet.data;
  const offering = s?.offerings.find((o) => o.offeringId === s.offeringId) ?? null;
  const writable = s?.writeFor ? s.students.filter((x) => s.writeFor!.includes(x.studentMembershipId)) : (s?.students ?? []);
  const experiments = s ? [...new Set(s.records.map((r) => r.experimentNo))].sort((a, b) => a - b) : [];
  const unsigned = s ? s.records.filter((r) => !r.signed) : [];
  return (
    <Screen title={title} description={t("streamRecords.practicals.intro")} refreshing={sheet.isRefetching} onRefresh={() => void sheet.refetch()}>
      {sheet.isPending ? <Loading /> : null}
      {sheet.isError ? <Failed message={sheet.error.message} onRetry={() => void sheet.refetch()} /> : null}
      {s && s.offerings.length === 0 ? (
        <Empty icon="clipboard" title={t("streamRecords.practicals.noneTitle")} body={t("streamRecords.practicals.noneBody")} action={<Button label={t("streamRecords.practicals.noneAction")} variant="secondary" onPress={() => router.push("/(app)" as never)} />} />
      ) : null}
      {s && s.offerings.length > 0 ? (
        <Card title={t("streamRecords.practicals.offeringsTitle")}>
          <Chips label={t("streamRecords.practicals.offeringsBody")} value={s.offeringId ?? ""} options={s.offerings.map((o) => ({ value: o.offeringId, label: [o.courseCode, o.divisionName].filter(Boolean).join(" · ") }))} onChange={setOfferingId} />
        </Card>
      ) : null}
      {s && offering ? (
        <Card title={`${offering.courseCode} · ${offering.courseName}`}>
          <Text variant="sm" tone="muted">
            {t("streamRecords.practicals.sheetBody", { faculty: offering.facultyName ?? "—", students: s.students.length, experiments: experiments.length })}
          </Text>
          {s.students.length === 0 ? <Text tone="muted">{t("streamRecords.practicals.noStudents")}</Text> : null}
          {s.students.map((st) => {
            const rows = s.records.filter((r) => r.studentMembershipId === st.studentMembershipId).sort((a, b) => a.experimentNo - b.experimentNo);
            return (
              <Row
                key={st.studentMembershipId}
                title={[st.rollNumber ?? "—", st.name, st.batchName ? t("streamRecords.batchN", { name: st.batchName }) : null].filter(Boolean).join(" · ")}
                caption={rows.map((r) => `${t("streamRecords.practicals.expN", { n: r.experimentNo })}: ${r.marks ?? "✓"}${r.signed ? ` · ${t("streamRecords.practicals.signedBy", { name: r.signedByName ?? "" })}` : ""}`).join("\n") || undefined}
              />
            );
          })}
        </Card>
      ) : null}
      {s && offering && s.canWrite && writable.length > 0 ? <ExperimentForm key={offering.offeringId} offeringId={offering.offeringId} students={writable} records={s.records} nextNo={(experiments[experiments.length - 1] ?? 0) + 1} onSaved={() => sheet.refetch()} /> : null}
      {s && offering && s.canSign && unsigned.length > 0 ? (
        <Card title={t("streamRecords.practicals.signTitle")}>
          <Text variant="sm" tone="muted">
            {t("streamRecords.practicals.signBody", { count: unsigned.length })}
          </Text>
          <SignRows
            rows={unsigned}
            line={(row) => {
              const r = unsigned.find((x) => x.id === row.id)!;
              return t("streamRecords.practicals.signLine", { n: r.experimentNo, title: r.title, student: r.studentName, day: formatDate(r.performedOn) });
            }}
            onSigned={() => sheet.refetch()}
          />
        </Card>
      ) : null}
    </Screen>
  );
}

function ExperimentForm({ offeringId, students, records, nextNo, onSaved }: { offeringId: string; students: { studentMembershipId: string; name: string }[]; records: PracticalSheet["records"]; nextNo: number; onSaved: () => unknown }) {
  const t = useT();
  const th = useTheme();
  const [no, setNo] = useState(String(nextNo));
  const [typedTitle, setTitle] = useState<string | null>(null);
  const [day, setDay] = useState(todayKey());
  const [moveDay, setMoveDay] = useState(false);
  const [off, setOff] = useState<string[]>([]);
  const [marks, setMarks] = useState<Record<string, string>>({});
  // The row as it stood when its mark was first typed over, by experiment and student: a refresh must not pass a newer
  // one off as the row the teacher saw.
  const [was, setWas] = useState<Record<string, PracticalSheet["records"][number] | null>>({});
  const [kept, setKept] = useState<string | null>(null);
  // A number already recorded opens with what is saved: the marks, and each day, which stays theirs unless moved. A
  // signed student is only shown.
  const saved = savedForExperiment(records, Number(no));
  const title = typedTitle ?? saved.title;
  const rowOf = (id: string) => saved.rows.get(id);
  const wasOf = (id: string) => {
    const row = `${Number(no)}|${id}` in was ? was[`${Number(no)}|${id}`] : rowOf(id);
    return row ? { title: row.title, performedOn: row.performedOn, marks: row.marks } : null;
  };
  const markOf = (id: string) => (marks[id] ?? rowOf(id)?.marks?.toString() ?? "").trim();
  const open = students.filter((s) => !rowOf(s.studentMembershipId)?.signed);
  const ticked = open.filter((s) => !off.includes(s.studentMembershipId));
  const marksBad = (id: string) => {
    const m = markOf(id);
    return m !== "" && !(/^\d{1,3}$/.test(m) && Number(m) <= 100);
  };
  const noBad = !/^\d{1,3}$/.test(no.trim()) || Number(no) < 1 || Number(no) > 200;
  const ready = !noBad && title.trim().length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(day) && ticked.length > 0 && !ticked.some((s) => marksBad(s.studentMembershipId));
  const save = useWrite(
    async () =>
      practicalSavedSchema.parse(
        unwrap(
          await api().post("/api/v1/stream-records/practicals", {
            offeringId,
            experimentNo: Number(no),
            title: title.trim(),
            performedOn: day,
            entries: ticked.map((s) => {
              const m = markOf(s.studentMembershipId);
              const row = rowOf(s.studentMembershipId);
              return { studentMembershipId: s.studentMembershipId, marks: m === "" ? null : Number(m), ...(row ? { performedOn: moveDay ? day : row.performedOn } : {}), was: wasOf(s.studentMembershipId) };
            }),
          }),
        ),
      ),
    (r) => {
      setKept(r.kept ? t("streamRecords.keptMeanwhile", { list: r.kept.map((k) => `${k.name} (${k.marks ?? t("streamRecords.keptNoMark")}, ${formatDate(k.performedOn)})`).join(", ") }) : null);
      // With nothing written because others changed it meanwhile, the notice above is the whole reason.
      if (!r.count && r.kept) return null;
      return t(r.count ? "streamRecords.practicalSaved" : "streamRecords.practicalUnchanged");
    },
    () => {
      // What was typed is saved now; the next number starts blank.
      setMarks({});
      setWas({});
      setOff([]);
      setTitle(null);
      setMoveDay(false);
      return onSaved();
    },
  );
  return (
    <Card title={t("streamRecords.practicals.addTitle")}>
      <Text variant="sm" tone="muted">
        {t("streamRecords.practicals.addBody")}
      </Text>
      <Field label={t("streamRecords.practicals.fieldNo")} value={no} onChangeText={setNo} keyboardType="number-pad" maxLength={3} />
      <Field label={t("streamRecords.practicals.fieldTitle")} value={title} onChangeText={setTitle} maxLength={160} />
      <Field label={t("streamRecords.practicals.fieldDay")} value={day} onChangeText={setDay} placeholder="YYYY-MM-DD" autoCapitalize="none" keyboardType="numbers-and-punctuation" />
      <Text variant="xs" tone="subtle" bold>
        {t("streamRecords.practicals.fieldStudents")}
      </Text>
      {ticked.length === 0 ? <Text tone="warn">{t("streamRecords.chooseStudents")}</Text> : null}
      {students.map((s) => {
        const row = rowOf(s.studentMembershipId);
        if (row?.signed) return <Row key={s.studentMembershipId} title={s.name} caption={t("streamRecords.practicals.signedOn", { day: formatDate(row.performedOn) })} />;
        const on = !off.includes(s.studentMembershipId);
        return (
          <View key={s.studentMembershipId} style={{ gap: th.space[1] }}>
            <Tick label={row ? `${s.name} · ${t("streamRecords.practicals.savedOn", { day: formatDate(row.performedOn) })}` : s.name} on={on} onToggle={() => setOff((o) => toggle(o, s.studentMembershipId))} />
            {on ? <Field label={t("streamRecords.practicals.marksFor", { name: s.name })} value={marks[s.studentMembershipId] ?? row?.marks?.toString() ?? ""} onChangeText={(v) => { setMarks((m) => ({ ...m, [s.studentMembershipId]: v })); setWas((w) => (`${Number(no)}|${s.studentMembershipId}` in w ? w : { ...w, [`${Number(no)}|${s.studentMembershipId}`]: row ?? null })); }} keyboardType="number-pad" maxLength={3} error={marksBad(s.studentMembershipId) ? t("streamRecords.refuseMarks") : null} /> : null}
          </View>
        );
      })}
      {open.some((s) => rowOf(s.studentMembershipId)) ? <Tick label={t("streamRecords.practicals.moveDay")} on={moveDay} onToggle={() => setMoveDay((m) => !m)} /> : null}
      {kept ? <Text tone="warn">{kept}</Text> : null}
      <Button label={t("streamRecords.practicals.save")} busy={save.isPending} disabled={!ready} onPress={() => save.mutate(undefined)} />
    </Card>
  );
}

/* --------------------------------------------------- teaching practice */

/** The teaching-practice coordinator's desk: GET /api/v1/duties/teaching-practice. Practice schools, postings with the lessons watched; the coordinator records a watched lesson on a posting. */
export function TeachingPracticeScreen() {
  const t = useT();
  const guard = useDeskGuard("PRACTICE_TEACHING_COORDINATOR", "ACADEMICS", ["ADMIN", "PRINCIPAL"]);
  const desk = useQuery({ queryKey: ["duties", "teaching-practice"], enabled: guard.holds && guard.on, queryFn: async () => teachingPracticeDeskSchema.parse(unwrap(await api().get("/api/v1/duties/teaching-practice"))) });
  const title = t("duties.teachingPractice.title");
  const refused = refusal(guard, title, t);
  if (refused) return refused;
  const d = desk.data;
  const today = todayKey();
  return (
    <Screen title={title} description={d ? t("duties.teachingPractice.introServed") : undefined} refreshing={desk.isRefetching} onRefresh={() => void desk.refetch()}>
      {desk.isPending ? <Loading /> : null}
      {desk.isError ? <Failed message={desk.error.message} onRetry={() => void desk.refetch()} /> : null}
      {d ? (
        <>
          {!d.offered ? <Text tone="muted">{t("duties.teachingPractice.notOffered")}</Text> : null}
          <StatRow>
            <Stat label={t("streamRecords.statPracticeSchools")} value={d.summary.practiceSchools} />
            <Stat label={t("streamRecords.statPostings")} value={d.summary.postings} />
            <Stat label={t("streamRecords.statObserved")} value={`${d.summary.lessonsObserved} / ${d.summary.lessonsPlanned}`} />
            <Stat label={t("streamRecords.statServedFinalYear")} value={`${d.summary.meetingMinimum} / ${d.summary.studentsJudged ?? d.summary.students}`} tone={d.summary.meetingMinimum < (d.summary.studentsJudged ?? d.summary.students) ? "warn" : "ok"} />
          </StatRow>
          {d.summary.courses?.length ? (
            <Card title={t("duties.teachingPractice.coursesTitle")}>
              <Text variant="sm" tone="muted">
                {t("duties.teachingPractice.coursesBody")}
              </Text>
              {d.summary.courses.map((x) => (
                <View key={x.programmeId}>
                  <Text bold>{`${x.programmeName} (${x.programmeCode})`}</Text>
                  {courseLines(x, d.summary, t).map((line) => (
                    <Text key={line} variant="sm" tone="muted">
                      {line}
                    </Text>
                  ))}
                </View>
              ))}
            </Card>
          ) : null}
          <Card title={t("duties.teachingPractice.schoolsTitle")}>
            {d.schools.length === 0 ? <Text tone="muted">{t("duties.teachingPractice.noSchools")}</Text> : null}
            {d.schools.map((s) => (
              <Row key={s.id} icon="buildings" title={s.name} caption={[s.udise ? t("duties.teachingPractice.udiseLine", { udise: s.udise }) : null, s.contact || null, t("duties.teachingPractice.postingsN", { count: s.postings })].filter(Boolean).join(" · ")} />
            ))}
          </Card>
          <Card title={t("duties.teachingPractice.postingsTitle")}>
            <Text variant="sm" tone="muted">
              {t("duties.teachingPractice.postingsBody")}
            </Text>
            {d.postings.length === 0 ? <Text tone="muted">{t(d.canManage ? "duties.teachingPractice.noPostingsPhone" : "duties.teachingPractice.noPostingsRead")}</Text> : null}
            {d.postings.map((p) => (
              <Posting key={p.id} posting={p} canObserve={d.canObserve && !p.cancelled && p.from <= today} today={today} onSaved={() => desk.refetch()} />
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

/** What a programme's course asks and how its final-year students stand, as the web's desk says it. */
function courseLines(x: TeachingPracticeCourse, s: TeachingPracticeDesk["summary"], t: ReturnType<typeof useT>): string[] {
  const rule = x.source ? [t("duties.teachingPractice.courseSource", { source: x.source })] : [];
  if (x.minimumWeeks !== null) return [t("duties.teachingPractice.courseWeeks", { meeting: x.meeting ?? 0, students: x.students, weeks: x.minimumWeeks }), ...(x.fieldWorkWeeks ? [t("duties.teachingPractice.courseFieldWork", { weeks: x.fieldWorkWeeks })] : []), ...rule];
  if (x.lessonsInSchools !== null && x.lessonsInCoaching !== null) {
    const list = s.perStudent.filter((p) => p.programmeId === x.programmeId).map((p) => `${p.name} ${p.lessonsOnRecord ?? 0}`).join(", ");
    return [t("duties.teachingPractice.courseLessons", { total: x.lessonsInSchools + x.lessonsInCoaching, schools: x.lessonsInSchools, coaching: x.lessonsInCoaching }), t("duties.teachingPractice.courseLessonsRecorded", { list }), ...rule];
  }
  return [t("duties.teachingPractice.courseNotKnown", { students: x.students })];
}

function Posting({ posting: p, canObserve, today, onSaved }: { posting: TeachingPracticeDesk["postings"][number]; canObserve: boolean; today: string; onSaved: () => unknown }) {
  const t = useT();
  const th = useTheme();
  const [day, setDay] = useState(today < p.to ? today : p.to);
  const [grade, setGrade] = useState<(typeof LESSON_GRADES)[number]>("B");
  const [note, setNote] = useState("");
  const observe = useWrite(
    async () => streamRecordsIdSchema.parse(unwrap(await api().post(`/api/v1/duties/teaching-practice/postings/${p.id}/observations`, { at: day, grade, note: note.trim() }))),
    () => t("duties.teachingPractice.observationSaved"),
    () => {
      setNote("");
      return onSaved();
    },
  );
  return (
    <View style={{ gap: th.space[2], paddingVertical: th.space[2], borderTopWidth: 1, borderTopColor: th.border }}>
      <Text bold>{`${p.studentName} · ${p.practiceSchoolName}`}</Text>
      <Text variant="sm" tone="muted">
        {p.cancelled ? t("duties.teachingPractice.cancelledSpan", { from: formatDate(p.from), to: formatDate(p.to) }) : t("duties.teachingPractice.spanLine", { from: formatDate(p.from), to: formatDate(p.to), weeks: p.weeks, planned: p.lessonsPlanned, observed: p.observations.length })}
      </Text>
      {p.cancelled ? <Text variant="sm">{t("duties.teachingPractice.cancelledLine", { day: formatDate(p.cancelled.on), name: p.cancelled.byName, reason: p.cancelled.reason })}</Text> : null}
      {p.observations.map((o) => (
        <Text key={o.id} variant="sm">
          {[t("duties.teachingPractice.observationLine", { day: formatDate(o.at), observer: o.observerName }), t("duties.teachingPractice.gradeN", { grade: o.grade }), o.note || null].filter(Boolean).join(" · ")}
        </Text>
      ))}
      {canObserve ? (
        <>
          <Field label={t("duties.teachingPractice.fieldLessonDay")} value={day} onChangeText={setDay} placeholder="YYYY-MM-DD" autoCapitalize="none" keyboardType="numbers-and-punctuation" />
          <Chips label={t("duties.teachingPractice.fieldGrade")} value={grade} options={LESSON_GRADES.map((g) => ({ value: g, label: g }))} onChange={setGrade} />
          <Field label={t("duties.teachingPractice.fieldNote")} value={note} onChangeText={setNote} maxLength={1000} multiline />
          <Button label={t("duties.teachingPractice.observe")} variant="secondary" busy={observe.isPending} disabled={!/^\d{4}-\d{2}-\d{2}$/.test(day)} onPress={() => observe.mutate(undefined)} accessibilityLabel={`${t("duties.teachingPractice.observe")}: ${p.studentName}`} />
        </>
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------ NSS / NCC */

const CORPS_META: Record<CorpsCode, { duty: DutyCode; title: TranslationKey; intro: TranslationKey; icon: string }> = {
  NSS: { duty: "NSS_OFFICER", title: "duties.corps.nssTitle", intro: "duties.corps.nssIntro", icon: "handHeart" },
  NCC: { duty: "NCC_OFFICER", title: "duties.corps.nccTitle", intro: "duties.corps.nccIntro", icon: "flag" },
};

/** The NSS or NCC officer's desk: GET /api/v1/duties/nss or /ncc. The enrolled with this year's hours, the activities; the officer records an activity with its hours, camp and who took part, and puts one right. An earlier year is chosen above the figures. */
export function CorpsScreen({ corps }: { corps: CorpsCode }) {
  const t = useT();
  const [year, setYear] = useState<number | undefined>(undefined);
  const { locale } = useLocale();
  const meta = CORPS_META[corps];
  const guard = useDeskGuard(meta.duty, "IQAC", ["ADMIN", "PRINCIPAL"]);
  const asked = year === undefined ? "" : `?year=${year}`;
  const desk = useQuery({
    queryKey: ["duties", "corps", corps, year ?? null],
    enabled: guard.holds && guard.on,
    queryFn: async () => corpsDeskSchema.parse(unwrap(corps === "NSS" ? await api().get(`/api/v1/duties/nss${asked}`) : await api().get(`/api/v1/duties/ncc${asked}`))),
  });
  const title = t(meta.title);
  const refused = refusal(guard, title, t);
  if (refused) return refused;
  const d = desk.data;
  const now = d?.current !== false;
  const words = d ? yearWords(d.year) : "";
  return (
    <Screen title={title} description={d ? t(meta.intro, { hours: d.hoursPerYear }) : undefined} refreshing={desk.isRefetching} onRefresh={() => void desk.refetch()}>
      {desk.isPending ? <Loading /> : null}
      {desk.isError ? <Failed message={desk.error.message} onRetry={() => void desk.refetch()} /> : null}
      {d ? (
        <>
          <YearChips years={d.years ?? []} year={d.year} onChange={setYear} />
          <StatRow>
            <Stat label={t(now ? "duties.corps.statEnrolled" : "duties.corps.statEnrolledPast")} value={d.enrolled.length} />
            <Stat label={t(now ? "duties.corps.statActivities" : "duties.corps.statActivitiesPast")} value={d.summary.activities} />
            <Stat label={t(now ? "duties.corps.statHours" : "duties.corps.statHoursPast")} value={d.summary.hours} />
            <Stat label={t("duties.corps.statCamps")} value={d.summary.camps} />
          </StatRow>
          <Card title={t("duties.corps.enrolledTitle")}>
            <Text variant="sm" tone="muted">
              {now ? t("duties.corps.enrolledBody", { hours: d.hoursPerYear }) : t("duties.corps.enrolledBodyPast", { hours: d.hoursPerYear, year: words })}
            </Text>
            {d.enrolled.length === 0 ? <Text tone="muted">{now ? t("duties.corps.noneEnrolledPhone") : t("duties.corps.noneEnrolledPast", { year: words })}</Text> : null}
            {d.enrolled.map((e) => (
              <Row key={e.studentMembershipId} icon="user" title={e.name} caption={[e.unit || null, formatDateKey(e.enrolledOn, locale), `${t("duties.corps.colHours")}: ${e.hours}`, e.hours >= d.hoursPerYear ? t("duties.corps.metHours") : null].filter(Boolean).join(" · ")} />
            ))}
          </Card>
          {d.left && d.left.length > 0 ? (
            <Card title={t("duties.corps.leftTitle", { count: d.left.length })}>
              {d.left.map((e) => (
                <Row key={e.studentMembershipId} icon="user" title={e.name} caption={[e.unit || null, t("duties.corps.leftOn", { day: formatDateKey(e.leftOn, locale) })].filter(Boolean).join(" · ")} />
              ))}
            </Card>
          ) : null}
          <Card title={t("duties.corps.activitiesTitle")}>
            <Text variant="sm" tone="muted">
              {now ? t("duties.corps.activitiesBody") : t("duties.corps.activitiesBodyPast", { year: words })}
            </Text>
            {d.activities.length === 0 ? <Text tone="muted">{now ? t("duties.corps.noActivities") : t("duties.corps.noActivitiesPast", { year: words })}</Text> : null}
            {d.activities.map((a) => (
              <CorpsActivity key={`${a.id}:${a.version ?? ""}`} corps={corps} a={a} desk={d} onSaved={() => desk.refetch()} />
            ))}
          </Card>
          {d.canEdit && d.enrolled.length > 0 ? <ActivityForm key={d.year} corps={corps} desk={d} onSaved={() => desk.refetch()} /> : null}
        </>
      ) : null}
    </Screen>
  );
}

type CorpsActivityRow = CorpsDesk["activities"][number];

/** One activity of the unit: pressed, it says the rest, and the officer corrects it or takes it off after one ask. */
function CorpsActivity({ corps, a, desk, onSaved }: { corps: CorpsCode; a: CorpsActivityRow; desk: CorpsDesk; onSaved: () => unknown }) {
  const t = useT();
  const th = useTheme();
  const [open, setOpen] = useState<"" | "MORE" | "EDIT" | "REMOVE">("");
  const days = useActivityDays();
  const lines = useActivityLines()(a);
  const editable = desk.canEdit && a.hours > 0 && !a.closedBy && Boolean(a.version);
  const closed = desk.canEdit ? closedWords(t, a) : null;
  const remove = useWrite(
    async () => streamRecordsIdSchema.parse(unwrap(corps === "NSS" ? await api().post(`/api/v1/duties/nss/activities/${a.id}/remove`, {}) : await api().post(`/api/v1/duties/ncc/activities/${a.id}/remove`, {}))),
    () => t("duties.corps.activityRemoved"),
    onSaved,
  );
  const caption = [t("duties.corps.activityLine", { day: days(a), hours: a.hours, count: a.participants }), a.camp ? t("duties.corps.camp") : null, a.nationalDay ? t("duties.corps.nationalDay") : null].filter(Boolean).join(" · ");
  if (!lines.length && !editable && !closed) return <Row icon={CORPS_META[corps].icon} title={a.title} caption={caption} />;
  return (
    <View>
      <Row icon={CORPS_META[corps].icon} title={a.title} caption={caption} onPress={() => setOpen((o) => (o === "" ? "MORE" : ""))} />
      {open === "" ? null : (
        <View style={{ gap: th.space[2], paddingBottom: th.space[3] }}>
          {lines.map((l) => (
            <Text key={l} variant="sm">
              {l}
            </Text>
          ))}
          {closed ? (
            <Text variant="sm" tone="muted">
              {closed}
            </Text>
          ) : null}
          {editable && open === "MORE" ? (
            <>
              <Button label={t("iqac.activityDetail.change")} accessibilityLabel={t("iqac.activityDetail.changeTitle", { title: a.title })} variant="secondary" onPress={() => setOpen("EDIT")} />
              <Button label={t("iqac.removeResearch")} accessibilityLabel={`${t("iqac.removeResearch")}: ${a.title}`} variant="ghost" onPress={() => setOpen("REMOVE")} />
            </>
          ) : null}
          {open === "REMOVE" ? <Confirm question={t("duties.corps.removeActivityAsk", { title: a.title, day: days(a) })} confirmLabel={t("iqac.removeResearch")} busy={remove.isPending} onConfirm={() => remove.mutate(undefined)} onCancel={() => setOpen("MORE")} /> : null}
          {editable && open === "EDIT" ? <ActivityForm corps={corps} desk={desk} a={a} onSaved={onSaved} onClose={() => setOpen("MORE")} /> : null}
        </View>
      )}
    </View>
  );
}

const countOf = (text: string): number | null => (text.trim() === "" ? null : Number(text.trim()));

/** A new activity of the unit, or `a` put right. What only the web's form asks (sponsor, budget, themes, goals) is sent back as it was. */
function ActivityForm({ corps, desk, a, onSaved, onClose }: { corps: CorpsCode; desk: CorpsDesk; a?: CorpsActivityRow; onSaved: () => unknown; onClose?: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  // Who left this year is offered for an activity they went to before it, and not ticked.
  const left = (desk.left ?? []).filter((e) => e.leftOn >= academicYearWindow(desk.year).from);
  const people = [...desk.enrolled.map((e) => ({ value: e.studentMembershipId, label: e.name })), ...left.map((e) => ({ value: e.studentMembershipId, label: `${e.name} · ${t("duties.corps.leftOn", { day: formatDateKey(e.leftOn, locale) })}` }))];
  const fresh = { title: a?.title ?? "", day: a?.at ?? (desk.current === false ? "" : todayKey()), endsOn: a?.endsOn ?? "", hours: a ? String(a.hours) : "4", camp: a?.camp ?? false, nationalDay: a?.nationalDay ?? false, place: a?.detail?.place ?? "", partner: a?.detail?.partner ?? "", men: String(a?.detail?.men ?? ""), women: String(a?.detail?.women ?? ""), outcome: a?.detail?.outcome ?? "", participants: a ? (a.participantIds ?? []) : desk.enrolled.map((e) => e.studentMembershipId) };
  const [f, setF] = useState(fresh);
  const set = (more: Partial<typeof fresh>) => setF((o) => ({ ...o, ...more }));
  const h = Number(f.hours.trim().replace(",", "."));
  const hoursBad = !/^\d+([.,]\d+)?$/.test(f.hours.trim()) || h < 0.5 || h > 240;
  const dayGood = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  const ready = f.title.trim().length >= 2 && dayGood(f.day) && (f.endsOn.trim() === "" || dayGood(f.endsOn.trim())) && [f.men, f.women].every((n) => /^\d*$/.test(n.trim())) && !hoursBad;
  const save = useWrite(
    async () => {
      const detail = { ...a?.detail, place: f.place.trim(), partner: f.partner.trim(), men: countOf(f.men), women: countOf(f.women), outcome: f.outcome.trim() };
      const said = Object.values(detail).some((v) => v !== null && v !== "");
      const body = { title: f.title.trim(), at: f.day, hours: h, camp: f.camp, participantMembershipIds: f.participants, ...(f.nationalDay ? { nationalDay: true } : {}), ...(a ? { endsOn: f.endsOn.trim() || null, detail, version: a.version } : { ...(f.endsOn.trim() ? { endsOn: f.endsOn.trim() } : {}), ...(said ? { detail } : {}) }) };
      // Each address is written whole: the check of the app's calls against the API document reads them from this text.
      const sent = a
        ? corps === "NSS" ? await api().post(`/api/v1/duties/nss/activities/${a.id}`, body) : await api().post(`/api/v1/duties/ncc/activities/${a.id}`, body)
        : corps === "NSS" ? await api().post("/api/v1/duties/nss/activities", body) : await api().post("/api/v1/duties/ncc/activities", body);
      return streamRecordsIdSchema.parse(unwrap(sent));
    },
    () => {
      const said = t(a ? "iqac.activityDetail.changed" : "duties.corps.activitySaved");
      // Of another year than the one shown, it is not in the list that the reader looks at next.
      const year = academicYearOf(f.day);
      return year === desk.year ? said : `${said} ${t("duties.corps.activitySavedIn", { year: yearWords(year) })}`;
    },
    () => {
      // The whole form starts afresh: a national day left switched on would mark the next activity one too.
      if (!a) setF(fresh);
      return onSaved();
    },
  );
  const date = { placeholder: "YYYY-MM-DD", autoCapitalize: "none", keyboardType: "numbers-and-punctuation", maxLength: 10 } as const;
  const label = t(a ? "iqac.activityDetail.save" : "duties.corps.addActivity");
  return (
    <Card title={a ? t("iqac.activityDetail.changeTitle", { title: a.title }) : t("duties.corps.addActivity")}>
      <Field label={t("duties.corps.fieldTitle")} value={f.title} onChangeText={(title) => set({ title })} maxLength={160} />
      <Field label={t("duties.corps.fieldDay")} value={f.day} onChangeText={(day) => set({ day })} {...date} />
      <Field label={t("iqac.activityDetail.endsOnField")} value={f.endsOn} onChangeText={(endsOn) => set({ endsOn })} {...date} />
      <Field label={t("duties.corps.fieldHours")} value={f.hours} onChangeText={(hours) => set({ hours })} keyboardType="decimal-pad" maxLength={5} error={hoursBad ? t("duties.corps.refuseHours") : null} />
      <SwitchRow label={t("duties.corps.fieldCamp")} value={f.camp} onChange={(camp) => set({ camp })} />
      <SwitchRow label={t("duties.corps.fieldNationalDay")} value={f.nationalDay} onChange={(nationalDay) => set({ nationalDay })} />
      <MultiChips label={t("duties.corps.fieldParticipants")} values={f.participants} options={people} onToggle={(id) => set({ participants: toggle(f.participants, id) })} />
      <Field label={t("iqac.activityDetail.placeField")} value={f.place} onChangeText={(place) => set({ place })} maxLength={200} />
      <Field label={t("iqac.activityDetail.partnerField")} hint={t("iqac.activityDetail.partnerHint")} value={f.partner} onChangeText={(partner) => set({ partner })} maxLength={200} />
      <Field label={t("iqac.activityDetail.menField")} hint={t("iqac.activityDetail.headsHintUnit")} value={f.men} onChangeText={(men) => set({ men })} keyboardType="number-pad" maxLength={6} />
      <Field label={t("iqac.activityDetail.womenField")} value={f.women} onChangeText={(women) => set({ women })} keyboardType="number-pad" maxLength={6} />
      <Field label={t("iqac.activityDetail.outcomeField")} hint={t("iqac.activityDetail.outcomeHint")} value={f.outcome} onChangeText={(outcome) => set({ outcome })} multiline maxLength={2000} />
      <Button label={label} busy={save.isPending} disabled={!ready} onPress={() => save.mutate(undefined)} />
      {onClose ? <Button label={t("iqac.activityDetail.close")} variant="secondary" disabled={save.isPending} onPress={onClose} /> : null}
    </Card>
  );
}

/* ------------------------------------------------------- the research dean */

/** The research dean's read: GET /api/v1/duties/research. The figures, each teacher's research and API-score inputs, the register by year. */
export function ResearchDeskScreen() {
  const t = useT();
  const { locale } = useLocale();
  const guard = useDeskGuard("RESEARCH_DEAN", "IQAC", ["ADMIN", "PRINCIPAL"]);
  const [page, setPage] = useState(1);
  const desk = useQuery({ queryKey: page === 1 ? ["duties", "research"] : ["duties", "research", page], enabled: guard.holds && guard.on, queryFn: async () => researchDeskSchema.parse(unwrap(await api().get(page === 1 ? "/api/v1/duties/research" : `/api/v1/duties/research?page=${page}`))) });
  const title = t("duties.research.title");
  const refused = refusal(guard, title, t);
  if (refused) return refused;
  const d = desk.data;
  // The whole register's figures; an older server sends none, and its years are then added up here, never today's teachers.
  const sum = (of: (y: NonNullable<typeof d>["byYear"][number]) => number) => Math.round((d?.byYear ?? []).reduce((a, y) => a + of(y), 0) * 100) / 100;
  const totals = d ? (d.totals ?? { items: d.items.length, publications: sum((y) => y.publications), projects: sum((y) => y.projects), amountLakhs: sum((y) => y.amountLakhs), fromYear: null, toYear: null, seedGrants: undefined }) : null;
  const kind = (k: string) => (([...RESEARCH_KINDS, ...RESEARCH_DETAIL_KINDS] as readonly string[]).includes(k) ? t(`iqac.researchKind.${k}` as TranslationKey) : k);
  return (
    <Screen title={title} description={t(d?.perFaculty.some((f) => f.apiScoreInputs !== null) ? "duties.research.intro" : "duties.research.introDuty")} refreshing={desk.isRefetching} onRefresh={() => void desk.refetch()}>
      {desk.isPending ? <Loading /> : null}
      {desk.isError ? <Failed message={desk.error.message} onRetry={() => void desk.refetch()} /> : null}
      {d && totals ? (
        <>
          <StatRow>
            <Stat label={t("duties.research.statItems")} value={totals.items} />
            <Stat label={t("duties.research.statPublications")} value={totals.publications} />
            <Stat label={t("duties.research.statProjects")} value={totals.projects} />
            <Stat label={t("duties.research.statLakhs")} value={totals.amountLakhs} />
          </StatRow>
          {totals.seedGrants ? (
            <Text variant="sm" tone="muted">
              {t("duties.research.seedGrantsLine", { n: totals.seedGrants })}
            </Text>
          ) : null}
          {totals.fromYear !== null && totals.toYear !== null ? (
            <Text variant="sm" tone="muted">
              {t("duties.research.totalsNote", { years: totals.fromYear === totals.toYear ? String(totals.fromYear) : `${totals.fromYear}–${totals.toYear}` })}
            </Text>
          ) : null}
          {d.items.some((i) => i.retractedOn) ? (
            <Text variant="sm" tone="muted">
              {t("papers.retractedBelow")}
            </Text>
          ) : null}
          <Card title={t("duties.research.facultyTitle")}>
            <Text variant="sm" tone="muted">
              {t(d.perFaculty.some((f) => f.apiScoreInputs !== null) ? "duties.research.facultyBody" : "duties.research.facultyBodyDuty")}
            </Text>
            {d.perFaculty.length === 0 ? <Text tone="muted">{t("duties.research.noFaculty")}</Text> : null}
            {d.perFaculty.some((f) => f.patents !== undefined) ? (
              <Text variant="sm" tone="muted">
                {t("papers.sharedNote")}
              </Text>
            ) : null}
            {d.perFaculty.map((f) => (
              <Row
                key={f.membershipId}
                icon="medal"
                title={f.apiScore === null ? f.name : `${f.name} · ${t("duties.research.colApi")} ${f.apiScore}`}
                caption={[
                  `${t("duties.research.colPublications")} ${f.publications}`,
                  `${t("duties.research.colBooks")} ${f.books}`,
                  `${t("duties.research.colProjects")} ${f.projects}`,
                  // An older server counts neither.
                  ...(f.patents === undefined ? [] : [`${t("papers.colPatents")} ${f.patents}`]),
                  ...(f.guided === undefined ? [] : [`${t("papers.colGuided")} ${f.guided}`]),
                  t("duties.research.lakhsN", { lakhs: f.amountLakhs }),
                  // The API score is the office's and the head's (A3-S-11): null to the duty's holder.
                  ...(f.apiScoreInputs
                    ? [`${t("duties.research.colTeaching")} ${f.apiScoreInputs.teaching}`, `${t("duties.research.colResearch")} ${f.apiScoreInputs.research}`, `${t("duties.research.colService")} ${f.apiScoreInputs.service}`]
                    : []),
                ].join(" · ")}
              />
            ))}
          </Card>
          <Card title={t("duties.research.registerTitle")}>
            <Text variant="sm" tone="muted">
              {t("duties.research.registerBody")}
            </Text>
            {d.byYear.map((y) => (
              <Text key={y.year} variant="sm">
                {t("duties.research.yearLine", { year: y.year, publications: y.publications, projects: y.projects, lakhs: y.amountLakhs })}
              </Text>
            ))}
            {d.items.length === 0 ? <Text tone="muted">{t("duties.research.noItemsBody")}</Text> : null}
            {d.items.map((i) => (
              <Row key={i.id} title={i.title} caption={[kind(i.detailKind ?? i.kind), String(i.year), i.facultyName, i.amountLakhs !== null ? t("duties.research.lakhsN", { lakhs: i.amountLakhs }) : null, i.retractedOn ? t("papers.retractedOn", { date: formatDateKey(i.retractedOn, locale) }) : null].filter(Boolean).join(" · ")} />
            ))}
            <PageTurner paging={d.paging} onPage={setPage} />
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

/* ------------------------------------------------------- the flying squad */

/** The exam flying squad's desk: GET /api/v1/duties/exam-squad. Papers and halls, the visits, the cases; a squad member logs a visit. */
export function ExamSquadScreen() {
  // No screenshots while it is up (A3-S-12, audit of 5 Oct 2026): the flying squad's malpractice cases, by student.
  usePrivateScreen();
  const t = useT();
  const { locale } = useLocale();
  const guard = useDeskGuard("EXAM_SQUAD", "EXAMS", ["ADMIN", "PRINCIPAL", "EXAM_CONTROLLER"]);
  const role = useRole();
  const desk = useQuery({ queryKey: ["duties", "exam-squad"], enabled: guard.holds && guard.on, queryFn: async () => examSquadDeskSchema.parse(unwrap(await api().get("/api/v1/duties/exam-squad"))) });
  const title = t("duties.examSquad.title");
  const refused = refusal(guard, title, t);
  if (refused) return refused;
  const d = desk.data;
  const halls = d ? d.papers.flatMap((p) => (p.halls.length ? p.halls.map((h) => ({ value: `${p.scheduleId}|${h.id}`, label: `${p.courseCode} · ${h.name} · ${when(p.at, locale)}`, seats: h.seats ?? [] })) : [{ value: `${p.scheduleId}|`, label: `${p.courseCode} · ${when(p.at, locale)}`, seats: [] }])) : [];
  // The case itself, with its words, is the controller's and the principal's, on the web.
  const opens = role === "EXAM_CONTROLLER" || role === "PRINCIPAL";
  return (
    <Screen title={title} description={t("duties.examSquad.intro")} refreshing={desk.isRefetching} onRefresh={() => void desk.refetch()}>
      {desk.isPending ? <Loading /> : null}
      {desk.isError ? <Failed message={desk.error.message} onRetry={() => void desk.refetch()} /> : null}
      {d ? (
        <>
          <StatRow>
            <Stat label={t("duties.examSquad.statPapers")} value={d.papers.length} />
            <Stat label={t("duties.examSquad.statVisits")} value={d.visits.length} />
            <Stat label={t("duties.examSquad.statFlagged")} value={d.visits.filter((v) => v.flagged).length} tone={d.visits.some((v) => v.flagged) ? "warn" : "fg"} />
            <Stat label={t("duties.examSquad.statOpenCases")} value={d.cases.filter((c) => !c.decided).length} />
          </StatRow>
          <Card title={t("duties.examSquad.papersTitle")}>
            <Text variant="sm" tone="muted">
              {t("duties.examSquad.papersBody")}
            </Text>
            {d.papers.length === 0 ? <Text tone="muted">{t("duties.examSquad.noPapersBody")}</Text> : null}
            {d.papers.map((p) => (
              <Row key={p.scheduleId} icon="clipboard" title={`${p.courseCode} · ${p.courseName}`} caption={t("duties.examSquad.paperLine", { session: p.sessionName, when: when(p.at, locale), halls: p.halls.map((h) => h.name).join(", ") || "—", visits: p.visits })} />
            ))}
          </Card>
          {guard.holder && halls.length > 0 ? <VisitForm halls={halls} onSaved={() => desk.refetch()} /> : null}
          <Card title={t("duties.examSquad.visitsTitle")}>
            {d.visits.length === 0 ? <Text tone="muted">{t("duties.examSquad.noVisits")}</Text> : null}
            {d.visits.map((v) => (
              <View key={v.id}>
                <Row icon="eye" title={t("duties.examSquad.visitLine", { course: v.courseCode, hall: v.hallName ?? "—", when: when(v.at, locale), by: v.byName })} caption={[v.flagged ? t("duties.examSquad.flagged") : t("duties.examSquad.clear"), v.members || null, v.note || null, v.cases ? t("duties.examSquad.casesOpened", { count: v.cases }) : null, v.onCase ? (v.onCase.numbers.length ? t("duties.examSquad.visitOnCaseNumber", { numbers: v.onCase.numbers.join(", ") }) : t("duties.examSquad.visitOnCase")) : null, v.takenBack ? (v.takenBack.reason ? t("duties.examSquad.visitTakenBackWhy", { reason: v.takenBack.reason }) : t("duties.examSquad.visitTakenBack")) : null].filter(Boolean).join(" · ")} />
                {role === "EXAM_CONTROLLER" && v.sessionId && v.seats?.length ? <OpenCase visit={{ id: v.id, sessionId: v.sessionId, scheduleId: v.scheduleId }} seats={v.seats} onOpened={() => desk.refetch()} /> : null}
              </View>
            ))}
          </Card>
          <Card title={t("duties.examSquad.casesTitle")}>
            <Text variant="sm" tone="muted">
              {t("duties.examSquad.casesBody")}
            </Text>
            {d.cases.length === 0 ? <Text tone="muted">{t("duties.examSquad.noCases")}</Text> : null}
            {d.cases.map((c) => (
              <Row key={c.id} icon="warning" title={t("duties.examSquad.caseLine", { course: c.courseCode, session: c.sessionName, day: formatDate(c.reportedOn), student: c.studentName })} caption={[c.number, c.decided ? t("duties.examSquad.decided") : t("duties.examSquad.pending")].filter(Boolean).join(" · ")} onPress={opens ? () => openWeb(`/exam-cell/unfair-means/${c.id}`) : undefined} />
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

/** The member did not say who it was found on: the controller opens the case from the visit, in its words, as on the web, and goes on to its page. */
function OpenCase({ visit, seats, onOpened }: { visit: { id: string; sessionId: string; scheduleId: string }; seats: { membershipId: string; seatNo: number; name: string }[]; onOpened: () => unknown }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [student, setStudent] = useState("");
  const send = useWrite(
    async () => malpracticeReportedSchema.parse(unwrap(await api().post(`/api/v1/exam-cell/sessions/${visit.sessionId}/malpractice`, { scheduleId: visit.scheduleId, studentMembershipId: student, squadVisitId: visit.id }))),
    (made) => {
      if (made.id) void openWeb(`/exam-cell/unfair-means/${made.id}`);
      return null;
    },
    onOpened,
  );
  if (!open) return <Button label={t("duties.examSquad.openCase")} variant="secondary" onPress={() => setOpen(true)} />;
  return (
    <>
      <Chips label={t("duties.examSquad.openCaseFor")} value={student} options={seats.map((s) => ({ value: s.membershipId, label: t("duties.examSquad.seatOf", { seat: s.seatNo, name: s.name }) }))} onChange={setStudent} disabled={send.isPending} />
      <Button label={t("duties.examSquad.openCase")} busy={send.isPending} disabled={!student} onPress={() => send.mutate(undefined)} />
    </>
  );
}

function VisitForm({ halls, onSaved }: { halls: { value: string; label: string; seats: { membershipId: string; seatNo: number; name: string }[] }[]; onSaved: () => unknown }) {
  const t = useT();
  const [hall, setHall] = useState(halls[0]!.value);
  const [members, setMembers] = useState("");
  const [note, setNote] = useState("");
  const [flagged, setFlagged] = useState(false);
  // Who it was found on, of the chosen hall's seats: a case is opened for each.
  const [named, setNamed] = useState<string[]>([]);
  const seats = halls.find((h) => h.value === hall)?.seats ?? [];
  const needNote = flagged && note.trim().length === 0;
  const save = useWrite(
    async () => {
      const [scheduleId, roomId] = hall.split("|");
      return streamRecordsIdSchema.parse(unwrap(await api().post("/api/v1/duties/exam-squad/visits", { scheduleId, examRoomId: roomId ? roomId : null, members: members.trim(), flagged, note: note.trim(), ...(flagged && named.length ? { studentMembershipIds: named } : {}) })));
    },
    () => t("duties.examSquad.visitSaved"),
    () => {
      setNote("");
      setFlagged(false);
      setNamed([]);
      return onSaved();
    },
  );
  return (
    <Card title={t("duties.examSquad.logVisit")}>
      <Chips label={t("duties.examSquad.fieldHall")} value={hall} options={halls} onChange={(v) => { setHall(v); setNamed([]); }} />
      <Field label={t("duties.examSquad.fieldMembers")} value={members} onChangeText={setMembers} maxLength={300} />
      <Field label={t("duties.examSquad.fieldNote")} value={note} onChangeText={setNote} maxLength={1000} multiline error={needNote ? t("duties.examSquad.refuseNeedNote") : null} />
      <SwitchRow label={t("duties.examSquad.fieldFlagged")} value={flagged} onChange={setFlagged} />
      {flagged ? <MultiChips label={t("duties.examSquad.fieldFoundOn")} note={<Text variant="xs" tone="muted">{t(seats.length ? "duties.examSquad.fieldFoundOnHint" : "duties.examSquad.noSeats")}</Text>} values={named} options={seats.map((s) => ({ value: s.membershipId, label: t("duties.examSquad.seatOf", { seat: s.seatNo, name: s.name }) }))} onToggle={(v) => setNamed((now) => (now.includes(v) ? now.filter((x) => x !== v) : [...now, v]))} /> : null}
      <Button label={t("duties.examSquad.logVisit")} busy={save.isPending} disabled={needNote} onPress={() => save.mutate(undefined)} />
    </Card>
  );
}
