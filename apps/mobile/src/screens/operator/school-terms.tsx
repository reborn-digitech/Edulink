import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { COLLEGE_TIERS, OUR_PLAN_PRICE, plansOpenShown, schoolPlansOpenAnswerSchema, schoolPlansOpenSchema, schoolTermsSchema, type PartFigure, type PlanPrice, type PlansOpenShown, type SchoolPlansOpen, type SchoolPlansOpenAnswer } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";
import { Button, Card, Failed, Loading, Text, useToast } from "@/components";
import { SwitchRow } from "@/components/switch-row";
import { api, errorText } from "@/lib/api";
import { ApiRefused, unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { openWeb } from "../staff/shared";
import { Note } from "../family/shared";
import { OfflineDecisionNote, useOnline } from "../shared/desk";

type Role = "students" | "teachers";
/** Who may enroll at the school as the card read it: the enrolment door's own expect (decision 0012, decisions 2 and 6). */
type PlansAsRead = { students: boolean; teachers: boolean; studentPrice: PlanPrice; teacherPrice: PlanPrice };
/**
 * The question open: the enrolment switch, what it was asked against, which Confirm sends back (E2), and the server's
 * sentence of what it will do, where the door answers one (C7 point 7c): the phone composes nothing of price or who is told.
 * What the preview showed a person pays there for each plan goes back with Confirm too, so that a save after our price has
 * moved it for a plan the save leaves open is refused by name. One question at a time: while it is open every switch waits.
 */
type Asking = { role: Role; on: boolean; expect: PlansAsRead; shown: PlansOpenShown; sentence: string | null };
type Ask = { role: Role; on: boolean };

/**
 * Who may enroll as read, sent back with a switch so that a school changed meanwhile is refused by name: the two switches and
 * each plan's setting as they stand, a college's Teacher plan as ours, which is all it can hold (decision 0012, point 13).
 */
export function plansAsRead(view: SchoolPlansOpen): PlansAsRead {
  return { students: view.students, teachers: view.teachers, studentPrice: view.studentPrice.setting, teacherPrice: view.teacherPrice?.setting ?? OUR_PLAN_PRICE };
}

/**
 * A request of the enrolment door that did not succeed, with the answer's status kept (C7 point 7g, as the coordinating session
 * reads it in its review of bace327b, P1 and P2): `refused`, a decision of the server's in its own words; `unanswered`, no
 * answer (offline, timed out or cut off: the client's status 0), or after Confirm any 5xx, since the door words its answer after
 * the save, and for a preview a 5xx carrying no sentence of the server's; `unreadable`, an answer the phone cannot read (a newer
 * server's value, a 4xx that is no sentence of the server's), after which a write may also have landed; `erred`, after Confirm a
 * 5xx carrying the server's own sentence: it answered, with an error, and the switch may have been saved (C7b point 5, E4).
 */
class DoorFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly kind: "refused" | "unanswered" | "erred" | "unreadable",
  ) {
    super(message);
  }
}
/** What the card says of a failure: the server's own sentence, or what is known where no answer came (C7 point 7g). */
type Said = { text: string; status: number; unanswered: boolean };

/**
 * THE SCHOOL'S SUBSCRIPTION ON THE PHONE, AND WHO MAY ENROLL (decision 0010; the brief's §7; phase 8; C7 point 7; decision
 * 0012). What the school pays for its Shalaghar subscription, in the web card's own words (a student a year + GST and how it
 * is priced), its bill being the subscription alone (decision 0012, point 27); and who may enroll at the school (decision
 * 0012, decision 6): "Students may enroll" and "Teachers may enroll" (Teachers never at a college), through the enrolment
 * door. A switch is asked first with what it will do, from the door's preview, the question under its switch and the
 * server's sentence under it, and written on Confirm against what the question was asked with, with no Undo, as the web's
 * switching off is; the card then shows what the door answered. While the phone is offline the switches wait and the
 * house's note says why, since a switch is sent live and never queued; a Confirm that got no answer says the switch may have
 * been saved and reads the page again. No price is set on the phone: prices, Record payment and changes for many schools are
 * the web's. A server that has no enrolment door (it answers 404) draws no such switch.
 */
