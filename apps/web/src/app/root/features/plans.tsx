"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/lib/navigation";
import { GRANT_LIST_MAX, GRANT_MONTHS, PERSON_PLANS, type GrantPlaceState, type PlanCode } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { ROLE_META, type Role } from "@/lib/constants";
import { grantLinesAction, lookupPersonAction, previewPlanAction, revokeEntitlementAction, setPlanAction } from "./actions";

/**
 * THE OPERATOR'S PLAN CONTROLS on /root/features (16 October 2026; src/lib/person-plans.ts): one plan's prices in
 * rupees and its Active switch, the grant form, and the Revoke button on a person's entitlement. Each goes through
 * a server action that re-checks the operator and is audited by the library.
 */

const NAME_KEY: Record<PlanCode, TranslationKey> = { STUDENT: "plans.nameStudent", TEACHER: "plans.nameTeacher", EXPERT: "plans.nameExpert" };
const MONTHS_KEY: Record<(typeof GRANT_MONTHS)[number], TranslationKey> = { 1: "plans.months1", 3: "plans.months3", 6: "plans.months6", 12: "plans.months12" };
const PLACE_KEY: Record<GrantPlaceState, TranslationKey> = { HELD: "plans.grantPlace", WAITING: "plans.grantPlaceWaiting", PAUSED: "plans.grantPlacePaused", LEFT: "plans.grantPlaceLeft", ENDED: "plans.grantPlaceEnded" };

/** Rupees as typed ("99", "1,999", "99.50") to paise; null when it is not an amount. */
function paiseOf(raw: string): number | null {
  const clean = raw.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}
const rupeesOf = (paise: number) => (paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));

function useResult() {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** `work` answers null where the operator stepped back (a confirm declined): nothing said, nothing refreshed. */
  function run(work: () => Promise<{ ok: true; message: string } | { ok: false; error: string } | null>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await work();
      if (result === null) return;
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast({ tone: "ok", title: result.message });
      after?.();
      router.refresh();
    });
  }
  return { pending, error, setError, run };
}

