import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NEAREST_RESEARCH_KIND, PATENT_STATUSES, RESEARCH_DETAIL_KINDS, RESEARCH_INDEXING, RESEARCH_KINDS, activitiesSchema, isResearchDetailKind, researchCountsIn, researchDetailFields, researchItemSchema, researchRegisterSchema, type ResearchDetail } from "@edulink/contracts";
import type { z } from "zod";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Field, Loading, PageTurner, Row, Screen, ShowMore, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useRole } from "@/lib/session";
import { useTheme } from "@/lib/theme";
import { Chips, Notice, formatDateKey } from "../staff/shared";
import { Confirm, openWeb } from "../family/shared";
import { ActivityRow, YearChips } from "./activity-row";
import { todayKey } from "../teacher/support";
import { ModuleOffScreen, OfflineDecisionNote, intOfTyped, useModuleOn } from "@/screens/shared/desk";

type ResearchItem = z.infer<typeof researchItemSchema>;
type ResearchKind = (typeof RESEARCH_KINDS)[number] | (typeof RESEARCH_DETAIL_KINDS)[number];
const KINDS: readonly ResearchKind[] = [...RESEARCH_KINDS, ...RESEARCH_DETAIL_KINDS];
type Indexing = (typeof RESEARCH_INDEXING)[number];

/**
 * The research register on the phone (the parity batch, 10 Oct 2026, R-4):
 * the web's /faculty/research for a teacher (their own items, and a new one
 * added here through the web's door, POST /iqac/research — always their
 * own), /hod/research for a head (the department's, read) and
 * /iqac/registers for the desk (the whole college with the per-teacher
 * ratios NAAC 3.2.1 and 3.4.1 read, and the activity register beside it).
 * The door scopes the rows by role. A teacher corrects an item they are on
 * and removes their own after one ask; an item's file, its citations, a
 * retraction, the colleagues on it, the desk's additions and the correcting
 * of an activity stay on the web, which an activity's row opens.
 */
