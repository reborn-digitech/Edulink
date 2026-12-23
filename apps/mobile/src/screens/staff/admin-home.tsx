import { View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { adminOverviewSchema, type AdminOverview } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Failed, Icon, Loading, QuickActions, Row, Screen, Stat, Text } from "@/components";
import { featuresOf, QUICK } from "@/lib/nav";
import { useSession } from "@/lib/session";
import { api } from "@/lib/api";
import { screenFor, type ScreenTarget } from "@/lib/links";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { OfficeAdmissionsCard } from "./admissions";
import { CertificateRequestsCard } from "./certificate-issue";
import { FilingsCard } from "./filings";
import { OfficePenChangesCard, OfficeRecordChangesCard } from "../shared/pupil-record";
import { formatDateKey, pct, roleLabel } from "./shared";
import { StreamTilesCard } from "../college/stream-tiles";
import { CelebrationsCard } from "../shared/celebrations";
import { useCollege } from "@/lib/institution";

/**
 * Where a checklist step's page lives in the app. The steps carry the web's
 * hrefs (/admin/invites/new?role=TEACHER); the app's link map turns each into
 * its screen, query and all, and a step whose page has no screen of its own
 * (the account's verify step) lands on its section rather than on the web.
 */
export function stepTarget(href: string): ScreenTarget {
  return screenFor(href) ?? screenFor(`/${href.split(/[/?#]/)[1] ?? ""}`) ?? { pathname: "/(app)" };
}

/**
 * The office's overview: the year and what comes next, the setup checklist
 * until it is done, today's counts, and the staffing gap. Every step and
 * every door opens the app's own screen.
 */
export function AdminHome() {
  const t = useT();
  // A college's code is the college's (QA-69).
  const college = useCollege();
  const query = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: async () => adminOverviewSchema.parse(unwrap(await api().get("/api/v1/admin/overview"))),
  });
  const d = query.data;
  return (
    <Screen title={t("nav.overview")} description={d ? `${d.school.name} · ${t(college ? "qaInterface.collegeCode" : "admin.schoolCode")} ${d.school.code}` : undefined} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {/* At a college: its streams, the tiles they bring with the year's figures, and what is not built yet (5 Oct 2026). */}
      <StreamTilesCard role="ADMIN" />
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {d ? <Overview d={d} /> : null}
    </Screen>
  );
}

