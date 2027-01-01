import { useState } from "react";
import { View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { condonationSchema, condonationsSchema, hodHomeSchema, type HodHome } from "@edulink/contracts";
import { Button, Card, Failed, Loading, Row, Screen, Stat, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { CollegeRoleHome } from "@/screens/college/role-home";
import { DutyCard } from "@/screens/college/duties";
import { Confirm } from "../family/shared";
import { Notice } from "../staff/shared";
import { CorrectionsCard } from "./corrections";
import { CourseHoursCard } from "./course-hours";
import { GROUND_KEY, loadText, teachersText, weeksTaughtText } from "./words";

/**
 * The HOD's department on the phone (the college's academics, 4 Oct 2026) —
 * the web's /hod, of every department they head: the department's courses with their course files' coverage
 * and marks' state, the load and the ratio, defaulters, the exam cell's published results (pass rate,
 * by course, toppers, open backlogs) and the students' projects, and the
 * condonation asks to approve, forward or refuse. Allotment, the substitution board and the defaulter list are
 * the web's. Off, the role home says so.
 */
export function HodHomeScreen() {
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const session = useSession();
  const on = session.status === "signed-in" && (session.me.modules ?? []).includes("ACADEMICS");
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);
  // A refusal is asked first (TA-350): the student is told, and the phone has no way back.
  const [refusing, setRefusing] = useState<string | null>(null);
  const home = useQuery({ queryKey: ["academics", "hod-home"], enabled: on, queryFn: async () => hodHomeSchema.parse(unwrap(await api().get("/api/v1/academics/hod-home"))) });
  const asks = useQuery({ queryKey: ["academics", "condonations"], enabled: on, queryFn: async () => condonationsSchema.parse(unwrap(await api().get("/api/v1/academics/condonations?status=OPEN"))) });
  const decide = useMutation({
    mutationFn: async (input: { id: string; decision: "APPROVE" | "FORWARD" | "REFUSE" }) => condonationSchema.parse(unwrap(await api().post(`/api/v1/academics/condonations/${input.id}/decide`, { decision: input.decision, note: "" }))),
    onSuccess: () => {
      setRefusing(null);
      setNotice({ tone: "ok", text: t("academics.decided") });
      void qc.invalidateQueries({ queryKey: ["academics"] });
    },
    onError: (e: Error) => setNotice({ tone: "danger", text: e.message }),
  });
  if (!on) return <CollegeRoleHome role="HOD" />;
  const h = home.data;
  const departments = h?.departments ?? (h?.department ? [h.department] : []);
  const several = departments.length > 1;
  return (
    <Screen title={h?.department ? t("academics.hodHomeTitle", { department: departments.map((d) => d.name).join(", ") }) : t("role.hod")} description={h?.term?.name} refreshing={home.isRefetching} onRefresh={() => void home.refetch()}>
      {notice ? <Notice text={notice.text} tone={notice.tone} /> : null}
      {home.isPending ? <Loading /> : null}
      {home.isError ? <Failed message={home.error.message} onRetry={() => void home.refetch()} /> : null}
      {h && !h.department ? <Text tone="muted">{t("academics.noDepartmentBody")}</Text> : null}
      {/* My duties (5 Oct 2026). */}
      <DutyCard />
      {h?.department ? (
        <>
          <Card>
            <Stat label={t("academics.statOfferings")} value={String(h.offerings.length)} />
            <Stat label={t("academics.statDefaulters")} value={String(h.defaulters)} />
            {h.defaulterCourses ? <Text variant="sm" tone="muted">{t("academics.defaulterCourses", { n: h.defaulterCourses })}</Text> : null}
            <Stat label={t("academics.statCondonations")} value={String(h.condonationsWaiting)} />
          </Card>
          <CorrectionsCard />
          <Card title={t("academics.deptOfferingsTitle")}>
            {h.offerings.length ? null : <Text variant="sm" tone="muted">{t("academics.offeringsNone")}</Text>}
            {h.offerings.map((o) => (
              <Row
                key={o.offeringId}
                title={`${o.courseCode} · ${o.courseName}`}
                caption={[several ? departments.find((d) => d.id === o.departmentId)?.name : null, o.divisionName, o.facultyName ?? t("academics.unstaffed"), weeksTaughtText(t, o.taught, o.planned), o.behind ? t("academics.behind") : null, o.locked ? t("academics.lockedBadge") : null].filter(Boolean).join(" · ")}
                onPress={() => router.push(`/(app)/offering?id=${o.offeringId}` as never)}
              />
            ))}
          </Card>
          {h.term ? <CourseHoursCard termId={h.term.id} /> : null}
          {/* The web's "Load and the ratio" (23 Dec 2026): hours against the rank's, teachers against the approved seats. */}
          {h.load.length || h.ratio.length ? (
            <Card title={t("academics.loadTitle")}>
              {h.ratio.map((r) => (
                <Text key={r.departmentId} variant="sm" tone={r.withinNorm ? "muted" : "warn"}>{`${several ? `${r.name}: ` : ""}${teachersText(t, r)}`}</Text>
              ))}
              {h.ratio.some((r) => r.needed !== undefined) ? <Text variant="sm" tone="muted">{t("academics.teachersCounted")}</Text> : null}
              {h.ratio.some((r) => r.quarterFewer) ? <Text variant="sm" tone="muted">{t("academics.teachersQuarterFewer")}</Text> : null}
              {h.ratio.some((r) => r.quarterFewer === null) ? <Text variant="sm" tone="muted">{t("academics.teachersAdmissionsNotKnown")}</Text> : null}
              {h.load.map((l) => (
                <Row key={l.membershipId} title={l.name} caption={loadText(t, l.hours, l)} />
              ))}
            </Card>
          ) : null}
          {/* The department's results for the latest term the exam cell published, and the students' projects (the web's /hod, 4 Oct 2026). */}
          <Card title={t("academics.resultsTitle")}>
            {h.resultsBy ? (
              // A head of more than one department reads each one's figures under its own name.
              h.resultsBy.map((d) => (
                <View key={d.departmentId}>
                  <Text variant="sm" bold>{d.name}</Text>
                  {d.results ? <DepartmentResults results={d.results} /> : <Text variant="sm" tone="muted">{t("collegeHub.hodResultsNone")}</Text>}
                </View>
              ))
            ) : h.results ? (
              <DepartmentResults results={h.results} />
            ) : (
              <Text variant="sm" tone="muted">{t("collegeHub.hodResultsNone")}</Text>
            )}
            <Text variant="sm" tone="muted">{t(h.mentoringGroups === 1 ? (h.mentees === 1 ? "academics.mentoringSummaryOne" : "academics.mentoringSummaryOneGroup") : h.mentees === 1 ? "academics.mentoringSummaryOneMentee" : "academics.mentoringSummary", { groups: h.mentoringGroups, mentees: h.mentees })}</Text>
          </Card>
          <Card title={t("academics.projectsTitle")}>
            <Text variant="xs" tone="muted">{t("collegeHub.projectsBody")}</Text>
            {h.projects.length === 0 ? <Text tone="muted">{t("academics.projectsNone")}</Text> : null}
            {h.projects.map((p, i) => (
              <Row key={`${p.title}-${i}`} title={p.title} caption={p.studentName} />
            ))}
          </Card>
        </>
      ) : null}
      {asks.data ? (
        <Card title={t("academics.condonationsTitle")}>
          {asks.data.items.length === 0 ? <Text tone="muted">{t("academics.condonationsNone")}</Text> : null}
          {asks.data.items.map((c) => (
            <Card key={c.id} title={c.studentName}>
              <Text variant="sm" tone="muted">{[c.termName, c.courseCode ?? t("academics.allCourses"), t(GROUND_KEY[c.ground]!)].join(" · ")}</Text>
              <Text variant="sm">{t("academics.condonationFacts", { percent: c.percent === null ? "—" : `${c.percent}%`, floor: c.floor })}</Text>
              {c.council ? (
                <Text variant="sm" tone={c.council.met ? "muted" : "warn"}>
                  {[t("academics.councilFacts", { subject: c.council.subject, overall: c.council.overall, percent: c.council.overallPercent === null ? "—" : `${c.council.overallPercent}%` }), c.council.met ? null : t("academics.councilNotMet")].filter(Boolean).join(" ")}
                </Text>
              ) : null}
              <Text>{c.note}</Text>
              {/* Below the Bar Council's rule nobody excuses it (the server refuses it too). */}
              {c.council?.met === false ? null : <Button label={t("academics.approve")} disabled={decide.isPending} onPress={() => decide.mutate({ id: c.id, decision: "APPROVE" })} />}
              <Button label={t("academics.forward")} variant="secondary" disabled={decide.isPending} onPress={() => decide.mutate({ id: c.id, decision: "FORWARD" })} />
              {refusing === c.id ? (
                <Confirm question={t("academics.confirmRefuseCondonation", { name: c.studentName })} confirmLabel={t("academics.refuse")} busy={decide.isPending} onConfirm={() => decide.mutate({ id: c.id, decision: "REFUSE" })} onCancel={() => setRefusing(null)} />
              ) : (
                <Button label={t("academics.refuse")} variant="ghost" disabled={decide.isPending} onPress={() => setRefusing(c.id)} />
              )}
            </Card>
          ))}
        </Card>
      ) : null}
      <Button label={t("academics.myTeaching")} variant="secondary" onPress={() => router.push("/(app)/teaching" as never)} />
      <Button label={t("academics.mentoringTitle")} variant="secondary" onPress={() => router.push("/(app)/academics-mentoring" as never)} />
    </Screen>
  );
}

/** One department's results in the latest term the exam cell published, as the web's /hod draws them. */
function DepartmentResults({ results: r }: { results: NonNullable<HodHome["results"]> }) {
  const t = useT();
  return (
    <>
      <Text variant="sm">{t("collegeHub.hodResultsTerm", { term: r.termName, passed: r.passed, appeared: r.appeared, rate: r.passRatePercent })}</Text>
      {r.byCourse.map((c) => (
        <Row key={c.key} title={c.label} caption={c.appeared ? t("collegeHub.passRateLine", { passed: c.passed, appeared: c.appeared, rate: c.passRatePercent }) : t("collegeHub.passRateNone")} />
      ))}
      {r.toppers.length > 0 ? <Text variant="sm" tone="muted">{t("collegeHub.toppersLine", { names: r.toppers.map((x) => t("collegeHub.topperOne", { name: x.name, sgpa: x.sgpa.toFixed(2) })).join(", ") })}</Text> : null}
      {r.repeat ? <Text variant="sm" tone="muted">{t("collegeHub.repeatLine", { passed: r.repeat.passed, appeared: r.repeat.appeared })}</Text> : null}
      <Text variant="sm" tone={r.openBacklogs > 0 ? "warn" : "muted"}>{t("collegeHub.openBacklogs", { count: r.openBacklogs })}</Text>
    </>
  );
}