export function ResearchRegisterScreen() {
  const t = useT();
  const th = useTheme();
  const role = useRole();
  const [year, setYear] = useState<number | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [list, setList] = useState(1);
  const on = useModuleOn("IQAC");
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  const desk = role === "IQAC" || role === "ADMIN" || role === "PRINCIPAL";
  const title = t(role === "FACULTY" ? "iqac.navResearch" : role === "HOD" ? "iqac.navDeptResearch" : "iqac.navRegisters");
  const research = useQuery({ queryKey: page === 1 ? ["iqac", "research"] : ["iqac", "research", page], enabled: on, queryFn: async () => researchRegisterSchema.parse(unwrap(await api().get(page === 1 ? "/api/v1/iqac/research" : `/api/v1/iqac/research?page=${page}`))) });
  const asked = [...(year === undefined ? [] : [`year=${year}`]), ...(list === 1 ? [] : [`page=${list}`])];
  const activities = useQuery({ queryKey: ["iqac", "activities", year ?? null, list], enabled: on && (desk || role === "HOD"), queryFn: async () => activitiesSchema.parse(unwrap(await api().get(`/api/v1/iqac/activities${asked.length ? `?${asked.join("&")}` : ""}`))) });
  if (!on) return <ModuleOffScreen title={title} module="IQAC" />;
  const d = research.data;
  return (
    <Screen title={title} description={t("iqac.researchIntro")} refreshing={research.isRefetching} onRefresh={() => void research.refetch()}>
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {role === "FACULTY" || role === "HOD" ? <AddResearch onDone={setNotice} /> : null}
      {research.isPending ? <Loading /> : null}
      {research.isError ? <Failed message={research.error.message} onRetry={() => void research.refetch()} /> : null}
      {d ? (
        <Card title={t("iqac.researchTitle")}>
          {desk ? (
            <Text variant="sm" tone="muted">
              {t("iqac.perTeacherLine", { teachers: d.perTeacher.teachers, publications: d.perTeacher.publications.toFixed(2), books: d.perTeacher.books.toFixed(2) })}
              {d.perTeacher.fromYear ? ` · ${t("iqac.perTeacherYears", { years: d.perTeacher.fromYear === d.perTeacher.toYear ? String(d.perTeacher.fromYear) : `${d.perTeacher.fromYear}–${d.perTeacher.toYear}` })}` : ""}
            </Text>
          ) : null}
          {d.agreementsNotCounted ? (
            <Text variant="sm" tone="muted">
              {t(d.agreementsNotCounted === 1 ? "iqac.agreementsNotCountedOne" : "iqac.agreementsNotCounted", { n: d.agreementsNotCounted })}
            </Text>
          ) : null}
          {desk && d.notChecked ? (
            <Text variant="sm" tone="muted">
              {t("papers.notCheckedLine", { n: d.notChecked })}
            </Text>
          ) : null}
          {d.retracted ? (
            <Text variant="sm" tone="muted">
              {t("papers.retractedLine", { n: d.retracted })}
            </Text>
          ) : null}
          {d.items.length === 0 ? (
            <Text variant="sm" tone="muted">
              {t("iqac.noResearch")}
            </Text>
          ) : null}
          <ShowMore key={page} items={d.items}>
            {(page) =>
              page.map((item) => (
                <ResearchRow key={item.id} item={item} teacher={role === "FACULTY" || role === "HOD"} checks={Boolean(desk && d.canCheck)} onDone={setNotice} />
              ))
            }
          </ShowMore>
          <PageTurner paging={d.paging} onPage={setPage} />
        </Card>
      ) : null}
      {desk || role === "HOD" ? (
        <Card title={t("iqac.activitiesTitle")}>
          {activities.isPending ? <Loading /> : null}
          {activities.isError ? <Failed message={activities.error.message} onRetry={() => void activities.refetch()} /> : null}
          {activities.data && activities.data.items.length === 0 ? (
            // Asking again fills no register: the button opens the page where an activity is recorded, a head's own for their department.
            <Empty
              icon="calendar"
              title={t("iqac.noActivities")}
              body={t("deskParity.activitiesOnWeb")}
              action={<Button label={t("mobile.openOnWeb")} variant="secondary" onPress={() => openWeb(desk ? "/iqac/registers" : "/hod/research")} />}
            />
          ) : null}
          {activities.data ? <YearChips all years={activities.data.years ?? []} year={year} onChange={(y) => { setYear(y); setList(1); }} /> : null}
          {activities.data?.trainingsNotCounted ? (
            <Text variant="sm" tone="muted">
              {t("iqac.activityDetail.trainingsNotCounted", { n: activities.data.trainingsNotCounted })}
            </Text>
          ) : null}
          {activities.data?.notShown && !activities.data.paging ? (
            <Text variant="sm" tone="muted">
              {t("iqac.activityDetail.notShown", { n: activities.data.notShown })}
            </Text>
          ) : null}
          {activities.data?.coursesNotCounted ? (
            <Text variant="sm" tone="muted">
              {t(activities.data.coursesNotCounted === 1 ? "iqac.coursesNotCountedOne" : "iqac.coursesNotCounted", { n: activities.data.coursesNotCounted })}
            </Text>
          ) : null}
          {activities.data && activities.data.items.length > 0 ? (
            <ShowMore items={activities.data.items}>
              {(page) => page.map((a) => <ActivityRow key={a.id} a={a} canEdit={activities.data.canEdit} back={desk ? "/iqac/registers" : "/hod/research"} />)}
            </ShowMore>
          ) : null}
          <PageTurner paging={activities.data?.paging} onPage={setList} />
          <View style={{ height: th.space[1] }} />
        </Card>
      ) : null}
    </Screen>
  );
}