/** One plan's two prices and its Active switch. */
export function PlanPrices({ code, pricePaise, yearlyPricePaise, active }: { code: PlanCode; pricePaise: number; yearlyPricePaise: number; active: boolean }) {
  const t = useT();
  const { pending, error, setError, run } = useResult();
  const [monthly, setMonthly] = useState(rupeesOf(pricePaise));
  const [yearly, setYearly] = useState(rupeesOf(yearlyPricePaise));

  function save() {
    const m = paiseOf(monthly);
    const y = paiseOf(yearly);
    if (m === null || y === null) {
      setError(t("plans.priceInvalid"));
      return;
    }
    run(() => setPlanAction({ code, pricePaise: m, yearlyPricePaise: y }));
  }
  // The server's sentence (decision 0010; C4 point 4): what the move does, through premium and the sale, asked for first and
  // shown in the confirm; then the move, with the switch as this page read it.
  function toggle() {
    run(async () => {
      const preview = await previewPlanAction({ code, active: !active, expect: { active } });
      if (!preview.ok) return { ok: false, error: preview.error };
      if (!window.confirm(preview.sentence)) return null;
      return setPlanAction({ code, active: !active, expect: { active } });
    });
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("plans.monthlyLabel")} inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} data-testid={`plan-${code}-monthly`} />
        <TextField label={t("plans.yearlyLabel")} inputMode="decimal" value={yearly} onChange={(e) => setYearly(e.target.value)} data-testid={`plan-${code}-yearly`} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" loading={pending} onClick={save} data-testid={`plan-${code}-save`}>
          {t("plans.savePrices")}
        </Button>
        <Button type="button" size="sm" variant={active ? "secondary" : "primary"} loading={pending} onClick={toggle} data-testid={`plan-${code}-active`}>
          {active ? t("plans.makeInactive") : t("plans.makeActive")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

type LinesAnswer = Awaited<ReturnType<typeof grantLinesAction>>;
type ShownLine = Extract<LinesAnswer, { ok: true }>["lines"][number];

/**
 * THE GRANT BY EMAIL ADDRESS OR PHONE NUMBER: one line for one person, or a list of up to GRANT_LIST_MAX. The
 * preview names whom each line finds, with their roles and schools, before anything is given; changing a line or a
 * choice sets the preview aside, so the plan is given only after a preview of what is sent, and the grant sends back
 * the account each line's preview found and the preview's time. After a grant the box keeps only the lines not given,
 * in their order: a line given drops out, and so does a line that names an account given on another line. A number is
 * sent in the action's body and never put in the address.
 */
export function GrantLinesForm() {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState("");
  const [plan, setPlan] = useState<PlanCode>("STUDENT");
  const [months, setMonths] = useState<number>(12);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<{ preview: boolean; message: string; lines: ShownLine[]; previewedAt?: string } | null>(null);
  const changed = () => setShown((s) => (s?.preview ? null : s));
  const place = (p: { role: string; school: string; state: GrantPlaceState }) => {
    const role = p.role in ROLE_META ? t(ROLE_META[p.role as Role].labelKey) : p.role;
    return t(PLACE_KEY[p.state], { role, school: p.school || "—" });
  };
  function send(preview: boolean) {
    setError(null);
    const sent = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const from = !preview && shown?.preview ? { accounts: shown.lines.map((l) => l.found?.userId ?? null), previewedAt: shown.previewedAt } : {};
    startTransition(async () => {
      const r = await grantLinesAction({ text, plan, months, note, preview, ...from });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setShown({ preview: r.preview, message: r.message, lines: r.lines, previewedAt: r.previewedAt });
      if (!r.preview) {
        const given = new Set(r.lines.flatMap((l) => (l.granted && l.found ? [l.found.userId] : [])));
        setText(r.lines.filter((l) => !l.granted && !(l.found && given.has(l.found.userId))).map((l) => sent[l.n - 1] ?? "").join("\n"));
        toast({ tone: "ok", title: r.message });
        setNote("");
        router.refresh();
      }
    });
  }
  const gives = Boolean(shown?.preview && shown.lines.some((l) => l.found && !l.refused));
  return (
    <div className="space-y-3" data-testid="grant-lines">
      <TextAreaField
        label={t("plans.grantLinesLabel")}
        hint={t("plans.grantLinesHint", { max: GRANT_LIST_MAX })}
        rows={4}
        autoCapitalize="none"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          changed();
        }}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          label={t("plans.grantPlan")}
          value={plan}
          onChange={(e) => {
            setPlan(e.target.value as PlanCode);
            changed();
          }}
        >
          {PERSON_PLANS.map((p) => (
            <option key={p} value={p}>
              {t(NAME_KEY[p])}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t("plans.grantPeriod")}
          value={String(months)}
          onChange={(e) => {
            setMonths(Number(e.target.value));
            changed();
          }}
        >
          {GRANT_MONTHS.map((m) => (
            <option key={m} value={m}>
              {t(MONTHS_KEY[m])}
            </option>
          ))}
        </SelectField>
        <TextField label={t("plans.grantNote")} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" loading={pending} disabled={!text.trim()} onClick={() => send(true)} data-testid="grant-preview">
          {t("plans.grantPreviewButton")}
        </Button>
        <Button type="button" loading={pending} disabled={!gives} onClick={() => send(false)} data-testid="grant-give">
          {t("plans.grantButton")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      {shown && (
        <div className="space-y-1" data-testid="grant-lines-result">
          <p className="text-sm font-medium text-fg">{shown.message}</p>
          <ul className="divide-y divide-border">
            {shown.lines.map((l) => (
              <li key={l.n} className="py-2 text-sm">
                <span className="tabular-nums text-fg-subtle">{l.n}.</span>{" "}
                {l.found ? <span className="font-medium text-fg">{l.found.name}</span> : null}
                {l.found ? <span className="text-fg-muted"> · {l.found.places.length > 0 ? l.found.places.map(place).join("; ") : t("plans.grantNoPlaces")}</span> : null}
                {l.refused ? <p className="text-xs text-warn">{l.refused}</p> : null}
                {l.granted ? <p className="text-xs text-ok">{t("plans.grantLineGiven", { from: l.granted.from, to: l.granted.to })}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

type LookupAnswer = Extract<Awaited<ReturnType<typeof lookupPersonAction>>, { ok: true }>;

/**
 * A person's entitlements and passes by phone number: looked up through an action, so the number is never in the
 * address. An email address is looked up as before, by the page's own form. The passes are drawn in words alone. After
 * a revoke the lookup shown is read again, for the number it was asked for, so that the plan revoked reads as revoked.
 */
export function PhoneLookup() {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [number, setNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<LookupAnswer | null>(null);
  const [shownFor, setShownFor] = useState("");
  function look(asked: string) {
    setError(null);
    startTransition(async () => {
      const r = await lookupPersonAction(asked);
      if (!r.ok) {
        setError(r.error);
        setFound(null);
        return;
      }
      setFound(r);
      setShownFor(asked);
    });
  }
  return (
    <div className="space-y-3" data-testid="phone-lookup">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          look(number);
        }}
      >
        <div className="min-w-0 flex-1">
          <TextField label={t("plans.lookupPhone")} inputMode="tel" autoComplete="off" required value={number} onChange={(e) => setNumber(e.target.value)} maxLength={40} />
        </div>
        <Button type="submit" variant="secondary" loading={pending}>
          {t("plans.lookupButton")}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      {found?.nobody ? <p className="text-sm text-fg-muted">{found.nobody}</p> : null}
      {found?.person ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-fg">{found.person.email ? `${found.person.name} · ${found.person.email}` : found.person.name}</p>
          {found.entitlements.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("plans.lookupNone")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {found.entitlements.map((e) => (
                <li key={e.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="flex flex-wrap items-center gap-2 text-sm text-fg">
                      <span className="font-medium">{e.feature}</span>
                      {e.plan ? <span className="text-fg-muted">{e.plan}</span> : null}
                      <span className="text-xs text-fg-muted">{e.state}</span>
                    </p>
                    <p className="text-xs text-fg-subtle">{e.window}</p>
                    {e.note ? <p className="text-xs text-fg-muted">{e.note}</p> : null}
                  </div>
                  {e.open ? <RevokeButton id={e.id} onRevoked={() => look(shownFor)} /> : null}
                </li>
              ))}
            </ul>
          )}
          {found.passes.length > 0 ? (
            <ul className="divide-y divide-border" data-testid="phone-lookup-passes">
              {found.passes.map((o) => (
                <li key={o.id} className="space-y-0.5 py-3" data-testid="phone-lookup-pass" data-status={o.status}>
                  <p className="flex flex-wrap items-center gap-2 text-sm text-fg">
                    <span className="font-medium">{o.title}</span>
                    <span className="text-fg-muted">{o.holder}</span>
                    <span className="text-xs text-fg-muted">{o.state}</span>
                  </p>
                  <p className="text-xs tabular-nums text-fg-subtle">{o.line}</p>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Revoke one entitlement, after a confirm; `onRevoked`, where given, runs once the revoke is done. */
export function RevokeButton({ id, onRevoked }: { id: string; onRevoked?: () => void }) {
  const t = useT();
  const { pending, error, run } = useResult();
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        loading={pending}
        onClick={() => {
          if (window.confirm(t("plans.confirmRevoke"))) run(() => revokeEntitlementAction(id), onRevoked);
        }}
        data-testid={`revoke-${id}`}
      >
        {t("plans.revoke")}
      </Button>
      {error && (
        <span role="alert" className="text-sm font-medium text-danger">
          {error}
        </span>
      )}
    </div>
  );
}