function Overview({ d }: { d: AdminOverview }) {
  const t = useT();
  // The staffing gap names a vacancy only while the job board is on (QA-61).
  const session = useSession();
  const jobBoard = featuresOf(session.status === "signed-in" ? session.me : null).includes("JOB_BOARD");
  const th = useTheme();
  const router = useRouter();
  const { locale } = useLocale();
  const { counts, checklist } = d;
  // A college's office, as the web's since 8ca2cafb (TA-487): the school's checklist (whose teachers step never ends
  // there), its registers, "no teachers yet", its exam series and its staffing gap speak of what a college does not have.
  const college = useCollege();
  return (
    <>
      {d.academicYear ? (
        <Card title={d.academicYear.name}>
          <Text variant="sm" tone="muted">
            {d.nextUp ? t("admin.nextUp", { name: d.nextUp.name, date: formatDateKey(d.nextUp.startDateKey, locale) }) : t("admin.nothingAhead")}
          </Text>
          <Button label={t("admin.updateCalendar")} variant="secondary" onPress={() => router.push("/(app)/calendar" as never)} />
        </Card>
      ) : (
        <Card title={t("admin.startYear")}>
          <Text variant="sm" tone="muted">
            {t("admin.startYearBody")}
          </Text>
          <Button label={t("admin.setUpYear")} onPress={() => router.push("/(app)/calendar" as never)} />
        </Card>
      )}
      {college || checklist.complete ? null : (
        <Card title={t("admin.finishSetup")}>
          <Text variant="sm" tone="muted">
            {t("admin.setupCount", { done: checklist.done, total: checklist.total })}
          </Text>
          {checklist.steps.map((s) => (
            <Row
              key={s.id}
              title={t(s.titleKey as TranslationKey)}
              caption={t(s.descriptionKey as TranslationKey, s.descriptionVars)}
              right={<Icon name={s.done ? "check" : "dots"} color={s.done ? th.ok : th.fgSubtle} size={22} weight="bold" />}
              onPress={s.done || s.blockedBy ? undefined : () => router.push(stepTarget(s.href) as never)}
            />
          ))}
        </Card>
      )}
      {college ? null : (
      <View style={{ flexDirection: "row", gap: th.space[3], flexWrap: "wrap" }}>
        {/* The percent is the API's truthful figure — null when nothing is expected today (a closed day, or no class with pupils) — so the count against the classes is shown only while something is. */}
        <Stat label={t("admin.registerTaken")} value={counts.classes === 0 ? t("admin.noClassesYet") : d.attendanceTakenPercent === null ? "—" : t("admin.takenToday", { done: counts.registersTakenToday, total: counts.classes })} tone={d.attendanceTakenPercent === null ? "fg" : d.attendanceTakenPercent >= 100 ? "ok" : "warn"} />
        <Stat label={t("principal.attendance")} value={pct(d.attendanceTakenPercent)} />
      </View>
      )}
      <QuickActions actions={QUICK.ADMIN ?? []} onOpen={(href) => router.push(href as never)} />
      {/* Birthdays and anniversaries (A3-inventory-14), as on the web's /admin. */}
      <CelebrationsCard />
      <Card title={t("nav.people")} action={<Button label={t("admin.invitePeople")} variant="ghost" onPress={() => router.push("/(app)/invites" as never)} />}>
        <Text variant="sm" tone="muted">
          {college
            ? ([["FACULTY", counts.faculty], ["STUDENT", counts.students]] as const).filter(([, n]) => n !== undefined).map(([role, n]) => t("people.countOfRole", { count: n!, role: roleLabel(t, role, n !== 1) })).join(" · ")
            : t("admin.peopleSummary", { teachers: counts.teachers, students: counts.students, classes: counts.classes })}
        </Text>
        {counts.pendingInvites > 0 ? (
          <Text variant="sm" tone="accent" bold>
            {t("admin.invitesPending", { count: counts.pendingInvites })}
          </Text>
        ) : null}
        {!college && counts.teachers === 0 ? (
          <>
            <Text variant="sm" bold>
              {t("admin.noTeachersYet")}
            </Text>
            <Text variant="sm" tone="muted">
              {t("admin.noTeachersBody")}
            </Text>
          </>
        ) : null}
      </Card>
      {college ? null : (
      <Card title={t("exams.adminCardTitle")} action={<Button label={t("exams.scheduleExams")} variant="ghost" onPress={() => router.push("/(app)/exams" as never)} />}>
        <Text variant="sm" tone="muted">
          {counts.examSeries === 0 ? t("exams.adminCardNone") : t("exams.adminCardBody", { scheduled: counts.examSeries, published: counts.examSeriesPublished, cards: counts.reportCardsPublished })}
        </Text>
      </Card>
      )}
      {/* While an admission cycle is open: how many applications wait, are offered and are accepted; the card asks for the cycles itself. */}
      <OfficeAdmissionsCard />
      <CertificateRequestsCard />
      {/* The PEN corrections the office has proposed and the head or a guardian has yet to settle. */}
      <OfficeRecordChangesCard />
      <OfficePenChangesCard />
      {/* While the filing identity has a blank or a pupil lacks a UDISE+ field: the door to the filings; the card asks for the view itself. UDISE+ is the schools' return, not a college's. */}
      {college ? null : <FilingsCard />}
      {!college && d.staffingGap.slots > 0 ? (
        <Card title={t("admin.staffingGapTitle")}>
          <Text variant="sm" tone="muted">
            {d.staffingGap.classes === 1 ? t(jobBoard ? "admin.staffingGapBodyOne" : "qaInterface.staffingGapBodyOneNoBoard", { slots: d.staffingGap.slots }) : t(jobBoard ? "admin.staffingGapBody" : "qaInterface.staffingGapBodyNoBoard", { slots: d.staffingGap.slots, classes: d.staffingGap.classes })}
          </Text>
          <Button label={t("admin.staffingOpenTimetable")} variant="secondary" onPress={() => router.push("/(app)/timetable-editor" as never)} />
        </Card>
      ) : null}
      {d.jobStory.attention ? (
        <Card title={t("admin.jobStoryTitle")}>
          <Text variant="sm" tone="warn">
            {t("admin.jobStoryStuck")}
          </Text>
        </Card>
      ) : null}
    </>
  );
}