/** One item; a teacher corrects one they are on, and removes their own after one ask. The desk marks one as checked, as it read it. */
function ResearchRow({ item, teacher, checks, onDone }: { item: ResearchItem; teacher: boolean; checks: boolean; onDone: (n: { tone: "ok" | "danger"; text: string }) => void }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const qc = useQueryClient();
  const [asked, setAsked] = useState(false);
  const [editing, setEditing] = useState(false);
  const remove = useMutation({
    mutationFn: async () => unwrap(await api().post(`/api/v1/iqac/research/${item.id}/remove`, {})),
    onSuccess: () => {
      setAsked(false);
      onDone({ tone: "ok", text: t("iqac.removed") });
      void qc.invalidateQueries({ queryKey: ["iqac"] });
    },
    onError: (e: Error) => {
      setAsked(false);
      onDone({ tone: "danger", text: e.message });
    },
  });
  const check = useMutation({
    mutationFn: async (checked: boolean) => unwrap(await api().post(`/api/v1/iqac/research/${item.id}/check`, { checked, ...(item.updatedAt ? { seen: item.updatedAt } : {}) })),
    onSuccess: (_, checked) => {
      onDone({ tone: "ok", text: t(checked ? "papers.checkSaved" : "papers.checkTaken") });
      void qc.invalidateQueries({ queryKey: ["iqac"] });
    },
    onError: (e: Error) => onDone({ tone: "danger", text: e.message }),
  });
  const day = (key: string) => formatDateKey(key, locale, { day: "numeric", month: "short", year: "numeric" });
  const d = item.detail ?? {};
  const removes = item.canRemove ?? item.mine;
  return (
    <>
      <Row
        title={item.title}
        caption={[
          t(`iqac.researchKind.${item.detailKind ?? item.kind}` as TranslationKey),
          String(item.year),
          item.indexing === "NONE" ? null : t(`iqac.indexing.${item.indexing}` as TranslationKey),
          item.amountLakhs === null ? null : t("deskParity.lakhs", { amount: item.amountLakhs }),
          item.faculty?.length ? item.faculty.map((f) => f.name).join(", ") : (item.facultyName ?? t("iqac.facultyNone")),
          d.journal,
          d.doi ? `DOI ${d.doi}` : null,
          d.patent?.status ? t(`papers.status.${d.patent.status}` as TranslationKey) : null,
          item.endsOn ? t(item.endsOn < todayKey() ? "iqac.agreementEnded" : "iqac.agreementUntil", { date: day(item.endsOn) }) : null,
          item.activities === 0 ? t("iqac.agreementIdle") : null,
          item.retractedOn ? t("papers.retractedOn", { date: day(item.retractedOn) }) : null,
          // An older server says nothing of checks.
          item.checkedOn === undefined ? null : item.checkedOn ? t("papers.checkedOn", { date: day(item.checkedOn) }) : t("papers.notChecked"),
        ].filter(Boolean).join(" · ")}
      />
      {teacher && (item.canEdit || removes) && !asked && !editing ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: th.space[2] }}>
          {item.canEdit ? <Button label={t("academics.changeEntry")} accessibilityLabel={t("academics.changeTitle", { name: item.title })} variant="ghost" onPress={() => setEditing(true)} /> : null}
          {removes ? <Button label={t("iqac.removeResearch")} accessibilityLabel={`${t("iqac.removeResearch")}: ${item.title}`} variant="ghost" onPress={() => setAsked(true)} /> : null}
        </View>
      ) : null}
      {checks && item.checkedOn !== undefined ? <Button label={t(item.checkedOn ? "papers.uncheck" : "papers.check")} accessibilityLabel={`${t(item.checkedOn ? "papers.uncheck" : "papers.check")}: ${item.title}`} variant="ghost" busy={check.isPending} disabled={check.isPending} onPress={() => check.mutate(!item.checkedOn)} /> : null}
      {asked ? <Confirm question={t("deskParity.researchRemoveConfirm", { title: item.title })} confirmLabel={t("iqac.removeResearch")} busy={remove.isPending} onConfirm={() => remove.mutate()} onCancel={() => setAsked(false)} /> : null}
      {editing ? <ResearchCard item={item} onDone={onDone} onClose={() => setEditing(false)} /> : null}
    </>
  );
}

function AddResearch({ onDone }: { onDone: (n: { tone: "ok" | "danger"; text: string }) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!open) return <Button label={t("iqac.addResearch")} onPress={() => setOpen(true)} />;
  return <ResearchCard onDone={onDone} onClose={() => setOpen(false)} />;
}

