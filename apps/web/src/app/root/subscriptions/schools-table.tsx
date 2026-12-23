"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CheckSquareIcon, XIcon } from "@phosphor-icons/react";
import type { PlansOpenBulkAction } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TableScroll } from "@/components/ui/table-scroll";
import { TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useRouter } from "@/lib/navigation";
import { useT } from "@/lib/i18n";
import { bulkAction, plansOpenBulkAction, plansOpenSwitchAction } from "./actions";
import { Said, Sheet } from "./sheet";
import { barWaits, drawnOn, usePendingWrites, whenAnswered, type DoorAnswer, type HeldSwitch } from "./pending-writes";
import { SwitchToggle } from "./switch-toggle";

/** One school's row, its words worded by the server (the page): only the switches and the choosing are this component's. */
export type SchoolRow = {
  id: string;
  name: string;
  college: boolean;
  termsSet: boolean;
  pays: string | null;
  renews: string | null;
  state: string;
  tone: "ok" | "info" | "warn" | "danger" | "neutral";
  /** Who may enroll at the school (decision 0012, decision 6), as the row read it; a college's Teachers switch reads off. The page always gives it; the plan columns are drawn only where every row has it. */
  plans?: { students: boolean; teachers: boolean };
};

type Role = "students" | "teachers";

/**
 * THE SCHOOLS TAB'S TABLE (§2.1; the coordinating session's C5). An enrolment switch, drawn as a switch, turned on shows the
 * server's sentence in a toast with Undo and is written only when the toast goes (onCommit, TA-216), or at once should the
 * page be hidden or left first (C5 point 1); turned off, a sheet with the server's sentence first. Schools are chosen for one
 * change over them all (the sticky bar): who may enroll, on (a toast with Undo, the chosen rows turning as one switch would)
 * or off (a sheet), or our price (a sheet naming each school's terms before); the confirm writes the schools its preview
 * named. Pause is never in the bar. A refusal because the terms changed meanwhile refreshes
 * the list (C5 point 2). A commit whose answer is lost (whenAnswered) is said as such, naming the schools, since whether it
 * was saved is not known, and what it held is let go. While a chosen school has a write held, the bar and a bulk sheet's
 * Confirm wait (barWaits), and a switch whose write is held stays drawn as set (drawnOn); an Undo lets them go only where it
 * took the write back, never once the write has gone.
 */