export function TermsCard({ schoolId, name, onDone }: { schoolId: string; name: string; onDone: () => void }) {
  const t = useT();
  const th = useTheme();
  const { locale } = useLocale();
  const qc = useQueryClient();
  const toast = useToast();
  const online = useOnline();
  const money = (paise: number) => formatPaise(paise, locale);
  const queryKey = ["operator", "school", schoolId, "terms"];
  const terms = useQuery({ queryKey, queryFn: async () => schoolTermsSchema.parse(unwrap(await api().get(`/api/v1/operator/schools/${schoolId}/terms`))) });
  const plansKey = ["operator", "school", schoolId, "plans-open"];
  const plans = useQuery({ queryKey: plansKey, queryFn: async () => schoolPlansOpenSchema.parse(unwrap(await api().get(`/api/v1/operator/schools/${schoolId}/plans-open`))) });
  const [asking, setAsking] = useState<Asking | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  // A failure is announced off Android each time it is set, the same sentence again too; on Android the line carries
  // a live region and nothing is announced beside it (as components/field.tsx does for a field's error).
  useEffect(() => {
    if (said && Platform.OS !== "android") AccessibilityInfo.announceForAccessibility?.(said.text);
  }, [said]);

  /** A switch door's PUT, its failure kept with its status (C7 point 7g); `read` parses the answer, null where the phone cannot. */
  const put = async <T,>(path: string, body: Record<string, unknown>, preview: boolean, read: (data: unknown) => T | null): Promise<T> => {
    const result = await api().request("PUT", path, body);
    if (!result.ok) {
      const unanswered = result.status === 0 || (result.status >= 500 && !result.said);
      const erred = !unanswered && result.status >= 500 && !preview;
      throw new DoorFailure(errorText(result, t("root.didNotWork")), result.status, unanswered ? "unanswered" : erred ? "erred" : result.said ? "refused" : "unreadable");
    }
    const answer = read(result.data);
    if (answer === null) throw new DoorFailure(t("mobile.answerUnreadable"), 200, "unreadable");
    return answer;
  };
  /**
   * Who may enroll, through the enrolment door: one switch, against the enrolment as read; never a price setting from
   * the phone. A save sends back what its preview showed a person pays there (`shown`).
   */
  const changePlans = (role: Role, on: boolean, preview: boolean, expect: PlansAsRead, shown?: PlansOpenShown): Promise<SchoolPlansOpenAnswer> =>
    put(`/api/v1/operator/schools/${schoolId}/plans-open`, { [role]: on, expect, ...(shown ? { shown } : {}), preview }, preview, (data) => {
      const answer = schoolPlansOpenAnswerSchema.safeParse(data);
      return answer.success ? answer.data : null;
    });
  /** The question a switch asks, in the phone's words; what it will do is the server's sentence under it. */
  const question = ({ role, on }: Ask) =>
    t(role === "students" ? (on ? "subs.phonePlansOnAskStudents" : "subs.phonePlansOffAskStudents") : on ? "subs.phonePlansOnAskTeachers" : "subs.phonePlansOffAskTeachers", { school: name });
  const ask = useMutation({
    mutationFn: async ({ role, on }: Ask): Promise<Asking> => {
      const expect = plansAsRead(plans.data!);
      const answer = await changePlans(role, on, true, expect);
      return { role, on, expect, shown: plansOpenShown(answer.plansOpen), sentence: answer.sentence };
    },
    onSuccess: (opened) => {
      setSaid(null);
      setAsking(opened);
      // Said aloud on an iPhone as the question opens, the server's sentence under it, in one announcement; TalkBack hears the
      // two live regions and is not told twice (C7b point 5, E5; as components/field.tsx does).
      if (Platform.OS !== "android") {
        const asked = question(opened);
        AccessibilityInfo.announceForAccessibility?.(opened.sentence ? `${asked} ${opened.sentence}` : asked);
      }
    },
    onError: (e) => {
      // A preview writes nothing: one that got no answer says only that the server could not be reached, and one the phone
      // cannot read says so in the house's sentence, never an issue list or a page's text.
      const failure = e instanceof DoorFailure ? e : null;
      const text = failure?.kind === "unanswered" ? t("subs.phoneNotReached") : failure?.kind === "unreadable" || !failure ? t("mobile.answerUnreadable") : e.message;
      setSaid({ text, status: failure?.status ?? 0, unanswered: failure?.kind !== "refused" });
      void plans.refetch();
    },
  });
  // Set at the first press of Confirm and let go when its save settles: two taps inside one frame send one write (the review of
  // bace327b, P3), since `busy` takes hold only after the render.
  const confirming = useRef(false);
  const save = useMutation({
    // Sent against what the question was asked with, not as it stands at the press: a re-read while the question was open must
    // not let another's change pass unseen (the second review of phase 8, E2).
    mutationFn: async (asked: Asking): Promise<SchoolPlansOpen> => (await changePlans(asked.role, asked.on, false, asked.expect, asked.shown)).plansOpen,
    onSettled: () => {
      confirming.current = false;
    },
    onSuccess: (plansOpen) => {
      setAsking(null);
      setSaid(null);
      // Who may enroll as the door answered it, shown at once, before any re-read lands (E4; C7 point 7f); it badges nothing
      // in the lists.
      qc.setQueryData(plansKey, plansOpen);
      toast.show(t("subs.plansOpenSaved"));
      // The school's page is read again, these terms and the enrolment with it (their keys lie under the page's).
      onDone();
    },
    onError: (e) => {
      setAsking(null);
      const failure = e instanceof DoorFailure ? e : null;
      if (!failure || failure.kind !== "refused") {
        // The switch may have been saved: say so (and, where the answer could not be read, that the app may need updating), and
        // read the page again, the enrolment with it (C7 point 7g; the review of bace327b, P1 and P2).
        const key = failure?.kind === "unanswered" ? "subs.phoneSwitchMayBeSaved" : failure?.kind === "erred" ? "subs.phoneSwitchServerError" : "subs.phoneSwitchUnreadable";
        setSaid({ text: t(key), status: failure?.status ?? 0, unanswered: true });
        onDone();
      } else {
        // Refused, in the server's words: what it was asked against is read again and the next press is asked against it (C5 point 2).
        setSaid({ text: e.message, status: failure?.status ?? 0, unanswered: false });
        void plans.refetch();
      }
    },
  });

  const percent = (bps: number) => (bps / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const tierName = (code: string | null) => {
    const tier = COLLEGE_TIERS.find((each) => each.code === code);
    return tier ? t(tier.code === "college-affiliated" ? "operatorCollege.tierAffiliated" : "operatorCollege.tierAutonomous") : "";
  };
  /** How a part is priced, in the card's brackets, as the web card says it (src/lib/terms-sentences.ts partHow). */
  const how = (figure: PartFigure) => {
    if (figure.tierCode !== null) {
      const tier = tierName(figure.tierCode);
      return figure.source === "OWN_DISCOUNT" ? t("subs.howTierOwnDiscount", { tier, percent: percent(figure.discountBps) }) : t("subs.howTier", { tier });
    }
    if (figure.source === "OWN_PRICE") return t("subs.howOwnPrice");
    if (figure.source === "OWN_DISCOUNT") return t("subs.howOwnDiscount", { percent: percent(figure.discountBps), base: money(figure.basePaise) });
    return t("subs.howOurs");
  };

  const view = terms.data;
  // Terms not set and no tier chosen read as before; the old amount of a school whose terms are not set is the web's.
  const subscriptionLine = !view
    ? ""
    : !view.termsSet
      ? t("subs.badgeTermsNotSet")
      : !view.subscriptionFigure
        ? t("operatorCollege.noTierChosen")
        : view.subscriptionFigure.paysPaise === 0
          ? t("root.freeByAgreement")
          : t("subs.cardSubscription", { price: money(view.subscriptionFigure.paysPaise), how: how(view.subscriptionFigure) });
  const busy = ask.isPending || save.isPending;
  // Who may enroll, where the server has the enrolment door: a 404 is a server without it, and draws nothing; any other failure
  // to read says so with a retry, under the switches it would have drawn.
  const plansView = plans.data;
  const plansUnread = plans.isError && !(plans.error instanceof ApiRefused && plans.error.status === 404);
  // A college has no Teachers switch, by the enrolment door's own word for the school (decision 0012, point 13).
  const planRoles: Role[] = plansView?.college ? ["students"] : ["students", "teachers"];

  return (
    <Card title={t("subs.cardTitle")}>
      {terms.isPending ? <Loading /> : null}
      {terms.isError ? <Failed error={terms.error} onRetry={() => void terms.refetch()} /> : null}
      {view ? (
        <>
          <Text variant="sm">
            {t("subs.partSubscription")}: {subscriptionLine}
          </Text>
          {said ? (
            <Text variant="sm" tone={said.unanswered ? "warn" : "danger"} accessibilityRole="alert" accessibilityLiveRegion="assertive">
              {said.text}
            </Text>
          ) : null}
          {plansView
            ? planRoles.map((role) => (
                <SwitchRow
                  key={`plans-${role}`}
                  label={t(role === "students" ? "subs.plansOpenSwitchStudents" : "subs.plansOpenSwitchTeachers", { school: name })}
                  value={role === "students" ? plansView.students : plansView.teachers}
                  disabled={!online || busy || asking !== null}
                  onChange={(on) => ask.mutate({ role, on })}
                />
              ))
            : null}
          {plansUnread ? <Failed error={plans.error} onRetry={() => void plans.refetch()} /> : null}
          {asking ? (
            <Note tone="accent">
              {/* Said aloud as the question opens, with the server's sentence under it (the review of bace327b, P5). */}
              <Text variant="sm" bold accessibilityLiveRegion="polite">
                {question(asking)}
              </Text>
              {/* Under its own question, the server's sentence of what the switch will do; price, bill and who is told are the
                  server's to word, never the phone's. Where a server sends none, the question stands alone (C7 point 7c). */}
              {asking.sentence ? (
                <Text variant="sm" accessibilityLiveRegion="polite">
                  {asking.sentence}
                </Text>
              ) : null}
              <View style={{ flexDirection: "row", gap: th.space[2] }}>
                <Button label={t("common.confirm")} busy={save.isPending} disabled={!online} onPress={() => {
                    if (confirming.current) return;
                    confirming.current = true;
                    save.mutate(asking);
                  }} style={{ flexGrow: 1 }} />
                {/* Keep waits while the save is out: closing the question then would leave a write unsaid (E11). */}
                <Button label={t("common.keep")} variant="secondary" disabled={save.isPending} onPress={() => setAsking(null)} style={{ flexGrow: 1 }} />
              </View>
            </Note>
          ) : null}
          <OfflineDecisionNote />
          <Text variant="xs" tone="muted">
            {t("subs.phoneWebOnly")}
          </Text>
          <Button label={t("mobile.openOnWeb")} variant="ghost" onPress={() => openWeb(`/root/${schoolId}`)} />
        </>
      ) : null}
    </Card>
  );
}
