"use client";

import { INLINE_LINK_CLASSES, Money, OptionSelect } from "@/components/ds";
import { Input } from "@/components/ui/input";
import type { ChoiceOption } from "@/lib/cost-plan-display";
import type { PlanChoice } from "@/lib/cost-plan";
import { TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";

const GRID = "grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-2 sm:gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]";

type Suggested = { label: string; onUse: () => void };

function SuggestionLine({ name, suggestion, disabled }: { name: string; suggestion: Suggested; disabled: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2.5 text-xs text-muted-foreground">
      Suggested: {suggestion.label}
      <button type="button" aria-label={`Use ${suggestion.label} for ${name}`} disabled={disabled} onClick={suggestion.onUse} className={cn(INLINE_LINK_CLASSES, "min-h-6 max-sm:min-h-11")}>
        Use it
      </button>
    </p>
  );
}

function NewVaultName({ choice, disabled, onChange }: { choice: PlanChoice; disabled: boolean; onChange: (choice: PlanChoice) => void }) {
  return (
    <label className={GRID}>
      <span className="text-xs text-muted-foreground">Name of the new vault</span>
      <Input className="h-10" value={choice.newVault ?? ""} maxLength={40} disabled={disabled} onChange={(e) => onChange({ to: "new", newVault: e.target.value })} />
    </label>
  );
}

type PaidFromProps = {
  name: string;
  choice: PlanChoice | null;
  options: ChoiceOption[];
  /** Differs from how it's paid today: its field takes the accent border. */
  changed?: boolean;
  disabled: boolean;
  onChange: (choice: PlanChoice) => void;
  /** Lets a chosen cost go back to not chosen. */
  onClear?: () => void;
};

function PaidFrom({ name, choice, options, changed = false, disabled, onChange, onClear }: PaidFromProps) {
  return (
    <div className={cn(changed && "[&_[data-slot=select-trigger]]:border-primary [&_div:has(>select)]:border-primary")}>
      <OptionSelect
        ariaLabel={`Pay ${name} from`}
        value={choice?.to ?? null}
        onChange={(to) => (to ? onChange({ to, newVault: choice?.newVault }) : onClear?.())}
        options={options}
        placeholder="Choose…"
        noneLabel={onClear && choice ? "Decide later" : undefined}
        disabled={disabled}
      />
    </div>
  );
}

/** One cost and where it's paid from. "New vault…" asks for its name right below. */
export function ChoiceRow({
  name,
  amount,
  when,
  saved = 0,
  warning,
  choice,
  options,
  changed,
  suggestion,
  disabled,
  onChange,
  onClear,
}: PaidFromProps & {
  amount: number;
  when: React.ReactNode;
  /** Pesos its vault already holds for it. */
  saved?: number;
  warning?: string | null;
  /** Offered under the cost while nothing is chosen. */
  suggestion?: Suggested | null;
}) {
  return (
    <li className="flex flex-col gap-2 border-t border-border/60 py-2 first:border-t-0">
      <div className={GRID}>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{name}</span>
          <span className="text-xs leading-relaxed text-muted-foreground">
            <Money value={amount} /> · {when}
            {saved >= 1 && (
              <span className={TONE_CLASSES.positive.text}>
                {" "}
                · <Money value={saved} /> saved
              </span>
            )}
          </span>
        </span>
        <PaidFrom name={name} choice={choice} options={options} changed={changed} disabled={disabled} onChange={onChange} onClear={onClear} />
      </div>
      {!choice && suggestion && <SuggestionLine name={name} suggestion={suggestion} disabled={disabled} />}
      {choice?.to === "new" && <NewVaultName choice={choice} disabled={disabled} onChange={onChange} />}
      {warning && <p className={cn("text-xs leading-relaxed", TONE_CLASSES.caution.text)}>{warning}</p>}
    </li>
  );
}

/** "What changes", before saving it. */
export function ChangesPanel({ children, note, columns = false }: { children: React.ReactNode; note?: string; columns?: boolean }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border/60 bg-muted/40 p-4">
      <h3 className="text-sm font-semibold">What changes</h3>
      <dl className={cn("grid gap-x-12 gap-y-1.5 text-sm", columns && "lg:grid-cols-2")}>{children}</dl>
      {note && <p className="text-xs leading-relaxed text-muted-foreground">{note}</p>}
    </div>
  );
}

export function ChangeLine({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

export function BeforeAfter({ before, after }: { before: number; after: number }) {
  return (
    <>
      <Money value={before} className="font-normal text-muted-foreground" /> → <Money value={after} />
    </>
  );
}