export function SchoolsTable({ rows }: { rows: SchoolRow[] }) {
  const t = useT();
  const router = useRouter();
  const { toast, dismiss } = useToast();
  const hold = usePendingWrites();
  const [pending, startTransition] = useTransition();
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  // The rows as last drawn, for an answer's handler, which runs in a closure from the press.
  const drawn = useRef(rows);
  useEffect(() => {
    drawn.current = rows;
  });
  // "Put on our prices": its sheet, with the schools its preview named.
  const [bulk, setBulk] = useState<{ sentence: string | null; reason: string; schoolIds: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // WHO MAY ENROLL (decision 0012, decision 6): a plan switch shown moved while its write is held, and after its save until the
  // list is drawn again (drawnOn; the review, C4); a row's plan off sheet, with the body its Confirm sends; and the bar's plan off sheet, with the schools its preview named.
  // Each off sheet holds its reason as typed, sent with its Confirm, trimmed, where it is not blank, for the operator's
  // log alone.
  const [movedPlan, setMovedPlan] = useState<Record<string, HeldSwitch>>({});
  const [offPlan, setOffPlan] = useState<{ row: SchoolRow; role: Role; sentence: string; saveBody: Record<string, unknown>; reason: string } | null>(null);
  const [bulkPlans, setBulkPlans] = useState<{ role: Role; sentence: string | null; reason: string; schoolIds: string[] } | null>(null);
  // A reason typed into a row's plan off sheet that a refusal because what it was asked against changed meanwhile
  // closed: the next plan off sheet a row opens takes it where it is the same school's same switch, and lets it go
  // in either case.
  const keptPlanReason = useRef<{ key: string; reason: string } | null>(null);
  // Rows whose toast is still on the screen: their switches wait, so a second press cannot cross the first's commit.
  const [waiting, setWaiting] = useState<Set<string>>(new Set());
  const wait = (ids: string[], on: boolean) =>
    setWaiting((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const key = (id: string, role: Role) => `${id}:${role}`;
  const showPlans = rows.length > 0 && rows.every((r) => r.plans !== undefined);
  const plansOf = (row: SchoolRow) => row.plans ?? { students: false, teachers: false };
  const isPlanOn = (row: SchoolRow, role: Role) => drawnOn(movedPlan[key(row.id, role)], rows, plansOf(row)[role]);
  const showPlan = (ids: string[], role: Role, on: boolean | null) =>
    setMovedPlan((prev) => {
      const next = { ...prev };
      for (const id of ids) {
        if (on === null) delete next[key(id, role)];
        else next[key(id, role)] = { on };
      }
      return next;
    });
  /** The plan switches' write answered as saved: drawn as set until the first redraw after this answer (drawnOn). */
  const markPlanSaved = (ids: string[], role: Role) =>
    setMovedPlan((prev) => {
      const next = { ...prev };
      for (const id of ids) {
        const held = next[key(id, role)];
        if (held) next[key(id, role)] = { ...held, savedOn: drawn.current };
      }
      return next;
    });
  const failed = (message: string) => toast({ tone: "danger", title: t("root.didNotWork"), description: message, duration: null });
  /** A commit whose answer was lost: it may or may not have been saved, so said as such, pinned, naming the schools. */
  const notKnown = (names: string[]) => toast({ tone: "danger", title: t("subs.noClearAnswer", { school: names.join(", ") }), duration: null });
  /** A refusal: its sentence, and, where the terms changed meanwhile, the list drawn again from the server (C5 point 2). */
  const refused = (result: { error: string; stale?: boolean }, say: (message: string) => void = failed) => {
    say(result.error);
    if (result.stale) router.refresh();
  };

  /**
   * A row's plan switch, asked and held: on, the server's sentence in a toast with Undo; off, a sheet first, whose Confirm sends the body its preview was asked with and what that preview showed, and which
   * closes on a refusal as changed meanwhile.
   */
  function flipPlan(row: SchoolRow, role: Role) {
    const on = !isPlanOn(row, role);
    startTransition(async () => {
      const preview = await plansOpenSwitchAction(row.id, { role, on, seen: plansOf(row), preview: true });
      if (!preview.ok) return refused(preview);
      // The save sends back what the preview was reckoned against and what it showed a person pays there, so that a
      // price set since the preview, or our price moved since for a plan the save leaves open, is refused by name.
      const saveBody = { role, on, seen: plansOf(row), expect: preview.plansExpect, shown: preview.shown, preview: false };
      if (!on) {
        setError(null);
        const kept = keptPlanReason.current;
        keptPlanReason.current = null;
        setOffPlan({ row, role, sentence: preview.sentence, saveBody, reason: kept?.key === key(row.id, role) ? kept.reason : "" });
        return;
      }
      showPlan([row.id], role, true);
      wait([row.id], true);
      let toastId = "";
      const lost = () => {
        showPlan([row.id], role, null);
        notKnown([row.name]);
        router.refresh();
      };
      const write = hold(
        () =>
          whenAnswered(
            plansOpenSwitchAction(row.id, saveBody),
            (saved) => {
              wait([row.id], false);
              if (!saved.ok) {
                showPlan([row.id], role, null);
                return refused(saved);
              }
              markPlanSaved([row.id], role);
              router.refresh();
            },
            () => {
              wait([row.id], false);
              lost();
            },
          ),
        // The page hidden or left before the toast goes: the same switch to the plans door, with the plans the preview was
        // reckoned against, the prices included (a row shows none), as the action itself would send them, with what the
        // preview showed a person pays there.
        () => ({ url: `/api/v1/operator/schools/${row.id}/plans-open`, method: "PUT", body: { [role]: true, expect: preview.plansExpect, shown: preview.shown } }),
        {
          onSending: () => dismiss(toastId),
          onSent: (answer: DoorAnswer) => {
            wait([row.id], false);
            if (answer === "unknown") return lost();
            if (answer === "taken") markPlanSaved([row.id], role);
            else {
              showPlan([row.id], role, null);
              failed(t("subs.earlyNotSaved"));
            }
            router.refresh();
          },
        },
      );
      toastId = toast({
        tone: "ok",
        title: preview.sentence,
        onUndo: () => {
          if (write.undo()) {
            showPlan([row.id], role, null);
            wait([row.id], false);
          }
        },
        onCommit: write.commit,
      });
    });
  }

  function confirmPlanOff() {
    if (!offPlan) return;
    const { row, role, saveBody } = offPlan;
    const reason = offPlan.reason.trim();
    const typed = offPlan.reason;
    startTransition(async () => {
      const saved = await plansOpenSwitchAction(row.id, { ...saveBody, ...(reason ? { reason } : {}) });
      if (!saved.ok && saved.stale) {
        // Refused because what the sheet was asked against changed meanwhile: the sheet goes, its refusal is said in a
        // toast, as a refusal of a row's switch is, and the rows are drawn again; the reason as typed is kept for the
        // next plan off sheet a row opens, where it is this school's same switch.
        keptPlanReason.current = { key: key(row.id, role), reason: typed };
        setOffPlan(null);
        return refused(saved);
      }
      if (!saved.ok) return refused(saved, setError);
      setOffPlan(null);
      toast({ tone: "ok", title: saved.sentence });
      router.refresh();
    });
  }

  const ids = rows.filter((r) => chosen.has(r.id)).map((r) => r.id);
  // A chosen school with a write held: the bar waits, so a second act cannot cross the held one's commit.
  const barHeld = barWaits(ids, waiting);
  const toggle = (id: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** A plan switch on over the chosen schools: a toast with Undo, the rows turning as one switch would; a college skipped for Teachers. */
  function bulkPlansOn(role: Role) {
    const action: PlansOpenBulkAction = role === "students" ? "STUDENTS_ON" : "TEACHERS_ON";
    const schoolIds = ids;
    startTransition(async () => {
      const preview = await plansOpenBulkAction({ schoolIds, action, preview: true });
      if (!preview.ok) return refused(preview);
      if (!preview.changed) {
        toast({ tone: "neutral", title: preview.sentence });
        return;
      }
      const turning = schoolIds.filter((id) => !rows.find((r) => r.id === id)?.college || role === "students");
      const names = schoolIds.map((id) => rows.find((r) => r.id === id)?.name ?? id);
      showPlan(turning, role, true);
      wait(schoolIds, true);
      const lost = () => {
        showPlan(turning, role, null);
        notKnown(names);
        router.refresh();
      };
      let toastId = "";
      const write = hold(
        () =>
          whenAnswered(
            plansOpenBulkAction({ schoolIds, action }),
            (saved) => {
              wait(schoolIds, false);
              if (!saved.ok) {
                showPlan(turning, role, null);
                return refused(saved);
              }
              setChosen(new Set());
              markPlanSaved(turning, role);
              router.refresh();
            },
            () => {
              wait(schoolIds, false);
              lost();
            },
          ),
        () => ({ url: "/api/v1/operator/plans-open/bulk", method: "POST", body: { schoolIds, action } }),
        {
          onSending: () => dismiss(toastId),
          onSent: (answer: DoorAnswer) => {
            wait(schoolIds, false);
            if (answer === "unknown") return lost();
            if (answer === "taken") {
              setChosen(new Set());
              markPlanSaved(turning, role);
            } else {
              showPlan(turning, role, null);
              failed(t("subs.earlyNotSaved"));
            }
            router.refresh();
          },
        },
      );
      toastId = toast({
        tone: "ok",
        title: preview.sentence,
        onUndo: () => {
          if (write.undo()) {
            showPlan(turning, role, null);
            wait(schoolIds, false);
          }
        },
        onCommit: write.commit,
      });
    });
  }

  /** A plan switch off over the chosen schools: a sheet with the server's sentence first; its confirm writes the schools its preview named. */
  function previewPlansOff(role: Role) {
    setError(null);
    const schoolIds = ids;
    // The reason as typed is kept when the role is changed in the sheet: only the sentence is the new preview's.
    setBulkPlans((b) => ({ role, sentence: null, reason: b?.reason ?? "", schoolIds }));
    startTransition(async () => {
      const preview = await plansOpenBulkAction({ schoolIds, action: role === "students" ? "STUDENTS_OFF" : "TEACHERS_OFF", preview: true });
      if (!preview.ok) return refused(preview, setError);
      setBulkPlans((b) => (b ? { ...b, sentence: preview.sentence } : b));
    });
  }

  function confirmPlansOff() {
    if (!bulkPlans) return;
    const reason = bulkPlans.reason.trim();
    startTransition(async () => {
      const saved = await plansOpenBulkAction({ schoolIds: bulkPlans.schoolIds, action: bulkPlans.role === "students" ? "STUDENTS_OFF" : "TEACHERS_OFF", ...(reason ? { reason } : {}) });
      if (!saved.ok) return refused(saved, setError);
      setBulkPlans(null);
      setChosen(new Set());
      toast({ tone: "ok", title: saved.sentence });
      router.refresh();
    });
  }

  function previewBulk() {
    setError(null);
    // The schools this preview names are the ones its confirm writes (the review, C3).
    const schoolIds = ids;
    setBulk((b) => ({ sentence: null, reason: b?.reason ?? "", schoolIds }));
    startTransition(async () => {
      const preview = await bulkAction({ schoolIds, action: "OUR_PRICES", preview: true });
      if (!preview.ok) return refused(preview, setError);
      // The reason as typed meanwhile is kept: only the sentence is the answer's.
      setBulk((b) => (b ? { ...b, sentence: preview.sentence } : b));
    });
  }

  function confirmBulk() {
    if (!bulk) return;
    startTransition(async () => {
      const saved = await bulkAction({ schoolIds: bulk.schoolIds, action: "OUR_PRICES", ...(bulk.reason.trim() ? { reason: bulk.reason.trim() } : {}) });
      if (!saved.ok) return refused(saved, setError);
      setBulk(null);
      setChosen(new Set());
      toast({ tone: "ok", title: saved.sentence });
      router.refresh();
    });
  }

  function planCell(row: SchoolRow, role: Role) {
    if (role === "teachers" && row.college) {
      return (
        <span title={t("subs.collegeNoTeachers")} className="text-fg-subtle">
          —
        </span>
      );
    }
    return (
      <SwitchToggle
        on={isPlanOn(row, role)}
        label={t(role === "students" ? "subs.plansOpenSwitchStudents" : "subs.plansOpenSwitchTeachers", { school: row.name })}
        disabled={pending || waiting.has(row.id)}
        onToggle={() => flipPlan(row, role)}
        testId={`plans-open-${role}-${row.id}`}
      />
    );
  }

  /** A plan off sheet's reason as typed, set on the sheet as it then stands. */
  const typeOffReason = (reason: string) => setOffPlan((o) => (o ? { ...o, reason } : o));
  const typeBulkReason = (reason: string) => setBulkPlans((b) => (b ? { ...b, reason } : b));

  const cancel = () => {
    setBulk(null);
    setOffPlan(null);
    setBulkPlans(null);
    setError(null);
  };

  return (
    <>
      <TableScroll label={t("subs.tableLabel")}>
        <table className="w-full text-sm" data-testid="subscriptions-table">
          <thead>
            {/* The columns as §2.1 draws them, under their groups' names (C5 point 7). */}
            <tr className="text-left text-xs font-semibold text-fg-muted">
              <th scope="col" rowSpan={2} className="w-11 py-2 pr-2 align-bottom">
                <span className="sr-only">{t("subs.colSchool")}</span>
              </th>
              <th scope="col" rowSpan={2} className="py-2 pr-3 align-bottom">
                {t("subs.colSchool")}
              </th>
              <th scope="colgroup" className="border-b border-border pt-2 pr-3">
                {t("subs.colGroupSubscription")}
              </th>
              {showPlans && (
                <th scope="colgroup" colSpan={2} className="border-b border-border pt-2 pr-3">
                  {t("subs.colGroupPlansOpen")}
                </th>
              )}
              <th scope="col" rowSpan={2} className="py-2 pr-3 align-bottom">
                {t("subs.colRenews")}
              </th>
              <th scope="col" rowSpan={2} className="py-2 align-bottom">
                {t("subs.colState")}
              </th>
            </tr>
            <tr className="border-b border-border text-left text-xs font-semibold text-fg-muted">
              <th scope="col" className="py-2 pr-3">
                {t("subs.colPrice")}
              </th>
              {showPlans && (
                <>
                  <th scope="col" className="py-2 pr-3">
                    {t("subs.colPlansOpenStudents")}
                  </th>
                  <th scope="col" className="py-2 pr-3">
                    {t("subs.colPlansOpenTeachers")}
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-border/60 align-middle">
                <td className="py-1 pr-2">
                  <label className="grid size-11 place-items-center">
                    <input type="checkbox" checked={chosen.has(row.id)} onChange={() => toggle(row.id)} aria-label={t("subs.choose", { school: row.name })} className="size-5 accent-accent" />
                  </label>
                </td>
                <td className="py-2 pr-3 font-medium text-fg">
                  <Link href={`/root/${row.id}#subscription`} className="hover:underline">
                    {row.name}
                  </Link>
                </td>
                <td className="py-2 pr-3">
                  {row.pays ? (
                    <Link href={`/root/${row.id}?sheet=subscription#subscription`} className="text-fg hover:underline">
                      {row.pays}
                    </Link>
                  ) : (
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="warn" size="sm">
                        {t("subs.badgeTermsNotSet")}
                      </Badge>
                      <Link href={`/root/${row.id}?sheet=subscription#subscription`} className="text-xs font-semibold text-accent-strong hover:underline">
                        {t("subs.setTerms")}
                      </Link>
                    </span>
                  )}
                </td>
                {showPlans && (
                  <>
                    <td className="py-1 pr-3">{planCell(row, "students")}</td>
                    <td className="py-1 pr-3">{planCell(row, "teachers")}</td>
                  </>
                )}
                <td className="whitespace-nowrap py-2 pr-3 text-xs">{row.renews ?? <span className="text-fg-subtle">{t("root.subscriptionNotRecorded")}</span>}</td>
                <td className="py-2">
                  <Badge tone={row.tone} size="sm">
                    {row.state}
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>

      {ids.length > 0 && (
        <div role="region" aria-label={ids.length === 1 ? t("subs.bulkChosenOne") : t("subs.bulkChosenMany", { count: ids.length })} className="sticky bottom-20 z-30 flex flex-wrap items-center gap-2 rounded-[var(--radius-lg)] border border-border bg-surface p-3 shadow-lg lg:bottom-4" data-testid="subscriptions-bulk">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-fg">
            <CheckSquareIcon weight="fill" className="size-5 text-accent" />
            {ids.length === 1 ? t("subs.bulkChosenOne") : t("subs.bulkChosenMany", { count: ids.length })}
          </span>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={pending || barHeld} onClick={previewBulk}>
              {t("subs.bulkOurPrices")}
            </Button>
            {showPlans && (
              <>
                <Button size="sm" variant="secondary" disabled={pending || barHeld} onClick={() => bulkPlansOn("students")} data-testid="bulk-plans-students-on">
                  {t("subs.colPlansOpenStudents")}
                </Button>
                <Button size="sm" variant="secondary" disabled={pending || barHeld} onClick={() => bulkPlansOn("teachers")} data-testid="bulk-plans-teachers-on">
                  {t("subs.colPlansOpenTeachers")}
                </Button>
                <Button size="sm" variant="secondary" disabled={pending || barHeld} onClick={() => previewPlansOff("students")} data-testid="bulk-plans-off">
                  {t("subs.bulkPlansOff")}
                </Button>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={() => setChosen(new Set())} icon={<XIcon weight="bold" />}>
              {t("subs.bulkClear")}
            </Button>
          </div>
        </div>
      )}

      <Sheet
        open={bulk !== null}
        title={t("subs.bulkOursTitle")}
        onClose={cancel}
        testId="bulk-sheet"
        footer={
          <>
            <Button variant="ghost" onClick={cancel}>
              {t("common.cancel")}
            </Button>
            <Button loading={pending} disabled={!bulk?.sentence || barWaits(bulk?.schoolIds ?? [], waiting)} onClick={confirmBulk}>
              {t("common.confirm")}
            </Button>
          </>
        }
      >
        <Said sentence={bulk?.sentence ?? null} />
        {bulk && <TextField label={t("subs.reasonOptional")} hint={t("subs.reasonSchoolReads")} value={bulk.reason} maxLength={500} onChange={(e) => setBulk({ ...bulk, reason: e.target.value })} />}
        {error && (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        )}
      </Sheet>

      <Sheet
        open={offPlan !== null}
        title={offPlan ? t(offPlan.role === "students" ? "subs.plansOpenOffTitleStudents" : "subs.plansOpenOffTitleTeachers", { school: offPlan.row.name }) : ""}
        onClose={cancel}
        testId="plans-open-off-sheet"
        footer={
          <>
            <Button variant="ghost" onClick={cancel}>
              {t("common.cancel")}
            </Button>
            <Button loading={pending} onClick={confirmPlanOff}>
              {t("common.confirm")}
            </Button>
          </>
        }
      >
        <Said sentence={offPlan?.sentence ?? null} />
        {offPlan && <TextField label={t("subs.reasonOptional")} hint={t("subs.plansOpenReasonHint")} value={offPlan.reason} maxLength={500} onChange={(e) => typeOffReason(e.target.value)} />}
        {error && (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        )}
      </Sheet>

      <Sheet
        open={bulkPlans !== null}
        title={t("subs.bulkPlansOffTitle")}
        onClose={cancel}
        testId="bulk-plans-sheet"
        footer={
          <>
            <Button variant="ghost" onClick={cancel}>
              {t("common.cancel")}
            </Button>
            <Button loading={pending} disabled={!bulkPlans?.sentence || barWaits(bulkPlans?.schoolIds ?? [], waiting)} onClick={confirmPlansOff}>
              {t("common.confirm")}
            </Button>
          </>
        }
      >
        {bulkPlans && (
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">{t("subs.bulkPlansOffTitle")}</legend>
            {(["students", "teachers"] as const).map((role) => (
              <Button key={role} size="sm" variant={bulkPlans.role === role ? "primary" : "secondary"} aria-pressed={bulkPlans.role === role} onClick={() => previewPlansOff(role)}>
                {t(role === "students" ? "subs.colPlansOpenStudents" : "subs.colPlansOpenTeachers")}
              </Button>
            ))}
          </fieldset>
        )}
        <Said sentence={bulkPlans?.sentence ?? null} />
        {bulkPlans && <TextField label={t("subs.reasonOptional")} hint={t("subs.plansOpenReasonHint")} value={bulkPlans.reason} maxLength={500} onChange={(e) => typeBulkReason(e.target.value)} />}
        {error && (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        )}
      </Sheet>
    </>
  );
}