/** A teacher's item, new or to be corrected: its kind, title and year, and what belongs to the kind. What this form does not ask stays as it is. */
function ResearchCard({ item, onDone, onClose }: { item?: ResearchItem; onDone: (n: { tone: "ok" | "danger"; text: string }) => void; onClose: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const held = item?.detail ?? {};
  const [kind, setKind] = useState<ResearchKind>(item?.detailKind ?? item?.kind ?? "PUBLICATION");
  const [titleText, setTitleText] = useState(item?.title ?? "");
  const [year, setYear] = useState(item ? String(item.year) : todayKey().slice(0, 4));
  const [indexing, setIndexing] = useState<Indexing>(item?.indexing ?? "NONE");
  const [amount, setAmount] = useState(String(item?.amountLakhs ?? ""));
  const [endsOn, setEndsOn] = useState(item?.endsOn ?? "");
  const [said, setSaid] = useState({ journal: held.journal ?? "", doi: held.doi ?? "", issn: held.issn ?? "", isbn: held.isbn ?? "", affiliation: held.affiliation ?? "", agency: held.agency ?? "" });
  const [authors, setAuthors] = useState((held.authors ?? []).join("\n"));
  const [status, setStatus] = useState<(typeof PATENT_STATUSES)[number] | "">(held.patent?.status ?? "");
  const [patent, setPatent] = useState({ applicationNo: held.patent?.applicationNo ?? "", grantNo: held.patent?.grantNo ?? "", filedOn: held.patent?.filedOn ?? "", publishedOn: held.patent?.publishedOn ?? "", grantedOn: held.patent?.grantedOn ?? "" });
  const [join, setJoin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = kind === "PROJECT" || kind === "CONSULTANCY" || kind === "SEED_MONEY";
  const asks = researchDetailFields(kind);
  const filled = <T extends Record<string, string>>(boxes: T) => Object.fromEntries(Object.entries(boxes).map(([k, v]) => [k, v.trim() || undefined]));
  const detail = (): ResearchDetail => ({
    ...held,
    ...filled(said),
    authors: authors.split("\n").map((a) => a.trim()).filter(Boolean),
    ...(asks.includes("patent") ? { patent: { ...held.patent, ...filled(patent), status: status || undefined } } : {}),
  });
  const save = useMutation({
    mutationFn: async () => {
      const y = intOfTyped(year);
      if (y === null || y < 1950 || y > 2100) throw new Error(t("deskParity.checkYear"));
      const lakhs = amount.trim() === "" ? null : Number(amount.trim());
      if (lakhs !== null && (!Number.isFinite(lakhs) || lakhs < 0)) throw new Error(t("deskParity.checkAmount"));
      // The new kinds go by the nearest old one with the exact one beside it, as the door sends them.
      const common = { kind: isResearchDetailKind(kind) ? NEAREST_RESEARCH_KIND[kind] : kind, ...(isResearchDetailKind(kind) ? { detailKind: kind } : {}), title: titleText.trim(), indexing, year: y, detail: detail() };
      const last = kind === "MOU" && endsOn.trim() ? endsOn.trim() : null;
      const body = item
        ? { ...common, ...(money ? { amountLakhs: lakhs } : kind !== (item.detailKind ?? item.kind) ? { amountLakhs: null } : {}), endsOn: last, seen: item.updatedAt }
        : { ...common, amountLakhs: money ? lakhs : null, facultyMembershipId: null, departmentId: null, fileId: null, ...(last ? { endsOn: last } : {}), ...(join && said.doi.trim() ? { joinDoi: true } : {}) };
      // The door answers with the whole register, not with the new item: read as an item, every add ended in an error here though it was saved.
      return researchRegisterSchema.parse(unwrap(await api().post(item ? `/api/v1/iqac/research/${item.id}` : "/api/v1/iqac/research", body)));
    },
    onSuccess: () => {
      onClose();
      onDone({ tone: "ok", text: t(item ? "papers.saved" : "iqac.researchAdded") });
      void qc.invalidateQueries({ queryKey: ["iqac"] });
    },
    onError: (e: Error) => setError(e.message),
  });
  const box = (name: keyof typeof said, max: number, hint?: string) => <Field label={t(`papers.${name}Field` as TranslationKey)} hint={hint} value={said[name]} onChangeText={(v) => setSaid((o) => ({ ...o, [name]: v }))} maxLength={max} />;
  const code = (name: keyof typeof patent, label: string, max: number) => <Field label={label} value={patent[name]} onChangeText={(v) => setPatent((o) => ({ ...o, [name]: v }))} maxLength={max} autoCapitalize="none" />;
  const date = (name: keyof typeof patent, label: string) => <Field label={label} value={patent[name]} onChangeText={(v) => setPatent((o) => ({ ...o, [name]: v }))} placeholder="YYYY-MM-DD" autoCapitalize="none" keyboardType="numbers-and-punctuation" maxLength={10} />;
  const y = intOfTyped(year);
  const saving = t(item ? "papers.saveChange" : "iqac.addResearch");
  return (
    <Card title={item ? t("academics.changeTitle", { name: item.title }) : saving}>
      <Chips label={t("iqac.researchKindField")} value={kind} options={KINDS.map((k) => ({ value: k, label: t(`iqac.researchKind.${k}` as TranslationKey) }))} onChange={setKind} />
      <Field label={t("iqac.titleField")} value={titleText} onChangeText={setTitleText} maxLength={400} />
      <Field label={t("iqac.yearField")} hint={kind === "MOU" ? t("papers.countsAgreement") : y !== null && y >= 1950 && y <= 2100 ? t("papers.countsIn", { year: researchCountsIn(y) }) : undefined} value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} />
      {kind === "PUBLICATION" || kind === "CONFERENCE" || kind === "BOOK" ? <Chips label={t("iqac.indexingField")} value={indexing} options={RESEARCH_INDEXING.filter((i) => kind !== "PUBLICATION" || i !== "NONE").map((i) => ({ value: i, label: t(`iqac.indexing.${i}` as TranslationKey) }))} onChange={setIndexing} /> : null}
      {money ? <Field label={t("iqac.amountField")} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" maxLength={10} /> : null}
      {kind === "MOU" ? <Field label={t("iqac.endsOnField")} hint={t("iqac.endsOnHint")} value={endsOn} onChangeText={setEndsOn} placeholder="YYYY-MM-DD" autoCapitalize="none" keyboardType="numbers-and-punctuation" maxLength={10} /> : null}
      {asks.includes("journal") ? (
        <>
          {box("journal", 300)}
          {box("doi", 200, t("papers.doiHint"))}
          {!item && said.doi.trim() ? <Chips label={t("papers.joinField")} value={join ? "YES" : "NO"} options={[{ value: "NO", label: t("iqac.answerNo") }, { value: "YES", label: t("iqac.answerYes") }]} onChange={(v) => setJoin(v === "YES")} /> : null}
          {box("issn", 20)}
          {box("isbn", 30)}
          {box("affiliation", 300, t("papers.affiliationHint"))}
        </>
      ) : null}
      {asks.includes("patent") ? (
        <>
          <Chips label={t("papers.statusField")} value={status} options={[{ value: "" as const, label: t("papers.statusNone") }, ...PATENT_STATUSES.map((p) => ({ value: p, label: t(`papers.status.${p}` as TranslationKey) }))]} onChange={setStatus} />
          {code("applicationNo", t("papers.applicationNoField"), 60)}
          {code("grantNo", t("papers.grantNoField"), 60)}
          {date("filedOn", t("papers.filedOnField"))}
          {date("publishedOn", t("papers.patentPublishedOnField"))}
          {date("grantedOn", t("papers.grantedOnField"))}
        </>
      ) : null}
      {asks.includes("agency") ? box("agency", 200, t("papers.agencyHint")) : null}
      {asks.includes("authors") ? <Field label={t(asks.includes("journal") ? "papers.authorsField" : "papers.inventorsField")} hint={t("papers.authorsHint")} value={authors} onChangeText={setAuthors} multiline /> : null}
      {asks.includes("journal") ? (
        <Text variant="sm" tone="muted">
          {t("papers.moreOnWeb")}
        </Text>
      ) : null}
      {error ? (
        <Text variant="sm" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button label={saving} disabled={titleText.trim().length < 3 || save.isPending} busy={save.isPending} onPress={() => save.mutate()} />
      <Button label={t("common.cancel")} variant="secondary" disabled={save.isPending} onPress={onClose} />
      <OfflineDecisionNote />
    </Card>
  );
}
